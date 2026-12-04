from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.deps import AuthContext, get_auth_context, require_trainer
from app.core.database import get_db_session
from app.models.entities import (
    Exercise,
    StudentProfile,
    WorkoutDay,
    WorkoutItem,
    WorkoutLog,
    WorkoutPlan,
    WorkoutSetLog,
)
from app.schemas.api_schemas import (
    ExerciseCreate,
    ExerciseOut,
    ExerciseUpdate,
    PresignedVideoRequest,
    PresignedVideoResponse,
    TrainerReplyRequest,
    WorkoutDayCreate,
    WorkoutDayOut,
    WorkoutDayUpdate,
    WorkoutItemCreate,
    WorkoutItemOut,
    WorkoutItemUpdate,
    WorkoutLogCreate,
    WorkoutLogOut,
    WorkoutPlanCreate,
    WorkoutPlanOut,
    WorkoutPlanUpdate,
)
from app.services.storage import (
    generate_video_upload_url,
    normalize_video_input,
    save_uploaded_video_bytes,
)
from app.services.whatsapp.router import WhatsAppService

router = APIRouter(tags=["Fichas, Vídeos & Acompanhamento Online"])

MAX_VIDEO_UPLOAD_BYTES = 80 * 1024 * 1024  # 80 MB


async def _load_plan_out(db: AsyncSession, plan_id: str, tenant_id: str) -> WorkoutPlanOut:
    reloaded = await db.execute(
        select(WorkoutPlan)
        .where(WorkoutPlan.id == plan_id, WorkoutPlan.tenant_id == tenant_id)
        .options(selectinload(WorkoutPlan.days).selectinload(WorkoutDay.items).selectinload(WorkoutItem.exercise))
    )
    plan = reloaded.scalar_one_or_none()
    if plan is None:
        raise HTTPException(status_code=404, detail="Ficha de treino não encontrada.")
    return WorkoutPlanOut.model_validate(plan)


# ============================================================================
# BIBLIOTECA DE EXERCÍCIOS & VÍDEOS (CRIAR, LISTAR, ATUALIZAR, UPLOAD, DELETAR)
# ============================================================================
@router.get("/exercises", response_model=list[ExerciseOut])
async def list_exercises(
    ctx: AuthContext = Depends(get_auth_context),
    db: AsyncSession = Depends(get_db_session),
) -> list[ExerciseOut]:
    res = await db.execute(
        select(Exercise).where(Exercise.tenant_id == ctx.tenant_id).order_by(Exercise.muscle_group, Exercise.name)
    )
    return [ExerciseOut.model_validate(e) for e in res.scalars().all()]


@router.post("/exercises", response_model=ExerciseOut, status_code=status.HTTP_201_CREATED)
async def create_exercise(
    body: ExerciseCreate,
    ctx: AuthContext = Depends(require_trainer),
    db: AsyncSession = Depends(get_db_session),
) -> ExerciseOut:
    norm_url, norm_provider = normalize_video_input(body.video_url, body.video_provider)
    ex = Exercise(
        tenant_id=ctx.tenant_id,
        name=body.name,
        muscle_group=body.muscle_group,
        equipment=body.equipment,
        instructions=body.instructions,
        video_url=norm_url,
        video_provider=norm_provider,
        thumbnail_url=body.thumbnail_url,
    )
    db.add(ex)
    await db.commit()
    await db.refresh(ex)
    return ExerciseOut.model_validate(ex)


