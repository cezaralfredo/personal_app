# Personal App SaaS

Plataforma **SaaS Multi-Tenant** para Personal Trainers (iniciando com o workspace âncora do **Daniel Personal** e pronta para onboarding de novos personais parceiros), desenvolvida com **Python (FastAPI) + PostgreSQL 16 nativo + Redis + React/TypeScript PWA**.

---

## Funcionalidades Implementadas

1. **Criar fichas de atividades físicas:** prescrição estruturada por divisões (Treino A/B/C...), séries, repetições, carga alvo, descanso e observações técnicas.
2. **Inserir vídeo executando a atividade física:** suporte híbrido a upload direto em Object Storage (**Cloudflare R2 / S3** via *Presigned URL*) e vídeos embarcados (YouTube/Vimeo).
3. **Acompanhamento online:** registro de conclusão de treino pelo aluno com esforço percebido (**RPE 1–10**), duração, feedback, relato de dor/desconforto, cronômetro de descanso interativo e resposta do personal.
4. **Agendamento controlado pelo Personal:** criação e gestão de horários exclusiva pelo personal trainer, com fluxo de **Solicitação de Remarcação** enviado pelo aluno (com aviso automático via WhatsApp).
5. **Área de informações / anotações diversas:** separação estrita entre notas **Privadas do Personal** (`private_trainer` — prontuário/lesões, invisíveis para o aluno) e **Compartilhadas com o Aluno** (`shared_student` — avisos e rotinas de aquecimento).
6. **Configuração Multi-Provedor do WhatsApp:**
   - **API Oficial da Meta (WhatsApp Cloud API)** — recomendada para máxima estabilidade, templates transacionais e *WhatsApp Coexistence*;
   - **WAHA (`GOWS` Engine)** — conexão multi-sessão leve com **abertura e renovação automática do QR Code em modal na própria tela via SSE (*Server-Sent Events*)**, fechando automaticamente ao conectar (`working`);
   - **Evolution API v2** — suporte multi-instância com QR Code em tempo real via webhook + SSE.

---

## Estrutura do Repositório

```text
├── backend/                  # API Assíncrona Python 3.12 + FastAPI + SQLAlchemy 2.0
│   ├── app/
│   │   ├── api/v1/           # Endpoints REST + Stream SSE do QR Code + Webhooks
│   │   ├── core/             # Config, Segurança (JWT + Criptografia Fernet/AES), DB/RLS
│   │   ├── models/           # Entidades Multi-Tenant (PostgreSQL UUID + JSONB)
│   │   ├── schemas/          # Contratos Pydantic v2
│   │   └── services/         # Storage R2/S3 + Adapters WhatsApp (Meta, WAHA, Evolution)
│   └── tests/                # Testes automatizados end-to-end (Pytest + HTTPX)
├── frontend/                 # Aplicação Web / PWA (React + TypeScript + Vite)
├── infra/postgres/           # Schema SQL nativo PostgreSQL 16 + Políticas RLS
├── docs/ARCHITECTURE.md      # Detalhamento arquitetural e topologia de servidores
└── docker-compose.yml        # Orquestração isolada (Postgres 16, Redis 7, Backend, WAHA GOWS)
```

---

## Como Executar

### Opção 1: Com Docker Compose (Produção / Stack Completa com Postgres 16 + WAHA `GOWS`)

```bash
cp .env.example .env
docker compose up -d --build
```

Para habilitar também o container da Evolution API v2:
```bash
docker compose --profile evolution up -d
```

### Opção 2: Desenvolvimento Local Rápido (Sem Docker)

**1. Backend (FastAPI):**
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```
* Documentação interativa Swagger: `http://localhost:8000/docs`
* Em modo `development`, o banco inicializa automaticamente o workspace demo `daniel-personal`:
  * **Personal:** `daniel@personal.app` / `daniel123`
  * **Aluno:** `lucas@aluno.app` / `aluno123`

**2. Frontend (React PWA):**
```powershell
cd frontend
npm install
npm run dev
```
* Acesse em: `http://localhost:5173`

---

## Executando os Testes Automatizados

```powershell
cd backend
.\.venv\Scripts\pytest -v
```
