import asyncio
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, patch

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.database import Base, get_db_session
from app.main import create_app


@pytest.fixture
async def client():
    test_engine = create_async_engine("sqlite+aiosqlite:///:memory:", future=True)
    TestSessionLocal = async_sessionmaker(test_engine, expire_on_commit=False)

    async with test_engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    app = create_app()

    async def override_get_db():
        async with TestSessionLocal() as session:
            yield session

    app.dependency_overrides[get_db_session] = override_get_db

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac

    await test_engine.dispose()


@pytest.mark.asyncio
async def test_multi_tenant_isolation_and_core_five_features(client: AsyncClient):
    # 1. Cadastra o workspace do Daniel (Personal 1) e de um Amigo (Personal 2)
    res_daniel = await client.post(
        "/api/v1/auth/register-tenant",
        json={
            "tenant_name": "Daniel Studio",
            "tenant_slug": "daniel",
            "primary_color": "#10b981",
            "trainer_name": "Daniel",
            "trainer_email": "daniel@teste.com",
            "trainer_phone_e164": "+5511999991111",
            "trainer_password": "password123",
        },
    )
    assert res_daniel.status_code == 201
    daniel_token = res_daniel.json()["access_token"]
    daniel_headers = {"Authorization": f"Bearer {daniel_token}"}

    res_friend = await client.post(
        "/api/v1/auth/register-tenant",
        json={
            "tenant_name": "Marcos Personal",
            "tenant_slug": "marcos",
            "trainer_name": "Marcos",
            "trainer_email": "marcos@teste.com",
            "trainer_password": "password123",
        },
    )
    assert res_friend.status_code == 201
    friend_headers = {"Authorization": f"Bearer {res_friend.json()['access_token']}"}

    # 2. Daniel cadastra um aluno
    st_res = await client.post(
        "/api/v1/students",
        headers=daniel_headers,
        json={
            "full_name": "Carlos Aluno",
            "email": "carlos@aluno.com",
            "phone_e164": "+5511988882222",
            "password": "secret123",
            "goals": "Ganho de força",
            "restrictions": "Sem restrições",
        },
    )
    assert st_res.status_code == 201
    student_id = st_res.json()["id"]

    # Isolamento: Marcos NÃO enxerga o aluno do Daniel
    friend_students = await client.get("/api/v1/students", headers=friend_headers)
    assert friend_students.status_code == 200
    assert friend_students.json() == []

    # 3. Daniel cadastra exercício com vídeo + monta ficha de treino
    presigned_res = await client.post(
        "/api/v1/exercises/video-upload-url",
        headers=daniel_headers,
        json={"filename": "agachamento_execucao.mp4", "content_type": "video/mp4"},
    )
    assert presigned_res.status_code == 200
    video_url = presigned_res.json()["public_video_url"]

    ex_res = await client.post(
        "/api/v1/exercises",
        headers=daniel_headers,
        json={
            "name": "Agachamento Livre",
            "muscle_group": "Inferiores",
            "instructions": "Manter coluna neutra",
            "video_url": video_url,
            "video_provider": "r2_upload",
        },
    )
    assert ex_res.status_code == 201
    exercise_id = ex_res.json()["id"]

    plan_res = await client.post(
        "/api/v1/workout-plans",
        headers=daniel_headers,
        json={
            "student_id": student_id,
            "title": "Ficha Hipertrofia A",
            "goal": "Força base",
            "days": [
                {
                    "code": "A",
                    "name": "Treino A — Pernas",
                    "items": [
                        {
                            "exercise_id": exercise_id,
                            "sets": 4,
                            "reps": "8-10",
                            "target_load_kg": 60,
                            "rest_seconds": 90,
                        }
                    ],
                }
            ],
        },
    )
    assert plan_res.status_code == 201
    workout_day_id = plan_res.json()["days"][0]["id"]

    # 4. Login do Aluno -> Vê a ficha com vídeo e registra acompanhamento online
    student_login = await client.post(
        "/api/v1/auth/login",
        json={"email": "carlos@aluno.com", "password": "secret123", "tenant_slug": "daniel"},
    )
    assert student_login.status_code == 200
    student_headers = {"Authorization": f"Bearer {student_login.json()['access_token']}"}

    student_plans = await client.get("/api/v1/workout-plans", headers=student_headers)
    assert len(student_plans.json()) == 1
    assert student_plans.json()[0]["days"][0]["items"][0]["exercise"]["video_url"] == video_url

    log_res = await client.post(
        "/api/v1/workout-logs",
        headers=student_headers,
        json={
            "workout_day_id": workout_day_id,
            "duration_minutes": 52,
            "rpe": 8,
            "student_feedback": "Treino ótimo, subi carga na última série!",
            "set_logs": [{"exercise_id": exercise_id, "set_number": 1, "reps_done": 10, "load_kg": 62.5}],
        },
    )
    assert log_res.status_code == 201
    log_id = log_res.json()["id"]

    reply_res = await client.patch(
        f"/api/v1/workout-logs/{log_id}/reply",
        headers=daniel_headers,
        json={"trainer_reply": "Excelente evolução, Carlos! Mantemos 62.5kg semana que vem."},
    )
    assert reply_res.status_code == 200
    assert "Excelente evolução" in reply_res.json()["trainer_reply"]

    # 5. Agendamento (exclusivo do personal) + Solicitação de remarcação pelo aluno
    starts = (datetime.now(timezone.utc) + timedelta(days=2)).isoformat()
    ends = (datetime.now(timezone.utc) + timedelta(days=2, hours=1)).isoformat()

    # Aluno não pode criar agendamento diretamente
    forbidden_appt = await client.post(
        "/api/v1/appointments",
        headers=student_headers,
        json={"student_id": student_id, "starts_at": starts, "ends_at": ends},
    )
    assert forbidden_appt.status_code == 403

    appt_res = await client.post(
        "/api/v1/appointments",
        headers=daniel_headers,
        json={"student_id": student_id, "starts_at": starts, "ends_at": ends, "session_type": "in_person"},
    )
    assert appt_res.status_code == 201
    appt_id = appt_res.json()["id"]

    resched_res = await client.post(
        f"/api/v1/appointments/{appt_id}/request-reschedule",
        headers=student_headers,
        json={"reason": "Reunião no trabalho", "suggested_slots": "Sexta às 08:00"},
    )
    assert resched_res.status_code == 201
    req_id = resched_res.json()["id"]

    new_starts = (datetime.now(timezone.utc) + timedelta(days=3)).isoformat()
    new_ends = (datetime.now(timezone.utc) + timedelta(days=3, hours=1)).isoformat()
    resolve_res = await client.post(
        f"/api/v1/appointments/reschedule-requests/{req_id}/resolve",
        headers=daniel_headers,
        json={"status": "approved", "new_starts_at": new_starts, "new_ends_at": new_ends},
    )
    assert resolve_res.status_code == 200
    assert resolve_res.json()["status"] == "approved"

    # 6. Área de informações / anotações (privadas do personal vs compartilhadas)
    await client.post(
        "/api/v1/notes",
        headers=daniel_headers,
        json={
            "student_id": student_id,
            "visibility": "private_trainer",
            "category": "clinical",
            "title": "Nota privada clínica",
            "content": "Histórico antigo de entorse no tornozelo esquerdo.",
        },
    )
    await client.post(
        "/api/v1/notes",
        headers=daniel_headers,
        json={
            "student_id": student_id,
            "visibility": "shared_student",
            "category": "guidelines",
            "title": "Hidratação e mobilidade",
            "content": "Beber 3L de água por dia e alongar posteriores.",
        },
    )

    trainer_notes = await client.get(f"/api/v1/notes?student_id={student_id}", headers=daniel_headers)
    assert len(trainer_notes.json()) == 2

    student_notes = await client.get("/api/v1/notes", headers=student_headers)
    assert len(student_notes.json()) == 1
    assert student_notes.json()[0]["visibility"] == "shared_student"


