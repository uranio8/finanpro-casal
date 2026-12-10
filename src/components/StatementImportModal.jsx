import React, { useState, useMemo, useEffect } from 'react';
import { CATEGORIES, INCOME_CATEGORIES } from '../data/initialState';
import {
  formatCurrency,
  formatDateBR,
  buildSafeDueDate,
  computeCardInvoiceDueDate,
  addMonthsToDate
} from '../utils/formatters';
import {
  parseStatementText,
  detectStatementDuplicates
} from '../utils/statementParser';

export default function StatementImportModal({
  cards = [],
  categories = CATEGORIES,
  couple,
  selectedMonth = '2026-11',
  existingTransactions = [],
  onImportTransactions,
  onClose
}) {
  const [rawParsedItems, setRawParsedItems] = useState([]);
  const [fileName, setFileName] = useState('');
  const [paymentMethod, setPaymentMethod] = useState(
    cards.length > 0 ? 'Cartão de Crédito' : 'PIX'
  );
  const [cardId, setCardId] = useState(cards[0]?.id || '');
  const [dueDateMode, setDueDateMode] = useState(
    cards.length > 0 ? 'invoice_month' : 'file_date'
  ); // 'invoice_month' | 'closing_auto' | 'file_date'
  const [invoiceMonth, setInvoiceMonth] = useState(selectedMonth || '2026-11');
  const [owner, setOwner] = useState('joint');
  const [status, setStatus] = useState('pending');

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const activeCard = useMemo(
    () => cards.find((c) => c.id === cardId) || cards[0] || null,
    [cards, cardId]
  );

  const computeEffectiveDueDate = (purchaseDate) => {
    if (paymentMethod !== 'Cartão de Crédito' || !activeCard) {
      return purchaseDate;
    }
    if (dueDateMode === 'invoice_month') {
      return buildSafeDueDate(invoiceMonth || selectedMonth, activeCard.dueDay || 15);
    }
    if (dueDateMode === 'closing_auto') {
      return computeCardInvoiceDueDate(purchaseDate, activeCard).dueDate;
    }
    return purchaseDate;
  };

  // Recalcula vencimentos e duplicatas caso o usuário troque o cartão ou modo de vencimento
  const items = useMemo(() => {
    if (rawParsedItems.length === 0) return [];
    const withEffectiveDates = rawParsedItems.map((it) => ({
      ...it,
      dueDate: computeEffectiveDueDate(it.purchaseDate || it.dueDate)
    }));
    const checked = detectStatementDuplicates(withEffectiveDates, existingTransactions);
    return checked.map((it, idx) => {
      const raw = rawParsedItems[idx];
      // Respeita seleção manual feita pelo usuário após o carregamento
      if (raw && typeof raw.manualSelected === 'boolean') {
        return { ...it, selected: raw.manualSelected };
      }
      return it;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rawParsedItems, paymentMethod, cardId, dueDateMode, invoiceMonth, existingTransactions]);

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    const text = await file.text();
    const parsed = parseStatementText(text, file.name, { existingTransactions });
    setRawParsedItems(parsed);
  };

  const toggleSelect = (tempId) => {
    const current = items.find((i) => i.tempId === tempId);
    const nextSel = current ? !current.selected : true;
    setRawParsedItems((prev) =>
      prev.map((it) =>
        it.tempId === tempId ? { ...it, manualSelected: nextSel, selected: nextSel } : it
      )
    );
  };

  const toggleFutureInstallments = (tempId) => {
    setRawParsedItems((prev) =>
      prev.map((it) =>
        it.tempId === tempId
          ? { ...it, generateFutureInstallments: !it.generateFutureInstallments }
          : it
      )
    );
  };

  const updateCategory = (tempId, category) => {
    setRawParsedItems((prev) =>
      prev.map((it) => (it.tempId === tempId ? { ...it, category } : it))
    );
  };

  const selectedItems = items.filter((it) => it.selected);
  const duplicatesCount = items.filter((it) => it.isDuplicate).length;
  const billPaymentsCount = items.filter((it) => it.isBillPayment).length;
  const installmentsDetectedCount = items.filter((it) => Boolean(it.installmentInfo)).length;

  const totalSelectedExpense = selectedItems
    .filter((it) => it.type === 'expense')
    .reduce((acc, it) => acc + Number(it.amount || 0), 0);

  const handleConfirmImport = () => {
    if (selectedItems.length === 0) return;
    const nowIso = new Date().toISOString();
    const baseTs = Date.now();
    const effectiveCardId = paymentMethod === 'Cartão de Crédito' ? cardId : '';
    const resolvedPaidBy =
      paymentMethod === 'Cartão de Crédito' && activeCard
        ? activeCard.owner === 'partner2'
          ? 'partner2'
          : 'partner1'
        : owner === 'partner2'
        ? 'partner2'
        : 'partner1';

    const generatedTransactions = [];
    const generatedCommitments = [];

    selectedItems.forEach((it, idx) => {
      const inst = it.installmentInfo;
      const shouldCreateCommitment =
        it.type === 'expense' &&
        inst &&
        it.generateFutureInstallments &&
        inst.remainingCount > 0;

      if (shouldCreateCommitment) {
        const commId = `comm-imp-${baseTs}-${idx}`;
        const currentNum = inst.installmentNumber;
        const totalCount = inst.totalInstallments;
        const cleanTitle = inst.cleanTitle || it.title;
        const countToGenerate = totalCount - currentNum + 1; // parcela atual + futuras

        const commTxs = [];
        for (let offset = 0; offset < countToGenerate; offset++) {
          const num = currentNum + offset;
          const due = addMonthsToDate(it.dueDate, offset);
          const isCurrent = offset === 0;
          const txStatus = isCurrent ? status : 'pending';
          commTxs.push({
            id: `tx-${commId}-${num}`,
            commitmentId: commId,
            title: cleanTitle,
            type: 'expense',
            category: it.category,
            amount: Number(it.amount.toFixed(2)),
            purchaseDate: it.purchaseDate || it.dueDate,
            dueDate: due,
            paidDate: txStatus === 'paid' ? due : '',
            status: txStatus,
            owner,
            paidBy: resolvedPaidBy,
            paymentMethod,
            cardId: effectiveCardId,
            installmentNumber: num,
            totalInstallments: totalCount,
            updatedAt: nowIso
          });
        }

        const commTotalAmount = Number(
          commTxs.reduce((acc, t) => acc + Number(t.amount || 0), 0).toFixed(2)
        );
        const endDate = commTxs[commTxs.length - 1]?.dueDate || it.dueDate;

        generatedCommitments.push({
          id: commId,
          title: cleanTitle,
          type: 'installment',
          category: it.category,
          totalAmount: commTotalAmount,
          downPayment: 0,
          installmentsCount: countToGenerate,
          monthlyAmount: Number(it.amount.toFixed(2)),
          purchaseDate: it.purchaseDate || it.dueDate,
          startDate: it.dueDate,
          endDate,
          dueDay: Number((it.dueDate || '').split('-')[2]) || activeCard?.dueDay || 15,
          owner,
          paidBy: resolvedPaidBy,
          paymentMethod,
          cardId: effectiveCardId,
          active: true,
          notes: `Importado via extrato (a partir da parcela ${currentNum}/${totalCount}).`,
          updatedAt: nowIso
        });

        generatedTransactions.push(...commTxs);
      } else {
        generatedTransactions.push({
          id: `tx-imp-${baseTs}-${idx}`,
          title: inst ? inst.cleanTitle : it.title,
          type: it.type,
          category: it.category,
          amount: Number(it.amount.toFixed(2)),
          purchaseDate: it.purchaseDate || it.dueDate,
          dueDate: it.dueDate,
          paidDate: status === 'paid' ? it.dueDate : '',
          status,
          owner,
          paidBy: resolvedPaidBy,
          paymentMethod,
          cardId: effectiveCardId,
          ...(inst
            ? {
                installmentNumber: inst.installmentNumber,
                totalInstallments: inst.totalInstallments
              }
            : {}),
          updatedAt: nowIso
        });
      }
    });

    onImportTransactions(generatedTransactions, generatedCommitments);
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card modal-lg"
        style={{ maxWidth: '920px', width: '96%' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h3>
            <i className="fa-solid fa-file-import text-emerald"></i> Importação Inteligente de Fatura / Extrato (CSV ou OFX)
          </h3>
          <button type="button" className="close-btn" onClick={onClose} aria-label="Fechar modal de importação">
            <i className="fa-solid fa-xmark"></i>
          </button>
        </div>

        <div className="modal-body">
          <div className="form-group" style={{ marginBottom: '12px' }}>
            <label htmlFor="stmt-file-input">
              Selecione o arquivo <code>.csv</code> (Nubank, Inter, Itaú, C6, Bradesco) ou <code>.ofx</code>
            </label>
            <input
              id="stmt-file-input"
              type="file"
              accept=".csv,.ofx,.txt"
              onChange={handleFileChange}
            />
          </div>

          <div className="form-grid-3" style={{ marginBottom: '12px' }}>
            <div className="form-group">
              <label htmlFor="stmt-method">Meio de Pagamento</label>
              <select
                id="stmt-method"
                value={paymentMethod}
                onChange={(e) => {
                  const nextMethod = e.target.value;
                  setPaymentMethod(nextMethod);
                  if (nextMethod !== 'Cartão de Crédito') {
                    setDueDateMode('file_date');
                  } else if (dueDateMode === 'file_date') {
                    setDueDateMode('invoice_month');
                  }
                }}
              >
                <option value="Cartão de Crédito">Cartão de Crédito</option>
                <option value="PIX">PIX / Débito</option>
                <option value="Dinheiro">Dinheiro</option>
              </select>
            </div>

            {paymentMethod === 'Cartão de Crédito' && cards.length > 0 && (
              <div className="form-group">
                <label htmlFor="stmt-card">Cartão da Fatura</label>
                <select
                  id="stmt-card"
                  value={cardId}
                  onChange={(e) => setCardId(e.target.value)}
                >
                  {cards.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} (Fecha {c.closingDay} · Vence {c.dueDay})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="form-group">
              <label htmlFor="stmt-owner">Divisão Padrão</label>
              <select
                id="stmt-owner"
                value={owner}
                onChange={(e) => setOwner(e.target.value)}
              >
                <option value="joint">🏠 Casal (Conjunto)</option>
                <option value="partner1">👤 {couple?.partner1Name || 'Parceiro 1'}</option>
                <option value="partner2">👤 {couple?.partner2Name || 'Parceiro 2'}</option>
              </select>
            </div>
          </div>

          {/* CONTROLE INTELIGENTE DE DATA DE VENCIMENTO DA FATURA vs. DATA DA COMPRA */}
          <div
            className="form-grid-3"
            style={{
              marginBottom: '12px',
              padding: '10px 12px',
              borderRadius: '10px',
              background: 'var(--bg-subtle)',
              border: '1px solid var(--border-color)'
            }}
          >
            {paymentMethod === 'Cartão de Crédito' && activeCard ? (
              <>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label htmlFor="stmt-due-mode">Regra de Vencimento da Fatura</label>
                  <select
                    id="stmt-due-mode"
                    value={dueDateMode}
                    onChange={(e) => setDueDateMode(e.target.value)}
                  >
                    <option value="invoice_month">
                      Fatura de um mês específico (dia {activeCard.dueDay})
                    </option>
                    <option value="closing_auto">
                      Calcular pelo fechamento (dia {activeCard.closingDay})
                    </option>
                    <option value="file_date">Usar a mesma data do arquivo</option>
                  </select>
                </div>

                {dueDateMode === 'invoice_month' && (
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label htmlFor="stmt-invoice-ym">Mês de Vencimento da Fatura</label>
                    <input
                      id="stmt-invoice-ym"
                      type="month"
                      value={invoiceMonth}
                      onChange={(e) => setInvoiceMonth(e.target.value)}
                    />
                  </div>
                )}
              </>
            ) : null}

            <div className="form-group" style={{ marginBottom: 0 }}>
              <label htmlFor="stmt-status">Situação Inicial</label>
              <select
                id="stmt-status"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              >
                <option value="pending">⏳ Pendente / Na Fatura</option>
                <option value="paid">✅ Pago / Já Quitado</option>
              </select>
            </div>
          </div>

          {items.length > 0 && (
            <div className="import-diagnostics-bar">
              <span className="badge-pill badge-emerald">
                <i className="fa-solid fa-check"></i> {selectedItems.length} selecionado(s) ({formatCurrency(totalSelectedExpense)})
              </span>
              {duplicatesCount > 0 && (
                <span className="import-tag warning" title="Desmarcados automaticamente para evitar lançamentos duplicados">
                  <i className="fa-solid fa-clone"></i> {duplicatesCount} já lançado(s) no app
                </span>
              )}
              {billPaymentsCount > 0 && (
                <span className="import-tag muted" title="Pagamentos da própria fatura ignorados para não inflar receitas">
                  <i className="fa-solid fa-filter"></i> {billPaymentsCount} pagto(s) de fatura ignorado(s)
                </span>
              )}
              {installmentsDetectedCount > 0 && (
                <span className="import-tag info">
                  <i className="fa-solid fa-rotate"></i> {installmentsDetectedCount} compra(s) parcelada(s) detectada(s)
                </span>
              )}
            </div>
          )}

          {fileName && items.length === 0 && (
            <p style={{ color: 'var(--text-muted)', fontSize: '13px', marginTop: '8px' }}>
              Nenhum lançamento reconhecido em &quot;{fileName}&quot;. Verifique se o arquivo possui colunas Data, Descrição e Valor.
            </p>
          )}

          {items.length > 0 && (
            <div className="table-responsive" style={{ maxHeight: '320px', overflowY: 'auto' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Usar</th>
                    <th>Compra</th>
                    <th>Vencimento</th>
                    <th>Estabelecimento / Alertas</th>
                    <th>Categoria (Sugerida)</th>
                    <th className="text-right">Valor</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((it) => {
                    const catOptions = it.type === 'income' ? INCOME_CATEGORIES : categories;
                    return (
                      <tr
                        key={it.tempId}
                        style={{
                          opacity: it.selected ? 1 : 0.58
                        }}
                      >
                        <td>
                          <input
                            id={`imp-sel-${it.tempId}`}
                            type="checkbox"
                            checked={it.selected}
                            aria-label={`Selecionar ${it.title}`}
                            onChange={() => toggleSelect(it.tempId)}
                          />
                        </td>
                        <td className="font-mono-val" style={{ whiteSpace: 'nowrap', fontSize: '12px' }}>
                          {formatDateBR(it.purchaseDate)}
                        </td>
                        <td className="font-mono-val" style={{ whiteSpace: 'nowrap', fontSize: '12px', color: 'var(--primary)', fontWeight: 600 }}>
                          {formatDateBR(it.dueDate)}
                        </td>
                        <td>
                          <div style={{ fontWeight: 600 }}>{it.title}</div>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '3px' }}>
                            {it.isBillPayment && (
                              <span className="import-tag muted">
                                Pagto de fatura (ignorado)
                              </span>
                            )}
                            {it.isDuplicate && (
                              <span className="import-tag warning" title={`Similar a: ${it.duplicateOfTitle}`}>
                                ⚠️ Já lançado ({it.duplicateOfTitle})
                              </span>
                            )}
                            {it.installmentInfo && (
                              <span className="import-tag info">
                                🔄 Parc. {it.installmentInfo.installmentNumber}/{it.installmentInfo.totalInstallments}
                              </span>
                            )}
                            {it.selected &&
                              it.installmentInfo &&
                              it.installmentInfo.remainingCount > 0 && (
                                <label
                                  htmlFor={`imp-fut-${it.tempId}`}
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '4px',
                                    fontSize: '11px',
                                    color: 'var(--primary)',
                                    cursor: 'pointer',
                                    fontWeight: 600
                                  }}
                                >
                                  <input
                                    id={`imp-fut-${it.tempId}`}
                                    type="checkbox"
                                    checked={Boolean(it.generateFutureInstallments)}
                                    onChange={() => toggleFutureInstallments(it.tempId)}
                                  />
                                  Gerar +{it.installmentInfo.remainingCount} parc. futuras
                                </label>
                              )}
                          </div>
                        </td>
                        <td>
                          <select
                            id={`imp-cat-${it.tempId}`}
                            value={it.category}
                            aria-label={`Categoria de ${it.title}`}
                            onChange={(e) => updateCategory(it.tempId, e.target.value)}
                          >
                            {catOptions.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="text-right font-mono-val" style={{ whiteSpace: 'nowrap' }}>
                          <strong className={it.type === 'income' ? 'text-emerald' : 'text-rose'}>
                            {it.type === 'income' ? '+' : '-'} {formatCurrency(it.amount)}
                          </strong>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-outline" onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={selectedItems.length === 0}
            onClick={handleConfirmImport}
          >
            <i className="fa-solid fa-check"></i> Importar {selectedItems.length} item(ns)
          </button>
        </div>
      </div>
    </div>
  );
}
