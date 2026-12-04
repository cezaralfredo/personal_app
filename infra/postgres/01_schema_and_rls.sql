-- ============================================================================
-- Personal App SaaS — Schema Nativo PostgreSQL 16+ com Row-Level Security (RLS)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Função auxiliar para obter o tenant_id atual da sessão/transação
CREATE OR REPLACE FUNCTION current_app_tenant_id() RETURNS UUID AS $$
BEGIN
    RETURN NULLIF(current_setting('app.current_tenant_id', true), '')::UUID;
EXCEPTION
    WHEN OTHERS THEN
        RETURN NULL;
END;
$$ LANGUAGE plpgsql STABLE;

-- ============================================================================
-- 1. TENANTS (Personais / Studios) & USUÁRIOS
-- ============================================================================

CREATE TABLE IF NOT EXISTS tenants (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(150) NOT NULL,
    slug VARCHAR(80) NOT NULL UNIQUE,
    logo_url TEXT,
    primary_color VARCHAR(20) NOT NULL DEFAULT '#10b981',
    plan_tier VARCHAR(40) NOT NULL DEFAULT 'anchor_pro',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE,
    role VARCHAR(30) NOT NULL CHECK (role IN ('super_admin', 'trainer', 'student')),
    full_name VARCHAR(150) NOT NULL,
    email VARCHAR(180) NOT NULL,
    phone_e164 VARCHAR(30),
    password_hash TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_users_tenant_email UNIQUE (tenant_id, email)
);
CREATE INDEX IF NOT EXISTS ix_users_tenant_role ON users(tenant_id, role);

CREATE TABLE IF NOT EXISTS student_profiles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    birth_date DATE,
    goals TEXT,
    restrictions TEXT,
    anamnesis_data JSONB NOT NULL DEFAULT '{}'::JSONB,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_student_profiles_tenant ON student_profiles(tenant_id);

-- ============================================================================
-- 2. BIBLIOTECA DE EXERCÍCIOS + VÍDEOS DEMONSTRATIVOS & FICHAS DE TREINO
-- ============================================================================

CREATE TABLE IF NOT EXISTS exercises (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name VARCHAR(160) NOT NULL,
    muscle_group VARCHAR(80) NOT NULL,
    equipment VARCHAR(100),
    instructions TEXT,
    video_url TEXT,
    video_provider VARCHAR(30) NOT NULL DEFAULT 'r2_upload'
        CHECK (video_provider IN ('r2_upload', 'youtube', 'vimeo', 'external')),
    thumbnail_url TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_exercises_tenant_muscle ON exercises(tenant_id, muscle_group);

CREATE TABLE IF NOT EXISTS workout_plans (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    student_id UUID REFERENCES student_profiles(id) ON DELETE CASCADE,
    title VARCHAR(160) NOT NULL,
    goal VARCHAR(120),
    notes TEXT,
    is_template BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    valid_from DATE,
    valid_until DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_workout_plans_tenant_student ON workout_plans(tenant_id, student_id);

CREATE TABLE IF NOT EXISTS workout_days (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    workout_plan_id UUID NOT NULL REFERENCES workout_plans(id) ON DELETE CASCADE,
    code VARCHAR(10) NOT NULL, -- Ex.: 'A', 'B', 'C'
    name VARCHAR(120) NOT NULL, -- Ex.: 'Treino A - Superiores'
    sort_order INT NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS ix_workout_days_plan ON workout_days(workout_plan_id, sort_order);

CREATE TABLE IF NOT EXISTS workout_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    workout_day_id UUID NOT NULL REFERENCES workout_days(id) ON DELETE CASCADE,
    exercise_id UUID NOT NULL REFERENCES exercises(id) ON DELETE RESTRICT,
    sort_order INT NOT NULL DEFAULT 0,
    sets INT NOT NULL DEFAULT 3,
    reps VARCHAR(40) NOT NULL DEFAULT '10-12',
    target_load_kg NUMERIC(6, 2),
    rest_seconds INT NOT NULL DEFAULT 60,
    technique_notes TEXT
);
CREATE INDEX IF NOT EXISTS ix_workout_items_day ON workout_items(workout_day_id, sort_order);

-- ============================================================================
-- 3. ACOMPANHAMENTO ONLINE (EXECUÇÃO DE TREINO, RPE, CARGAS E CHECK-IN)
-- ============================================================================

CREATE TABLE IF NOT EXISTS workout_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    student_id UUID NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
    workout_day_id UUID REFERENCES workout_days(id) ON DELETE SET NULL,
    completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    duration_minutes INT,
    rpe INT CHECK (rpe BETWEEN 1 AND 10),
    student_feedback TEXT,
    pain_report TEXT,
    trainer_reply TEXT
);
CREATE INDEX IF NOT EXISTS ix_workout_logs_tenant_student ON workout_logs(tenant_id, student_id, completed_at DESC);

CREATE TABLE IF NOT EXISTS workout_set_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    workout_log_id UUID NOT NULL REFERENCES workout_logs(id) ON DELETE CASCADE,
    exercise_id UUID NOT NULL REFERENCES exercises(id) ON DELETE RESTRICT,
    set_number INT NOT NULL,
    reps_done INT NOT NULL,
    load_kg NUMERIC(6, 2),
    form_check_video_url TEXT
);

