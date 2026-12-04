# Arquitetura da Plataforma — Personal App SaaS

Plataforma **SaaS Multi-Tenant** voltada para Personal Trainers (iniciando com cliente âncora **Daniel** e pronta para expansão para outros profissionais), construída com **Python (FastAPI) + PostgreSQL 16 nativo + Redis + Frontend React PWA**.

---

## 1. Visão Geral dos Módulos de Negócio

1. **Multi-Tenancy e Identidade Visual (`tenants`, `users`, `student_profiles`)**
   - Isolamento estrito por `tenant_id` em todas as entidades de negócio + suporte a **Row-Level Security (RLS)** nativo no PostgreSQL (`SET LOCAL app.current_tenant_id`).
   - Configuração de marca por personal (`name`, `slug`, `logo_url`, `primary_color`) para experiência personalizada ao aluno.
   - Separação entre credencial de login (`users`) e vínculo com o personal (`student_profiles`), permitindo que um mesmo e-mail/aluno possa existir em mais de um tenant sem conflito.

2. **Fichas de Atividades Físicas e Vídeos (`exercises`, `workout_plans`, `workout_days`, `workout_items`)**
   - Biblioteca de exercícios por tenant (com suporte a templates globais).
   - Suporte híbrido de vídeo demonstrativo:
     - **Upload direto para Cloudflare R2 / S3** via *Presigned URL* (sem trafegar binário pesado pela memória da API Python);
     - **Links externos** (YouTube Não Listado / Vimeo).
   - Prescrição estruturada por divisões (Treino A, B, C...), séries, repetições, carga sugerida, tempo de descanso (cronômetro no app) e observações técnicas.

3. **Acompanhamento Online (`workout_logs`, `workout_set_logs`, `progress_checkins`)**
   - Registro de treinos concluídos pelo aluno com percepção de esforço (**RPE 1–10**), duração, feedback e relato de dor/desconforto.
   - Histórico série a série (carga utilizada, repetições feitas e vídeo opcional de execução *form check*).
   - Check-ins periódicos de evolução (peso, medidas e questionário customizável via `JSONB`).

4. **Agendamento Controlado pelo Personal (`appointments`, `reschedule_requests`)**
   - Criação, confirmação e gestão de horários sob responsabilidade exclusiva do **Personal Trainer**.
   - Visão clara das próximas sessões para o aluno.
   - **Fluxo de Remarcação:** o aluno solicita remarcação informando motivo e sugestão de horário -> o sistema registra o pedido no painel e dispara notificação automática para o WhatsApp do personal.

5. **Área de Informações e Anotações (`student_notes`)**
   - Separação explícita de visibilidade:
     - `private_trainer`: prontuário/observações exclusivas do personal (lesões, perfil comportamental, restrições);
     - `shared_student`: orientações gerais, avisos de aquecimento, metas e recados visíveis no app do aluno.
   - Suporte a fixação no topo (`is_pinned`) e categorização (`clinical`, `anamnese`, `guidelines`, `general`).

6. **Central Multi-Provedor de WhatsApp (`whatsapp_connections`, `whatsapp_message_logs`)**
   - Arquitetura baseada em **Strategy / Adapter Pattern** (`WhatsAppProvider`):
     - **`MetaOfficialProvider`**: WhatsApp Business Cloud API (suporte a *Coexistence*, envio de templates transacionais e validação HMAC `X-Hub-Signature-256`).
     - **`WahaProvider`**: WAHA com engine **`GOWS`** (Go/Whatsmeow) para baixo consumo de memória em multi-tenant, criação automática de sessão `tenant_<id>` e captura do QR Code (`GET /api/{session}/auth/qr`).
     - **`EvolutionProvider`**: Evolution API v2 multi-instância (`POST /instance/create`, `GET /instance/connect/{instance}`).
   - **Janela de QR Code Automática (SSE):** quando o personal clica em conectar (WAHA ou Evolution), o frontend abre um modal que escuta `/api/v1/whatsapp/qr-stream` via *Server-Sent Events*. O QR Code aparece e renova automaticamente na tela e fecha sozinho assim que o webhook reporta status `working`.

---

## 2. Topologia Recomendada em Produção

```text
                [ Cloudflare (DNS / WAF / CDN / R2 Videos) ]
                                    │
                       [ Caddy / Traefik (HTTPS) ]
                                    │
          ┌─────────────────────────┴─────────────────────────┐
          ▼                                                   ▼
[ Nó 1: Core do SaaS ]                            [ Nó 2: Motores WhatsApp ]
• Frontend React PWA                              • WAHA (engine GOWS) + Volume/DB
• Backend FastAPI (Async)                         • Evolution API v2 (opcional)
• Worker Assíncrono (Redis / ARQ)                 • Isolados em rede privada
• PostgreSQL 16 (RLS + Backups R2)                • Limite de RAM/CPU por container
```
