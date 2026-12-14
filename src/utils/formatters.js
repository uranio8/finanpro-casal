import { CATEGORIES } from '../data/initialState';

export function getCategories(state) {
  if (Array.isArray(state?.categories) && state.categories.length > 0) {
    return state.categories;
  }
  return CATEGORIES;
}

export function formatCurrency(value) {
  const num = Number(value) || 0;
  return num.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL'
  });
}

export function formatCurrencyInput(value) {
  if (value === '' || value === null || value === undefined) return '';
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return '';
  return num.toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

export function parseCurrencyInput(rawText) {
  const digits = String(rawText ?? '').replace(/\D/g, '');
  if (!digits) return '';
  const cents = parseInt(digits, 10);
  if (!Number.isFinite(cents) || cents <= 0) return '';
  return Number((cents / 100).toFixed(2));
}

export function generateInstallmentSchedule(totalAmount, installmentsCount, firstDueDateStr) {
  const total = Number(totalAmount) || 0;
  const count = Math.max(1, parseInt(installmentsCount, 10) || 1);
  const startStr = firstDueDateStr || '2026-11-15';
  const baseVal = Math.floor((total / count) * 100) / 100;
  const items = [];
  let sumPrev = 0;

  for (let i = 1; i <= count; i++) {
    const isLast = i === count;
    const amt = isLast ? Number((total - sumPrev).toFixed(2)) : baseVal;
    if (!isLast) sumPrev = Number((sumPrev + amt).toFixed(2));
    items.push({
      number: i,
      amount: amt,
      dueDate: addMonthsToDate(startStr, i - 1)
    });
  }
  return items;
}

export function getMonthlyCdiReserveSummary(transactions = [], ym, ownerFilter = 'all') {
  const matchesOwner = (t) => {
    if (!t || t.type !== 'expense') return false;
    if (ownerFilter === 'partner1') return t.owner === 'partner1';
    if (ownerFilter === 'partner2') return t.owner === 'partner2';
    if (ownerFilter === 'joint') return t.owner === 'joint';
    return true;
  };

  let monthInvoiceFunded = 0;
  let coveredFromPriorReserve = 0;
  let provisionedForFutureInvoices = 0;

  (transactions || []).forEach((t) => {
    if (!matchesOwner(t) || !t.alreadyFundedInCdi) return;
    const amt = Number(t.amount || 0);
    if (amt <= 0) return;
    const isDueInYm = Boolean(t.dueDate && t.dueDate.startsWith(ym));
    const fundedYm = t.fundedMonth || '';

    if (isDueInYm) {
      monthInvoiceFunded += amt;
      if (!fundedYm || fundedYm !== ym) {
        coveredFromPriorReserve += amt;
      }
    } else if (fundedYm === ym) {
      provisionedForFutureInvoices += amt;
    }
  });

  const cleanInvoiceFunded = Number(monthInvoiceFunded.toFixed(2));
  const cleanCovered = Number(coveredFromPriorReserve.toFixed(2));
  const cleanProvisioned = Number(provisionedForFutureInvoices.toFixed(2));
  const netBudgetDelta = Number((cleanCovered - cleanProvisioned).toFixed(2));

  return {
    monthInvoiceFunded: cleanInvoiceFunded,
    coveredFromPriorReserve: cleanCovered,
    provisionedForFutureInvoices: cleanProvisioned,
    netBudgetDelta
  };
}

export function formatDateBR(dateStr) {
  if (!dateStr) return '-';
  const parts = String(dateStr).split('-');
  if (parts.length !== 3) return dateStr;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function formatShortDateBR(dateStr) {
  if (!dateStr) return '-';
  const parts = String(dateStr).split('-');
  if (parts.length !== 3) return dateStr;
  const months = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'];
  const mIdx = parseInt(parts[1], 10) - 1;
  return `${parts[2]}/${months[mIdx] || parts[1]}`;
}

export function getMonthLabel(yearMonth) {
  if (!yearMonth) return '';
  const [year, month] = yearMonth.split('-');
  const names = [
    'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
    'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
  ];
  const idx = parseInt(month, 10) - 1;
  return `${names[idx] || month} de ${year}`;
}

export function addMonthsToDate(dateStr, monthsToAdd) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const targetYear = y + Math.floor((m - 1 + monthsToAdd) / 12);
  const targetMonth = ((m - 1 + monthsToAdd) % 12) + 1;
  const maxDayInMonth = new Date(targetYear, targetMonth, 0).getDate();
  const safeDay = Math.min(d, maxDayInMonth);
  const mm = String(targetMonth).padStart(2, '0');
  const dd = String(safeDay).padStart(2, '0');
  return `${targetYear}-${mm}-${dd}`;
}

export function addDaysToDate(dateStr, daysDelta) {
  if (!dateStr || !dateStr.includes('-')) return dateStr;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d + Number(daysDelta || 0));
  const ny = dt.getFullYear();
  const nm = String(dt.getMonth() + 1).padStart(2, '0');
  const nd = String(dt.getDate()).padStart(2, '0');
  return `${ny}-${nm}-${nd}`;
}

export function getAutoWeekOfMonth(dateStr) {
  if (!dateStr || !dateStr.includes('-')) return 'Semana 1';
  const day = parseInt(dateStr.split('-')[2], 10) || 1;
  if (day <= 7) return 'Semana 1';
  if (day <= 14) return 'Semana 2';
  if (day <= 21) return 'Semana 3';
  if (day <= 28) return 'Semana 4';
  return 'Semana 5';
}

function parseWeekNumber(weekLabel) {
  const m = String(weekLabel || '').match(/(\d+)/);
  return m ? Math.min(5, Math.max(1, parseInt(m[1], 10))) : 1;
}

export function getNextUberWorkWeek(extraIncomes = [], dateStr, excludeId = null) {
  const baseWeekNum = parseWeekNumber(getAutoWeekOfMonth(dateStr));
  if (!dateStr || !dateStr.includes('-')) return `Semana ${baseWeekNum}`;
  const ym = dateStr.slice(0, 7);

  const closedBeforeOrOn = (extraIncomes || []).filter((item) => {
    if (!item || item.id === excludeId) return false;
    if (item.type !== 'uber') return false;
    if (!item.date || !item.date.startsWith(ym)) return false;
    if (item.date > dateStr) return false;
    return Boolean(item.tankClosed || item.status === 'received');
  });

  if (closedBeforeOrOn.length === 0) {
    return `Semana ${baseWeekNum}`;
  }

  const maxClosedWeekNum = closedBeforeOrOn.reduce(
    (max, item) => Math.max(max, parseWeekNumber(item.weekOfMonth)),
    0
  );
  const nextWeekNum = Math.min(5, Math.max(baseWeekNum, maxClosedWeekNum + 1));
  return `Semana ${nextWeekNum}`;
}

export function getTankClosedDate(item) {
  if (!item) return '';
  if (item.closedDate) return item.closedDate;
  if (!item.tankClosed && item.status !== 'received') return '';
  const logDates = Array.isArray(item.tankLogs)
    ? item.tankLogs.map((l) => l?.date).filter(Boolean).sort()
    : [];
  if (logDates.length > 0) return logDates[logDates.length - 1];
  return item.date || '';
}

export function computeTankMonthSplit(startDateStr, daysCount = 1, fuelCost = 0) {
  const safeDays = Math.max(1, Math.round(Number(daysCount) || 1));
  const safeFuel = Math.max(0, Number(fuelCost) || 0);
  if (!startDateStr || !startDateStr.includes('-')) {
    return {
      crossesMonth: false,
      startYm: '',
      nextYm: '',
      endDate: startDateStr || '',
      daysInCurrMonth: safeDays,
      daysInNextMonth: 0,
      currMonthFuel: safeFuel,
      nextMonthFuel: 0
    };
  }

  const startYm = startDateStr.slice(0, 7);
  const endDate = addDaysToDate(startDateStr, safeDays - 1);
  let daysInCurrMonth = 0;
  let daysInNextMonth = 0;
  let nextYm = '';

  for (let i = 0; i < safeDays; i++) {
    const dStr = addDaysToDate(startDateStr, i);
    const ym = dStr.slice(0, 7);
    if (ym === startYm) {
      daysInCurrMonth++;
    } else {
      daysInNextMonth++;
      if (!nextYm) nextYm = ym;
    }
  }

  const crossesMonth = daysInNextMonth > 0 && Boolean(nextYm);
  if (!crossesMonth || safeFuel <= 0) {
    return {
      crossesMonth: false,
      startYm,
      nextYm: nextYm || shiftYearMonth(startYm, 1),
      endDate,
      daysInCurrMonth: safeDays,
      daysInNextMonth: 0,
      currMonthFuel: safeFuel,
      nextMonthFuel: 0
    };
  }

  const nextMonthFuel = Math.floor(((safeFuel * daysInNextMonth) / safeDays) * 100) / 100;
  const currMonthFuel = Number((safeFuel - nextMonthFuel).toFixed(2));

  return {
    crossesMonth: true,
    startYm,
    nextYm,
    endDate,
    daysInCurrMonth,
    daysInNextMonth,
    currMonthFuel,
    nextMonthFuel
  };
}

