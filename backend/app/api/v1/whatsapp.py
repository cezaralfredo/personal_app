import base64
from datetime import datetime, timezone
from typing import Any, Literal

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, Response
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import AuthContext, require_trainer
from app.core.config import get_settings
from app.core.database import get_db_session
from app.models.entities import WhatsAppConnection, WhatsAppMessageLog
from app.schemas.api_schemas import (
    WhatsAppConfigureRequest,
    WhatsAppConnectionOut,
    WhatsAppMessageLogOut,
    WhatsAppSendMessageRequest,
)
from app.services.whatsapp.meta_provider import verify_meta_webhook_signature
from app.services.whatsapp.qr_stream import qr_stream_hub
from app.services.whatsapp.router import WhatsAppService

router = APIRouter(prefix="/whatsapp", tags=["Configuração Multi-Provedor WhatsApp"])


def _to_connection_out(conn: WhatsAppConnection) -> WhatsAppConnectionOut:
    return WhatsAppConnectionOut(
        id=conn.id,
        tenant_id=conn.tenant_id,
        provider=conn.provider,
        status=conn.status,
        session_name=conn.session_name,
        display_phone=conn.display_phone,
        last_qr_base64=conn.last_qr_base64,
        last_error=conn.last_error,
        last_connected_at=conn.last_connected_at,
        has_credentials=bool(conn.encrypted_credentials),
    )


@router.get("/config", response_model=WhatsAppConnectionOut | None)
async def get_whatsapp_config(
    ctx: AuthContext = Depends(require_trainer),
    db: AsyncSession = Depends(get_db_session),
) -> WhatsAppConnectionOut | None:
    service = WhatsAppService(db)
    conn = await service.get_connection(ctx.tenant_id)
    return _to_connection_out(conn) if conn else None


@router.get("/refresh-qr", response_model=WhatsAppConnectionOut | None)
async def refresh_whatsapp_qr(
    ctx: AuthContext = Depends(require_trainer),
    db: AsyncSession = Depends(get_db_session),
) -> WhatsAppConnectionOut | None:
    service = WhatsAppService(db)
    conn = await service.refresh_live_qr(ctx.tenant_id)
    return _to_connection_out(conn) if conn else None


@router.put("/config", response_model=WhatsAppConnectionOut)
async def save_whatsapp_config(
    body: WhatsAppConfigureRequest,
    ctx: AuthContext = Depends(require_trainer),
    db: AsyncSession = Depends(get_db_session),
) -> WhatsAppConnectionOut:
    if body.provider == "meta_official" and (not body.meta_phone_number_id or not body.meta_access_token):
        raise HTTPException(
            status_code=400,
            detail="Para a API Oficial da Meta, informe o Phone Number ID e o Access Token.",
        )

    creds = {
        "meta_phone_number_id": body.meta_phone_number_id,
        "meta_waba_id": body.meta_waba_id,
        "meta_access_token": body.meta_access_token,
        "custom_base_url": body.custom_base_url,
        "custom_api_key": body.custom_api_key,
    }
    service = WhatsAppService(db)
    conn = await service.configure_connection(
        tenant_id=ctx.tenant_id,
        provider=body.provider,
        display_phone=body.display_phone,
        credentials_dict=creds,
    )
    return _to_connection_out(conn)


