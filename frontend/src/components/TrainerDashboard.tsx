import React, { useEffect, useState } from "react";
import {
  Activity,
  Calendar,
  Dumbbell,
  FileText,
  Lock,
  MessageSquare,
  Plus,
  Share2,
  Users,
  Video,
} from "lucide-react";
import { apiRequest } from "../api";
import { WhatsAppSettingsPanel } from "./WhatsAppSettingsPanel";

interface Student {
  id: string;
  full_name: string;
  email: string;
  phone_e164?: string | null;
  goals?: string | null;
  restrictions?: string | null;
}

interface Exercise {
  id: string;
  name: string;
  muscle_group: string;
  equipment?: string | null;
  instructions?: string | null;
  video_url?: string | null;
  video_provider: string;
}

interface WorkoutPlan {
  id: string;
  student_id?: string | null;
  title: string;
  goal?: string | null;
  days: {
    id: string;
    code: string;
    name: string;
    items: {
      id: string;
      sets: number;
      reps: string;
      target_load_kg?: number | null;
      rest_seconds: number;
      exercise: Exercise;
    }[];
  }[];
}

interface WorkoutLog {
  id: string;
  student_id: string;
  completed_at: string;
  duration_minutes?: number | null;
  rpe?: number | null;
  student_feedback?: string | null;
  pain_report?: string | null;
  trainer_reply?: string | null;
}

interface Appointment {
  id: string;
  student_id: string;
  starts_at: string;
  ends_at: string;
  session_type: string;
  status: string;
  location_or_link?: string | null;
}

interface RescheduleReq {
  id: string;
  appointment_id: string;
  student_id: string;
  reason: string;
  suggested_slots?: string | null;
  status: string;
}

interface NoteItem {
  id: string;
  student_id: string;
  visibility: "private_trainer" | "shared_student";
  category: string;
  title: string;
  content: string;
  is_pinned: boolean;
}

