import React, { useState, useMemo, useEffect, Suspense, lazy } from 'react';
import { INCOME_CATEGORIES } from '../data/initialState';
import {
  formatCurrency,
  formatDateBR,
  getMonthLabel,
  getCategories
} from '../utils/formatters';

const StatementImportModal = lazy(() => import('./StatementImportModal'));

export default function TransactionsView({
  state,
  onOpenNewTransaction,
  onOpenEditTransaction,
  onClonePreviousMonthFixedExpenses,
  onImportStatementTransactions,
  onToggleTransactionStatus,
  onToggleTransactionCdiReserve,
  onDeleteTransaction,
  onBatchUpdateTransactions,
  onBatchDeleteTransactions,
  onOpenAiAssistant,
  onOpenGlobalSearch
}) {
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [calendarCollapsed, setCalendarCollapsed] = useState(false);
  const [activeTab, setActiveTab] = useState('all'); // 'all' | 'pending' | 'paid' | 'income'
  const [selectedDay, setSelectedDay] = useState(null); // e.g., '2026-11-15'
  const [sortField, setSortField] = useState('dueDate'); // 'dueDate' | 'purchaseDate'
  const [sortAsc, setSortAsc] = useState(true);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [cardFilter, setCardFilter] = useState('all');
  const [selectedIds, setSelectedIds] = useState([]);
  const [batchCategory, setBatchCategory] = useState('');
  const [batchOwner, setBatchOwner] = useState('');
  const [payModalTx, setPayModalTx] = useState(null);
  const [payForm, setPayForm] = useState({
    paidDate: '2026-11-11',
    paidBy: 'partner1',
    receiptFileName: ''
  });

  const { selectedMonth, transactions, couple, cards = [], ownerFilter } = state;
  const CATEGORIES = getCategories(state);

  const todayStr = useMemo(() => {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }, []);

  // Fechar modal de quitação ao pressionar tecla Escape (WCAG)
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && payModalTx) {
        setPayModalTx(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [payModalTx]);

  // Limpa o filtro de dia selecionado e seleção em lote ao navegar para outro mês
  useEffect(() => {
    setSelectedDay(null);
    setSelectedIds([]);
  }, [selectedMonth]);

  const monthTransactions = useMemo(() => {
    return transactions
      .filter((t) => {
        if (!t.dueDate || !t.dueDate.startsWith(selectedMonth)) return false;
        if (ownerFilter !== 'all' && t.owner !== ownerFilter) return false;
        return true;
      })
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  }, [transactions, selectedMonth, ownerFilter]);

  // Build Calendar Grid for selectedMonth
  const calendarDays = useMemo(() => {
    const [year, month] = selectedMonth.split('-').map(Number);
    const firstWeekday = new Date(year, month - 1, 1).getDay(); // 0 = Sun
    const daysInMonth = new Date(year, month, 0).getDate();

    const cells = [];
    for (let i = 0; i < firstWeekday; i++) {
      cells.push({ empty: true, key: `empty-${i}` });
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const dateStr = `${selectedMonth}-${String(day).padStart(2, '0')}`;
      const dayTxs = monthTransactions.filter((t) => t.dueDate === dateStr);
      const dayExpenses = dayTxs.filter((t) => t.type === 'expense');
      const dayIncomes = dayTxs.filter((t) => t.type === 'income');
      const pendingCount = dayExpenses.filter((t) => t.status === 'pending').length;
      const totalExpenseDay = dayExpenses.reduce((acc, t) => acc + Number(t.amount || 0), 0);

      // Check if any credit card invoice is due on this day
      const cardsDueToday = cards.filter((c) => Number(c.dueDay) === day);

      cells.push({
        empty: false,
        day,
        dateStr,
        dayTxs,
        expenseCount: dayExpenses.length,
        incomeCount: dayIncomes.length,
        pendingCount,
        totalExpenseDay,
        cardsDueToday
      });
    }
    return cells;
  }, [selectedMonth, monthTransactions, cards]);

  const filteredTransactions = useMemo(() => {
    const filtered = monthTransactions.filter((t) => {
      if (selectedDay && t.dueDate !== selectedDay) return false;
      if (activeTab === 'pending' && (t.type !== 'expense' || t.status !== 'pending')) return false;
      if (activeTab === 'paid' && (t.type !== 'expense' || t.status !== 'paid')) return false;
      if (activeTab === 'income' && t.type !== 'income') return false;
      if (categoryFilter !== 'all' && t.category !== categoryFilter) return false;
      if (cardFilter === 'pix' && t.paymentMethod !== 'PIX') return false;
      if (cardFilter !== 'all' && cardFilter !== 'pix' && t.cardId !== cardFilter) return false;
      if (search) {
        const q = search.toLowerCase();
        const pDateBR = formatDateBR(t.purchaseDate || t.dueDate);
        const dDateBR = formatDateBR(t.dueDate);
        if (
          !t.title.toLowerCase().includes(q) &&
          !pDateBR.includes(q) &&
          !dDateBR.includes(q)
        ) {
          return false;
        }
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      const valA =
        sortField === 'purchaseDate'
          ? a.purchaseDate || a.dueDate || ''
          : a.dueDate || '';
      const valB =
        sortField === 'purchaseDate'
          ? b.purchaseDate || b.dueDate || ''
          : b.dueDate || '';
      const cmp = valA.localeCompare(valB);
      if (cmp !== 0) return sortAsc ? cmp : -cmp;
      return (a.title || '').localeCompare(b.title || '');
    });
  }, [monthTransactions, selectedDay, activeTab, categoryFilter, cardFilter, search, sortField, sortAsc]);

  const visibleIdSet = useMemo(
    () => new Set(filteredTransactions.map((t) => t.id)),
    [filteredTransactions]
  );

  const activeSelectedIds = useMemo(
    () => selectedIds.filter((id) => visibleIdSet.has(id)),
    [selectedIds, visibleIdSet]
  );

  const allVisibleSelected =
    filteredTransactions.length > 0 &&
    activeSelectedIds.length === filteredTransactions.length;

  const selectedTransactionsTotal = useMemo(() => {
    const idSet = new Set(activeSelectedIds);
    return filteredTransactions
      .filter((t) => idSet.has(t.id))
      .reduce((acc, t) => acc + Number(t.amount || 0), 0);
  }, [filteredTransactions, activeSelectedIds]);

  const handleToggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredTransactions.map((t) => t.id));
    }
  };

  const handleToggleSelectRow = (txId) => {
    setSelectedIds((prev) =>
      prev.includes(txId) ? prev.filter((id) => id !== txId) : [...prev, txId]
    );
  };

  const handleBatchAction = (actionPayload) => {
    if (activeSelectedIds.length === 0 || !onBatchUpdateTransactions) return;
    onBatchUpdateTransactions(activeSelectedIds, actionPayload);
    setSelectedIds([]);
    setBatchCategory('');
    setBatchOwner('');
  };

  const handleBatchDelete = () => {
    if (activeSelectedIds.length === 0 || !onBatchDeleteTransactions) return;
    const confirmed = onBatchDeleteTransactions(activeSelectedIds);
    if (confirmed !== false) {
      setSelectedIds([]);
    }
  };

  const handleToggleSort = (field) => {
    if (sortField === field) {
      setSortAsc((prev) => !prev);
    } else {
      setSortField(field);
      setSortAsc(true);
    }
  };

  const openConfirmPayModal = (tx) => {
    setPayModalTx(tx);
    setPayForm({
      paidDate: tx.dueDate || `${selectedMonth}-10`,
      paidBy: tx.paidBy || 'partner1',
      receiptFileName: ''
    });
  };

  const handleConfirmPaySubmit = (e) => {
    e.preventDefault();
    if (!payModalTx) return;
    onToggleTransactionStatus(payModalTx.id, {
      status: 'paid',
      paidDate: payForm.paidDate,
      paidBy: payForm.paidBy,
      receiptFileName: payForm.receiptFileName
    });
    setPayModalTx(null);
  };

  const totalMonthPending = monthTransactions
    .filter((t) => t.type === 'expense' && t.status === 'pending')
    .reduce((acc, t) => acc + Number(t.amount || 0), 0);

  const totalMonthPaid = monthTransactions
    .filter((t) => t.type === 'expense' && t.status === 'paid')
    .reduce((acc, t) => acc + Number(t.amount || 0), 0);

  return (
    <div className="view-container">
      {/* HEADER */}
      <div className="section-header card">
        <div>
          <h2>
            <i className="fa-solid fa-calendar-check"></i> Lançamentos &amp; Calendário de Vencimentos
          </h2>
          <p>
            Controle todas as compras feitas nos cartões{' '}
            <strong>{cards.map((c) => c.name.split(' ')[0]).join(' e ')}</strong> e contas de{' '}
            <strong>{getMonthLabel(selectedMonth)}</strong>. Clique em um dia do calendário para filtrar!
          </p>
        </div>
        <div className="header-btns" style={{ flexWrap: 'wrap', gap: '8px' }}>
          {onOpenAiAssistant && (
            <button
              type="button"
              className="btn btn-sm btn-soft"
              title="Converse com a IA, cole prints (Ctrl+V) ou envie extratos/faturas em PDF"
              onClick={onOpenAiAssistant}
            >
              <i className="fa-solid fa-wand-magic-sparkles text-emerald"></i> Lançar com IA (Print/PDF)
            </button>
          )}
          {onOpenGlobalSearch && (
            <button
              type="button"
              className="btn btn-sm btn-outline"
              title="Pesquisar lançamentos, parcelas e metas em todos os meses (Ctrl+K)"
              onClick={() => onOpenGlobalSearch(search)}
            >
              <i className="fa-solid fa-magnifying-glass"></i> Todos os Meses
            </button>
          )}
          {onImportStatementTransactions && (
            <button
              className="btn btn-sm btn-outline"
              title="Importar fatura de cartão (.csv) ou extrato bancário (.ofx) com anti-duplicidade e parcelas"
              onClick={() => setIsImportModalOpen(true)}
            >
              <i className="fa-solid fa-file-import text-emerald"></i> Importar CSV/OFX
            </button>
          )}
          {onClonePreviousMonthFixedExpenses && (
            <button
              className="btn btn-sm btn-soft"
              title="Copia automaticamente as contas fixas recorrentes do mês anterior para este mês como Pendentes"
              onClick={onClonePreviousMonthFixedExpenses}
            >
              <i className="fa-solid fa-wand-magic-sparkles text-emerald"></i> Clonar Fixas
            </button>
          )}
          <button
            className="btn btn-sm btn-outline"
            onClick={() => onOpenNewTransaction('income')}
          >
            <i className="fa-solid fa-arrow-trend-up text-emerald"></i> + Receita
          </button>
          <button
            className="btn btn-primary"
            onClick={() => onOpenNewTransaction('expense')}
          >
            <i className="fa-solid fa-plus"></i> + Novo Gasto
          </button>
        </div>
      </div>

      {/* CALENDÁRIO INTERATIVO DE VENCIMENTOS */}
      <div className="card calendar-card">
        <div className="card-header flex-between wrap">
          <div>
            <h3>
              <i className="fa-regular fa-calendar-days"></i> Calendário de Vencimentos —{' '}
              {getMonthLabel(selectedMonth)}
            </h3>
            <p className="card-subtitle">
              A Pagar no mês: <strong className="text-amber">{formatCurrency(totalMonthPending)}</strong> ·
              Já Quitado: <strong className="text-emerald">{formatCurrency(totalMonthPaid)}</strong>
            </p>
          </div>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            {selectedDay && (
              <button
                className="btn btn-sm btn-soft"
                onClick={() => setSelectedDay(null)}
              >
                <i className="fa-solid fa-filter-circle-xmark"></i> Mostrando dia{' '}
                {formatDateBR(selectedDay)} — Limpar Filtro
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm btn-outline"
              onClick={() => setCalendarCollapsed((prev) => !prev)}
            >
              <i className={`fa-solid ${calendarCollapsed ? 'fa-chevron-down' : 'fa-chevron-up'}`}></i>{' '}
              {calendarCollapsed ? 'Mostrar Calendário' : 'Recolher Calendário'}
            </button>
          </div>
        </div>

        {!calendarCollapsed && (
          <>
            <div className="calendar-weekdays">
              {['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map((d) => (
                <div key={d} className="cal-weekday">
                  {d}
                </div>
              ))}
            </div>

            <div className="calendar-grid">
              {calendarDays.map((cell) => {
                if (cell.empty) {
                  return <div key={cell.key} className="cal-day empty" />;
                }
                const isSelected = selectedDay === cell.dateStr;
                const isToday = cell.dateStr === todayStr;
                const hasExpenses = cell.expenseCount > 0;
                const hasPending = cell.pendingCount > 0;

                return (
                  <div
                    key={cell.dateStr}
                    className={`cal-day ${isSelected ? 'selected' : ''} ${isToday ? 'is-today' : ''} ${
                      hasExpenses ? 'has-events' : ''
                    }`}
                    onClick={() =>
                      setSelectedDay(isSelected ? null : cell.dateStr)
                    }
                  >
                    <div className="cal-day-top">
                      <span className="cal-day-num">{cell.day}</span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                        {isToday && <span className="cal-today-badge">Hoje</span>}
                        {cell.incomeCount > 0 && (
                          <span className="cal-income-dot" title="Receita neste dia">
                            +R$
                          </span>
                        )}
                      </div>
                    </div>
                    {cell.cardsDueToday && cell.cardsDueToday.length > 0 && (
                      <div style={{ fontSize: '10px', fontWeight: 700, color: 'var(--primary)' }}>
                        💳 Vence {cell.cardsDueToday[0].name.split(' ')[0]}
                      </div>
                    )}
                    {hasExpenses && (
                      <div className="cal-day-badges">
                        <span className={`cal-badge ${hasPending ? 'pending' : 'paid'}`}>
                          {cell.expenseCount} {cell.expenseCount === 1 ? 'item' : 'itens'}
                        </span>
                        <small className="cal-day-sum">
                          {formatCurrency(cell.totalExpenseDay)}
                        </small>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* ABAS & FILTROS DA TABELA */}
      <div className="card">
        <div className="tabs-and-filters">
          <div className="tab-buttons">
            {[
              { id: 'all', label: 'Todos do Mês' },
              { id: 'pending', label: 'Contas / Faturas a Pagar' },
              { id: 'paid', label: 'Histórico Pago' },
              { id: 'income', label: 'Receitas / Entradas' }
            ].map((tab) => (
              <button
                key={tab.id}
                className={`tab-btn ${activeTab === tab.id ? 'active' : ''}`}
                onClick={() => setActiveTab(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="inline-filters" style={{ flexWrap: 'wrap' }}>
            <div className="search-input-wrap sm">
              <i className="fa-solid fa-magnifying-glass"></i>
              <input
                id="tx-search-input"
                type="text"
                aria-label="Buscar lançamento no mês"
                placeholder="Buscar no mês..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <select
              id="tx-card-filter"
              aria-label="Filtrar por cartão ou meio de pagamento"
              value={cardFilter}
              onChange={(e) => setCardFilter(e.target.value)}
            >
              <option value="all">Todos os Cartões / Meios</option>
              {cards.map((c) => (
                <option key={c.id} value={c.id}>
                  💳 {c.name}
                </option>
              ))}
              <option value="pix">💠 PIX / Outros</option>
            </select>
            <select
              id="tx-cat-filter"
              aria-label="Filtrar por categoria"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
            >
              <option value="all">Todas Categorias</option>
              <optgroup label="Despesas">
                {CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Receitas">
                {INCOME_CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </optgroup>
            </select>
          </div>
        </div>

        {/* BARRA DE AÇÕES EM LOTE (CONTEXTUAL) */}
        {activeSelectedIds.length > 0 && (
          <div className="batch-action-bar">
            <div className="batch-summary-left">
              <span className="badge-pill badge-emerald">
                <i className="fa-solid fa-check-double"></i> {activeSelectedIds.length} selecionado(s)
              </span>
              <strong className="font-mono-val">{formatCurrency(selectedTransactionsTotal)}</strong>
            </div>

            <div className="batch-controls-right">
              {onBatchUpdateTransactions && (
                <>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => handleBatchAction({ action: 'mark_paid' })}
                  >
                    <i className="fa-solid fa-check"></i> Quitar
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline"
                    onClick={() => handleBatchAction({ action: 'mark_pending' })}
                  >
                    <i className="fa-regular fa-clock"></i> Pendente
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-soft"
                    title="Alternar reserva no CDI para compras de cartão selecionadas"
                    onClick={() => handleBatchAction({ action: 'fund_cdi' })}
                  >
                    💰 Guardar CDI
                  </button>

                  <select
                    id="batch-cat-select"
                    aria-label="Alterar categoria dos itens selecionados"
                    value={batchCategory}
                    onChange={(e) => {
                      const val = e.target.value;
                      setBatchCategory(val);
                      if (val) handleBatchAction({ action: 'set_category', category: val });
                    }}
                  >
                    <option value="">🏷️ Mudar Categoria...</option>
                    {CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>

                  <select
                    id="batch-owner-select"
                    aria-label="Alterar divisão dos itens selecionados"
                    value={batchOwner}
                    onChange={(e) => {
                      const val = e.target.value;
                      setBatchOwner(val);
                      if (val) handleBatchAction({ action: 'set_owner', owner: val });
                    }}
                  >
                    <option value="">👥 Mudar Divisão...</option>
                    <option value="joint">🏠 Casal (Conjunto)</option>
                    <option value="partner1">👤 {couple.partner1Name}</option>
                    <option value="partner2">👤 {couple.partner2Name}</option>
                  </select>
                </>
              )}

              {onBatchDeleteTransactions && (
                <button
                  type="button"
                  className="btn btn-sm btn-danger"
                  onClick={handleBatchDelete}
                >
                  <i className="fa-solid fa-trash"></i> Excluir ({activeSelectedIds.length})
                </button>
              )}

              <button
                type="button"
                className="btn btn-sm btn-outline"
                onClick={() => setSelectedIds([])}
              >
                Limpar
              </button>
            </div>
          </div>
        )}

        {/* LISTAGEM DE LANÇAMENTOS */}
        <div className="table-responsive">
          <table className="data-table responsive-cards-table">
            <thead>
              <tr>
                <th className="text-center" style={{ width: '36px' }}>
                  <input
                    id="tx-select-all"
                    type="checkbox"
                    aria-label="Selecionar todos os lançamentos visíveis"
                    checked={allVisibleSelected}
                    onChange={handleToggleSelectAll}
                  />
                </th>
                <th
                  className="text-center"
                  style={{ cursor: 'pointer', userSelect: 'none', whiteSpace: 'nowrap' }}
                  title="Clique para ordenar pelo dia em que o gasto foi feito"
                  onClick={() => handleToggleSort('purchaseDate')}
                >
                  Data do Gasto{' '}
                  <i
                    className={`fa-solid ${
                      sortField === 'purchaseDate'
                        ? sortAsc
                          ? 'fa-sort-up'
                          : 'fa-sort-down'
                        : 'fa-sort'
                    }`}
                    style={{
                      fontSize: '11px',
                      opacity: sortField === 'purchaseDate' ? 1 : 0.4,
                      color: sortField === 'purchaseDate' ? 'var(--primary)' : 'inherit'
                    }}
                  ></i>
                </th>
                <th
                  className="text-center"
                  style={{ cursor: 'pointer', userSelect: 'none', whiteSpace: 'nowrap' }}
                  title="Clique para ordenar pela data de vencimento"
                  onClick={() => handleToggleSort('dueDate')}
                >
                  Vencimento{' '}
                  <i
                    className={`fa-solid ${
                      sortField === 'dueDate'
                        ? sortAsc
                          ? 'fa-sort-up'
                          : 'fa-sort-down'
                        : 'fa-sort'
                    }`}
                    style={{
                      fontSize: '11px',
                      opacity: sortField === 'dueDate' ? 1 : 0.4,
                      color: sortField === 'dueDate' ? 'var(--primary)' : 'inherit'
                    }}
                  ></i>
                </th>
                <th>Descrição</th>
                <th>Categoria</th>
                <th className="text-center">Divisão</th>
                <th className="text-center">Onde foi feito (Cartão / Meio)</th>
                <th className="text-center">Valor</th>
                <th className="text-center">Status (Clique Rápido)</th>
                <th className="text-center">Ações</th>
              </tr>
            </thead>
            <tbody>
              {filteredTransactions.map((tx) => {
                const allCats = [...CATEGORIES, ...INCOME_CATEGORIES];
                const cat = allCats.find((c) => c.id === tx.category) || CATEGORIES[8] || CATEGORIES[0];
                const cardObj = cards.find((c) => c.id === tx.cardId) || null;
                const effectivePurchaseDate = tx.purchaseDate || tx.dueDate;
                const isDifferentFromDue =
                  tx.purchaseDate && tx.dueDate && tx.purchaseDate !== tx.dueDate;
                const isRowSelected = activeSelectedIds.includes(tx.id);

                return (
                  <tr key={tx.id} className={isRowSelected ? 'row-selected' : ''}>
                    <td className="text-center" data-label="Selecionar">
                      <input
                        id={`tx-sel-${tx.id}`}
                        type="checkbox"
                        aria-label={`Selecionar ${tx.title}`}
                        checked={isRowSelected}
                        onChange={() => handleToggleSelectRow(tx.id)}
                      />
                    </td>
                    <td className="text-center" data-label="Data do Gasto" style={{ whiteSpace: 'nowrap' }}>
                      <strong
                        className="font-mono-val"
                        style={{
                          color: isDifferentFromDue ? 'var(--primary)' : 'var(--text-main)'
                        }}
                      >
                        {formatDateBR(effectivePurchaseDate)}
                      </strong>
                    </td>
                    <td className="text-center" data-label="Vencimento" style={{ whiteSpace: 'nowrap' }}>
                      <span className="font-mono-val" style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>
                        {formatDateBR(tx.dueDate)}
                      </span>
                    </td>
                    <td className="mobile-card-title-cell">
                      <div className="cell-title-with-icon">
                        <span
                          className="cat-icon-badge"
                          style={{ backgroundColor: `${cat.color}20`, color: cat.color }}
                        >
                          <i className={`fa-solid ${cat.icon}`}></i>
                        </span>
                        <div>
                          <strong>{tx.title}</strong>
                          <small>
                            {tx.installmentNumber === 0
                              ? 'Entrada Inicial'
                              : tx.totalInstallments
                              ? `Parcela ${tx.installmentNumber}/${tx.totalInstallments}`
                              : tx.type === 'income'
                              ? 'Entrada / Receita'
                              : 'Gasto do Mês'}
                            {tx.receiptFileName ? ` · 📎 ${tx.receiptFileName}` : ''}
                          </small>
                        </div>
                      </div>
                    </td>
                    <td data-label="Categoria">{cat.name}</td>
                    <td className="text-center" data-label="Divisão">
                      <span className={`owner-badge ${tx.owner}`}>
                        {tx.owner === 'joint'
                          ? 'Conjunto (Casa)'
                          : tx.owner === 'partner1'
                          ? couple.partner1Name
                          : couple.partner2Name}
                      </span>
                    </td>
                    <td className="text-center" data-label="Cartão / Meio">
                      {cardObj ? (
                        <span
                          className="method-pill"
                          style={{
                            borderColor: cardObj.color,
                            color: cardObj.color,
                            backgroundColor: `${cardObj.color}15`,
                            fontWeight: 700
                          }}
                        >
                          <i className="fa-solid fa-credit-card"></i>{' '}
                          {cardObj.name.includes('Inter')
                            ? 'Inter Platinum'
                            : cardObj.name.includes('Nubank')
                            ? 'Nubank Chroma'
                            : cardObj.name}
                        </span>
                      ) : (
                        <span className="method-pill">{tx.paymentMethod || 'PIX'}</span>
                      )}
                      {tx.type === 'expense' && tx.paymentMethod === 'Cartão de Crédito' && onToggleTransactionCdiReserve && (
                        <button
                          type="button"
                          onClick={() => onToggleTransactionCdiReserve(tx.id)}
                          title="Clique para marcar/desmarcar que o dinheiro desta compra já está separado no CDI"
                          style={{
                            marginLeft: '6px',
                            padding: '2px 7px',
                            fontSize: '10.5px',
                            borderRadius: '999px',
                            border: tx.alreadyFundedInCdi ? '1px solid #10b981' : '1px dashed var(--border-color)',
                            background: tx.alreadyFundedInCdi ? 'rgba(16, 185, 129, 0.12)' : 'transparent',
                            color: tx.alreadyFundedInCdi ? '#059669' : 'var(--text-muted)',
                            cursor: 'pointer',
                            fontWeight: 600
                          }}
                        >
                          💰 {tx.alreadyFundedInCdi ? 'CDI' : '+CDI'}
                        </button>
                      )}
                    </td>
                    <td className="text-center mobile-card-highlight-val" data-label="Valor">
                      <strong
                        className={`font-mono-val ${
                          tx.type === 'income' ? 'text-emerald' : ''
                        }`}
                      >
                        {tx.type === 'income' ? '+ ' : ''}
                        {formatCurrency(tx.amount)}
                      </strong>
                    </td>
                    <td className="text-center" data-label="Status">
                      <button
                        className={`status-toggle-btn ${tx.status}`}
                        title="Clique para alternar entre Pago e Pendente"
                        onClick={() =>
                          onToggleTransactionStatus(tx.id, {
                            status: tx.status === 'paid' ? 'pending' : 'paid',
                            paidDate: tx.status === 'paid' ? '' : (tx.dueDate || `${selectedMonth}-10`)
                          })
                        }
                      >
                        <i
                          className={`fa-solid ${
                            tx.status === 'paid' ? 'fa-circle-check' : 'fa-clock'
                          }`}
                        ></i>
                        {tx.status === 'paid'
                          ? tx.type === 'income'
                            ? 'Recebido'
                            : 'Pago'
                          : 'Pendente'}
                      </button>
                    </td>
                    <td className="text-center mobile-card-actions-cell">
                      <div className="row-actions">
                        {tx.status === 'pending' && tx.type === 'expense' && (
                          <button
                            className="btn btn-sm btn-primary"
                            onClick={() => openConfirmPayModal(tx)}
                          >
                            <i className="fa-solid fa-receipt"></i> Quitar
                          </button>
                        )}
                        {onOpenEditTransaction && (
                          <button
                            className="icon-btn"
                            title="Editar Lançamento"
                            onClick={() => onOpenEditTransaction(tx)}
                          >
                            <i className="fa-solid fa-pen-to-square"></i>
                          </button>
                        )}
                        <button
                          className="icon-btn danger"
                          title="Excluir Lançamento"
                          onClick={() => onDeleteTransaction(tx.id)}
                        >
                          <i className="fa-solid fa-trash"></i>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filteredTransactions.length === 0 && (
                <tr>
                  <td colSpan="10" className="empty-table-cell">
                    Nenhum lançamento encontrado para os filtros atuais.
                    {search && onOpenGlobalSearch && (
                      <div style={{ marginTop: '8px' }}>
                        <button
                          type="button"
                          className="btn btn-sm btn-soft"
                          onClick={() => onOpenGlobalSearch(search)}
                        >
                          <i className="fa-solid fa-magnifying-glass"></i> Buscar &quot;{search}&quot; em todos os meses
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* MODAL DE QUITAÇÃO COM COMPROVANTE */}
      {payModalTx && (
        <div className="modal-backdrop" onClick={() => setPayModalTx(null)}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>
                <i className="fa-solid fa-file-invoice-dollar"></i> Registrar Pagamento da Conta
              </h3>
              <button className="close-btn" onClick={() => setPayModalTx(null)}>
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>
            <form onSubmit={handleConfirmPaySubmit} className="modal-body">
              <div className="summary-strip-box">
                <div>
                  <small>Conta selecionada</small>
                  <strong>{payModalTx.title}</strong>
                </div>
                <div>
                  <small>Valor da Parcela / Conta</small>
                  <strong className="text-emerald">{formatCurrency(payModalTx.amount)}</strong>
                </div>
              </div>

              <div className="form-grid-2">
                <div className="form-group">
                  <label htmlFor="pay-date">Data do Pagamento *</label>
                  <input
                    id="pay-date"
                    type="date"
                    required
                    value={payForm.paidDate}
                    onChange={(e) => setPayForm({ ...payForm, paidDate: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="pay-who">Quem efetuou o pagamento?</label>
                  <select
                    id="pay-who"
                    value={payForm.paidBy}
                    onChange={(e) => setPayForm({ ...payForm, paidBy: e.target.value })}
                  >
                    <option value="partner1">{couple.partner1Name}</option>
                    <option value="partner2">{couple.partner2Name}</option>
                  </select>
                </div>
              </div>

              <div className="form-group">
                <label htmlFor="pay-receipt">Comprovante Bancário (PDF, PNG ou JPG)</label>
                <div className="upload-dropzone">
                  <i className="fa-solid fa-cloud-arrow-up"></i>
                  <p>Arraste o comprovante do Pix/Boleto ou selecione o arquivo</p>
                  <input
                    id="pay-receipt"
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) {
                        setPayForm({ ...payForm, receiptFileName: file.name });
                      }
                    }}
                  />
                  {payForm.receiptFileName && (
                    <span className="attached-file-pill">
                      <i className="fa-solid fa-paperclip"></i> {payForm.receiptFileName}
                    </span>
                  )}
                </div>
              </div>

              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => setPayModalTx(null)}
                >
                  Cancelar
                </button>
                <button type="submit" className="btn btn-primary">
                  <i className="fa-solid fa-check"></i> Confirmar Quitação
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {isImportModalOpen && (
        <Suspense fallback={null}>
          <StatementImportModal
            cards={cards}
            categories={CATEGORIES}
            couple={couple}
            selectedMonth={selectedMonth}
            existingTransactions={transactions}
            onImportTransactions={onImportStatementTransactions}
            onClose={() => setIsImportModalOpen(false)}
          />
        </Suspense>
      )}
    </div>
  );
}
