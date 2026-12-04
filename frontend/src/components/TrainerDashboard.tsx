import React, { useEffect, useState } from "react";
import {
  Activity,
  Calendar,
  Dumbbell,
  FileText,
  Film,
  Lock,
  MessageSquare,
  Plus,
  Share2,
  Trash2,
  Users,
} from "lucide-react";
import { apiRequest } from "../api";
import { ExerciseItem, VideoLibraryPage } from "./VideoLibraryPage";
import { WhatsAppSettingsPanel } from "./WhatsAppSettingsPanel";
import { WorkoutPlanData, WorkoutPlansPage } from "./WorkoutPlansPage";

interface Student {
  id: string;
  full_name: string;
  email: string;
  phone_e164?: string | null;
  goals?: string | null;
  restrictions?: string | null;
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

type TrainerPage = "workouts" | "videos" | "tracking" | "schedule" | "students" | "notes" | "whatsapp";

const STATUS_LABELS: Record<string, string> = {
  scheduled: "Agendado",
  completed: "Realizado",
  cancelled: "Cancelado",
  missed: "Faltou",
  reschedule_requested: "Pediu remarcação",
};

export const TrainerDashboard: React.FC<{ token: string }> = ({ token }) => {
  const [activePage, setActivePage] = useState<TrainerPage>("workouts");

  const [students, setStudents] = useState<Student[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState<string>("");
  const [exercises, setExercises] = useState<ExerciseItem[]>([]);
  const [plans, setPlans] = useState<WorkoutPlanData[]>([]);
  const [logs, setLogs] = useState<WorkoutLog[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [reschedules, setReschedules] = useState<RescheduleReq[]>([]);
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);

  // Forms de Alunos, Agenda e Anotações
  const [newStudentName, setNewStudentName] = useState("");
  const [newStudentEmail, setNewStudentEmail] = useState("");
  const [newStudentPhone, setNewStudentPhone] = useState("");
  const [newStudentGoals, setNewStudentGoals] = useState("");
  const [newStudentRestrictions, setNewStudentRestrictions] = useState("");

  const [apptStart, setApptStart] = useState("");
  const [apptLocation, setApptLocation] = useState("Aula Presencial");

  const [noteTitle, setNoteTitle] = useState("");
  const [noteContent, setNoteContent] = useState("");
  const [noteVisibility, setNoteVisibility] = useState<"private_trainer" | "shared_student">("private_trainer");
  const [replyTexts, setReplyTexts] = useState<Record<string, string>>({});

  const refreshAll = async () => {
    const [stList, exList, planList, logList, apptList, rescList, noteList] = await Promise.all([
      apiRequest<Student[]>("/students", {}, token),
      apiRequest<ExerciseItem[]>("/exercises", {}, token),
      apiRequest<WorkoutPlanData[]>("/workout-plans", {}, token),
      apiRequest<WorkoutLog[]>("/workout-logs", {}, token),
      apiRequest<Appointment[]>("/appointments", {}, token),
      apiRequest<RescheduleReq[]>("/appointments/reschedule-requests", {}, token),
      apiRequest<NoteItem[]>("/notes", {}, token),
    ]);
    setStudents(stList);
    if (!selectedStudentId && stList.length > 0) setSelectedStudentId(stList[0].id);
    setExercises(exList);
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
    students.find((s) => s.id === id)?.full_name || "Aluno";

  const handleCreateStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest(
        "/students",
        {
          method: "POST",
          body: JSON.stringify({
            full_name: newStudentName,
            email: newStudentEmail,
            phone_e164: newStudentPhone || null,
            goals: newStudentGoals || null,
            restrictions: newStudentRestrictions || null,
          }),
        },
        token
      );
      setNewStudentName("");
      setNewStudentEmail("");
      setNewStudentPhone("");
      setNewStudentGoals("");
      setNewStudentRestrictions("");
      setFeedbackBanner("Aluno cadastrado! A senha inicial dele no aplicativo é: aluno123");
      await refreshAll();
    } catch (err) {
      setFeedbackBanner((err as Error).message);
    }
  };

  const handleReplyLog = async (logId: string) => {
    const text = replyTexts[logId];
    if (!text) return;
    await apiRequest(
      `/workout-logs/${logId}/reply`,
      { method: "PATCH", body: JSON.stringify({ trainer_reply: text }) },
      token
    );
    setFeedbackBanner("Sua resposta foi enviada para o aluno!");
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
    setFeedbackBanner("Horário agendado com sucesso!");
    await refreshAll();
  };

  const handleAppointmentStatus = async (apptId: string, status: "completed" | "cancelled") => {
    await apiRequest(
      `/appointments/${apptId}`,
      { method: "PATCH", body: JSON.stringify({ status }) },
      token
    );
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
              ? "Pedido aceito! Vamos combinar o novo horário."
              : "Horário mantido conforme combinado.",
        }),
      },
      token
    );
    setFeedbackBanner("Solicitação de remarcação respondida!");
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
    setFeedbackBanner("Anotação salva!");
    await refreshAll();
  };

  const handleDeleteNote = async (noteId: string) => {
    if (!window.confirm("Deseja apagar esta anotação?")) return;
    await apiRequest(`/notes/${noteId}`, { method: "DELETE" }, token);
    await refreshAll();
  };

  const pendingReschedules = reschedules.filter((r) => r.status === "pending").length;

  const menuItems: { id: TrainerPage; title: string; subtitle: string; icon: React.ReactNode }[] = [
    {
      id: "workouts",
      title: "Fichas de Treino",
      subtitle: `${plans.length} ficha(s) · Criar e editar`,
      icon: <Dumbbell size={19} />,
    },
    {
      id: "videos",
      title: "Biblioteca de Vídeos",
      subtitle: `${exercises.length} exercício(s) com vídeo`,
      icon: <Film size={19} />,
    },
    {
      id: "tracking",
      title: "Acompanhamento",
      subtitle: "Treinos concluídos online",
      icon: <Activity size={19} />,
    },
    {
      id: "schedule",
      title: "Agenda de Horários",
      subtitle: pendingReschedules > 0 ? `${pendingReschedules} pedido(s) pendente(s)` : "Marcar e remarcar aulas",
      icon: <Calendar size={19} />,
    },
    {
      id: "students",
      title: "Meus Alunos",
      subtitle: `${students.length} aluno(s) cadastrado(s)`,
      icon: <Users size={19} />,
    },
    {
      id: "notes",
      title: "Anotações e Avisos",
      subtitle: "Notas privadas e recados",
      icon: <FileText size={19} />,
    },
    {
      id: "whatsapp",
      title: "WhatsApp",
      subtitle: "Conectar QR Code e avisos",
      icon: <MessageSquare size={19} />,
    },
  ];

  return (
    <div className="trainer-layout">
      {/* ÁREA DA PÁGINA ATUAL (ESQUERDA / CENTRO) */}
      <section className="trainer-page-content">
        {feedbackBanner && (
          <div
            className="card"
            style={{
              marginBottom: "1.1rem",
              padding: "0.75rem 1rem",
              borderColor: "var(--primary)",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: "0.75rem",
            }}
          >
            <span>{feedbackBanner}</span>
            <button className="btn btn-outline btn-sm" onClick={() => setFeedbackBanner(null)}>
              Fechar
            </button>
          </div>
        )}

        {activePage === "workouts" && (
          <WorkoutPlansPage
            token={token}
            students={students}
            exercises={exercises}
            plans={plans}
            onChanged={refreshAll}
            onNotify={setFeedbackBanner}
            onGoToVideos={() => setActivePage("videos")}
          />
        )}

        {activePage === "videos" && (
          <VideoLibraryPage
            token={token}
            exercises={exercises}
            onChanged={refreshAll}
            onNotify={setFeedbackBanner}
          />
        )}

        {activePage === "tracking" && (
          <div>
            <div className="page-header">
              <div>
                <h2>Acompanhamento Online dos Alunos</h2>
                <p>Veja quando seus alunos treinaram, o nível de esforço que sentiram (de 1 a 10) e envie orientações.</p>
              </div>
            </div>

            {logs.length === 0 ? (
              <div className="card">
                <p className="muted">Assim que um aluno concluir um treino no celular dele, o relato aparecerá aqui.</p>
              </div>
            ) : (
              logs.map((log) => (
                <div key={log.id} className="card" style={{ marginBottom: "1rem" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "0.5rem" }}>
                    <strong>{studentNameById(log.student_id)}</strong>
                    <span className="badge badge-success">
                      Esforço sentido: {log.rpe || "-"} de 10 · Tempo: {log.duration_minutes || "-"} min
                    </span>
                  </div>
                  <div className="muted" style={{ marginTop: "0.2rem" }}>
                    Concluído em {new Date(log.completed_at).toLocaleString("pt-BR")}
                  </div>
                  {log.student_feedback && (
                    <p style={{ margin: "0.55rem 0" }}>Comentário do aluno: "{log.student_feedback}"</p>
                  )}
                  {log.pain_report && (
                    <p style={{ color: "#f87171", margin: "0.4rem 0" }}>
                      Relato de dor ou desconforto: <strong>{log.pain_report}</strong>
                    </p>
                  )}
                  {log.trainer_reply ? (
                    <p className="muted" style={{ marginTop: "0.5rem" }}>
                      Sua orientação enviada: <strong>{log.trainer_reply}</strong>
                    </p>
                  ) : (
                    <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.75rem" }}>
                      <input
                        style={{ flex: 1 }}
                        placeholder="Escreva um incentivo ou ajuste para o próximo treino..."
                        value={replyTexts[log.id] || ""}
                        onChange={(e) => setReplyTexts({ ...replyTexts, [log.id]: e.target.value })}
                      />
                      <button className="btn btn-primary" onClick={() => void handleReplyLog(log.id)}>
                        Enviar Resposta
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {activePage === "schedule" && (
          <div>
            <div className="page-header">
              <div>
                <h2>Agenda de Aulas e Pedidos de Remarcação</h2>
                <p>Você define os horários das aulas. Se o aluno precisar mudar um horário, o pedido dele aparece ao lado.</p>
              </div>
            </div>

            <div className="grid-2">
              <div className="card">
                <h3>Marcar Novo Horário para um Aluno</h3>
                <form onSubmit={handleCreateAppointment}>
                  <div className="field">
                    <label>Escolha o Aluno</label>
                    <select value={selectedStudentId} onChange={(e) => setSelectedStudentId(e.target.value)}>
                      {students.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.full_name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label>Dia e Hora da Aula</label>
                    <input required type="datetime-local" value={apptStart} onChange={(e) => setApptStart(e.target.value)} />
                  </div>
                  <div className="field">
                    <label>Local da Aula ou Link Online</label>
                    <input value={apptLocation} onChange={(e) => setApptLocation(e.target.value)} />
                  </div>
                  <button type="submit" className="btn btn-primary">
                    <Calendar size={16} /> Agendar Horário
                  </button>
                </form>

                <hr style={{ borderColor: "var(--border)", margin: "1.15rem 0" }} />
                <h4 style={{ margin: "0 0 0.6rem 0" }}>Horários Marcados</h4>
                {appointments.map((a) => (
                  <div
                    key={a.id}
                    style={{
                      padding: "0.65rem 0",
                      borderBottom: "1px solid var(--border)",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      flexWrap: "wrap",
                      gap: "0.5rem",
                    }}
                  >
                    <div>
                      <strong>{studentNameById(a.student_id)}</strong>
                      <div className="muted">{new Date(a.starts_at).toLocaleString("pt-BR")}</div>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
                      <span className="badge badge-warning">{STATUS_LABELS[a.status] || a.status}</span>
                      {a.status === "scheduled" && (
                        <>
                          <button
                            className="btn btn-outline btn-sm"
                            onClick={() => void handleAppointmentStatus(a.id, "completed")}
                          >
                            Concluída
                          </button>
                          <button
                            className="btn btn-danger btn-sm"
                            onClick={() => void handleAppointmentStatus(a.id, "cancelled")}
                          >
                            Cancelar
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div className="card">
                <h3>Pedidos de Remarcação dos Alunos</h3>
                {reschedules.length === 0 ? (
                  <p className="muted">Nenhum aluno pediu remarcação até o momento.</p>
                ) : (
                  reschedules.map((r) => (
                    <div
                      key={r.id}
                      style={{
                        padding: "0.85rem",
                        background: "#0f172a",
                        borderRadius: "0.6rem",
                        marginBottom: "0.65rem",
                        border: "1px solid var(--border)",
                      }}
                    >
                      <strong>{studentNameById(r.student_id)}</strong>
                      <div style={{ fontSize: "0.88rem", margin: "0.3rem 0" }}>Motivo: {r.reason}</div>
                      {r.suggested_slots && <div className="muted">Sugestão do aluno: {r.suggested_slots}</div>}
                      {r.status === "pending" ? (
                        <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.65rem" }}>
                          <button className="btn btn-primary btn-sm" onClick={() => void handleResolveReschedule(r.id, "approved")}>
                            Aceitar Pedido
                          </button>
                          <button className="btn btn-outline btn-sm" onClick={() => void handleResolveReschedule(r.id, "declined")}>
                            Manter Horário Atual
                          </button>
                        </div>
                      ) : (
                        <span className="badge badge-success" style={{ marginTop: "0.4rem" }}>
                          {r.status === "approved" ? "Atendido" : "Recusado"}
                        </span>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {activePage === "students" && (
          <div>
            <div className="page-header">
              <div>
                <h2>Meus Alunos</h2>
                <p>Cadastre seus alunos para liberar o acesso individual deles às fichas, vídeos e acompanhamento.</p>
              </div>
            </div>

            <div className="grid-2">
              <div className="card">
                <h3>Cadastrar Novo Aluno</h3>
                <form onSubmit={handleCreateStudent}>
                  <div className="field">
                    <label>Nome Completo do Aluno</label>
                    <input required value={newStudentName} onChange={(e) => setNewStudentName(e.target.value)} />
                  </div>
                  <div className="field">
                    <label>E-mail do Aluno (usado para ele entrar no app)</label>
                    <input required type="email" value={newStudentEmail} onChange={(e) => setNewStudentEmail(e.target.value)} />
                  </div>
                  <div className="field">
                    <label>WhatsApp com DDD (opcional)</label>
                    <input placeholder="Ex.: 5511988887777" value={newStudentPhone} onChange={(e) => setNewStudentPhone(e.target.value)} />
                  </div>
                  <div className="field">
                    <label>Objetivo do Aluno</label>
                    <input
                      placeholder="Ex.: Emagrecimento, fortalecimento lombar"
                      value={newStudentGoals}
                      onChange={(e) => setNewStudentGoals(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label>Cuidados ou Lesões (opcional)</label>
                    <input
                      placeholder="Ex.: Condromalácia patelar leve"
                      value={newStudentRestrictions}
                      onChange={(e) => setNewStudentRestrictions(e.target.value)}
                    />
                  </div>
                  <button type="submit" className="btn btn-primary">
                    <Plus size={16} /> Cadastrar Aluno
                  </button>
                </form>
              </div>

              <div className="card">
                <h3>Alunos Cadastrados ({students.length})</h3>
                {students.map((st) => (
                  <div
                    key={st.id}
                    style={{ padding: "0.85rem", background: "#0f172a", borderRadius: "0.6rem", marginBottom: "0.65rem" }}
                  >
                    <strong>{st.full_name}</strong> <span className="muted">({st.email})</span>
                    {st.goals && <div className="muted">Objetivo: {st.goals}</div>}
                    {st.restrictions && (
                      <div style={{ fontSize: "0.83rem", color: "#fbbf24", marginTop: "0.2rem" }}>
                        Cuidados/Restrições: {st.restrictions}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {activePage === "notes" && (
          <div>
            <div className="page-header">
              <div>
                <h2>Anotações e Avisos Diversos</h2>
                <p>
                  Registre observações particulares suas (que o aluno não vê) ou publique avisos e orientações que
                  aparecem no aplicativo dele.
                </p>
              </div>
            </div>

            <div className="grid-2">
              <div className="card">
                <h3>Nova Anotação ou Aviso</h3>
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
                    <label>Quem pode ver esta anotação?</label>
                    <select
                      value={noteVisibility}
                      onChange={(e) => setNoteVisibility(e.target.value as "private_trainer" | "shared_student")}
                    >
                      <option value="private_trainer">Anotação Privada (Só eu vejo — lesões, observações pessoais)</option>
                      <option value="shared_student">Aviso para o Aluno (Aparece no celular dele)</option>
                    </select>
                  </div>
                  <div className="field">
                    <label>Assunto / Título</label>
                    <input
                      required
                      value={noteTitle}
                      onChange={(e) => setNoteTitle(e.target.value)}
                      placeholder="Ex.: Alongamento antes do treino"
                    />
                  </div>
                  <div className="field">
                    <label>Texto da Anotação</label>
                    <textarea required rows={3} value={noteContent} onChange={(e) => setNoteContent(e.target.value)} />
                  </div>
                  <button type="submit" className="btn btn-primary">
                    Salvar Anotação
                  </button>
                </form>
              </div>

              <div className="card">
                <h3>Anotações Registradas ({notes.length})</h3>
                {notes.map((n) => (
                  <div
                    key={n.id}
                    style={{
                      padding: "0.85rem",
                      background: "#0f172a",
                      borderRadius: "0.6rem",
                      marginBottom: "0.65rem",
                      border: "1px solid var(--border)",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
                      <div>
                        <strong>{n.title}</strong>
                        <span className="muted"> · {studentNameById(n.student_id)}</span>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
                        {n.visibility === "private_trainer" ? (
                          <span className="badge badge-private">
                            <Lock size={12} /> Só você vê
                          </span>
                        ) : (
                          <span className="badge badge-success">
                            <Share2 size={12} /> Aluno vê
                          </span>
                        )}
                        <button className="btn btn-danger btn-sm" onClick={() => void handleDeleteNote(n.id)}>
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                    <p style={{ margin: "0.45rem 0 0 0", fontSize: "0.89rem" }}>{n.content}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {activePage === "whatsapp" && <WhatsAppSettingsPanel token={token} />}
      </section>

      {/* MENU LATERAL À DIREITA SEPARADO POR PÁGINA */}
      <aside className="trainer-right-sidebar" aria-label="Menu de Páginas do Personal">
        <div className="sidebar-section-label">Páginas do Painel</div>
        {menuItems.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`right-nav-btn ${activePage === item.id ? "active" : ""}`}
            onClick={() => setActivePage(item.id)}
          >
            {item.icon}
            <div className="nav-text">
              <span className="nav-title">{item.title}</span>
              <span className="nav-sub">{item.subtitle}</span>
            </div>
          </button>
        ))}
      </aside>
    </div>
  );
};