@pytest.mark.asyncio
async def test_whatsapp_waha_and_evolution_qr_webhooks_and_idempotency(client: AsyncClient):
    reg = await client.post(
        "/api/v1/auth/register-tenant",
        json={
            "tenant_name": "Studio QR",
            "tenant_slug": "studio-qr",
            "trainer_name": "Daniel",
            "trainer_email": "qr@teste.com",
            "trainer_password": "password123",
        },
    )
    headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}

    cfg = await client.put("/api/v1/whatsapp/config", headers=headers, json={"provider": "waha"})
    assert cfg.status_code == 200
    session_name = cfg.json()["session_name"]

    # Webhook WAHA avisa que sessão entrou em SCAN_QR_CODE -> Backend busca QR Code Base64 automaticamente
    with patch(
        "app.services.whatsapp.waha_provider.WahaProvider.fetch_qr_code",
        new=AsyncMock(return_value="data:image/png;base64,FAKE_QR_BASE64"),
    ):
        wh_scan = await client.post(
            "/api/v1/whatsapp/webhooks/waha",
            json={"event": "session.status", "session": session_name, "payload": {"status": "SCAN_QR_CODE"}},
        )
        assert wh_scan.status_code == 200

    state_scan = await client.get("/api/v1/whatsapp/config", headers=headers)
    assert state_scan.json()["status"] == "scan_qr_code"
    assert state_scan.json()["last_qr_base64"] == "data:image/png;base64,FAKE_QR_BASE64"

    # Quando o personal lê o QR no celular, WAHA dispara WORKING -> limpa QR automaticamente
    wh_working = await client.post(
        "/api/v1/whatsapp/webhooks/waha",
        json={"event": "session.status", "session": session_name, "payload": {"status": "WORKING"}},
    )
    assert wh_working.status_code == 200

    state_working = await client.get("/api/v1/whatsapp/config", headers=headers)
    assert state_working.json()["status"] == "working"
    assert state_working.json()["last_qr_base64"] is None

    # Idempotência: o mesmo webhook de mensagem enviado 2x gera apenas 1 registro no banco
    inbound_payload = {
        "event": "message",
        "session": session_name,
        "payload": {
            "id": "waha_msg_unique_001",
            "from": "5511988887777@c.us",
            "body": "Oi Daniel, posso remarcar amanhã?",
            "fromMe": False,
        },
    }
    await client.post("/api/v1/whatsapp/webhooks/waha", json=inbound_payload)
    await client.post("/api/v1/whatsapp/webhooks/waha", json=inbound_payload)

    logs = await client.get("/api/v1/whatsapp/logs", headers=headers)
    assert len(logs.json()) == 1
    assert logs.json()[0]["provider_message_id"] == "waha_msg_unique_001"


