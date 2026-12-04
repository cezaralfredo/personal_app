from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import AuthContext, get_auth_context, require_trainer
from app.core.database import get_db_session
from app.models.entities import StudentNote, StudentProfile
from app.schemas.api_schemas import StudentNoteCreate, StudentNoteOut

router = APIRouter(prefix="/notes", tags=["Área de Informações & Anotações"])


@router.get("", response_model=list[StudentNoteOut])
async def list_notes(
    student_id: str | None = Query(default=None),
    ctx: AuthContext = Depends(get_auth_context),
    db: AsyncSession = Depends(get_db_session),
) -> list[StudentNoteOut]:
    stmt = select(StudentNote).where(StudentNote.tenant_id == ctx.tenant_id)

    if ctx.role == "student":
        # Alunos NUNCA enxergam anotações privadas do personal (`private_trainer`)
        stmt = stmt.where(
            StudentNote.student_id == ctx.student_profile_id,
            StudentNote.visibility == "shared_student",
        )
    elif student_id:
        stmt = stmt.where(StudentNote.student_id == student_id)

    res = await db.execute(stmt.order_by(StudentNote.is_pinned.desc(), StudentNote.created_at.desc()))
    return [StudentNoteOut.model_validate(n) for n in res.scalars().all()]


@router.post("", response_model=StudentNoteOut, status_code=status.HTTP_201_CREATED)
async def create_note(
    body: StudentNoteCreate,
    ctx: AuthContext = Depends(require_trainer),
    db: AsyncSession = Depends(get_db_session),
) -> StudentNoteOut:
    sp_res = await db.execute(
        select(StudentProfile.id).where(
            StudentProfile.id == body.student_id,
            StudentProfile.tenant_id == ctx.tenant_id,
        )
    )
    if sp_res.scalar_one_or_none() is None:
        raise HTTPException(status_code=404, detail="Aluno não encontrado neste workspace.")

    note = StudentNote(
        tenant_id=ctx.tenant_id,
        student_id=body.student_id,
        author_user_id=ctx.user.id,
        visibility=body.visibility,
        category=body.category,
        title=body.title,
        content=body.content,
        is_pinned=body.is_pinned,
    )
    db.add(note)
    await db.commit()
    await db.refresh(note)
    return StudentNoteOut.model_validate(note)


@router.delete("/{note_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_note(
    note_id: str,
    ctx: AuthContext = Depends(require_trainer),
    db: AsyncSession = Depends(get_db_session),
) -> None:
    res = await db.execute(
        select(StudentNote).where(StudentNote.id == note_id, StudentNote.tenant_id == ctx.tenant_id)
    )
    note = res.scalar_one_or_none()
    if note is None:
        raise HTTPException(status_code=404, detail="Anotação não encontrada.")
    await db.delete(note)
    await db.commit()
