from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import AuthContext, get_auth_context, require_trainer
from app.core.database import get_db_session
from app.models.entities import Appointment, RescheduleRequest, StudentProfile, User
from app.schemas.api_schemas import (
    AppointmentCreate,
    AppointmentOut,
    AppointmentStatusUpdate,
    RescheduleRequestCreate,
    RescheduleRequestOut,
    RescheduleResolveRequest,
)
from app.services.whatsapp.router import WhatsAppService

router = APIRouter(prefix="/appointments", tags=["Agendamento & Remarcação"])


@router.get("", response_model=list[AppointmentOut])
async def list_appointments(
    student_id: str | None = Query(default=None),
    ctx: AuthContext = Depends(get_auth_context),
    db: AsyncSession = Depends(get_db_session),
) -> list[AppointmentOut]:
    stmt = select(Appointment).where(Appointment.tenant_id == ctx.tenant_id)
    if ctx.role == "student":
        stmt = stmt.where(Appointment.student_id == ctx.student_profile_id)
    elif student_id:
        stmt = stmt.where(Appointment.student_id == student_id)

    res = await db.execute(stmt.order_by(Appointment.starts_at.asc()))
    return [AppointmentOut.model_validate(a) for a in res.scalars().all()]


@router.post("", response_model=AppointmentOut, status_code=status.HTTP_201_CREATED)
async def create_appointment(
    body: AppointmentCreate,
    ctx: AuthContext = Depends(require_trainer),
    db: AsyncSession = Depends(get_db_session),
) -> AppointmentOut:
    """Agendamento sob responsabilidade exclusiva do Personal Trainer."""
    if body.ends_at <= body.starts_at:
        raise HTTPException(status_code=400, detail="O horário de término deve ser posterior ao início.")

    sp_res = await db.execute(
        select(StudentProfile).where(
            StudentProfile.id == body.student_id,
            StudentProfile.tenant_id == ctx.tenant_id,
        )
    )
    sp = sp_res.scalar_one_or_none()
    if sp is None:
        raise HTTPException(status_code=404, detail="Aluno não encontrado neste workspace.")

    appt = Appointment(
        tenant_id=ctx.tenant_id,
        student_id=body.student_id,
        starts_at=body.starts_at,
        ends_at=body.ends_at,
        session_type=body.session_type,
        location_or_link=body.location_or_link,
        notes=body.notes,
    )
    db.add(appt)
    await db.commit()
    await db.refresh(appt)

    if body.notify_whatsapp and sp.user.phone_e164:
        wa_service = WhatsAppService(db)
        formatted_date = body.starts_at.strftime("%d/%m/%Y às %H:%M")
        await wa_service.send_notification(
            tenant_id=ctx.tenant_id,
            recipient_phone=sp.user.phone_e164,
            text=f"Olá {sp.user.full_name}! Seu treino foi agendado pelo personal para {formatted_date}.",
            event_type="class_scheduled",
            template_name="lembrete_agendamento",
        )

    return AppointmentOut.model_validate(appt)


@router.patch("/{appointment_id}", response_model=AppointmentOut)
async def update_appointment(
    appointment_id: str,
    body: AppointmentStatusUpdate,
    ctx: AuthContext = Depends(require_trainer),
    db: AsyncSession = Depends(get_db_session),
) -> AppointmentOut:
    res = await db.execute(
        select(Appointment).where(
            Appointment.id == appointment_id,
            Appointment.tenant_id == ctx.tenant_id,
        )
    )
    appt = res.scalar_one_or_none()
    if appt is None:
        raise HTTPException(status_code=404, detail="Agendamento não encontrado.")

    appt.status = body.status
    if body.starts_at:
        appt.starts_at = body.starts_at
    if body.ends_at:
        appt.ends_at = body.ends_at
    if body.notes is not None:
        appt.notes = body.notes

    await db.commit()
    await db.refresh(appt)
    return AppointmentOut.model_validate(appt)


