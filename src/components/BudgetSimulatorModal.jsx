import React, { useState, useMemo, useEffect } from 'react';
import {
  formatCurrency,
  formatDateBR,
  getCategories,
  computeCardInvoiceDueDate,
  simulatePurchaseImpact
} from '../utils/formatters';
import { suggestCategorySmart } from '../utils/statementParser';
import CurrencyInput from './CurrencyInput';

export default function BudgetSimulatorModal({
  state,
  onConfirmPurchase,
  onClose
}) {
  const { cards = [], couple, selectedMonth = '2026-11', transactions = [] } = state;
  const categories = getCategories(state);
  const defaultCard = cards[0] || null;

  const defaultPurchaseDate = useMemo(() => {
    const now = new Date();
    const todayYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    if (selectedMonth === todayYm) {
      return `${todayYm}-${String(now.getDate()).padStart(2, '0')}`;
    }
    return `${selectedMonth}-10`;
  }, [selectedMonth]);

  const initialForm = {
    title: '',
    category: categories[0]?.id || 'eletro',
    categoryManuallySet: false,
    amount: '',
    valueMode: 'total', // 'total' | 'monthly'
    installmentsCount: 6,
    hasDownPayment: false,
    downPayment: '',
    downPaymentMethod: 'PIX',
    paymentMethod: defaultCard ? 'Cartão de Crédito' : 'PIX',
    cardId: defaultCard?.id || '',
    purchaseDate: defaultPurchaseDate,
    owner: 'joint',
    paidBy: defaultCard?.owner === 'partner2' ? 'partner2' : 'partner1'
  };

  const [form, setForm] = useState(initialForm);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const selectedCard = useMemo(
    () => cards.find((c) => c.id === form.cardId) || defaultCard,
    [cards, form.cardId, defaultCard]
  );

  const computedFirstDueDate = useMemo(() => {
    if (form.paymentMethod === 'Cartão de Crédito' && selectedCard) {
      return computeCardInvoiceDueDate(form.purchaseDate, selectedCard).dueDate;
    }
    return form.purchaseDate;
  }, [form.paymentMethod, form.purchaseDate, selectedCard]);

  const simulation = useMemo(
    () =>
      simulatePurchaseImpact(state, {
        ...form,
        firstDueDate: computedFirstDueDate
      }),
    [state, form, computedFirstDueDate]
  );

  const handleTitleChange = (val) => {
    setForm((prev) => {
      let nextCat = prev.category;
      if (!prev.categoryManuallySet && val.trim().length >= 3) {
        const smart = suggestCategorySmart(val, transactions, 'expense');
        if (smart.source !== 'fallback' && categories.some((c) => c.id === smart.category)) {
          nextCat = smart.category;
        }
      }
      return {
        ...prev,
        title: val,
        category: nextCat
      };
    });
  };

  const handleToggleDownPayment = (checked) => {
    // Regra de Ouro #1: Proibição de Entrada Órfã — zerar imediatamente ao desmarcar
    setForm((prev) => ({
      ...prev,
      hasDownPayment: checked,
      downPayment: checked ? prev.downPayment : ''
    }));
  };

  const handleConvertPurchase = () => {
    if (simulation.totalAmount <= 0 || !onConfirmPurchase) return;
    const cleanTitle = (form.title || '').trim() || 'Nova Compra Planejada';

    onConfirmPurchase({
      title: cleanTitle,
      category: form.category,
      owner: form.owner,
      paidBy:
        form.paymentMethod === 'Cartão de Crédito' && selectedCard
          ? selectedCard.owner === 'partner2'
            ? 'partner2'
            : 'partner1'
          : form.paidBy,
      paymentMethod: form.paymentMethod,
      cardId: form.paymentMethod === 'Cartão de Crédito' ? form.cardId : '',
      purchaseDate: form.purchaseDate,
      firstDueDate: simulation.firstDueDate,
      endDate: simulation.endDate,
      totalAmount: simulation.totalAmount,
      downPayment: simulation.effectiveDownPayment,
      downPaymentMethod: form.downPaymentMethod,
      installmentsCount: simulation.installmentsCount,
      schedule: simulation.schedule
    });

    setForm(initialForm);
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-box lg"
        style={{ maxWidth: '820px', width: '96%' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h3>
            <i className="fa-solid fa-calculator text-emerald"></i> Simulador &quot;Cabe no Orçamento?&quot;
          </h3>
          <button
            type="button"
            className="close-btn"
            aria-label="Fechar simulador"
            onClick={onClose}
          >
            <i className="fa-solid fa-xmark"></i>
          </button>
        </div>

        <div className="modal-body">
          <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '12px' }}>
            Teste o impacto de uma compra à vista ou parcelada no <strong>Saldo Livre</strong> dos próximos meses e no{' '}
            <strong>Limite Disponível do Cartão</strong> antes de bater o martelo!
          </p>

          <div className="form-grid-3" style={{ marginBottom: '10px' }}>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label htmlFor="sim-title">O que vocês pensam em comprar?</label>
              <input
                id="sim-title"
                type="text"
                placeholder="Ex: Ar-Condicionado, Sofá, Viagem..."
                value={form.title}
                onChange={(e) => handleTitleChange(e.target.value)}
              />
            </div>

            <div className="form-group" style={{ marginBottom: 0 }}>
              <label htmlFor="sim-value-mode">Tipo de Valor Informado</label>
              <select
                id="sim-value-mode"
                value={form.valueMode}
                onChange={(e) => setForm((prev) => ({ ...prev, valueMode: e.target.value }))}
              >
                <option value="total">Valor Total da Compra</option>
                <option value="monthly">Valor de Cada Parcela</option>
              </select>
            </div>

            <div className="form-group" style={{ marginBottom: 0 }}>
              <label htmlFor="sim-amount">
                {form.valueMode === 'monthly' ? 'Valor da Parcela (R$) *' : 'Valor Total (R$) *'}
              </label>
              <CurrencyInput
                id="sim-amount"
                placeholder="0,00"
                value={form.amount}
                onChange={(e) => setForm((prev) => ({ ...prev, amount: e.target.value }))}
                style={{ fontWeight: 700, color: 'var(--primary)' }}
              />
            </div>
          </div>

          <div className="form-grid-4" style={{ marginBottom: '10px' }}>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label htmlFor="sim-installments">Nº de Parcelas</label>
              <select
                id="sim-installments"
                value={form.installmentsCount}
                onChange={(e) => {
                  const nextCount = Number(e.target.value);
                  setForm((prev) => ({
                    ...prev,
                    installmentsCount: nextCount,
                    ...(nextCount <= 1 ? { hasDownPayment: false, downPayment: '' } : {})
                  }));
                }}
              >
                <option value={1}>À vista (1x)</option>
                {Array.from({ length: 47 }, (_, idx) => idx + 2).map((n) => (
                  <option key={n} value={n}>
                    {n}x sem juros
                  </option>
                ))}
              </select>
            </div>

            <div className="form-group" style={{ marginBottom: 0 }}>
              <label htmlFor="sim-method">Meio de Pagamento</label>
              <select
                id="sim-method"
                value={form.paymentMethod}
                onChange={(e) => setForm((prev) => ({ ...prev, paymentMethod: e.target.value }))}
              >
                <option value="Cartão de Crédito">💳 Cartão de Crédito</option>
                <option value="PIX">💠 PIX</option>
                <option value="Boleto">📄 Boleto</option>
              </select>
            </div>

            {form.paymentMethod === 'Cartão de Crédito' && cards.length > 0 ? (
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label htmlFor="sim-card">Cartão Escolhido</label>
                <select
                  id="sim-card"
                  value={form.cardId}
                  onChange={(e) => setForm((prev) => ({ ...prev, cardId: e.target.value }))}
                >
                  {cards.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label htmlFor="sim-cat">Categoria</label>
                <select
                  id="sim-cat"
                  value={form.category}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      category: e.target.value,
                      categoryManuallySet: true
                    }))
                  }
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="form-group" style={{ marginBottom: 0 }}>
              <label htmlFor="sim-date">Data Prevista da Compra</label>
              <input
                id="sim-date"
                type="date"
                value={form.purchaseDate}
                onChange={(e) => setForm((prev) => ({ ...prev, purchaseDate: e.target.value }))}
              />
            </div>
          </div>

          {form.installmentsCount > 1 && (
            <div
              style={{
                padding: '8px 12px',
                borderRadius: '10px',
                background: 'var(--bg-subtle)',
                border: '1px solid var(--border-color)',
                marginBottom: '12px'
              }}
            >
              <div className="flex-between wrap" style={{ gap: '12px' }}>
                <label className="checkbox-inline" htmlFor="sim-has-down" style={{ margin: 0 }}>
                  <input
                    id="sim-has-down"
                    type="checkbox"
                    checked={form.hasDownPayment}
                    onChange={(e) => handleToggleDownPayment(e.target.checked)}
                  />
                  <span>Possui valor de entrada inicial (PIX / à vista)?</span>
                </label>

                {form.hasDownPayment && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <label htmlFor="sim-down-val" style={{ margin: 0, fontSize: '12px', fontWeight: 600 }}>
                      Entrada (R$):
                    </label>
                    <div style={{ width: '140px' }}>
                      <CurrencyInput
                        id="sim-down-val"
                        placeholder="0,00"
                        value={form.downPayment}
                        onChange={(e) =>
                          setForm((prev) => ({ ...prev, downPayment: e.target.value }))
                        }
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* RESULTADO DA SIMULAÇÃO EM TEMPO REAL */}
          {simulation.totalAmount > 0 ? (
            <>
              <div className={`simulator-verdict-banner ${simulation.verdict}`}>
                <div className="sim-verdict-icon">
                  <i
                    className={`fa-solid ${
                      simulation.verdict === 'comfortable'
                        ? 'fa-circle-check'
                        : simulation.verdict === 'tight'
                        ? 'fa-triangle-exclamation'
                        : 'fa-circle-exclamation'
                    }`}
                  ></i>
                </div>
                <div style={{ flex: 1 }}>
                  <strong>
                    {simulation.verdict === 'comfortable'
                      ? `✅ Cabe com folga no orçamento de ${couple.partner1Name} & ${couple.partner2Name}!`
                      : simulation.verdict === 'tight'
                      ? `⚠️ Cabe no mês, mas reduz a meta de poupança (${formatCurrency(
                          simulation.savingsTarget
                        )}) em ${simulation.tightMonthsCount} mês(es).`
                      : simulation.cardImpact?.exceedsLimit
                      ? `🚨 Atenção: o valor parcelado ultrapassa o limite disponível no ${simulation.cardImpact.cardName}!`
                      : `🚨 Atenção: esta compra deixaria o saldo livre negativo em ${simulation.negativeMonthsCount} mês(es).`}
                  </strong>
                  <div style={{ fontSize: '12.5px', marginTop: '2px' }}>
                    Total: <strong>{formatCurrency(simulation.totalAmount)}</strong>
                    {simulation.effectiveDownPayment > 0 && (
                      <> · Entrada: <strong>{formatCurrency(simulation.effectiveDownPayment)}</strong></>
                    )}
                    {' '}· {simulation.installmentsCount}x de{' '}
                    <strong>{formatCurrency(simulation.monthlyInstallment)}</strong> (1º vencimento em{' '}
                    <strong>{formatDateBR(simulation.firstDueDate)}</strong> até{' '}
                    <strong>{formatDateBR(simulation.endDate)}</strong>)
                  </div>
                </div>
              </div>

              {simulation.cardImpact && (
                <div className="sim-card-limit-strip">
                  <div>
                    <small>Cartão Selecionado</small>
                    <strong>{simulation.cardImpact.cardName}</strong>
                  </div>
                  <div>
                    <small>Limite Livre Hoje</small>
                    <strong className="text-emerald">
                      {formatCurrency(simulation.cardImpact.currentAvailableLimit)}
                    </strong>
                  </div>
                  <div>
                    <small>Limite Livre Após a Compra</small>
                    <strong
                      className={
                        simulation.cardImpact.exceedsLimit ? 'text-danger' : 'text-emerald'
                      }
                    >
                      {simulation.cardImpact.exceedsLimit
                        ? `Faltam ${formatCurrency(
                            Math.abs(simulation.cardImpact.rawAfterAvailableLimit)
                          )}`
                        : formatCurrency(simulation.cardImpact.afterAvailableLimit)}
                    </strong>
                  </div>
                </div>
              )}

              <div className="table-responsive" style={{ maxHeight: '230px', overflowY: 'auto', marginTop: '10px' }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Mês Afetado</th>
                      <th className="text-right">Saldo Livre Atual</th>
                      <th className="text-right">Impacto da Compra</th>
                      <th className="text-right">Novo Saldo Livre</th>
                      <th className="text-center">Diagnóstico</th>
                    </tr>
                  </thead>
                  <tbody>
                    {simulation.monthlyProjections.map((row) => (
                      <tr key={row.ym}>
                        <td>
                          <strong>{row.monthLabel}</strong>
                        </td>
                        <td className="text-right font-mono-val">
                          {formatCurrency(row.currentFreeBalance)}
                        </td>
                        <td className="text-right font-mono-val text-rose">
                          - {formatCurrency(row.addedExpense)}
                        </td>
                        <td className="text-right font-mono-val">
                          <strong className={row.isNegative ? 'text-danger' : 'text-emerald'}>
                            {formatCurrency(row.afterFreeBalance)}
                          </strong>
                        </td>
                        <td className="text-center">
                          {row.isNegative ? (
                            <span className="import-tag danger">Negativo</span>
                          ) : row.belowSavingsTarget ? (
                            <span className="import-tag warning">Abaixo da meta</span>
                          ) : (
                            <span className="badge-pill badge-emerald">Saudável</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <div
              style={{
                padding: '22px',
                textAlign: 'center',
                borderRadius: '12px',
                background: 'var(--bg-subtle)',
                border: '1px dashed var(--border-color)',
                color: 'var(--text-muted)'
              }}
            >
              <i className="fa-solid fa-wand-magic-sparkles" style={{ fontSize: '20px', marginBottom: '6px', color: 'var(--primary)' }}></i>
              <p style={{ margin: 0, fontSize: '13px' }}>
                Digite um valor acima para ver na hora como ficam os próximos meses do casal!
              </p>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-outline" onClick={onClose}>
            Fechar Simulação
          </button>
          {onConfirmPurchase && (
            <button
              type="button"
              className="btn btn-primary"
              disabled={simulation.totalAmount <= 0}
              onClick={handleConvertPurchase}
            >
              <i className="fa-solid fa-cart-plus"></i> Transformar em Compra Real
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
