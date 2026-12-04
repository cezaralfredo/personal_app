from typing import Any

import httpx

from app.core.config import get_settings
from app.services.whatsapp.base import (
    ProviderSendResult,
    ProviderSessionResult,
    WhatsAppProvider,
    normalize_phone_digits,
)

WAHA_STATUS_MAP = {
    "STOPPED": "disconnected",
    "STARTING": "connecting",
    "SCAN_QR_CODE": "scan_qr_code",
    "WORKING": "working",
    "FAILED": "failed",
}


class WahaProvider(WhatsAppProvider):
    """
    Integração com WAHA (WhatsApp HTTP API) otimizada para engine `GOWS` (Go/Whatsmeow).
    Busca o QR Code via `GET /api/{session}/auth/qr` (`Accept: application/json`) para
    exibição automática no modal da própria plataforma sem expor o painel do WAHA.
    """

    provider_name = "waha"

    def __init__(self, *, base_url: str | None = None, api_key: str | None = None) -> None:
        settings = get_settings()
        self.base_url = (base_url or settings.waha_base_url).rstrip("/")
        self.api_key = api_key or settings.waha_api_key

    def _headers(self, accept: str = "application/json") -> dict[str, str]:
        headers = {"Accept": accept, "Content-Type": "application/json"}
        if self.api_key:
            headers["X-Api-Key"] = self.api_key
        return headers

    async def start_or_connect_session(self, session_name: str, webhook_url: str) -> ProviderSessionResult:
        start_url = f"{self.base_url}/api/sessions/start"
        payload: dict[str, Any] = {
            "name": session_name,
            "config": {
                "webhooks": [
                    {
                        "url": webhook_url,
                        "events": ["session.status", "message"],
                    }
                ]
            },
        }
        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                resp = await client.post(start_url, headers=self._headers(), json=payload)
                if resp.status_code not in (200, 201):
                    # Se a sessão já estiver iniciada, consultamos o status atual
                    status_resp = await client.get(
                        f"{self.base_url}/api/sessions/{session_name}",
                        headers=self._headers(),
                    )
                    if status_resp.status_code != 200:
                        return ProviderSessionResult(
                            status="failed",
                            error=f"WAHA HTTP {resp.status_code}: {resp.text[:200]}",
                        )
                    data = status_resp.json()
                else:
                    data = resp.json() if resp.content else {}

                raw_status = str(data.get("status", "STARTING")).upper()
                mapped_status = WAHA_STATUS_MAP.get(raw_status, "connecting")
                qr_data_uri = None
                if mapped_status == "scan_qr_code":
                    qr_data_uri = await self.fetch_qr_code(session_name)

                me = data.get("me") or {}
                display_phone = me.get("id", "").split("@")[0] if isinstance(me, dict) and me.get("id") else None

                return ProviderSessionResult(
                    status=mapped_status,
                    qr_base64=qr_data_uri,
                    display_phone=display_phone,
                    raw=data,
                )
        except httpx.HTTPError as exc:
            return ProviderSessionResult(
                status="failed",
                error=f"Servidor WAHA ({self.base_url}) inacessível: {exc}",
            )

    async def fetch_qr_code(self, session_name: str) -> str | None:
        qr_url = f"{self.base_url}/api/{session_name}/auth/qr"
        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                resp = await client.get(qr_url, headers=self._headers(accept="application/json"))
                if resp.status_code != 200:
                    return None
                payload = resp.json()
                b64_data = payload.get("data")
                mimetype = payload.get("mimetype", "image/png")
                if not b64_data:
                    return None
                if str(b64_data).startswith("data:image"):
                    return str(b64_data)
                return f"data:{mimetype};base64,{b64_data}"
        except httpx.HTTPError:
            return None

    async def send_text(self, session_name: str, recipient_phone: str, text: str) -> ProviderSendResult:
        digits = normalize_phone_digits(recipient_phone)
        chat_id = f"{digits}@c.us"
        url = f"{self.base_url}/api/sendText"
        payload = {"session": session_name, "chatId": chat_id, "text": text}
        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                resp = await client.post(url, headers=self._headers(), json=payload)
                data = resp.json() if resp.content else {}
                if resp.status_code in (200, 201):
                    msg_id = str(data.get("id")) if data.get("id") else None
                    return ProviderSendResult(ok=True, provider_message_id=msg_id, status="sent", raw=data)
                return ProviderSendResult(
                    ok=False,
                    status="failed",
                    error=f"WAHA sendText HTTP {resp.status_code}: {resp.text[:250]}",
                    raw=data,
                )
        except httpx.HTTPError as exc:
            return ProviderSendResult(ok=False, status="failed", error=str(exc))