@router.put("/exercises/{exercise_id}", response_model=ExerciseOut)
async def update_exercise(
    exercise_id: str,
    body: ExerciseUpdate,
    ctx: AuthContext = Depends(require_trainer),
    db: AsyncSession = Depends(get_db_session),
) -> ExerciseOut:
    res = await db.execute(
        select(Exercise).where(Exercise.id == exercise_id, Exercise.tenant_id == ctx.tenant_id)
    )
    ex = res.scalar_one_or_none()
    if ex is None:
        raise HTTPException(status_code=404, detail="Atividade/vídeo não encontrado na biblioteca.")

    provided = body.model_fields_set
    if "name" in provided and body.name is not None:
        ex.name = body.name
    if "muscle_group" in provided and body.muscle_group is not None:
        ex.muscle_group = body.muscle_group
    if "equipment" in provided:
        ex.equipment = body.equipment
    if "instructions" in provided:
        ex.instructions = body.instructions
    if "thumbnail_url" in provided:
        ex.thumbnail_url = body.thumbnail_url
    if "video_url" in provided:
        norm_url, norm_provider = normalize_video_input(body.video_url, body.video_provider or ex.video_provider)
        ex.video_url = norm_url
        ex.video_provider = norm_provider
    elif "video_provider" in provided and body.video_provider is not None:
        ex.video_provider = body.video_provider

    await db.commit()
    await db.refresh(ex)
    return ExerciseOut.model_validate(ex)


@router.delete("/exercises/{exercise_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_exercise(
    exercise_id: str,
    ctx: AuthContext = Depends(require_trainer),
    db: AsyncSession = Depends(get_db_session),
) -> None:
    res = await db.execute(
        select(Exercise).where(Exercise.id == exercise_id, Exercise.tenant_id == ctx.tenant_id)
    )
    ex = res.scalar_one_or_none()
    if ex is None:
        raise HTTPException(status_code=404, detail="Atividade/vídeo não encontrado na biblioteca.")

    # Remove vínculos em itens de ficha e registros de série do mesmo workspace antes de excluir
    await db.execute(
        delete(WorkoutItem).where(
            WorkoutItem.exercise_id == exercise_id,
            WorkoutItem.tenant_id == ctx.tenant_id,
        )
    )
    await db.execute(
        delete(WorkoutSetLog).where(
            WorkoutSetLog.exercise_id == exercise_id,
            WorkoutSetLog.tenant_id == ctx.tenant_id,
        )
    )
    await db.delete(ex)
    await db.commit()


@router.post("/exercises/upload-video")
async def upload_exercise_video(
    file: UploadFile = File(...),
    ctx: AuthContext = Depends(require_trainer),
) -> dict[str, str]:
    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="O arquivo de vídeo enviado está vazio.")
    if len(content) > MAX_VIDEO_UPLOAD_BYTES:
        raise HTTPException(status_code=400, detail="O vídeo excede o tamanho máximo de 80 MB.")

    return save_uploaded_video_bytes(
        tenant_id=ctx.tenant_id,
        filename=file.filename or "exercicio.mp4",
        content=content,
    )


@router.post("/exercises/video-upload-url", response_model=PresignedVideoResponse)
async def create_video_upload_url(
    body: PresignedVideoRequest,
    ctx: AuthContext = Depends(require_trainer),
) -> PresignedVideoResponse:
    data = generate_video_upload_url(
        tenant_id=ctx.tenant_id,
        filename=body.filename,
        content_type=body.content_type,
    )
    return PresignedVideoResponse(**data)


# ============================================================================
# FICHAS DE TREINO & EDIÇÃO COMPLETA DE EXERCÍCIOS EM FICHAS EXISTENTES
# ============================================================================
@router.get("/workout-plans", response_model=list[WorkoutPlanOut])
async def list_workout_plans(
    student_id: str | None = Query(default=None),
    ctx: AuthContext = Depends(get_auth_context),
    db: AsyncSession = Depends(get_db_session),
) -> list[WorkoutPlanOut]:
    stmt = (
        select(WorkoutPlan)
        .where(WorkoutPlan.tenant_id == ctx.tenant_id)
        .options(selectinload(WorkoutPlan.days).selectinload(WorkoutDay.items).selectinload(WorkoutItem.exercise))
    )
    if ctx.role == "student":
        stmt = stmt.where(WorkoutPlan.student_id == ctx.student_profile_id, WorkoutPlan.is_active.is_(True))
    elif student_id:
        stmt = stmt.where(WorkoutPlan.student_id == student_id)

    res = await db.execute(stmt.order_by(WorkoutPlan.created_at.desc()))
    return [WorkoutPlanOut.model_validate(plan) for plan in res.scalars().all()]


