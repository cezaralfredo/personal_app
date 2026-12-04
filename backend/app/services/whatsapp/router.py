from datetime import datetime, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.security import decrypt_credentials, encrypt_credentials
from app.models.entities import WhatsAppConnection, WhatsAppMessageLog
from app.services.whatsapp.base import ProviderSendResult, WhatsAppProvider
from app.services.whatsapp.evolution_provider import EVOLUTION_STATE_MAP, EvolutionProvider
from app.services.whatsapp.meta_provider import MetaOfficialProvider
from app.services.whatsapp.qr_stream import qr_stream_hub
from app.services.whatsapp.waha_provider import WAHA_STATUS_MAP, WahaProvider


def build_session_name(tenant_id: str) -> str:
    compact = tenant_id.replace("-", "")[:16]
    return f"tenant_{compact}"


def resolve_provider(connection: WhatsAppConnection) -> WhatsAppProvider:
    creds = decrypt_credentials(connection.encrypted_credentials)
    if connection.provider == "meta_official":
        return MetaOfficialProvider(
            phone_number_id=creds.get("meta_phone_number_id", ""),
            access_token=creds.get("meta_access_token", ""),
            waba_id=creds.get("meta_waba_id"),
        )
    if connection.provider == "waha":
        return WahaProvider(
            base_url=creds.get("custom_base_url"),
            api_key=creds.get("custom_api_key"),
        )
    if connection.provider == "evolution":
        return EvolutionProvider(
            base_url=creds.get("custom_base_url"),
            api_key=creds.get("custom_api_key"),
        )
    raise ValueError(f"Provedor WhatsApp não suportado: {connection.provider}")


