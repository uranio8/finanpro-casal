import React, { useState, useEffect } from 'react';
import { CATEGORIES, INCOME_CATEGORIES } from '../data/initialState';
import {
  formatCurrency,
  formatDateBR,
  getMonthLabel,
  computeCardInvoiceDueDate,
  generateInstallmentSchedule
} from '../utils/formatters';
import { suggestCategorySmart } from '../utils/statementParser';
import CurrencyInput from './CurrencyInput';

export default function TransactionModal({
  state,
  txModal,
  setTxModal,
  txForm,
  setTxForm,
  activeCategories,
  quickCatEditor,
  setQuickCatEditor,
  onSelectCardInTxModal,
  onSaveCategory,
  onSaveTransaction
}) {
  const [categoryManuallyChanged, setCategoryManuallyChanged] = useState(false);
  const [autoSuggestedInfo, setAutoSuggestedInfo] = useState(null);

  useEffect(() => {
    if (txModal.open) {
      setCategoryManuallyChanged(Boolean(txModal.editingId));
      setAutoSuggestedInfo(null);
    }
  }, [txModal.open, txModal.editingId]);

  if (!txModal.open) return null;

  const selectedCardInModal = state.cards.find((c) => c.id === txForm.cardId);

  const closeTxModal = () =>
    setTxModal({ open: false, type: 'expense', editingId: null, commitmentId: null });

  const handleTitleChange = (newTitle) => {
    setTxForm((prev) => {
      let nextCategory = prev.category;
      if (!txModal.editingId && !categoryManuallyChanged && newTitle.trim().length >= 3) {
        const smart = suggestCategorySmart(newTitle, state.transactions || [], prev.type);
        const availablePool = prev.type === 'income' ? INCOME_CATEGORIES : activeCategories;
        if (
          smart.source !== 'fallback' &&
          availablePool.some((c) => c.id === smart.category)
        ) {
          nextCategory = smart.category;
          setAutoSuggestedInfo(smart);
        } else if (newTitle.trim().length < 3) {
          setAutoSuggestedInfo(null);
        }
      }
      return {
        ...prev,
        title: newTitle,
        category: nextCategory
      };
    });
  };

  return (
    <div className="modal-backdrop" onClick={closeTxModal}>
      <div className="modal-box lg" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>
            <i
              className={`fa-solid ${
                txModal.editingId
                  ? 'fa-pen-to-square text-emerald'
                  : txForm.type === 'income'
                  ? 'fa-arrow-trend-up text-emerald'
                  : 'fa-credit-card'
              }`}
            ></i>{' '}
            {txModal.editingId
              ? 'Editar Lançamento Existente'
              : txForm.type === 'income'
              ? 'Nova Receita / Entrada no Mês'
              : 'Cadastrar Gasto (Cartão de Crédito / Pix)'}
          </h3>
          <button className="close-btn" type="button" onClick={closeTxModal}>
            <i className="fa-solid fa-xmark"></i>
          </button>
        </div>

        <form onSubmit={onSaveTransaction} className="modal-body">
          {!txModal.editingId && (
            <div
              style={{
                display: 'flex',
                gap: '8px',
                marginBottom: '12px',
                background: 'var(--bg-subtle)',
                padding: '4px',
                borderRadius: '10px'
              }}
            >
              <button
                type="button"
                className={`btn btn-sm ${txForm.type === 'expense' ? 'btn-primary' : 'btn-outline'}`}
                style={{ flex: 1, border: 'none' }}
                onClick={() => {
                  setCategoryManuallyChanged(false);
                  setAutoSuggestedInfo(null);
                  setTxForm((prev) => ({
                    ...prev,
                    type: 'expense',
                    category: activeCategories[0]?.id || CATEGORIES[0]?.id || 'mercado'
                  }));
                }}
              >
                <i className="fa-solid fa-arrow-trend-down"></i> Despesa / Gasto
              </button>
              <button
                type="button"
                className={`btn btn-sm ${txForm.type === 'income' ? 'btn-primary' : 'btn-outline'}`}
                style={{ flex: 1, border: 'none' }}
                onClick={() => {
                  setCategoryManuallyChanged(false);
                  setAutoSuggestedInfo(null);
                  setTxForm((prev) => ({
                    ...prev,
                    type: 'income',
                    category: INCOME_CATEGORIES[0]?.id || 'salario',
                    paymentMethod: 'PIX'
                  }));
                }}
              >
                <i className="fa-solid fa-arrow-trend-up"></i> Receita / Entrada
              </button>
            </div>
          )}

          {/* LINHA 1: DESCRIÇÃO (2fr) + VALOR COM MÁSCARA AUTOMÁTICA (1fr) */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '2fr 1fr',
              gap: '12px',
              alignItems: 'end',
              marginBottom: '12px'
            }}
          >
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label htmlFor="tx-title">Descrição da Compra ou Conta *</label>
              <input
                id="tx-title"
                type="text"
                required
                placeholder={
                  txForm.type === 'income'
                    ? 'Ex: Salário, Freelance...'
                    : 'Ex: Atacadão, iFood, Posto Shell, Farmácia...'
                }
                value={txForm.title}
                onChange={(e) => handleTitleChange(e.target.value)}
              />
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label htmlFor="tx-amount">
                {txForm.installmentMode === 'indefinite'
                  ? 'Valor Mensal Fixo (R$) *'
                  : txForm.installmentMode === 'installment'
                  ? txForm.installmentValueMode === 'monthly'
                    ? 'Valor da Parcela (R$) *'
                    : 'Valor Total (R$) *'
                  : 'Valor (R$) *'}
              </label>
              <CurrencyInput
                id="tx-amount"
                required
                placeholder="0,00"
                value={txForm.amount}
                onChange={(e) => setTxForm({ ...txForm, amount: e.target.value })}
                style={{ fontWeight: 700, fontSize: '15px', color: 'var(--primary)' }}
              />
            </div>
          </div>

          {/* LINHA 2: FORMA DE PAGAMENTO + CONDIÇÃO */}
          {txForm.type === 'expense' ? (
            <>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: !txModal.editingId ? '1.15fr 1fr' : '1fr',
                  gap: '12px',
                  marginBottom: '10px'
                }}
              >
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label htmlFor="tx-method">Forma de Pagamento</label>
                  <div
                    id="tx-method"
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(4, 1fr)',
                      gap: '6px'
                    }}
                  >
                    {[
                      { id: 'Cartão de Crédito', label: '💳 Cartão' },
                      { id: 'PIX', label: '💠 PIX' },
                      { id: 'Cartão de Débito', label: '💳 Débito' },
                      { id: 'Boleto', label: '📄 Boleto' }
                    ].map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        className={`btn btn-sm ${
                          txForm.paymentMethod === m.id ? 'btn-primary' : 'btn-outline'
                        }`}
                        style={{ padding: '7px 6px', fontSize: '12px' }}
                        onClick={() => {
                          if (m.id === 'Cartão de Crédito' && state.cards[0]) {
                            onSelectCardInTxModal(txForm.cardId || state.cards[0].id);
                          }
                          setTxForm((prev) => ({
                            ...prev,
                            paymentMethod: m.id
                          }));
                        }}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                {!txModal.editingId && (
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label htmlFor="tx-freq-group">Frequência / Parcelamento</label>
                    <div
                      id="tx-freq-group"
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(3, 1fr)',
                        gap: '6px'
                      }}
                    >
                      <button
                        type="button"
                        className={`btn btn-sm ${
                          txForm.installmentMode === 'single' || !txForm.installmentMode
                            ? 'btn-primary'
                            : 'btn-outline'
                        }`}
                        style={{ padding: '7px 6px', fontSize: '12px' }}
                        onClick={() =>
                          setTxForm((prev) => ({
                            ...prev,
                            installmentMode: 'single',
                            installmentsCount: 1
                          }))
                        }
                      >
                        À Vista (1x)
                      </button>
                      <button
                        type="button"
                        className={`btn btn-sm ${
                          txForm.installmentMode === 'installment' ? 'btn-primary' : 'btn-outline'
                        }`}
                        style={{ padding: '7px 6px', fontSize: '12px' }}
                        onClick={() =>
                          setTxForm((prev) => ({
                            ...prev,
                            installmentMode: 'installment',
                            installmentsCount:
                              Number(prev.installmentsCount) > 1 ? prev.installmentsCount : 2
                          }))
                        }
                      >
                        🔄 Parcelado
                      </button>
                      <button
                        type="button"
                        className={`btn btn-sm ${
                          txForm.installmentMode === 'indefinite' ? 'btn-primary' : 'btn-outline'
                        }`}
                        style={{ padding: '7px 6px', fontSize: '12px' }}
                        title="Para contas contínuas sem data final (ex: Plano de Saúde, Condomínio, Internet, Academia)"
                        onClick={() =>
                          setTxForm((prev) => ({
                            ...prev,
                            installmentMode: 'indefinite'
                          }))
                        }
                      >
                        ♾️ Fixa Mensal
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {!txModal.editingId && txForm.installmentMode === 'indefinite' && (
                <div
                  style={{
                    background: 'var(--bg-subtle)',
                    border: '1px solid var(--border-color)',
                    borderRadius: '10px',
                    padding: '8px 12px',
                    marginBottom: '10px',
                    fontSize: '12px',
                    color: 'var(--primary)',
                    fontWeight: 600
                  }}
                >
                  <i className="fa-solid fa-infinity"></i> Gasto recorrente contínuo (sem data para finalizar) — será gerado automaticamente todos os meses por{' '}
                  <strong>{formatCurrency(txForm.amount || 0)}/mês</strong>.
                </div>
              )}

              {!txModal.editingId && txForm.installmentMode === 'installment' && (
                <div
                  style={{
                    background: 'var(--bg-subtle)',
                    border: '1px solid var(--border-color)',
                    borderRadius: '10px',
                    padding: '9px 12px',
                    marginBottom: '10px'
                  }}
                >
                  <div className="flex-between wrap" style={{ gap: '8px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', gap: '4px' }}>
                        <button
                          type="button"
                          className={`btn btn-sm ${
                            txForm.installmentValueMode === 'monthly' ? 'btn-soft' : 'btn-outline'
                          }`}
                          style={{ padding: '4px 8px', fontSize: '11.5px' }}
                          onClick={() =>
                            setTxForm((prev) => ({ ...prev, installmentValueMode: 'monthly' }))
                          }
                        >
                          Valor Mensal
                        </button>
                        <button
                          type="button"
                          className={`btn btn-sm ${
                            txForm.installmentValueMode !== 'monthly' ? 'btn-soft' : 'btn-outline'
                          }`}
                          style={{ padding: '4px 8px', fontSize: '11.5px' }}
                          onClick={() =>
                            setTxForm((prev) => ({ ...prev, installmentValueMode: 'total' }))
                          }
                        >
                          Valor Total
                        </button>
                      </div>
                      <label htmlFor="tx-inst-count" style={{ fontSize: '12px', margin: 0, fontWeight: 600 }}>
                        Meses:
                      </label>
                      <select
                        id="tx-inst-count"
                        value={txForm.installmentsCount || 2}
                        onChange={(e) =>
                          setTxForm((prev) => ({
                            ...prev,
                            installmentsCount: Number(e.target.value)
                          }))
                        }
                        style={{ padding: '4px 8px', fontSize: '12.5px', width: 'auto' }}
                      >
                        {Array.from({ length: 47 }, (_, i) => i + 2).map((n) => (
                          <option key={n} value={n}>
                            {n}x
                          </option>
                        ))}
                      </select>
                    </div>

                    {Number(txForm.amount) > 0 && (
                      <div style={{ fontSize: '12px', color: 'var(--primary)', fontWeight: 600 }}>
                        {(() => {
                          const count = txForm.installmentsCount || 2;
                          const totalCalc =
                            txForm.installmentValueMode === 'monthly'
                              ? Number((Number(txForm.amount) * count).toFixed(2))
                              : Number(txForm.amount);
                          const sched = generateInstallmentSchedule(
                            totalCalc,
                            count,
                            txForm.dueDate
                          );
                          const lastDue = sched[sched.length - 1]?.dueDate;
                          return (
                            <>
                              <i className="fa-solid fa-calendar-check"></i>{' '}
                              {sched.length}x de {formatCurrency(sched[0]?.amount)} (Total:{' '}
                              {formatCurrency(totalCalc)}) · Até{' '}
                              {getMonthLabel((lastDue || '').slice(0, 7))}
                            </>
                          );
                        })()}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* BLOCO UNIFICADO DO CARTÃO OU PAGAMENTO DIRETO */}
              {txForm.paymentMethod === 'Cartão de Crédito' ? (
                <div
                  style={{
                    background: 'var(--bg-subtle)',
                    border: '1px solid var(--border-color)',
                    borderRadius: '12px',
                    padding: '10px 12px',
                    marginBottom: '10px'
                  }}
                >
                  <div className="form-grid-2" style={{ marginBottom: '8px' }}>
                    <div className="form-group" style={{ marginBottom: 0 }}>
                      <label htmlFor="tx-card">Qual Cartão? *</label>
                      <select
                        id="tx-card"
                        value={txForm.cardId}
                        onChange={(e) => onSelectCardInTxModal(e.target.value)}
                      >
                        {state.cards.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} (Fecha dia {c.closingDay})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="form-group" style={{ marginBottom: 0 }}>
                      <label htmlFor="tx-purchase-date">Data da Compra *</label>
                      <input
                        id="tx-purchase-date"
                        type="date"
                        required
                        value={txForm.purchaseDate || txForm.dueDate}
                        onChange={(e) => {
                          const newPurchaseDate = e.target.value;
                          const chosen =
                            state.cards.find((c) => c.id === txForm.cardId) || state.cards[0];
                          const calc = computeCardInvoiceDueDate(newPurchaseDate, chosen);
                          setTxForm((prev) => ({
                            ...prev,
                            purchaseDate: newPurchaseDate,
                            dueDate: calc.dueDate,
                            fundedMonth: calc.purchaseYm
                          }));
                        }}
                      />
                    </div>
                  </div>

                  <div
                    className="flex-between wrap"
                    style={{
                      paddingTop: '8px',
                      borderTop: '1px dashed var(--border-color)',
                      gap: '8px',
                      fontSize: '12px'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <i
                        className="fa-solid fa-calendar-day"
                        style={{ color: selectedCardInModal?.color || 'var(--primary)' }}
                      ></i>
                      <span>
                        Fatura vence em <strong>{formatDateBR(txForm.dueDate)}</strong>
                        {selectedCardInModal &&
                          computeCardInvoiceDueDate(
                            txForm.purchaseDate || txForm.dueDate,
                            selectedCardInModal
                          ).isAfterClosing && (
                            <span style={{ color: 'var(--primary)', fontWeight: 700 }}>
                              {' '}(Mês seguinte · após dia {selectedCardInModal.closingDay})
                            </span>
                          )}
                      </span>
                      <input
                        id="tx-date"
                        type="date"
                        aria-label="Vencimento da Fatura"
                        value={txForm.dueDate}
                        onChange={(e) => setTxForm({ ...txForm, dueDate: e.target.value })}
                        style={{
                          width: '28px',
                          height: '24px',
                          padding: '0 4px',
                          border: 'none',
                          background: 'transparent',
                          cursor: 'pointer'
                        }}
                        title="Ajustar data de vencimento manualmente"
                      />
                    </div>

                    <label className="checkbox-inline" htmlFor="tx-cdi-reserve" style={{ margin: 0 }}>
                      <input
                        id="tx-cdi-reserve"
                        type="checkbox"
                        checked={Boolean(txForm.alreadyFundedInCdi)}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          const pYm = (txForm.purchaseDate || txForm.dueDate || state.selectedMonth).slice(0, 7);
                          setTxForm((prev) => ({
                            ...prev,
                            alreadyFundedInCdi: checked,
                            fundedMonth: checked ? pYm : ''
                          }));
                        }}
                      />
                      <span>
                        <strong>💰 Já guardado no CDI</strong>
                      </span>
                    </label>
                  </div>
                </div>
              ) : (
                <div className="form-grid-3" style={{ marginBottom: '10px' }}>
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label htmlFor="tx-purchase-date-direct">Data do Gasto / Compra *</label>
                    <input
                      id="tx-purchase-date-direct"
                      type="date"
                      required
                      value={txForm.purchaseDate || txForm.dueDate}
                      onChange={(e) => {
                        const nextPurchase = e.target.value;
                        setTxForm((prev) => ({
                          ...prev,
                          purchaseDate: nextPurchase,
                          dueDate:
                            !prev.dueDate || prev.dueDate === prev.purchaseDate
                              ? nextPurchase
                              : prev.dueDate
                        }));
                      }}
                    />
                  </div>
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label htmlFor="tx-date">Vencimento / Pagamento *</label>
                    <input
                      id="tx-date"
                      type="date"
                      required
                      value={txForm.dueDate}
                      onChange={(e) => setTxForm({ ...txForm, dueDate: e.target.value })}
                    />
                  </div>
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label htmlFor="tx-paidby-direct">Quem Pagou? *</label>
                    <select
                      id="tx-paidby-direct"
                      value={txForm.paidBy}
                      onChange={(e) => setTxForm({ ...txForm, paidBy: e.target.value })}
                    >
                      <option value="partner1">{state.couple.partner1Name}</option>
                      <option value="partner2">{state.couple.partner2Name}</option>
                    </select>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="form-group" style={{ marginBottom: '10px' }}>
              <label htmlFor="tx-date">Data do Recebimento *</label>
              <input
                id="tx-date"
                type="date"
                required
                value={txForm.dueDate}
                onChange={(e) => setTxForm({ ...txForm, dueDate: e.target.value })}
              />
            </div>
          )}

          {/* CATEGORIA, DIVISÃO E SITUAÇÃO */}
          {quickCatEditor && txForm.type === 'expense' && (
            <div
              style={{
                background: 'var(--bg-subtle)',
                border: '1px solid var(--primary)',
                borderRadius: '10px',
                padding: '8px 10px',
                marginBottom: '10px',
                display: 'flex',
                gap: '8px',
                alignItems: 'center',
                flexWrap: 'wrap'
              }}
            >
              <input
                id="quick-cat-name"
                type="text"
                aria-label="Nome da categoria"
                placeholder="Nome da categoria (ex: Pets, Academia...)"
                value={quickCatEditor.name}
                onChange={(e) =>
                  setQuickCatEditor({ ...quickCatEditor, name: e.target.value })
                }
                style={{ flex: 1, minWidth: '160px', padding: '5px 8px', fontSize: '12.5px' }}
              />
              <input
                id="quick-cat-color"
                type="color"
                aria-label="Cor da categoria"
                value={quickCatEditor.color || '#3b82f6'}
                onChange={(e) =>
                  setQuickCatEditor({ ...quickCatEditor, color: e.target.value })
                }
                style={{ width: '36px', height: '32px', padding: '2px' }}
              />
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => {
                  if (!quickCatEditor.name.trim()) return;
                  onSaveCategory(quickCatEditor);
                  setQuickCatEditor(null);
                }}
              >
                Salvar Categoria
              </button>
              <button
                type="button"
                className="btn btn-sm btn-outline"
                onClick={() => setQuickCatEditor(null)}
              >
                Cancelar
              </button>
            </div>
          )}

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1.35fr 1.15fr 0.9fr',
              gap: '12px'
            }}
          >
            <div className="form-group" style={{ marginBottom: 0 }}>
              <div className="flex-between" style={{ marginBottom: '4px', gap: '4px' }}>
                <label htmlFor="tx-cat" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '5px' }}>
                  <span>Categoria</span>
                  {autoSuggestedInfo && (
                    <span
                      className="auto-cat-pill"
                      title={
                        autoSuggestedInfo.source === 'history'
                          ? `Aprendido do seu histórico ("${autoSuggestedInfo.matchedTitle}")`
                          : 'Categoria sugerida automaticamente pela descrição'
                      }
                    >
                      ✨ {autoSuggestedInfo.source === 'history' ? 'Histórico' : 'Auto'}
                    </span>
                  )}
                </label>
                {txForm.type === 'expense' && (
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <button
                      type="button"
                      className="btn-link"
                      style={{ fontSize: '11px' }}
                      onClick={() =>
                        setQuickCatEditor({
                          id: '',
                          name: '',
                          icon: 'fa-tags',
                          color: '#3b82f6',
                          isNew: true
                        })
                      }
                    >
                      + Nova
                    </button>
                    <button
                      type="button"
                      className="btn-link"
                      style={{ fontSize: '11px' }}
                      onClick={() => {
                        const curr = activeCategories.find((c) => c.id === txForm.category);
                        if (curr) setQuickCatEditor({ ...curr, isNew: false });
                      }}
                    >
                      ✏️ Editar
                    </button>
                  </div>
                )}
              </div>
              <select
                id="tx-cat"
                value={txForm.category}
                onChange={(e) => {
                  setCategoryManuallyChanged(true);
                  setAutoSuggestedInfo(null);
                  setTxForm({ ...txForm, category: e.target.value });
                }}
              >
                {(txForm.type === 'income' ? INCOME_CATEGORIES : activeCategories).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-group" style={{ marginBottom: 0 }}>
              <label htmlFor="tx-owner">
                {txForm.type === 'income' ? 'Quem recebeu?' : 'Divisão'}
              </label>
              <select
                id="tx-owner"
                value={txForm.owner}
                onChange={(e) => setTxForm({ ...txForm, owner: e.target.value })}
              >
                {txForm.type !== 'income' && (
                  <option value="joint">🏠 Casal (Conjunto)</option>
                )}
                <option value="partner1">👤 {state.couple.partner1Name}</option>
                <option value="partner2">👤 {state.couple.partner2Name}</option>
              </select>
            </div>

            <div className="form-group" style={{ marginBottom: 0 }}>
              <label htmlFor="tx-status">Situação</label>
              <select
                id="tx-status"
                value={txForm.status}
                onChange={(e) => setTxForm({ ...txForm, status: e.target.value })}
              >
                <option value="pending">
                  {txForm.type === 'income'
                    ? '⏳ A Receber'
                    : txForm.paymentMethod === 'Cartão de Crédito'
                    ? '💳 Na Fatura'
                    : '⏳ Pendente'}
                </option>
                <option value="paid">
                  {txForm.type === 'income' ? '✅ Recebido' : '✅ Quitado'}
                </option>
              </select>
            </div>
          </div>

          {txModal.editingId && txModal.commitmentId && (
            <div className="form-group" style={{ marginTop: '10px' }}>
              <label className="checkbox-label" htmlFor="tx-propagate-comm">
                <input
                  id="tx-propagate-comm"
                  type="checkbox"
                  checked={Boolean(txForm.propagateToPendingInstallments)}
                  onChange={(e) =>
                    setTxForm({
                      ...txForm,
                      propagateToPendingInstallments: e.target.checked
                    })
                  }
                />
                <span>
                  Propagar descrição, categoria, cartão e divisão para as demais parcelas
                  pendentes deste parcelamento
                </span>
              </label>
            </div>
          )}

          <div className="modal-footer">
            <button type="button" className="btn btn-outline" onClick={closeTxModal}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-primary">
              <i className="fa-solid fa-check"></i>{' '}
              {txModal.editingId ? 'Salvar Alterações' : 'Salvar Gasto'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
