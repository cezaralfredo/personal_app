import React, { useEffect, useState } from "react";
import { CheckCircle2, QrCode, RefreshCw, Send, ShieldCheck, Smartphone, WifiOff, X } from "lucide-react";
import { apiRequest, getWhatsAppQrStreamUrl } from "../api";

interface WhatsAppConnection {
  id: string;
  provider: "meta_official" | "waha" | "evolution";
  status: "disconnected" | "connecting" | "scan_qr_code" | "working" | "failed";
  session_name: string;
  display_phone?: string | null;
  last_qr_base64?: string | null;
  last_error?: string | null;
  has_credentials: boolean;
}

interface MessageLog {
  id: string;
  provider: string;
  direction: string;
  event_type: string;
  recipient_phone: string;
  body_preview?: string | null;
  status: string;
  created_at: string;
}

const isLocalDev = import.meta.env.DEV;

export const WhatsAppSettingsPanel: React.FC<{ token: string }> = ({ token }) => {
  const [provider, setProvider] = useState<"meta_official" | "waha" | "evolution">("waha");
  const [displayPhone, setDisplayPhone] = useState("");
  const [metaPhoneId, setMetaPhoneId] = useState("");
  const [metaWabaId, setMetaWabaId] = useState("");
  const [metaToken, setMetaToken] = useState("");
  const [customBaseUrl, setCustomBaseUrl] = useState("");
  const [customApiKey, setCustomApiKey] = useState("");

  const [connection, setConnection] = useState<WhatsAppConnection | null>(null);
  const [logs, setLogs] = useState<MessageLog[]>([]);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [liveQr, setLiveQr] = useState<string | null>(null);
  const [liveStatus, setLiveStatus] = useState<string>("disconnected");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [testPhone, setTestPhone] = useState("+5511988880002");
  const [testMessage, setTestMessage] = useState("Olá! Lembrete do seu treino agendado para amanhã.");

  const loadConfigAndLogs = async () => {
    try {
      const cfg = await apiRequest<WhatsAppConnection | null>("/whatsapp/config", {}, token);
      if (cfg) {
        setConnection(cfg);
        setProvider(cfg.provider);
        setLiveStatus(cfg.status);
        setLiveQr(cfg.last_qr_base64 || null);
        if (cfg.display_phone) setDisplayPhone(cfg.display_phone);
      }
      const history = await apiRequest<MessageLog[]>("/whatsapp/logs", {}, token);
      setLogs(history);
    } catch (err) {
      setStatusMessage((err as Error).message);
    }
  };

  useEffect(() => {
    void loadConfigAndLogs();
  }, [token]);

  // Escuta SSE em tempo real + fallback de atualização automática a cada 3s enquanto o modal estiver aberto
  useEffect(() => {
    if (!qrModalOpen) return;

    const es = new EventSource(getWhatsAppQrStreamUrl(token));
    es.addEventListener("whatsapp_state", (evt) => {
      try {
        const data = JSON.parse((evt as MessageEvent).data);
        setLiveStatus(data.status);
        if (data.qr_base64) setLiveQr(data.qr_base64);

        if (data.status === "working") {
          setStatusMessage("WhatsApp conectado automaticamente com sucesso!");
          setQrModalOpen(false);
          void loadConfigAndLogs();
        }
      } catch {
        // Ignora pacotes malformados
      }
    });

    const interval = window.setInterval(async () => {
      try {
        const fresh = await apiRequest<WhatsAppConnection | null>("/whatsapp/refresh-qr", {}, token);
        if (fresh) {
          setConnection(fresh);
          setLiveStatus(fresh.status);
          if (fresh.last_qr_base64) setLiveQr(fresh.last_qr_base64);
          if (fresh.status === "working") {
            setStatusMessage("WhatsApp conectado automaticamente com sucesso!");
            setQrModalOpen(false);
            void loadConfigAndLogs();
          }
        }
      } catch {
        // Ignora oscilações momentâneas
      }
    }, 3000);

    return () => {
      es.close();
      window.clearInterval(interval);
    };
  }, [qrModalOpen, token]);

  const handleSaveAndConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMessage(null);
    try {
      const saved = await apiRequest<WhatsAppConnection>(
        "/whatsapp/config",
        {
          method: "PUT",
          body: JSON.stringify({
            provider,
            display_phone: displayPhone || null,
            meta_phone_number_id: metaPhoneId || null,
            meta_waba_id: metaWabaId || null,
            meta_access_token: metaToken || null,
            custom_base_url: customBaseUrl || null,
            custom_api_key: customApiKey || null,
          }),
        },
        token
      );
      setConnection(saved);

      if (provider === "waha" || provider === "evolution") {
        setQrModalOpen(true);
        setLiveStatus("connecting");
        setLiveQr(null);
      }

      const connected = await apiRequest<WhatsAppConnection>(
        "/whatsapp/connect",
        { method: "POST" },
        token
      );
      setConnection(connected);
      setLiveStatus(connected.status);
      setLiveQr(connected.last_qr_base64 || null);
      if (connected.last_error) {
        setStatusMessage(connected.last_error);
      }
    } catch (err) {
      setStatusMessage((err as Error).message);
    }
  };

  const handleDevSimulateQr = async (step: "scan_qr_code" | "working") => {
    try {
      const updated = await apiRequest<WhatsAppConnection>(
        `/whatsapp/dev-simulate-qr?step=${step}`,
        { method: "POST" },
        token
      );
      setConnection(updated);
      setLiveStatus(updated.status);
      setLiveQr(updated.last_qr_base64 || null);
      if (step === "scan_qr_code") {
        setQrModalOpen(true);
      }
    } catch (err) {
      setStatusMessage((err as Error).message);
    }
  };

  const handleSendTest = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ ok: boolean }>(
        "/whatsapp/send-test",
        {
          method: "POST",
          body: JSON.stringify({ recipient_phone: testPhone, message: testMessage }),
        },
        token
      );
      setStatusMessage(
        res.ok
          ? "Mensagem enviada com sucesso!"
          : "Conecte o WhatsApp primeiro (status Conectado) antes de disparar mensagens."
      );
      await loadConfigAndLogs();
    } catch (err) {
      setStatusMessage((err as Error).message);
    }
  };

  const renderStatusBadge = (st: string) => {
    if (st === "working") {
      return (
        <span className="badge badge-success">
          <CheckCircle2 size={14} /> Conectado (Ativo)
        </span>
      );
    }
    if (st === "scan_qr_code" || st === "connecting") {
      return (
        <span className="badge badge-warning">
          <QrCode size={14} /> Aguardando leitura do QR Code
        </span>
      );
    }
    return (
      <span className="badge badge-danger">
        <WifiOff size={14} /> Desconectado
      </span>
    );
  };

  return (
    <div>
      <div className="grid-2">
        <div className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
            <h3 style={{ margin: 0 }}>Conexão do WhatsApp do Personal</h3>
            {renderStatusBadge(connection?.status || "disconnected")}
          </div>

          <p className="muted" style={{ marginTop: 0 }}>
            Escolha entre a <strong>API Oficial da Meta</strong> (máxima robustez, Coexistence e zero bloqueio) ou
            conexão rápida por <strong>QR Code na tela</strong> via <strong>WAHA (GOWS)</strong> ou{" "}
            <strong>Evolution API</strong>.
          </p>

          <form onSubmit={handleSaveAndConnect}>
            <div className="field">
              <label>Motor de Conexão</label>
              <select value={provider} onChange={(e) => setProvider(e.target.value as typeof provider)}>
                <option value="meta_official">1. Oficial da Meta (WhatsApp Cloud API — Recomendado Pro)</option>
                <option value="waha">2. WAHA (Engine GOWS — Abre QR Code automático na tela)</option>
                <option value="evolution">3. Evolution API v2 (Abre QR Code automático na tela)</option>
              </select>
            </div>

            <div className="field">
              <label>Número de Exibição do Personal (opcional)</label>
              <input
                placeholder="+55 11 99999-0001"
                value={displayPhone}
                onChange={(e) => setDisplayPhone(e.target.value)}
              />
            </div>

            {provider === "meta_official" ? (
              <>
                <div className="field">
                  <label>Meta Phone Number ID</label>
                  <input
                    required
                    placeholder="Ex.: 105928391029381"
                    value={metaPhoneId}
                    onChange={(e) => setMetaPhoneId(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>WABA ID (WhatsApp Business Account)</label>
                  <input
                    placeholder="Ex.: 981726354123"
                    value={metaWabaId}
                    onChange={(e) => setMetaWabaId(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Access Token Permanente (Criptografado com AES/Fernet no banco)</label>
                  <input
                    required
                    type="password"
                    placeholder="EAAG..."
                    value={metaToken}
                    onChange={(e) => setMetaToken(e.target.value)}
                  />
                </div>
              </>
            ) : (
              <>
                <div className="field">
                  <label>URL Customizada do Servidor (deixe em branco para usar o motor interno da plataforma)</label>
                  <input
                    placeholder={provider === "waha" ? "Usa o WAHA GOWS integrado por padrão" : "http://evolution-api:8080"}
                    value={customBaseUrl}
                    onChange={(e) => setCustomBaseUrl(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>API Key Customizada (opcional)</label>
                  <input
                    type="password"
                    placeholder="Usa chave interna se vazio"
                    value={customApiKey}
                    onChange={(e) => setCustomApiKey(e.target.value)}
                  />
                </div>
              </>
            )}

            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.65rem", marginTop: "1rem" }}>
              <button type="submit" className="btn btn-primary">
                {provider === "meta_official" ? (
                  <>
                    <ShieldCheck size={16} /> Salvar e Validar Meta API
                  </>
                ) : (
                  <>
                    <QrCode size={16} /> Salvar e Abrir QR Code na Tela
                  </>
                )}
              </button>

              {isLocalDev && (provider === "waha" || provider === "evolution") && (
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => void handleDevSimulateQr("scan_qr_code")}
                >
                  <Smartphone size={16} /> Testar Modal QR (Dev)
                </button>
              )}
            </div>
          </form>

          {statusMessage && (
            <p style={{ marginTop: "0.9rem", fontSize: "0.86rem", color: "#fbbf24" }}>{statusMessage}</p>
          )}
        </div>

        <div className="card">
          <h3>Disparo Rápido de Teste & Logs Idempotentes</h3>
          <form onSubmit={handleSendTest}>
            <div className="field">
              <label>Telefone de Destino (E.164)</label>
              <input value={testPhone} onChange={(e) => setTestPhone(e.target.value)} required />
            </div>
            <div className="field">
              <label>Mensagem</label>
              <textarea rows={2} value={testMessage} onChange={(e) => setTestMessage(e.target.value)} required />
            </div>
            <button type="submit" className="btn btn-outline">
              <Send size={15} /> Disparar Teste
            </button>
          </form>

          <hr style={{ borderColor: "var(--border)", margin: "1.1rem 0" }} />
          <h4 style={{ margin: "0 0 0.6rem 0", fontSize: "0.92rem" }}>Últimos Eventos de WhatsApp</h4>
          {logs.length === 0 ? (
            <p className="muted">Nenhuma mensagem registrada neste workspace ainda.</p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem", maxHeight: 220, overflowY: "auto" }}>
              {logs.map((log) => (
                <div
                  key={log.id}
                  style={{
                    padding: "0.55rem 0.75rem",
                    background: "#0f172a",
                    borderRadius: "0.5rem",
                    border: "1px solid var(--border)",
                    fontSize: "0.82rem",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <strong>
                      [{log.provider.toUpperCase()}] {log.direction === "outbound" ? "Enviada →" : "Recebida ←"}{" "}
                      {log.recipient_phone}
                    </strong>
                    <span className="muted">{log.status}</span>
                  </div>
                  <div className="muted">{log.body_preview}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* JANELA / MODAL AUTOMÁTICA DO QR CODE (WAHA & EVOLUTION VIA SSE + REFRESH) */}
      {qrModalOpen && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3 style={{ margin: 0 }}>
                Conectar WhatsApp ({provider === "waha" ? "WAHA GOWS" : "Evolution API"})
              </h3>
              <button className="btn btn-outline" style={{ padding: "0.3rem 0.5rem" }} onClick={() => setQrModalOpen(false)}>
                <X size={16} />
              </button>
            </div>

            <p className="muted" style={{ marginTop: "0.6rem" }}>
              Abra o WhatsApp no seu celular → <strong>Aparelhos conectados</strong> →{" "}
              <strong>Conectar um aparelho</strong>. Esta janela atualiza o código e fecha sozinha assim que conectar.
            </p>

            {liveQr ? (
              <div className="qr-frame">
                <img src={liveQr} alt="QR Code de autenticação do WhatsApp" />
              </div>
            ) : (
              <div style={{ padding: "2.5rem 1rem" }}>
                <RefreshCw size={32} style={{ color: "var(--primary)", marginBottom: "0.5rem" }} />
                <p className="muted">
                  Status: <strong>{liveStatus}</strong>
                  <br />
                  {connection?.last_error || "Gerando QR Code no motor WAHA GOWS..."}
                </p>
              </div>
            )}

            <div style={{ display: "flex", justifyContent: "center", gap: "0.6rem", marginTop: "0.75rem" }}>
              {isLocalDev && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void handleDevSimulateQr("working")}
                >
                  <CheckCircle2 size={16} /> Simular Leitura (Dev)
                </button>
              )}
              <button type="button" className="btn btn-outline" onClick={() => setQrModalOpen(false)}>
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
