from dataclasses import dataclass
from fastapi import Depends, HTTPException, Query, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
import jwt
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import apply_postgres_tenant_rls, get_db_session
from app.core.security import decode_access_token
from app.models.entities import StudentProfile, User

bearer_scheme = HTTPBearer(auto_error=False)


@dataclass
class AuthContext:
    user: User
    tenant_id: str
    role: str
    student_profile_id: str | None = None


async def get_auth_context(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    token_query: str | None = Query(default=None, alias="token"),
    db: AsyncSession = Depends(get_db_session),
) -> AuthContext:
    raw_token = credentials.credentials if credentials else token_query
    if not raw_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token de autenticação ausente.",
        )

    try:
        payload = decode_access_token(raw_token)
    except jwt.PyJWTError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"Token inválido ou expirado: {exc}",
        ) from exc

    user_id = payload.get("sub")
    tenant_id = payload.get("tenant_id")
    if not user_id or not tenant_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Contexto de tenant inválido no token.",
        )

    await apply_postgres_tenant_rls(db, str(tenant_id))

    result = await db.execute(
        select(User).where(User.id == str(user_id), User.tenant_id == str(tenant_id), User.is_active.is_(True))
    )
    user = result.scalar_one_or_none()
    if user is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Usuário não encontrado ou inativo.")

    student_profile_id: str | None = None
    if user.role == "student":
        sp_res = await db.execute(
            select(StudentProfile.id).where(
                StudentProfile.user_id == user.id,
                StudentProfile.tenant_id == str(tenant_id),
            )
        )
        student_profile_id = sp_res.scalar_one_or_none()

    return AuthContext(
        user=user,
        tenant_id=str(tenant_id),
        role=user.role,
        student_profile_id=student_profile_id,
    )


async def require_trainer(ctx: AuthContext = Depends(get_auth_context)) -> AuthContext:
    if ctx.role not in ("trainer", "super_admin"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Apenas o Personal Trainer tem permissão para esta operação.",
        )
    return ctx
