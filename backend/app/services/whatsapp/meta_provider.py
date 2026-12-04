import hashlib
import hmac
from typing import Any

import httpx

from app.core.config import get_settings
from app.services.whatsapp.base import (
    ProviderSendResult,
    ProviderSessionResult,
    WhatsAppProvider,
    normalize_phone_digits,
)


def verify_meta_webhook_signature(raw_body: bytes, signature_header: str | None, app_secret: str) -> bool:
    if not app_secret:
        return True
    if not signature_header or not signature_header.startswith("sha256="):
        return False
    expected = hmac.new(app_secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
    received = signature_header.removeprefix("sha256=")
    return hmac.compare_digest(expected, received)


class MetaOfficialProvider(WhatsAppProvider):
    """
    Integração com a API Oficial da Meta (WhatsApp Business Cloud API),
    compatível com WhatsApp Coexistence e Templates Transacionais (Utility).
    """

    provider_name = "meta_official"

    def __init__(self, *, phone_number_id: str, access_token: str, waba_id: str | None = None) -> None:
        self.phone_number_id = phone_number_id
        self.access_token = access_token
        self.waba_id = waba_id
        self.settings = get_settings()

    @property
    def _base_graph_url(self) -> str:
        return f"https://graph.facebook.com/{self.settings.meta_graph_api_version}"

    def _headers(self) -> dict[str, str]:
        return {
            "Authorization": f"Bearer {self.access_token}",
            "Content-Type": "application/json",
        }

    async def start_or_connect_session(self, session_name: str, webhook_url: str) -> ProviderSessionResult:
        if not self.phone_number_id or not self.access_token:
            return ProviderSessionResult(
                status="failed",
                error="Phone Number ID e Access Token da Meta são obrigatórios.",
            )

        url = f"{self._base_graph_url}/{self.phone_number_id}"
        try:
            async with httpx.AsyncClient(timeout=12.0) as client:
                resp = await client.get(url, headers=self._headers())
                if resp.status_code == 200:
                    data = resp.json()
                    return ProviderSessionResult(
                        status="working",
                        display_phone=data.get("display_phone_number"),
                        raw=data,
                    )
                return ProviderSessionResult(
                    status="failed",
                    error=f"Meta Graph API retornou HTTP {resp.status_code}: {resp.text[:200]}",
                )
        except httpx.HTTPError as exc:
            return ProviderSessionResult(
                status="failed",
                error=f"Falha ao validar credenciais na Meta Cloud API: {exc}",
            )

    async def fetch_qr_code(self, session_name: str) -> str | None:
        # Cloud API da Meta não usa QR Code de WhatsApp Web
        return None

    async def send_text(self, session_name: str, recipient_phone: str, text: str) -> ProviderSendResult:
        to_digits = normalize_phone_digits(recipient_phone)
        payload: dict[str, Any] = {
            "messaging_product": "whatsapp",
            "recipient_type": "individual",
            "to": to_digits,
            "type": "text",
            "text": {"preview_url": False, "body": text},
        }
        return await self._post_message(payload)

    async def send_template(
        self,
        session_name: str,
        recipient_phone: str,
        template_name: str,
        language_code: str = "pt_BR",
        fallback_text: str = "",
    ) -> ProviderSendResult:
        to_digits = normalize_phone_digits(recipient_phone)
        payload: dict[str, Any] = {
            "messaging_product": "whatsapp",
            "to": to_digits,
            "type": "template",
            "template": {
                "name": template_name,
                "language": {"code": language_code},
            },
        }
        return await self._post_message(payload)

    async def _post_message(self, payload: dict[str, Any]) -> ProviderSendResult:
        url = f"{self._base_graph_url}/{self.phone_number_id}/messages"
        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                resp = await client.post(url, headers=self._headers(), json=payload)
                data = resp.json() if resp.content else {}
                if resp.status_code in (200, 201):
                    messages = data.get("messages") or []
                    wamid = messages[0].get("id") if messages else None
                    return ProviderSendResult(ok=True, provider_message_id=wamid, status="sent", raw=data)
                return ProviderSendResult(
                    ok=False,
                    status="failed",
                    error=f"Meta HTTP {resp.status_code}: {resp.text[:250]}",
                    raw=data,
                )
        except httpx.HTTPError as exc:
            return ProviderSendResult(ok=False, status="failed", error=str(exc))
