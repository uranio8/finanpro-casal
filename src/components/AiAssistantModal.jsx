import React, { useState, useEffect, useRef, useMemo } from 'react';
import { INCOME_CATEGORIES } from '../data/initialState';
import {
  formatCurrency,
  formatDateBR,
  getCategories,
  computeCardInvoiceDueDate
} from '../utils/formatters';
import {
  getAiConfig,
  saveAiConfig,
  isAiConfigured,
  prepareAiAttachment,
  sendCopilotTurn,
  normalizeAiDraftItems,
  buildCommitPayloadFromAiDrafts,
  buildProactiveInsights
} from '../utils/aiCopilotService';

const AI_SESSION_KEY = 'finanpro_ai_session_v1';

function renderInlineRichText(line) {
  const parts = String(line || '').split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={idx}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return <em key={idx}>{part.slice(1, -1)}</em>;
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function renderRichAiText(text) {
  const lines = String(text || '').split(/\n/);
  return lines.map((line, i) => {
    const trimmed = line.trim();
    if (!trimmed) {
      return <div key={i} className="ai-bubble-spacer" />;
    }
    const bulletMatch = trimmed.match(/^(?:•|-|\*)\s+(.+)$/);
    if (bulletMatch) {
      return (
        <div key={i} className="ai-bubble-bullet">
          <span className="ai-bubble-dot" aria-hidden="true">•</span>
          <span>{renderInlineRichText(bulletMatch[1])}</span>
        </div>
      );
    }
    const isHeading = trimmed.startsWith('**') && trimmed.endsWith('**') && trimmed.length > 4;
    return (
      <div
        key={i}
        className={[i > 0 ? 'ai-bubble-line' : '', isHeading ? 'ai-bubble-heading' : '']
          .filter(Boolean)
          .join(' ')}
      >
        {renderInlineRichText(line)}
      </div>
    );
  });
}

export default function AiAssistantModal({
  state,
  onSaveSharedAiConfig,
  onRemoveAiMemoryRule,
  onApplyAiCommitPayload,
  onClose
}) {
  const { couple, cards = [] } = state;
  const expenseCategories = getCategories(state);

  const [aiConfig, setAiConfig] = useState(() => getAiConfig(state));
  const [showConfigPanel, setShowConfigPanel] = useState(false);
  const [mobilePane, setMobilePane] = useState('chat'); // 'chat' | 'drafts'
  const [isDragging, setIsDragging] = useState(false);
  const [copiedMsgId, setCopiedMsgId] = useState(null);

  const buildWelcomeMessage = () => {
    const insights = buildProactiveInsights(state);
    const lines = [
      `Olá, ${couple.partner1Name} & ${couple.partner2Name}! ✨ Envie um **print (Ctrl+V)**, **foto de cupom**, **fatura em PDF** ou fale/digite o que deseja lançar.`
    ];
    const alerts = [];
    if (insights.overdue.length > 0) {
      alerts.push(`⚠️ **${insights.overdue.length} conta(s) vencida(s)** neste mês.`);
    }
    if (insights.dueSoon.length > 0) {
      alerts.push(
        `⏰ **${insights.dueSoon.length} conta(s) vencem em até 3 dias** (${insights.dueSoon
          .slice(0, 2)
          .map((d) => d.title)
          .join(', ')}).`
      );
    }
    if (insights.overBudgetCats.length > 0) {
      const top = insights.overBudgetCats[0];
      alerts.push(`📊 **${top.name}** já atingiu **${top.pct}%** do teto mensal.`);
    }
    if (insights.reliefTotal > 0) {
      alerts.push(
        `🎉 **Alívio de Caixa:** ${insights.reliefCommitments.length} parcelamento(s) encerram em breve, liberando **+${formatCurrency(insights.reliefTotal)}/mês**!`
      );
    }
    if (alerts.length > 0) {
      lines.push('', '**Raio-X Rápido do Mês:**', ...alerts);
    }
    return {
      id: 'welcome-msg',
      role: 'assistant',
      text: lines.join('\n')
    };
  };

  const [messages, setMessages] = useState(() => {
    try {
      const raw = localStorage.getItem(AI_SESSION_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed?.messages) && parsed.messages.length > 0) {
          return parsed.messages;
        }
      }
    } catch {
      // ignore storage error
    }
    return [buildWelcomeMessage()];
  });

  const [inputText, setInputText] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState([]);
  const [stagedDrafts, setStagedDrafts] = useState(() => {
    try {
      const raw = localStorage.getItem(AI_SESSION_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed?.stagedDrafts)) {
          return parsed.stagedDrafts;
        }
      }
    } catch {
      // ignore storage error
    }
    return [];
  });
  const [isSending, setIsSending] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [handsFreeVoice, setHandsFreeVoice] = useState(false);
  const [errorBanner, setErrorBanner] = useState('');

  const fileInputRef = useRef(null);
  const cameraInputRef = useRef(null);
  const recognitionRef = useRef(null);
  const latestTranscriptRef = useRef('');
  const chatEndRef = useRef(null);

  // Persiste histórico recente e rascunhos para não perder ao fechar o modal
  useEffect(() => {
    try {
      localStorage.setItem(
        AI_SESSION_KEY,
        JSON.stringify({
          messages: messages.slice(-20).map((m) => ({ ...m, attachmentsMeta: undefined })),
          stagedDrafts
        })
      );
    } catch {
      // ignore quota error
    }
  }, [messages, stagedDrafts]);

  const handleResetChatSession = () => {
    const fresh = [buildWelcomeMessage()];
    setMessages(fresh);
    setStagedDrafts([]);
    setPendingAttachments([]);
    setErrorBanner('');
    try {
      localStorage.removeItem(AI_SESSION_KEY);
    } catch {
      // ignore
    }
  };

  const speechSupported =
    typeof window !== 'undefined' &&
    Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore cleanup
        }
      }
    };
  }, []);

  const handleToggleVoice = () => {
    if (!speechSupported) {
      setErrorBanner('Reconhecimento de voz não disponível neste navegador. Use Chrome ou Safari atualizado.');
      return;
    }
    if (isListening && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      setIsListening(false);
      return;
    }

    setErrorBanner('');
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    const rec = new SpeechRec();
    rec.lang = 'pt-BR';
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onstart = () => {
      latestTranscriptRef.current = '';
      setIsListening(true);
    };
    rec.onresult = (event) => {
      const transcript = Array.from(event.results || [])
        .map((r) => r[0]?.transcript || '')
        .join(' ')
        .trim();
      if (transcript) {
        latestTranscriptRef.current = transcript;
        setInputText(transcript);
      }
    };
    rec.onerror = () => {
      setIsListening(false);
      setErrorBanner('Não consegui captar o áudio. Verifique a permissão do microfone.');
    };
    rec.onend = () => {
      setIsListening(false);
      if (handsFreeVoice && latestTranscriptRef.current.trim()) {
        const spoken = latestTranscriptRef.current.trim();
        latestTranscriptRef.current = '';
        setInputText('');
        handleSendMessage(spoken);
      }
    };

    recognitionRef.current = rec;
    try {
      rec.start();
    } catch {
      setIsListening(false);
    }
  };

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (chatEndRef.current && typeof chatEndRef.current.scrollIntoView === 'function') {
      chatEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isSending]);

  const configured = isAiConfigured(aiConfig);

  const handleSaveConfig = (e) => {
    e.preventDefault();
    const saved = saveAiConfig(aiConfig);
    setAiConfig(saved);
    if (onSaveSharedAiConfig) {
      onSaveSharedAiConfig(saved.syncWithCouple ? saved : null);
    }
    if (isAiConfigured(saved)) {
      setShowConfigPanel(false);
      setErrorBanner('');
    }
  };

  const ingestFiles = async (fileList) => {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;
    setErrorBanner('');

    const added = [];
    for (const f of files) {
      try {
        const prepared = await prepareAiAttachment(f);
        added.push(prepared);
      } catch (err) {
        setErrorBanner(err?.message || 'Não foi possível anexar um dos arquivos.');
      }
    }
    if (added.length > 0) {
      setPendingAttachments((prev) => [...prev, ...added]);
    }
  };

  const handlePaste = async (e) => {
    const items = Array.from(e.clipboardData?.items || []);
    const mediaFiles = items
      .filter((it) => it.kind === 'file')
      .map((it) => it.getAsFile())
      .filter(Boolean);

    if (mediaFiles.length > 0) {
      e.preventDefault();
      await ingestFiles(mediaFiles);
    }
  };

  const handleDrop = async (e) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer?.files?.length) {
      await ingestFiles(e.dataTransfer.files);
    }
  };

  const removePendingAttachment = (attId) => {
    setPendingAttachments((prev) => prev.filter((a) => a.id !== attId));
  };

  const handleSendMessage = async (overridePrompt = null) => {
    const textToSend = overridePrompt !== null ? overridePrompt : inputText;
    if (!textToSend.trim() && pendingAttachments.length === 0) return;
    if (isSending) return;

    setErrorBanner('');
    const attachmentsSnapshot = [...pendingAttachments];
    const userMsgObj = {
      id: `u-${Date.now()}`,
      role: 'user',
      text:
        textToSend.trim() ||
        `📎 Enviou ${attachmentsSnapshot.length} anexo(s): ${attachmentsSnapshot
          .map((a) => a.name)
          .join(', ')}`,
      attachmentsMeta: attachmentsSnapshot.map((a) => ({
        id: a.id,
        name: a.name,
        kind: a.kind,
        previewUrl: a.previewUrl || ''
      }))
    };

    const nextHistory = [...messages, userMsgObj];
    setMessages(nextHistory);
    if (overridePrompt === null) setInputText('');
    setPendingAttachments([]);
    setIsSending(true);

    try {
      const response = await sendCopilotTurn({
        state,
        aiConfig,
        chatHistory: messages,
        currentDrafts: stagedDrafts,
        userMessage: textToSend,
        attachments: attachmentsSnapshot
      });

      if (response.needsApiKey) {
        setShowConfigPanel(true);
      }

      if (response.mode === 'replace') {
        setStagedDrafts(response.items || []);
      } else if (response.mode === 'append' && Array.isArray(response.items) && response.items.length > 0) {
        setStagedDrafts((prev) => [...prev, ...response.items]);
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: response.reply,
          whatsappShareText: response.whatsappShareText || '',
          usedFallback: response.usedFallback
        }
      ]);
    } catch (err) {
      setErrorBanner(err?.message || 'Erro ao comunicar com a IA. Verifique sua chave ou conexão.');
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          text: `⚠️ Não consegui concluir essa análise: ${err?.message || 'verifique sua chave de API.'}`
        }
      ]);
    } finally {
      setIsSending(false);
    }
  };

  // Atualizações manuais rápidas direto nos cards do Rascunho Vivo
  const updateDraftField = (draftId, patch) => {
    setStagedDrafts((prev) =>
      prev.map((item) => {
        if (item.draftId !== draftId) return item;
        const next = { ...item, ...patch };
        if (patch.cardId !== undefined && next.paymentMethod === 'Cartão de Crédito') {
          const chosenCard = cards.find((c) => c.id === patch.cardId);
          if (chosenCard) {
            next.dueDate = computeCardInvoiceDueDate(next.purchaseDate, chosenCard).dueDate;
            next.paidBy = chosenCard.owner === 'partner2' ? 'partner2' : 'partner1';
          }
        }
        if (patch.paymentMethod && patch.paymentMethod !== 'Cartão de Crédito') {
          next.cardId = '';
          next.alreadyFundedInCdi = false;
        }
        return next;
      })
    );
  };

  const removeDraftItem = (draftId) => {
    setStagedDrafts((prev) => prev.filter((item) => item.draftId !== draftId));
  };

  const toggleAllDrafts = (selectAll) => {
    setStagedDrafts((prev) => prev.map((d) => ({ ...d, selected: selectAll })));
  };

  const selectedDrafts = useMemo(
    () => stagedDrafts.filter((d) => d.selected !== false),
    [stagedDrafts]
  );

  const summaryTotals = useMemo(() => {
    const exp = selectedDrafts
      .filter((d) => d.type === 'expense')
      .reduce((acc, d) => acc + Number(d.totalAmount || d.amount || 0), 0);
    const inc = selectedDrafts
      .filter((d) => d.type === 'income')
      .reduce((acc, d) => acc + Number(d.amount || 0), 0);
    return { exp, inc };
  }, [selectedDrafts]);

  const handleConfirmAll = () => {
    if (selectedDrafts.length === 0 || !onApplyAiCommitPayload) return;
    // Re-normaliza antes de gravar para garantir 100% das Regras de Ouro
    const cleanNormalized = normalizeAiDraftItems(
      selectedDrafts.map((d) => ({ ...d, respectExplicitDueDate: true })),
      state
    ).map((d) => ({ ...d, selected: true }));

    const commitPayload = buildCommitPayloadFromAiDrafts(cleanNormalized, state);
    onApplyAiCommitPayload(commitPayload, selectedDrafts.length);
    setStagedDrafts([]);
    onClose();
  };

  const quickChips = useMemo(() => {
    if (stagedDrafts.length === 0) {
      return [
        '📊 Resumo e Saldo Livre do mês',
        '💳 Qual cartão usar hoje?',
        '📄 Extrair compras do anexo',
        '🎓 Recebi R$ 180 de aula no PIX'
      ];
    }
    return [
      cards[0] ? `💳 Colocar tudo no ${cards[0].name.split(' ')[0]}` : '💠 Mudar tudo para PIX',
      '✅ Marcar todos como já quitados',
      '💰 Marcar compras de cartão como guardadas no CDI',
      '🏠 Definir divisão conjunta do casal'
    ];
  }, [stagedDrafts.length, cards]);

  return (
    <div
      className="modal-backdrop"
      onClick={onClose}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={handleDrop}
    >
      <div
        className={`modal-box ai-copilot-modal ${isDragging ? 'drag-over' : ''}`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* CABEÇALHO DO ASSISTENTE */}
        <div className="modal-header ai-modal-header flex-between wrap" style={{ gap: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <span className="ai-header-badge">
              <i className="fa-solid fa-wand-magic-sparkles"></i>
            </span>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <h3 style={{ margin: 0 }}>Assistente IA FinanPro!</h3>
                <span className="ai-live-status-pill">
                  <span className="ai-live-dot" />
                  {aiConfig.provider && aiConfig.provider !== 'auto' && configured
                    ? 'Motor Personalizado'
                    : 'Automático Ativo'}
                </span>
              </div>
              <small style={{ color: 'var(--text-muted)', fontSize: '11.5px', display: 'block', marginTop: '2px' }}>
                Prints (Ctrl+V), PDFs bancários, cupons, voz e dúvidas do mês
              </small>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {messages.length > 1 && (
              <button
                type="button"
                className="btn btn-sm btn-outline"
                title="Limpar conversa e iniciar novo atendimento"
                onClick={handleResetChatSession}
              >
                <i className="fa-solid fa-rotate-left"></i>{' '}
                <span className="hide-xs">Nova Conversa</span>
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm btn-soft"
              title="Opções avançadas de motor IA e memória aprendida do casal"
              onClick={() => setShowConfigPanel((prev) => !prev)}
            >
              <i className="fa-solid fa-sliders"></i>{' '}
              <span>Motor IA</span>
            </button>
            <button
              type="button"
              className="close-btn"
              aria-label="Fechar Assistente IA"
              onClick={onClose}
            >
              <i className="fa-solid fa-xmark"></i>
            </button>
          </div>
        </div>

        {/* PAINEL OPCIONAL DE CONFIGURAÇÃO DO MOTOR IA (SEM CAMPO MODELO — 100% AUTOMÁTICO) */}
        {showConfigPanel && (
          <form onSubmit={handleSaveConfig} className="ai-config-drawer">
            <div className="flex-between wrap" style={{ gap: '8px', marginBottom: '10px' }}>
              <strong>
                <i className="fa-solid fa-bolt text-emerald"></i> Motor de Leitura Inteligente (Seleção de Modelo Automática)
              </strong>
              {aiConfig.provider === 'gemini' && (
                <a
                  href="https://aistudio.google.com/apikey"
                  target="_blank"
                  rel="noreferrer"
                  className="btn-link"
                  style={{ fontSize: '12px' }}
                >
                  Gerar chave gratuita no Google AI Studio ↗
                </a>
              )}
            </div>

            <div className={aiConfig.provider === 'auto' ? 'form-group' : 'form-grid-2'}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label htmlFor="ai-cfg-provider">Modo de Funcionamento</label>
                <select
                  id="ai-cfg-provider"
                  value={aiConfig.provider || 'auto'}
                  onChange={(e) => {
                    const nextProv = e.target.value;
                    setAiConfig((prev) => ({
                      ...prev,
                      provider: nextProv,
                      model:
                        nextProv === 'openai'
                          ? 'gpt-4o-mini'
                          : 'gemini-2.5-flash'
                    }));
                  }}
                >
                  <option value="auto">✨ Automático (Sem Chave · Funciona Direto)</option>
                  <option value="gemini">Google Gemini (Chave Própria)</option>
                  <option value="openai">OpenAI (Chave Própria)</option>
                  <option value="custom_proxy">Supabase Edge Function / Proxy URL</option>
                </select>
              </div>

              {aiConfig.provider === 'custom_proxy' && (
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label htmlFor="ai-cfg-proxy">URL da Edge Function / Proxy *</label>
                  <input
                    id="ai-cfg-proxy"
                    type="url"
                    placeholder="https://seu-projeto.supabase.co/functions/v1/finanpro-ai"
                    value={aiConfig.proxyUrl}
                    onChange={(e) => setAiConfig((prev) => ({ ...prev, proxyUrl: e.target.value }))}
                  />
                </div>
              )}

              {(aiConfig.provider === 'gemini' || aiConfig.provider === 'openai') && (
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label htmlFor="ai-cfg-key">
                    Chave da API ({aiConfig.provider === 'openai' ? 'sk-...' : 'AIza...'}) *
                  </label>
                  <input
                    id="ai-cfg-key"
                    type="password"
                    placeholder={
                      aiConfig.provider === 'openai'
                        ? 'Cole sua OpenAI API Key'
                        : 'Cole sua Gemini API Key'
                    }
                    value={aiConfig.apiKey}
                    onChange={(e) => setAiConfig((prev) => ({ ...prev, apiKey: e.target.value }))}
                  />
                </div>
              )}
            </div>

            <div className="flex-between wrap" style={{ marginTop: '10px', gap: '10px' }}>
              <label className="checkbox-inline" htmlFor="ai-cfg-sync" style={{ margin: 0 }}>
                <input
                  id="ai-cfg-sync"
                  type="checkbox"
                  checked={Boolean(aiConfig.syncWithCouple)}
                  onChange={(e) =>
                    setAiConfig((prev) => ({ ...prev, syncWithCouple: e.target.checked }))
                  }
                />
                <span>Compartilhar configuração com o celular do cônjuge (via backup/nuvem)</span>
              </label>

              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  type="button"
                  className="btn btn-sm btn-outline"
                  onClick={() => setShowConfigPanel(false)}
                >
                  Fechar
                </button>
                <button type="submit" className="btn btn-sm btn-primary">
                  <i className="fa-solid fa-check"></i> Salvar Preferência
                </button>
              </div>
            </div>

            {/* PAINEL DE REGRAS APRENDIDAS PELO CASAL */}
            {Object.keys(couple?.aiMemoryRules || {}).length > 0 && (
              <div className="ai-memory-rules-box">
                <small style={{ fontWeight: 700, color: 'var(--text-secondary)', display: 'block', marginBottom: '6px' }}>
                  🧠 Memória Aprendida do Casal ({Object.keys(couple.aiMemoryRules).length} regra(s)):
                </small>
                <div className="ai-memory-chips">
                  {Object.entries(couple.aiMemoryRules).map(([kw, rule]) => {
                    const catName =
                      expenseCategories.find((c) => c.id === rule.category)?.name || rule.category;
                    return (
                      <span key={kw} className="ai-memory-chip">
                        <strong>{kw}</strong> → {catName}
                        {onRemoveAiMemoryRule && (
                          <button
                            type="button"
                            aria-label={`Remover regra ${kw}`}
                            onClick={() => onRemoveAiMemoryRule(kw)}
                          >
                            ×
                          </button>
                        )}
                      </span>
                    );
                  })}
                </div>
              </div>
            )}
          </form>
        )}

        {errorBanner && (
          <div className="form-error-banner" style={{ margin: '8px 18px 0 18px' }}>
            <i className="fa-solid fa-triangle-exclamation"></i>
            <span>{errorBanner}</span>
          </div>
        )}

        {/* SELETOR DE ABAS EXCLUSIVO PARA CELULAR */}
        <div className="ai-mobile-tabs">
          <button
            type="button"
            className={`tab-btn ${mobilePane === 'chat' ? 'active' : ''}`}
            onClick={() => setMobilePane('chat')}
          >
            <i className="fa-regular fa-comments"></i> Conversa com IA
          </button>
          <button
            type="button"
            className={`tab-btn ${mobilePane === 'drafts' ? 'active' : ''}`}
            onClick={() => setMobilePane('drafts')}
          >
            <i className="fa-solid fa-list-check"></i> Rascunho ({selectedDrafts.length})
          </button>
        </div>

        {/* CORPO DIVIDIDO: CHAT MULTIMODAL (ESQUERDA) + RASCUNHO VIVO (DIREITA) */}
        <div className="ai-split-workspace">
          {/* COLUNA 1: CONVERSA & ANEXOS */}
          <div className={`ai-chat-pane ${mobilePane === 'drafts' ? 'hide-on-mobile' : ''}`}>
            <div className="ai-messages-feed">
              {messages.map((msg) => (
                <div key={msg.id} className={`ai-bubble-row ${msg.role}`}>
                  <div className={`ai-bubble ${msg.role}`}>
                    {msg.attachmentsMeta && msg.attachmentsMeta.length > 0 && (
                      <div className="ai-msg-attachments">
                        {msg.attachmentsMeta.map((att) =>
                          att.previewUrl ? (
                            <img
                              key={att.id}
                              src={att.previewUrl}
                              alt={att.name}
                              className="ai-msg-thumb"
                            />
                          ) : (
                            <span key={att.id} className="ai-file-chip">
                              <i
                                className={`fa-solid ${
                                  att.kind === 'pdf' ? 'fa-file-pdf text-rose' : 'fa-file-lines text-emerald'
                                }`}
                              ></i>{' '}
                              {att.name}
                            </span>
                          )
                        )}
                      </div>
                    )}
                    <div className="ai-bubble-text">{renderRichAiText(msg.text)}</div>
                    {msg.whatsappShareText && (
                      <div style={{ marginTop: '8px' }}>
                        <button
                          type="button"
                          className="btn btn-sm btn-emerald-whatsapp"
                          style={{ padding: '4px 11px', fontSize: '11.5px', borderRadius: '999px' }}
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(msg.whatsappShareText);
                              setCopiedMsgId(msg.id);
                              setTimeout(() => setCopiedMsgId(null), 2400);
                            } catch {
                              // ignore clipboard error
                            }
                          }}
                        >
                          <i className="fa-brands fa-whatsapp"></i>{' '}
                          {copiedMsgId === msg.id ? 'Copiado p/ WhatsApp!' : 'Copiar p/ WhatsApp'}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}

              {isSending && (
                <div className="ai-bubble-row assistant">
                  <div className="ai-bubble assistant typing">
                    <i className="fa-solid fa-spinner fa-spin text-emerald"></i> Lendo dados e preparando lançamentos...
                  </div>
                </div>
              )}
              <div ref={chatEndRef} />
            </div>

            {/* SUGESTÕES RÁPIDAS CONTEXTUAIS */}
            <div className="ai-quick-chips">
              {quickChips.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  className="ai-chip-btn"
                  disabled={isSending}
                  onClick={() => handleSendMessage(chip)}
                >
                  {chip}
                </button>
              ))}
            </div>

            {/* BANDEJA DE ANEXOS PENDENTES */}
            {pendingAttachments.length > 0 && (
              <div className="ai-pending-attachments">
                {pendingAttachments.map((att) => (
                  <div key={att.id} className="ai-pending-item">
                    {att.previewUrl ? (
                      <img src={att.previewUrl} alt={att.name} className="ai-pending-thumb" />
                    ) : (
                      <i
                        className={`fa-solid ${
                          att.kind === 'pdf' ? 'fa-file-pdf text-rose' : 'fa-file-csv text-emerald'
                        }`}
                      ></i>
                    )}
                    <span className="ai-pending-name">{att.name}</span>
                    <button
                      type="button"
                      className="ai-pending-remove"
                      aria-label={`Remover anexo ${att.name}`}
                      onClick={() => removePendingAttachment(att.id)}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* BARRA DE DIGITAÇÃO MODERNA EM CARTÃO ÚNICO ARREDONDADO */}
            <div className="ai-composer-shell" onPaste={handlePaste}>
              <input
                ref={fileInputRef}
                id="ai-attachment-input"
                type="file"
                multiple
                accept="image/*,.pdf,.csv,.ofx,.txt"
                style={{ display: 'none' }}
                onChange={(e) => {
                  ingestFiles(e.target.files);
                  e.target.value = '';
                }}
              />
              <input
                ref={cameraInputRef}
                id="ai-camera-input"
                type="file"
                accept="image/*"
                capture="environment"
                style={{ display: 'none' }}
                onChange={(e) => {
                  ingestFiles(e.target.files);
                  e.target.value = '';
                }}
              />

              <label htmlFor="ai-chat-textarea" className="sr-only">
                Mensagem para o Assistente IA
              </label>
              <textarea
                id="ai-chat-textarea"
                rows={2}
                placeholder={
                  isListening
                    ? '🎙️ Ouvindo... fale seu gasto, corrida ou dúvida...'
                    : 'Digite sua dúvida, fale no microfone, cole um print (Ctrl+V) ou anexe PDF...'
                }
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSendMessage();
                  }
                }}
              />

              <div className="ai-composer-toolbar">
                <div className="ai-composer-tools-left">
                  <button
                    type="button"
                    className="ai-tool-pill"
                    title="Anexar Print, Foto, Extrato PDF ou CSV/OFX"
                    aria-label="Anexar arquivo ou imagem"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <i className="fa-solid fa-paperclip"></i>
                    <span>Print / PDF</span>
                  </button>

                  <button
                    type="button"
                    className="ai-tool-pill"
                    title="Tirar foto de cupom fiscal ou comprovante"
                    aria-label="Abrir câmera para foto"
                    onClick={() => cameraInputRef.current?.click()}
                  >
                    <i className="fa-solid fa-camera"></i>
                    <span className="hide-xs">Foto</span>
                  </button>
                </div>

                <div className="ai-composer-tools-right">
                  {speechSupported && (
                    <>
                      <button
                        type="button"
                        className={`ai-tool-pill ${handsFreeVoice ? 'handsfree-on' : ''}`}
                        title="Quando ativo, envia automaticamente assim que você terminar de falar"
                        onClick={() => setHandsFreeVoice((prev) => !prev)}
                      >
                        <i className="fa-solid fa-bolt"></i>
                        <span className="hide-xs">Mãos Livres</span>
                      </button>
                      <button
                        type="button"
                        className={`ai-tool-pill ${isListening ? 'mic-recording' : ''}`}
                        title={isListening ? 'Parar gravação de voz' : 'Falar comando por voz'}
                        aria-label={isListening ? 'Parar microfone' : 'Falar por voz'}
                        onClick={handleToggleVoice}
                      >
                        <i className={`fa-solid ${isListening ? 'fa-stop' : 'fa-microphone'}`}></i>
                        <span>{isListening ? 'Parar' : 'Falar'}</span>
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    className="btn btn-primary ai-send-pill"
                    disabled={isSending || (!inputText.trim() && pendingAttachments.length === 0)}
                    aria-label="Enviar mensagem para IA"
                    onClick={() => handleSendMessage()}
                  >
                    <span>Enviar</span>
                    <i className="fa-solid fa-paper-plane"></i>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* COLUNA 2: PAINEL DE RASCUNHO VIVO (STAGING AREA) */}
          <div className={`ai-drafts-pane ${mobilePane === 'chat' ? 'hide-on-mobile' : ''}`}>
            <div className="ai-drafts-header">
              <div>
                <strong>
                  <i className="fa-solid fa-list-check text-emerald"></i> Lançamentos Propostos ({selectedDrafts.length}/{stagedDrafts.length})
                </strong>
                <small style={{ display: 'block', color: 'var(--text-muted)', fontSize: '11.5px' }}>
                  {summaryTotals.exp > 0 && (
                    <>Gastos: <strong className="text-rose">{formatCurrency(summaryTotals.exp)}</strong> </>
                  )}
                  {summaryTotals.inc > 0 && (
                    <>· Entradas: <strong className="text-emerald">{formatCurrency(summaryTotals.inc)}</strong></>
                  )}
                  {summaryTotals.exp === 0 && summaryTotals.inc === 0 && 'Revise ou peça ajustes no chat antes de gravar'}
                </small>
              </div>

              {stagedDrafts.length > 0 && (
                <div style={{ display: 'flex', gap: '6px' }}>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline"
                    onClick={() => toggleAllDrafts(selectedDrafts.length < stagedDrafts.length)}
                  >
                    {selectedDrafts.length < stagedDrafts.length ? 'Marcar Todos' : 'Desmarcar'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline"
                    onClick={() => setStagedDrafts([])}
                  >
                    Limpar
                  </button>
                </div>
              )}
            </div>

            <div className="ai-drafts-list">
              {stagedDrafts.length === 0 ? (
                <div
                  className="ai-drafts-empty-art"
                  role="button"
                  tabIndex={0}
                  onClick={() => fileInputRef.current?.click()}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
                  }}
                >
                  <div className="ai-empty-art-circle">
                    <i className="fa-solid fa-wand-magic-sparkles"></i>
                    <span className="ai-empty-art-mini">
                      <i className="fa-solid fa-receipt"></i>
                    </span>
                  </div>
                  <h4>Pronto para organizar seus lançamentos</h4>
                  <p>
                    Toque aqui para enviar uma fatura ou print, cole com <strong>Ctrl+V</strong> ou
                    converse no chat ao lado. Tudo aparece aqui para revisão antes de salvar!
                  </p>
                  <div className="ai-empty-art-pills">
                    <span>🖼️ Print (Ctrl+V)</span>
                    <span>📄 PDF / CSV</span>
                    <span>🎙️ Voz ou Texto</span>
                  </div>
                </div>
              ) : (
                stagedDrafts.map((item) => {
                  const catPool = item.type === 'income' ? INCOME_CATEGORIES : expenseCategories;
                  return (
                    <div
                      key={item.draftId}
                      className={`ai-draft-card ${item.selected === false ? 'unselected' : ''}`}
                    >
                      <div className="ai-draft-top">
                        <input
                          id={`ai-sel-${item.draftId}`}
                          type="checkbox"
                          checked={item.selected !== false}
                          aria-label={`Incluir ${item.title}`}
                          onChange={(e) =>
                            updateDraftField(item.draftId, { selected: e.target.checked })
                          }
                        />
                        <input
                          id={`ai-title-${item.draftId}`}
                          type="text"
                          className="ai-draft-title-input"
                          aria-label="Descrição do lançamento"
                          value={item.title}
                          onChange={(e) =>
                            updateDraftField(item.draftId, { title: e.target.value })
                          }
                        />
                        <input
                          id={`ai-amt-${item.draftId}`}
                          type="number"
                          step="0.01"
                          min="0.01"
                          className="ai-draft-amount-input font-mono-val"
                          aria-label="Valor"
                          value={item.amount}
                          onChange={(e) => {
                            const val = Math.max(0, Number(e.target.value) || 0);
                            updateDraftField(item.draftId, {
                              amount: val,
                              totalAmount:
                                item.entryKind === 'installment' && item.valueBasis === 'installment_amount'
                                  ? Number((val * item.installmentsCount).toFixed(2))
                                  : val
                            });
                          }}
                        />
                        <button
                          type="button"
                          className="icon-btn danger"
                          title="Remover do rascunho"
                          aria-label={`Remover ${item.title}`}
                          onClick={() => removeDraftItem(item.draftId)}
                        >
                          <i className="fa-solid fa-trash"></i>
                        </button>
                      </div>

                      {/* BADGES DE MODALIDADE & DUPLICIDADE */}
                      <div className="ai-draft-badges">
                        {item.isDuplicate && (
                          <span className="import-tag warning">
                            ⚠️ Possível duplicata ({item.duplicateOfTitle})
                          </span>
                        )}
                        {item.entryKind === 'installment' && (
                          <span className="import-tag info">
                            🔄{' '}
                            {item.installmentNumber > 1
                              ? `Parc. ${item.installmentNumber}/${item.installmentsCount}`
                              : `${item.installmentsCount}x de ${formatCurrency(item.monthlyPreview)}`}
                            {item.hasDownPayment && item.downPayment > 0
                              ? ` (+ Entrada ${formatCurrency(item.downPayment)})`
                              : ''}
                          </span>
                        )}
                        {item.entryKind === 'indefinite' && (
                          <span className="import-tag info">♾️ Fixa Mensal Contínua</span>
                        )}
                        {item.entryKind === 'extra_income' && (
                          <span className="badge-pill badge-emerald">💼 Renda Extra &amp; Negócios</span>
                        )}
                        {item.entryKind === 'tank_log' && (
                          <span className="badge-pill badge-emerald">
                            {item.fruitId ? '🍓 Venda no Lote Ceasa Aberto' : '🚗 Direto no Tanque Aberto'}
                            {item.qtySold > 0 ? ` (${item.qtySold}${item.unit || ''})` : ''}
                          </span>
                        )}
                        {item.entryKind === 'close_tank' && (
                          <span className="badge-pill badge-emerald">
                            🔒 Fechar Tanque / Lote (Enviar p/ Saldo Livre)
                          </span>
                        )}
                        {item.entryKind === 'pay_tx' && (
                          <span className="import-tag info">✅ Dar Baixa (Marcar Pago)</span>
                        )}
                        {item.entryKind === 'edit_tx' && (
                          <span className="import-tag info">✏️ Alterar Lançamento Existente</span>
                        )}
                        {item.entryKind === 'delete_tx' && (
                          <span className="import-tag warning">🗑️ Excluir Lançamento</span>
                        )}
                        {item.entryKind === 'goal_deposit' && (
                          <span className="badge-pill badge-emerald">🐷 Aporte na Caixinha</span>
                        )}
                        {item.entryKind === 'cdi_reserve' && (
                          <span className="badge-pill badge-emerald">💰 Separar no CDI</span>
                        )}
                        {item.alreadyFundedInCdi && (
                          <span className="badge-pill badge-emerald">💰 CDI</span>
                        )}
                      </div>

                      {/* CONTROLES INLINE DE CATEGORIA, MEIO/CARTÃO, VENCIMENTO E DIVISÃO */}
                      <div className="ai-draft-controls-grid">
                        <select
                          id={`ai-cat-${item.draftId}`}
                          aria-label={`Categoria de ${item.title}`}
                          value={item.category}
                          onChange={(e) =>
                            updateDraftField(item.draftId, { category: e.target.value })
                          }
                        >
                          {catPool.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>

                        {item.type === 'expense' ? (
                          <select
                            id={`ai-pay-${item.draftId}`}
                            aria-label={`Forma de pagamento de ${item.title}`}
                            value={
                              item.paymentMethod === 'Cartão de Crédito' && item.cardId
                                ? `card:${item.cardId}`
                                : item.paymentMethod
                            }
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val.startsWith('card:')) {
                                updateDraftField(item.draftId, {
                                  paymentMethod: 'Cartão de Crédito',
                                  cardId: val.slice(5)
                                });
                              } else {
                                updateDraftField(item.draftId, {
                                  paymentMethod: val,
                                  cardId: ''
                                });
                              }
                            }}
                          >
                            {cards.map((c) => (
                              <option key={c.id} value={`card:${c.id}`}>
                                💳 {c.name.split(' ')[0]} (Vence {c.dueDay})
                              </option>
                            ))}
                            <option value="PIX">💠 PIX</option>
                            <option value="Cartão de Débito">💳 Débito</option>
                            <option value="Boleto">📄 Boleto</option>
                          </select>
                        ) : (
                          <span className="method-pill" style={{ textAlign: 'center' }}>
                            Entrada ({item.paymentMethod || 'PIX'})
                          </span>
                        )}

                        <input
                          id={`ai-due-${item.draftId}`}
                          type="date"
                          aria-label={`Vencimento de ${item.title}`}
                          title={`Compra em ${formatDateBR(item.purchaseDate)} · Vencimento`}
                          value={item.dueDate}
                          onChange={(e) =>
                            updateDraftField(item.draftId, {
                              dueDate: e.target.value,
                              respectExplicitDueDate: true
                            })
                          }
                        />

                        <select
                          id={`ai-own-${item.draftId}`}
                          aria-label={`Divisão de ${item.title}`}
                          value={item.owner}
                          onChange={(e) =>
                            updateDraftField(item.draftId, { owner: e.target.value })
                          }
                        >
                          {item.type !== 'income' && <option value="joint">🏠 Casal</option>}
                          <option value="partner1">👤 {couple.partner1Name}</option>
                          <option value="partner2">👤 {couple.partner2Name}</option>
                        </select>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="ai-drafts-footer">
              <button type="button" className="btn btn-outline" onClick={onClose}>
                Cancelar
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={selectedDrafts.length === 0}
                onClick={handleConfirmAll}
              >
                <i className="fa-solid fa-check-double"></i> Confirmar e Lançar{' '}
                {selectedDrafts.length > 0 ? `${selectedDrafts.length} Item(ns)` : ''}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
