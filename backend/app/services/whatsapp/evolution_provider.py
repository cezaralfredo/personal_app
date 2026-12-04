from typing import Any

import httpx

from app.core.config import get_settings
from app.services.whatsapp.base import (
    ProviderSendResult,
    ProviderSessionResult,
    WhatsAppProvider,
    normalize_phone_digits,
)

EVOLUTION_STATE_MAP = {
    "open": "working",
    "connecting": "connecting",
    "close": "disconnected",
}


class EvolutionProvider(WhatsAppProvider):
    """
    Integração com Evolution API v2 multi-instância (`POST /instance/create` e
    `GET /instance/connect/{instance}`) com suporte a QR Code em tempo real.
    """

    provider_name = "evolution"

    def __init__(self, *, base_url: str | None = None, api_key: str | None = None) -> None:
        settings = get_settings()
        self.base_url = (base_url or settings.evolution_base_url).rstrip("/")
        self.api_key = api_key or settings.evolution_global_api_key

    def _headers(self) -> dict[str, str]:
        return {
            "Content-Type": "application/json",
            "apikey": self.api_key,
        }

    @staticmethod
    def _extract_qr_base64(data: dict[str, Any]) -> str | None:
        qr_nested = data.get("qrcode") if isinstance(data.get("qrcode"), dict) else {}
        candidate = data.get("base64") or qr_nested.get("base64")
        if not candidate:
            return None
        candidate_str = str(candidate)
        if candidate_str.startswith("data:image"):
            return candidate_str
        return f"data:image/png;base64,{candidate_str}"

    async def start_or_connect_session(self, session_name: str, webhook_url: str) -> ProviderSessionResult:
        create_url = f"{self.base_url}/instance/create"
        payload: dict[str, Any] = {
            "instanceName": session_name,
            "qrcode": True,
            "integration": "WHATSAPP-BAILEYS",
            "webhook": {
                "url": webhook_url,
                "enabled": True,
                "events": ["QRCODE_UPDATED", "CONNECTION_UPDATE", "MESSAGES_UPSERT"],
                "webhook_by_events": False,
            },
        }
        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                resp = await client.post(create_url, headers=self._headers(), json=payload)
                if resp.status_code in (200, 201):
                    data = resp.json() if resp.content else {}
                    qr_b64 = self._extract_qr_base64(data)
                    status = "scan_qr_code" if qr_b64 else "connecting"
                    return ProviderSessionResult(status=status, qr_base64=qr_b64, raw=data)

                # Caso a instância já exista, chama o endpoint `/instance/connect/{session_name}`
                qr_b64 = await self.fetch_qr_code(session_name)
                if qr_b64:
                    return ProviderSessionResult(status="scan_qr_code", qr_base64=qr_b64)

                state_resp = await client.get(
                    f"{self.base_url}/instance/connectionState/{session_name}",
                    headers=self._headers(),
                )
                if state_resp.status_code == 200:
                    state_data = state_resp.json()
                    raw_state = (state_data.get("instance") or {}).get("state", "connecting")
                    return ProviderSessionResult(
                        status=EVOLUTION_STATE_MAP.get(raw_state, "connecting"),
                        raw=state_data,
                    )

                return ProviderSessionResult(
                    status="failed",
                    error=f"Evolution HTTP {resp.status_code}: {resp.text[:200]}",
                )
        except httpx.HTTPError as exc:
            return ProviderSessionResult(
                status="failed",
                error=f"Servidor Evolution API ({self.base_url}) inacessível: {exc}",
            )

    async def fetch_qr_code(self, session_name: str) -> str | None:
        connect_url = f"{self.base_url}/instance/connect/{session_name}"
        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                resp = await client.get(connect_url, headers=self._headers())
                if resp.status_code != 200:
                    return None
                return self._extract_qr_base64(resp.json())
        except httpx.HTTPError:
            return None

    async def send_text(self, session_name: str, recipient_phone: str, text: str) -> ProviderSendResult:
        digits = normalize_phone_digits(recipient_phone)
        url = f"{self.base_url}/message/sendText/{session_name}"
        payload = {"number": digits, "text": text}
        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                resp = await client.post(url, headers=self._headers(), json=payload)
                data = resp.json() if resp.content else {}
                if resp.status_code in (200, 201):
                    key = data.get("key") if isinstance(data.get("key"), dict) else {}
                    msg_id = key.get("id")
                    return ProviderSendResult(ok=True, provider_message_id=msg_id, status="sent", raw=data)
                return ProviderSendResult(
                    ok=False,
                    status="failed",
                    error=f"Evolution sendText HTTP {resp.status_code}: {resp.text[:250]}",
                    raw=data,
                )
        except httpx.HTTPError as exc:
            return ProviderSendResult(ok=False, status="failed", error=str(exc))