@router.post("/workout-plans", response_model=WorkoutPlanOut, status_code=status.HTTP_201_CREATED)
async def create_workout_plan(
    body: WorkoutPlanCreate,
    ctx: AuthContext = Depends(require_trainer),
    db: AsyncSession = Depends(get_db_session),
) -> WorkoutPlanOut:
    student_phone: str | None = None
    student_name: str = ""
    if body.student_id:
        sp_res = await db.execute(
            select(StudentProfile).where(
                StudentProfile.id == body.student_id,
                StudentProfile.tenant_id == ctx.tenant_id,
            )
        )
        sp = sp_res.scalar_one_or_none()
        if sp is None:
            raise HTTPException(status_code=404, detail="Aluno não encontrado neste workspace.")
        student_phone = sp.user.phone_e164
        student_name = sp.user.full_name

    plan = WorkoutPlan(
        tenant_id=ctx.tenant_id,
        student_id=body.student_id,
        title=body.title,
        goal=body.goal,
        notes=body.notes,
        is_template=body.is_template,
        valid_from=body.valid_from,
        valid_until=body.valid_until,
    )
    db.add(plan)
    await db.flush()

    for day_idx, day_in in enumerate(body.days):
        w_day = WorkoutDay(
            tenant_id=ctx.tenant_id,
            workout_plan_id=plan.id,
            code=day_in.code,
            name=day_in.name,
            sort_order=day_in.sort_order if day_in.sort_order else day_idx,
        )
        db.add(w_day)
        await db.flush()

        for item_idx, item_in in enumerate(day_in.items):
            ex_check = await db.execute(
                select(Exercise.id).where(Exercise.id == item_in.exercise_id, Exercise.tenant_id == ctx.tenant_id)
            )
            if ex_check.scalar_one_or_none() is None:
                raise HTTPException(status_code=400, detail=f"Exercício {item_in.exercise_id} inválido.")

            db.add(
                WorkoutItem(
                    tenant_id=ctx.tenant_id,
                    workout_day_id=w_day.id,
                    exercise_id=item_in.exercise_id,
                    sort_order=item_in.sort_order if item_in.sort_order else item_idx,
                    sets=item_in.sets,
                    reps=item_in.reps,
                    target_load_kg=item_in.target_load_kg,
                    rest_seconds=item_in.rest_seconds,
                    technique_notes=item_in.technique_notes,
                )
            )

    await db.commit()

    if body.notify_whatsapp and student_phone:
        wa_service = WhatsAppService(db)
        await wa_service.send_notification(
            tenant_id=ctx.tenant_id,
            recipient_phone=student_phone,
            text=f"Olá {student_name}! Sua nova ficha '{plan.title}' já está disponível no aplicativo.",
            event_type="workout_assigned",
            template_name="nova_ficha_disponivel",
        )

    return await _load_plan_out(db, plan.id, ctx.tenant_id)


@router.put("/workout-plans/{plan_id}", response_model=WorkoutPlanOut)
async def update_workout_plan(
    plan_id: str,
    body: WorkoutPlanUpdate,
    ctx: AuthContext = Depends(require_trainer),
    db: AsyncSession = Depends(get_db_session),
) -> WorkoutPlanOut:
    res = await db.execute(
        select(WorkoutPlan).where(WorkoutPlan.id == plan_id, WorkoutPlan.tenant_id == ctx.tenant_id)
    )
    plan = res.scalar_one_or_none()
    if plan is None:
        raise HTTPException(status_code=404, detail="Ficha de treino não encontrada.")

    provided = body.model_fields_set
    if "title" in provided and body.title is not None:
        plan.title = body.title
    if "student_id" in provided:
        if body.student_id:
            sp_check = await db.execute(
                select(StudentProfile.id).where(
                    StudentProfile.id == body.student_id,
                    StudentProfile.tenant_id == ctx.tenant_id,
                )
            )
            if sp_check.scalar_one_or_none() is None:
                raise HTTPException(status_code=404, detail="Aluno selecionado não pertence a este workspace.")
        plan.student_id = body.student_id
    if "goal" in provided:
        plan.goal = body.goal
    if "notes" in provided:
        plan.notes = body.notes
    if "is_active" in provided and body.is_active is not None:
        plan.is_active = body.is_active

    await db.commit()
    return await _load_plan_out(db, plan.id, ctx.tenant_id)


