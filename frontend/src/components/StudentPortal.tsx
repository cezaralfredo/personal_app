import React, { useEffect, useState } from "react";
import { Calendar, CheckCircle2, Clock, Dumbbell, FileText, PlayCircle } from "lucide-react";
import { apiRequest } from "../api";

interface WorkoutPlan {
  id: string;
  title: string;
  goal?: string | null;
  notes?: string | null;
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
      technique_notes?: string | null;
      exercise: {
        id: string;
        name: string;
        muscle_group: string;
        instructions?: string | null;
        video_url?: string | null;
      };
    }[];
  }[];
}

interface Appointment {
  id: string;
  starts_at: string;
  ends_at: string;
  session_type: string;
  status: string;
  location_or_link?: string | null;
}

interface SharedNote {
  id: string;
  title: string;
  content: string;
  category: string;
}

export const StudentPortal: React.FC<{ token: string }> = ({ token }) => {
  const [plans, setPlans] = useState<WorkoutPlan[]>([]);
  const [selectedDayId, setSelectedDayId] = useState<string>("");
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [notes, setNotes] = useState<SharedNote[]>([]);
  const [restCountdown, setRestCountdown] = useState<number>(0);

  const [rpe, setRpe] = useState(8);
  const [duration, setDuration] = useState(50);
  const [feedback, setFeedback] = useState("");
  const [painReport, setPainReport] = useState("");
  const [banner, setBanner] = useState<string | null>(null);

  const [rescheduleApptId, setRescheduleApptId] = useState<string | null>(null);
  const [rescheduleReason, setRescheduleReason] = useState("");
  const [rescheduleSuggested, setRescheduleSuggested] = useState("");

  const loadStudentData = async () => {
    const [pList, aList, nList] = await Promise.all([
      apiRequest<WorkoutPlan[]>("/workout-plans", {}, token),
      apiRequest<Appointment[]>("/appointments", {}, token),
      apiRequest<SharedNote[]>("/notes", {}, token),
    ]);
    setPlans(pList);
    if (!selectedDayId && pList[0]?.days[0]) {
      setSelectedDayId(pList[0].days[0].id);
    }
    setAppointments(aList);
    setNotes(nList);
  };

  useEffect(() => {
    void loadStudentData();
  }, [token]);

  useEffect(() => {
    if (restCountdown <= 0) return;
    const timer = window.setInterval(() => {
      setRestCountdown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [restCountdown]);

  const activePlan = plans[0];
  const activeDay = activePlan?.days.find((d) => d.id === selectedDayId) || activePlan?.days[0];

  const handleFinishWorkout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDay) return;
    await apiRequest(
      "/workout-logs",
      {
        method: "POST",
        body: JSON.stringify({
          workout_day_id: activeDay.id,
          duration_minutes: duration,
          rpe,
          student_feedback: feedback || null,
          pain_report: painReport || null,
        }),
      },
      token
    );
    setFeedback("");
    setPainReport("");
    setBanner("Treino concluído! Seu personal já recebeu os dados do acompanhamento online.");
  };

  const handleRequestReschedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rescheduleApptId) return;
    await apiRequest(
      `/appointments/${rescheduleApptId}/request-reschedule`,
      {
        method: "POST",
        body: JSON.stringify({
          reason: rescheduleReason,
          suggested_slots: rescheduleSuggested || null,
        }),
      },
      token
    );
    setRescheduleApptId(null);
    setRescheduleReason("");
    setRescheduleSuggested("");
    setBanner("Solicitação enviada ao seu personal para definir o novo horário!");
    await loadStudentData();
  };

  return (
    <div>
      {banner && (
        <div className="card" style={{ marginBottom: "1rem", borderColor: "var(--primary)" }}>
          {banner}
        </div>
      )}

      {restCountdown > 0 && (
        <div
          className="card"
          style={{
            marginBottom: "1rem",
            background: "rgba(16, 185, 129, 0.15)",
            borderColor: "var(--primary)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <strong>
            <Clock size={16} style={{ verticalAlign: "middle" }} /> Tempo de descanso ativo: {restCountdown}s
          </strong>
          <button className="btn btn-outline" onClick={() => setRestCountdown(0)}>
            Pular
          </button>
        </div>
      )}

      <div className="grid-2">
        <div className="card">
          <h3>
            <Dumbbell size={18} style={{ verticalAlign: "middle" }} /> Minha Ficha de Treino
          </h3>
          {!activePlan ? (
            <p className="muted">Seu personal ainda não publicou uma ficha ativa.</p>
          ) : (
            <>
              <p style={{ marginTop: 0 }}>
                <strong>{activePlan.title}</strong>
                {activePlan.notes && <span className="muted"> — {activePlan.notes}</span>}
              </p>

              <div className="nav-tabs" style={{ marginBottom: "1rem" }}>
                {activePlan.days.map((day) => (
                  <button
                    key={day.id}
                    className={`tab-btn ${activeDay?.id === day.id ? "active" : ""}`}
                    onClick={() => setSelectedDayId(day.id)}
                  >
                    {day.name}
                  </button>
                ))}
              </div>

              {activeDay?.items.map((item, idx) => (
                <div
                  key={item.id}
                  style={{
                    padding: "0.9rem",
                    background: "#0f172a",
                    borderRadius: "0.65rem",
                    border: "1px solid var(--border)",
                    marginBottom: "0.85rem",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <strong>
                      {idx + 1}. {item.exercise.name}
                    </strong>
                    <span className="badge badge-success">
                      {item.sets}x {item.reps} {item.target_load_kg ? `· ${item.target_load_kg}kg` : ""}
                    </span>
                  </div>

                  {item.exercise.instructions && (
                    <p className="muted" style={{ margin: "0.4rem 0" }}>
                      {item.exercise.instructions}
                    </p>
                  )}
                  {item.technique_notes && (
                    <p style={{ fontSize: "0.83rem", color: "#34d399", margin: "0.3rem 0" }}>
                      Dica do Personal: {item.technique_notes}
                    </p>
                  )}

                  {item.exercise.video_url && item.exercise.video_url.includes("youtube.com/embed") ? (
                    <iframe
                      className="video-embed"
                      src={item.exercise.video_url}
                      title={item.exercise.name}
                      allowFullScreen
                    />
                  ) : item.exercise.video_url ? (
                    <a
                      href={item.exercise.video_url}
                      target="_blank"
                      rel="noreferrer"
                      className="btn btn-outline"
                      style={{ marginTop: "0.5rem" }}
                    >
                      <PlayCircle size={15} /> Assistir Vídeo da Execução
                    </a>
                  ) : null}

                  <div style={{ marginTop: "0.65rem" }}>
                    <button className="btn btn-outline" onClick={() => setRestCountdown(item.rest_seconds)}>
                      <Clock size={14} /> Iniciar Descanso ({item.rest_seconds}s)
                    </button>
                  </div>
                </div>
              ))}

              <hr style={{ borderColor: "var(--border)", margin: "1rem 0" }} />
              <h4>Registrar Conclusão (Acompanhamento Online)</h4>
              <form onSubmit={handleFinishWorkout}>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.6rem" }}>
                  <div className="field">
                    <label>Esforço (RPE 1 a 10)</label>
                    <input type="number" min={1} max={10} value={rpe} onChange={(e) => setRpe(Number(e.target.value))} />
                  </div>
                  <div className="field">
                    <label>Duração (minutos)</label>
                    <input type="number" value={duration} onChange={(e) => setDuration(Number(e.target.value))} />
                  </div>
                </div>
                <div className="field">
                  <label>Como foi o treino?</label>
                  <input
                    value={feedback}
                    onChange={(e) => setFeedback(e.target.value)}
                    placeholder="Ex.: Consegui manter boa execução em todas as séries"
                  />
                </div>
                <div className="field">
                  <label>Sentiu algum desconforto ou dor? (opcional)</label>
                  <input value={painReport} onChange={(e) => setPainReport(e.target.value)} />
                </div>
                <button type="submit" className="btn btn-primary">
                  <CheckCircle2 size={16} /> Concluir Treino e Enviar ao Personal
                </button>
              </form>
            </>
          )}
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
          <div className="card">
            <h3>
              <Calendar size={18} style={{ verticalAlign: "middle" }} /> Meus Próximos Horários
            </h3>
            {appointments.length === 0 ? (
              <p className="muted">Nenhum horário presencial/online agendado no momento.</p>
            ) : (
              appointments.map((a) => (
                <div
                  key={a.id}
                  style={{
                    padding: "0.75rem",
                    background: "#0f172a",
                    borderRadius: "0.55rem",
                    marginBottom: "0.6rem",
                  }}
                >
                  <div>
                    <strong>{new Date(a.starts_at).toLocaleString("pt-BR")}</strong>
                  </div>
                  <div className="muted">
                    {a.location_or_link || "Horário confirmado"} — Status: <strong>{a.status}</strong>
                  </div>
                  {a.status === "scheduled" && (
                    <button
                      className="btn btn-outline"
                      style={{ marginTop: "0.5rem", fontSize: "0.82rem", padding: "0.35rem 0.7rem" }}
                      onClick={() => setRescheduleApptId(a.id)}
                    >
                      Preciso remarcar com o personal
                    </button>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="card">
            <h3>
              <FileText size={18} style={{ verticalAlign: "middle" }} /> Orientações & Avisos do Personal
            </h3>
            {notes.length === 0 ? (
              <p className="muted">Nenhuma orientação compartilhada no momento.</p>
            ) : (
              notes.map((n) => (
                <div key={n.id} style={{ padding: "0.75rem", background: "#0f172a", borderRadius: "0.55rem", marginBottom: "0.6rem" }}>
                  <strong>{n.title}</strong>
                  <p style={{ margin: "0.35rem 0 0 0", fontSize: "0.88rem" }}>{n.content}</p>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {rescheduleApptId && (
        <div className="modal-backdrop">
          <div className="modal-card" style={{ textAlign: "left" }}>
            <h3>Solicitar Remarcação ao Personal</h3>
            <p className="muted">
              Seu personal receberá este aviso e confirmará o novo agendamento diretamente com você.
            </p>
            <form onSubmit={handleRequestReschedule}>
              <div className="field">
                <label>Motivo</label>
                <input
                  required
                  value={rescheduleReason}
                  onChange={(e) => setRescheduleReason(e.target.value)}
                  placeholder="Ex.: Compromisso médico neste horário"
                />
              </div>
              <div className="field">
                <label>Sugestão de dia/horário</label>
                <input
                  value={rescheduleSuggested}
                  onChange={(e) => setRescheduleSuggested(e.target.value)}
                  placeholder="Ex.: Quinta às 08h ou Sexta às 07h"
                />
              </div>
              <div style={{ display: "flex", gap: "0.6rem", justifyContent: "flex-end" }}>
                <button type="button" className="btn btn-outline" onClick={() => setRescheduleApptId(null)}>
                  Cancelar
                </button>
                <button type="submit" className="btn btn-primary">
                  Enviar ao Personal
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