export function buildSafeDueDate(yearMonth, day = 15) {
  if (!yearMonth || !yearMonth.includes('-')) return `${yearMonth || '2026-11'}-15`;
  const [y, m] = yearMonth.split('-').map(Number);
  const maxDayInMonth = new Date(y, m, 0).getDate() || 28;
  const parsedDay = parseInt(day, 10);
  const safeDay = Math.max(1, Math.min(isNaN(parsedDay) ? 15 : parsedDay, maxDayInMonth));
  return `${yearMonth}-${String(safeDay).padStart(2, '0')}`;
}

export function computeCardInvoiceDueDate(purchaseDateStr, card) {
  const closingDay = Number(card?.closingDay) || 10;
  const dueDay = Number(card?.dueDay) || 15;
  if (!purchaseDateStr || !purchaseDateStr.includes('-')) {
    return {
      dueDate: buildSafeDueDate('2026-11', dueDay),
      invoiceYm: '2026-11',
      purchaseYm: '2026-11',
      isAfterClosing: false
    };
  }
  const parts = purchaseDateStr.split('-');
  const ym = `${parts[0]}-${parts[1]}`;
  const purchaseDay = parseInt(parts[2], 10) || 1;
  const isAfterClosing = purchaseDay >= closingDay;
  const targetYm = isAfterClosing ? addMonthsToDate(`${ym}-01`, 1).slice(0, 7) : ym;
  return {
    dueDate: buildSafeDueDate(targetYm, dueDay),
    invoiceYm: targetYm,
    purchaseYm: ym,
    isAfterClosing
  };
}

export function isAutoSalaryTransaction(tx) {
  if (!tx || tx.type !== 'income') return false;
  if (
    tx.id === 'tx-inc-1' ||
    tx.id === 'tx-inc-2' ||
    (typeof tx.id === 'string' &&
      (tx.id.startsWith('tx-inc-p1-') || tx.id.startsWith('tx-inc-p2-')))
  ) {
    return true;
  }
  if (tx.category === 'salario' && typeof tx.title === 'string' && tx.title.startsWith('Salário Mensal —')) {
    return true;
  }
  return false;
}

export function isAutoTitheOrDonationTransaction(tx) {
  if (!tx || tx.type !== 'expense' || tx.category !== 'dizimo') return false;
  if (
    tx.id === 'tx-diz-1' ||
    tx.id === 'tx-diz-2' ||
    (typeof tx.id === 'string' &&
      (tx.id.startsWith('tx-diz-p1-') ||
        tx.id.startsWith('tx-diz-p2-') ||
        tx.id.startsWith('tx-don-')))
  ) {
    return true;
  }
  if (
    typeof tx.title === 'string' &&
    (tx.title.startsWith('Dízimo (') || tx.title.startsWith('Doações Especiais & Caridade —'))
  ) {
    return true;
  }
  return false;
}

export function getDaysDiffFromToday(dateStr) {
  if (!dateStr) return null;
  const today = new Date('2026-11-11T00:00:00');
  const [y, m, d] = dateStr.split('-').map(Number);
  const target = new Date(y, m - 1, d);
  const diffMs = target - today;
  return Math.round(diffMs / (1000 * 60 * 60 * 24));
}

export function shiftYearMonth(yearMonth, deltaMonths) {
  const [y, m] = yearMonth.split('-').map(Number);
  const totalMonths = y * 12 + (m - 1) + deltaMonths;
  const newY = Math.floor(totalMonths / 12);
  const newM = (totalMonths % 12) + 1;
  return `${newY}-${String(newM).padStart(2, '0')}`;
}

export function getEffectiveMonthIncome(state, yearMonth) {
  if (!state) return { partner1Income: 0, partner2Income: 0, donationAmount: 0, isCustom: false };
  const ym = yearMonth || state.selectedMonth;
  const monthData = state.monthlyIncomes?.[ym];
  const p1Sal = monthData?.partner1Income ?? state.couple?.partner1Income ?? 0;
  const p2Sal = monthData?.partner2Income ?? state.couple?.partner2Income ?? 0;
  const don = monthData?.donationAmount ?? state.couple?.donationAmount ?? 0;
  return {
    partner1Income: Number(p1Sal),
    partner2Income: Number(p2Sal),
    donationAmount: Number(don),
    isCustom: !!monthData
  };
}

export function splitJointAmount(amount) {
  const num = Number(amount || 0);
  const sign = num < 0 ? -1 : 1;
  const absCents = Math.round(Math.abs(num) * 100);
  const p1Cents = Math.ceil(absCents / 2);
  const p2Cents = absCents - p1Cents;
  return {
    p1: Number(((sign * p1Cents) / 100).toFixed(2)),
    p2: Number(((sign * p2Cents) / 100).toFixed(2))
  };
}