@pytest.mark.asyncio
async def test_video_library_crud_and_existing_workout_plan_item_editing(client: AsyncClient):
    reg = await client.post(
        "/api/v1/auth/register-tenant",
        json={
            "tenant_name": "Daniel Studio Edit",
            "tenant_slug": "daniel-edit",
            "trainer_name": "Daniel",
            "trainer_email": "daniel-edit@teste.com",
            "trainer_password": "password123",
        },
    )
    headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}

    # 1. Cadastra vídeo com link comum do YouTube (deve converter automaticamente para /embed/)
    ex1_res = await client.post(
        "/api/v1/exercises",
        headers=headers,
        json={
            "name": "Rosca Direta Barra",
            "muscle_group": "Bíceps",
            "video_url": "https://www.youtube.com/watch?v=kwG2ipFRgfo",
        },
    )
    assert ex1_res.status_code == 201
    ex1 = ex1_res.json()
    assert ex1["video_url"] == "https://www.youtube.com/embed/kwG2ipFRgfo"
    assert ex1["video_provider"] == "youtube"

    # 2. Upload direto de arquivo de vídeo (.mp4) + atualização de vídeo existente
    up_res = await client.post(
        "/api/v1/exercises/upload-video",
        headers=headers,
        files={"file": ("execucao_rosca.mp4", b"fake-mp4-video-bytes", "video/mp4")},
    )
    assert up_res.status_code == 200
    uploaded_url = up_res.json()["video_url"]
    assert uploaded_url.startswith("/uploads/")

    upd_ex = await client.put(
        f"/api/v1/exercises/{ex1['id']}",
        headers=headers,
        json={"name": "Rosca Direta Barra W", "video_url": uploaded_url},
    )
    assert upd_ex.status_code == 200
    assert upd_ex.json()["name"] == "Rosca Direta Barra W"
    assert upd_ex.json()["video_url"] == uploaded_url

    ex2_res = await client.post(
        "/api/v1/exercises",
        headers=headers,
        json={"name": "Tríceps Pulley", "muscle_group": "Tríceps", "video_url": "https://youtu.be/2-LAMcpzODU"},
    )
    ex2 = ex2_res.json()
    assert ex2["video_url"] == "https://www.youtube.com/embed/2-LAMcpzODU"

    # 3. Cria uma ficha e edita dados gerais, adiciona divisão, adiciona/altera/remove exercícios
    plan_res = await client.post(
        "/api/v1/workout-plans",
        headers=headers,
        json={
            "title": "Ficha Braços Inicial",
            "days": [{"code": "A", "name": "Treino A", "items": []}],
        },
    )
    assert plan_res.status_code == 201
    plan = plan_res.json()
    day_a_id = plan["days"][0]["id"]

    # Atualiza título da ficha existente
    upd_plan = await client.put(
        f"/api/v1/workout-plans/{plan['id']}",
        headers=headers,
        json={"title": "Ficha Braços Avançada", "goal": "Hipertrofia"},
    )
    assert upd_plan.status_code == 200
    assert upd_plan.json()["title"] == "Ficha Braços Avançada"

    # Adiciona 2 exercícios na ficha existente
    item1_res = await client.post(
        f"/api/v1/workout-days/{day_a_id}/items",
        headers=headers,
        json={"exercise_id": ex1["id"], "sets": 3, "reps": "12", "target_load_kg": 20, "rest_seconds": 60},
    )
    assert item1_res.status_code == 201
    item1_id = item1_res.json()["id"]

    item2_res = await client.post(
        f"/api/v1/workout-days/{day_a_id}/items",
        headers=headers,
        json={"exercise_id": ex2["id"], "sets": 4, "reps": "10-12", "rest_seconds": 60},
    )
    assert item2_res.status_code == 201
    item2_id = item2_res.json()["id"]

    # Altera séries, carga e repetições de um exercício existente da ficha
    upd_item = await client.put(
        f"/api/v1/workout-items/{item1_id}",
        headers=headers,
        json={"sets": 4, "reps": "8-10", "target_load_kg": 25, "technique_notes": "Controle excêntrico"},
    )
    assert upd_item.status_code == 200
    assert upd_item.json()["sets"] == 4
    assert upd_item.json()["target_load_kg"] == 25.0

    # Deleta o segundo exercício da ficha existente
    del_item = await client.delete(f"/api/v1/workout-items/{item2_id}", headers=headers)
    assert del_item.status_code == 204

    # Exclui o exercício ex1 da Biblioteca de Vídeos (mesmo vinculado à ficha, deve limpar o vínculo sem erro)
    del_ex = await client.delete(f"/api/v1/exercises/{ex1['id']}", headers=headers)
    assert del_ex.status_code == 204

    remaining_exercises = await client.get("/api/v1/exercises", headers=headers)
    assert [e["id"] for e in remaining_exercises.json()] == [ex2["id"]]
