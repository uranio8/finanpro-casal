import React, { useState } from 'react';
import { THEMES } from '../data/initialState';
import { formatCurrency, getCategories } from '../utils/formatters';
import CurrencyInput from './CurrencyInput';
import {
  SUPABASE_SQL_SETUP,
  isSupabaseConfigured,
  buildCouplePairingLink,
  hasEmbeddedSupabaseEnv
} from '../utils/supabaseSync';
import { SUPABASE_AI_EDGE_FUNCTION_TEMPLATE } from '../utils/aiCopilotService';

const CATEGORY_ICONS = [
  'fa-tags',
  'fa-house-chimney',
  'fa-cart-shopping',
  'fa-car',
  'fa-utensils',
  'fa-couch',
  'fa-heart-pulse',
  'fa-tv',
  'fa-plane-departure',
  'fa-paw',
  'fa-baby',
  'fa-graduation-cap',
  'fa-dumbbell',
  'fa-gift',
  'fa-shirt',
  'fa-wrench',
  'fa-hands-praying',
  'fa-layer-group'
];

export default function SettingsView({
  state,
  onUpdateCoupleSettings,
  onUpdateCategoryBudgets,
  onSaveCategory,
  onDeleteCategory,
  onExportBackup,
  onImportBackup,
  onResetToDemo,
  onClearAllData,
  snapshots = [],
  onCreateManualSnapshot,
  onRestoreSnapshot,
  onDeleteSnapshot,
  onOpenAiAssistant,
  supabaseConfig,
  cloudSyncStatus,
  onSaveSupabaseConfig,
  onPushToCloud,
  onPullFromCloud,
  onInstallPwa
}) {
  const { couple, categoryBudgets } = state;
  const CATEGORIES = getCategories(state);
  const [catEditor, setCatEditor] = useState(null); // { id, name, icon, color, isNew }

  const [cloudForm, setCloudForm] = useState({
    url: supabaseConfig?.url || '',
    anonKey: supabaseConfig?.anonKey || '',
    coupleCode: supabaseConfig?.coupleCode || 'wesley-beatriz-2026',
    autoSync: supabaseConfig?.autoSync !== false
  });
  const [showSqlGuide, setShowSqlGuide] = useState(false);
  const [showAiEdgeGuide, setShowAiEdgeGuide] = useState(false);
  const [copiedPairLink, setCopiedPairLink] = useState(false);
  const [importError, setImportError] = useState(null);
  const embeddedCloud = hasEmbeddedSupabaseEnv();

  const [coupleForm, setCoupleForm] = useState({
    partner1Name: couple.partner1Name || 'Wesley',
    partner2Name: couple.partner2Name || 'Beatriz',
    partner1Income: couple.partner1Income ?? 6500,
    partner2Income: couple.partner2Income ?? 5500,
    titheEnabled: couple.titheEnabled ?? true,
    tithePercent: couple.tithePercent ?? 10,
    partner1OfferingPercent: couple.partner1OfferingPercent ?? 5,
    partner2OfferingPercent: couple.partner2OfferingPercent ?? 5,
    donationAmount: couple.donationAmount ?? 0,
    includeExtraInTithe: couple.includeExtraInTithe ?? true,
    monthlySavingsTarget: couple.monthlySavingsTarget ?? 2500,
    splitMode: couple.splitMode || 'unified'
  });

  const [budgetsForm, setBudgetsForm] = useState({ ...categoryBudgets });

  const p1Sal = Number(coupleForm.partner1Income || 0);
  const p2Sal = Number(coupleForm.partner2Income || 0);
  const totalIncome = p1Sal + p2Sal;

  const tithePct = coupleForm.titheEnabled ? Number(coupleForm.tithePercent ?? 10) : 0;
  const p1OffPct = coupleForm.titheEnabled ? Number(coupleForm.partner1OfferingPercent ?? 0) : 0;
  const p2OffPct = coupleForm.titheEnabled ? Number(coupleForm.partner2OfferingPercent ?? 0) : 0;

  const p1Tithe = (p1Sal * tithePct) / 100;
  const p1Offering = (p1Sal * p1OffPct) / 100;
  const p2Tithe = (p2Sal * tithePct) / 100;
  const p2Offering = (p2Sal * p2OffPct) / 100;
  const donationVal = Number(coupleForm.donationAmount || 0);
  const totalChurchFromSalary = p1Tithe + p1Offering + p2Tithe + p2Offering;

  const totalBudgetAllocated = Object.values(budgetsForm).reduce(
    (acc, v) => acc + Number(v || 0),
    0
  );
  const allocationPct =
    totalIncome > 0 ? Math.round((totalBudgetAllocated / totalIncome) * 100) : 0;

  const handleSaveProfile = (e) => {
    e.preventDefault();
    onUpdateCoupleSettings({
      ...coupleForm,
      partner1Income: Number(coupleForm.partner1Income) || 0,
      partner2Income: Number(coupleForm.partner2Income) || 0,
      tithePercent: Number(coupleForm.tithePercent) || 10,
      partner1OfferingPercent: Number(coupleForm.partner1OfferingPercent) || 0,
      partner2OfferingPercent: Number(coupleForm.partner2OfferingPercent) || 0,
      donationAmount: Number(coupleForm.donationAmount) || 0,
      monthlySavingsTarget: Number(coupleForm.monthlySavingsTarget) || 0
    });
  };

  const handleSaveBudgets = (e) => {
    e.preventDefault();
    const cleaned = {};
    Object.keys(budgetsForm).forEach((k) => {
      cleaned[k] = Number(budgetsForm[k]) || 0;
    });
    onUpdateCategoryBudgets(cleaned);
  };

  const handleFileImport = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError(null);
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const parsed = JSON.parse(ev.target.result);
        if (!parsed || typeof parsed !== 'object') {
          setImportError('Arquivo JSON inválido. O conteúdo não possui formato de backup válido.');
          return;
        }
        onImportBackup(parsed);
      } catch (err) {
        setImportError('Erro ao ler o arquivo JSON. Certifique-se de selecionar um backup exportado pelo FinanPro.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="view-container">
      <div className="section-header card">
        <div>
          <h2>
            <i className="fa-solid fa-sliders"></i> Configurações: Rendas, Dízimo/Ofertas &amp; Temas
          </h2>
          <p>
            Configure os salários do casal, a porcentagem direcionada às ofertas (além do Dízimo de
            10%), o tema visual e os tetos de gastos.
          </p>
        </div>
      </div>

      {/* SELETOR DE TEMAS VISUAIS */}
      <div className="card">
        <div className="card-header">
          <h3>
            <i className="fa-solid fa-palette"></i> Seletor de Temas Visuais
          </h3>
          <p className="card-subtitle">
            Alterne instantaneamente a identidade visual do FinanPro
          </p>
        </div>
        <div className="themes-grid">
          {THEMES.map((theme) => {
            const isActive = couple.theme === theme.id;
            return (
              <div
                key={theme.id}
                className={`theme-option-card ${isActive ? 'active' : ''}`}
                onClick={() => onUpdateCoupleSettings({ theme: theme.id })}
              >
                <div className="theme-swatches">
                  <span style={{ backgroundColor: theme.primary }} />
                  <span style={{ backgroundColor: theme.accent }} />
                  <span style={{ backgroundColor: theme.bg, border: '1px solid #cbd5e1' }} />
                </div>
                <strong>{theme.name}</strong>
                <small>{theme.subtitle}</small>
                {isActive && (
                  <span className="theme-active-badge">
                    <i className="fa-solid fa-check"></i> Ativo
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="charts-grid-2">
        {/* PERFIL DO CASAL, SALÁRIOS & DÍZIMO / OFERTAS */}
        <div className="card">
          <div className="card-header">
            <h3>
              <i className="fa-solid fa-hands-praying"></i> Salários, Dízimo (10%) &amp; Oferta Mensal
            </h3>
            <p className="card-subtitle">
              Defina os salários e o percentual de oferta mensal de cada um
            </p>
          </div>
          <form onSubmit={handleSaveProfile} className="settings-form">
            {/* PESSOA 1 */}
            <div className="form-grid-3">
              <div className="form-group">
                <label htmlFor="p1-name">Nome — Marido</label>
                <input
                  id="p1-name"
                  type="text"
                  value={coupleForm.partner1Name}
                  onChange={(e) =>
                    setCoupleForm({ ...coupleForm, partner1Name: e.target.value })
                  }
                />
              </div>
              <div className="form-group">
                <label htmlFor="p1-inc">Salário de {coupleForm.partner1Name} (R$)</label>
                <CurrencyInput
                  id="p1-inc"
                  value={coupleForm.partner1Income}
                  onChange={(e) =>
                    setCoupleForm({ ...coupleForm, partner1Income: e.target.value })
                  }
                />
              </div>
              <div className="form-group">
                <label htmlFor="p1-off">% de Oferta ({coupleForm.partner1Name})</label>
                <input
                  id="p1-off"
                  type="number"
                  step="0.5"
                  min="0"
                  max="100"
                  value={coupleForm.partner1OfferingPercent}
                  onChange={(e) =>
                    setCoupleForm({
                      ...coupleForm,
                      partner1OfferingPercent: e.target.value
                    })
                  }
                />
              </div>
            </div>

            {/* PESSOA 2 */}
            <div className="form-grid-3">
              <div className="form-group">
                <label htmlFor="p2-name">Nome — Esposa</label>
                <input
                  id="p2-name"
                  type="text"
                  value={coupleForm.partner2Name}
                  onChange={(e) =>
                    setCoupleForm({ ...coupleForm, partner2Name: e.target.value })
                  }
                />
              </div>
              <div className="form-group">
                <label htmlFor="p2-inc">Salário de {coupleForm.partner2Name} (R$)</label>
                <CurrencyInput
                  id="p2-inc"
                  value={coupleForm.partner2Income}
                  onChange={(e) =>
                    setCoupleForm({ ...coupleForm, partner2Income: e.target.value })
                  }
                />
              </div>
              <div className="form-group">
                <label htmlFor="p2-off">% de Oferta ({coupleForm.partner2Name})</label>
                <input
                  id="p2-off"
                  type="number"
                  step="0.5"
                  min="0"
                  max="100"
                  value={coupleForm.partner2OfferingPercent}
                  onChange={(e) =>
                    setCoupleForm({
                      ...coupleForm,
                      partner2OfferingPercent: e.target.value
                    })
                  }
                />
              </div>
            </div>

            <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: '4px 0 12px 0' }}>
              <i className="fa-solid fa-circle-info text-emerald"></i> <em>Estes são os salários-base padrão do casal. Para ajustar rendas de meses específicos (com bônus, férias ou 13º) sem alterar o padrão geral, utilize o botão <strong>"Renda do Mês"</strong> na barra superior.</em>
            </p>

            {/* CAMPO DE DOAÇÕES ADICIONAIS / ESPORÁDICAS */}
            <div className="form-group" style={{ marginTop: '12px', marginBottom: '14px' }}>
              <label htmlFor="don-amount">
                <i className="fa-solid fa-hand-holding-heart text-emerald"></i> Doações Esporádicas / Especiais do Mês (R$) — Fora Dízimo e Oferta
              </label>
              <CurrencyInput
                id="don-amount"
                placeholder="0,00"
                value={coupleForm.donationAmount}
                onChange={(e) =>
                  setCoupleForm({ ...coupleForm, donationAmount: e.target.value })
                }
              />
              <small style={{ color: 'var(--text-muted)', fontSize: '11.5px', marginTop: '3px', display: 'block' }}>
                Valor separado pelo casal para doações voluntárias, caridade e abençoar vidas além do dízimo e oferta.
              </small>
            </div>

            {/* BOX DE SIMULAÇÃO AO VIVO DO DÍZIMO, OFERTAS E DOAÇÕES */}
            <div className="installment-plan-box">
              <div className="flex-between wrap" style={{ marginBottom: '10px' }}>
                <strong>
                  <i className="fa-solid fa-church text-emerald"></i> Cálculo Automático das Primícias &amp; Doações
                  (Dízimo 10% + Oferta + Doação)
                </strong>
                <label className="checkbox-inline" htmlFor="chk-extra-tithe">
                  <input
                    id="chk-extra-tithe"
                    type="checkbox"
                    checked={coupleForm.includeExtraInTithe}
                    onChange={(e) =>
                      setCoupleForm({
                        ...coupleForm,
                        includeExtraInTithe: e.target.checked
                      })
                    }
                  />
                  <span>Incluir também sobre a Renda Extra</span>
                </label>
              </div>

              <div className="form-grid-3">
                <div className="preview-pill">
                  <span>{coupleForm.partner1Name} (10% + {p1OffPct}%)</span>
                  <strong className="text-emerald">
                    {formatCurrency(p1Tithe + p1Offering)}
                  </strong>
                  <small>
                    Dízimo: {formatCurrency(p1Tithe)} · Oferta: {formatCurrency(p1Offering)}
                  </small>
                </div>

                <div className="preview-pill">
                  <span>{coupleForm.partner2Name} (10% + {p2OffPct}%)</span>
                  <strong className="text-emerald">
                    {formatCurrency(p2Tithe + p2Offering)}
                  </strong>
                  <small>
                    Dízimo: {formatCurrency(p2Tithe)} · Oferta: {formatCurrency(p2Offering)}
                  </small>
                </div>

                <div className="preview-pill">
                  <span>Total Primícias + Doações</span>
                  <strong className="text-emerald">
                    {formatCurrency(totalChurchFromSalary + donationVal)}
                  </strong>
                  <small>
                    Sobra Líquida: {formatCurrency(totalIncome - totalChurchFromSalary - donationVal)}
                  </small>
                </div>
              </div>
            </div>

            <div className="form-grid-2">
              <div className="form-group">
                <label htmlFor="sav-target">Meta Mensal de Poupança (R$)</label>
                <CurrencyInput
                  id="sav-target"
                  value={coupleForm.monthlySavingsTarget}
                  onChange={(e) =>
                    setCoupleForm({ ...coupleForm, monthlySavingsTarget: e.target.value })
                  }
                />
              </div>
              <div className="form-group">
                <label htmlFor="split-mode">Regra de Divisão das Contas da Casa</label>
                <select
                  id="split-mode"
                  value={coupleForm.splitMode}
                  onChange={(e) =>
                    setCoupleForm({ ...coupleForm, splitMode: e.target.value })
                  }
                >
                  <option value="unified">🤝 Tudo Junto / Sem Proporção (Orçamento Familiar Único)</option>
                  <option value="proportional">Proporcional à Renda de cada um</option>
                  <option value="equal">50% / 50% (Meio a Meio)</option>
                </select>
              </div>
            </div>

            <button type="submit" className="btn btn-primary">
              <i className="fa-solid fa-floppy-disk"></i> Salvar Salários, Dízimo &amp; Ofertas
            </button>
          </form>
        </div>

        {/* CENTRAL DE BACKUP (.JSON) */}
        <div className="card">
          <div className="card-header">
            <h3>
              <i className="fa-solid fa-database"></i> Central de Backup &amp; Portabilidade (.json)
            </h3>
            <p className="card-subtitle">
              Exporte ou restaure todos os dados financeiros com 1 clique
            </p>
          </div>
          {importError && (
            <div className="form-error-banner" style={{ margin: '0 0 14px 0' }}>
              <i className="fa-solid fa-triangle-exclamation"></i>
              <span>{importError}</span>
            </div>
          )}
          <div className="backup-actions-box">
            <div className="backup-item">
              <div>
                <strong>Exportar Backup Completo (.json)</strong>
                <p>
                  Baixe uma cópia de segurança com todos os lançamentos, aulas particulares,
                  cartões, metas e parcelamentos.
                </p>
              </div>
              <button className="btn btn-primary" onClick={onExportBackup}>
                <i className="fa-solid fa-download"></i> Baixar JSON
              </button>
            </div>

            <div className="backup-item">
              <div>
                <strong>Importar / Restaurar Backup (.json)</strong>
                <p>Carregue um arquivo salvo anteriormente para restaurar seus dados.</p>
              </div>
              <label className="btn btn-outline" htmlFor="import-json-file" style={{ cursor: 'pointer' }}>
                <i className="fa-solid fa-upload"></i> Importar JSON
                <input
                  id="import-json-file"
                  type="file"
                  accept=".json"
                  style={{ display: 'none' }}
                  onChange={handleFileImport}
                />
              </label>
            </div>

            <div className="backup-item">
              <div>
                <strong>Restaurar Dados de Demonstração</strong>
                <p>Voltar aos exemplos iniciais pré-carregados de Wesley &amp; Beatriz.</p>
              </div>
              <button className="btn btn-soft" onClick={onResetToDemo}>
                <i className="fa-solid fa-rotate-left"></i> Restaurar Exemplo
              </button>
            </div>

            <div className="backup-item">
              <div>
                <strong>Zerar Tudo (Começar do Zero)</strong>
                <p>Apaga lançamentos, parcelamentos, cartões, metas e salários para registrar seus próprios gastos.</p>
              </div>
              <button className="btn btn-danger" onClick={onClearAllData}>
                <i className="fa-solid fa-broom"></i> Zerar Tudo
              </button>
            </div>
          </div>

          {/* PONTOS DE RESTAURAÇÃO AUTOMÁTICOS (ROLLBACK / DESFAZER) */}
          <div className="snapshots-panel">
            <div className="flex-between wrap" style={{ gap: '8px', marginBottom: '10px' }}>
              <div>
                <strong style={{ fontSize: '13.5px' }}>
                  <i className="fa-solid fa-clock-rotate-left text-emerald"></i> Pontos de Restauração Automáticos ({snapshots.length})
                </strong>
                <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: 0 }}>
                  Salvos automaticamente antes de exclusões, ações em lote ou importações
                </p>
              </div>
              {onCreateManualSnapshot && (
                <button
                  type="button"
                  className="btn btn-sm btn-soft"
                  onClick={onCreateManualSnapshot}
                >
                  <i className="fa-solid fa-bookmark text-emerald"></i> Criar Ponto Agora
                </button>
              )}
            </div>

            {snapshots.length === 0 ? (
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', padding: '8px 0' }}>
                Nenhum ponto de restauração salvo ainda nesta sessão.
              </div>
            ) : (
              <div className="snapshots-list">
                {snapshots.map((snap) => {
                  const dt = snap.createdAt ? new Date(snap.createdAt) : null;
                  const dtLabel = dt
                    ? dt.toLocaleString('pt-BR', {
                        day: '2-digit',
                        month: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit'
                      })
                    : '';
                  return (
                    <div key={snap.id} className="snapshot-row">
                      <div className="snapshot-info">
                        <strong>{snap.label}</strong>
                        <small>
                          {dtLabel} · {snap.txCount} lançamentos · {snap.commitmentsCount} contratos
                        </small>
                      </div>
                      <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                        {onRestoreSnapshot && (
                          <button
                            type="button"
                            className="btn btn-sm btn-outline"
                            onClick={() => onRestoreSnapshot(snap.id)}
                          >
                            <i className="fa-solid fa-rotate-left"></i> Restaurar
                          </button>
                        )}
                        {onDeleteSnapshot && (
                          <button
                            type="button"
                            className="icon-btn danger"
                            title="Remover este ponto de restauração"
                            aria-label={`Remover ponto ${snap.label}`}
                            onClick={() => onDeleteSnapshot(snap.id)}
                          >
                            <i className="fa-solid fa-trash"></i>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* TETOS ORÇAMENTÁRIOS & PERSONALIZAÇÃO DE CATEGORIAS */}
      <div className="card">
        <div className="card-header flex-between wrap" style={{ gap: '10px' }}>
          <div>
            <h3>
              <i className="fa-solid fa-sliders"></i> Categorias de Gastos &amp; Tetos Mensais
            </h3>
            <p className="card-subtitle">
              Total Alocado nos Tetos: <strong>{formatCurrency(totalBudgetAllocated)}</strong> (
              {allocationPct}% da Renda Base de {formatCurrency(totalIncome)}) · Adicione ou edite categorias livremente
            </p>
          </div>
          {onSaveCategory && (
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() =>
                setCatEditor({
                  id: '',
                  name: '',
                  icon: 'fa-tags',
                  color: '#3b82f6',
                  isNew: true
                })
              }
            >
              <i className="fa-solid fa-plus"></i> + Nova Categoria
            </button>
          )}
        </div>

        {catEditor && onSaveCategory && (
          <div
            style={{
              background: 'var(--bg-subtle)',
              border: '1px solid var(--primary)',
              borderRadius: '12px',
              padding: '12px 14px',
              marginBottom: '16px'
            }}
          >
            <div className="form-grid-3" style={{ alignItems: 'end' }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label htmlFor="cat-edit-name">
                  {catEditor.isNew ? 'Nome da Nova Categoria *' : 'Editar Nome da Categoria *'}
                </label>
                <input
                  id="cat-edit-name"
                  type="text"
                  placeholder="Ex: Pets, Educação, Academia..."
                  value={catEditor.name}
                  onChange={(e) => setCatEditor({ ...catEditor, name: e.target.value })}
                />
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label htmlFor="cat-edit-icon">Ícone</label>
                <select
                  id="cat-edit-icon"
                  value={catEditor.icon}
                  onChange={(e) => setCatEditor({ ...catEditor, icon: e.target.value })}
                >
                  {CATEGORY_ICONS.map((ic) => (
                    <option key={ic} value={ic}>
                      {ic.replace('fa-', '')}
                    </option>
                  ))}
                </select>
              </div>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <div className="form-group" style={{ marginBottom: 0, width: '64px' }}>
                  <label htmlFor="cat-edit-color">Cor</label>
                  <input
                    id="cat-edit-color"
                    type="color"
                    value={catEditor.color}
                    onChange={(e) => setCatEditor({ ...catEditor, color: e.target.value })}
                    style={{ height: '38px', padding: '2px' }}
                  />
                </div>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => {
                    if (!catEditor.name.trim()) return;
                    onSaveCategory(catEditor);
                    setCatEditor(null);
                  }}
                >
                  <i className="fa-solid fa-check"></i> Salvar
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-outline"
                  onClick={() => setCatEditor(null)}
                >
                  Cancelar
                </button>
              </div>
            </div>
          </div>
        )}

        <form onSubmit={handleSaveBudgets}>
          <div className="progress-bar-track" style={{ marginBottom: '18px' }}>
            <div
              className={`progress-bar-fill ${allocationPct > 100 ? 'danger' : 'emerald'}`}
              style={{ width: `${Math.min(100, allocationPct)}%` }}
            />
          </div>

          <div className="form-grid-3">
            {CATEGORIES.map((cat) => (
              <div key={cat.id} className="form-group">
                <div className="flex-between" style={{ marginBottom: '4px' }}>
                  <label htmlFor={`bud-${cat.id}`} style={{ margin: 0 }}>
                    <i className={`fa-solid ${cat.icon}`} style={{ color: cat.color }}></i>{' '}
                    {cat.name} (R$)
                  </label>
                  {onSaveCategory && (
                    <div style={{ display: 'flex', gap: '4px' }}>
                      <button
                        type="button"
                        className="btn-link"
                        style={{ fontSize: '11px' }}
                        title="Editar nome, ícone ou cor desta categoria"
                        onClick={() => setCatEditor({ ...cat, isNew: false })}
                      >
                        <i className="fa-solid fa-pen"></i>
                      </button>
                      {onDeleteCategory && cat.id !== 'dizimo' && cat.id !== 'outros' && (
                        <button
                          type="button"
                          className="btn-link"
                          style={{ fontSize: '11px', color: '#dc2626' }}
                          title="Remover categoria"
                          onClick={() => onDeleteCategory(cat.id)}
                        >
                          <i className="fa-solid fa-trash"></i>
                        </button>
                      )}
                    </div>
                  )}
                </div>
                <CurrencyInput
                  id={`bud-${cat.id}`}
                  value={budgetsForm[cat.id] ?? 0}
                  onChange={(e) =>
                    setBudgetsForm({ ...budgetsForm, [cat.id]: e.target.value })
                  }
                />
              </div>
            ))}
          </div>

          <div style={{ marginTop: '16px', display: 'flex', justifyContent: 'flex-end' }}>
            <button type="submit" className="btn btn-primary">
              <i className="fa-solid fa-check"></i> Salvar Tetos de Orçamento
            </button>
          </div>
        </form>
      </div>

      {/* SINCRONIZAÇÃO EM NUVEM ENTRE CELULARES (SUPABASE CLOUD) & PWA */}
      <div className="card">
        <div className="card-header flex-between wrap" style={{ gap: '12px' }}>
          <div>
            <h3>
              <i className="fa-solid fa-cloud-arrow-up text-emerald"></i> Sincronização em Nuvem
              entre Celulares (Supabase Cloud) &amp; App PWA
            </h3>
            <p className="card-subtitle">
              Conecte gratuitamente ao Supabase para manter os celulares de {couple.partner1Name} e{' '}
              {couple.partner2Name} sincronizados em tempo real!
            </p>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {onOpenAiAssistant && (
              <button type="button" className="btn btn-sm btn-soft" onClick={onOpenAiAssistant}>
                <i className="fa-solid fa-wand-magic-sparkles text-emerald"></i> Abrir &amp; Configurar Assistente IA
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm btn-outline"
              onClick={() => setShowAiEdgeGuide((prev) => !prev)}
            >
              <i className="fa-solid fa-robot"></i>{' '}
              {showAiEdgeGuide ? 'Ocultar Edge Function IA' : 'Edge Function IA (Opcional)'}
            </button>
            {onInstallPwa && (
              <button type="button" className="btn btn-sm btn-soft" onClick={onInstallPwa}>
                <i className="fa-solid fa-mobile-screen-button text-emerald"></i> Instalar App no
                Celular (PWA)
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm btn-outline"
              onClick={() => setShowSqlGuide(!showSqlGuide)}
            >
              <i className="fa-solid fa-code"></i>{' '}
              {showSqlGuide ? 'Ocultar Script SQL' : 'Ver Script SQL (30s)'}
            </button>
          </div>
        </div>

        {showAiEdgeGuide && (
          <div
            className="installment-plan-box"
            style={{ marginBottom: '16px', background: 'var(--bg-main)' }}
          >
            <div className="flex-between wrap" style={{ marginBottom: '8px' }}>
              <strong>
                <i className="fa-solid fa-wand-magic-sparkles text-emerald"></i> Edge Function Opcional p/ Proxy Gemini no Supabase (com CORS Completo):
              </strong>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => {
                  if (navigator.clipboard) {
                    navigator.clipboard.writeText(SUPABASE_AI_EDGE_FUNCTION_TEMPLATE);
                  }
                }}
              >
                <i className="fa-regular fa-copy"></i> Copiar Edge Function
              </button>
            </div>
            <pre
              style={{
                padding: '10px',
                borderRadius: '8px',
                background: '#0f172a',
                color: '#e2e8f0',
                fontSize: '11px',
                overflowX: 'auto',
                margin: 0
              }}
            >
              {SUPABASE_AI_EDGE_FUNCTION_TEMPLATE}
            </pre>
          </div>
        )}

        {showSqlGuide && (
          <div
            className="installment-plan-box"
            style={{ marginBottom: '16px', background: 'var(--bg-main)' }}
          >
            <div className="flex-between wrap" style={{ marginBottom: '8px' }}>
              <strong>
                <i className="fa-solid fa-database text-emerald"></i> Passo Único no Supabase (SQL
                Editor):
              </strong>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => {
                  if (navigator.clipboard) {
                    navigator.clipboard.writeText(SUPABASE_SQL_SETUP);
                  }
                }}
              >
                <i className="fa-regular fa-copy"></i> Copiar SQL
              </button>
            </div>
            <pre
              style={{
                padding: '10px',
                borderRadius: '8px',
                background: '#0f172a',
                color: '#e2e8f0',
                fontSize: '11px',
                overflowX: 'auto',
                margin: 0
              }}
            >
              {SUPABASE_SQL_SETUP}
            </pre>
          </div>
        )}

        {isSupabaseConfigured(cloudForm) && (
          <div
            style={{
              background: 'var(--primary-soft)',
              border: '1px solid var(--primary)',
              borderRadius: '14px',
              padding: '14px 16px',
              marginBottom: '16px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '12px',
              flexWrap: 'wrap'
            }}
          >
            <div>
              <strong style={{ fontSize: '14px', color: 'var(--text-main)' }}>
                <i className="fa-solid fa-link text-emerald"></i> Conectar Outro Celular em 1 Clique
              </strong>
              <p className="text-muted" style={{ fontSize: '12px', margin: '4px 0 0' }}>
                {embeddedCloud
                  ? 'Nuvem automática ativa! Envie o link abaixo para o outro aparelho conectar sem precisar digitar chaves.'
                  : 'Envie este link para o outro aparelho configurar a nuvem e o código do casal automaticamente ao abrir.'}
              </p>
            </div>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={async () => {
                  if (onSaveSupabaseConfig) onSaveSupabaseConfig(cloudForm);
                  const link = buildCouplePairingLink(cloudForm);
                  if (!link) return;
                  try {
                    await navigator.clipboard.writeText(link);
                    setCopiedPairLink(true);
                    setTimeout(() => setCopiedPairLink(false), 3000);
                  } catch {
                    window.prompt('Copie o link de pareamento abaixo:', link);
                  }
                }}
              >
                <i className={`fa-solid ${copiedPairLink ? 'fa-check' : 'fa-copy'}`}></i>{' '}
                {copiedPairLink ? 'Link Copiado!' : 'Copiar Link de Pareamento'}
              </button>
              <button
                type="button"
                className="btn btn-sm btn-soft"
                onClick={() => {
                  if (onSaveSupabaseConfig) onSaveSupabaseConfig(cloudForm);
                  const link = buildCouplePairingLink(cloudForm);
                  if (!link) return;
                  const msg = encodeURIComponent(
                    `Oi! Abre esse link no seu celular para conectar automaticamente no nosso FinanPro! 💕\n${link}`
                  );
                  window.open(`https://wa.me/?text=${msg}`, '_blank', 'noopener,noreferrer');
                }}
              >
                <i className="fa-brands fa-whatsapp text-emerald"></i> Enviar no WhatsApp
              </button>
            </div>
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (onSaveSupabaseConfig) onSaveSupabaseConfig(cloudForm);
          }}
        >
          <div className="form-grid-3">
            <div className="form-group">
              <label htmlFor="sb-url">Supabase Project URL</label>
              <input
                id="sb-url"
                type="url"
                placeholder="https://seu-projeto.supabase.co"
                value={cloudForm.url}
                onChange={(e) => setCloudForm({ ...cloudForm, url: e.target.value })}
              />
            </div>
            <div className="form-group">
              <label htmlFor="sb-key">Supabase Anon Public Key</label>
              <input
                id="sb-key"
                type="password"
                placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI..."
                value={cloudForm.anonKey}
                onChange={(e) => setCloudForm({ ...cloudForm, anonKey: e.target.value })}
              />
            </div>
            <div className="form-group">
              <label htmlFor="sb-code">Código Secreto do Casal (Mesmo nos 2 Celulares)</label>
              <input
                id="sb-code"
                type="text"
                placeholder="Ex: wesley-beatriz-2026"
                value={cloudForm.coupleCode}
                onChange={(e) => setCloudForm({ ...cloudForm, coupleCode: e.target.value })}
              />
            </div>
          </div>

          <div
            className="flex-between wrap"
            style={{ marginTop: '14px', gap: '12px', alignItems: 'center' }}
          >
            <label className="checkbox-label" htmlFor="sb-autosync">
              <input
                id="sb-autosync"
                type="checkbox"
                checked={cloudForm.autoSync}
                onChange={(e) => setCloudForm({ ...cloudForm, autoSync: e.target.checked })}
              />
              <span>
                Sincronizar automaticamente em segundo plano sempre que qualquer dado for salvo
              </span>
            </label>

            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button type="submit" className="btn btn-sm btn-outline">
                <i className="fa-solid fa-floppy-disk"></i> Salvar Credenciais
              </button>
              {onPullFromCloud && (
                <button
                  type="button"
                  className="btn btn-sm btn-soft"
                  disabled={!isSupabaseConfigured(cloudForm) || cloudSyncStatus === 'syncing'}
                  onClick={() => {
                    if (onSaveSupabaseConfig) onSaveSupabaseConfig(cloudForm);
                    onPullFromCloud(cloudForm);
                  }}
                >
                  <i className="fa-solid fa-cloud-arrow-down"></i> Baixar da Nuvem
                </button>
              )}
              {onPushToCloud && (
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  disabled={!isSupabaseConfigured(cloudForm) || cloudSyncStatus === 'syncing'}
                  onClick={() => {
                    if (onSaveSupabaseConfig) onSaveSupabaseConfig(cloudForm);
                    onPushToCloud(cloudForm);
                  }}
                >
                  <i className="fa-solid fa-cloud-arrow-up"></i> Enviar p/ Nuvem Agora
                </button>
              )}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
