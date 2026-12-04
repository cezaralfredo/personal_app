from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import AuthContext, get_auth_context
from app.core.database import get_db_session
from app.core.security import create_access_token, hash_password, verify_password
from app.models.entities import StudentProfile, Tenant, User
from app.schemas.api_schemas import (
    AuthTokenResponse,
    LoginRequest,
    TenantOut,
    TenantRegisterRequest,
    UserOut,
)

router = APIRouter(prefix="/auth", tags=["Autenticação & Tenants"])


@router.post("/register-tenant", response_model=AuthTokenResponse, status_code=status.HTTP_201_CREATED)
async def register_tenant(
    body: TenantRegisterRequest,
    db: AsyncSession = Depends(get_db_session),
) -> AuthTokenResponse:
    existing_slug = await db.execute(select(Tenant).where(Tenant.slug == body.tenant_slug))
    if existing_slug.scalar_one_or_none() is not None:
        raise HTTPException(status_code=400, detail="Este identificador (slug) já está em uso.")

    tenant = Tenant(
        name=body.tenant_name,
        slug=body.tenant_slug,
        primary_color=body.primary_color,
        plan_tier="pro",
    )
    db.add(tenant)
    await db.flush()

    trainer = User(
        tenant_id=tenant.id,
        role="trainer",
        full_name=body.trainer_name,
        email=body.trainer_email.lower(),
        phone_e164=body.trainer_phone_e164,
        password_hash=hash_password(body.trainer_password),
    )
    db.add(trainer)
    await db.commit()
    await db.refresh(tenant)
    await db.refresh(trainer)

    token = create_access_token(user_id=trainer.id, tenant_id=tenant.id, role=trainer.role)
    return AuthTokenResponse(
        access_token=token,
        user=UserOut.model_validate(trainer),
        tenant=TenantOut.model_validate(tenant),
    )


@router.post("/login", response_model=AuthTokenResponse)
async def login(
    body: LoginRequest,
    db: AsyncSession = Depends(get_db_session),
) -> AuthTokenResponse:
    stmt = select(User).where(User.email == body.email.lower(), User.is_active.is_(True))
    if body.tenant_slug:
        tenant_res = await db.execute(select(Tenant).where(Tenant.slug == body.tenant_slug))
        tenant_filter = tenant_res.scalar_one_or_none()
        if tenant_filter is None:
            raise HTTPException(status_code=401, detail="Workspace (Personal) não encontrado.")
        stmt = stmt.where(User.tenant_id == tenant_filter.id)

    res = await db.execute(stmt)
    users = list(res.scalars().all())
    matched_user: User | None = None
    for candidate in users:
        if verify_password(body.password, candidate.password_hash):
            matched_user = candidate
            break

    if matched_user is None:
        raise HTTPException(status_code=401, detail="E-mail ou senha inválidos.")

    tenant: Tenant | None = None
    if matched_user.tenant_id:
        t_res = await db.execute(select(Tenant).where(Tenant.id == matched_user.tenant_id))
        tenant = t_res.scalar_one_or_none()

    student_profile_id: str | None = None
    if matched_user.role == "student":
        sp_res = await db.execute(select(StudentProfile.id).where(StudentProfile.user_id == matched_user.id))
        student_profile_id = sp_res.scalar_one_or_none()

    token = create_access_token(
        user_id=matched_user.id,
        tenant_id=matched_user.tenant_id,
        role=matched_user.role,
    )
    return AuthTokenResponse(
        access_token=token,
        user=UserOut.model_validate(matched_user),
        tenant=TenantOut.model_validate(tenant) if tenant else None,
        student_profile_id=student_profile_id,
    )


@router.get("/me", response_model=AuthTokenResponse)
async def me(
    ctx: AuthContext = Depends(get_auth_context),
    db: AsyncSession = Depends(get_db_session),
) -> AuthTokenResponse:
    t_res = await db.execute(select(Tenant).where(Tenant.id == ctx.tenant_id))
    tenant = t_res.scalar_one_or_none()
    token = create_access_token(user_id=ctx.user.id, tenant_id=ctx.tenant_id, role=ctx.role)
    return AuthTokenResponse(
        access_token=token,
        user=UserOut.model_validate(ctx.user),
        tenant=TenantOut.model_validate(tenant) if tenant else None,
        student_profile_id=ctx.student_profile_id,
    )