@router.post(
    "/{appointment_id}/request-reschedule",
    response_model=RescheduleRequestOut,
    status_code=status.HTTP_201_CREATED,
)
async def request_reschedule(
    appointment_id: str,
    body: RescheduleRequestCreate,
    ctx: AuthContext = Depends(get_auth_context),
    db: AsyncSession = Depends(get_db_session),
) -> RescheduleRequestOut:
    """Fluxo do aluno entrando em contato para solicitar remarcação ao personal."""
    stmt = select(Appointment).where(
        Appointment.id == appointment_id,
        Appointment.tenant_id == ctx.tenant_id,
    )
    if ctx.role == "student":
        stmt = stmt.where(Appointment.student_id == ctx.student_profile_id)

    res = await db.execute(stmt)
    appt = res.scalar_one_or_none()
    if appt is None:
        raise HTTPException(status_code=404, detail="Agendamento não encontrado.")

    appt.status = "reschedule_requested"

    trainer_res = await db.execute(
        select(User).where(User.tenant_id == ctx.tenant_id, User.role == "trainer").limit(1)
    )
    trainer = trainer_res.scalar_one_or_none()

    req = RescheduleRequest(
        tenant_id=ctx.tenant_id,
        appointment_id=appt.id,
        student_id=appt.student_id,
        reason=body.reason,
        suggested_slots=body.suggested_slots,
    )
    db.add(req)
    await db.commit()
    await db.refresh(req)

    if trainer and trainer.phone_e164:
        wa_service = WhatsAppService(db)
        date_str = appt.starts_at.strftime("%d/%m às %H:%M")
        notified = await wa_service.send_notification(
            tenant_id=ctx.tenant_id,
            recipient_phone=trainer.phone_e164,
            text=(
                f"Solicitação de remarcação de {ctx.user.full_name} ({date_str}). "
                f"Motivo: {body.reason}. Sugestão: {body.suggested_slots or 'A combinar'}."
            ),
            event_type="reschedule_request",
        )
        if notified:
            req.whatsapp_notified = True
            await db.commit()
            await db.refresh(req)

    return RescheduleRequestOut.model_validate(req)


@router.get("/reschedule-requests", response_model=list[RescheduleRequestOut])
async def list_reschedule_requests(
    ctx: AuthContext = Depends(get_auth_context),
    db: AsyncSession = Depends(get_db_session),
) -> list[RescheduleRequestOut]:
    stmt = select(RescheduleRequest).where(RescheduleRequest.tenant_id == ctx.tenant_id)
    if ctx.role == "student":
        stmt = stmt.where(RescheduleRequest.student_id == ctx.student_profile_id)
    res = await db.execute(stmt.order_by(RescheduleRequest.created_at.desc()))
    return [RescheduleRequestOut.model_validate(r) for r in res.scalars().all()]


@router.post("/reschedule-requests/{request_id}/resolve", response_model=RescheduleRequestOut)
async def resolve_reschedule_request(
    request_id: str,
    body: RescheduleResolveRequest,
    ctx: AuthContext = Depends(require_trainer),
    db: AsyncSession = Depends(get_db_session),
) -> RescheduleRequestOut:
    res = await db.execute(
        select(RescheduleRequest).where(
            RescheduleRequest.id == request_id,
            RescheduleRequest.tenant_id == ctx.tenant_id,
        )
    )
    req = res.scalar_one_or_none()
    if req is None:
        raise HTTPException(status_code=404, detail="Solicitação não encontrada.")

    appt_res = await db.execute(select(Appointment).where(Appointment.id == req.appointment_id))
    appt = appt_res.scalar_one_or_none()

    req.status = body.status
    req.trainer_response = body.trainer_response
    req.resolved_at = datetime.now(timezone.utc)

    if appt:
        if body.status == "approved" and body.new_starts_at and body.new_ends_at:
            appt.starts_at = body.new_starts_at
            appt.ends_at = body.new_ends_at
        appt.status = "scheduled"

    await db.commit()
    await db.refresh(req)
    return RescheduleRequestOut.model_validate(req)
