from datetime import date, datetime
from typing import Any, Literal
from pydantic import BaseModel, ConfigDict, EmailStr, Field


# ============================================================================
# AUTH & TENANTS
# ============================================================================
class LoginRequest(BaseModel):
    email: EmailStr
    password: str
    tenant_slug: str | None = None


class TenantOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    name: str
    slug: str
    logo_url: str | None = None
    primary_color: str
    plan_tier: str


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    tenant_id: str | None = None
    role: str
    full_name: str
    email: str
    phone_e164: str | None = None


class AuthTokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut
    tenant: TenantOut | None = None
    student_profile_id: str | None = None


class TenantRegisterRequest(BaseModel):
    tenant_name: str = Field(..., min_length=2, max_length=150)
    tenant_slug: str = Field(..., min_length=2, max_length=80, pattern=r"^[a-z0-9-]+$")
    primary_color: str = "#10b981"
    trainer_name: str = Field(..., min_length=2, max_length=150)
    trainer_email: EmailStr
    trainer_phone_e164: str | None = None
    trainer_password: str = Field(..., min_length=6)


# ============================================================================
# ALUNOS
# ============================================================================
class StudentCreateRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=150)
    email: EmailStr
    phone_e164: str | None = None
    password: str = Field(default="aluno123", min_length=6)
    birth_date: date | None = None
    goals: str | None = None
    restrictions: str | None = None
    anamnesis_data: dict[str, Any] = Field(default_factory=dict)


class StudentOut(BaseModel):
    id: str
    user_id: str
    full_name: str
    email: str
    phone_e164: str | None = None
    birth_date: date | None = None
    goals: str | None = None
    restrictions: str | None = None
    anamnesis_data: dict[str, Any]
    is_active: bool


# ============================================================================
# EXERCÍCIOS, VÍDEOS & FICHAS DE TREINO
# ============================================================================
class ExerciseCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=160)
    muscle_group: str = Field(..., min_length=2, max_length=80)
    equipment: str | None = None
    instructions: str | None = None
    video_url: str | None = None
    video_provider: Literal["r2_upload", "youtube", "vimeo", "external"] = "youtube"
    thumbnail_url: str | None = None


class ExerciseUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=160)
    muscle_group: str | None = Field(default=None, min_length=2, max_length=80)
    equipment: str | None = None
    instructions: str | None = None
    video_url: str | None = None
    video_provider: Literal["r2_upload", "youtube", "vimeo", "external"] | None = None
    thumbnail_url: str | None = None


class ExerciseOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    name: str
    muscle_group: str
    equipment: str | None = None
    instructions: str | None = None
    video_url: str | None = None
    video_provider: str
    thumbnail_url: str | None = None


class PresignedVideoRequest(BaseModel):
    filename: str
    content_type: str = "video/mp4"


class PresignedVideoResponse(BaseModel):
    upload_url: str
    public_video_url: str
    object_key: str
    mode: str


class WorkoutItemCreate(BaseModel):
    exercise_id: str
    sort_order: int = 0
    sets: int = Field(default=3, ge=1, le=20)
    reps: str = "10-12"
    target_load_kg: float | None = None
    rest_seconds: int = Field(default=60, ge=0, le=600)
    technique_notes: str | None = None


class WorkoutDayCreate(BaseModel):
    code: str = Field(..., min_length=1, max_length=10)
    name: str = Field(..., min_length=2, max_length=120)
    sort_order: int = 0
    items: list[WorkoutItemCreate] = Field(default_factory=list)


class WorkoutPlanCreate(BaseModel):
    student_id: str | None = None
    title: str = Field(..., min_length=2, max_length=160)
    goal: str | None = None
    notes: str | None = None
    is_template: bool = False
    valid_from: date | None = None
    valid_until: date | None = None
    notify_whatsapp: bool = False
    days: list[WorkoutDayCreate] = Field(default_factory=list)


class WorkoutPlanUpdate(BaseModel):
    student_id: str | None = None
    title: str | None = Field(default=None, min_length=2, max_length=160)
    goal: str | None = None
    notes: str | None = None
    is_active: bool | None = None


class WorkoutDayUpdate(BaseModel):
    code: str | None = Field(default=None, min_length=1, max_length=10)
    name: str | None = Field(default=None, min_length=2, max_length=120)
    sort_order: int | None = None


class WorkoutItemUpdate(BaseModel):
    exercise_id: str | None = None
    sort_order: int | None = None
    sets: int | None = Field(default=None, ge=1, le=20)
    reps: str | None = None
    target_load_kg: float | None = None
    rest_seconds: int | None = Field(default=None, ge=0, le=600)
    technique_notes: str | None = None


class WorkoutItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    exercise_id: str
    sort_order: int
    sets: int
    reps: str
    target_load_kg: float | None = None
    rest_seconds: int
    technique_notes: str | None = None
    exercise: ExerciseOut


class WorkoutDayOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    code: str
    name: str
    sort_order: int
    items: list[WorkoutItemOut]


class WorkoutPlanOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    student_id: str | None = None
    title: str
    goal: str | None = None
    notes: str | None = None
    is_template: bool
    is_active: bool
    valid_from: date | None = None
    valid_until: date | None = None
    days: list[WorkoutDayOut]


# ============================================================================
# ACOMPANHAMENTO ONLINE (EXECUÇÃO DE TREINO E FEEDBACK)
# ============================================================================
class WorkoutSetLogCreate(BaseModel):
    exercise_id: str
    set_number: int = Field(..., ge=1)
    reps_done: int = Field(..., ge=0)
    load_kg: float | None = None
    form_check_video_url: str | None = None


class WorkoutLogCreate(BaseModel):
    student_id: str | None = None
    workout_day_id: str | None = None
    duration_minutes: int | None = Field(default=None, ge=1, le=360)
    rpe: int | None = Field(default=None, ge=1, le=10)
    student_feedback: str | None = None
    pain_report: str | None = None
    set_logs: list[WorkoutSetLogCreate] = Field(default_factory=list)


class TrainerReplyRequest(BaseModel):
    trainer_reply: str


class WorkoutSetLogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    exercise_id: str
    set_number: int
    reps_done: int
    load_kg: float | None = None
    form_check_video_url: str | None = None


class WorkoutLogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    student_id: str
    workout_day_id: str | None = None
    completed_at: datetime
    duration_minutes: int | None = None
    rpe: int | None = None
    student_feedback: str | None = None
    pain_report: str | None = None
    trainer_reply: str | None = None
    set_logs: list[WorkoutSetLogOut] = Field(default_factory=list)


# ============================================================================
# AGENDAMENTO & SOLICITAÇÃO DE REMARCAÇÃO
# ============================================================================
class AppointmentCreate(BaseModel):
    student_id: str
    starts_at: datetime
    ends_at: datetime
    session_type: Literal["in_person", "online", "assessment"] = "in_person"
    location_or_link: str | None = None
    notes: str | None = None
    notify_whatsapp: bool = False


class AppointmentStatusUpdate(BaseModel):
    status: Literal["scheduled", "completed", "cancelled", "missed"]
    starts_at: datetime | None = None
    ends_at: datetime | None = None
    notes: str | None = None


class AppointmentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    student_id: str
    starts_at: datetime
    ends_at: datetime
    session_type: str
    status: str
    location_or_link: str | None = None
    notes: str | None = None


class RescheduleRequestCreate(BaseModel):
    reason: str = Field(..., min_length=3, max_length=500)
    suggested_slots: str | None = None


class RescheduleResolveRequest(BaseModel):
    status: Literal["approved", "declined"]
    new_starts_at: datetime | None = None
    new_ends_at: datetime | None = None
    trainer_response: str | None = None


class RescheduleRequestOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    appointment_id: str
    student_id: str
    reason: str
    suggested_slots: str | None = None
    status: str
    trainer_response: str | None = None
    whatsapp_notified: bool
    created_at: datetime


# ============================================================================
# ANOTAÇÕES DIVERSAS (PRIVADAS DO PERSONAL vs COMPARTILHADAS)
# ============================================================================
class StudentNoteCreate(BaseModel):
    student_id: str
    visibility: Literal["private_trainer", "shared_student"] = "private_trainer"
    category: Literal["general", "clinical", "anamnesis", "guidelines", "nutrition"] = "general"
    title: str = Field(..., min_length=2, max_length=160)
    content: str = Field(..., min_length=1)
    is_pinned: bool = False


class StudentNoteOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    student_id: str
    visibility: str
    category: str
    title: str
    content: str
    is_pinned: bool
    created_at: datetime


# ============================================================================
# CONFIGURAÇÃO MULTI-PROVEDOR DO WHATSAPP
# ============================================================================
class WhatsAppConfigureRequest(BaseModel):
    provider: Literal["meta_official", "waha", "evolution"]
    display_phone: str | None = None
    # Campos específicos para Meta Cloud API
    meta_phone_number_id: str | None = None
    meta_waba_id: str | None = None
    meta_access_token: str | None = None
    # Campos opcionais caso o personal aponte instância customizada WAHA/Evolution
    custom_base_url: str | None = None
    custom_api_key: str | None = None


class WhatsAppConnectionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    tenant_id: str
    provider: str
    status: str
    session_name: str
    display_phone: str | None = None
    last_qr_base64: str | None = None
    last_error: str | None = None
    last_connected_at: datetime | None = None
    has_credentials: bool = False


class WhatsAppSendMessageRequest(BaseModel):
    recipient_phone: str
    message: str
    template_name: str | None = None
    template_language: str = "pt_BR"


class WhatsAppMessageLogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    provider: str
    provider_message_id: str | None = None
    direction: str
    event_type: str
    recipient_phone: str
    body_preview: str | None = None
    status: str
    error_message: str | None = None
    created_at: datetime