export function computeUberItemBreakdown(item) {
  if (!item) {
    return {
      rawGross: 0,
      fuelCost: 0,
      streetCost: 0,
      totalDirectCost: 0,
      lucroLivreSigned: 0,
      lucroLivre: 0,
      roiPct: 0,
      spreadMarginPct: 0,
      maintenanceReservePct: 0,
      maintenanceReserve: 0,
      netAfterMaintSigned: 0,
      fruitBreakdown: []
    };
  }

  const hasFruitList = Array.isArray(item.fruitItems) && item.fruitItems.length > 0;
  const logs = Array.isArray(item.tankLogs) ? item.tankLogs : null;

  let rawGross = 0;
  let fuelCost = 0;
  let streetCost = 0;
  let fruitBreakdown = [];

  if (hasFruitList) {
    const safeLogs = logs || [];
    const matchedLogIds = new Set();

    fruitBreakdown = item.fruitItems.map((f) => {
      const fNameLower = String(f.name || '').trim().toLowerCase();
      const matchedSales = safeLogs.filter((l) => {
        if (l.kind !== 'earning') return false;
        if (l.fruitId && l.fruitId === f.id) return true;
        if (!l.fruitId && fNameLower && String(l.label || '').trim().toLowerCase() === fNameLower) {
          return true;
        }
        return false;
      });
      matchedSales.forEach((l) => matchedLogIds.add(l.id));

      const boughtQty = Math.max(0, Number(f.boughtQty || 0));
      const unit = f.unit || 'kg';
      const cost = Number(Math.max(0, Number(f.cost || 0)).toFixed(2));
      const unitCost = boughtQty > 0 ? Number((cost / boughtQty).toFixed(2)) : 0;
      const soldAmount = Number(
        (
          Math.max(0, Number(f.initialSold || 0)) +
          matchedSales.reduce((a, l) => a + Math.max(0, Number(l.amount || 0)), 0)
        ).toFixed(2)
      );
      const soldQty = Number(
        (
          Math.max(0, Number(f.initialSoldQty || 0)) +
          matchedSales.reduce((a, l) => a + Math.max(0, Number(l.qtySold || 0)), 0)
        ).toFixed(3)
      );
      const remainingQty =
        boughtQty > 0 ? Math.max(0, Number((boughtQty - soldQty).toFixed(3))) : 0;
      const spreadSigned = Number((soldAmount - cost).toFixed(2));
      const roi = cost > 0 && spreadSigned > 0 ? Math.round((spreadSigned / cost) * 100) : 0;

      return {
        id: f.id,
        name: f.name,
        boughtQty,
        unit,
        cost,
        unitCost,
        soldAmount,
        soldQty,
        remainingQty,
        spreadSigned,
        roiPct: roi
      };
    });

    const unassignedSales = safeLogs
      .filter((l) => l.kind === 'earning' && !matchedLogIds.has(l.id))
      .reduce((a, l) => a + Math.max(0, Number(l.amount || 0)), 0);

    const logsExpenses = safeLogs
      .filter((l) => l.kind === 'expense')
      .reduce((a, l) => a + Math.max(0, Number(l.amount || 0)), 0);

    fuelCost = Number(fruitBreakdown.reduce((a, f) => a + f.cost, 0).toFixed(2));
    rawGross = Number(
      (fruitBreakdown.reduce((a, f) => a + f.soldAmount, 0) + unassignedSales).toFixed(2)
    );
    streetCost = Number(
      (Math.max(0, Number(item.initialStreetCost || 0)) + logsExpenses).toFixed(2)
    );
  } else {
    const logsEarnings = logs
      ? logs
          .filter((l) => l.kind === 'earning')
          .reduce((a, l) => a + Math.max(0, Number(l.amount || 0)), 0)
      : 0;
    const logsExpenses = logs
      ? logs
          .filter((l) => l.kind === 'expense')
          .reduce((a, l) => a + Math.max(0, Number(l.amount || 0)), 0)
      : 0;

    const primaryAcquisitionCost = Math.max(
      0,
      Number(item.purchaseCost !== undefined ? item.purchaseCost : item.fuelCost || 0)
    );

    const baseGross = logs
      ? Math.max(0, Number(item.initialGrossAmount || 0))
      : item.grossAmount !== undefined
      ? Math.max(0, Number(item.grossAmount || 0))
      : Math.max(0, Number(item.amount || 0)) + primaryAcquisitionCost;

    const baseStreet = logs
      ? Math.max(0, Number(item.initialStreetCost || 0))
      : Math.max(0, Number(item.extraStreetCost || 0));

    rawGross = Number((baseGross + logsEarnings).toFixed(2));
    fuelCost = Number(primaryAcquisitionCost.toFixed(2));
    streetCost = Number((baseStreet + logsExpenses).toFixed(2));
  }

  const totalDirectCost = Number((fuelCost + streetCost).toFixed(2));

  // Lucro Livre / Spread = Total Vendido/Recebido - Custo Principal (Gasolina ou Compra Frutas) - Custos Extras (Merenda/Embalagem)
  const lucroLivreSigned = Number((rawGross - totalDirectCost).toFixed(2));
  const lucroLivre = Math.max(0, lucroLivreSigned);

  const roiPct = totalDirectCost > 0 ? Math.round((lucroLivre / totalDirectCost) * 100) : 0;
  const spreadMarginPct = rawGross > 0 ? Math.round((lucroLivre / rawGross) * 100) : 0;

  // Reserva p/ Manutenção calculada diretamente em cima do Lucro Livre (mesma base do Dízimo e Oferta)
  const maintenanceReservePct = Math.max(0, Number(item.maintenanceReservePct || 0));
  const maintenanceReserve =
    maintenanceReservePct > 0
      ? Number(((lucroLivre * maintenanceReservePct) / 100).toFixed(2))
      : Math.max(0, Number(item.maintenanceReserveAmount || 0));

  const netAfterMaintSigned = Number((lucroLivreSigned - maintenanceReserve).toFixed(2));

  return {
    rawGross,
    fuelCost,
    streetCost,
    totalDirectCost,
    lucroLivreSigned,
    lucroLivre,
    roiPct,
    spreadMarginPct,
    maintenanceReservePct,
    maintenanceReserve,
    netAfterMaintSigned,
    fruitBreakdown
  };
}

