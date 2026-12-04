import re
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any


def normalize_phone_digits(phone: str) -> str:
    digits = re.sub(r"\D", "", phone or "")
    return digits


@dataclass
class ProviderSessionResult:
    status: str  # disconnected | connecting | scan_qr_code | working | failed
    qr_base64: str | None = None
    display_phone: str | None = None
    error: str | None = None
    raw: dict[str, Any] = field(default_factory=dict)


@dataclass
class ProviderSendResult:
    ok: bool
    provider_message_id: str | None = None
    status: str = "sent"
    error: str | None = None
    raw: dict[str, Any] = field(default_factory=dict)


class WhatsAppProvider(ABC):
    provider_name: str

    @abstractmethod
    async def start_or_connect_session(self, session_name: str, webhook_url: str) -> ProviderSessionResult:
        """Inicia/valida a sessão ou conexão do tenant e retorna status + QR Code se aplicável."""

    @abstractmethod
    async def fetch_qr_code(self, session_name: str) -> str | None:
        """Busca o QR Code atual em Data URI Base64 (`data:image/png;base64,...`) se em SCAN_QR_CODE."""

    @abstractmethod
    async def send_text(self, session_name: str, recipient_phone: str, text: str) -> ProviderSendResult:
        """Envia mensagem de texto simples."""

    async def send_template(
        self,
        session_name: str,
        recipient_phone: str,
        template_name: str,
        language_code: str = "pt_BR",
        fallback_text: str = "",
    ) -> ProviderSendResult:
        """
        Provedores não-oficiais (WAHA/Evolution) usam texto formatado diretamente;
        a Meta Oficial sobrescreve este método para disparar Templates aprovados.
        """
        return await self.send_text(session_name, recipient_phone, fallback_text or f"[{template_name}]")
