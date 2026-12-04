import React, { useEffect, useState } from "react";
import { Check, Edit3, FolderPlus, Plus, Save, Trash2, Video, X } from "lucide-react";
import { apiRequest } from "../api";
import { ExerciseItem } from "./VideoLibraryPage";

export interface StudentSummary {
  id: string;
  full_name: string;
  email: string;
}

export interface WorkoutItemData {
  id: string;
  exercise_id: string;
  sort_order: number;
  sets: number;
  reps: string;
  target_load_kg?: number | null;
  rest_seconds: number;
  technique_notes?: string | null;
  exercise: ExerciseItem;
}

export interface WorkoutDayData {
  id: string;
  code: string;
  name: string;
  sort_order: number;
  items: WorkoutItemData[];
}

export interface WorkoutPlanData {
  id: string;
  student_id?: string | null;
  title: string;
  goal?: string | null;
  notes?: string | null;
  is_active: boolean;
  days: WorkoutDayData[];
}

interface Props {
  token: string;
  students: StudentSummary[];
  exercises: ExerciseItem[];
  plans: WorkoutPlanData[];
  onChanged: () => Promise<void>;
  onNotify: (msg: string) => void;
  onGoToVideos: () => void;
}

export const WorkoutPlansPage: React.FC<Props> = ({
  token,
  students,
  exercises,
  plans,
  onChanged,
  onNotify,
  onGoToVideos,
}) => {
  const [selectedPlanId, setSelectedPlanId] = useState<string>("");
  const [selectedDayId, setSelectedDayId] = useState<string>("");

  // Modal de nova ficha
  const [newPlanModal, setNewPlanModal] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newStudentId, setNewStudentId] = useState("");
  const [newGoal, setNewGoal] = useState("");
  const [newNotes, setNewNotes] = useState("");
  const [notifyWhatsApp, setNotifyWhatsApp] = useState(true);

  // Edição do cabeçalho da ficha selecionada
  const [editTitle, setEditTitle] = useState("");
  const [editStudentId, setEditStudentId] = useState("");
  const [editGoal, setEditGoal] = useState("");
  const [editNotes, setEditNotes] = useState("");

  // Edição do nome da divisão atual
  const [renamingDay, setRenamingDay] = useState(false);
  const [dayCodeEdit, setDayCodeEdit] = useState("");
  const [dayNameEdit, setDayNameEdit] = useState("");

  // Adicionar novo exercício na divisão atual
  const [addExerciseId, setAddExerciseId] = useState("");
  const [addSets, setAddSets] = useState(3);
  const [addReps, setAddReps] = useState("10 a 12");
  const [addLoad, setAddLoad] = useState<string>("");
  const [addRest, setAddRest] = useState(60);
  const [addNotes, setAddNotes] = useState("");

  // Edição inline de um exercício já existente na ficha
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [itemExId, setItemExId] = useState("");
  const [itemSets, setItemSets] = useState(3);
  const [itemReps, setItemReps] = useState("10 a 12");
  const [itemLoad, setItemLoad] = useState<string>("");
  const [itemRest, setItemRest] = useState(60);
  const [itemNotes, setItemNotes] = useState("");

  const activePlan = plans.find((p) => p.id === selectedPlanId) || plans[0] || null;
  const activeDay =
    activePlan?.days.find((d) => d.id === selectedDayId) || activePlan?.days[0] || null;

  useEffect(() => {
    if (!selectedPlanId && plans[0]) {
      setSelectedPlanId(plans[0].id);
    } else if (selectedPlanId && !plans.some((p) => p.id === selectedPlanId)) {
      setSelectedPlanId(plans[0]?.id || "");
    }
  }, [plans, selectedPlanId]);

  useEffect(() => {
    if (activePlan) {
      setEditTitle(activePlan.title);
      setEditStudentId(activePlan.student_id || "");
      setEditGoal(activePlan.goal || "");
      setEditNotes(activePlan.notes || "");
      if (!activePlan.days.some((d) => d.id === selectedDayId)) {
        setSelectedDayId(activePlan.days[0]?.id || "");
      }
    }
  }, [activePlan?.id]);

  useEffect(() => {
    if (!addExerciseId && exercises[0]) {
      setAddExerciseId(exercises[0].id);
    }
  }, [exercises, addExerciseId]);

  const studentLabel = (sid?: string | null) =>
    students.find((s) => s.id === sid)?.full_name || "Ficha Modelo (Sem aluno fixo)";

  const openNewPlanModal = () => {
    setNewTitle("");
    setNewStudentId(students[0]?.id || "");
    setNewGoal("");
    setNewNotes("");
    setNewPlanModal(true);
  };

  const handleCreatePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const created = await apiRequest<WorkoutPlanData>(
        "/workout-plans",
        {
          method: "POST",
          body: JSON.stringify({
            student_id: newStudentId || null,
            title: newTitle,
            goal: newGoal || null,
            notes: newNotes || null,
            notify_whatsapp: notifyWhatsApp,
            days: [
              {
                code: "A",
                name: "Treino A",
                sort_order: 1,
                items: [],
              },
            ],
          }),
        },
        token
      );
      setNewPlanModal(false);
      await onChanged();
      setSelectedPlanId(created.id);
      if (created.days[0]) setSelectedDayId(created.days[0].id);
      onNotify("Nova ficha criada! Agora adicione os exercícios abaixo.");
    } catch (err) {
      onNotify((err as Error).message);
    }
  };

  const handleUpdatePlanHeader = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePlan) return;
    try {
      await apiRequest(
        `/workout-plans/${activePlan.id}`,
        {
          method: "PUT",
          body: JSON.stringify({
            title: editTitle,
            student_id: editStudentId || null,
            goal: editGoal || null,
            notes: editNotes || null,
          }),
        },
        token
      );
      onNotify("Informações da ficha atualizadas!");
      await onChanged();
    } catch (err) {
      onNotify((err as Error).message);
    }
  };

  const handleDeletePlan = async () => {
    if (!activePlan) return;
    if (!window.confirm(`Tem certeza que deseja apagar toda a ficha "${activePlan.title}"?`)) {
      return;
    }
    try {
      await apiRequest(`/workout-plans/${activePlan.id}`, { method: "DELETE" }, token);
      onNotify("Ficha excluída.");
      setSelectedPlanId("");
      await onChanged();
    } catch (err) {
      onNotify((err as Error).message);
    }
  };

  const handleAddDivision = async () => {
    if (!activePlan) return;
    const nextLetters = ["A", "B", "C", "D", "E", "F"];
    const nextCode = nextLetters[activePlan.days.length] || `T${activePlan.days.length + 1}`;
    const suggestedName = window.prompt(
      "Qual o nome da nova divisão de treino?",
      `Treino ${nextCode}`
    );
    if (!suggestedName) return;

    try {
      const createdDay = await apiRequest<WorkoutDayData>(
        `/workout-plans/${activePlan.id}/days`,
        {
          method: "POST",
          body: JSON.stringify({
            code: nextCode,
            name: suggestedName,
            sort_order: activePlan.days.length + 1,
            items: [],
          }),
        },
        token
      );
      await onChanged();
      setSelectedDayId(createdDay.id);
      onNotify(`Divisão "${suggestedName}" adicionada na ficha!`);
    } catch (err) {
      onNotify((err as Error).message);
    }
  };

  const startRenameDay = () => {
    if (!activeDay) return;
    setDayCodeEdit(activeDay.code);
    setDayNameEdit(activeDay.name);
    setRenamingDay(true);
  };

  const handleSaveDayRename = async () => {
    if (!activeDay) return;
    try {
      await apiRequest(
        `/workout-days/${activeDay.id}`,
        {
          method: "PUT",
          body: JSON.stringify({ code: dayCodeEdit, name: dayNameEdit }),
        },
        token
      );
      setRenamingDay(false);
      onNotify("Nome da divisão atualizado!");
      await onChanged();
    } catch (err) {
      onNotify((err as Error).message);
    }
  };

  const handleDeleteDay = async () => {
    if (!activeDay || !activePlan) return;
    if (activePlan.days.length <= 1) {
      onNotify("A ficha precisa ter pelo menos uma divisão de treino.");
      return;
    }
    if (!window.confirm(`Deseja excluir a divisão "${activeDay.name}" e os exercícios dentro dela?`)) {
      return;
    }
    try {
      await apiRequest(`/workout-days/${activeDay.id}`, { method: "DELETE" }, token);
      onNotify("Divisão removida da ficha.");
      await onChanged();
    } catch (err) {
      onNotify((err as Error).message);
    }
  };

  const handleAddItemToDay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDay || !addExerciseId) return;
    try {
      await apiRequest(
        `/workout-days/${activeDay.id}/items`,
        {
          method: "POST",
          body: JSON.stringify({
            exercise_id: addExerciseId,
            sets: addSets,
            reps: addReps,
            target_load_kg: addLoad ? Number(addLoad) : null,
            rest_seconds: addRest,
            technique_notes: addNotes || null,
          }),
        },
        token
      );
      setAddLoad("");
      setAddNotes("");
      onNotify("Exercício adicionado na ficha!");
      await onChanged();
    } catch (err) {
      onNotify((err as Error).message);
    }
  };

  const beginEditItem = (item: WorkoutItemData) => {
    setEditingItemId(item.id);
    setItemExId(item.exercise_id);
    setItemSets(item.sets);
    setItemReps(item.reps);
    setItemLoad(item.target_load_kg != null ? String(item.target_load_kg) : "");
    setItemRest(item.rest_seconds);
    setItemNotes(item.technique_notes || "");
  };

  const handleSaveItemEdit = async (itemId: string) => {
    try {
      await apiRequest(
        `/workout-items/${itemId}`,
        {
          method: "PUT",
          body: JSON.stringify({
            exercise_id: itemExId,
            sets: itemSets,
            reps: itemReps,
            target_load_kg: itemLoad !== "" ? Number(itemLoad) : null,
            rest_seconds: itemRest,
            technique_notes: itemNotes || null,
          }),
        },
        token
      );
      setEditingItemId(null);
      onNotify("Exercício da ficha atualizado!");
      await onChanged();
    } catch (err) {
      onNotify((err as Error).message);
    }
  };

  const handleDeleteItem = async (item: WorkoutItemData) => {
    if (!window.confirm(`Remover "${item.exercise.name}" desta ficha?`)) {
      return;
    }
    try {
      await apiRequest(`/workout-items/${item.id}`, { method: "DELETE" }, token);
      onNotify("Exercício removido da ficha.");
      await onChanged();
    } catch (err) {
      onNotify((err as Error).message);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h2>Fichas de Treino</h2>
          <p>
            Crie novas fichas ou selecione uma ficha já existente abaixo para alterar séries, cargas, trocar ou apagar
            exercícios.
          </p>
        </div>
        <button className="btn btn-primary" onClick={openNewPlanModal}>
          <Plus size={16} /> Criar Nova Ficha
        </button>
      </div>

      {/* Seletor rápido de fichas existentes */}
      {plans.length === 0 ? (
        <div className="card">
          <p className="muted">
            Você ainda não criou nenhuma ficha de treino. Clique no botão verde <strong>"Criar Nova Ficha"</strong> no
            canto superior para começar!
          </p>
        </div>
      ) : (
        <>
          <div className="card" style={{ marginBottom: "1.25rem" }}>
            <label className="muted" style={{ display: "block", marginBottom: "0.5rem", fontWeight: 600 }}>
              Selecione qual ficha deseja visualizar ou editar:
            </label>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
              {plans.map((p) => (
                <button
                  key={p.id}
                  className={`tab-btn ${activePlan?.id === p.id ? "active" : ""}`}
                  onClick={() => setSelectedPlanId(p.id)}
                >
                  <span>
                    <strong>{p.title}</strong> · <span style={{ fontSize: "0.8rem" }}>{studentLabel(p.student_id)}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>

          {activePlan && (
            <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
              {/* Dados Gerais da Ficha */}
              <div className="card">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.5rem", marginBottom: "0.8rem" }}>
                  <h3 style={{ margin: 0 }}>Dados Gerais da Ficha</h3>
                  <button type="button" className="btn btn-danger btn-sm" onClick={() => void handleDeletePlan()}>
                    <Trash2 size={14} /> Excluir Ficha Inteira
                  </button>
                </div>

                <form onSubmit={handleUpdatePlanHeader}>
                  <div className="grid-2" style={{ gap: "0.85rem" }}>
                    <div className="field">
                      <label>Nome da Ficha</label>
                      <input required value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
                    </div>
                    <div className="field">
                      <label>Aluno desta Ficha</label>
                      <select value={editStudentId} onChange={(e) => setEditStudentId(e.target.value)}>
                        <option value="">Ficha Modelo (Sem aluno específico)</option>
                        {students.map((st) => (
                          <option key={st.id} value={st.id}>
                            {st.full_name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="grid-2" style={{ gap: "0.85rem" }}>
                    <div className="field">
                      <label>Objetivo (ex.: Emagrecimento, Hipertrofia)</label>
                      <input value={editGoal} onChange={(e) => setEditGoal(e.target.value)} />
                    </div>
                    <div className="field">
                      <label>Observações gerais para o aluno</label>
                      <input value={editNotes} onChange={(e) => setEditNotes(e.target.value)} />
                    </div>
                  </div>
                  <button type="submit" className="btn btn-outline btn-sm">
                    <Save size={14} /> Salvar Dados da Ficha
                  </button>
                </form>
              </div>

              {/* Divisões (Treino A, B, C...) e Exercícios */}
              <div className="card">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.6rem", marginBottom: "1rem" }}>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", alignItems: "center" }}>
                    {activePlan.days.map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        className={`tab-btn ${activeDay?.id === d.id ? "active" : ""}`}
                        onClick={() => {
                          setSelectedDayId(d.id);
                          setRenamingDay(false);
                        }}
                      >
                        {d.name} ({d.items.length})
                      </button>
                    ))}
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => void handleAddDivision()}>
                      <FolderPlus size={14} /> + Nova Divisão (B, C...)
                    </button>
                  </div>

                  {activeDay && (
                    <div style={{ display: "flex", gap: "0.45rem" }}>
                      <button type="button" className="btn btn-outline btn-sm" onClick={startRenameDay}>
                        <Edit3 size={13} /> Renomear Divisão
                      </button>
                      {activePlan.days.length > 1 && (
                        <button type="button" className="btn btn-danger btn-sm" onClick={() => void handleDeleteDay()}>
                          <Trash2 size={13} /> Apagar Divisão
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {renamingDay && activeDay && (
                  <div
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      gap: "0.5rem",
                      padding: "0.75rem",
                      background: "#0f172a",
                      borderRadius: "0.6rem",
                      marginBottom: "1rem",
                      alignItems: "center",
                    }}
                  >
                    <input
                      style={{ width: 70 }}
                      value={dayCodeEdit}
                      onChange={(e) => setDayCodeEdit(e.target.value)}
                      placeholder="Sigla"
                    />
                    <input
                      style={{ flex: 1 }}
                      value={dayNameEdit}
                      onChange={(e) => setDayNameEdit(e.target.value)}
                      placeholder="Nome da divisão (ex.: Treino A - Superiores)"
                    />
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => void handleSaveDayRename()}>
                      <Check size={14} /> Salvar
                    </button>
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => setRenamingDay(false)}>
                      Cancelar
                    </button>
                  </div>
                )}

                {/* Lista de exercícios dentro desta divisão */}
                {activeDay && activeDay.items.length === 0 ? (
                  <p className="muted" style={{ padding: "0.5rem 0" }}>
                    Esta divisão ainda não tem exercícios. Use o quadro abaixo para adicionar exercícios da sua
                    biblioteca!
                  </p>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem", marginBottom: "1.5rem" }}>
                    {activeDay?.items.map((item, idx) => {
                      const isEditing = editingItemId === item.id;
                      return (
                        <div
                          key={item.id}
                          style={{
                            padding: "0.95rem",
                            background: "#0f172a",
                            borderRadius: "0.65rem",
                            border: isEditing ? "1px solid var(--primary)" : "1px solid var(--border)",
                          }}
                        >
                          {!isEditing ? (
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "0.75rem" }}>
                              <div>
                                <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                                  <strong>
                                    {idx + 1}. {item.exercise.name}
                                  </strong>
                                  <span className="muted">({item.exercise.muscle_group})</span>
                                  {item.exercise.video_url && (
                                    <span className="badge badge-success">
                                      <Video size={12} /> Com vídeo
                                    </span>
                                  )}
                                </div>
                                <div style={{ marginTop: "0.35rem", fontSize: "0.9rem" }}>
                                  <strong>{item.sets} séries</strong> de <strong>{item.reps}</strong> repetições
                                  {item.target_load_kg != null ? ` · Peso sugerido: ${item.target_load_kg} kg` : ""} ·
                                  Descanso: {item.rest_seconds}s
                                </div>
                                {item.technique_notes && (
                                  <div className="muted" style={{ marginTop: "0.25rem" }}>
                                    Observação: {item.technique_notes}
                                  </div>
                                )}
                              </div>

                              <div style={{ display: "flex", gap: "0.45rem" }}>
                                <button
                                  type="button"
                                  className="btn btn-outline btn-sm"
                                  onClick={() => beginEditItem(item)}
                                >
                                  <Edit3 size={14} /> Alterar
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-danger btn-sm"
                                  onClick={() => void handleDeleteItem(item)}
                                >
                                  <Trash2 size={14} /> Remover
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div>
                              <strong style={{ display: "block", marginBottom: "0.6rem", color: "#34d399" }}>
                                Editando exercício #{idx + 1} da ficha
                              </strong>
                              <div className="field">
                                <label>Exercício</label>
                                <select value={itemExId} onChange={(e) => setItemExId(e.target.value)}>
                                  {exercises.map((ex) => (
                                    <option key={ex.id} value={ex.id}>
                                      {ex.name} ({ex.muscle_group})
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: "0.6rem" }}>
                                <div className="field">
                                  <label>Séries</label>
                                  <input
                                    type="number"
                                    min={1}
                                    value={itemSets}
                                    onChange={(e) => setItemSets(Number(e.target.value))}
                                  />
                                </div>
                                <div className="field">
                                  <label>Repetições</label>
                                  <input value={itemReps} onChange={(e) => setItemReps(e.target.value)} />
                                </div>
                                <div className="field">
                                  <label>Peso sugerido (kg)</label>
                                  <input
                                    type="number"
                                    step="0.5"
                                    placeholder="Opcional"
                                    value={itemLoad}
                                    onChange={(e) => setItemLoad(e.target.value)}
                                  />
                                </div>
                                <div className="field">
                                  <label>Descanso (segundos)</label>
                                  <input
                                    type="number"
                                    value={itemRest}
                                    onChange={(e) => setItemRest(Number(e.target.value))}
                                  />
                                </div>
                              </div>
                              <div className="field">
                                <label>Dica ou observação para o aluno</label>
                                <input
                                  value={itemNotes}
                                  onChange={(e) => setItemNotes(e.target.value)}
                                  placeholder="Ex.: Fazer movimento controlado na descida"
                                />
                              </div>
                              <div style={{ display: "flex", gap: "0.5rem" }}>
                                <button
                                  type="button"
                                  className="btn btn-primary btn-sm"
                                  onClick={() => void handleSaveItemEdit(item.id)}
                                >
                                  <Check size={14} /> Salvar Alteração
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-outline btn-sm"
                                  onClick={() => setEditingItemId(null)}
                                >
                                  Cancelar
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Formulário para adicionar novo exercício nesta divisão */}
                {activeDay && (
                  <div
                    style={{
                      padding: "1rem",
                      background: "rgba(16, 185, 129, 0.06)",
                      border: "1px dashed var(--border)",
                      borderRadius: "0.75rem",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", marginBottom: "0.75rem" }}>
                      <h4 style={{ margin: 0 }}>+ Adicionar Exercício em "{activeDay.name}"</h4>
                      <button type="button" className="btn btn-outline btn-sm" onClick={onGoToVideos}>
                        <Video size={14} /> Ir para Biblioteca de Vídeos
                      </button>
                    </div>

                    {exercises.length === 0 ? (
                      <p className="muted">
                        Cadastre primeiro pelo menos um exercício na página <strong>Biblioteca de Vídeos</strong> no
                        menu à direita.
                      </p>
                    ) : (
                      <form onSubmit={handleAddItemToDay}>
                        <div className="field">
                          <label>Escolha o Exercício da Biblioteca</label>
                          <select value={addExerciseId} onChange={(e) => setAddExerciseId(e.target.value)}>
                            {exercises.map((ex) => (
                              <option key={ex.id} value={ex.id}>
                                {ex.name} — {ex.muscle_group} {ex.video_url ? "(Com vídeo)" : "(Sem vídeo)"}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: "0.65rem" }}>
                          <div className="field">
                            <label>Séries</label>
                            <input
                              type="number"
                              min={1}
                              value={addSets}
                              onChange={(e) => setAddSets(Number(e.target.value))}
                            />
                          </div>
                          <div className="field">
                            <label>Repetições</label>
                            <input value={addReps} onChange={(e) => setAddReps(e.target.value)} />
                          </div>
                          <div className="field">
                            <label>Peso sugerido (kg)</label>
                            <input
                              type="number"
                              step="0.5"
                              placeholder="Opcional"
                              value={addLoad}
                              onChange={(e) => setAddLoad(e.target.value)}
                            />
                          </div>
                          <div className="field">
                            <label>Descanso (segundos)</label>
                            <input
                              type="number"
                              value={addRest}
                              onChange={(e) => setAddRest(Number(e.target.value))}
                            />
                          </div>
                        </div>

                        <div className="field">
                          <label>Observação para o aluno (opcional)</label>
                          <input
                            value={addNotes}
                            onChange={(e) => setAddNotes(e.target.value)}
                            placeholder="Ex.: Segurar 1 segundo em cima"
                          />
                        </div>

                        <button type="submit" className="btn btn-primary">
                          <Plus size={16} /> Incluir Exercício na Ficha
                        </button>
                      </form>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {/* Modal para criar nova ficha */}
      {newPlanModal && (
        <div className="modal-backdrop">
          <div className="modal-card" style={{ textAlign: "left" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.75rem" }}>
              <h3 style={{ margin: 0 }}>Criar Nova Ficha de Treino</h3>
              <button className="btn btn-outline btn-sm" onClick={() => setNewPlanModal(false)}>
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleCreatePlan}>
              <div className="field">
                <label>Para qual aluno é esta ficha?</label>
                <select value={newStudentId} onChange={(e) => setNewStudentId(e.target.value)}>
                  <option value="">Ficha Modelo (Sem aluno específico)</option>
                  {students.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.full_name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label>Nome da Ficha</label>
                <input
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Ex.: Treino Hipertrofia — Mês 1"
                />
              </div>

              <div className="field">
                <label>Objetivo principal (opcional)</label>
                <input
                  value={newGoal}
                  onChange={(e) => setNewGoal(e.target.value)}
                  placeholder="Ex.: Ganho de massa muscular e condicionamento"
                />
              </div>

              <div className="field">
                <label>Orientações gerais da ficha (opcional)</label>
                <textarea
                  rows={2}
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  placeholder="Ex.: Aquecer 5 minutos na esteira antes de iniciar."
                />
              </div>

              <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.86rem", marginBottom: "1rem", cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={notifyWhatsApp}
                  onChange={(e) => setNotifyWhatsApp(e.target.checked)}
                />
                Avisar o aluno automaticamente pelo WhatsApp (se conectado)
              </label>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.6rem" }}>
                <button type="button" className="btn btn-outline" onClick={() => setNewPlanModal(false)}>
                  Cancelar
                </button>
                <button type="submit" className="btn btn-primary">
                  Criar Ficha e Adicionar Exercícios
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