export function getMonthlyExtraNetSummary(state, ym, ownerFilter = 'all') {
  const monthExtras = (state.extraIncomes || []).filter((i) => {
    if (!i.date || !i.date.startsWith(ym)) return false;
    if (ownerFilter === 'partner1' && i.owner !== 'partner1') return false;
    if (ownerFilter === 'partner2' && i.owner !== 'partner2') return false;
    if (ownerFilter === 'joint' && i.owner !== 'joint') return false;
    return true;
  });

  const getBreakdown = (i) => computeUberItemBreakdown(i);

  const weekFuelMap = state.weeklyExtraFuelCosts?.[ym] || {};
  const weeks = ['Semana 1', 'Semana 2', 'Semana 3', 'Semana 4', 'Semana 5'];

  let totalWeeklyFuel = 0;
  let p1WeeklyFuel = 0;
  let p2WeeklyFuel = 0;

  const byWeek = {};
  weeks.forEach((weekLabel) => {
    const rawFuel = Math.max(0, Number(weekFuelMap[weekLabel] || 0));
    const weekItems = monthExtras.filter((i) => i.weekOfMonth === weekLabel);
    const weekRawGross = weekItems.reduce((a, i) => a + getBreakdown(i).rawGross, 0);
    const weekItemFuel = weekItems.reduce((a, i) => a + getBreakdown(i).fuelCost, 0);
    const weekItemStreet = weekItems.reduce((a, i) => a + getBreakdown(i).streetCost, 0);
    const weekItemMaint = weekItems.reduce((a, i) => a + getBreakdown(i).maintenanceReserve, 0);
    const weekLucroLivreSignedSum = weekItems.reduce((a, i) => {
      const bd = getBreakdown(i);
      // Lotes/tanques abertos com saldo parcial negativo não reduzem o lucro de itens já fechados na semana
      const val = i.status === 'received' ? bd.lucroLivreSigned : bd.lucroLivre;
      return a + val;
    }, 0);
    const weekReceivedLucroLivreSignedSum = weekItems
      .filter((i) => i.status === 'received')
      .reduce((a, i) => a + getBreakdown(i).lucroLivre, 0);

    const hasP1 = weekItems.some((i) => i.owner === 'partner1');
    const hasP2 = weekItems.some((i) => i.owner === 'partner2');
    let appliedFuel = rawFuel;
    if (ownerFilter === 'partner2' && hasP1 && !hasP2) appliedFuel = 0;
    if (ownerFilter === 'partner1' && hasP2 && !hasP1) appliedFuel = 0;
    if (ownerFilter === 'joint') appliedFuel = 0;

    totalWeeklyFuel += appliedFuel;

    const targetOwner = !hasP1 && hasP2 ? 'partner2' : 'partner1';
    if (targetOwner === 'partner1') {
      p1WeeklyFuel += appliedFuel;
    } else {
      p2WeeklyFuel += appliedFuel;
    }

    const totalWeekFuelAndCosts = Number((appliedFuel + weekItemFuel + weekItemStreet).toFixed(2));
    const weekLucroLivre = Math.max(0, Number((weekLucroLivreSignedSum - appliedFuel).toFixed(2)));
    const weekReceivedLucroLivre = Math.max(
      0,
      Number((weekReceivedLucroLivreSignedSum - appliedFuel).toFixed(2))
    );
    const weekPendingLucroLivre = Math.max(
      0,
      Number((weekLucroLivre - weekReceivedLucroLivre).toFixed(2))
    );
    const fuelCarryOver = Math.max(0, Number((appliedFuel - weekLucroLivreSignedSum).toFixed(2)));

    byWeek[weekLabel] = {
      weekLabel,
      count: weekItems.length,
      gross: Number(Math.max(0, weekLucroLivreSignedSum).toFixed(2)),
      rawGross: Number(weekRawGross.toFixed(2)),
      weeklyFuel: Number(appliedFuel.toFixed(2)),
      itemFuel: Number(weekItemFuel.toFixed(2)),
      itemStreetCost: Number(weekItemStreet.toFixed(2)),
      maintenanceReserve: Number(weekItemMaint.toFixed(2)),
      totalWeekCosts: totalWeekFuelAndCosts,
      fuelCarryOver,
      lucroLivre: weekLucroLivre,
      net: weekLucroLivre,
      receivedGross: Number(Math.max(0, weekReceivedLucroLivreSignedSum).toFixed(2)),
      receivedNet: weekReceivedLucroLivre,
      pendingNet: weekPendingLucroLivre,
      classesCount: weekItems
        .filter((i) => i.type === 'class')
        .reduce((a, i) => a + Number(i.hoursOrQty || 0), 0),
      uberDaysCount: weekItems
        .filter((i) => i.type === 'uber')
        .reduce((a, i) => a + Math.max(1, Number(i.daysCount || 1)), 0),
      targetOwner
    };
  });

  // Acumula P1, P2 e divide itens 'joint' (Casal / Conjunto) 50/50 com precisão de centavos
  let p1SignedLucroLivre = 0;
  let p2SignedLucroLivre = 0;
  let p1ReceivedSigned = 0;
  let p2ReceivedSigned = 0;
  let p1TitheableSigned = 0;
  let p2TitheableSigned = 0;
  let p1Maint = 0;
  let p2Maint = 0;
  let p1ReceivedMaint = 0;
  let p2ReceivedMaint = 0;
  let p1LinkedCostCoverage = 0;
  let p2LinkedCostCoverage = 0;

  monthExtras.forEach((i) => {
    const bd = getBreakdown(i);
    const isRec = i.status === 'received';
    const isTithe = isRec && i.applyTitheAndOffering !== false;
    // Lote aberto no Ceasa ou tanque em giro não gera saldo negativo que reduza lotes já fechados no mês
    const effectiveItemLucro = isRec ? bd.lucroLivre : bd.lucroLivre;

    const linkedFuel =
      isRec && i.fuelLinkToTransactions && bd.fuelCost > 0 ? bd.fuelCost : 0;
    const linkedLogs =
      isRec && Array.isArray(i.tankLogs)
        ? i.tankLogs
            .filter((l) => l && l.kind === 'expense' && l.linkToTransactions)
            .reduce((sum, l) => sum + Math.max(0, Number(l.amount) || 0), 0)
        : 0;
    const linkedCoverage = isRec
      ? Math.min(bd.rawGross, Number((linkedFuel + linkedLogs).toFixed(2)))
      : 0;

    if (i.owner === 'joint') {
      const sp = splitJointAmount(effectiveItemLucro);
      const spMaint = splitJointAmount(bd.maintenanceReserve);
      const spCov = splitJointAmount(linkedCoverage);
      p1SignedLucroLivre += sp.p1;
      p2SignedLucroLivre += sp.p2;
      p1Maint += spMaint.p1;
      p2Maint += spMaint.p2;
      if (isRec) {
        p1ReceivedSigned += sp.p1;
        p2ReceivedSigned += sp.p2;
        p1ReceivedMaint += spMaint.p1;
        p2ReceivedMaint += spMaint.p2;
        p1LinkedCostCoverage += spCov.p1;
        p2LinkedCostCoverage += spCov.p2;
      }
      if (isTithe) {
        p1TitheableSigned += sp.p1;
        p2TitheableSigned += sp.p2;
      }
    } else if (i.owner === 'partner2') {
      p2SignedLucroLivre += effectiveItemLucro;
      p2Maint += bd.maintenanceReserve;
      if (isRec) {
        p2ReceivedSigned += effectiveItemLucro;
        p2ReceivedMaint += bd.maintenanceReserve;
        p2LinkedCostCoverage += linkedCoverage;
      }
      if (isTithe) p2TitheableSigned += effectiveItemLucro;
    } else {
      p1SignedLucroLivre += effectiveItemLucro;
      p1Maint += bd.maintenanceReserve;
      if (isRec) {
        p1ReceivedSigned += effectiveItemLucro;
        p1ReceivedMaint += bd.maintenanceReserve;
        p1LinkedCostCoverage += linkedCoverage;
      }
      if (isTithe) p1TitheableSigned += effectiveItemLucro;
    }
  });

  // Lucro Livre do Mês (Ganhos - Custos Diretos/Abastecimentos/Compras de Frutas - Merendas/Embalagens)
  const p1LucroLivre = Math.max(0, Number((p1SignedLucroLivre - p1WeeklyFuel).toFixed(2)));
  const p2LucroLivre = Math.max(0, Number((p2SignedLucroLivre - p2WeeklyFuel).toFixed(2)));

  // Base de Dízimo e Oferta = EXATAMENTE o Lucro Livre recebido (fechado/sacado)
  const p1TitheableNet = Math.max(0, Number((p1TitheableSigned - p1WeeklyFuel).toFixed(2)));
  const p2TitheableNet = Math.max(0, Number((p2TitheableSigned - p2WeeklyFuel).toFixed(2)));

  p1Maint = Number(p1Maint.toFixed(2));
  p2Maint = Number(p2Maint.toFixed(2));
  p1ReceivedMaint = Number(p1ReceivedMaint.toFixed(2));
  p2ReceivedMaint = Number(p2ReceivedMaint.toFixed(2));

  // Valor líquido projetado vs. efetivamente fechado/recebido que entra no Saldo Livre do mês
  const p1Net = Math.max(0, Number((p1LucroLivre - p1Maint).toFixed(2)));
  const p2Net = Math.max(0, Number((p2LucroLivre - p2Maint).toFixed(2)));

  const p1ReceivedLucroLivre = Math.max(
    0,
    Number((p1ReceivedSigned - p1WeeklyFuel).toFixed(2))
  );
  const p2ReceivedLucroLivre = Math.max(
    0,
    Number((p2ReceivedSigned - p2WeeklyFuel).toFixed(2))
  );

  const p1ReceivedNet = Math.max(
    0,
    Number((p1ReceivedLucroLivre - p1ReceivedMaint + p1LinkedCostCoverage).toFixed(2))
  );
  const p2ReceivedNet = Math.max(
    0,
    Number((p2ReceivedLucroLivre - p2ReceivedMaint + p2LinkedCostCoverage).toFixed(2))
  );
  const totalLinkedCostCoverage = Number((p1LinkedCostCoverage + p2LinkedCostCoverage).toFixed(2));

  const totalRawGross = Number(
    monthExtras.reduce((a, i) => a + getBreakdown(i).rawGross, 0).toFixed(2)
  );
  const totalItemFuel = Number(
    monthExtras.reduce((a, i) => a + getBreakdown(i).fuelCost, 0).toFixed(2)
  );
  const totalStreetCost = Number(
    monthExtras.reduce((a, i) => a + getBreakdown(i).streetCost, 0).toFixed(2)
  );
  const totalMaintenanceReserve = Number((p1Maint + p2Maint).toFixed(2));

  const totalLucroLivre = Number((p1LucroLivre + p2LucroLivre).toFixed(2));
  const totalReceivedLucroLivre = Number((p1ReceivedLucroLivre + p2ReceivedLucroLivre).toFixed(2));
  const totalPendingLucroLivre = Math.max(
    0,
    Number((totalLucroLivre - totalReceivedLucroLivre).toFixed(2))
  );

  const totalGross = Number(Math.max(0, p1SignedLucroLivre + p2SignedLucroLivre).toFixed(2));
  const totalNet = Number((p1Net + p2Net).toFixed(2));
  const totalReceivedNet = Number((p1ReceivedNet + p2ReceivedNet).toFixed(2));
  const totalPendingNet = Math.max(0, Number((totalNet - totalReceivedNet).toFixed(2)));

  // 1. Resumo Uber
  const uberItems = monthExtras.filter((i) => i.type === 'uber');
  const uberGross = Number(uberItems.reduce((a, i) => a + getBreakdown(i).rawGross, 0).toFixed(2));
  const uberItemFuel = Number(
    uberItems.reduce((a, i) => a + getBreakdown(i).fuelCost, 0).toFixed(2)
  );
  const uberStreetCost = Number(
    uberItems.reduce((a, i) => a + getBreakdown(i).streetCost, 0).toFixed(2)
  );
  const uberMaintReserve = Number(
    uberItems.reduce((a, i) => a + getBreakdown(i).maintenanceReserve, 0).toFixed(2)
  );
  const uberPendingMaintTransfer = Number(
    uberItems
      .filter((i) => i.status === 'received' && !i.maintenanceTransferredToGoal)
      .reduce((a, i) => a + getBreakdown(i).maintenanceReserve, 0)
      .toFixed(2)
  );
  const uberDaysDriven = uberItems.reduce((a, i) => {
    const uniqueEarningDays = Array.isArray(i.tankLogs)
      ? new Set(i.tankLogs.filter((l) => l.kind === 'earning' && l.date).map((l) => l.date)).size
      : 0;
    const d = Math.max(uniqueEarningDays, Number(i.daysCount || 1));
    return a + (getBreakdown(i).rawGross > 0 ? d : 0);
  }, 0);
  const uberHours = Number(
    uberItems.reduce((a, i) => a + Math.max(0, Number(i.onlineHours || 0)), 0).toFixed(1)
  );
  const uberTrips = uberItems.reduce((a, i) => a + Math.max(0, parseInt(i.tripsCount, 10) || 0), 0);
  const uberKm = Number(
    uberItems.reduce((a, i) => a + Math.max(0, Number(i.kmDriven || 0)), 0).toFixed(1)
  );
  const uberLucroLivre = Math.max(
    0,
    Number((uberGross - uberItemFuel - uberStreetCost).toFixed(2))
  );
  const uberAfterMaint = Math.max(
    0,
    Number((uberLucroLivre - uberMaintReserve).toFixed(2))
  );

  const uberSummary = {
    count: uberItems.length,
    daysDriven: uberDaysDriven,
    gross: uberGross,
    fuel: uberItemFuel,
    streetCost: uberStreetCost,
    maintenanceReserve: uberMaintReserve,
    pendingMaintenanceTransfer: uberPendingMaintTransfer,
    lucroLivre: uberLucroLivre,
    operationalNet: uberLucroLivre,
    freeNet: uberAfterMaint,
    totalHours: uberHours,
    totalTrips: uberTrips,
    totalKm: uberKm,
    netPerDay: uberDaysDriven > 0 ? Number((uberLucroLivre / uberDaysDriven).toFixed(2)) : 0,
    netPerHour: uberHours > 0 ? Number((uberLucroLivre / uberHours).toFixed(2)) : 0,
    grossPerKm: uberKm > 0 ? Number((uberGross / uberKm).toFixed(2)) : 0,
    netPerKm: uberKm > 0 ? Number((uberLucroLivre / uberKm).toFixed(2)) : 0,
    fuelPct: uberGross > 0 ? Math.round(((uberItemFuel + uberStreetCost) / uberGross) * 100) : 0
  };

  // 2. Resumo Venda de Frutas (Spread)
  const fruitItems = monthExtras.filter((i) => i.type === 'fruits');
  const fruitsSalesGross = Number(
    fruitItems.reduce((a, i) => a + getBreakdown(i).rawGross, 0).toFixed(2)
  );
  const fruitsPurchaseCost = Number(
    fruitItems.reduce((a, i) => a + getBreakdown(i).fuelCost, 0).toFixed(2)
  );
  const fruitsExtraCost = Number(
    fruitItems.reduce((a, i) => a + getBreakdown(i).streetCost, 0).toFixed(2)
  );
  const fruitsTotalCost = Number((fruitsPurchaseCost + fruitsExtraCost).toFixed(2));
  const fruitsSpreadSigned = Number((fruitsSalesGross - fruitsTotalCost).toFixed(2));
  const fruitsLucroLivre = Math.max(0, fruitsSpreadSigned);
  const fruitsSummary = {
    count: fruitItems.length,
    totalSales: fruitsSalesGross,
    purchaseCost: fruitsPurchaseCost,
    extraCost: fruitsExtraCost,
    totalCost: fruitsTotalCost,
    spreadSigned: fruitsSpreadSigned,
    lucroLivre: fruitsLucroLivre,
    roiPct: fruitsTotalCost > 0 ? Math.round((fruitsLucroLivre / fruitsTotalCost) * 100) : 0,
    marginPct: fruitsSalesGross > 0 ? Math.round((fruitsLucroLivre / fruitsSalesGross) * 100) : 0
  };

  // 3. Resumo Comissões TikTok & Lojas Virtuais
  const commItems = monthExtras.filter(
    (i) => i.type === 'commission' || i.type === 'sale' || i.type === 'service'
  );
  const commReceived = Number(
    commItems
      .filter((i) => i.status === 'received')
      .reduce((a, i) => a + getBreakdown(i).lucroLivre, 0)
      .toFixed(2)
  );
  const commPending = Number(
    commItems
      .filter((i) => i.status !== 'received')
      .reduce((a, i) => a + getBreakdown(i).lucroLivre, 0)
      .toFixed(2)
  );
  const commTotal = Number((commReceived + commPending).toFixed(2));
  const commissionsSummary = {
    count: commItems.length,
    received: commReceived,
    pending: commPending,
    lucroLivre: commTotal
  };

  // 4. Resumo Aulas Particulares
  const classItems = monthExtras.filter((i) => i.type === 'class');
  const classHours = Number(
    classItems.reduce((a, i) => a + Math.max(0, Number(i.hoursOrQty || 0)), 0).toFixed(1)
  );
  const classLucroLivre = Math.max(
    0,
    Number(
      (
        classItems.reduce((a, i) => a + getBreakdown(i).lucroLivreSigned, 0) - totalWeeklyFuel
      ).toFixed(2)
    )
  );
  const classReceived = Number(
    classItems
      .filter((i) => i.status === 'received')
      .reduce((a, i) => a + getBreakdown(i).lucroLivre, 0)
      .toFixed(2)
  );
  const classPending = Number(
    classItems
      .filter((i) => i.status !== 'received')
      .reduce((a, i) => a + getBreakdown(i).lucroLivre, 0)
      .toFixed(2)
  );
  const classesSummary = {
    count: classItems.length,
    totalHours: classHours,
    lucroLivre: classLucroLivre,
    received: classReceived,
    pending: classPending
  };

  return {
    byWeek,
    totalWeeklyFuel: Number(totalWeeklyFuel.toFixed(2)),
    totalItemFuel,
    totalStreetCost,
    totalMaintenanceReserve,
    totalRawGross,
    totalLucroLivre,
    totalReceivedLucroLivre,
    totalPendingLucroLivre,
    totalGross,
    totalNet,
    totalReceivedNet,
    totalPendingNet,
    totalLinkedCostCoverage,
    p1LucroLivre,
    p2LucroLivre,
    p1Net,
    p2Net,
    p1ReceivedNet,
    p2ReceivedNet,
    p1TitheableNet,
    p2TitheableNet,
    p1PendingNet: Math.max(0, Number((p1Net - p1ReceivedNet).toFixed(2))),
    p2PendingNet: Math.max(0, Number((p2Net - p2ReceivedNet).toFixed(2))),
    uberSummary,
    fruitsSummary,
    commissionsSummary,
    classesSummary
  };
}