export const TrainerDashboard: React.FC<{ token: string }> = ({ token }) => {
  const [activeTab, setActiveTab] = useState<
    "students" | "workouts" | "tracking" | "schedule" | "notes" | "whatsapp"
  >("workouts");

  const [students, setStudents] = useState<Student[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState<string>("");
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [plans, setPlans] = useState<WorkoutPlan[]>([]);
  const [logs, setLogs] = useState<WorkoutLog[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [reschedules, setReschedules] = useState<RescheduleReq[]>([]);
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);

  // Forms
  const [newStudentName, setNewStudentName] = useState("");
  const [newStudentEmail, setNewStudentEmail] = useState("");
  const [newStudentPhone, setNewStudentPhone] = useState("");
  const [newStudentGoals, setNewStudentGoals] = useState("");

  const [exName, setExName] = useState("");
  const [exMuscle, setExMuscle] = useState("Peitoral");
  const [exVideoUrl, setExVideoUrl] = useState("");
  const [exInstructions, setExInstructions] = useState("");

  const [planTitle, setPlanTitle] = useState("");
  const [planExerciseId, setPlanExerciseId] = useState("");
  const [planSets, setPlanSets] = useState(4);
  const [planReps, setPlanReps] = useState("10-12");
  const [planRest, setPlanRest] = useState(75);

  const [apptStart, setApptStart] = useState("");
  const [apptLocation, setApptLocation] = useState("Studio Presencial");

  const [noteTitle, setNoteTitle] = useState("");
  const [noteContent, setNoteContent] = useState("");
  const [noteVisibility, setNoteVisibility] = useState<"private_trainer" | "shared_student">("private_trainer");
  const [replyTexts, setReplyTexts] = useState<Record<string, string>>({});

  const refreshAll = async () => {
    const [stList, exList, planList, logList, apptList, rescList, noteList] = await Promise.all([
      apiRequest<Student[]>("/students", {}, token),
      apiRequest<Exercise[]>("/exercises", {}, token),
      apiRequest<WorkoutPlan[]>("/workout-plans", {}, token),
      apiRequest<WorkoutLog[]>("/workout-logs", {}, token),
      apiRequest<Appointment[]>("/appointments", {}, token),
      apiRequest<RescheduleReq[]>("/appointments/reschedule-requests", {}, token),
      apiRequest<NoteItem[]>("/notes", {}, token),
    ]);
    setStudents(stList);
    if (!selectedStudentId && stList.length > 0) setSelectedStudentId(stList[0].id);
    setExercises(exList);
    if (!planExerciseId && exList.length > 0) setPlanExerciseId(exList[0].id);
    setPlans(planList);
    setLogs(logList);
    setAppointments(apptList);
    setReschedules(rescList);
    setNotes(noteList);
  };

  useEffect(() => {
    void refreshAll();
  }, [token]);

  const studentNameById = (id?: string | null) =>
    students.find((s) => s.id === id)?.full_name || "Modelo / Geral";

  const handleCreateStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiRequest(
      "/students",
      {
        method: "POST",
        body: JSON.stringify({
          full_name: newStudentName,
          email: newStudentEmail,
          phone_e164: newStudentPhone || null,
          goals: newStudentGoals || null,
        }),
      },
      token
    );
    setNewStudentName("");
    setNewStudentEmail("");
    setNewStudentPhone("");
    setNewStudentGoals("");
    setFeedbackBanner("Aluno cadastrado com sucesso (senha inicial padrão: aluno123).");
    await refreshAll();
  };

  const handleGenerateUploadUrl = async () => {
    const res = await apiRequest<{ public_video_url: string }>(
      "/exercises/video-upload-url",
      { method: "POST", body: JSON.stringify({ filename: "execucao_exercicio.mp4" }) },
      token
    );
    setExVideoUrl(res.public_video_url);
    setFeedbackBanner("Presigned URL Cloudflare R2/S3 gerada para upload direto do vídeo!");
  };

  const handleCreateExercise = async (e: React.FormEvent) => {
    e.preventDefault();
    const provider = exVideoUrl.includes("youtube") ? "youtube" : "r2_upload";
    await apiRequest(
      "/exercises",
      {
        method: "POST",
        body: JSON.stringify({
          name: exName,
          muscle_group: exMuscle,
          video_url: exVideoUrl || null,
          video_provider: provider,
          instructions: exInstructions || null,
        }),
      },
      token
    );
    setExName("");
    setExVideoUrl("");
    setExInstructions("");
    setFeedbackBanner("Exercício e vídeo salvos na biblioteca!");
    await refreshAll();
  };

  const handleCreatePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!planExerciseId) return;
    await apiRequest(
      "/workout-plans",
      {
        method: "POST",
        body: JSON.stringify({
          student_id: selectedStudentId || null,
          title: planTitle,
          notify_whatsapp: true,
          days: [
            {
              code: "A",
              name: "Treino Principal",
              items: [
                {
                  exercise_id: planExerciseId,
                  sets: planSets,
                  reps: planReps,
                  rest_seconds: planRest,
                },
              ],
            },
          ],
        }),
      },
      token
    );
    setPlanTitle("");
    setFeedbackBanner("Ficha criada e enviada para o aplicativo do aluno!");
    await refreshAll();
  };

  const handleReplyLog = async (logId: string) => {
    const text = replyTexts[logId];
    if (!text) return;
    await apiRequest(
      `/workout-logs/${logId}/reply`,
      { method: "PATCH", body: JSON.stringify({ trainer_reply: text }) },
      token
    );
    setFeedbackBanner("Feedback do acompanhamento salvo!");
    await refreshAll();
  };

  const handleCreateAppointment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudentId || !apptStart) return;
    const startDt = new Date(apptStart);
    const endDt = new Date(startDt.getTime() + 60 * 60 * 1000);
    await apiRequest(
      "/appointments",
      {
        method: "POST",
        body: JSON.stringify({
          student_id: selectedStudentId,
          starts_at: startDt.toISOString(),
          ends_at: endDt.toISOString(),
          session_type: "in_person",
          location_or_link: apptLocation,
          notify_whatsapp: true,
        }),
      },
      token
    );
    setApptStart("");
    setFeedbackBanner("Horário agendado pelo personal!");
    await refreshAll();
  };

  const handleResolveReschedule = async (reqId: string, status: "approved" | "declined") => {
    await apiRequest(
      `/appointments/reschedule-requests/${reqId}/resolve`,
      {
        method: "POST",
        body: JSON.stringify({
          status,
          trainer_response:
            status === "approved"
              ? "Solicitação recebida! Vamos ajustar o novo horário."
              : "Horário mantido conforme conversado.",
        }),
      },
      token
    );
    await refreshAll();
  };

  const handleCreateNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudentId) return;
    await apiRequest(
      "/notes",
      {
        method: "POST",
        body: JSON.stringify({
          student_id: selectedStudentId,
          visibility: noteVisibility,
          category: noteVisibility === "private_trainer" ? "clinical" : "guidelines",
          title: noteTitle,
          content: noteContent,
          is_pinned: true,
        }),
      },
      token
    );
    setNoteTitle("");
    setNoteContent("");
    setFeedbackBanner("Anotação registrada!");
    await refreshAll();
  };

  return (
    <div>
      {feedbackBanner && (
        <div
          className="card"
          style={{
            marginBottom: "1rem",
            padding: "0.75rem 1rem",
            borderColor: "var(--primary)",
            display: "flex",
            justifyContent: "space-between",
          }}
        >
          <span>{feedbackBanner}</span>
          <button className="btn btn-outline" style={{ padding: "0.2rem 0.6rem" }} onClick={() => setFeedbackBanner(null)}>
            OK
          </button>
        </div>
      )}

      <div className="nav-tabs">
        <button className={`tab-btn ${activeTab === "workouts" ? "active" : ""}`} onClick={() => setActiveTab("workouts")}>
          <Dumbbell size={16} /> 1 & 2. Fichas + Vídeos
        </button>
        <button className={`tab-btn ${activeTab === "tracking" ? "active" : ""}`} onClick={() => setActiveTab("tracking")}>
          <Activity size={16} /> 3. Acompanhamento Online
        </button>
        <button className={`tab-btn ${activeTab === "schedule" ? "active" : ""}`} onClick={() => setActiveTab("schedule")}>
          <Calendar size={16} /> 4. Agenda & Remarcações
        </button>
        <button className={`tab-btn ${activeTab === "notes" ? "active" : ""}`} onClick={() => setActiveTab("notes")}>
          <FileText size={16} /> 5. Informações / Anotações
        </button>
        <button className={`tab-btn ${activeTab === "students" ? "active" : ""}`} onClick={() => setActiveTab("students")}>
          <Users size={16} /> Alunos ({students.length})
        </button>
        <button className={`tab-btn ${activeTab === "whatsapp" ? "active" : ""}`} onClick={() => setActiveTab("whatsapp")}>
          <MessageSquare size={16} /> Config. WhatsApp
        </button>
      </div>

      {activeTab === "workouts" && (
        <div className="grid-2">
          <div className="card">
            <h3>
              <Video size={17} style={{ verticalAlign: "middle" }} /> Biblioteca de Exercícios com Vídeo
            </h3>
            <form onSubmit={handleCreateExercise}>
              <div className="field">
                <label>Nome da Atividade Física</label>
                <input required value={exName} onChange={(e) => setExName(e.target.value)} placeholder="Ex.: Elevação Lateral Polia" />
              </div>
              <div className="field">
                <label>Grupo Muscular</label>
                <input required value={exMuscle} onChange={(e) => setExMuscle(e.target.value)} />
              </div>
              <div className="field">
                <label>Vídeo Executando a Atividade (URL YouTube/Embed ou Upload Cloudflare R2)</label>
                <div style={{ display: "flex", gap: "0.5rem" }}>
                  <input
                    style={{ flex: 1 }}
                    value={exVideoUrl}
                    onChange={(e) => setExVideoUrl(e.target.value)}
                    placeholder="https://www.youtube.com/embed/..."
                  />
                  <button type="button" className="btn btn-outline" onClick={() => void handleGenerateUploadUrl()}>
                    Gerar URL R2
                  </button>
                </div>
              </div>
              <div className="field">
                <label>Instruções de Execução</label>
                <textarea rows={2} value={exInstructions} onChange={(e) => setExInstructions(e.target.value)} />
              </div>
              <button type="submit" className="btn btn-primary">
                <Plus size={16} /> Salvar Exercício com Vídeo
              </button>
            </form>

            <hr style={{ borderColor: "var(--border)", margin: "1.1rem 0" }} />
            <h4 style={{ margin: "0 0 0.5rem 0", fontSize: "0.9rem" }}>Exercícios Cadastrados ({exercises.length})</h4>
            {exercises.map((ex) => (
              <div key={ex.id} style={{ padding: "0.45rem 0", borderBottom: "1px solid var(--border)", fontSize: "0.86rem" }}>
                <strong>{ex.name}</strong> <span className="muted">({ex.muscle_group})</span>
                {ex.video_url && <span className="badge badge-success" style={{ marginLeft: "0.5rem" }}>Vídeo vinculado</span>}
              </div>
            ))}
          </div>

          <div className="card">
            <h3>Montar Ficha de Atividades Físicas</h3>
            <form onSubmit={handleCreatePlan}>
              <div className="field">
                <label>Aluno</label>
                <select value={selectedStudentId} onChange={(e) => setSelectedStudentId(e.target.value)}>
                  {students.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.full_name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Título da Ficha</label>
                <input required value={planTitle} onChange={(e) => setPlanTitle(e.target.value)} placeholder="Ex.: Hipertrofia Mesociclo 2" />
              </div>
              <div className="field">
                <label>Atividade Principal</label>
                <select value={planExerciseId} onChange={(e) => setPlanExerciseId(e.target.value)}>
                  {exercises.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {ex.name} ({ex.muscle_group})
                    </option>
                  ))}
                </select>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "0.6rem" }}>
                <div className="field">
                  <label>Séries</label>
                  <input type="number" value={planSets} onChange={(e) => setPlanSets(Number(e.target.value))} />
                </div>
                <div className="field">
                  <label>Repetições</label>
                  <input value={planReps} onChange={(e) => setPlanReps(e.target.value)} />
                </div>
                <div className="field">
                  <label>Descanso (s)</label>
                  <input type="number" value={planRest} onChange={(e) => setPlanRest(Number(e.target.value))} />
                </div>
              </div>
              <button type="submit" className="btn btn-primary">
                <Plus size={16} /> Publicar Ficha para o Aluno
              </button>
            </form>

            <hr style={{ borderColor: "var(--border)", margin: "1.1rem 0" }} />
            <h4 style={{ margin: "0 0 0.5rem 0", fontSize: "0.9rem" }}>Fichas Ativas ({plans.length})</h4>
            {plans.map((p) => (
              <div key={p.id} style={{ padding: "0.6rem", background: "#0f172a", borderRadius: "0.5rem", marginBottom: "0.5rem" }}>
                <strong>{p.title}</strong> — <span className="muted">{studentNameById(p.student_id)}</span>
                <div className="muted">Divisões: {p.days.map((d) => `${d.code} (${d.items.length} exerc.)`).join(", ")}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === "tracking" && (
        <div className="card">
          <h3>Acompanhamento Online de Execução & Feedback</h3>
          {logs.length === 0 ? (
            <p className="muted">Nenhum treino concluído registrado pelos alunos ainda.</p>
          ) : (
            logs.map((log) => (
              <div
                key={log.id}
                style={{
                  padding: "1rem",
                  background: "#0f172a",
                  borderRadius: "0.65rem",
                  border: "1px solid var(--border)",
                  marginBottom: "0.85rem",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap" }}>
                  <strong>{studentNameById(log.student_id)}</strong>
                  <span className="badge badge-success">
                    RPE {log.rpe || "-"} / 10 · {log.duration_minutes || "-"} min
                  </span>
                </div>
                {log.student_feedback && <p style={{ margin: "0.4rem 0" }}>Relato do aluno: "{log.student_feedback}"</p>}
                {log.pain_report && <p style={{ color: "#f87171", margin: "0.3rem 0" }}>Atenção/Dor: {log.pain_report}</p>}
                {log.trainer_reply ? (
                  <p className="muted" style={{ marginTop: "0.4rem" }}>
                    Sua resposta: <strong>{log.trainer_reply}</strong>
                  </p>
                ) : (
                  <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.6rem" }}>
                    <input
                      style={{ flex: 1 }}
                      placeholder="Responder orientação ao aluno..."
                      value={replyTexts[log.id] || ""}
                      onChange={(e) => setReplyTexts({ ...replyTexts, [log.id]: e.target.value })}
                    />
                    <button className="btn btn-primary" onClick={() => void handleReplyLog(log.id)}>
                      Responder
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {activeTab === "schedule" && (
        <div className="grid-2">
          <div className="card">
            <h3>Agendar Sessão (Responsabilidade do Personal)</h3>
            <form onSubmit={handleCreateAppointment}>
              <div className="field">
                <label>Aluno</label>
                <select value={selectedStudentId} onChange={(e) => setSelectedStudentId(e.target.value)}>
                  {students.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.full_name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Data e Hora do Treino</label>
                <input required type="datetime-local" value={apptStart} onChange={(e) => setApptStart(e.target.value)} />
              </div>
              <div className="field">
                <label>Local / Link</label>
                <input value={apptLocation} onChange={(e) => setApptLocation(e.target.value)} />
              </div>
              <button type="submit" className="btn btn-primary">
                <Calendar size={16} /> Confirmar Agendamento
              </button>
            </form>

            <hr style={{ borderColor: "var(--border)", margin: "1.1rem 0" }} />
            <h4 style={{ margin: "0 0 0.5rem 0", fontSize: "0.9rem" }}>Próximos Horários</h4>
            {appointments.map((a) => (
              <div key={a.id} style={{ padding: "0.55rem 0", borderBottom: "1px solid var(--border)", fontSize: "0.86rem" }}>
                <strong>{studentNameById(a.student_id)}</strong> — {new Date(a.starts_at).toLocaleString("pt-BR")}
                <span className="badge badge-warning" style={{ marginLeft: "0.5rem" }}>
                  {a.status}
                </span>
              </div>
            ))}
          </div>

          <div className="card">
            <h3>Solicitações de Remarcação dos Alunos</h3>
            <p className="muted">
              Quando o aluno precisa remarcar, ele envia o pedido pelo app (que também notifica seu WhatsApp) para você
              definir o novo horário.
            </p>
            {reschedules.length === 0 ? (
              <p className="muted">Nenhuma solicitação pendente.</p>
            ) : (
              reschedules.map((r) => (
                <div key={r.id} style={{ padding: "0.8rem", background: "#0f172a", borderRadius: "0.55rem", marginBottom: "0.6rem" }}>
                  <strong>{studentNameById(r.student_id)}</strong> — Status: <span className="muted">{r.status}</span>
                  <div style={{ fontSize: "0.88rem", margin: "0.3rem 0" }}>Motivo: {r.reason}</div>
                  {r.suggested_slots && <div className="muted">Sugestão do aluno: {r.suggested_slots}</div>}
                  {r.status === "pending" && (
                    <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.6rem" }}>
                      <button className="btn btn-primary" onClick={() => void handleResolveReschedule(r.id, "approved")}>
                        Aceitar & Ajustar
                      </button>
                      <button className="btn btn-outline" onClick={() => void handleResolveReschedule(r.id, "declined")}>
                        Manter Atual
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {activeTab === "notes" && (
        <div className="grid-2">
          <div className="card">
            <h3>Nova Informação / Anotação</h3>
            <form onSubmit={handleCreateNote}>
              <div className="field">
                <label>Aluno</label>
                <select value={selectedStudentId} onChange={(e) => setSelectedStudentId(e.target.value)}>
                  {students.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.full_name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Visibilidade</label>
                <select
                  value={noteVisibility}
                  onChange={(e) => setNoteVisibility(e.target.value as "private_trainer" | "shared_student")}
                >
                  <option value="private_trainer">Privada do Personal (Prontuário/Lesões — aluno NÃO vê)</option>
                  <option value="shared_student">Compartilhada com o Aluno (Orientações/Avisos no app)</option>
                </select>
              </div>
              <div className="field">
                <label>Título</label>
                <input required value={noteTitle} onChange={(e) => setNoteTitle(e.target.value)} />
              </div>
              <div className="field">
                <label>Conteúdo</label>
                <textarea required rows={3} value={noteContent} onChange={(e) => setNoteContent(e.target.value)} />
              </div>
              <button type="submit" className="btn btn-primary">
                Salvar Anotação
              </button>
            </form>
          </div>

          <div className="card">
            <h3>Histórico de Anotações ({notes.length})</h3>
            {notes.map((n) => (
              <div key={n.id} style={{ padding: "0.75rem", background: "#0f172a", borderRadius: "0.55rem", marginBottom: "0.65rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <strong>{n.title}</strong>
                  {n.visibility === "private_trainer" ? (
                    <span className="badge badge-private">
                      <Lock size={12} /> Privada (Personal)
                    </span>
                  ) : (
                    <span className="badge badge-success">
                      <Share2 size={12} /> Visível ao Aluno
                    </span>
                  )}
                </div>
                <p style={{ margin: "0.4rem 0 0 0", fontSize: "0.88rem" }}>{n.content}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === "students" && (
        <div className="grid-2">
          <div className="card">
            <h3>Cadastrar Novo Aluno</h3>
            <form onSubmit={handleCreateStudent}>
              <div className="field">
                <label>Nome Completo</label>
                <input required value={newStudentName} onChange={(e) => setNewStudentName(e.target.value)} />
              </div>
              <div className="field">
                <label>E-mail de Acesso</label>
                <input required type="email" value={newStudentEmail} onChange={(e) => setNewStudentEmail(e.target.value)} />
              </div>
              <div className="field">
                <label>WhatsApp (E.164)</label>
                <input placeholder="+5511988887777" value={newStudentPhone} onChange={(e) => setNewStudentPhone(e.target.value)} />
              </div>
              <div className="field">
                <label>Objetivos Principais</label>
                <input value={newStudentGoals} onChange={(e) => setNewStudentGoals(e.target.value)} />
              </div>
              <button type="submit" className="btn btn-primary">
                <Plus size={16} /> Cadastrar Aluno
              </button>
            </form>
          </div>

          <div className="card">
            <h3>Carteira de Alunos Ativos</h3>
            {students.map((st) => (
              <div key={st.id} style={{ padding: "0.75rem", background: "#0f172a", borderRadius: "0.55rem", marginBottom: "0.6rem" }}>
                <strong>{st.full_name}</strong> <span className="muted">({st.email})</span>
                {st.goals && <div className="muted">Objetivo: {st.goals}</div>}
                {st.restrictions && <div style={{ fontSize: "0.82rem", color: "#fbbf24" }}>Restrições: {st.restrictions}</div>}
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === "whatsapp" && <WhatsAppSettingsPanel token={token} />}
    </div>
  );
};