CREATE TABLE IF NOT EXISTS progress_checkins (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    student_id UUID NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
    weight_kg NUMERIC(5, 2),
    body_fat_pct NUMERIC(4, 2),
    metrics JSONB NOT NULL DEFAULT '{}'::JSONB,
    photos JSONB NOT NULL DEFAULT '[]'::JSONB,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_progress_checkins_student ON progress_checkins(tenant_id, student_id, created_at DESC);

-- ============================================================================
-- 4. AGENDAMENTO (RESPONSABILIDADE DO PERSONAL + PEDIDO DE REMARCAÇÃO)
-- ============================================================================

CREATE TABLE IF NOT EXISTS appointments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    student_id UUID NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
    starts_at TIMESTAMPTZ NOT NULL,
    ends_at TIMESTAMPTZ NOT NULL,
    session_type VARCHAR(30) NOT NULL DEFAULT 'in_person'
        CHECK (session_type IN ('in_person', 'online', 'assessment')),
    status VARCHAR(30) NOT NULL DEFAULT 'scheduled'
        CHECK (status IN ('scheduled', 'completed', 'cancelled', 'missed', 'reschedule_requested')),
    location_or_link TEXT,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_appointments_tenant_starts ON appointments(tenant_id, starts_at);

CREATE TABLE IF NOT EXISTS reschedule_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    appointment_id UUID NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
    student_id UUID NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
    reason TEXT NOT NULL,
    suggested_slots TEXT,
    status VARCHAR(30) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'approved', 'declined')),
    trainer_response TEXT,
    whatsapp_notified BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    resolved_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS ix_reschedule_requests_tenant_status ON reschedule_requests(tenant_id, status);

-- ============================================================================
-- 5. ÁREA DE INFORMAÇÕES / ANOTAÇÕES DIVERSAS (PRIVADAS DO PERSONAL vs ALUNO)
-- ============================================================================

CREATE TABLE IF NOT EXISTS student_notes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    student_id UUID NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
    author_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    visibility VARCHAR(30) NOT NULL DEFAULT 'private_trainer'
        CHECK (visibility IN ('private_trainer', 'shared_student')),
    category VARCHAR(40) NOT NULL DEFAULT 'general'
        CHECK (category IN ('general', 'clinical', 'anamnesis', 'guidelines', 'nutrition')),
    title VARCHAR(160) NOT NULL,
    content TEXT NOT NULL,
    is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_student_notes_tenant_student ON student_notes(tenant_id, student_id, visibility);

-- ============================================================================
-- 6. CONFIGURAÇÃO MULTI-PROVEDOR DO WHATSAPP (META OFICIAL, WAHA GOWS, EVOLUTION)
-- ============================================================================

CREATE TABLE IF NOT EXISTS whatsapp_connections (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL UNIQUE REFERENCES tenants(id) ON DELETE CASCADE,
    provider VARCHAR(30) NOT NULL
        CHECK (provider IN ('meta_official', 'waha', 'evolution')),
    status VARCHAR(30) NOT NULL DEFAULT 'disconnected'
        CHECK (status IN ('disconnected', 'connecting', 'scan_qr_code', 'working', 'failed')),
    session_name VARCHAR(100) NOT NULL UNIQUE,
    display_phone VARCHAR(40),
    encrypted_credentials TEXT,
    webhook_verify_token VARCHAR(120),
    last_qr_base64 TEXT,
    last_error TEXT,
    last_connected_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS whatsapp_message_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    provider VARCHAR(30) NOT NULL,
    provider_message_id VARCHAR(160),
    direction VARCHAR(15) NOT NULL CHECK (direction IN ('outbound', 'inbound')),
    event_type VARCHAR(50) NOT NULL DEFAULT 'free_text',
    recipient_phone VARCHAR(40) NOT NULL,
    body_preview TEXT,
    status VARCHAR(30) NOT NULL DEFAULT 'queued'
        CHECK (status IN ('queued', 'sent', 'delivered', 'read', 'received', 'failed')),
    raw_payload JSONB NOT NULL DEFAULT '{}'::JSONB,
    error_message TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_whatsapp_msg_idempotency UNIQUE (tenant_id, provider, provider_message_id)
);
CREATE INDEX IF NOT EXISTS ix_whatsapp_logs_tenant_created ON whatsapp_message_logs(tenant_id, created_at DESC);

-- ============================================================================
-- 7. ROW-LEVEL SECURITY (RLS) MULTI-TENANT
-- ============================================================================

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'users',
        'student_profiles',
        'exercises',
        'workout_plans',
        'workout_days',
        'workout_items',
        'workout_logs',
        'workout_set_logs',
        'progress_checkins',
        'appointments',
        'reschedule_requests',
        'student_notes',
        'whatsapp_connections',
        'whatsapp_message_logs'
    ]
    LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
        EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_policy ON %I;', tbl);
        EXECUTE format(
            'CREATE POLICY tenant_isolation_policy ON %I
             USING (current_app_tenant_id() IS NULL OR tenant_id = current_app_tenant_id())
             WITH CHECK (current_app_tenant_id() IS NULL OR tenant_id = current_app_tenant_id());',
            tbl
        );
    END LOOP;
END $$;