export function syncMonthIncomeAndTitheTransactions(state, targetYearMonth) {
  if (!state || !state.couple) return state?.transactions || [];
  const ym = targetYearMonth || state.selectedMonth || '2026-11';
  const effective = getEffectiveMonthIncome(state, ym);
  const p1Sal = effective.partner1Income;
  const p2Sal = effective.partner2Income;
  const don = effective.donationAmount;
  const couple = state.couple;

  let newTransactions = [...(state.transactions || [])];
  const isPastOrCurrentRef = ym <= '2026-11';

  // 1. Salário Partner 1
  const tx1Title = `Salário Mensal — ${couple.partner1Name || 'Wesley'}`;
  const p1TxIndex = newTransactions.findIndex(
    (t) =>
      t.type === 'income' &&
      t.dueDate?.startsWith(ym) &&
      t.owner === 'partner1' &&
      isAutoSalaryTransaction(t)
  );
  if (p1Sal > 0) {
    if (p1TxIndex >= 0) {
      newTransactions[p1TxIndex] = {
        ...newTransactions[p1TxIndex],
        title: tx1Title,
        amount: p1Sal
      };
    } else {
      newTransactions.push({
        id: `tx-inc-p1-${ym}`,
        title: tx1Title,
        type: 'income',
        category: 'salario',
        amount: p1Sal,
        dueDate: `${ym}-05`,
        paidDate: isPastOrCurrentRef ? `${ym}-05` : '',
        status: isPastOrCurrentRef ? 'paid' : 'pending',
        owner: 'partner1',
        paidBy: 'partner1',
        paymentMethod: 'PIX'
      });
    }
  } else if (p1TxIndex >= 0) {
    newTransactions.splice(p1TxIndex, 1);
  }

  // 2. Salário Partner 2
  const tx2Title = `Salário Mensal — ${couple.partner2Name || 'Beatriz'}`;
  const p2TxIndex = newTransactions.findIndex(
    (t) =>
      t.type === 'income' &&
      t.dueDate?.startsWith(ym) &&
      t.owner === 'partner2' &&
      isAutoSalaryTransaction(t)
  );
  if (p2Sal > 0) {
    if (p2TxIndex >= 0) {
      newTransactions[p2TxIndex] = {
        ...newTransactions[p2TxIndex],
        title: tx2Title,
        amount: p2Sal
      };
    } else {
      newTransactions.push({
        id: `tx-inc-p2-${ym}`,
        title: tx2Title,
        type: 'income',
        category: 'salario',
        amount: p2Sal,
        dueDate: `${ym}-05`,
        paidDate: isPastOrCurrentRef ? `${ym}-05` : '',
        status: isPastOrCurrentRef ? 'paid' : 'pending',
        owner: 'partner2',
        paidBy: 'partner2',
        paymentMethod: 'PIX'
      });
    }
  } else if (p2TxIndex >= 0) {
    newTransactions.splice(p2TxIndex, 1);
  }

  // 3. Primícias (Dízimo + Ofertas) sobre Salário + Renda Extra Recebida Líquida (após gasolina semanal)
  const tithePct = couple.titheEnabled ? Number(couple.tithePercent ?? 10) : 0;
  const p1OffPct = couple.titheEnabled ? Number(couple.partner1OfferingPercent ?? 5) : 0;
  const p2OffPct = couple.titheEnabled ? Number(couple.partner2OfferingPercent ?? 5) : 0;

  const extraSummary = getMonthlyExtraNetSummary(state, ym);
  const p1Extra = couple.includeExtraInTithe ? extraSummary.p1TitheableNet : 0;
  const p2Extra = couple.includeExtraInTithe ? extraSummary.p2TitheableNet : 0;

  const p1TitheTotal = Number((((p1Sal + p1Extra) * (tithePct + p1OffPct)) / 100).toFixed(2));
  const p2TitheTotal = Number((((p2Sal + p2Extra) * (tithePct + p2OffPct)) / 100).toFixed(2));

  // Dízimo Partner 1
  const p1DizIdx = newTransactions.findIndex(
    (t) =>
      t.category === 'dizimo' &&
      t.dueDate?.startsWith(ym) &&
      t.owner === 'partner1' &&
      (t.id === 'tx-diz-1' || t.id === `tx-diz-p1-${ym}` || t.title?.includes('Dízimo'))
  );
  const p1DizTitle = `Dízimo (${tithePct}%) + Oferta (${p1OffPct}%) — ${couple.partner1Name || 'Wesley'}`;
  if (couple.titheEnabled && p1TitheTotal > 0) {
    if (p1DizIdx >= 0) {
      newTransactions[p1DizIdx] = {
        ...newTransactions[p1DizIdx],
        title: p1DizTitle,
        amount: p1TitheTotal
      };
    } else {
      newTransactions.push({
        id: `tx-diz-p1-${ym}`,
        title: p1DizTitle,
        type: 'expense',
        category: 'dizimo',
        amount: p1TitheTotal,
        dueDate: `${ym}-06`,
        paidDate: isPastOrCurrentRef ? `${ym}-06` : '',
        status: isPastOrCurrentRef ? 'paid' : 'pending',
        owner: 'partner1',
        paidBy: 'partner1',
        paymentMethod: 'PIX'
      });
    }
  } else if (p1DizIdx >= 0) {
    newTransactions.splice(p1DizIdx, 1);
  }

  // Dízimo Partner 2
  const p2DizIdx = newTransactions.findIndex(
    (t) =>
      t.category === 'dizimo' &&
      t.dueDate?.startsWith(ym) &&
      t.owner === 'partner2' &&
      (t.id === 'tx-diz-2' || t.id === `tx-diz-p2-${ym}` || t.title?.includes('Dízimo'))
  );
  const p2DizTitle = `Dízimo (${tithePct}%) + Oferta (${p2OffPct}%) — ${couple.partner2Name || 'Beatriz'}`;
  if (couple.titheEnabled && p2TitheTotal > 0) {
    if (p2DizIdx >= 0) {
      newTransactions[p2DizIdx] = {
        ...newTransactions[p2DizIdx],
        title: p2DizTitle,
        amount: p2TitheTotal
      };
    } else {
      newTransactions.push({
        id: `tx-diz-p2-${ym}`,
        title: p2DizTitle,
        type: 'expense',
        category: 'dizimo',
        amount: p2TitheTotal,
        dueDate: `${ym}-06`,
        paidDate: isPastOrCurrentRef ? `${ym}-06` : '',
        status: isPastOrCurrentRef ? 'paid' : 'pending',
        owner: 'partner2',
        paidBy: 'partner2',
        paymentMethod: 'PIX'
      });
    }
  } else if (p2DizIdx >= 0) {
    newTransactions.splice(p2DizIdx, 1);
  }

  // 4. Doação Especial / Caridade
  const donIdx = newTransactions.findIndex(
    (t) =>
      t.id === `tx-don-${ym}` ||
      (t.category === 'dizimo' && t.title?.includes('Doações Especiais') && t.dueDate?.startsWith(ym))
  );
  if (don > 0) {
    if (donIdx >= 0) {
      newTransactions[donIdx] = { ...newTransactions[donIdx], amount: don };
    } else {
      newTransactions.push({
        id: `tx-don-${ym}`,
        title: `Doações Especiais & Caridade — ${getMonthLabel(ym)}`,
        type: 'expense',
        category: 'dizimo',
        amount: don,
        dueDate: `${ym}-10`,
        paidDate: '',
        status: 'pending',
        owner: 'joint',
        paidBy: 'partner1',
        paymentMethod: 'PIX'
      });
    }
  } else if (donIdx >= 0) {
    newTransactions.splice(donIdx, 1);
  }

  // 5. Contas Fixas Recorrentes Contínuas (sem data final / isIndefinite) e limpeza de provisões automáticas futuras não editadas
  const nowDate = new Date();
  const realCurrentYm = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2, '0')}`;
  const keepThroughYm = ym >= realCurrentYm ? ym : realCurrentYm;

  for (let i = newTransactions.length - 1; i >= 0; i--) {
    const t = newTransactions[i];
    if (!t.dueDate || t.status === 'paid' || t.alreadyFundedInCdi || t.isCustomEdited) {
      continue;
    }
    const txYm = t.dueDate.slice(0, 7);
    if (txYm <= keepThroughYm) continue;

    const txIdStr = String(t.id || '');
    const isAutoIndef =
      t.isIndefiniteRecurrence ||
      txIdStr.startsWith('tx-indef-') ||
      txIdStr.startsWith('tx-rec-');

    if (isAutoIndef) {
      const parentComm = (state.commitments || []).find((c) => c.id === t.commitmentId);
      const hasCustomAmount =
        parentComm &&
        Number(parentComm.monthlyAmount) > 0 &&
        Math.abs(Number(t.amount || 0) - Number(parentComm.monthlyAmount)) > 0.009;
      if (!hasCustomAmount && (!parentComm || parentComm.isIndefinite)) {
        newTransactions.splice(i, 1);
      }
      continue;
    }

    const isAutoIncomeOrTithe =
      txIdStr.startsWith('tx-inc-') ||
      txIdStr.startsWith('tx-diz-') ||
      txIdStr.startsWith('tx-don-');
    if (isAutoIncomeOrTithe) {
      const hasMonthIncomeOverride = Boolean(state.monthlyIncomes?.[txYm]);
      const hasMonthExtras = (state.extraIncomes || []).some(
        (e) => e.date && e.date.startsWith(txYm)
      );
      if (!hasMonthIncomeOverride && !hasMonthExtras) {
        newTransactions.splice(i, 1);
      }
    }
  }

  const indefiniteComms = (state.commitments || []).filter(
    (c) =>
      c.type === 'recurring' &&
      c.isIndefinite &&
      c.active !== false &&
      (!c.startDate || c.startDate.slice(0, 7) <= ym)
  );
  indefiniteComms.forEach((c) => {
    const existsInYm = newTransactions.some(
      (t) => t.commitmentId === c.id && t.dueDate && t.dueDate.startsWith(ym)
    );
    if (!existsInYm) {
      const day = c.dueDay || Number((c.startDate || '').split('-')[2]) || 10;
      const linkedRegular = newTransactions
        .filter((t) => t.commitmentId === c.id && t.installmentNumber !== 0 && Number(t.amount) > 0)
        .map((t) => Number(t.amount));
      const baseSample = linkedRegular.length > 0 ? Math.min(...linkedRegular) : 0;
      const amt = Number(c.monthlyAmount || baseSample || c.totalAmount || 0);
      if (amt > 0) {
        newTransactions.push({
          id: `tx-indef-${c.id}-${ym}`,
          commitmentId: c.id,
          title: c.title,
          type: 'expense',
          category: c.category || 'saude',
          amount: amt,
          dueDate: buildSafeDueDate(ym, day),
          paidDate: '',
          status: 'pending',
          owner: c.owner || 'joint',
          paidBy: c.paidBy || (c.owner === 'partner2' ? 'partner2' : 'partner1'),
          paymentMethod: c.paymentMethod || 'PIX',
          cardId: c.paymentMethod === 'Cartão de Crédito' ? c.cardId || '' : '',
          installmentNumber: 1,
          isIndefiniteRecurrence: true
        });
      }
    }
  });

  return newTransactions;
}

export function computeAnnualCashFlow(state, cashFlowYear, cashFlowFilter = 'all') {
  const months = [
    'Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun',
    'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'
  ];
  const transactions = state?.transactions || [];
  const commitments = state?.commitments || [];
  const couple = state?.couple || {};
  const ownerFilter = state?.ownerFilter || 'all';

  const filteredTransactions = transactions.filter((tx) => {
    if (ownerFilter === 'all') return true;
    return tx.owner === ownerFilter;
  });

  const activeIndefiniteComms = commitments.filter(
    (c) => c.type === 'recurring' && c.isIndefinite && c.active !== false
  );

  const values = months.map((label, idx) => {
    const ym = `${cashFlowYear}-${String(idx + 1).padStart(2, '0')}`;
    const allMonthExpenses = transactions.filter(
      (t) => t.type === 'expense' && t.dueDate && t.dueDate.startsWith(ym)
    );
    const list = filteredTransactions.filter(
      (t) => t.type === 'expense' && t.dueDate && t.dueDate.startsWith(ym)
    );
    const filteredList = list.filter((t) => {
      if (cashFlowFilter === 'paid') return t.status === 'paid';
      if (cashFlowFilter === 'pending') return t.status === 'pending';
      return true;
    });
    let sum = filteredList.reduce((acc, t) => acc + Number(t.amount || 0), 0);

    // Projeta contas fixas contínuas (♾️ Fixa Mensal) ainda não materializadas nos meses futuros do gráfico anual
    let projectedIndefCount = 0;
    const isPastOrCurrentRef = ym <= '2026-11';
    const autoProjStatus = isPastOrCurrentRef ? 'paid' : 'pending';

    activeIndefiniteComms.forEach((c) => {
      if (c.startDate && c.startDate.slice(0, 7) > ym) return;
      const alreadyMaterialized = allMonthExpenses.some((t) => t.commitmentId === c.id);
      if (alreadyMaterialized) return;
      const amt = Number(c.monthlyAmount || c.totalAmount || 0);
      if (amt <= 0) return;
      projectedIndefCount += 1;
      const cOwner = c.owner || 'joint';
      const matchesOwner = ownerFilter === 'all' || cOwner === ownerFilter;
      const matchesStatus = cashFlowFilter === 'all' || cashFlowFilter === autoProjStatus;
      if (matchesOwner && matchesStatus) {
        sum += amt;
      }
    });

    // Se o mês possui compromissos ativos mas ainda não foi visitado na Sidebar (sem tx-diz materializado),
    // somar a primícia prevista do mês para manter consistência 100% estável no gráfico anual
    const hasMaterializedAutoTithe = allMonthExpenses.some((t) =>
      isAutoTitheOrDonationTransaction(t)
    );
    const hasAnyActivityInMonth = allMonthExpenses.length > 0 || projectedIndefCount > 0;
    if (couple.titheEnabled && !hasMaterializedAutoTithe && hasAnyActivityInMonth) {
      if (cashFlowFilter === 'all' || cashFlowFilter === autoProjStatus) {
        const eff = getEffectiveMonthIncome(state, ym);
        const tithePct = Number(couple.tithePercent ?? 10);
        const p1OffPct = Number(couple.partner1OfferingPercent ?? 5);
        const p2OffPct = Number(couple.partner2OfferingPercent ?? 5);
        const mExtraSummary = getMonthlyExtraNetSummary(state, ym);
        const p1Ex = couple.includeExtraInTithe ? mExtraSummary.p1TitheableNet : 0;
        const p2Ex = couple.includeExtraInTithe ? mExtraSummary.p2TitheableNet : 0;
        const p1TitheVal = Number(
          (((eff.partner1Income + p1Ex) * (tithePct + p1OffPct)) / 100).toFixed(2)
        );
        const p2TitheVal = Number(
          (((eff.partner2Income + p2Ex) * (tithePct + p2OffPct)) / 100).toFixed(2)
        );
        if (ownerFilter === 'all' || ownerFilter === 'partner1') sum += p1TitheVal;
        if (ownerFilter === 'all' || ownerFilter === 'partner2') sum += p2TitheVal;
      }
    }

    // Receita projetada do mês (Salários efetivos + Renda Extra líquida recebida + Receitas avulsas)
    const effIncome = getEffectiveMonthIncome(state, ym);
    let baseSal = effIncome.partner1Income + effIncome.partner2Income;
    if (ownerFilter === 'partner1') baseSal = effIncome.partner1Income;
    if (ownerFilter === 'partner2') baseSal = effIncome.partner2Income;
    if (ownerFilter === 'joint') baseSal = effIncome.partner1Income + effIncome.partner2Income;

    const extraNet = getMonthlyExtraNetSummary(state, ym, ownerFilter);
    const adhocInc = filteredTransactions
      .filter((t) => t.type === 'income' && t.dueDate && t.dueDate.startsWith(ym) && !isAutoSalaryTransaction(t))
      .reduce((acc, t) => acc + Number(t.amount || 0), 0);

    const projectedIncome = Number((baseSal + extraNet.totalReceivedNet + adhocInc).toFixed(2));
    const cdiSummary = getMonthlyCdiReserveSummary(transactions, ym, ownerFilter);
    const cleanSum = Number(sum.toFixed(2));
    const projectedFreeBalance = Number(
      (projectedIncome - cleanSum + cdiSummary.netBudgetDelta).toFixed(2)
    );

    // Marcos de Alívio de Caixa: parcelamentos com data final neste mês (liberam caixa a partir do próximo mês)
    const endingCommitments = commitments
      .filter((c) => {
        if (!c || c.isIndefinite || c.active === false) return false;
        const cOwner = c.owner || 'joint';
        if (ownerFilter !== 'all' && cOwner !== ownerFilter) return false;
        const linked = transactions
          .filter((t) => t.commitmentId === c.id && t.installmentNumber > 0 && t.dueDate)
          .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
        const lastTx = linked[linked.length - 1];
        const effectiveEndYm = (lastTx?.dueDate || c.endDate || '').slice(0, 7);
        return effectiveEndYm === ym;
      })
      .map((c) => {
        const linked = transactions
          .filter((t) => t.commitmentId === c.id && t.installmentNumber > 0)
          .sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));
        const lastAmt = linked.length > 0 ? Number(linked[linked.length - 1].amount || 0) : 0;
        const monthlyRelief = Number(
          (
            lastAmt ||
            Number(c.monthlyAmount || 0) ||
            (Number(c.installmentsCount) > 0
              ? (Number(c.totalAmount || 0) - Number(c.downPayment || 0)) / Number(c.installmentsCount)
              : 0)
          ).toFixed(2)
        );
        return {
          id: c.id,
          title: c.title,
          monthlyRelief
        };
      })
      .filter((item) => item.monthlyRelief > 0);

    const monthReliefUnlocked = Number(
      endingCommitments.reduce((acc, item) => acc + item.monthlyRelief, 0).toFixed(2)
    );

    return {
      label,
      ym,
      sum: cleanSum,
      projectedIncome,
      cdiNetDelta: cdiSummary.netBudgetDelta,
      projectedFreeBalance,
      endingCommitments,
      monthReliefUnlocked
    };
  });

  const activeMonths = values.filter((v) => v.sum > 0);
  const totalYearVolume = values.reduce((acc, v) => acc + v.sum, 0);
  const avgActiveMonth = activeMonths.length > 0 ? totalYearVolume / activeMonths.length : 0;
  const peakMonth = values.reduce(
    (max, cur) => (cur.sum > max.sum ? cur : max),
    { label: '-', sum: 0 }
  );

  const reliefMilestones = values
    .filter((v) => v.endingCommitments && v.endingCommitments.length > 0)
    .map((v) => ({
      endingYm: v.ym,
      endingMonthLabel: v.label,
      reliefStartsYm: shiftYearMonth(v.ym, 1),
      reliefStartsLabel: getMonthLabel(shiftYearMonth(v.ym, 1)),
      monthlyRelief: v.monthReliefUnlocked,
      commitments: v.endingCommitments
    }));

  return {
    months,
    values,
    activeMonthsCount: activeMonths.length,
    totalYearVolume,
    avgActiveMonth,
    peakMonth,
    reliefMilestones
  };
}

export function computeProjectedMonthSnapshot(state, ym) {
  const year = (ym || '2026-11').slice(0, 4);
  const annual = computeAnnualCashFlow(state, year, 'all');
  const found = annual.values.find((v) => v.ym === ym);
  if (found) return found;
  return {
    label: getMonthLabel(ym),
    ym,
    sum: 0,
    projectedIncome: 0,
    cdiNetDelta: 0,
    projectedFreeBalance: 0,
    endingCommitments: [],
    monthReliefUnlocked: 0
  };
}

export function simulatePurchaseImpact(state, simInput = {}) {
  const rawAmount = Math.max(0, Number(simInput.amount) || 0);
  const count = Math.max(1, Math.min(48, parseInt(simInput.installmentsCount, 10) || 1));
  const valueMode = simInput.valueMode === 'monthly' ? 'monthly' : 'total';
  // Regra de Ouro #1: Proibição de Entrada Órfã — se hasDownPayment estiver desmarcado, entrada é 0!
  const hasDownPayment = Boolean(simInput.hasDownPayment && count > 1);
  const rawDown = hasDownPayment ? Math.max(0, Number(simInput.downPayment) || 0) : 0;

  const totalAmount =
    valueMode === 'monthly'
      ? Number((rawAmount * count + rawDown).toFixed(2))
      : Number(rawAmount.toFixed(2));

  const effectiveDownPayment = hasDownPayment
    ? Math.min(Number(rawDown.toFixed(2)), Math.max(0, Number((totalAmount - 0.01).toFixed(2))))
    : 0;
  const financedAmount = Math.max(0, Number((totalAmount - effectiveDownPayment).toFixed(2)));

  const paymentMethod = simInput.paymentMethod || 'Cartão de Crédito';
  const cards = state?.cards || [];
  const selectedCard =
    paymentMethod === 'Cartão de Crédito'
      ? cards.find((c) => c.id === simInput.cardId) || cards[0] || null
      : null;

  const basePurchaseDate =
    simInput.purchaseDate || `${state?.selectedMonth || '2026-11'}-10`;
  const firstDueDate =
    simInput.firstDueDate ||
    (selectedCard
      ? computeCardInvoiceDueDate(basePurchaseDate, selectedCard).dueDate
      : basePurchaseDate);

  const schedule =
    financedAmount > 0
      ? generateInstallmentSchedule(financedAmount, count, firstDueDate)
      : [];

  // Soma exata de todas as parcelas + entrada = totalAmount (Regra de Ouro #1)
  const scheduleSum = Number(
    (
      effectiveDownPayment +
      schedule.reduce((acc, item) => acc + Number(item.amount || 0), 0)
    ).toFixed(2)
  );

  // Impacto no Limite Tomado do Cartão (soma de todas as parcelas pendentes em todos os meses)
  let cardImpact = null;
  if (selectedCard) {
    const selectedMonth = state?.selectedMonth || '2026-11';
    const currentUsedLimit = Number(
      (state?.transactions || [])
        .filter((t) => {
          if (t.type !== 'expense' || t.cardId !== selectedCard.id || t.status !== 'pending') {
            return false;
          }
          const isIndef =
            t.isIndefiniteRecurrence ||
            String(t.id || '').startsWith('tx-indef-') ||
            String(t.id || '').startsWith('tx-rec-');
          if (isIndef && t.dueDate && t.dueDate.slice(0, 7) > selectedMonth) {
            return false;
          }
          return true;
        })
        .reduce((acc, t) => acc + Number(t.amount || 0), 0)
        .toFixed(2)
    );
    const limit = Number(selectedCard.limit || 0);
    const currentAvailableLimit = Math.max(0, Number((limit - currentUsedLimit).toFixed(2)));
    const blockedByPurchase = financedAmount; // Entrada à vista (Pix) não prende limite do cartão
    const afterAvailableLimit = Number((limit - currentUsedLimit - blockedByPurchase).toFixed(2));
    cardImpact = {
      cardId: selectedCard.id,
      cardName: selectedCard.name,
      limit,
      currentUsedLimit,
      currentAvailableLimit,
      blockedByPurchase,
      afterAvailableLimit: Math.max(0, afterAvailableLimit),
      rawAfterAvailableLimit: afterAvailableLimit,
      exceedsLimit: limit > 0 && afterAvailableLimit < 0
    };
  }

  // Impacto mês a mês durante a vigência da compra
  const additionsByYm = {};
  if (effectiveDownPayment > 0) {
    const downYm = basePurchaseDate.slice(0, 7);
    additionsByYm[downYm] = Number(((additionsByYm[downYm] || 0) + effectiveDownPayment).toFixed(2));
  }
  schedule.forEach((inst) => {
    const ym = inst.dueDate.slice(0, 7);
    additionsByYm[ym] = Number(((additionsByYm[ym] || 0) + inst.amount).toFixed(2));
  });

  const affectedYms = Object.keys(additionsByYm).sort();
  const annualCache = {};
  const getYearFlow = (yr) => {
    if (!annualCache[yr]) {
      annualCache[yr] = computeAnnualCashFlow(state, yr, 'all');
    }
    return annualCache[yr];
  };

  const savingsTarget = Number(state?.couple?.monthlySavingsTarget || 0);

  const monthlyProjections = affectedYms.map((ym) => {
    const yr = ym.slice(0, 4);
    const flow = getYearFlow(yr);
    const monthEntry = flow.values.find((v) => v.ym === ym) || {
      ym,
      sum: 0,
      projectedIncome: 0,
      projectedFreeBalance: 0
    };
    const addedExpense = additionsByYm[ym] || 0;
    const currentFreeBalance = monthEntry.projectedFreeBalance;
    const afterFreeBalance = Number((currentFreeBalance - addedExpense).toFixed(2));
    return {
      ym,
      monthLabel: getMonthLabel(ym),
      projectedIncome: monthEntry.projectedIncome,
      currentExpense: monthEntry.sum,
      addedExpense,
      afterExpense: Number((monthEntry.sum + addedExpense).toFixed(2)),
      currentFreeBalance,
      afterFreeBalance,
      isNegative: afterFreeBalance < 0,
      belowSavingsTarget: savingsTarget > 0 && afterFreeBalance >= 0 && afterFreeBalance < savingsTarget
    };
  });

  const negativeMonths = monthlyProjections.filter((m) => m.isNegative);
  const tightMonths = monthlyProjections.filter((m) => m.belowSavingsTarget);
  const exceedsCard = Boolean(cardImpact?.exceedsLimit);

  let verdict = 'comfortable';
  if (totalAmount <= 0) {
    verdict = 'idle';
  } else if (negativeMonths.length > 0 || exceedsCard) {
    verdict = 'negative';
  } else if (tightMonths.length > 0) {
    verdict = 'tight';
  }

  return {
    totalAmount,
    effectiveDownPayment,
    financedAmount,
    installmentsCount: count,
    monthlyInstallment: schedule[0]?.amount || 0,
    firstDueDate,
    endDate: schedule[schedule.length - 1]?.dueDate || firstDueDate,
    schedule,
    scheduleSum,
    cardImpact,
    monthlyProjections,
    negativeMonthsCount: negativeMonths.length,
    tightMonthsCount: tightMonths.length,
    savingsTarget,
    verdict
  };
}