@router.delete("/workout-plans/{plan_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_workout_plan(
    plan_id: str,
    ctx: AuthContext = Depends(require_trainer),
    db: AsyncSession = Depends(get_db_session),
) -> None:
    res = await db.execute(
        select(WorkoutPlan)
        .where(WorkoutPlan.id == plan_id, WorkoutPlan.tenant_id == ctx.tenant_id)
        .options(selectinload(WorkoutPlan.days).selectinload(WorkoutDay.items))
    )
    plan = res.scalar_one_or_none()
    if plan is None:
        raise HTTPException(status_code=404, detail="Ficha de treino não encontrada.")
    await db.delete(plan)
    await db.commit()


@router.post("/workout-plans/{plan_id}/days", response_model=WorkoutDayOut, status_code=status.HTTP_201_CREATED)
async def add_workout_day(
    plan_id: str,
    body: WorkoutDayCreate,
    ctx: AuthContext = Depends(require_trainer),
    db: AsyncSession = Depends(get_db_session),
) -> WorkoutDayOut:
    plan_res = await db.execute(
        select(WorkoutPlan).where(WorkoutPlan.id == plan_id, WorkoutPlan.tenant_id == ctx.tenant_id)
    )
    if plan_res.scalar_one_or_none() is None:
        raise HTTPException(status_code=404, detail="Ficha de treino não encontrada.")

    w_day = WorkoutDay(
        tenant_id=ctx.tenant_id,
        workout_plan_id=plan_id,
        code=body.code,
        name=body.name,
        sort_order=body.sort_order,
    )
    db.add(w_day)
    await db.commit()

    reloaded = await db.execute(
        select(WorkoutDay)
        .where(WorkoutDay.id == w_day.id)
        .options(selectinload(WorkoutDay.items).selectinload(WorkoutItem.exercise))
    )
    return WorkoutDayOut.model_validate(reloaded.scalar_one())


@router.put("/workout-days/{day_id}", response_model=WorkoutDayOut)
async def update_workout_day(
    day_id: str,
    body: WorkoutDayUpdate,
    ctx: AuthContext = Depends(require_trainer),
    db: AsyncSession = Depends(get_db_session),
) -> WorkoutDayOut:
    res = await db.execute(
        select(WorkoutDay).where(WorkoutDay.id == day_id, WorkoutDay.tenant_id == ctx.tenant_id)
    )
    w_day = res.scalar_one_or_none()
    if w_day is None:
        raise HTTPException(status_code=404, detail="Divisão de treino não encontrada.")

    if body.code is not None:
        w_day.code = body.code
    if body.name is not None:
        w_day.name = body.name
    if body.sort_order is not None:
        w_day.sort_order = body.sort_order

    await db.commit()
    reloaded = await db.execute(
        select(WorkoutDay)
        .where(WorkoutDay.id == w_day.id)
        .options(selectinload(WorkoutDay.items).selectinload(WorkoutItem.exercise))
    )
    return WorkoutDayOut.model_validate(reloaded.scalar_one())


