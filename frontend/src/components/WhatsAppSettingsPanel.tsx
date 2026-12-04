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
  const [showAdvancedServer, setShowAdvancedServer] = useState(false);

  const [connection, setConnection] = useState<WhatsAppConnection | null>(null);
  const [logs, setLogs] = useState<MessageLog[]>([]);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [liveQr, setLiveQr] = useState<string | null>(null);
  const [liveStatus, setLiveStatus] = useState<string>("disconnected");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [testPhone, setTestPhone] = useState("+5511988880002");
  const [testMessage, setTestMessage] = useState("Olá! Passando para lembrar do seu treino de amanhã.");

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

  useEffect(() => {
    if (!qrModalOpen) return;

    const es = new EventSource(getWhatsAppQrStreamUrl(token));
    es.addEventListener("whatsapp_state", (evt) => {
      try {
        const data = JSON.parse((evt as MessageEvent).data);
        setLiveStatus(data.status);
        if (data.qr_base64) setLiveQr(data.qr_base64);

        if (data.status === "working") {
          setStatusMessage("Seu WhatsApp foi conectado com sucesso!");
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
            setStatusMessage("Seu WhatsApp foi conectado com sucesso!");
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
          ? "Mensagem de teste enviada!"
          : "Conecte o seu WhatsApp primeiro antes de enviar uma mensagem de teste."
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
          <CheckCircle2 size={14} /> WhatsApp Conectado
        </span>
      );
    }
    if (st === "scan_qr_code" || st === "connecting") {
      return (
        <span className="badge badge-warning">
          <QrCode size={14} /> Aguardando ler o QR Code
        </span>
      );
    }
    return (
      <span className="badge badge-danger">
        <WifiOff size={14} /> Não conectado
      </span>
    );
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h2>Conexão com o WhatsApp</h2>
          <p>
            Conecte o seu WhatsApp para enviar avisos automáticos de nova ficha, lembretes de aula e receber pedidos de
            remarcação dos alunos.
          </p>
        </div>
        {renderStatusBadge(connection?.status || "disconnected")}
      </div>

      <div className="grid-2">
        <div className="card">
          <h3>Como você prefere conectar?</h3>

          <form onSubmit={handleSaveAndConnect}>
            <div className="field">
              <label>Modo de Conexão</label>
              <select value={provider} onChange={(e) => setProvider(e.target.value as typeof provider)}>
                <option value="waha">Conectar por QR Code na Tela (WAHA — Rápido e prático)</option>
                <option value="meta_official">WhatsApp Oficial da Meta (Para contas comerciais verificadas)</option>
                <option value="evolution">Conectar via Evolution API (QR Code na Tela)</option>
              </select>
            </div>

            <div className="field">
              <label>Seu número de WhatsApp com DDD (opcional)</label>
              <input
                placeholder="Ex.: 11 99999-0001"
                value={displayPhone}
                onChange={(e) => setDisplayPhone(e.target.value)}
              />
            </div>

            {provider === "meta_official" ? (
              <>
                <div className="field">
                  <label>Identificador do Número na Meta (Phone Number ID)</label>
                  <input
                    required
                    placeholder="Copie do painel do Facebook/Meta"
                    value={metaPhoneId}
                    onChange={(e) => setMetaPhoneId(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Identificador da Conta Comercial (opcional)</label>
                  <input value={metaWabaId} onChange={(e) => setMetaWabaId(e.target.value)} />
                </div>
                <div className="field">
                  <label>Chave de Acesso da Meta (Access Token)</label>
                  <input
                    required
                    type="password"
                    placeholder="Cole sua chave aqui"
                    value={metaToken}
                    onChange={(e) => setMetaToken(e.target.value)}
                  />
                </div>
              </>
            ) : (
              <div style={{ marginBottom: "0.75rem" }}>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => setShowAdvancedServer(!showAdvancedServer)}
                >
                  {showAdvancedServer ? "Ocultar opções técnicas" : "Opções avançadas (servidor próprio)"}
                </button>

                {showAdvancedServer && (
                  <div style={{ marginTop: "0.75rem" }}>
                    <div className="field">
                      <label>Endereço de servidor externo (deixe vazio para usar o padrão da plataforma)</label>
                      <input value={customBaseUrl} onChange={(e) => setCustomBaseUrl(e.target.value)} />
                    </div>
                    <div className="field">
                      <label>Senha/Chave do servidor externo (opcional)</label>
                      <input type="password" value={customApiKey} onChange={(e) => setCustomApiKey(e.target.value)} />
                    </div>
                  </div>
                )}
              </div>
            )}

            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.65rem", marginTop: "1rem" }}>
              <button type="submit" className="btn btn-primary">
                {provider === "meta_official" ? (
                  <>
                    <ShieldCheck size={16} /> Conectar Conta Oficial Meta
                  </>
                ) : (
                  <>
                    <QrCode size={16} /> Gerar QR Code na Tela
                  </>
                )}
              </button>

              {isLocalDev && (provider === "waha" || provider === "evolution") && (
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => void handleDevSimulateQr("scan_qr_code")}
                >
                  <Smartphone size={16} /> Simular QR (Dev)
                </button>
              )}
            </div>
          </form>

          {statusMessage && (
            <p style={{ marginTop: "0.9rem", fontSize: "0.88rem", color: "#fbbf24" }}>{statusMessage}</p>
          )}
        </div>

        <div className="card">
          <h3>Enviar Mensagem de Teste</h3>
          <form onSubmit={handleSendTest}>
            <div className="field">
              <label>WhatsApp de destino (DDI + DDD + Número)</label>
              <input
                value={testPhone}
                onChange={(e) => setTestPhone(e.target.value)}
                placeholder="Ex.: 5511988887777"
                required
              />
            </div>
            <div className="field">
              <label>Texto da mensagem</label>
              <textarea rows={2} value={testMessage} onChange={(e) => setTestMessage(e.target.value)} required />
            </div>
            <button type="submit" className="btn btn-outline">
              <Send size={15} /> Enviar Teste
            </button>
          </form>

          <hr style={{ borderColor: "var(--border)", margin: "1.1rem 0" }} />
          <h4 style={{ margin: "0 0 0.6rem 0", fontSize: "0.92rem" }}>Histórico Recente de Mensagens</h4>
          {logs.length === 0 ? (
            <p className="muted">Nenhuma mensagem enviada ou recebida ainda.</p>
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
                      {log.direction === "outbound" ? "Enviada para" : "Recebida de"} {log.recipient_phone}
                    </strong>
                    <span className="muted">{log.status === "sent" ? "Enviada" : log.status}</span>
                  </div>
                  <div className="muted">{log.body_preview}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {qrModalOpen && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3 style={{ margin: 0 }}>Leia o QR Code no seu Celular</h3>
              <button className="btn btn-outline btn-sm" onClick={() => setQrModalOpen(false)}>
                <X size={16} />
              </button>
            </div>

            <p className="muted" style={{ marginTop: "0.6rem" }}>
              1. Abra o WhatsApp no seu celular
              <br />
              2. Toque em <strong>Aparelhos conectados</strong> → <strong>Conectar aparelho</strong>
              <br />
              3. Aponte a câmera para o código abaixo (a janela fechará sozinha assim que conectar!).
            </p>

            {liveQr ? (
              <div className="qr-frame">
                <img src={liveQr} alt="QR Code do WhatsApp" />
              </div>
            ) : (
              <div style={{ padding: "2.5rem 1rem" }}>
                <RefreshCw size={32} style={{ color: "var(--primary)", marginBottom: "0.5rem" }} />
                <p className="muted">
                  {connection?.last_error ||
                    (liveStatus === "connecting"
                      ? "Preparando o seu QR Code, aguarde alguns segundos..."
                      : "Gerando código de conexão...")}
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
                  <CheckCircle2 size={16} /> Simular Conectado (Dev)
                </button>
              )}
              <button type="button" className="btn btn-outline" onClick={() => setQrModalOpen(false)}>
                Fechar Janela
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
