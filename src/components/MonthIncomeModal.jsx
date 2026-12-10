import React from 'react';
import { formatCurrency, getMonthLabel } from '../utils/formatters';
import CurrencyInput from './CurrencyInput';

export default function MonthIncomeModal({
  isOpen,
  state,
  monthIncomeForm,
  setMonthIncomeForm,
  onSave,
  onClose
}) {
  if (!isOpen) return null;

  const ym = state.selectedMonth;
  const p1 = Number(monthIncomeForm.partner1Income) || 0;
  const p2 = Number(monthIncomeForm.partner2Income) || 0;
  const don = Number(monthIncomeForm.donationAmount) || 0;
  const tithePct = state.couple.titheEnabled ? Number(state.couple.tithePercent ?? 10) : 0;
  const p1Off = state.couple.titheEnabled ? Number(state.couple.partner1OfferingPercent ?? 5) : 0;
  const p2Off = state.couple.titheEnabled ? Number(state.couple.partner2OfferingPercent ?? 5) : 0;

  const monthExtras = (state.extraIncomes || []).filter((i) => i.date?.startsWith(ym));
  const p1Extra = state.couple.includeExtraInTithe
    ? monthExtras
        .filter(
          (i) =>
            i.owner === 'partner1' &&
            i.status === 'received' &&
            i.applyTitheAndOffering !== false
        )
        .reduce((a, i) => a + Number(i.amount || 0), 0)
    : 0;
  const p2Extra = state.couple.includeExtraInTithe
    ? monthExtras
        .filter(
          (i) =>
            i.owner === 'partner2' &&
            i.status === 'received' &&
            i.applyTitheAndOffering !== false
        )
        .reduce((a, i) => a + Number(i.amount || 0), 0)
    : 0;
  const totalExtraM = p1Extra + p2Extra;

  const p1TitheTotal = Number((((p1 + p1Extra) * (tithePct + p1Off)) / 100).toFixed(2));
  const p2TitheTotal = Number((((p2 + p2Extra) * (tithePct + p2Off)) / 100).toFixed(2));
  const totalIncomeM = p1 + p2 + totalExtraM;
  const totalTitheDon = Number((p1TitheTotal + p2TitheTotal + don).toFixed(2));
  const netIncomeM = totalIncomeM - totalTitheDon;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-box lg" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>
            <i className="fa-solid fa-money-bill-wave text-emerald"></i> Renda de{' '}
            {getMonthLabel(state.selectedMonth)}
          </h3>
          <button type="button" className="close-btn" onClick={onClose}>
            <i className="fa-solid fa-xmark"></i>
          </button>
        </div>
        <form onSubmit={onSave} className="modal-body">
          <p style={{ fontSize: '13px', color: 'var(--text-secondary)', margin: 0 }}>
            Defina quanto você e seu cônjuge receberam em{' '}
            <strong>{getMonthLabel(state.selectedMonth)}</strong>. Esta alteração se aplica{' '}
            <strong>apenas a este mês</strong>, mantendo intacto o histórico dos outros meses.
          </p>

          <div className="form-grid-2">
            <div className="form-group">
              <label htmlFor="m-p1-inc">
                Salário de {state.couple.partner1Name} (R$) *
              </label>
              <CurrencyInput
                id="m-p1-inc"
                required
                placeholder="6.500,00"
                value={monthIncomeForm.partner1Income}
                onChange={(e) =>
                  setMonthIncomeForm({
                    ...monthIncomeForm,
                    partner1Income: e.target.value
                  })
                }
              />
            </div>
            <div className="form-group">
              <label htmlFor="m-p2-inc">
                Salário de {state.couple.partner2Name} (R$) *
              </label>
              <CurrencyInput
                id="m-p2-inc"
                required
                placeholder="5.500,00"
                value={monthIncomeForm.partner2Income}
                onChange={(e) =>
                  setMonthIncomeForm({
                    ...monthIncomeForm,
                    partner2Income: e.target.value
                  })
                }
              />
            </div>
          </div>

          <div className="form-group">
            <label htmlFor="m-don-inc">
              Doações Esporádicas / Especiais deste Mês (R$)
            </label>
            <CurrencyInput
              id="m-don-inc"
              placeholder="0,00"
              value={monthIncomeForm.donationAmount}
              onChange={(e) =>
                setMonthIncomeForm({
                  ...monthIncomeForm,
                  donationAmount: e.target.value
                })
              }
            />
          </div>

          <div className="installment-plan-box" style={{ background: 'var(--bg-subtle)' }}>
            <div
              style={{
                fontWeight: 700,
                fontSize: '12px',
                marginBottom: '8px',
                color: 'var(--text-main)'
              }}
            >
              <i className="fa-solid fa-calculator text-emerald"></i> Simulação de Primícias em{' '}
              {getMonthLabel(state.selectedMonth)}:
            </div>
            <div className="form-grid-3">
              <div className="preview-pill">
                <span>Renda Total (Salários{totalExtraM > 0 ? ' + Extras' : ''})</span>
                <strong className="text-emerald">{formatCurrency(totalIncomeM)}</strong>
              </div>
              <div className="preview-pill">
                <span>Dízimo + Oferta Casal</span>
                <strong style={{ color: '#059669' }}>{formatCurrency(totalTitheDon)}</strong>
                <small>
                  10% + {p1Off}% / {p2Off}%
                </small>
              </div>
              <div className="preview-pill">
                <span>Sobra Líquida</span>
                <strong className="text-emerald">{formatCurrency(netIncomeM)}</strong>
              </div>
            </div>
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-outline" onClick={onClose}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-primary">
              <i className="fa-solid fa-check"></i> Salvar Renda de{' '}
              {getMonthLabel(state.selectedMonth)}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
