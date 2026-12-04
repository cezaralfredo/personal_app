import React, { useState } from "react";
import { Edit3, Film, Plus, Search, Trash2, Upload, VideoOff, X } from "lucide-react";
import { apiRequest, uploadVideoFile } from "../api";

export interface ExerciseItem {
  id: string;
  name: string;
  muscle_group: string;
  equipment?: string | null;
  instructions?: string | null;
  video_url?: string | null;
  video_provider: string;
}

const MUSCLE_GROUPS = [
  "Peitoral",
  "Costas / Dorsais",
  "Quadríceps / Pernas",
  "Posterior de Coxa",
  "Glúteos",
  "Ombros",
  "Bíceps",
  "Tríceps",
  "Abdômen / Core",
  "Panturrilhas",
  "Mobilidade / Cardio",
];

export const VideoPlayerPreview: React.FC<{ videoUrl?: string | null; title: string }> = ({
  videoUrl,
  title,
}) => {
  if (!videoUrl) {
    return (
      <div
        className="video-embed"
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: "var(--muted)",
          fontSize: "0.84rem",
        }}
      >
        Sem vídeo cadastrado
      </div>
    );
  }

  if (videoUrl.includes("youtube.com/embed") || videoUrl.includes("player.vimeo.com")) {
    return <iframe className="video-embed" src={videoUrl} title={title} allowFullScreen />;
  }

  if (videoUrl.startsWith("/uploads/") || /\.(mp4|webm|mov|ogg)(\?|$)/i.test(videoUrl)) {
    return <video className="video-embed" src={videoUrl} controls preload="metadata" />;
  }

  return (
    <div style={{ marginTop: "0.5rem" }}>
      <a href={videoUrl} target="_blank" rel="noreferrer" className="btn btn-outline btn-sm">
        <Film size={14} /> Abrir vídeo em nova aba
      </a>
    </div>
  );
};

interface Props {
  token: string;
  exercises: ExerciseItem[];
  onChanged: () => Promise<void>;
  onNotify: (msg: string) => void;
}

