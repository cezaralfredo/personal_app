import asyncio
import json
from collections import defaultdict
from collections.abc import AsyncGenerator
from datetime import datetime, timezone
from typing import Any


class QrStreamHub:
    """
    Barramento assíncrono por `tenant_id` para atualizar automaticamente a janela/modal
    de conexão WhatsApp (QR Code, renovação a cada ~20s e fechamento automático ao conectar)
    via Server-Sent Events (SSE).
    """

    def __init__(self) -> None:
        self._subscribers: dict[str, set[asyncio.Queue[dict[str, Any]]]] = defaultdict(set)

    async def publish(self, tenant_id: str, payload: dict[str, Any]) -> None:
        event = {
            **payload,
            "tenant_id": tenant_id,
            "emitted_at": datetime.now(timezone.utc).isoformat(),
        }
        queues = list(self._subscribers.get(tenant_id, set()))
        for queue in queues:
            try:
                queue.put_nowait(event)
            except asyncio.QueueFull:
                pass

    async def subscribe(
        self,
        tenant_id: str,
        initial_state: dict[str, Any] | None = None,
        heartbeat_seconds: float = 15.0,
    ) -> AsyncGenerator[str, None]:
        queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=32)
        self._subscribers[tenant_id].add(queue)
        try:
            # Padding inicial padrão SSE (2KB) para forçar flush imediato em proxies reversos em cadeia (NPM/Cloudflare)
            yield ":" + (" " * 2048) + "\n\n"
            if initial_state is not None:
                yield f"event: whatsapp_state\ndata: {json.dumps(initial_state)}\n\n"

            while True:
                try:
                    event = await asyncio.wait_for(queue.get(), timeout=heartbeat_seconds)
                    yield f"event: whatsapp_state\ndata: {json.dumps(event)}\n\n"
                except asyncio.TimeoutError:
                    yield ": heartbeat\n\n"
        finally:
            self._subscribers[tenant_id].discard(queue)
            if not self._subscribers[tenant_id]:
                self._subscribers.pop(tenant_id, None)


qr_stream_hub = QrStreamHub()
