from datetime import datetime, timedelta, timezone
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import hash_password
from app.models.entities import (
    Appointment,
    Exercise,
    StudentNote,
    StudentProfile,
    Tenant,
    User,
    WorkoutDay,
    WorkoutItem,
    WorkoutPlan,
)


async def seed_demo_anchor_tenant(db: AsyncSession) -> None:
    """
    Cria os dados iniciais do cliente âncora (Daniel Personal) em ambiente de desenvolvimento
    caso o banco ainda esteja vazio.
    """
    existing = await db.execute(select(Tenant).where(Tenant.slug == "daniel-personal"))
    if existing.scalar_one_or_none() is not None:
        return

    tenant = Tenant(
        name="Daniel Personal Studio",
        slug="daniel-personal",
        primary_color="#10b981",
        plan_tier="anchor_pro",
    )
    db.add(tenant)
    await db.flush()

    trainer = User(
        tenant_id=tenant.id,
        role="trainer",
        full_name="Daniel Personal",
        email="daniel@personal.app",
        phone_e164="+5511999990001",
        password_hash=hash_password("daniel123"),
    )
    student_user = User(
        tenant_id=tenant.id,
        role="student",
        full_name="Lucas Mendes",
        email="lucas@aluno.app",
        phone_e164="+5511988880002",
        password_hash=hash_password("aluno123"),
    )
    db.add_all([trainer, student_user])
    await db.flush()

    student_profile = StudentProfile(
        tenant_id=tenant.id,
        user_id=student_user.id,
        goals="Hipertrofia e fortalecimento de core",
        restrictions="Desconforto leve em ombro direito acima de 90 graus",
        anamnesis_data={"experiencia": "Intermediário", "frequencia_semanal": 4},
    )
    db.add(student_profile)
    await db.flush()

    ex_supino = Exercise(
        tenant_id=tenant.id,
        name="Supino Inclinado com Halteres",
        muscle_group="Peitoral",
        equipment="Halteres + Banco 30°",
        instructions="Escápulas retraídas, descer controlando em 2 segundos sem abrir demais os cotovelos.",
        video_url="https://www.youtube.com/embed/8iPEnn-ltC8",
        video_provider="youtube",
    )
    ex_remada = Exercise(
        tenant_id=tenant.id,
        name="Remada Curvada Pronada",
        muscle_group="Dorsais",
        equipment="Barra Olímpica",
        instructions="Tronco estável a 45°, puxar em direção ao abdômen mantendo coluna neutra.",
        video_url="https://www.youtube.com/embed/FWJR5Ve8bnQ",
        video_provider="youtube",
    )
    ex_agachamento = Exercise(
        tenant_id=tenant.id,
        name="Agachamento Livre",
        muscle_group="Quadríceps / Glúteos",
        equipment="Gaiola + Barra",
        instructions="Bracing abdominal firme, joelhos acompanhando a ponta dos pés.",
        video_url="https://www.youtube.com/embed/ultWZbUMPL8",
        video_provider="youtube",
    )
    db.add_all([ex_supino, ex_remada, ex_agachamento])
    await db.flush()

    plan = WorkoutPlan(
        tenant_id=tenant.id,
        student_id=student_profile.id,
        title="Periodização Base — Hipertrofia A/B",
        goal="Hipertrofia controlada",
        notes="Priorizar cadência controlada e registrar carga usada ao final.",
    )
    db.add(plan)
    await db.flush()

    day_a = WorkoutDay(tenant_id=tenant.id, workout_plan_id=plan.id, code="A", name="Treino A — Superiores", sort_order=1)
    day_b = WorkoutDay(tenant_id=tenant.id, workout_plan_id=plan.id, code="B", name="Treino B — Inferiores", sort_order=2)
    db.add_all([day_a, day_b])
    await db.flush()

    db.add_all(
        [
            WorkoutItem(
                tenant_id=tenant.id,
                workout_day_id=day_a.id,
                exercise_id=ex_supino.id,
                sort_order=1,
                sets=4,
                reps="10-12",
                target_load_kg=22,
                rest_seconds=75,
                technique_notes="Rotação neutra no final se sentir o ombro.",
            ),
            WorkoutItem(
                tenant_id=tenant.id,
                workout_day_id=day_a.id,
                exercise_id=ex_remada.id,
                sort_order=2,
                sets=4,
                reps="8-10",
                target_load_kg=50,
                rest_seconds=90,
                technique_notes="Segurar 1s no pico de contração.",
            ),
            WorkoutItem(
                tenant_id=tenant.id,
                workout_day_id=day_b.id,
                exercise_id=ex_agachamento.id,
                sort_order=1,
                sets=4,
                reps="8-10",
                target_load_kg=70,
                rest_seconds=120,
                technique_notes="Descer até paralelo com controle total.",
            ),
        ]
    )

    tomorrow_7am = (datetime.now(timezone.utc) + timedelta(days=1)).replace(hour=10, minute=0, second=0, microsecond=0)
    db.add(
        Appointment(
            tenant_id=tenant.id,
            student_id=student_profile.id,
            starts_at=tomorrow_7am,
            ends_at=tomorrow_7am + timedelta(hours=1),
            session_type="in_person",
            status="scheduled",
            location_or_link="Studio Daniel Personal — Sala 1",
            notes="Avaliar amplitude do ombro direito antes do supino.",
        )
    )

    db.add_all(
        [
            StudentNote(
                tenant_id=tenant.id,
                student_id=student_profile.id,
                author_user_id=trainer.id,
                visibility="private_trainer",
                category="clinical",
                title="Atenção clínica: Ombro direito",
                content="Evitar desenvolvimento militar por trás da nuca. Responde muito bem a halteres com pegada semi-neutra.",
                is_pinned=True,
            ),
            StudentNote(
                tenant_id=tenant.id,
                student_id=student_profile.id,
                author_user_id=trainer.id,
                visibility="shared_student",
                category="guidelines",
                title="Rotina de aquecimento antes do Treino A",
                content="Realizar 2x15 de manguito externo no elástico + 5 minutos de mobilidade torácica antes da primeira série válida.",
                is_pinned=True,
            ),
        ]
    )

    await db.commit()
