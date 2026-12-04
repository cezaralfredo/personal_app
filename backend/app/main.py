from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.api.v1 import appointments, auth, notes, students, whatsapp, workouts
from app.core.config import get_settings
from app.core.database import AsyncSessionLocal, Base, engine
from app.services.seed import seed_demo_anchor_tenant
from app.services.storage import UPLOADS_ROOT


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    settings = get_settings()
    UPLOADS_ROOT.mkdir(parents=True, exist_ok=True)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    if settings.seed_anchor_tenant:
        async with AsyncSessionLocal() as session:
            await seed_demo_anchor_tenant(session)
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    UPLOADS_ROOT.mkdir(parents=True, exist_ok=True)

    app = FastAPI(
        title=settings.app_name,
        version="0.2.0",
        description=(
            "Plataforma SaaS Multi-Tenant para Personal Trainers: Fichas editáveis, biblioteca de vídeos, "
            "acompanhamento online, agendamento controlado pelo personal, anotações e WhatsApp multi-provedor."
        ),
        lifespan=lifespan,
    )

    allowed_origins = [
        o.strip()
        for o in settings.frontend_origin.split(",")
        if o.strip()
    ] + ["http://localhost:5173", "http://127.0.0.1:5173"]

    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(dict.fromkeys(allowed_origins)),
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.mount("/uploads", StaticFiles(directory=str(UPLOADS_ROOT)), name="uploads")

    prefix = settings.api_v1_prefix
    app.include_router(auth.router, prefix=prefix)
    app.include_router(students.router, prefix=prefix)
    app.include_router(workouts.router, prefix=prefix)
    app.include_router(appointments.router, prefix=prefix)
    app.include_router(notes.router, prefix=prefix)
    app.include_router(whatsapp.router, prefix=prefix)

    @app.get("/health", tags=["Infraestrutura"])
    async def healthcheck() -> dict[str, str]:
        return {"status": "ok", "service": settings.app_name}

    return app


app = create_app()