export const VideoLibraryPage: React.FC<Props> = ({ token, exercises, onChanged, onNotify }) => {
  const [search, setSearch] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [muscleGroup, setMuscleGroup] = useState(MUSCLE_GROUPS[0]);
  const [equipment, setEquipment] = useState("");
  const [instructions, setInstructions] = useState("");
  const [videoUrl, setVideoUrl] = useState("");
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  const openCreateModal = () => {
    setEditingId(null);
    setName("");
    setMuscleGroup(MUSCLE_GROUPS[0]);
    setEquipment("");
    setInstructions("");
    setVideoUrl("");
    setModalOpen(true);
  };

  const openEditModal = (ex: ExerciseItem) => {
    setEditingId(ex.id);
    setName(ex.name);
    setMuscleGroup(ex.muscle_group);
    setEquipment(ex.equipment || "");
    setInstructions(ex.instructions || "");
    setVideoUrl(ex.video_url || "");
    setModalOpen(true);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const uploaded = await uploadVideoFile(file, token);
      setVideoUrl(uploaded.video_url);
      onNotify("Vídeo enviado! Clique em Salvar para concluir.");
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setUploading(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name,
        muscle_group: muscleGroup,
        equipment: equipment || null,
        instructions: instructions || null,
        video_url: videoUrl.trim() || null,
      };
      if (editingId) {
        await apiRequest(`/exercises/${editingId}`, { method: "PUT", body: JSON.stringify(payload) }, token);
        onNotify("Atividade e vídeo atualizados com sucesso!");
      } else {
        await apiRequest("/exercises", { method: "POST", body: JSON.stringify(payload) }, token);
        onNotify("Nova atividade adicionada na Biblioteca de Vídeos!");
      }
      setModalOpen(false);
      await onChanged();
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleClearVideoOnly = async (ex: ExerciseItem) => {
    if (!window.confirm(`Deseja remover apenas o vídeo de "${ex.name}", mantendo o exercício cadastrado?`)) {
      return;
    }
    try {
      await apiRequest(
        `/exercises/${ex.id}`,
        { method: "PUT", body: JSON.stringify({ video_url: null }) },
        token
      );
      onNotify(`Vídeo removido de "${ex.name}".`);
      await onChanged();
    } catch (err) {
      onNotify((err as Error).message);
    }
  };

  const handleDeleteExercise = async (ex: ExerciseItem) => {
    if (
      !window.confirm(
        `Tem certeza que deseja excluir "${ex.name}" da sua biblioteca? Caso ele esteja em alguma ficha, também será removido dela.`
      )
    ) {
      return;
    }
    try {
      await apiRequest(`/exercises/${ex.id}`, { method: "DELETE" }, token);
      onNotify(`"${ex.name}" foi excluído da biblioteca.`);
      await onChanged();
    } catch (err) {
      onNotify((err as Error).message);
    }
  };

  const filtered = exercises.filter(
    (ex) =>
      ex.name.toLowerCase().includes(search.toLowerCase()) ||
      ex.muscle_group.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div>
      <div className="page-header">
        <div>
          <h2>Biblioteca de Vídeos e Exercícios</h2>
          <p>
            Cadastre seus exercícios com vídeo gravado por você ou link do YouTube. Você pode alterar ou apagar qualquer
            vídeo quando quiser.
          </p>
        </div>
        <button className="btn btn-primary" onClick={openCreateModal}>
          <Plus size={16} /> Novo Exercício / Vídeo
        </button>
      </div>

      <div className="card" style={{ marginBottom: "1.25rem", padding: "0.85rem 1rem" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.6rem" }}>
          <Search size={18} style={{ color: "var(--muted)" }} />
          <input
            style={{ flex: 1 }}
            placeholder="Buscar exercício pelo nome ou grupo muscular (ex.: Peitoral, Agachamento)..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="card">
          <p className="muted">Nenhum exercício encontrado. Clique em "Novo Exercício / Vídeo" para cadastrar.</p>
        </div>
      ) : (
        <div className="grid-cards">
          {filtered.map((ex) => (
            <div key={ex.id} className="card" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
              <div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "0.5rem" }}>
                  <strong>{ex.name}</strong>
                  <span className="badge badge-success">{ex.muscle_group}</span>
                </div>
                {ex.equipment && <div className="muted" style={{ marginTop: "0.2rem" }}>Aparelho/Peso: {ex.equipment}</div>}

                <VideoPlayerPreview videoUrl={ex.video_url} title={ex.name} />

                {ex.instructions && (
                  <p className="muted" style={{ marginTop: "0.65rem", marginBottom: "0.5rem" }}>
                    {ex.instructions}
                  </p>
                )}
              </div>

              <div style={{ display: "flex", flexWrap: "wrap", gap: "0.45rem", marginTop: "0.85rem", paddingTop: "0.75rem", borderTop: "1px solid var(--border)" }}>
                <button className="btn btn-outline btn-sm" onClick={() => openEditModal(ex)}>
                  <Edit3 size={14} /> Editar / Trocar Vídeo
                </button>
                {ex.video_url && (
                  <button className="btn btn-outline btn-sm" onClick={() => void handleClearVideoOnly(ex)} title="Tirar o vídeo mantendo o exercício">
                    <VideoOff size={14} /> Tirar Vídeo
                  </button>
                )}
                <button className="btn btn-danger btn-sm" onClick={() => void handleDeleteExercise(ex)}>
                  <Trash2 size={14} /> Excluir
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {modalOpen && (
        <div className="modal-backdrop">
          <div className="modal-card" style={{ textAlign: "left" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.75rem" }}>
              <h3 style={{ margin: 0 }}>
                {editingId ? "Editar Exercício / Trocar Vídeo" : "Novo Exercício com Vídeo"}
              </h3>
              <button className="btn btn-outline btn-sm" onClick={() => setModalOpen(false)}>
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSave}>
              <div className="field">
                <label>Nome do Exercício</label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex.: Supino Inclinado com Halteres"
                />
              </div>

              <div className="grid-2" style={{ gap: "0.75rem" }}>
                <div className="field">
                  <label>Grupo Muscular</label>
                  <select value={muscleGroup} onChange={(e) => setMuscleGroup(e.target.value)}>
                    {MUSCLE_GROUPS.map((mg) => (
                      <option key={mg} value={mg}>
                        {mg}
                      </option>
                    ))}
                    {!MUSCLE_GROUPS.includes(muscleGroup) && (
                      <option value={muscleGroup}>{muscleGroup}</option>
                    )}
                  </select>
                </div>

                <div className="field">
                  <label>Equipamento (opcional)</label>
                  <input
                    value={equipment}
                    onChange={(e) => setEquipment(e.target.value)}
                    placeholder="Ex.: Halteres, Polia, Barra"
                  />
                </div>
              </div>

              <div className="field">
                <label>Vídeo Demonstrativo (cole um link do YouTube/Vimeo OU envie do seu celular/computador)</label>
                <input
                  value={videoUrl}
                  onChange={(e) => setVideoUrl(e.target.value)}
                  placeholder="Ex.: https://www.youtube.com/watch?v=..."
                />
                <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", marginTop: "0.45rem" }}>
                  <label className="btn btn-outline btn-sm" style={{ cursor: "pointer", margin: 0 }}>
                    <Upload size={14} /> {uploading ? "Enviando vídeo..." : "Enviar arquivo de vídeo (.mp4 / .mov)"}
                    <input
                      type="file"
                      accept="video/*"
                      style={{ display: "none" }}
                      disabled={uploading}
                      onChange={(e) => void handleFileChange(e)}
                    />
                  </label>
                  {videoUrl && (
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => setVideoUrl("")}>
                      Limpar vídeo
                    </button>
                  )}
                </div>
              </div>

              {videoUrl && <VideoPlayerPreview videoUrl={videoUrl} title={name || "Pré-visualização"} />}

              <div className="field" style={{ marginTop: "0.75rem" }}>
                <label>Orientações de postura / execução para o aluno (opcional)</label>
                <textarea
                  rows={2}
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  placeholder="Ex.: Manter o abdômen contraído e descer devagar."
                />
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.6rem", marginTop: "1rem" }}>
                <button type="button" className="btn btn-outline" onClick={() => setModalOpen(false)}>
                  Cancelar
                </button>
                <button type="submit" className="btn btn-primary" disabled={saving || uploading}>
                  {saving ? "Salvando..." : editingId ? "Salvar Alterações" : "Cadastrar na Biblioteca"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
