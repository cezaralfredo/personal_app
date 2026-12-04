from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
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
    PresignedVideoRequest,
    PresignedVideoResponse,
    TrainerReplyRequest,
    WorkoutLogCreate,
    WorkoutLogOut,
    WorkoutPlanCreate,
    WorkoutPlanOut,
)
from app.services.storage import generate_video_upload_url
from app.services.whatsapp.router import WhatsAppService

router = APIRouter(tags=["Fichas, Vídeos & Acompanhamento Online"])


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
    ex = Exercise(
        tenant_id=ctx.tenant_id,
        name=body.name,
        muscle_group=body.muscle_group,
        equipment=body.equipment,
        instructions=body.instructions,
        video_url=body.video_url,
        video_provider=body.video_provider,
        thumbnail_url=body.thumbnail_url,
    )
    db.add(ex)
    await db.commit()
    await db.refresh(ex)
    return ExerciseOut.model_validate(ex)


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

    reloaded = await db.execute(
        select(WorkoutPlan)
        .where(WorkoutPlan.id == plan.id)
        .options(selectinload(WorkoutPlan.days).selectinload(WorkoutDay.items).selectinload(WorkoutItem.exercise))
    )
    return WorkoutPlanOut.model_validate(reloaded.scalar_one())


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
