from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import AuthContext, get_auth_context, require_trainer
from app.core.database import get_db_session
from app.core.security import hash_password
from app.models.entities import StudentProfile, User
from app.schemas.api_schemas import StudentCreateRequest, StudentOut

router = APIRouter(prefix="/students", tags=["Alunos & Anamnese"])


def _to_student_out(profile: StudentProfile) -> StudentOut:
    return StudentOut(
        id=profile.id,
        user_id=profile.user_id,
        full_name=profile.user.full_name,
        email=profile.user.email,
        phone_e164=profile.user.phone_e164,
        birth_date=profile.birth_date,
        goals=profile.goals,
        restrictions=profile.restrictions,
        anamnesis_data=profile.anamnesis_data or {},
        is_active=profile.is_active,
    )


@router.get("", response_model=list[StudentOut])
async def list_students(
    ctx: AuthContext = Depends(get_auth_context),
    db: AsyncSession = Depends(get_db_session),
) -> list[StudentOut]:
    stmt = select(StudentProfile).where(StudentProfile.tenant_id == ctx.tenant_id)
    if ctx.role == "student":
        stmt = stmt.where(StudentProfile.id == ctx.student_profile_id)
    res = await db.execute(stmt.order_by(StudentProfile.created_at.desc()))
    return [_to_student_out(sp) for sp in res.scalars().all()]


@router.post("", response_model=StudentOut, status_code=status.HTTP_201_CREATED)
async def create_student(
    body: StudentCreateRequest,
    ctx: AuthContext = Depends(require_trainer),
    db: AsyncSession = Depends(get_db_session),
) -> StudentOut:
    dup = await db.execute(
        select(User).where(User.tenant_id == ctx.tenant_id, User.email == body.email.lower())
    )
    if dup.scalar_one_or_none() is not None:
        raise HTTPException(status_code=400, detail="Já existe um aluno com este e-mail neste workspace.")

    student_user = User(
        tenant_id=ctx.tenant_id,
        role="student",
        full_name=body.full_name,
        email=body.email.lower(),
        phone_e164=body.phone_e164,
        password_hash=hash_password(body.password),
    )
    db.add(student_user)
    await db.flush()

    profile = StudentProfile(
        tenant_id=ctx.tenant_id,
        user_id=student_user.id,
        birth_date=body.birth_date,
        goals=body.goals,
        restrictions=body.restrictions,
        anamnesis_data=body.anamnesis_data,
    )
    db.add(profile)
    await db.commit()
    await db.refresh(profile)
    return _to_student_out(profile)