class WhatsAppService:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db
        self.settings = get_settings()

    async def get_connection(self, tenant_id: str) -> WhatsAppConnection | None:
        result = await self.db.execute(
            select(WhatsAppConnection).where(WhatsAppConnection.tenant_id == tenant_id)
        )
        return result.scalar_one_or_none()

    async def configure_connection(
        self,
        *,
        tenant_id: str,
        provider: str,
        display_phone: str | None = None,
        credentials_dict: dict[str, Any] | None = None,
    ) -> WhatsAppConnection:
        conn = await self.get_connection(tenant_id)
        encrypted = encrypt_credentials(credentials_dict or {})
        session_name = build_session_name(tenant_id)

        if conn is None:
            conn = WhatsAppConnection(
                tenant_id=tenant_id,
                provider=provider,
                status="disconnected",
                session_name=session_name,
                display_phone=display_phone,
                encrypted_credentials=encrypted,
            )
            self.db.add(conn)
        else:
            conn.provider = provider
            conn.display_phone = display_phone or conn.display_phone
            conn.encrypted_credentials = encrypted
            conn.status = "disconnected"
            conn.last_qr_base64 = None
            conn.last_error = None

        await self.db.commit()
        await self.db.refresh(conn)
        return conn

    def _webhook_url_for(self, provider: str) -> str:
        # Quando WAHA/Evolution rodam na mesma rede Docker privada, usa o endereço interno direto
        if provider in ("waha", "evolution") and self.settings.internal_backend_url:
            base = self.settings.internal_backend_url.rstrip("/")
        else:
            base = self.settings.public_base_url.rstrip("/")
        prefix = self.settings.api_v1_prefix.rstrip("/")
        return f"{base}{prefix}/whatsapp/webhooks/{provider}"

    async def start_connection(self, tenant_id: str) -> WhatsAppConnection:
        conn = await self.get_connection(tenant_id)
        if conn is None:
            raise ValueError("Configure o provedor de WhatsApp antes de iniciar a conexão.")

        adapter = resolve_provider(conn)
        result = await adapter.start_or_connect_session(
            conn.session_name,
            self._webhook_url_for(conn.provider),
        )
        conn.status = result.status
        conn.last_qr_base64 = result.qr_base64
        conn.last_error = result.error
        if result.display_phone:
            conn.display_phone = result.display_phone
        if result.status == "working":
            conn.last_connected_at = datetime.now(timezone.utc)
            conn.last_qr_base64 = None

        await self.db.commit()
        await self.db.refresh(conn)

        await qr_stream_hub.publish(
            tenant_id,
            {
                "provider": conn.provider,
                "status": conn.status,
                "qr_base64": conn.last_qr_base64,
                "display_phone": conn.display_phone,
                "error": conn.last_error,
            },
        )
        return conn

    async def refresh_live_qr(self, tenant_id: str) -> WhatsAppConnection | None:
        conn = await self.get_connection(tenant_id)
        if conn is None:
            return None
        adapter = resolve_provider(conn)
        if isinstance(adapter, WahaProvider) and conn.status in ("connecting", "scan_qr_code"):
            live = await adapter.get_live_status(conn.session_name)
            conn.status = live.status
            conn.last_qr_base64 = live.qr_base64
            if live.display_phone:
                conn.display_phone = live.display_phone
            if live.status == "working":
                conn.last_connected_at = datetime.now(timezone.utc)
                conn.last_qr_base64 = None
            await self.db.commit()
            await self.db.refresh(conn)
        elif conn.provider == "evolution" and conn.status in ("connecting", "scan_qr_code"):
            qr_b64 = await adapter.fetch_qr_code(conn.session_name)
            if qr_b64:
                conn.status = "scan_qr_code"
                conn.last_qr_base64 = qr_b64
                await self.db.commit()
                await self.db.refresh(conn)
        return conn

    async def send_notification(
        self,
        *,
        tenant_id: str,
        recipient_phone: str | None,
        text: str,
        event_type: str = "system_notification",
        template_name: str | None = None,
    ) -> bool:
        if not recipient_phone:
            return False
        conn = await self.get_connection(tenant_id)
        if conn is None or conn.status != "working":
            return False

        adapter = resolve_provider(conn)
        if conn.provider == "meta_official" and template_name:
            send_res: ProviderSendResult = await adapter.send_template(
                conn.session_name,
                recipient_phone,
                template_name=template_name,
                fallback_text=text,
            )
        else:
            send_res = await adapter.send_text(conn.session_name, recipient_phone, text)

        log_entry = WhatsAppMessageLog(
            tenant_id=tenant_id,
            provider=conn.provider,
            provider_message_id=send_res.provider_message_id,
            direction="outbound",
            event_type=event_type,
            recipient_phone=recipient_phone,
            body_preview=text[:500],
            status="sent" if send_res.ok else "failed",
            raw_payload=send_res.raw,
            error_message=send_res.error,
        )
        self.db.add(log_entry)
        await self.db.commit()
        return send_res.ok

    async def handle_waha_webhook(self, payload: dict[str, Any]) -> dict[str, Any]:
        session_name = str(payload.get("session") or "")
        event = str(payload.get("event") or "")
        data = payload.get("payload") if isinstance(payload.get("payload"), dict) else {}

        result = await self.db.execute(
            select(WhatsAppConnection).where(WhatsAppConnection.session_name == session_name)
        )
        conn = result.scalar_one_or_none()
        if conn is None:
            return {"ignored": True, "reason": "unknown_session"}

        if event == "session.status":
            raw_status = str(data.get("status") or "").upper()
            mapped = WAHA_STATUS_MAP.get(raw_status, conn.status)
            conn.status = mapped
            if mapped == "scan_qr_code":
                adapter = resolve_provider(conn)
                conn.last_qr_base64 = await adapter.fetch_qr_code(conn.session_name)
            elif mapped == "working":
                conn.last_qr_base64 = None
                conn.last_error = None
                conn.last_connected_at = datetime.now(timezone.utc)

            await self.db.commit()
            await qr_stream_hub.publish(
                conn.tenant_id,
                {
                    "provider": "waha",
                    "status": conn.status,
                    "qr_base64": conn.last_qr_base64,
                    "display_phone": conn.display_phone,
                    "error": conn.last_error,
                },
            )
            return {"processed": True, "status": conn.status}

        if event in ("message", "message.any") and not data.get("fromMe", False):
            msg_id = str(data.get("id") or "")
            sender = str(data.get("from") or "").split("@")[0]
            body = str(data.get("body") or "")
            await self._record_inbound_idempotent(
                tenant_id=conn.tenant_id,
                provider="waha",
                provider_message_id=msg_id or None,
                sender_phone=sender,
                body=body,
                raw=payload,
            )
            return {"processed": True, "event": "message"}

        return {"ignored": True, "event": event}

    async def handle_evolution_webhook(self, payload: dict[str, Any]) -> dict[str, Any]:
        session_name = str(payload.get("instance") or "")
        event = str(payload.get("event") or "").upper().replace(".", "_")
        data = payload.get("data") if isinstance(payload.get("data"), dict) else {}

        result = await self.db.execute(
            select(WhatsAppConnection).where(WhatsAppConnection.session_name == session_name)
        )
        conn = result.scalar_one_or_none()
        if conn is None:
            return {"ignored": True, "reason": "unknown_instance"}

        if event == "QRCODE_UPDATED":
            qr_b64 = EvolutionProvider._extract_qr_base64(data)
            conn.status = "scan_qr_code"
            conn.last_qr_base64 = qr_b64
            await self.db.commit()
            await qr_stream_hub.publish(
                conn.tenant_id,
                {
                    "provider": "evolution",
                    "status": conn.status,
                    "qr_base64": conn.last_qr_base64,
                    "display_phone": conn.display_phone,
                    "error": None,
                },
            )
            return {"processed": True, "status": "scan_qr_code"}

        if event == "CONNECTION_UPDATE":
            raw_state = str(data.get("state") or "")
            mapped = EVOLUTION_STATE_MAP.get(raw_state, conn.status)
            conn.status = mapped
            if mapped == "working":
                conn.last_qr_base64 = None
                conn.last_error = None
                conn.last_connected_at = datetime.now(timezone.utc)
            await self.db.commit()
            await qr_stream_hub.publish(
                conn.tenant_id,
                {
                    "provider": "evolution",
                    "status": conn.status,
                    "qr_base64": conn.last_qr_base64,
                    "display_phone": conn.display_phone,
                    "error": conn.last_error,
                },
            )
            return {"processed": True, "status": conn.status}

        if event == "MESSAGES_UPSERT":
            key = data.get("key") if isinstance(data.get("key"), dict) else {}
            if not key.get("fromMe", False):
                msg_id = str(key.get("id") or "")
                sender = str(key.get("remoteJid") or "").split("@")[0]
                msg_obj = data.get("message") if isinstance(data.get("message"), dict) else {}
                body = str(msg_obj.get("conversation") or "")
                await self._record_inbound_idempotent(
                    tenant_id=conn.tenant_id,
                    provider="evolution",
                    provider_message_id=msg_id or None,
                    sender_phone=sender,
                    body=body,
                    raw=payload,
                )
            return {"processed": True, "event": "MESSAGES_UPSERT"}

        return {"ignored": True, "event": event}

    async def _record_inbound_idempotent(
        self,
        *,
        tenant_id: str,
        provider: str,
        provider_message_id: str | None,
        sender_phone: str,
        body: str,
        raw: dict[str, Any],
    ) -> None:
        log_entry = WhatsAppMessageLog(
            tenant_id=tenant_id,
            provider=provider,
            provider_message_id=provider_message_id,
            direction="inbound",
            event_type="inbound_message",
            recipient_phone=sender_phone or "unknown",
            body_preview=body[:500],
            status="received",
            raw_payload=raw,
        )
        self.db.add(log_entry)
        try:
            await self.db.commit()
        except IntegrityError:
            await self.db.rollback()