@router.post("/connect", response_model=WhatsAppConnectionOut)
async def connect_whatsapp_session(
    ctx: AuthContext = Depends(require_trainer),
    db: AsyncSession = Depends(get_db_session),
) -> WhatsAppConnectionOut:
    service = WhatsAppService(db)
    try:
        conn = await service.start_connection(ctx.tenant_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return _to_connection_out(conn)


@router.get("/qr-stream")
async def stream_whatsapp_qr(
    ctx: AuthContext = Depends(require_trainer),
    db: AsyncSession = Depends(get_db_session),
) -> StreamingResponse:
    """
    Stream SSE para abrir e atualizar automaticamente o QR Code do WAHA/Evolution
    dentro do modal da própria plataforma e fechar ao atingir status `working`.
    """
    service = WhatsAppService(db)
    conn = await service.get_connection(ctx.tenant_id)
    initial_state = (
        {
            "provider": conn.provider,
            "status": conn.status,
            "qr_base64": conn.last_qr_base64,
            "display_phone": conn.display_phone,
            "error": conn.last_error,
        }
        if conn
        else {"status": "disconnected", "qr_base64": None}
    )
    return StreamingResponse(
        qr_stream_hub.subscribe(ctx.tenant_id, initial_state=initial_state),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.post("/send-test")
async def send_test_message(
    body: WhatsAppSendMessageRequest,
    ctx: AuthContext = Depends(require_trainer),
    db: AsyncSession = Depends(get_db_session),
) -> dict[str, Any]:
    service = WhatsAppService(db)
    ok = await service.send_notification(
        tenant_id=ctx.tenant_id,
        recipient_phone=body.recipient_phone,
        text=body.message,
        event_type="manual_test",
        template_name=body.template_name,
    )
    return {"ok": ok}


@router.get("/logs", response_model=list[WhatsAppMessageLogOut])
async def list_message_logs(
    ctx: AuthContext = Depends(require_trainer),
    db: AsyncSession = Depends(get_db_session),
) -> list[WhatsAppMessageLogOut]:
    res = await db.execute(
        select(WhatsAppMessageLog)
        .where(WhatsAppMessageLog.tenant_id == ctx.tenant_id)
        .order_by(WhatsAppMessageLog.created_at.desc())
        .limit(50)
    )
    return [WhatsAppMessageLogOut.model_validate(item) for item in res.scalars().all()]


# ============================================================================
# SIMULADOR DE QR CODE APENAS EM AMBIENTE DE DESENVOLVIMENTO (SEM DOCKER)
# ============================================================================
@router.post("/dev-simulate-qr", response_model=WhatsAppConnectionOut)
async def dev_simulate_qr_step(
    step: Literal["scan_qr_code", "working"] = Query(default="scan_qr_code"),
    ctx: AuthContext = Depends(require_trainer),
    db: AsyncSession = Depends(get_db_session),
) -> WhatsAppConnectionOut:
    settings = get_settings()
    if settings.app_env != "development":
        raise HTTPException(status_code=403, detail="Disponível apenas em ambiente de desenvolvimento.")

    service = WhatsAppService(db)
    conn = await service.get_connection(ctx.tenant_id)
    if conn is None:
        conn = await service.configure_connection(tenant_id=ctx.tenant_id, provider="waha")

    if step == "scan_qr_code":
        svg = (
            '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 24 24" fill="none">'
            '<rect width="24" height="24" fill="#ffffff"/>'
            '<path fill="#111827" d="M3 3h7v7H3V3zm2 2v3h3V5H5zm9-2h7v7h-7V3zm2 2v3h3V5h-3zM3 14h7v7H3v-7zm2 2v3h3v-3H5z'
            'm10-2h2v2h-2v-2zm3 0h3v2h-3v-2zm-3 3h2v4h-2v-4zm3 2h3v2h-3v-2zm-6-5h2v3h-2v-3zm0 5h2v2h-2v-2z"/>'
            "</svg>"
        )
        qr_uri = "data:image/svg+xml;base64," + base64.b64encode(svg.encode("utf-8")).decode("utf-8")
        conn.status = "scan_qr_code"
        conn.last_qr_base64 = qr_uri
        conn.last_error = None
    else:
        conn.status = "working"
        conn.last_qr_base64 = None
        conn.last_error = None
        conn.display_phone = conn.display_phone or "+55 11 99999-0000"
        conn.last_connected_at = datetime.now(timezone.utc)

    await db.commit()
    await db.refresh(conn)
    await qr_stream_hub.publish(
        ctx.tenant_id,
        {
            "provider": conn.provider,
            "status": conn.status,
            "qr_base64": conn.last_qr_base64,
            "display_phone": conn.display_phone,
            "error": None,
        },
    )
    return _to_connection_out(conn)


# ============================================================================
# WEBHOOKS PÚBLICOS (WAHA, EVOLUTION API, META CLOUD API)
# ============================================================================
@router.post("/webhooks/waha")
async def receive_waha_webhook(
    request: Request,
    db: AsyncSession = Depends(get_db_session),
) -> dict[str, Any]:
    payload = await request.json()
    service = WhatsAppService(db)
    return await service.handle_waha_webhook(payload)


@router.post("/webhooks/evolution")
async def receive_evolution_webhook(
    request: Request,
    db: AsyncSession = Depends(get_db_session),
) -> dict[str, Any]:
    payload = await request.json()
    service = WhatsAppService(db)
    return await service.handle_evolution_webhook(payload)


@router.get("/webhooks/meta")
async def verify_meta_webhook(
    hub_mode: str | None = Query(default=None, alias="hub.mode"),
    hub_verify_token: str | None = Query(default=None, alias="hub.verify_token"),
    hub_challenge: str | None = Query(default=None, alias="hub.challenge"),
) -> Response:
    settings = get_settings()
    if hub_mode == "subscribe" and hub_verify_token == settings.meta_webhook_verify_token:
        return Response(content=hub_challenge or "", media_type="text/plain")
    raise HTTPException(status_code=403, detail="Verify token inválido.")


@router.post("/webhooks/meta")
async def receive_meta_webhook(
    request: Request,
    x_hub_signature_256: str | None = Header(default=None),
    db: AsyncSession = Depends(get_db_session),
) -> dict[str, Any]:
    settings = get_settings()
    raw_body = await request.body()
    if not verify_meta_webhook_signature(raw_body, x_hub_signature_256, settings.meta_app_secret):
        raise HTTPException(status_code=401, detail="Assinatura X-Hub-Signature-256 inválida.")

    payload = await request.json()
    service = WhatsAppService(db)
    # Processa mensagens recebidas da Meta Cloud API mapeando phone_number_id -> tenant
    for entry in payload.get("entry", []):
        for change in entry.get("changes", []):
            value = change.get("value") or {}
            metadata = value.get("metadata") or {}
            phone_number_id = str(metadata.get("phone_number_id") or "")
            if not phone_number_id:
                continue

            conns = await db.execute(
                select(WhatsAppConnection).where(WhatsAppConnection.provider == "meta_official")
            )
            for conn in conns.scalars().all():
                from app.core.security import decrypt_credentials

                creds = decrypt_credentials(conn.encrypted_credentials)
                if creds.get("meta_phone_number_id") == phone_number_id:
                    for msg in value.get("messages", []):
                        await service._record_inbound_idempotent(
                            tenant_id=conn.tenant_id,
                            provider="meta_official",
                            provider_message_id=msg.get("id"),
                            sender_phone=msg.get("from", ""),
                            body=(msg.get("text") or {}).get("body", ""),
                            raw=msg,
                        )
    return {"received": True}
