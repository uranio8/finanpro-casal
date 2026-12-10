import React, { useState, useMemo, useEffect, useRef } from 'react';
import { INCOME_CATEGORIES } from '../data/initialState';
import {
  formatCurrency,
  formatDateBR,
  getMonthLabel,
  getCategories
} from '../utils/formatters';
import { normalizeTextForMatch } from '../utils/statementParser';

export default function GlobalSearchModal({
  state,
  initialQuery = '',
  onSelectResult,
  onClose
}) {
  const [query, setQuery] = useState(initialQuery || '');
  const [scope, setScope] = useState('all'); // 'all' | 'expense' | 'income' | 'planning'
  const inputRef = useRef(null);

  useEffect(() => {
    if (inputRef.current) {
      inputRef.current.focus();
    }
  }, []);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const categories = getCategories(state);
  const allCats = useMemo(() => [...categories, ...INCOME_CATEGORIES], [categories]);
  const { transactions = [], commitments = [], extraIncomes = [], goals = [], cards = [] } = state;

  const searchResults = useMemo(() => {
    const normQ = normalizeTextForMatch(query);
    if (!normQ) {
      // Sem texto digitado: mostra os últimos 12 lançamentos gerais para acesso rápido
      return transactions
        .slice()
        .sort((a, b) => (b.dueDate || '').localeCompare(a.dueDate || ''))
        .slice(0, 12)
        .map((tx) => {
          const cat = allCats.find((c) => c.id === tx.category);
          const card = cards.find((c) => c.id === tx.cardId);
          return {
            key: `tx-${tx.id}`,
            kind: tx.type === 'income' ? 'income' : 'expense',
            route: 'transactions',
            month: (tx.dueDate || state.selectedMonth).slice(0, 7),
            title: tx.title,
            subtitle: `${formatDateBR(tx.dueDate)} · ${cat?.name || 'Geral'}${
              card ? ` · ${card.name}` : tx.paymentMethod ? ` · ${tx.paymentMethod}` : ''
            }`,
            amount: Number(tx.amount || 0),
            icon: cat?.icon || 'fa-receipt',
            color: cat?.color || '#10b981',
            statusLabel: tx.status === 'paid' ? 'Pago' : 'Pendente',
            rawTx: tx
          };
        });
    }

    const matchesText = (...fields) =>
      fields.some((f) => normalizeTextForMatch(String(f || '')).includes(normQ));

    const results = [];

    // 1. Lançamentos (Todos os meses)
    transactions.forEach((tx) => {
      if (scope === 'expense' && tx.type !== 'expense') return;
      if (scope === 'income' && tx.type !== 'income') return;
      if (scope === 'planning') return;

      const cat = allCats.find((c) => c.id === tx.category);
      const card = cards.find((c) => c.id === tx.cardId);
      const ym = (tx.dueDate || state.selectedMonth || '').slice(0, 7);

      if (
        matchesText(
          tx.title,
          cat?.name,
          card?.name,
          tx.paymentMethod,
          formatDateBR(tx.dueDate),
          getMonthLabel(ym),
          tx.amount
        )
      ) {
        results.push({
          key: `tx-${tx.id}`,
          kind: tx.type === 'income' ? 'income' : 'expense',
          route: 'transactions',
          month: ym,
          dateSort: tx.dueDate || '',
          title: tx.title,
          subtitle: `${getMonthLabel(ym)} (${formatDateBR(tx.dueDate)}) · ${cat?.name || 'Geral'}${
            tx.totalInstallments ? ` · Parc. ${tx.installmentNumber}/${tx.totalInstallments}` : ''
          }`,
          amount: Number(tx.amount || 0),
          icon: cat?.icon || 'fa-receipt',
          color: cat?.color || '#059669',
          statusLabel: tx.status === 'paid' ? (tx.type === 'income' ? 'Recebido' : 'Pago') : 'Pendente',
          rawTx: tx
        });
      }
    });

    // 2. Rendas Extras
    if (scope === 'all' || scope === 'income') {
      extraIncomes.forEach((ext) => {
        const ym = (ext.date || state.selectedMonth || '').slice(0, 7);
        if (
          matchesText(
            ext.title,
            ext.studentOrClient,
            ext.notes,
            ext.appPlatform,
            ext.storePlatform,
            getMonthLabel(ym)
          )
        ) {
          results.push({
            key: `ext-${ext.id}`,
            kind: 'income',
            route: 'extra-income',
            month: ym,
            dateSort: ext.date || '',
            title: ext.title || ext.studentOrClient || 'Renda Extra',
            subtitle: `Renda Extra · ${getMonthLabel(ym)} (${formatDateBR(ext.date)})`,
            amount: Number(ext.amount || 0),
            icon: 'fa-sack-dollar',
            color: '#10b981',
            statusLabel: ext.status === 'received' ? 'Recebido' : 'Pendente'
          });
        }
      });
    }

    // 3. Contratos Parcelados & Contas Fixas + Metas / Caixinhas
    if (scope === 'all' || scope === 'planning') {
      commitments.forEach((comm) => {
        const ym = (comm.startDate || state.selectedMonth || '').slice(0, 7);
        if (matchesText(comm.title, comm.notes, comm.paymentMethod)) {
          results.push({
            key: `comm-${comm.id}`,
            kind: 'planning',
            route: 'commitments',
            month: ym,
            dateSort: comm.startDate || '',
            title: comm.title,
            subtitle: comm.isIndefinite
              ? 'Conta Fixa Contínua (♾️ Sem data final)'
              : `Contrato Parcelado (${comm.installmentsCount}x · Até ${formatDateBR(comm.endDate)})`,
            amount: Number(comm.totalAmount || comm.monthlyAmount || 0),
            icon: 'fa-file-invoice-dollar',
            color: '#8b5cf6',
            statusLabel: 'Contrato'
          });
        }
      });

      goals.forEach((goal) => {
        if (matchesText(goal.title, goal.category, goal.notes)) {
          results.push({
            key: `goal-${goal.id}`,
            kind: 'planning',
            route: 'goals',
            month: state.selectedMonth,
            dateSort: goal.deadline || '',
            title: `Caixinha: ${goal.title}`,
            subtitle: `${goal.category} · Guardado ${formatCurrency(goal.currentAmount)} de ${formatCurrency(goal.targetAmount)}`,
            amount: Number(goal.currentAmount || 0),
            icon: goal.icon || 'fa-piggy-bank',
            color: goal.color || '#10b981',
            statusLabel: 'Meta'
          });
        }
      });
    }

    return results.sort((a, b) => (b.dateSort || '').localeCompare(a.dateSort || ''));
  }, [query, scope, transactions, extraIncomes, commitments, goals, allCats, cards, state.selectedMonth]);

  const totals = useMemo(() => {
    const expenseSum = searchResults
      .filter((r) => r.kind === 'expense')
      .reduce((acc, r) => acc + r.amount, 0);
    const incomeSum = searchResults
      .filter((r) => r.kind === 'income')
      .reduce((acc, r) => acc + r.amount, 0);
    return { expenseSum, incomeSum };
  }, [searchResults]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-box lg global-search-modal"
        style={{ maxWidth: '760px', width: '95%' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h3>
            <i className="fa-solid fa-magnifying-glass text-emerald"></i> Busca Global em Todos os Meses
          </h3>
          <button
            type="button"
            className="close-btn"
            aria-label="Fechar busca global"
            onClick={onClose}
          >
            <i className="fa-solid fa-xmark"></i>
          </button>
        </div>

        <div className="modal-body">
          <div className="global-search-input-box">
            <label htmlFor="global-search-field" className="sr-only">
              Pesquisar em todos os meses
            </label>
            <i className="fa-solid fa-magnifying-glass"></i>
            <input
              ref={inputRef}
              id="global-search-field"
              type="text"
              placeholder="Digite loja, conta, categoria, valor ou mês (ex: Geladeira, Atacadão, Seguro)..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button
                type="button"
                className="icon-btn"
                aria-label="Limpar busca"
                onClick={() => setQuery('')}
              >
                <i className="fa-solid fa-circle-xmark"></i>
              </button>
            )}
          </div>

          <div className="flex-between wrap" style={{ gap: '8px', margin: '10px 0' }}>
            <div className="filter-pills">
              {[
                { id: 'all', label: 'Tudo' },
                { id: 'expense', label: 'Despesas' },
                { id: 'income', label: 'Receitas & Extras' },
                { id: 'planning', label: 'Contratos & Caixinhas' }
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  className={`pill-btn ${scope === tab.id ? 'active' : ''}`}
                  onClick={() => setScope(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {query.trim() && (
              <div style={{ fontSize: '12px', color: 'var(--text-secondary)', display: 'flex', gap: '10px' }}>
                <span>
                  <strong>{searchResults.length}</strong> resultado(s)
                </span>
                {totals.expenseSum > 0 && (
                  <span>
                    Gastos: <strong className="text-rose">{formatCurrency(totals.expenseSum)}</strong>
                  </span>
                )}
                {totals.incomeSum > 0 && (
                  <span>
                    Entradas: <strong className="text-emerald">{formatCurrency(totals.incomeSum)}</strong>
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="global-search-results">
            {searchResults.slice(0, 60).map((item) => (
              <button
                key={item.key}
                type="button"
                className="global-search-item"
                onClick={() => {
                  onSelectResult(item);
                  onClose();
                }}
              >
                <span
                  className="cat-icon-badge"
                  style={{ backgroundColor: `${item.color}20`, color: item.color, flexShrink: 0 }}
                >
                  <i className={`fa-solid ${item.icon}`}></i>
                </span>
                <div className="gs-item-info">
                  <strong>{item.title}</strong>
                  <small>{item.subtitle}</small>
                </div>
                <div className="gs-item-right">
                  <strong
                    className={`font-mono-val ${
                      item.kind === 'income' ? 'text-emerald' : ''
                    }`}
                  >
                    {item.kind === 'income' ? '+ ' : ''}
                    {formatCurrency(item.amount)}
                  </strong>
                  <small>{item.statusLabel}</small>
                </div>
              </button>
            ))}

            {searchResults.length === 0 && (
              <div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-muted)' }}>
                Nenhum registro encontrado para &quot;{query}&quot; em nenhum mês.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
