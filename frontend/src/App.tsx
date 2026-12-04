import React, { useState } from "react";
import { LogOut, Sparkles, UserCheck } from "lucide-react";
import { apiRequest, AuthSession } from "./api";
import { TrainerDashboard } from "./components/TrainerDashboard";
import { StudentPortal } from "./components/StudentPortal";

const STORAGE_KEY = "personal_app_auth_session";

export const App: React.FC = () => {
  const [session, setSession] = useState<AuthSession | null>(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved ? (JSON.parse(saved) as AuthSession) : null;
  });

  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("daniel@personal.app");
  const [password, setPassword] = useState("daniel123");
  const [tenantSlug, setTenantSlug] = useState("daniel-personal");

  const [newTenantName, setNewTenantName] = useState("");
  const [newTenantSlug, setNewTenantSlug] = useState("");
  const [newTrainerName, setNewTrainerName] = useState("");
  const [error, setError] = useState<string | null>(null);

  const persistSession = (auth: AuthSession | null) => {
    setSession(auth);
    if (auth) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(auth));
    } else {
      localStorage.removeItem(STORAGE_KEY);
    }
  };

  const performLogin = async (loginEmail: string, loginPassword: string, slug?: string) => {
    setError(null);
    try {
      const auth = await apiRequest<AuthSession>("/auth/login", {
        method: "POST",
        body: JSON.stringify({
          email: loginEmail,
          password: loginPassword,
          tenant_slug: slug || null,
        }),
      });
      persistSession(auth);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleRegisterTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const auth = await apiRequest<AuthSession>("/auth/register-tenant", {
        method: "POST",
        body: JSON.stringify({
          tenant_name: newTenantName,
          tenant_slug: newTenantSlug,
          trainer_name: newTrainerName,
          trainer_email: email,
          trainer_password: password,
        }),
      });
      persistSession(auth);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  if (!session) {
    return (
      <div className="app-shell" style={{ justifyContent: "center", alignItems: "center", padding: "1.5rem" }}>
        <div className="card" style={{ maxWidth: 460, width: "100%" }}>
          <div className="brand" style={{ marginBottom: "0.5rem" }}>
            <span className="brand-dot" />
            <span>Personal App SaaS</span>
          </div>
          <p className="muted" style={{ marginTop: 0 }}>
            Plataforma multi-personal para prescrição de treinos com vídeo, acompanhamento online, agenda e WhatsApp
            integrado.
          </p>

          <div style={{ display: "flex", gap: "0.5rem", marginBottom: "1rem" }}>
            <button
              type="button"
              className="btn btn-outline"
              style={{ flex: 1, fontSize: "0.8rem" }}
              onClick={() => void performLogin("daniel@personal.app", "daniel123", "daniel-personal")}
            >
              <Sparkles size={14} /> Demo: Daniel (Personal)
            </button>
            <button
              type="button"
              className="btn btn-outline"
              style={{ flex: 1, fontSize: "0.8rem" }}
              onClick={() => void performLogin("lucas@aluno.app", "aluno123", "daniel-personal")}
            >
              <UserCheck size={14} /> Demo: Lucas (Aluno)
            </button>
          </div>

          {mode === "login" ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void performLogin(email, password, tenantSlug);
              }}
            >
              <div className="field">
                <label>Workspace do Personal (slug)</label>
                <input value={tenantSlug} onChange={(e) => setTenantSlug(e.target.value)} placeholder="daniel-personal" />
              </div>
              <div className="field">
                <label>E-mail</label>
                <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
              </div>
              <div className="field">
                <label>Senha</label>
                <input required type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
              </div>
              <button type="submit" className="btn btn-primary" style={{ width: "100%" }}>
                Entrar na Plataforma
              </button>
            </form>
          ) : (
            <form onSubmit={handleRegisterTenant}>
              <div className="field">
                <label>Nome do Studio / Marca do Personal</label>
                <input required value={newTenantName} onChange={(e) => setNewTenantName(e.target.value)} />
              </div>
              <div className="field">
                <label>Identificador URL (apenas letras minúsculas, números e hífen)</label>
                <input required value={newTenantSlug} onChange={(e) => setNewTenantSlug(e.target.value)} placeholder="amigo-personal" />
              </div>
              <div className="field">
                <label>Seu Nome</label>
                <input required value={newTrainerName} onChange={(e) => setNewTrainerName(e.target.value)} />
              </div>
              <div className="field">
                <label>Seu E-mail</label>
                <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
              </div>
              <div className="field">
                <label>Senha</label>
                <input required type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
              </div>
              <button type="submit" className="btn btn-primary" style={{ width: "100%" }}>
                Criar Novo Workspace SaaS
              </button>
            </form>
          )}

          {error && <p style={{ color: "#f87171", fontSize: "0.86rem", marginTop: "0.75rem" }}>{error}</p>}

          <div style={{ marginTop: "1rem", textAlign: "center" }}>
            <button
              type="button"
              className="btn btn-outline"
              style={{ fontSize: "0.8rem" }}
              onClick={() => setMode(mode === "login" ? "register" : "login")}
            >
              {mode === "login"
                ? "Novo personal indicado? Criar workspace SaaS"
                : "Já possui acesso? Voltar ao login"}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="app-shell"
      style={{ ["--primary" as string]: session.tenant?.primary_color || "#10b981" }}
    >
      <header className="topbar">
        <div className="brand">
          <span className="brand-dot" />
          <span>{session.tenant?.name || "Personal App"}</span>
          <span className="badge badge-success">
            {session.user.role === "trainer" ? "Painel do Personal" : "Área do Aluno"}
          </span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
          <span className="muted">{session.user.full_name}</span>
          <button className="btn btn-outline" style={{ padding: "0.4rem 0.75rem" }} onClick={() => persistSession(null)}>
            <LogOut size={15} /> Sair
          </button>
        </div>
      </header>

      <main className="container">
        {session.user.role === "student" ? (
          <StudentPortal token={session.access_token} />
        ) : (
          <TrainerDashboard token={session.access_token} />
        )}
      </main>
    </div>
  );
};