@router.delete("/workout-days/{day_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_workout_day(
    day_id: str,
    ctx: AuthContext = Depends(require_trainer),
    db: AsyncSession = Depends(get_db_session),
) -> None:
    res = await db.execute(
        select(WorkoutDay)
        .where(WorkoutDay.id == day_id, WorkoutDay.tenant_id == ctx.tenant_id)
        .options(selectinload(WorkoutDay.items))
    )
    w_day = res.scalar_one_or_none()
    if w_day is None:
        raise HTTPException(status_code=404, detail="Divisão de treino não encontrada.")
    await db.delete(w_day)
    await db.commit()


@router.post("/workout-days/{day_id}/items", response_model=WorkoutItemOut, status_code=status.HTTP_201_CREATED)
async def add_workout_item(
    day_id: str,
    body: WorkoutItemCreate,
    ctx: AuthContext = Depends(require_trainer),
    db: AsyncSession = Depends(get_db_session),
) -> WorkoutItemOut:
    day_res = await db.execute(
        select(WorkoutDay)
        .where(WorkoutDay.id == day_id, WorkoutDay.tenant_id == ctx.tenant_id)
        .options(selectinload(WorkoutDay.items))
    )
    w_day = day_res.scalar_one_or_none()
    if w_day is None:
        raise HTTPException(status_code=404, detail="Divisão de treino não encontrada.")

    ex_res = await db.execute(
        select(Exercise).where(Exercise.id == body.exercise_id, Exercise.tenant_id == ctx.tenant_id)
    )
    if ex_res.scalar_one_or_none() is None:
        raise HTTPException(status_code=404, detail="Exercício não encontrado na biblioteca.")

    next_order = body.sort_order if body.sort_order > 0 else (len(w_day.items) + 1)
    item = WorkoutItem(
        tenant_id=ctx.tenant_id,
        workout_day_id=day_id,
        exercise_id=body.exercise_id,
        sort_order=next_order,
        sets=body.sets,
        reps=body.reps,
        target_load_kg=body.target_load_kg,
        rest_seconds=body.rest_seconds,
        technique_notes=body.technique_notes,
    )
    db.add(item)
    await db.commit()

    reloaded = await db.execute(
        select(WorkoutItem).where(WorkoutItem.id == item.id).options(selectinload(WorkoutItem.exercise))
    )
    return WorkoutItemOut.model_validate(reloaded.scalar_one())


@router.put("/workout-items/{item_id}", response_model=WorkoutItemOut)
async def update_workout_item(
    item_id: str,
    body: WorkoutItemUpdate,
    ctx: AuthContext = Depends(require_trainer),
    db: AsyncSession = Depends(get_db_session),
) -> WorkoutItemOut:
    res = await db.execute(
        select(WorkoutItem).where(WorkoutItem.id == item_id, WorkoutItem.tenant_id == ctx.tenant_id)
    )
    item = res.scalar_one_or_none()
    if item is None:
        raise HTTPException(status_code=404, detail="Exercício da ficha não encontrado.")

    provided = body.model_fields_set
    if "exercise_id" in provided and body.exercise_id is not None:
        ex_check = await db.execute(
            select(Exercise.id).where(Exercise.id == body.exercise_id, Exercise.tenant_id == ctx.tenant_id)
        )
        if ex_check.scalar_one_or_none() is None:
            raise HTTPException(status_code=404, detail="Exercício selecionado inválido.")
        item.exercise_id = body.exercise_id
    if "sort_order" in provided and body.sort_order is not None:
        item.sort_order = body.sort_order
    if "sets" in provided and body.sets is not None:
        item.sets = body.sets
    if "reps" in provided and body.reps is not None:
        item.reps = body.reps
    if "target_load_kg" in provided:
        item.target_load_kg = body.target_load_kg
    if "rest_seconds" in provided and body.rest_seconds is not None:
        item.rest_seconds = body.rest_seconds
    if "technique_notes" in provided:
        item.technique_notes = body.technique_notes

    await db.commit()
    reloaded = await db.execute(
        select(WorkoutItem).where(WorkoutItem.id == item.id).options(selectinload(WorkoutItem.exercise))
    )
    return WorkoutItemOut.model_validate(reloaded.scalar_one())


