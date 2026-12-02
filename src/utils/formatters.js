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

export function computeUberItemBreakdown(item) {
  if (!item) {
    return {
      rawGross: 0,
      fuelCost: 0,
      streetCost: 0,
      lucroLivreSigned: 0,
      lucroLivre: 0,
      maintenanceReservePct: 0,
      maintenanceReserve: 0,
      netAfterMaintSigned: 0
    };
  }

  const logs = Array.isArray(item.tankLogs) ? item.tankLogs : null;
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

  const baseGross = logs
    ? Math.max(0, Number(item.initialGrossAmount || 0))
    : item.grossAmount !== undefined
    ? Math.max(0, Number(item.grossAmount || 0))
    : Math.max(0, Number(item.amount || 0)) + Math.max(0, Number(item.fuelCost || 0));

  const baseStreet = logs
    ? Math.max(0, Number(item.initialStreetCost || 0))
    : Math.max(0, Number(item.extraStreetCost || 0));

  const rawGross = Number((baseGross + logsEarnings).toFixed(2));
  const fuelCost = Number(Math.max(0, Number(item.fuelCost || 0)).toFixed(2));
  const streetCost = Number((baseStreet + logsExpenses).toFixed(2));

  // Lucro Livre = Ganhos Recebidos - Abastecimento - Gastos do Dia (Merendas/Rua)
  const lucroLivreSigned = Number((rawGross - fuelCost - streetCost).toFixed(2));
  const lucroLivre = Math.max(0, lucroLivreSigned);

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
    lucroLivreSigned,
    lucroLivre,
    maintenanceReservePct,
    maintenanceReserve,
    netAfterMaintSigned
  };
}

export function getMonthlyExtraNetSummary(state, ym, ownerFilter = 'all') {
  const monthExtras = (state.extraIncomes || []).filter((i) => {
    if (!i.date || !i.date.startsWith(ym)) return false;
    if (ownerFilter === 'partner1' && i.owner !== 'partner1') return false;
    if (ownerFilter === 'partner2' && i.owner !== 'partner2') return false;
    if (ownerFilter === 'joint') return false;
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
    const weekLucroLivreSignedSum = weekItems.reduce(
      (a, i) => a + getBreakdown(i).lucroLivreSigned,
      0
    );
    const weekReceivedLucroLivreSignedSum = weekItems
      .filter((i) => i.status === 'received')
      .reduce((a, i) => a + getBreakdown(i).lucroLivreSigned, 0);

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
    // Lucro Livre da Semana (base limpa para Dízimo, Oferta e Reserva de Manutenção)
    const weekLucroLivre = Math.max(0, Number((weekLucroLivreSignedSum - appliedFuel).toFixed(2)));
    const weekReceivedLucroLivre = Math.max(
      0,
      Math.min(weekLucroLivre, Number((weekReceivedLucroLivreSignedSum - appliedFuel).toFixed(2)))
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

  const sumLucroLivreBy = (pred) =>
    monthExtras.filter(pred).reduce((a, i) => a + getBreakdown(i).lucroLivreSigned, 0);

  const sumMaintBy = (pred) =>
    monthExtras.filter(pred).reduce((a, i) => a + getBreakdown(i).maintenanceReserve, 0);

  const p1SignedLucroLivre = sumLucroLivreBy((i) => i.owner === 'partner1');
  const p2SignedLucroLivre = sumLucroLivreBy((i) => i.owner === 'partner2');
  const p1ReceivedSigned = sumLucroLivreBy(
    (i) => i.owner === 'partner1' && i.status === 'received'
  );
  const p2ReceivedSigned = sumLucroLivreBy(
    (i) => i.owner === 'partner2' && i.status === 'received'
  );
  const p1TitheableSigned = sumLucroLivreBy(
    (i) => i.owner === 'partner1' && i.status === 'received' && i.applyTitheAndOffering !== false
  );
  const p2TitheableSigned = sumLucroLivreBy(
    (i) => i.owner === 'partner2' && i.status === 'received' && i.applyTitheAndOffering !== false
  );

  // Lucro Livre do Mês (Ganhos - Abastecimentos - Gastos nos Dias/Merendas)
  const p1LucroLivre = Math.max(0, Number((p1SignedLucroLivre - p1WeeklyFuel).toFixed(2)));
  const p2LucroLivre = Math.max(0, Number((p2SignedLucroLivre - p2WeeklyFuel).toFixed(2)));

  // Base de Dízimo e Oferta = EXATAMENTE o Lucro Livre recebido (sem descontar a Reserva de Manutenção antes!)
  const p1TitheableNet = Math.max(0, Number((p1TitheableSigned - p1WeeklyFuel).toFixed(2)));
  const p2TitheableNet = Math.max(0, Number((p2TitheableSigned - p2WeeklyFuel).toFixed(2)));

  const p1Maint = sumMaintBy((i) => i.owner === 'partner1');
  const p2Maint = sumMaintBy((i) => i.owner === 'partner2');

  // Valor líquido que entra no orçamento doméstico após separar a Reserva de Manutenção do Carro
  const p1Net = Math.max(0, Number((p1LucroLivre - p1Maint).toFixed(2)));
  const p2Net = Math.max(0, Number((p2LucroLivre - p2Maint).toFixed(2)));

  const p1ReceivedLucroLivre = Math.max(
    0,
    Math.min(p1LucroLivre, Number((p1ReceivedSigned - p1WeeklyFuel).toFixed(2)))
  );
  const p2ReceivedLucroLivre = Math.max(
    0,
    Math.min(p2LucroLivre, Number((p2ReceivedSigned - p2WeeklyFuel).toFixed(2)))
  );

  const p1ReceivedNet = Math.max(0, Math.min(p1Net, Number((p1ReceivedLucroLivre - p1Maint).toFixed(2))));
  const p2ReceivedNet = Math.max(0, Math.min(p2Net, Number((p2ReceivedLucroLivre - p2Maint).toFixed(2))));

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

  // Resumo específico da operação de Uber / Apps de Transporte no mês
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
      .filter((i) => !i.maintenanceTransferredToGoal)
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
    uberSummary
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

  // 5. Contas Fixas Recorrentes Contínuas (sem data final / isIndefinite)
  // Remove lançamentos automáticos pendentes de contas contínuas em meses futuros (> ym) para nunca acumular saldo infinito ao apenas navegar pelos meses
  for (let i = newTransactions.length - 1; i >= 0; i--) {
    const t = newTransactions[i];
    const isAutoIndef =
      t.isIndefiniteRecurrence ||
      String(t.id || '').startsWith('tx-indef-') ||
      String(t.id || '').startsWith('tx-rec-');
    if (
      isAutoIndef &&
      t.status === 'pending' &&
      t.dueDate &&
      t.dueDate.slice(0, 7) > ym
    ) {
      const parentComm = (state.commitments || []).find((c) => c.id === t.commitmentId);
      if (!parentComm || parentComm.isIndefinite) {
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