@router.delete("/workout-items/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_workout_item(
    item_id: str,
    ctx: AuthContext = Depends(require_trainer),
    db: AsyncSession = Depends(get_db_session),
) -> None:
    res = await db.execute(
        select(WorkoutItem).where(WorkoutItem.id == item_id, WorkoutItem.tenant_id == ctx.tenant_id)
    )
    item = res.scalar_one_or_none()
    if item is None:
        raise HTTPException(status_code=404, detail="Exercício da ficha não encontrado.")
    await db.delete(item)
    await db.commit()


# ============================================================================
# ACOMPANHAMENTO ONLINE (HISTÓRICO E FEEDBACK)
# ============================================================================
@router.get("/workout-logs", response_model=list[WorkoutLogOut])
async def list_workout_logs(
    student_id: str | None = Query(default=None),
    ctx: AuthContext = Depends(get_auth_context),
    db: AsyncSession = Depends(get_db_session),
) -> list[WorkoutLogOut]:
    stmt = (
        select(WorkoutLog)
        .where(WorkoutLog.tenant_id == ctx.tenant_id)
        .options(selectinload(WorkoutLog.set_logs))
    )
    if ctx.role == "student":
        stmt = stmt.where(WorkoutLog.student_id == ctx.student_profile_id)
    elif student_id:
        stmt = stmt.where(WorkoutLog.student_id == student_id)

    res = await db.execute(stmt.order_by(WorkoutLog.completed_at.desc()))
    return [WorkoutLogOut.model_validate(log) for log in res.scalars().all()]


@router.post("/workout-logs", response_model=WorkoutLogOut, status_code=status.HTTP_201_CREATED)
async def create_workout_log(
    body: WorkoutLogCreate,
    ctx: AuthContext = Depends(get_auth_context),
    db: AsyncSession = Depends(get_db_session),
) -> WorkoutLogOut:
    target_student_id = ctx.student_profile_id if ctx.role == "student" else body.student_id
    if not target_student_id:
        raise HTTPException(status_code=400, detail="Informe o aluno para registrar o acompanhamento.")

    w_log = WorkoutLog(
        tenant_id=ctx.tenant_id,
        student_id=target_student_id,
        workout_day_id=body.workout_day_id,
        duration_minutes=body.duration_minutes,
        rpe=body.rpe,
        student_feedback=body.student_feedback,
        pain_report=body.pain_report,
    )
    db.add(w_log)
    await db.flush()

    for s_in in body.set_logs:
        db.add(
            WorkoutSetLog(
                tenant_id=ctx.tenant_id,
                workout_log_id=w_log.id,
                exercise_id=s_in.exercise_id,
                set_number=s_in.set_number,
                reps_done=s_in.reps_done,
                load_kg=s_in.load_kg,
                form_check_video_url=s_in.form_check_video_url,
            )
        )

    await db.commit()
    reloaded = await db.execute(
        select(WorkoutLog).where(WorkoutLog.id == w_log.id).options(selectinload(WorkoutLog.set_logs))
    )
    return WorkoutLogOut.model_validate(reloaded.scalar_one())


@router.patch("/workout-logs/{log_id}/reply", response_model=WorkoutLogOut)
async def reply_to_workout_log(
    log_id: str,
    body: TrainerReplyRequest,
    ctx: AuthContext = Depends(require_trainer),
    db: AsyncSession = Depends(get_db_session),
) -> WorkoutLogOut:
    res = await db.execute(
        select(WorkoutLog)
        .where(WorkoutLog.id == log_id, WorkoutLog.tenant_id == ctx.tenant_id)
        .options(selectinload(WorkoutLog.set_logs))
    )
    w_log = res.scalar_one_or_none()
    if w_log is None:
        raise HTTPException(status_code=404, detail="Registro de treino não encontrado.")

    w_log.trainer_reply = body.trainer_reply
    await db.commit()
    await db.refresh(w_log)
    return WorkoutLogOut.model_validate(w_log)
