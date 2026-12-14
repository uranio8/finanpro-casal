import React, { useState, useMemo, useEffect } from 'react';
import {
  formatCurrency,
  formatDateBR,
  getMonthLabel,
  getMonthlyExtraNetSummary,
  getAutoWeekOfMonth,
  getNextUberWorkWeek,
  getTankClosedDate,
  computeUberItemBreakdown,
  splitJointAmount
} from '../utils/formatters';
import CurrencyInput from './CurrencyInput';

const WEEKS = ['Semana 1', 'Semana 2', 'Semana 3', 'Semana 4', 'Semana 5'];
const UBER_PLATFORMS = ['Uber', '99Pop', 'Uber + 99', 'InDrive', 'Múltiplos Apps'];
const STORE_PLATFORMS = [
  '🎵 TikTok Shop',
  '🧡 Shopee',
  '💛 Mercado Livre',
  '📦 Amazon',
  '👗 Shein',
  '🛒 Outra Loja Virtual'
];
const CEASA_FRUIT_QUICK_PICKS = [
  { name: '🍓 Morango', unit: 'kg' },
  { name: '🍇 Uva', unit: 'kg' },
  { name: '🍉 Melancia', unit: 'un' },
  { name: '🥭 Manga', unit: 'un' },
  { name: '🍍 Abacaxi', unit: 'un' },
  { name: '🍌 Banana', unit: 'kg' },
  { name: '🍎 Maçã', unit: 'kg' },
  { name: '🍈 Melão', unit: 'un' }
];
const FRUIT_UNITS = [
  { id: 'kg', label: 'kg' },
  { id: 'un', label: 'unid.' },
  { id: 'cx', label: 'caixa' },
  { id: 'bdj', label: 'bandeja' }
];
const UBER_EXPENSE_PRESETS = [
  '🍔 Merenda / Lanche',
  '💧 Água / Café',
  '🚿 Lavagem',
  '🔧 Calibragem / Outros'
];
const FRUIT_EXPENSE_PRESETS = [
  '🛍️ Embalagens / Potes',
  '🛵 Entrega / Gasolina',
  '🧊 Conservação / Sacolas',
  '📉 Perda / Outros'
];

const WEEKDAY_SHORT_PT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const WEEKDAY_FULL_PT = [
  'Domingo',
  'Segunda-feira',
  'Terça-feira',
  'Quarta-feira',
  'Quinta-feira',
  'Sexta-feira',
  'Sábado'
];

function getWeekdayInfo(isoDate) {
  if (!isoDate || typeof isoDate !== 'string') {
    return { short: '', full: '', dayMonth: '' };
  }
  const parts = isoDate.slice(0, 10).split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) {
    return { short: '', full: '', dayMonth: formatDateBR(isoDate).slice(0, 5) };
  }
  const [y, m, d] = parts;
  const localDt = new Date(y, m - 1, d);
  const dow = localDt.getDay();
  const dd = String(d).padStart(2, '0');
  const mm = String(m).padStart(2, '0');
  return {
    short: WEEKDAY_SHORT_PT[dow] || '',
    full: WEEKDAY_FULL_PT[dow] || '',
    dayMonth: `${dd}/${mm}`
  };
}

export default function ExtraIncomeView({
  state,
  onAddExtraIncome,
  onUpdateExtraIncome,
  onToggleExtraIncomeStatus,
  onBatchMarkExtraIncomesReceived,
  onUpdateCoupleSettings,
  onDeleteExtraIncome,
  onUpdateWeeklyExtraFuel,
  onSplitWeeklyExtraFuel,
  onSaveStudentProfile,
  onCarryFuelToNextMonth,
  onTransferUberMaintenanceToGoal,
  onAddUberTankLog,
  onUpdateUberTankLog,
  onRemoveUberTankLog,
  onToggleUberTankClosed
}) {
  const [activeSubTab, setActiveSubTab] = useState('overview'); // 'overview' | 'uber' | 'fruits' | 'commissions' | 'classes'
  const [saveStudent, setSaveStudent] = useState(false);
  const [selectedWeek, setSelectedWeek] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'received' | 'pending'
  const [search, setSearch] = useState('');
  const [editingExtraTarget, setEditingExtraTarget] = useState(false);
  const [extraTargetDraft, setExtraTargetDraft] = useState(
    () => Number(state?.couple?.monthlyExtraIncomeTarget || 0) || ''
  );
  const [copiedStudentId, setCopiedStudentId] = useState(null);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [showUberAdvanced, setShowUberAdvanced] = useState(false);

  // Barra rápida inline nos Cards de Uber e Remessas de Frutas
  const [quickBatchAction, setQuickBatchAction] = useState(null); // { itemId, editingLogId, itemType, kind: 'earning' | 'expense', date, label, amount, autoWeekdayLabel }
  const [batchTableExpanded, setBatchTableExpanded] = useState({});
  const [batchLogsExpanded, setBatchLogsExpanded] = useState({});
  const [expandedHistoryRows, setExpandedHistoryRows] = useState({});

  const { extraIncomes = [], savedStudents = [], selectedMonth, couple, ownerFilter } = state;

  const getSmartDefaultDate = () => {
    const now = new Date();
    const todayYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const todayStr = `${todayYm}-${String(now.getDate()).padStart(2, '0')}`;
    return selectedMonth === todayYm ? todayStr : `${selectedMonth}-05`;
  };

  const [form, setForm] = useState(() => {
    const dt = getSmartDefaultDate();
    return {
      title: '',
      type: 'uber', // 'uber' | 'fruits' | 'commission' | 'class'
      appPlatform: 'Uber',
      storePlatform: '🎵 TikTok Shop',
      fruitItems: [],
      uberGrossAmount: '',
      extraStreetCost: '',
      onlineHours: '',
      tripsCount: '',
      kmDriven: '',
      enableMaintenanceReserve: true,
      maintenanceReservePct: 10,
      studentOrClient: '',
      weekOfMonth: getAutoWeekOfMonth(dt),
      date: dt,
      hoursOrQty: 2,
      unitPrice: 90,
      fuelCost: '', // Usado p/ Abastecimento (Uber), Custo Compra Frutas (fruits) ou Gasolina Aula (class)
      owner: 'partner1',
      status: 'received',
      expectedReleaseDate: '',
      applyTitheAndOffering: true,
      notes: ''
    };
  });

  // Fechar modal / barra rápida ao pressionar tecla Escape (WCAG)
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (isModalOpen) {
          setIsModalOpen(false);
          setEditingId(null);
        }
        if (quickBatchAction) {
          setQuickBatchAction(null);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isModalOpen, quickBatchAction]);

  const openModalWithType = (type = 'uber') => {
    setEditingId(null);
    setShowUberAdvanced(false);
    const startDt = getSmartDefaultDate();
    const autoWeek =
      type === 'uber'
        ? getNextUberWorkWeek(extraIncomes, startDt)
        : getAutoWeekOfMonth(startDt);

    const defaultOwner =
      ownerFilter === 'joint'
        ? 'joint'
        : ownerFilter === 'partner2'
        ? 'partner2'
        : type === 'fruits' || type === 'commission'
        ? 'joint'
        : 'partner1';

    const defaultTitle =
      type === 'fruits'
        ? `🛒 Lote Ceasa — ${formatDateBR(startDt)}`
        : type === 'commission'
        ? 'Comissão TikTok Shop'
        : type === 'class'
        ? 'Aula Particular — '
        : '';

    const defaultFruitRows =
      type === 'fruits'
        ? [
            {
              id: `fr-${Date.now()}-1`,
              name: '🍓 Morango',
              boughtQty: 2,
              unit: 'kg',
              cost: '',
              initialSold: ''
            },
            {
              id: `fr-${Date.now()}-2`,
              name: '🍉 Melancia',
              boughtQty: 2,
              unit: 'un',
              cost: '',
              initialSold: ''
            }
          ]
        : [];

    setForm({
      title: defaultTitle,
      type,
      appPlatform: 'Uber',
      storePlatform: '🎵 TikTok Shop',
      fruitItems: defaultFruitRows,
      uberGrossAmount: '',
      extraStreetCost: '',
      onlineHours: '',
      tripsCount: '',
      kmDriven: '',
      enableMaintenanceReserve: type === 'uber',
      maintenanceReservePct: 10,
      studentOrClient: type === 'uber' ? 'Uber' : type === 'commission' ? '🎵 TikTok Shop' : '',
      weekOfMonth: autoWeek,
      date: startDt,
      closedDate: '',
      hoursOrQty: type === 'class' ? 2 : 1,
      unitPrice: type === 'class' ? 90 : 100,
      fuelCost: '',
      fuelPaymentMethod: 'PIX',
      fuelCardId: state?.cards?.[0]?.id || '',
      fuelLinkToTransactions: true,
      owner: defaultOwner,
      status: type === 'uber' || type === 'fruits' ? 'pending' : 'received',
      tankClosed: false,
      applyTitheAndOffering: true,
      notes: ''
    });
    setIsModalOpen(true);
  };

  const openEditModal = (item) => {
    setEditingId(item.id);
    const normalizedType =
      item.type === 'sale' || item.type === 'service' ? 'commission' : item.type || 'class';
    const isBatchType = normalizedType === 'uber' || normalizedType === 'fruits';
    const bd = computeUberItemBreakdown(item);
    const hasLogs = Array.isArray(item.tankLogs) && item.tankLogs.length > 0;
    const hasAdvanced =
      Boolean(item.onlineHours) ||
      Boolean(item.tripsCount) ||
      Boolean(item.kmDriven) ||
      Boolean(item.notes);

    const existingFruitRows =
      normalizedType === 'fruits'
        ? Array.isArray(item.fruitItems) && item.fruitItems.length > 0
          ? item.fruitItems.map((f) => ({
              id: f.id || `fr-${Math.random().toString(36).slice(2, 7)}`,
              name: f.name || '',
              boughtQty: f.boughtQty ?? '',
              unit: f.unit || 'kg',
              cost: f.cost ?? '',
              initialSold: f.initialSold ?? '',
              initialSoldQty: f.initialSoldQty ?? 0
            }))
          : [
              {
                id: `fr-${item.id}-1`,
                name: item.title || '🍓 Fruta',
                boughtQty: 1,
                unit: 'kg',
                cost: bd.fuelCost || '',
                initialSold: hasLogs ? '' : bd.rawGross || ''
              }
            ]
        : [];

    setShowUberAdvanced(hasAdvanced);
    setForm({
      title: item.title || '',
      type: normalizedType,
      appPlatform: item.appPlatform || 'Uber',
      storePlatform: item.storePlatform || item.studentOrClient || '🎵 TikTok Shop',
      fruitItems: existingFruitRows,
      uberGrossAmount:
        normalizedType === 'uber'
          ? hasLogs
            ? ''
            : bd.rawGross > 0
            ? bd.rawGross
            : ''
          : normalizedType === 'commission'
          ? bd.rawGross || ''
          : '',
      extraStreetCost: isBatchType
        ? hasLogs
          ? ''
          : bd.streetCost > 0
          ? bd.streetCost
          : ''
        : normalizedType === 'commission' && bd.streetCost > 0
        ? bd.streetCost
        : '',
      onlineHours: item.onlineHours || '',
      tripsCount: item.tripsCount || '',
      kmDriven: item.kmDriven || '',
      enableMaintenanceReserve: bd.maintenanceReservePct > 0 || bd.maintenanceReserve > 0,
      maintenanceReservePct: bd.maintenanceReservePct > 0 ? bd.maintenanceReservePct : 10,
      studentOrClient: item.studentOrClient || '',
      weekOfMonth: item.weekOfMonth || getAutoWeekOfMonth(item.date),
      date: item.date || getSmartDefaultDate(),
      closedDate: item.closedDate || '',
      hoursOrQty: item.hoursOrQty || 1,
      unitPrice: item.unitPrice || Math.max(0, Number(item.amount || 0)),
      fuelCost: bd.fuelCost > 0 ? bd.fuelCost : '',
      fuelPaymentMethod: item.fuelPaymentMethod || 'PIX',
      fuelCardId: item.fuelCardId || state?.cards?.[0]?.id || '',
      fuelLinkToTransactions: Boolean(item.fuelLinkToTransactions),
      owner: item.owner || 'partner1',
      status: item.status || 'received',
      applyTitheAndOffering: item.applyTitheAndOffering !== false,
      notes: item.notes || '',
      existingTankLogs: hasLogs ? item.tankLogs : null
    });
    setIsModalOpen(true);
  };

  // Filtra pelo mês ativo e pelo filtro de titularidade do topo (incluindo 'joint' = Casal!)
  const monthItems = useMemo(() => {
    return extraIncomes
      .filter((item) => {
        if (!item.date || !item.date.startsWith(selectedMonth)) return false;
        if (ownerFilter === 'partner1' && item.owner !== 'partner1') return false;
        if (ownerFilter === 'partner2' && item.owner !== 'partner2') return false;
        if (ownerFilter === 'joint' && item.owner !== 'joint') return false;
        return true;
      })
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [extraIncomes, selectedMonth, ownerFilter]);

  const monthUberTanks = useMemo(
    () => monthItems.filter((i) => i.type === 'uber').sort((a, b) => b.date.localeCompare(a.date)),
    [monthItems]
  );

  const monthFruitBatches = useMemo(
    () => monthItems.filter((i) => i.type === 'fruits').sort((a, b) => b.date.localeCompare(a.date)),
    [monthItems]
  );

  const monthCommissions = useMemo(
    () =>
      monthItems
        .filter((i) => i.type === 'commission' || i.type === 'sale' || i.type === 'service')
        .sort((a, b) => b.date.localeCompare(a.date)),
    [monthItems]
  );

  const monthClasses = useMemo(
    () => monthItems.filter((i) => i.type === 'class').sort((a, b) => b.date.localeCompare(a.date)),
    [monthItems]
  );

  // Calcula Dízimo, Oferta e Manutenção TODOS sobre o Lucro Livre (suportando Casal 50/50!)
  const computeItemSplitOnLucroLivre = (item) => {
    const bd = computeUberItemBreakdown(item);
    const lucroLivre = bd.lucroLivre;
    const maintReserve = bd.maintenanceReserve;

    if (
      lucroLivre <= 0 ||
      !couple.titheEnabled ||
      !couple.includeExtraInTithe ||
      item.applyTitheAndOffering === false
    ) {
      return {
        ...bd,
        tithe: 0,
        offering: 0,
        totalConsecrated: 0,
        finalCleanPocket: Number((bd.lucroLivreSigned - maintReserve).toFixed(2))
      };
    }

    const tithePct = Number(couple.tithePercent ?? 10);
    const p1OffPct = Number(couple.partner1OfferingPercent ?? 5);
    const p2OffPct = Number(couple.partner2OfferingPercent ?? 5);

    let tithe = 0;
    let offering = 0;

    if (item.owner === 'joint') {
      const sp = splitJointAmount(lucroLivre);
      tithe = Number((((sp.p1 + sp.p2) * tithePct) / 100).toFixed(2));
      offering = Number(((sp.p1 * p1OffPct + sp.p2 * p2OffPct) / 100).toFixed(2));
    } else {
      const offPct = item.owner === 'partner2' ? p2OffPct : p1OffPct;
      tithe = Number(((lucroLivre * tithePct) / 100).toFixed(2));
      offering = Number(((lucroLivre * offPct) / 100).toFixed(2));
    }

    const totalConsecrated = Number((tithe + offering).toFixed(2));
    const finalCleanPocket = Number((lucroLivre - totalConsecrated - maintReserve).toFixed(2));

    return {
      ...bd,
      tithe,
      offering,
      totalConsecrated,
      finalCleanPocket
    };
  };

  // Resumo geral e por sub-aba
  const extraNetSummary = useMemo(
    () => getMonthlyExtraNetSummary(state, selectedMonth, ownerFilter),
    [state, selectedMonth, ownerFilter]
  );

  const { uberSummary, fruitsSummary, commissionsSummary, classesSummary } = extraNetSummary;

  const metrics = useMemo(() => {
    const totalLucroLivre = extraNetSummary.totalLucroLivre;
    const totalMaintReserve = extraNetSummary.totalMaintenanceReserve;
    const totalWeeklyFuel = extraNetSummary.totalWeeklyFuel;
    const totalReceived = extraNetSummary.totalReceivedLucroLivre;
    const totalPending = extraNetSummary.totalPendingLucroLivre;
    const totalFuelAndStreetCost = Number(
      (extraNetSummary.totalItemFuel + extraNetSummary.totalStreetCost + totalWeeklyFuel).toFixed(2)
    );

    const tithePct =
      couple.titheEnabled && couple.includeExtraInTithe ? Number(couple.tithePercent ?? 10) : 0;
    const p1OffPct =
      couple.titheEnabled && couple.includeExtraInTithe
        ? Number(couple.partner1OfferingPercent ?? 5)
        : 0;
    const p2OffPct =
      couple.titheEnabled && couple.includeExtraInTithe
        ? Number(couple.partner2OfferingPercent ?? 5)
        : 0;

    const p1Tithe = Number(((extraNetSummary.p1TitheableNet * tithePct) / 100).toFixed(2));
    const p1Offering = Number(((extraNetSummary.p1TitheableNet * p1OffPct) / 100).toFixed(2));
    const p2Tithe = Number(((extraNetSummary.p2TitheableNet * tithePct) / 100).toFixed(2));
    const p2Offering = Number(((extraNetSummary.p2TitheableNet * p2OffPct) / 100).toFixed(2));

    const totalTithe = Number((p1Tithe + p2Tithe).toFixed(2));
    const totalOffering = Number((p1Offering + p2Offering).toFixed(2));
    const totalConsecrated = Number((totalTithe + totalOffering).toFixed(2));
    const totalCleanPocket = Math.max(
      0,
      Number((totalLucroLivre - totalConsecrated - totalMaintReserve).toFixed(2))
    );

    return {
      totalLucroLivre,
      totalMaintReserve,
      totalWeeklyFuel,
      totalReceived,
      totalPending,
      totalFuelAndStreetCost,
      totalTithe,
      totalOffering,
      totalConsecrated,
      totalCleanPocket
    };
  }, [couple, extraNetSummary]);

  const weeklySummary = useMemo(() => {
    const tithePct =
      couple.titheEnabled && couple.includeExtraInTithe ? Number(couple.tithePercent ?? 10) : 0;
    return WEEKS.map((weekLabel) => {
      const w = extraNetSummary.byWeek[weekLabel];
      const offPct =
        couple.titheEnabled && couple.includeExtraInTithe
          ? Number(
              w.targetOwner === 'partner2'
                ? couple.partner2OfferingPercent ?? 5
                : couple.partner1OfferingPercent ?? 5
            )
          : 0;
      const weekTitheAndOffering = Number(((w.lucroLivre * (tithePct + offPct)) / 100).toFixed(2));
      return {
        weekLabel,
        count: w.count,
        gross: w.rawGross,
        weeklyFuel: w.weeklyFuel,
        itemFuel: w.itemFuel,
        itemStreetCost: w.itemStreetCost,
        maintenanceReserve: w.maintenanceReserve,
        fuelCarryOver: w.fuelCarryOver,
        total: w.lucroLivre,
        received: w.receivedNet,
        pending: w.pendingNet,
        classesCount: w.classesCount,
        weekTitheAndOffering
      };
    });
  }, [extraNetSummary, couple]);

  const filteredTableItems = useMemo(() => {
    return monthItems.filter((item) => {
      if (activeSubTab === 'uber' && item.type !== 'uber') return false;
      if (activeSubTab === 'fruits' && item.type !== 'fruits') return false;
      if (
        activeSubTab === 'commissions' &&
        item.type !== 'commission' &&
        item.type !== 'sale' &&
        item.type !== 'service'
      ) {
        return false;
      }
      if (activeSubTab === 'classes' && item.type !== 'class') return false;

      if (selectedWeek !== 'all' && item.weekOfMonth !== selectedWeek) return false;
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (search) {
        const q = search.toLowerCase();
        if (
          !item.title.toLowerCase().includes(q) &&
          !(item.studentOrClient || '').toLowerCase().includes(q) &&
          !(item.appPlatform || '').toLowerCase().includes(q) &&
          !(item.storePlatform || '').toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [monthItems, activeSubTab, selectedWeek, statusFilter, search]);

  // Cálculos ao vivo no Modal para qualquer tipo ('uber' | 'fruits' | 'commission' | 'class')
  const modalPreview = useMemo(() => {
    let fuelOrPurchase = Math.max(0, Number(form.fuelCost) || 0);
    const typedStreet = Math.max(0, Number(form.extraStreetCost) || 0);

    let gross = 0;
    let street = typedStreet;

    if (form.type === 'class') {
      gross = Number(((Number(form.hoursOrQty) || 0) * (Number(form.unitPrice) || 0)).toFixed(2));
      street = 0;
    } else if (form.type === 'commission') {
      gross = Math.max(0, Number(form.uberGrossAmount) || 0);
    } else if (form.type === 'fruits') {
      const existingLogs = Array.isArray(form.existingTankLogs) ? form.existingTankLogs : null;
      const logsEarn = existingLogs
        ? existingLogs.filter((l) => l.kind === 'earning').reduce((a, l) => a + Number(l.amount || 0), 0)
        : 0;
      const logsExp = existingLogs
        ? existingLogs.filter((l) => l.kind === 'expense').reduce((a, l) => a + Number(l.amount || 0), 0)
        : 0;
      const rows = Array.isArray(form.fruitItems) ? form.fruitItems : [];
      fuelOrPurchase = Number(
        rows.reduce((a, r) => a + Math.max(0, Number(r.cost || 0)), 0).toFixed(2)
      );
      const rowsInitialSold = rows.reduce(
        (a, r) => a + Math.max(0, Number(r.initialSold || 0)),
        0
      );
      gross = Number((rowsInitialSold + logsEarn).toFixed(2));
      street = Number((logsExp + typedStreet).toFixed(2));
    } else {
      // 'uber'
      const existingLogs = Array.isArray(form.existingTankLogs) ? form.existingTankLogs : null;
      const logsEarn = existingLogs
        ? existingLogs.filter((l) => l.kind === 'earning').reduce((a, l) => a + Number(l.amount || 0), 0)
        : 0;
      const logsExp = existingLogs
        ? existingLogs.filter((l) => l.kind === 'expense').reduce((a, l) => a + Number(l.amount || 0), 0)
        : 0;
      gross = Number((logsEarn + Math.max(0, Number(form.uberGrossAmount) || 0)).toFixed(2));
      street = Number((logsExp + typedStreet).toFixed(2));
    }

    const totalCost = Number((fuelOrPurchase + street).toFixed(2));
    const lucroLivreSigned = Number((gross - totalCost).toFixed(2));
    const lucroLivre = Math.max(0, lucroLivreSigned);
    const roiPct = totalCost > 0 ? Math.round((lucroLivre / totalCost) * 100) : 0;

    const maintPct =
      form.type === 'uber' && form.enableMaintenanceReserve
        ? Math.max(0, Math.min(50, Number(form.maintenanceReservePct) || 0))
        : 0;
    const maintReserve = Number(((lucroLivre * maintPct) / 100).toFixed(2));

    let titheAndOffering = 0;
    if (couple.titheEnabled && couple.includeExtraInTithe && form.applyTitheAndOffering && lucroLivre > 0) {
      const tithePct = Number(couple.tithePercent ?? 10);
      const p1OffPct = Number(couple.partner1OfferingPercent ?? 5);
      const p2OffPct = Number(couple.partner2OfferingPercent ?? 5);
      if (form.owner === 'joint') {
        const sp = splitJointAmount(lucroLivre);
        titheAndOffering = Number(
          (((sp.p1 + sp.p2) * tithePct + sp.p1 * p1OffPct + sp.p2 * p2OffPct) / 100).toFixed(2)
        );
      } else {
        const offPct = form.owner === 'partner2' ? p2OffPct : p1OffPct;
        titheAndOffering = Number(((lucroLivre * (tithePct + offPct)) / 100).toFixed(2));
      }
    }

    const cleanPocket = Number((lucroLivre - titheAndOffering - maintReserve).toFixed(2));

    return {
      gross,
      fuel: fuelOrPurchase,
      street,
      totalCost,
      lucroLivreSigned,
      lucroLivre,
      roiPct,
      titheAndOffering,
      maintReserve,
      cleanPocket
    };
  }, [form, couple]);

  const handleSubmit = (e) => {
    e.preventDefault();
    const autoWeek = getAutoWeekOfMonth(form.date);

    // 1. UBER OU VENDA DE FRUTAS (MODELO DE LOTE / DIÁRIO)
    if (form.type === 'uber' || form.type === 'fruits') {
      const isFruits = form.type === 'fruits';
      const cleanedFruitItems = isFruits
        ? (form.fruitItems || [])
            .filter((f) => (f.name || '').trim() || Number(f.cost) > 0 || Number(f.initialSold) > 0)
            .map((f, idx) => ({
              id: f.id || `fr-${Date.now()}-${idx}`,
              name: (f.name || '').trim() || `Fruta ${idx + 1}`,
              boughtQty: Math.max(0, Number(f.boughtQty) || 0),
              unit: f.unit || 'kg',
              cost: Number(Math.max(0, Number(f.cost) || 0).toFixed(2)),
              initialSold: Number(Math.max(0, Number(f.initialSold) || 0).toFixed(2)),
              initialSoldQty: Math.max(0, Number(f.initialSoldQty) || 0)
            }))
        : undefined;

      if (isFruits && (!cleanedFruitItems || cleanedFruitItems.length === 0)) return;
      if (!isFruits && modalPreview.fuel <= 0 && modalPreview.gross <= 0 && modalPreview.street <= 0) {
        return;
      }

      const baseLogs = Array.isArray(form.existingTankLogs) ? [...form.existingTankLogs] : [];
      const typedGross = !isFruits ? Math.max(0, Number(form.uberGrossAmount) || 0) : 0;
      const typedStreet = Math.max(0, Number(form.extraStreetCost) || 0);

      if (typedGross > 0) {
        baseLogs.push({
          id: `tlog-earn-${Date.now()}`,
          date: form.date,
          kind: 'earning',
          label: `💰 Ganhos ${form.appPlatform || 'Uber'}`,
          amount: typedGross
        });
      }
      if (typedStreet > 0) {
        baseLogs.push({
          id: `tlog-exp-${Date.now() + 1}`,
          date: form.date,
          kind: 'expense',
          label: isFruits ? '🛍️ Embalagens / Ida Ceasa' : '🍔 Merenda / Rua',
          amount: typedStreet
        });
      }

      const maintPct =
        !isFruits && form.enableMaintenanceReserve
          ? Math.max(0, Number(form.maintenanceReservePct) || 0)
          : 0;

      const autoTitle =
        form.title.trim() ||
        (isFruits
          ? `🛒 Lote Ceasa — ${formatDateBR(form.date)}`
          : `Tanque ${form.appPlatform || 'Uber'} — ${formatDateBR(form.date)}`);

      const draftItem = {
        ...form,
        title: autoTitle,
        weekOfMonth: form.weekOfMonth || autoWeek,
        closedDate: form.closedDate || '',
        studentOrClient: isFruits
          ? cleanedFruitItems.map((f) => f.name).join(', ')
          : form.appPlatform || 'Uber',
        fruitItems: cleanedFruitItems,
        initialGrossAmount: 0,
        initialStreetCost: 0,
        tankLogs: baseLogs,
        fuelCost: modalPreview.fuel,
        purchaseCost: isFruits ? modalPreview.fuel : undefined,
        onlineHours: !isFruits && Number(form.onlineHours) > 0 ? Number(form.onlineHours) : 0,
        tripsCount: !isFruits && parseInt(form.tripsCount, 10) > 0 ? parseInt(form.tripsCount, 10) : 0,
        kmDriven: !isFruits && Number(form.kmDriven) > 0 ? Number(form.kmDriven) : 0,
        maintenanceReservePct: maintPct
      };
      delete draftItem.existingTankLogs;

      const bd = computeUberItemBreakdown(draftItem);
      const finalPayload = {
        ...draftItem,
        fuelCost: bd.fuelCost,
        purchaseCost: isFruits ? bd.fuelCost : undefined,
        grossAmount: bd.rawGross,
        extraStreetCost: bd.streetCost,
        maintenanceReserveAmount: bd.maintenanceReserve,
        amount: bd.lucroLivreSigned
      };

      if (editingId && onUpdateExtraIncome) {
        onUpdateExtraIncome({ id: editingId, ...finalPayload });
      } else {
        onAddExtraIncome(finalPayload);
      }

      setIsModalOpen(false);
      setEditingId(null);
      return;
    }

    // 2. COMISSÕES TIKTOK & LOJAS VIRTUAIS
    if (form.type === 'commission') {
      if (modalPreview.gross <= 0) return;
      const storeName = form.storePlatform || '🎵 TikTok Shop';
      const commPayload = {
        ...form,
        title: form.title.trim() || `Comissão ${storeName}`,
        storePlatform: storeName,
        studentOrClient: storeName,
        weekOfMonth: form.weekOfMonth || autoWeek,
        hoursOrQty: 1,
        unitPrice: modalPreview.gross,
        grossAmount: modalPreview.gross,
        fuelCost: 0,
        extraStreetCost: modalPreview.street,
        maintenanceReservePct: 0,
        maintenanceReserveAmount: 0,
        amount: modalPreview.lucroLivreSigned
      };
      delete commPayload.existingTankLogs;

      if (editingId && onUpdateExtraIncome) {
        onUpdateExtraIncome({ id: editingId, ...commPayload });
      } else {
        onAddExtraIncome(commPayload);
      }

      setIsModalOpen(false);
      setEditingId(null);
      return;
    }

    // 3. AULAS PARTICULARES
    if (!form.title.trim() || modalPreview.gross <= 0) return;

    const classPayload = {
      ...form,
      weekOfMonth: form.weekOfMonth || autoWeek,
      hoursOrQty: Number(form.hoursOrQty) || 1,
      unitPrice: Number(form.unitPrice) || modalPreview.gross,
      grossAmount: modalPreview.gross,
      fuelCost: modalPreview.fuel,
      extraStreetCost: 0,
      maintenanceReservePct: 0,
      maintenanceReserveAmount: 0,
      amount: modalPreview.lucroLivre
    };
    delete classPayload.existingTankLogs;

    if (editingId && onUpdateExtraIncome) {
      onUpdateExtraIncome({ id: editingId, ...classPayload });
    } else {
      onAddExtraIncome(classPayload);
    }

    if (
      saveStudent &&
      form.type === 'class' &&
      form.studentOrClient.trim() &&
      onSaveStudentProfile
    ) {
      onSaveStudentProfile({
        name: form.studentOrClient.trim(),
        defaultTitle: form.title.trim(),
        unitPrice: Number(form.unitPrice) || 90
      });
    }

    setSaveStudent(false);
    setIsModalOpen(false);
    setEditingId(null);
  };

  const getBatchFruitOptions = (item, splitObj = null) => {
    if (Array.isArray(item?.fruitItems) && item.fruitItems.length > 0) {
      if (Array.isArray(splitObj?.fruitBreakdown) && splitObj.fruitBreakdown.length > 0) {
        return splitObj.fruitBreakdown.map((fr) => ({
          id: fr.id,
          name: fr.name,
          unit: fr.unit || 'kg',
          displayLabel: `${fr.name} (${
            fr.boughtQty > 0 ? `restam ${fr.remainingQty} ${fr.unit}` : fr.unit || 'kg'
          })`
        }));
      }
      return item.fruitItems.map((fr) => ({
        id: fr.id,
        name: fr.name,
        unit: fr.unit || 'kg',
        displayLabel: `${fr.name} (${fr.unit || 'kg'})`
      }));
    }

    // Fallback para lotes antigos criados antes da lista de frutas
    const fallbackList = [];
    if (item?.title && !item.title.startsWith('🛒 Lote Ceasa')) {
      fallbackList.push({
        id: '__legacy_main__',
        name: item.title,
        unit: 'kg',
        displayLabel: `${item.title} (kg)`
      });
    }
    CEASA_FRUIT_QUICK_PICKS.forEach((p, idx) => {
      if (!fallbackList.some((f) => f.name.toLowerCase() === p.name.toLowerCase())) {
        fallbackList.push({
          id: `__pick_${idx}__`,
          name: p.name,
          unit: p.unit,
          displayLabel: `${p.name} (${p.unit})`
        });
      }
    });
    return fallbackList;
  };

  const handleOpenQuickBatchBar = (item, kind, preselectedFruit = null) => {
    const isFruits = item.type === 'fruits';
    const fruitOptions = isFruits ? getBatchFruitOptions(item) : [];
    const firstFruit = preselectedFruit || fruitOptions[0] || null;
    const realFruitId =
      firstFruit?.id && !String(firstFruit.id).startsWith('__') ? firstFruit.id : null;
    const defaultDt = getSmartDefaultDate();
    const wk = getWeekdayInfo(defaultDt);
    const isAutoUberDayLabel = !isFruits && kind === 'earning';

    setQuickBatchAction({
      itemId: item.id,
      editingLogId: null,
      itemType: item.type,
      appPlatform: item.appPlatform || 'Uber',
      kind,
      autoWeekdayLabel: isAutoUberDayLabel,
      selectedOptionId: kind === 'earning' && firstFruit ? firstFruit.id : '',
      fruitId: kind === 'earning' ? realFruitId : null,
      unit: kind === 'earning' && firstFruit ? firstFruit.unit || 'kg' : '',
      qtySold: '',
      date: defaultDt,
      label:
        kind === 'expense'
          ? isFruits
            ? '🛍️ Embalagens / Potes'
            : '🍔 Merenda / Lanche'
          : firstFruit
          ? firstFruit.name
          : isFruits
          ? '🍓 Morango'
          : `Corridas — ${wk.full || item.appPlatform || 'Uber'}`,
      amount: '',
      paymentMethod: 'PIX',
      cardId: state?.cards?.[0]?.id || '',
      linkToTransactions: !isFruits && kind === 'expense'
    });
  };

  const handleEditBatchLog = (item, logEntry) => {
    if (!item || !logEntry) return;
    const isFruits = item.type === 'fruits';
    const fruitOptions = isFruits ? getBatchFruitOptions(item) : [];
    const matchedOpt =
      fruitOptions.find((o) => o.id === logEntry.fruitId) ||
      fruitOptions.find((o) => o.name === logEntry.label) ||
      fruitOptions[0] ||
      null;

    setQuickBatchAction({
      itemId: item.id,
      editingLogId: logEntry.id,
      itemType: item.type,
      appPlatform: item.appPlatform || 'Uber',
      kind: logEntry.kind === 'expense' ? 'expense' : 'earning',
      autoWeekdayLabel: false,
      selectedOptionId:
        logEntry.kind === 'earning' && matchedOpt ? matchedOpt.id : '',
      fruitId: logEntry.fruitId || null,
      unit: logEntry.unit || matchedOpt?.unit || 'kg',
      qtySold: Number(logEntry.qtySold) > 0 ? logEntry.qtySold : '',
      date: logEntry.date || item.date || getSmartDefaultDate(),
      label: logEntry.label || '',
      amount: Number(logEntry.amount || 0),
      paymentMethod: logEntry.paymentMethod || 'PIX',
      cardId: logEntry.cardId || state?.cards?.[0]?.id || '',
      linkToTransactions: Boolean(logEntry.linkToTransactions)
    });
  };

  const handleSaveQuickBatchLog = (e) => {
    e.preventDefault();
    if (!quickBatchAction || Number(quickBatchAction.amount) <= 0) return;
    const payload = {
      date: quickBatchAction.date,
      kind: quickBatchAction.kind,
      fruitId: quickBatchAction.fruitId || null,
      qtySold: Number(quickBatchAction.qtySold) > 0 ? Number(quickBatchAction.qtySold) : 0,
      unit: quickBatchAction.unit || '',
      label: quickBatchAction.label,
      amount: Number(quickBatchAction.amount),
      ...(quickBatchAction.kind === 'expense'
        ? {
            paymentMethod: quickBatchAction.paymentMethod || 'PIX',
            cardId:
              quickBatchAction.paymentMethod === 'Cartão de Crédito'
                ? quickBatchAction.cardId || ''
                : '',
            linkToTransactions: Boolean(quickBatchAction.linkToTransactions)
          }
        : {})
    };
    if (quickBatchAction.editingLogId && onUpdateUberTankLog) {
      onUpdateUberTankLog(quickBatchAction.itemId, quickBatchAction.editingLogId, payload);
    } else if (onAddUberTankLog) {
      onAddUberTankLog(quickBatchAction.itemId, payload);
    }
    setQuickBatchAction(null);
  };

  const handleDeleteClick = (item) => {
    if (window.confirm(`Deseja realmente excluir o registro "${item.title}"?`)) {
      onDeleteExtraIncome(item.id);
    }
  };

  const renderOwnerBadge = (owner) => (
    <span className={`owner-badge ${owner || 'partner1'}`}>
      {owner === 'joint'
        ? '🏠 Casal'
        : owner === 'partner2'
        ? couple.partner2Name
        : couple.partner1Name}
    </span>
  );

  // Extrato organizado em 2 colunas (Entradas por Dia vs. Gastos do Tanque/Lote)
  const renderOrganizedTankLedger = (batch, split, logs, isFruits, options = {}) => {
    const sortedEarningLogs = [...logs]
      .filter((l) => l.kind !== 'expense')
      .sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    const sortedExpenseLogs = [...logs]
      .filter((l) => l.kind === 'expense')
      .sort((a, b) => (a.date || '').localeCompare(b.date || ''));

    const uniqueEarningDates = Array.from(
      new Set(sortedEarningLogs.map((l) => l.date).filter(Boolean))
    );
    const weekdaySummary = uniqueEarningDates
      .map((dt) => getWeekdayInfo(dt).short)
      .filter(Boolean)
      .join(', ');

    const isCollapsible = options.collapsible !== false;
    const isExpanded = !isCollapsible
      ? true
      : batchLogsExpanded[batch.id] !== undefined
      ? batchLogsExpanded[batch.id]
      : true;

    const fuelDateInfo = getWeekdayInfo(batch.date);
    const totalCosts = Number((split.fuelCost + split.streetCost).toFixed(2));

    return (
      <div className="tank-ledger-wrap">
        {isCollapsible && (
          <div className="tank-ledger-header">
            <div className="tank-ledger-summary-text">
              <i className="fa-solid fa-list-check" style={{ color: 'var(--primary)' }}></i>
              <span>
                <strong>
                  {isFruits
                    ? `${sortedEarningLogs.length} venda(s)`
                    : `${uniqueEarningDates.length || sortedEarningLogs.length} ${
                        (uniqueEarningDates.length || sortedEarningLogs.length) === 1
                          ? 'dia rodado'
                          : 'dias rodados'
                      }`}
                </strong>
                {weekdaySummary ? ` (${weekdaySummary})` : ''}
                {' · '}
                <span>
                  {sortedExpenseLogs.length}{' '}
                  {isFruits
                    ? 'custo(s) extra(s)'
                    : sortedExpenseLogs.length === 1
                    ? 'merenda/gasto'
                    : 'merendas/gastos'}
                </span>
              </span>
            </div>
            <button
              type="button"
              className="btn-link"
              style={{ fontSize: '12px', padding: 0 }}
              onClick={() =>
                setBatchLogsExpanded((prev) => ({
                  ...prev,
                  [batch.id]: !isExpanded
                }))
              }
            >
              {isExpanded ? 'Recolher lançamentos ▴' : 'Mostrar lançamentos ▾'}
            </button>
          </div>
        )}

        {isExpanded && (
          <div className="tank-ledger-grid">
            {/* COLUNA 1: ENTRADAS / DIAS RODADOS */}
            <div className="tank-ledger-col">
              <div className="tank-ledger-col-head">
                <span>
                  {isFruits ? '💰 Vendas Registradas' : '💰 Ganhos por Dia Rodado'}
                  {uniqueEarningDates.length > 0 && !isFruits && (
                    <small> ({uniqueEarningDates.length}d)</small>
                  )}
                </span>
                <strong className="text-emerald font-mono-val">
                  + {formatCurrency(split.rawGross)}
                </strong>
              </div>

              {sortedEarningLogs.length === 0 ? (
                <div className="tank-ledger-empty">
                  {isFruits
                    ? 'Nenhuma venda lançada ainda neste lote.'
                    : 'Nenhuma corrida lançada ainda neste tanque.'}
                </div>
              ) : (
                <div className="tank-ledger-list">
                  {sortedEarningLogs.map((lg) => {
                    const wk = getWeekdayInfo(lg.date);
                    const isEditingThis =
                      quickBatchAction?.itemId === batch.id &&
                      quickBatchAction?.editingLogId === lg.id;
                    return (
                      <div
                        key={lg.id}
                        className={`tank-ledger-row ${isEditingThis ? 'editing' : ''}`}
                      >
                        <div className="tank-ledger-row-left">
                          <span className="tank-day-badge emerald">
                            {wk.short ? `${wk.short} · ${wk.dayMonth}` : wk.dayMonth}
                          </span>
                          <span className="tank-ledger-label" title={lg.label}>
                            {lg.label}
                            {Number(lg.qtySold) > 0 ? ` (${lg.qtySold} ${lg.unit || ''})` : ''}
                          </span>
                        </div>
                        <div className="tank-ledger-row-right">
                          <strong className="text-emerald font-mono-val">
                            +{formatCurrency(lg.amount)}
                          </strong>
                          {!options.readOnlyActions && (
                            <span className="tank-row-actions">
                              {onUpdateUberTankLog && (
                                <button
                                  type="button"
                                  className="tank-mini-btn"
                                  title="Editar este lançamento"
                                  onClick={() => handleEditBatchLog(batch, lg)}
                                >
                                  <i className="fa-solid fa-pen"></i>
                                </button>
                              )}
                              {onRemoveUberTankLog && (
                                <button
                                  type="button"
                                  className="tank-mini-btn danger"
                                  title="Remover este lançamento"
                                  onClick={() => onRemoveUberTankLog(batch.id, lg.id)}
                                >
                                  ×
                                </button>
                              )}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* COLUNA 2: GASTOS & CUSTOS DESTE TANQUE / LOTE */}
            <div className="tank-ledger-col">
              <div className="tank-ledger-col-head">
                <span>{isFruits ? '🛒 Custos & Embalagens' : '🍔 Gastos Deste Tanque'}</span>
                <strong className="text-amber font-mono-val">
                  - {formatCurrency(totalCosts)}
                </strong>
              </div>

              <div className="tank-ledger-list">
                {split.fuelCost > 0 && (
                  <div className="tank-ledger-row fuel-base-row">
                    <div className="tank-ledger-row-left">
                      <span className="tank-day-badge amber">
                        {fuelDateInfo.short
                          ? `${fuelDateInfo.short} · ${fuelDateInfo.dayMonth}`
                          : fuelDateInfo.dayMonth}
                      </span>
                      <span className="tank-ledger-label">
                        <strong>
                          {isFruits ? '🛒 Compra do Lote' : '⛽ Abastecimento'}
                        </strong>
                        {!isFruits && batch.fuelLinkToTransactions && (
                          <small
                            style={{
                              marginLeft: '6px',
                              fontSize: '10.5px',
                              color: 'var(--primary)',
                              fontWeight: 600
                            }}
                          >
                            {batch.fuelPaymentMethod === 'Cartão de Crédito'
                              ? `💳 ${
                                  (state?.cards || []).find((c) => c.id === batch.fuelCardId)
                                    ?.name || 'Cartão'
                                }`
                              : `⚡ ${batch.fuelPaymentMethod || 'PIX'}`}
                          </small>
                        )}
                      </span>
                    </div>
                    <div className="tank-ledger-row-right">
                      <strong className="text-amber font-mono-val">
                        -{formatCurrency(split.fuelCost)}
                      </strong>
                      {!options.readOnlyActions && (
                        <span className="tank-row-actions">
                          <button
                            type="button"
                            className="tank-mini-btn"
                            title={
                              isFruits
                                ? 'Editar custo da compra de frutas'
                                : 'Editar valor do abastecimento'
                            }
                            onClick={() => openEditModal(batch)}
                          >
                            <i className="fa-solid fa-pen"></i>
                          </button>
                        </span>
                      )}
                    </div>
                  </div>
                )}

                {sortedExpenseLogs.map((lg) => {
                  const wk = getWeekdayInfo(lg.date);
                  const isEditingThis =
                    quickBatchAction?.itemId === batch.id &&
                    quickBatchAction?.editingLogId === lg.id;
                  return (
                    <div
                      key={lg.id}
                      className={`tank-ledger-row ${isEditingThis ? 'editing' : ''}`}
                    >
                      <div className="tank-ledger-row-left">
                        <span className="tank-day-badge neutral">
                          {wk.short ? `${wk.short} · ${wk.dayMonth}` : wk.dayMonth}
                        </span>
                        <span className="tank-ledger-label" title={lg.label}>
                          {lg.label}
                          {!isFruits && lg.linkToTransactions && (
                            <small
                              style={{
                                marginLeft: '6px',
                                fontSize: '10.5px',
                                color: 'var(--primary)',
                                fontWeight: 600
                              }}
                            >
                              {lg.paymentMethod === 'Cartão de Crédito'
                                ? `💳 ${
                                    (state?.cards || []).find((c) => c.id === lg.cardId)?.name ||
                                    'Cartão'
                                  }`
                                : `⚡ ${lg.paymentMethod || 'PIX'}`}
                            </small>
                          )}
                        </span>
                      </div>
                      <div className="tank-ledger-row-right">
                        <strong className="text-amber font-mono-val">
                          -{formatCurrency(lg.amount)}
                        </strong>
                        {!options.readOnlyActions && (
                          <span className="tank-row-actions">
                            {onUpdateUberTankLog && (
                              <button
                                type="button"
                                className="tank-mini-btn"
                                title="Editar este gasto"
                                onClick={() => handleEditBatchLog(batch, lg)}
                              >
                                <i className="fa-solid fa-pen"></i>
                              </button>
                            )}
                            {onRemoveUberTankLog && (
                              <button
                                type="button"
                                className="tank-mini-btn danger"
                                title="Remover este gasto"
                                onClick={() => onRemoveUberTankLog(batch.id, lg.id)}
                              >
                                ×
                              </button>
                            )}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}

                {split.fuelCost <= 0 && sortedExpenseLogs.length === 0 && (
                  <div className="tank-ledger-empty">Nenhum custo lançado neste giro.</div>
                )}
              </div>

              {split.fuelCost > 0 && sortedExpenseLogs.length > 0 && (
                <div className="tank-ledger-col-foot">
                  <span>
                    {isFruits ? 'Compra' : 'Gasolina'}:{' '}
                    <strong>{formatCurrency(split.fuelCost)}</strong>
                  </span>
                  <span>
                    {isFruits ? 'Extras' : 'Merendas/Rua'}:{' '}
                    <strong>{formatCurrency(split.streetCost)}</strong>
                  </span>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    );
  };

  // Renderizador compartilhado de Card Interativo (usado tanto p/ Tanques Uber quanto p/ Remessas de Frutas!)
  const renderInteractiveBatchCard = (batch, mode = 'uber') => {
    const isFruits = mode === 'fruits';
    const split = computeItemSplitOnLucroLivre(batch);
    const logs = Array.isArray(batch.tankLogs) ? batch.tankLogs : [];
    const isActionOpen = quickBatchAction?.itemId === batch.id;
    const presets = isFruits ? FRUIT_EXPENSE_PRESETS : UBER_EXPENSE_PRESETS;

    const isClosedAndCounted = Boolean(batch.tankClosed) && batch.status === 'received';

    return (
      <div
        key={batch.id}
        style={{
          padding: '14px 16px',
          borderRadius: '14px',
          background: 'var(--bg-subtle)',
          border: isClosedAndCounted
            ? '1px solid var(--border-color)'
            : '1.5px solid var(--primary)'
        }}
      >
        <div className="flex-between wrap" style={{ gap: '10px', marginBottom: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span
              className="badge-pill badge-emerald"
              style={{
                background: isClosedAndCounted ? undefined : '#fef3c7',
                color: isClosedAndCounted ? undefined : '#b45309'
              }}
            >
              {isClosedAndCounted
                ? isFruits
                  ? '✅ Lote Fechado (No Saldo Livre)'
                  : '✅ Tanque Fechado (No Saldo Livre)'
                : isFruits
                ? '⏳ Em Apuração (Vendendo)'
                : '⏳ Em Apuração (Rodando)'}
            </span>
            <strong style={{ fontSize: '15px' }}>
              {isFruits
                ? `${batch.title} · Compra ${formatDateBR(batch.date)}`
                : (() => {
                    const tankEnd = getTankClosedDate(batch);
                    if (isClosedAndCounted && tankEnd && tankEnd !== batch.date) {
                      return `⛽ ${formatDateBR(batch.date)} até ${formatDateBR(tankEnd)}`;
                    }
                    return `⛽ Abastecido em ${formatDateBR(batch.date)}`;
                  })()}{' '}
              <small style={{ fontWeight: 500, color: 'var(--text-muted)' }}>
                ({batch.weekOfMonth})
              </small>
            </strong>
            {renderOwnerBadge(batch.owner)}
          </div>

          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => handleOpenQuickBatchBar(batch, 'earning')}
            >
              <i className="fa-solid fa-plus"></i>{' '}
              {isFruits ? 'Somar Venda' : 'Quanto Recebi'}
            </button>
            <button
              type="button"
              className="btn btn-sm btn-outline"
              onClick={() => handleOpenQuickBatchBar(batch, 'expense')}
            >
              <i className={`fa-solid ${isFruits ? 'fa-box-open' : 'fa-burger'}`}></i>{' '}
              {isFruits ? '- Embalagem / Custo' : '- Merenda / Rua'}
            </button>
            {onToggleUberTankClosed && (
              <button
                type="button"
                className={`btn btn-sm ${isClosedAndCounted ? 'btn-outline' : 'btn-soft'}`}
                title={
                  isClosedAndCounted
                    ? 'Reabrir para ajustes (retira temporariamente do Saldo Livre)'
                    : 'Encerra a apuração, calcula Dízimo/Oferta e envia o lucro para o Saldo Livre do Mês'
                }
                onClick={() => onToggleUberTankClosed(batch.id)}
              >
                {isClosedAndCounted
                  ? 'Reabrir'
                  : isFruits
                  ? '✓ Fechar Lote'
                  : '✓ Fechar Tanque'}
              </button>
            )}
            <button
              type="button"
              className="icon-btn"
              title="Editar dados"
              onClick={() => openEditModal(batch)}
            >
              <i className="fa-solid fa-pencil"></i>
            </button>
            <button
              type="button"
              className="icon-btn danger"
              title="Excluir"
              onClick={() => handleDeleteClick(batch)}
            >
              <i className="fa-solid fa-trash"></i>
            </button>
          </div>
        </div>

        {/* 4 INDICADORES EM TEMPO REAL DO LOTE / TANQUE */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))',
            gap: '8px',
            padding: '10px 12px',
            borderRadius: '10px',
            background: 'var(--bg-card)',
            border: '1px solid var(--border-color)'
          }}
        >
          <div>
            <small style={{ color: 'var(--text-muted)', display: 'block', fontSize: '11px' }}>
              {isFruits ? '🛒 Compra das Frutas' : '⛽ Abastecimento'}
            </small>
            <strong className="text-amber">- {formatCurrency(split.fuelCost)}</strong>
          </div>
          <div>
            <small style={{ color: 'var(--text-muted)', display: 'block', fontSize: '11px' }}>
              {isFruits ? '🛍️ Embalagens / Extras' : '🍔 Gastos / Merendas'}
            </small>
            <strong className="text-amber">- {formatCurrency(split.streetCost)}</strong>
          </div>
          <div>
            <small style={{ color: 'var(--text-muted)', display: 'block', fontSize: '11px' }}>
              {isFruits ? '💰 Total Vendido' : '💰 Total Recebido'}
            </small>
            <strong className="text-emerald">+ {formatCurrency(split.rawGross)}</strong>
          </div>
          <div>
            <small style={{ color: 'var(--text-muted)', display: 'block', fontSize: '11px' }}>
              {isFruits ? '✨ Lucro no Spread' : '✨ Lucro Livre'}
            </small>
            <strong
              className={split.lucroLivreSigned < 0 ? 'text-amber' : 'text-emerald'}
              style={{ fontSize: '15.5px' }}
            >
              {split.lucroLivreSigned < 0
                ? `Falta recuperar ${formatCurrency(Math.abs(split.lucroLivreSigned))}`
                : `${formatCurrency(split.lucroLivre)}${
                    isFruits && split.roiPct > 0 ? ` (+${split.roiPct}%)` : ''
                  }`}
            </strong>
          </div>
        </div>

        {/* TERMÔMETRO DE RECUPERAÇÃO (PONTO DE EQUILÍBRIO DO TANQUE / LOTE) */}
        {split.totalDirectCost > 0 && (() => {
          const recPct = Math.min(
            100,
            Math.round((split.rawGross / split.totalDirectCost) * 100)
          );
          const isPaidOff = split.rawGross >= split.totalDirectCost;
          const missingAmt = Math.max(
            0,
            Number((split.totalDirectCost - split.rawGross).toFixed(2))
          );
          return (
            <div className="breakeven-meter-box">
              <div className="flex-between wrap" style={{ gap: '6px', marginBottom: '5px', fontSize: '11.5px' }}>
                <span className={isPaidOff ? 'text-emerald' : 'text-amber'} style={{ fontWeight: 700 }}>
                  {isPaidOff
                    ? `✅ ${isFruits ? 'Compra do lote 100% paga!' : 'Tanque 100% pago!'} Tudo agora é lucro livre`
                    : `🎯 ${recPct}% recuperado · Faltam ${formatCurrency(missingAmt)} para pagar o custo`}
                </span>
                <strong style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                  {formatCurrency(split.rawGross)} / {formatCurrency(split.totalDirectCost)}
                </strong>
              </div>
              <div className="progress-bar-track sm">
                <div
                  className={`progress-bar-fill ${isPaidOff ? '' : 'warning'}`}
                  style={{ width: `${recPct}%` }}
                />
              </div>
            </div>
          );
        })()}

        {/* TABELA DETALHADA POR FRUTA DENTRO DO LOTE DA CEASA (RECOLHÍVEL E COM ROLAGEM PRÓPRIA P/ 10+ FRUTAS) */}
        {isFruits && Array.isArray(split.fruitBreakdown) && split.fruitBreakdown.length > 0 && (() => {
          const isFruitListOpen =
            batchTableExpanded[batch.id] !== undefined
              ? batchTableExpanded[batch.id]
              : !isClosedAndCounted;

          return (
            <div style={{ marginTop: '10px' }}>
              <div className="flex-between wrap" style={{ marginBottom: isFruitListOpen ? '6px' : 0 }}>
                <button
                  type="button"
                  className="btn-link"
                  style={{ fontSize: '12.5px', fontWeight: 700, padding: 0 }}
                  onClick={() =>
                    setBatchTableExpanded((prev) => ({
                      ...prev,
                      [batch.id]: !isFruitListOpen
                    }))
                  }
                >
                  <i
                    className={`fa-solid ${
                      isFruitListOpen ? 'fa-chevron-up' : 'fa-chevron-down'
                    }`}
                  ></i>{' '}
                  {isFruitListOpen
                    ? `Recolher lista de frutas (${split.fruitBreakdown.length})`
                    : `Ver todas as ${split.fruitBreakdown.length} frutas deste lote`}
                </button>
                {!isFruitListOpen && (
                  <small style={{ color: 'var(--text-muted)', fontSize: '11.5px' }}>
                    {split.fruitBreakdown
                      .slice(0, 4)
                      .map((f) => f.name)
                      .join(' · ')}
                    {split.fruitBreakdown.length > 4
                      ? ` +${split.fruitBreakdown.length - 4}`
                      : ''}
                  </small>
                )}
              </div>

              {isFruitListOpen && (
                <div
                  style={{
                    borderRadius: '10px',
                    maxHeight: '285px',
                    overflowY: 'auto',
                    overflowX: 'auto',
                    border: '1px solid var(--border-color)',
                    background: 'var(--bg-card)'
                  }}
                >
                  <table className="data-table" style={{ margin: 0, fontSize: '12.5px' }}>
                    <thead
                      style={{
                        position: 'sticky',
                        top: 0,
                        zIndex: 1,
                        background: 'var(--bg-card)'
                      }}
                    >
                      <tr>
                        <th style={{ padding: '7px 10px' }}>Fruta do Lote</th>
                        <th className="text-center" style={{ padding: '7px 10px' }}>
                          Quantidade / Estoque
                        </th>
                        <th className="text-center" style={{ padding: '7px 10px' }}>
                          Valor Gasto
                        </th>
                        <th className="text-center" style={{ padding: '7px 10px' }}>
                          Arrecadado (Vendas)
                        </th>
                        <th className="text-center" style={{ padding: '7px 10px' }}>
                          Saldo / Spread
                        </th>
                        <th className="text-center" style={{ padding: '7px 10px' }}>
                          Lançar
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {split.fruitBreakdown.map((fr) => (
                        <tr key={fr.id}>
                          <td style={{ padding: '6px 10px' }}>
                            <strong>{fr.name}</strong>
                            {fr.unitCost > 0 && (
                              <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                                Custo base: {formatCurrency(fr.unitCost)}/{fr.unit}
                              </div>
                            )}
                          </td>
                          <td className="text-center" style={{ padding: '6px 10px' }}>
                            {fr.boughtQty > 0 ? (
                              <div>
                                <strong>
                                  {fr.boughtQty} {fr.unit}
                                </strong>
                                {fr.soldQty > 0 && (
                                  <div
                                    style={{
                                      fontSize: '11px',
                                      color: 'var(--primary)',
                                      fontWeight: 600
                                    }}
                                  >
                                    Vendido: {fr.soldQty} {fr.unit} · Restam {fr.remainingQty}{' '}
                                    {fr.unit}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <span style={{ color: 'var(--text-muted)' }}>-</span>
                            )}
                          </td>
                          <td
                            className="text-center font-mono-val text-amber"
                            style={{ padding: '6px 10px' }}
                          >
                            - {formatCurrency(fr.cost)}
                          </td>
                          <td
                            className="text-center font-mono-val text-emerald"
                            style={{ padding: '6px 10px' }}
                          >
                            <strong>+ {formatCurrency(fr.soldAmount)}</strong>
                          </td>
                          <td className="text-center font-mono-val" style={{ padding: '6px 10px' }}>
                            <strong className={fr.spreadSigned < 0 ? 'text-amber' : 'text-emerald'}>
                              {fr.spreadSigned < 0
                                ? `Falta ${formatCurrency(Math.abs(fr.spreadSigned))}`
                                : `+ ${formatCurrency(fr.spreadSigned)}${
                                    fr.roiPct > 0 ? ` (+${fr.roiPct}%)` : ''
                                  }`}
                            </strong>
                          </td>
                          <td className="text-center" style={{ padding: '6px 10px' }}>
                            <button
                              type="button"
                              className="btn btn-sm btn-soft"
                              style={{ padding: '3px 9px', fontSize: '11.5px' }}
                              onClick={() => handleOpenQuickBatchBar(batch, 'earning', fr)}
                            >
                              + Vendi
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        })()}

        {/* DIVISÃO SOBRE O LUCRO LIVRE / SPREAD */}
        {split.lucroLivre > 0 && (
          <div
            style={{
              marginTop: '8px',
              fontSize: '12px',
              color: 'var(--text-secondary)',
              display: 'flex',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '8px'
            }}
          >
            <span>
              {isClosedAndCounted ? '✅ Contabilizado no Mês' : '⏳ Prévia ao fechar'} (
              {formatCurrency(split.lucroLivre)}):{' '}
              {split.totalConsecrated > 0 && (
                <>
                  🙏 Dízimo ({formatCurrency(split.tithe)}) + Oferta (
                  {formatCurrency(split.offering)}){' '}
                </>
              )}
              {!isFruits && split.maintenanceReserve > 0 && (
                <>
                  · 🔧 Manutenção {split.maintenanceReservePct}% (
                  {formatCurrency(split.maintenanceReserve)})
                </>
              )}
            </span>
            <strong className={isClosedAndCounted ? 'text-emerald' : 'text-amber'}>
              {isClosedAndCounted
                ? `No Saldo Livre: ${formatCurrency(split.finalCleanPocket)}`
                : `Sobra prevista ao fechar: ${formatCurrency(split.finalCleanPocket)}`}
            </strong>
          </div>
        )}

        {/* BARRA RÁPIDA INLINE */}
        {isActionOpen && (() => {
          const fruitSelectOptions =
            isFruits && quickBatchAction.kind === 'earning'
              ? getBatchFruitOptions(batch, split)
              : [];

          return (
          <form
            onSubmit={handleSaveQuickBatchLog}
            style={{
              marginTop: '10px',
              padding: '10px 12px',
              borderRadius: '10px',
              background: 'var(--bg-card)',
              border: '1.5px solid var(--primary)'
            }}
          >
            {quickBatchAction.kind === 'expense' && (
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '8px' }}>
                {presets.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    className={`btn btn-sm ${
                      quickBatchAction.label === preset ? 'btn-primary' : 'btn-outline'
                    }`}
                    style={{ padding: '3px 9px', fontSize: '11.5px' }}
                    onClick={() =>
                      setQuickBatchAction((prev) => ({ ...prev, label: preset }))
                    }
                  >
                    {preset}
                  </button>
                ))}
              </div>
            )}

            <div
              className={`quick-batch-form-grid ${
                isFruits && quickBatchAction.kind === 'earning' ? 'with-qty' : ''
              }`}
            >
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label htmlFor={`qlog-date-${batch.id}`} style={{ fontSize: '11px' }}>
                  Dia
                </label>
                <input
                  id={`qlog-date-${batch.id}`}
                  type="date"
                  required
                  value={quickBatchAction.date}
                  onChange={(e) => {
                    const nextDt = e.target.value;
                    const wk = getWeekdayInfo(nextDt);
                    setQuickBatchAction((prev) => ({
                      ...prev,
                      date: nextDt,
                      label:
                        prev.autoWeekdayLabel && wk.full
                          ? `Corridas — ${wk.full}`
                          : prev.label
                    }));
                  }}
                  style={{ padding: '6px 8px', fontSize: '12.5px' }}
                />
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label htmlFor={`qlog-label-${batch.id}`} style={{ fontSize: '11px' }}>
                  {quickBatchAction.kind === 'expense'
                    ? 'Qual foi o custo?'
                    : isFruits
                    ? 'Selecionar Fruta *'
                    : 'Descrição (opcional)'}
                </label>
                {isFruits && quickBatchAction.kind === 'earning' ? (
                  <select
                    id={`qlog-label-${batch.id}`}
                    value={
                      quickBatchAction.selectedOptionId ||
                      quickBatchAction.fruitId ||
                      fruitSelectOptions[0]?.id ||
                      ''
                    }
                    onChange={(e) => {
                      const chosen = fruitSelectOptions.find((o) => o.id === e.target.value);
                      if (chosen) {
                        const realId = !String(chosen.id).startsWith('__') ? chosen.id : null;
                        setQuickBatchAction((prev) => ({
                          ...prev,
                          selectedOptionId: chosen.id,
                          fruitId: realId,
                          unit: chosen.unit || 'kg',
                          label: chosen.name
                        }));
                      }
                    }}
                    style={{ padding: '6px 8px', fontSize: '12.5px' }}
                  >
                    {fruitSelectOptions.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.displayLabel}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id={`qlog-label-${batch.id}`}
                    type="text"
                    value={quickBatchAction.label}
                    onChange={(e) =>
                      setQuickBatchAction((prev) => ({
                        ...prev,
                        label: e.target.value,
                        autoWeekdayLabel: false
                      }))
                    }
                    style={{ padding: '6px 8px', fontSize: '12.5px' }}
                  />
                )}
              </div>

              {isFruits && quickBatchAction.kind === 'earning' && (
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label htmlFor={`qlog-qty-${batch.id}`} style={{ fontSize: '11px' }}>
                    Qtd ({quickBatchAction.unit || 'kg'})
                  </label>
                  <input
                    id={`qlog-qty-${batch.id}`}
                    type="number"
                    step="any"
                    min="0"
                    placeholder="Opc."
                    value={quickBatchAction.qtySold || ''}
                    onChange={(e) =>
                      setQuickBatchAction((prev) => ({ ...prev, qtySold: e.target.value }))
                    }
                    style={{ padding: '6px 8px', fontSize: '12.5px' }}
                  />
                </div>
              )}

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label htmlFor={`qlog-amt-${batch.id}`} style={{ fontSize: '11px' }}>
                  Valor (R$) *
                </label>
                <CurrencyInput
                  id={`qlog-amt-${batch.id}`}
                  required
                  placeholder="0,00"
                  value={quickBatchAction.amount}
                  onChange={(e) =>
                    setQuickBatchAction((prev) => ({ ...prev, amount: e.target.value }))
                  }
                  style={{ padding: '6px 8px', fontSize: '13px', fontWeight: 700 }}
                />
              </div>

              <div style={{ display: 'flex', gap: '6px' }}>
                <button type="submit" className="btn btn-sm btn-primary">
                  {quickBatchAction.editingLogId ? 'Salvar Edição' : 'Salvar'}
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-outline"
                  onClick={() => setQuickBatchAction(null)}
                >
                  Cancelar
                </button>
              </div>
            </div>

            {!isFruits && quickBatchAction.kind === 'expense' && (
              <div
                style={{
                  marginTop: '10px',
                  paddingTop: '10px',
                  borderTop: '1px dashed var(--border-color)',
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: '10px',
                  alignItems: 'center'
                }}
              >
                <div className="form-group" style={{ marginBottom: 0, minWidth: '140px' }}>
                  <label htmlFor={`qlog-pay-${batch.id}`} style={{ fontSize: '11px' }}>
                    Pago com
                  </label>
                  <select
                    id={`qlog-pay-${batch.id}`}
                    value={quickBatchAction.paymentMethod || 'PIX'}
                    onChange={(e) =>
                      setQuickBatchAction((prev) => ({
                        ...prev,
                        paymentMethod: e.target.value,
                        cardId:
                          e.target.value === 'Cartão de Crédito'
                            ? prev.cardId || state?.cards?.[0]?.id || ''
                            : ''
                      }))
                    }
                    style={{ padding: '6px 8px', fontSize: '12px' }}
                  >
                    <option value="PIX">⚡ PIX / Conta</option>
                    <option value="Cartão de Crédito">💳 Cartão de Crédito</option>
                    <option value="Cartão de Débito">💳 Cartão de Débito</option>
                    <option value="Dinheiro">💵 Dinheiro</option>
                  </select>
                </div>

                {quickBatchAction.paymentMethod === 'Cartão de Crédito' && (
                  <div className="form-group" style={{ marginBottom: 0, minWidth: '160px' }}>
                    <label htmlFor={`qlog-card-${batch.id}`} style={{ fontSize: '11px' }}>
                      Qual Cartão?
                    </label>
                    <select
                      id={`qlog-card-${batch.id}`}
                      value={quickBatchAction.cardId || ''}
                      onChange={(e) =>
                        setQuickBatchAction((prev) => ({ ...prev, cardId: e.target.value }))
                      }
                      style={{ padding: '6px 8px', fontSize: '12px' }}
                    >
                      {(state?.cards || []).map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <label
                  htmlFor={`qlog-link-${batch.id}`}
                  className="checkbox-label"
                  style={{ fontSize: '12px', marginTop: '14px' }}
                >
                  <input
                    id={`qlog-link-${batch.id}`}
                    type="checkbox"
                    checked={Boolean(quickBatchAction.linkToTransactions)}
                    onChange={(e) =>
                      setQuickBatchAction((prev) => ({
                        ...prev,
                        linkToTransactions: e.target.checked
                      }))
                    }
                  />
                  <span>Lançar também em Lançamentos &amp; Fatura</span>
                </label>
              </div>
            )}
          </form>
          );
        })()}

        {/* EXTRATO ORGANIZADO EM 2 COLUNAS: GANHOS POR DIA vs. GASTOS DO TANQUE / LOTE */}
        {(logs.length > 0 || split.fuelCost > 0) &&
          renderOrganizedTankLedger(batch, split, logs, isFruits)}
      </div>
    );
  };

  return (
    <div className="view-container">
      {/* HEADER DA SEÇÃO + BOTÕES DE LANÇAMENTO RÁPIDO */}
      <div className="section-header card" style={{ marginBottom: '14px' }}>
        <div>
          <h2>
            <i className="fa-solid fa-sack-dollar"></i> Central de Renda Extra &amp; Negócios do Casal
          </h2>
          <p>
            Acompanhe separadamente seus ganhos com <strong>Uber</strong>,{' '}
            <strong>Venda de Frutas (Spread)</strong>, <strong>Comissões TikTok/Lojas</strong> e{' '}
            <strong>Aulas Particulares</strong> em <strong>{getMonthLabel(selectedMonth)}</strong>.
          </p>
        </div>
        <div className="header-btns" style={{ flexWrap: 'wrap', gap: '8px' }}>
          <button className="btn btn-outline" onClick={() => openModalWithType('class')}>
            <i className="fa-solid fa-graduation-cap"></i> + Aula
          </button>
          <button className="btn btn-outline" onClick={() => openModalWithType('commission')}>
            <i className="fa-solid fa-mobile-screen-button"></i> + TikTok / Comissão
          </button>
          <button className="btn btn-soft" onClick={() => openModalWithType('fruits')}>
            <i className="fa-solid fa-apple-whole"></i> + Frutas (Spread)
          </button>
          <button className="btn btn-primary" onClick={() => openModalWithType('uber')}>
            <i className="fa-solid fa-gas-pump"></i> + Uber / Tanque
          </button>
        </div>
      </div>

      {/* BARRA DE 5 SUB-ABAS DEDICADAS */}
      <div
        className="card"
        style={{
          padding: '8px 10px',
          marginBottom: '18px',
          display: 'flex',
          gap: '8px',
          flexWrap: 'wrap',
          alignItems: 'center'
        }}
      >
        {[
          { id: 'overview', label: '📊 Visão Geral', count: monthItems.length },
          { id: 'fruits', label: '🍓 Venda de Frutas', count: monthFruitBatches.length },
          { id: 'commissions', label: '📱 TikTok & Comissões', count: monthCommissions.length },
          { id: 'classes', label: '🎓 Aulas Particulares', count: monthClasses.length },
          { id: 'uber', label: '🚗 Uber & Tanques', count: monthUberTanks.length }
        ].map((tab) => {
          const isActive = activeSubTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveSubTab(tab.id)}
              className={`btn btn-sm ${isActive ? 'btn-primary' : 'btn-outline'}`}
              style={{
                borderRadius: '999px',
                padding: '7px 14px',
                fontSize: '13px',
                fontWeight: isActive ? 700 : 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '7px'
              }}
            >
              <span>{tab.label}</span>
              <span
                style={{
                  fontSize: '11px',
                  padding: '1px 7px',
                  borderRadius: '999px',
                  background: isActive ? 'rgba(255,255,255,0.22)' : 'var(--bg-subtle)',
                  color: isActive ? '#fff' : 'var(--text-secondary)'
                }}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* =========================================================
          SUB-ABA 1: VISÃO GERAL CONSOLIDADA
         ========================================================= */}
      {activeSubTab === 'overview' && (
        <>
          <div className="kpi-grid">
            <div className="kpi-card card">
              <div className="kpi-icon emerald">
                <i className="fa-solid fa-sack-dollar"></i>
              </div>
              <div className="kpi-info">
                <span className="kpi-label">Lucro Livre Total do Mês</span>
                <strong className="kpi-value">{formatCurrency(metrics.totalLucroLivre)}</strong>
                <span className="kpi-sub">
                  Sobra limpa no bolso: <strong>{formatCurrency(metrics.totalCleanPocket)}</strong>
                </span>
              </div>
            </div>

            <div className="kpi-card card">
              <div className="kpi-icon teal">
                <i className="fa-solid fa-circle-check"></i>
              </div>
              <div className="kpi-info">
                <span className="kpi-label">Já Recebido vs. Pendente</span>
                <strong className="kpi-value text-emerald">
                  {formatCurrency(metrics.totalReceived)}
                </strong>
                <span className="kpi-sub">
                  A receber / sacar:{' '}
                  <strong className="text-amber">{formatCurrency(metrics.totalPending)}</strong>
                </span>
              </div>
            </div>

            <div className="kpi-card card">
              <div className="kpi-icon blue">
                <i className="fa-solid fa-store"></i>
              </div>
              <div className="kpi-info">
                <span className="kpi-label">Frutas + TikTok + Aulas</span>
                <strong className="kpi-value">
                  {formatCurrency(
                    fruitsSummary.lucroLivre +
                      commissionsSummary.lucroLivre +
                      classesSummary.lucroLivre
                  )}
                </strong>
                <span className="kpi-sub">
                  🍓 {formatCurrency(fruitsSummary.lucroLivre)} · 📱{' '}
                  {formatCurrency(commissionsSummary.lucroLivre)} · 🎓{' '}
                  {formatCurrency(classesSummary.lucroLivre)}
                </span>
              </div>
            </div>

            <div className="kpi-card card">
              <div className="kpi-icon rose">
                <i className="fa-solid fa-hands-praying"></i>
              </div>
              <div className="kpi-info">
                <span className="kpi-label">Dízimo + Oferta (sobre Lucro Livre)</span>
                <strong className="kpi-value">{formatCurrency(metrics.totalConsecrated)}</strong>
                <span className="kpi-sub">
                  Dízimo: {formatCurrency(metrics.totalTithe)} · Oferta:{' '}
                  {formatCurrency(metrics.totalOffering)}
                </span>
              </div>
            </div>
          </div>

          {/* META MENSAL DE RENDA EXTRA DO CASAL */}
          {(() => {
            const extraTarget = Number(couple?.monthlyExtraIncomeTarget || 0);
            const targetPct =
              extraTarget > 0
                ? Math.min(100, Math.round((metrics.totalLucroLivre / extraTarget) * 100))
                : 0;
            const remainingToTarget = Math.max(
              0,
              Number((extraTarget - metrics.totalLucroLivre).toFixed(2))
            );
            return (
              <div className="card extra-goal-banner" style={{ marginBottom: '16px' }}>
                <div className="flex-between wrap" style={{ gap: '10px', marginBottom: extraTarget > 0 ? '10px' : 0 }}>
                  <div>
                    <h4 style={{ margin: 0, fontSize: '14.5px' }}>
                      🎯 Meta de Renda Extra — {getMonthLabel(selectedMonth)}
                    </h4>
                    <small style={{ color: 'var(--text-muted)' }}>
                      {extraTarget > 0
                        ? metrics.totalLucroLivre >= extraTarget
                          ? `Parabéns! Meta de ${formatCurrency(extraTarget)} batida com folga! 🎉`
                          : `Faltam ${formatCurrency(remainingToTarget)} para atingir a meta de ${formatCurrency(extraTarget)}`
                        : 'Defina uma meta mensal para acompanhar o ritmo das rendas extras do casal'}
                    </small>
                  </div>

                  {editingExtraTarget ? (
                    <form
                      style={{ display: 'flex', gap: '6px', alignItems: 'center' }}
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (onUpdateCoupleSettings) {
                          onUpdateCoupleSettings({
                            monthlyExtraIncomeTarget: Math.max(0, Number(extraTargetDraft) || 0)
                          });
                        }
                        setEditingExtraTarget(false);
                      }}
                    >
                      <CurrencyInput
                        id="extra-monthly-target-input"
                        placeholder="Ex: 2500,00"
                        value={extraTargetDraft}
                        onChange={(e) => setExtraTargetDraft(e.target.value)}
                        style={{ width: '130px', padding: '6px 10px' }}
                      />
                      <button type="submit" className="btn btn-sm btn-primary">
                        Salvar
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-outline"
                        onClick={() => setEditingExtraTarget(false)}
                      >
                        Cancelar
                      </button>
                    </form>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-sm btn-soft"
                      onClick={() => {
                        setExtraTargetDraft(extraTarget || '');
                        setEditingExtraTarget(true);
                      }}
                    >
                      <i className="fa-solid fa-bullseye"></i>{' '}
                      {extraTarget > 0 ? `Meta: ${formatCurrency(extraTarget)} ✏️` : 'Definir Meta Mensal'}
                    </button>
                  )}
                </div>

                {extraTarget > 0 && (
                  <>
                    <div className="progress-bar-track lg">
                      <div
                        className="progress-bar-fill"
                        style={{ width: `${targetPct}%` }}
                      />
                    </div>
                    <div className="flex-between" style={{ marginTop: '6px', fontSize: '12px', color: 'var(--text-secondary)' }}>
                      <span>Produzido: <strong>{formatCurrency(metrics.totalLucroLivre)}</strong></span>
                      <strong className="text-emerald">{targetPct}% concluído</strong>
                    </div>
                  </>
                )}
              </div>
            );
          })()}

          {/* ATALHOS VISUAIS DAS 4 FONTES DE RENDA */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(215px, 1fr))',
              gap: '12px',
              marginBottom: '20px'
            }}
          >
            {[
              {
                tab: 'fruits',
                title: '🍓 Venda de Frutas (Spread)',
                val: fruitsSummary.lucroLivre,
                sub:
                  fruitsSummary.count > 0
                    ? `Vendido ${formatCurrency(fruitsSummary.totalSales)} − Custo ${formatCurrency(
                        fruitsSummary.totalCost
                      )}`
                    : 'Clique para abrir remessa de frutas'
              },
              {
                tab: 'commissions',
                title: '📱 TikTok & Lojas Virtuais',
                val: commissionsSummary.lucroLivre,
                sub:
                  commissionsSummary.pending > 0
                    ? `Sacado ${formatCurrency(commissionsSummary.received)} · Pendente ${formatCurrency(
                        commissionsSummary.pending
                      )}`
                    : `${commissionsSummary.count} comissões no mês`
              },
              {
                tab: 'classes',
                title: '🎓 Aulas Particulares',
                val: classesSummary.lucroLivre,
                sub: `${classesSummary.totalHours}h ministradas no mês`
              },
              {
                tab: 'uber',
                title: '🚗 Uber & Tanques',
                val: uberSummary.lucroLivre,
                sub:
                  uberSummary.maintenanceReserve > 0
                    ? `Manut. separada: ${formatCurrency(uberSummary.maintenanceReserve)}`
                    : `${uberSummary.count} abastecimento(s) no mês`
              }
            ].map((card) => (
              <div
                key={card.tab}
                className="card"
                onClick={() => setActiveSubTab(card.tab)}
                style={{
                  padding: '14px 16px',
                  cursor: 'pointer',
                  border: '1px solid var(--border-color)',
                  transition: 'transform 0.15s ease'
                }}
              >
                <div className="flex-between" style={{ marginBottom: '4px' }}>
                  <strong style={{ fontSize: '13.5px' }}>{card.title}</strong>
                  <i className="fa-solid fa-arrow-right" style={{ fontSize: '12px', color: 'var(--primary)' }}></i>
                </div>
                <div className="text-emerald" style={{ fontSize: '19px', fontWeight: 800 }}>
                  {formatCurrency(card.val)}
                </div>
                <small style={{ color: 'var(--text-muted)', fontSize: '11.5px' }}>{card.sub}</small>
              </div>
            ))}
          </div>

          {/* PRODUÇÃO POR SEMANA */}
          <div className="card">
            <div className="card-header flex-between wrap">
              <div>
                <h3>
                  <i className="fa-solid fa-calendar-week"></i> Produção por Semana —{' '}
                  {getMonthLabel(selectedMonth)}
                </h3>
                <p className="card-subtitle">
                  Clique em uma semana abaixo para filtrar os ganhos daquela semana específica
                </p>
              </div>
              {selectedWeek !== 'all' && (
                <button className="btn btn-sm btn-soft" onClick={() => setSelectedWeek('all')}>
                  <i className="fa-solid fa-filter-circle-xmark"></i> Mostrando {selectedWeek} — Ver Mês
                  Inteiro
                </button>
              )}
            </div>

              <div className="weeks-grid">
              {weeklySummary.map((w) => {
                const isSelected = selectedWeek === w.weekLabel;
                const totalCostsShown = Number(
                  (w.weeklyFuel + w.itemFuel + w.itemStreetCost).toFixed(2)
                );
                return (
                  <div
                    key={w.weekLabel}
                    className={`week-card ${isSelected ? 'active' : ''}`}
                    onClick={() => setSelectedWeek(isSelected ? 'all' : w.weekLabel)}
                  >
                    <div className="week-card-top">
                      <strong>{w.weekLabel}</strong>
                      <span className="badge-pill badge-emerald">
                        {w.count} {w.count === 1 ? 'item' : 'itens'}
                      </span>
                    </div>
                    <div className="week-card-total">{formatCurrency(w.total)}</div>
                    {totalCostsShown > 0 && (
                      <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginBottom: '4px' }}>
                        Bruto: {formatCurrency(w.gross)} − Custos: {formatCurrency(totalCostsShown)}
                      </div>
                    )}
                    <div className="week-card-sub">
                      <span className="text-emerald">Recebido: {formatCurrency(w.received)}</span>
                      {w.pending > 0 && (
                        <span className="text-amber">Pendente: {formatCurrency(w.pending)}</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* COMPARATIVO DE RENTABILIDADE ENTRE FONTES */}
          {(() => {
            const totalExtraLucro = Math.max(1, metrics.totalLucroLivre);
            const sources = [
              {
                id: 'uber',
                title: '🚗 Uber & Tanques',
                profit: uberSummary.lucroLivre,
                efficiency:
                  uberSummary.totalHours > 0
                    ? `${formatCurrency(uberSummary.netPerHour)}/h`
                    : uberSummary.gross > 0
                    ? `${100 - uberSummary.fuelPct}% margem líq.`
                    : 'Sem giros',
                detail:
                  uberSummary.gross > 0
                    ? `Custo ${uberSummary.fuelPct}% · ${uberSummary.daysDriven} dia(s)`
                    : 'Sem registros no mês'
              },
              {
                id: 'fruits',
                title: '🍓 Venda de Frutas',
                profit: fruitsSummary.lucroLivre,
                efficiency:
                  fruitsSummary.totalCost > 0
                    ? `+${fruitsSummary.roiPct}% ROI`
                    : 'Sem lotes',
                detail:
                  fruitsSummary.count > 0
                    ? `Margem ${fruitsSummary.marginPct}% · ${fruitsSummary.count} lote(s)`
                    : 'Sem registros no mês'
              },
              {
                id: 'classes',
                title: '🎓 Aulas Particulares',
                profit: classesSummary.lucroLivre,
                efficiency:
                  classesSummary.totalHours > 0
                    ? `${formatCurrency(classesSummary.lucroLivre / classesSummary.totalHours)}/h`
                    : 'Sem aulas',
                detail:
                  classesSummary.totalHours > 0
                    ? `${classesSummary.totalHours}h ministradas`
                    : 'Sem registros no mês'
              },
              {
                id: 'commissions',
                title: '📱 TikTok & Lojas',
                profit: commissionsSummary.lucroLivre,
                efficiency:
                  commissionsSummary.lucroLivre > 0 ? '100% digital' : 'Sem vendas',
                detail:
                  commissionsSummary.count > 0
                    ? `Sacado ${formatCurrency(commissionsSummary.received)}`
                    : 'Sem registros no mês'
              }
            ];
            const champion = [...sources].sort((a, b) => b.profit - a.profit)[0];

            return (
              <div className="card">
                <div className="card-header flex-between wrap">
                  <div>
                    <h3>
                      <i className="fa-solid fa-trophy text-emerald"></i> Comparativo de Rentabilidade —{' '}
                      {getMonthLabel(selectedMonth)}
                    </h3>
                    <p className="card-subtitle">
                      Veja qual fonte está gerando mais retorno real e onde vale mais a pena focar tempo
                    </p>
                  </div>
                  {champion && champion.profit > 0 && (
                    <span className="badge-pill badge-emerald">
                      🏆 Líder do mês: {champion.title}
                    </span>
                  )}
                </div>

                <div className="rentability-grid">
                  {sources.map((src) => {
                    const sharePct =
                      metrics.totalLucroLivre > 0
                        ? Math.round((src.profit / totalExtraLucro) * 100)
                        : 0;
                    const isLeader = champion && champion.id === src.id && src.profit > 0;
                    return (
                      <div
                        key={src.id}
                        className={`rentability-card ${isLeader ? 'leader' : ''}`}
                        onClick={() => setActiveSubTab(src.id)}
                      >
                        <div className="flex-between" style={{ marginBottom: '6px' }}>
                          <strong style={{ fontSize: '13px' }}>{src.title}</strong>
                          <span className="badge-pill badge-emerald" style={{ fontSize: '10.5px' }}>
                            {src.efficiency}
                          </span>
                        </div>
                        <div className="text-emerald" style={{ fontSize: '18px', fontWeight: 800 }}>
                          {formatCurrency(src.profit)}
                        </div>
                        <small style={{ color: 'var(--text-muted)', display: 'block', margin: '3px 0 8px' }}>
                          {src.detail}
                        </small>
                        <div className="progress-bar-track sm">
                          <div className="progress-bar-fill" style={{ width: `${sharePct}%` }} />
                        </div>
                        <small style={{ color: 'var(--text-muted)', fontSize: '10.5px', display: 'block', marginTop: '4px' }}>
                          {sharePct}% da renda extra do mês
                        </small>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}
        </>
      )}

      {/* =========================================================
          SUB-ABA 2: VENDA DE FRUTAS (SPREAD COMPRA x VENDA)
         ========================================================= */}
      {activeSubTab === 'fruits' && (
        <>
          <div className="kpi-grid">
            <div className="kpi-card card">
              <div className="kpi-icon amber">
                <i className="fa-solid fa-basket-shopping"></i>
              </div>
              <div className="kpi-info">
                <span className="kpi-label">Custo das Frutas &amp; Embalagens</span>
                <strong className="kpi-value text-amber">
                  {formatCurrency(fruitsSummary.totalCost)}
                </strong>
                <span className="kpi-sub">
                  Frutas: {formatCurrency(fruitsSummary.purchaseCost)}
                  {fruitsSummary.extraCost > 0 &&
                    ` · Embal./Entr.: ${formatCurrency(fruitsSummary.extraCost)}`}
                </span>
              </div>
            </div>

            <div className="kpi-card card">
              <div className="kpi-icon teal">
                <i className="fa-solid fa-cash-register"></i>
              </div>
              <div className="kpi-info">
                <span className="kpi-label">Total Bruto Vendido</span>
                <strong className="kpi-value">{formatCurrency(fruitsSummary.totalSales)}</strong>
                <span className="kpi-sub">{fruitsSummary.count} remessa(s) no mês</span>
              </div>
            </div>

            <div className="kpi-card card">
              <div className="kpi-icon emerald">
                <i className="fa-solid fa-chart-line"></i>
              </div>
              <div className="kpi-info">
                <span className="kpi-label">Lucro Livre no Spread</span>
                <strong className="kpi-value text-emerald">
                  {formatCurrency(fruitsSummary.lucroLivre)}
                </strong>
                <span className="kpi-sub">
                  Retorno s/ custo (ROI): <strong>+{fruitsSummary.roiPct}%</strong> · Margem:{' '}
                  {fruitsSummary.marginPct}%
                </span>
              </div>
            </div>

            <div className="kpi-card card">
              <div className="kpi-icon rose">
                <i className="fa-solid fa-hands-praying"></i>
              </div>
              <div className="kpi-info">
                <span className="kpi-label">Primícias sobre o Spread</span>
                <strong className="kpi-value">
                  {formatCurrency(
                    monthFruitBatches.reduce(
                      (a, b) => a + computeItemSplitOnLucroLivre(b).totalConsecrated,
                      0
                    )
                  )}
                </strong>
                <span className="kpi-sub">Calculado apenas sobre o lucro das frutas</span>
              </div>
            </div>
          </div>

          <div
            className="card"
            style={{
              marginBottom: '20px',
              borderLeft: '4px solid var(--primary)',
              background: 'var(--bg-card)'
            }}
          >
            <div className="card-header flex-between wrap" style={{ marginBottom: '12px' }}>
              <div>
                <h3>🍓 Remessas / Compras de Frutas — {getMonthLabel(selectedMonth)}</h3>
                <p className="card-subtitle">
                  Registre quanto pagou comprando as frutas e vá somando as vendas para acompanhar seu lucro no spread!
                </p>
              </div>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => openModalWithType('fruits')}
              >
                <i className="fa-solid fa-basket-shopping"></i> Nova Compra / Lote Ceasa
              </button>
            </div>

            {monthFruitBatches.length === 0 ? (
              <div
                style={{
                  padding: '20px',
                  borderRadius: '12px',
                  background: 'var(--bg-subtle)',
                  border: '1px dashed var(--border-color)',
                  textAlign: 'center',
                  color: 'var(--text-muted)'
                }}
              >
                Nenhuma remessa de frutas cadastrada neste mês. Clique em{' '}
                <strong>&quot;+ Nova Compra de Frutas&quot;</strong> para começar!
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {monthFruitBatches.map((batch) => renderInteractiveBatchCard(batch, 'fruits'))}
              </div>
            )}
          </div>
        </>
      )}

      {/* =========================================================
          SUB-ABA 3: COMISSÕES TIKTOK & LOJAS VIRTUAIS
         ========================================================= */}
      {activeSubTab === 'commissions' && (
        <>
          <div className="kpi-grid">
            <div className="kpi-card card">
              <div className="kpi-icon emerald">
                <i className="fa-solid fa-circle-check"></i>
              </div>
              <div className="kpi-info">
                <span className="kpi-label">Comissões Já Sacadas / Na Conta</span>
                <strong className="kpi-value text-emerald">
                  {formatCurrency(commissionsSummary.received)}
                </strong>
                <span className="kpi-sub">Valor já liberado pelas plataformas</span>
              </div>
            </div>

            <div className="kpi-card card">
              <div className="kpi-icon amber">
                <i className="fa-solid fa-hourglass-half"></i>
              </div>
              <div className="kpi-info">
                <span className="kpi-label">Pendentes no App (A Liberar)</span>
                <strong className="kpi-value text-amber">
                  {formatCurrency(commissionsSummary.pending)}
                </strong>
                <span className="kpi-sub">Comissões em análise / aguardando saque</span>
              </div>
            </div>

            <div className="kpi-card card">
              <div className="kpi-icon blue">
                <i className="fa-solid fa-mobile-screen-button"></i>
              </div>
              <div className="kpi-info">
                <span className="kpi-label">Total de Comissões do Mês</span>
                <strong className="kpi-value">{formatCurrency(commissionsSummary.lucroLivre)}</strong>
                <span className="kpi-sub">{commissionsSummary.count} lançamento(s) registrados</span>
              </div>
            </div>

            <div className="kpi-card card">
              <div className="kpi-icon rose">
                <i className="fa-solid fa-hands-praying"></i>
              </div>
              <div className="kpi-info">
                <span className="kpi-label">Primícias (sobre Já Sacadas)</span>
                <strong className="kpi-value">
                  {formatCurrency(
                    monthCommissions
                      .filter((c) => c.status === 'received')
                      .reduce((a, c) => a + computeItemSplitOnLucroLivre(c).totalConsecrated, 0)
                  )}
                </strong>
                <span className="kpi-sub">Só cobra dízimo quando a comissão cai na conta</span>
              </div>
            </div>
          </div>

          <div className="card" style={{ marginBottom: '18px' }}>
            <div className="flex-between wrap" style={{ gap: '10px' }}>
              <div>
                <h3 style={{ margin: 0 }}>📱 Comissões TikTok Shop &amp; Afiliados</h3>
                <p className="card-subtitle" style={{ margin: '4px 0 0' }}>
                  Registre suas comissões, acompanhe a previsão de liberação e saque por loja em 1 clique!
                </p>
              </div>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => openModalWithType('commission')}
              >
                <i className="fa-solid fa-plus"></i> + Lançar Comissão TikTok / Loja
              </button>
            </div>

            {/* SAQUE EM LOTE AGRUPADO POR LOJA (QUANDO HÁ COMISSÕES PENDENTES) */}
            {(() => {
              const pendingComms = monthCommissions.filter((c) => c.status !== 'received');
              if (pendingComms.length === 0) return null;
              const byStore = new Map();
              pendingComms.forEach((c) => {
                const store = c.storePlatform || c.studentOrClient || '🎵 TikTok Shop';
                if (!byStore.has(store)) byStore.set(store, { store, ids: [], total: 0, nextRelease: '' });
                const g = byStore.get(store);
                g.ids.push(c.id);
                g.total = Number((g.total + computeUberItemBreakdown(c).lucroLivre).toFixed(2));
                if (c.expectedReleaseDate && (!g.nextRelease || c.expectedReleaseDate < g.nextRelease)) {
                  g.nextRelease = c.expectedReleaseDate;
                }
              });
              return (
                <div className="store-payout-strip">
                  {Array.from(byStore.values()).map((grp) => (
                    <div key={grp.store} className="store-payout-card">
                      <div>
                        <strong style={{ fontSize: '13px' }}>{grp.store}</strong>
                        <small style={{ display: 'block', color: 'var(--text-muted)', fontSize: '11.5px' }}>
                          {grp.ids.length} pendente(s) · Total:{' '}
                          <strong className="text-amber">{formatCurrency(grp.total)}</strong>
                          {grp.nextRelease ? ` · Prev. ${formatDateBR(grp.nextRelease).slice(0, 5)}` : ''}
                        </small>
                      </div>
                      {onBatchMarkExtraIncomesReceived && (
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={() => onBatchMarkExtraIncomesReceived(grp.ids, grp.store)}
                        >
                          <i className="fa-solid fa-money-bill-transfer"></i> Sacar Todas
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              );
            })()}
          </div>
        </>
      )}

      {/* =========================================================
          SUB-ABA 4: AULAS PARTICULARES
         ========================================================= */}
      {activeSubTab === 'classes' && (
        <>
          <div className="kpi-grid">
            <div className="kpi-card card">
              <div className="kpi-icon emerald">
                <i className="fa-solid fa-chalkboard-user"></i>
              </div>
              <div className="kpi-info">
                <span className="kpi-label">Lucro Livre das Aulas</span>
                <strong className="kpi-value text-emerald">
                  {formatCurrency(classesSummary.lucroLivre)}
                </strong>
                <span className="kpi-sub">
                  {metrics.totalWeeklyFuel > 0
                    ? `Já descontando -${formatCurrency(metrics.totalWeeklyFuel)} de deslocamento`
                    : `${classesSummary.count} registro(s) de aula`}
                </span>
              </div>
            </div>

            <div className="kpi-card card">
              <div className="kpi-icon blue">
                <i className="fa-solid fa-clock"></i>
              </div>
              <div className="kpi-info">
                <span className="kpi-label">Carga Horária no Mês</span>
                <strong className="kpi-value">{classesSummary.totalHours}h</strong>
                <span className="kpi-sub">
                  {classesSummary.totalHours > 0
                    ? `Média líq.: ${formatCurrency(
                        classesSummary.lucroLivre / classesSummary.totalHours
                      )}/h`
                    : 'Horas de aula ministradas'}
                </span>
              </div>
            </div>

            <div className="kpi-card card">
              <div className="kpi-icon teal">
                <i className="fa-solid fa-hand-holding-dollar"></i>
              </div>
              <div className="kpi-info">
                <span className="kpi-label">Pago pelos Alunos vs. Pendente</span>
                <strong className="kpi-value text-emerald">
                  {formatCurrency(classesSummary.received)}
                </strong>
                <span className="kpi-sub">
                  Falta receber:{' '}
                  <strong className="text-amber">{formatCurrency(classesSummary.pending)}</strong>
                </span>
              </div>
            </div>

            <div className="kpi-card card">
              <div className="kpi-icon rose">
                <i className="fa-solid fa-user-graduate"></i>
              </div>
              <div className="kpi-info">
                <span className="kpi-label">Alunos Frequentes Salvos</span>
                <strong className="kpi-value">{savedStudents.length}</strong>
                <span className="kpi-sub">Preenchimento rápido em 1 clique</span>
              </div>
            </div>
          </div>

          {/* ALUNOS FREQUENTES — LANÇAMENTO EM 1 CLIQUE + COBRANÇA WHATSAPP */}
          {savedStudents.length > 0 && (
            <div className="card" style={{ marginBottom: '18px' }}>
              <div className="card-header">
                <h3>
                  <i className="fa-solid fa-bolt text-emerald"></i> Alunos Frequentes — 1 Clique &amp; Cobrança
                </h3>
                <p className="card-subtitle">
                  Toque em <strong>+ 1 Aula Hoje</strong> para registrar na hora ou copie a cobrança pronta para o WhatsApp
                </p>
              </div>
              <div className="quick-students-grid">
                {savedStudents.map((stu) => {
                  const pendingStuClasses = monthClasses.filter(
                    (c) =>
                      c.status !== 'received' &&
                      (c.studentOrClient || '').toLowerCase() === (stu.name || '').toLowerCase()
                  );
                  const pendingTotal = pendingStuClasses.reduce(
                    (a, c) => a + computeUberItemBreakdown(c).lucroLivre,
                    0
                  );
                  const pendingHours = pendingStuClasses.reduce(
                    (a, c) => a + Number(c.hoursOrQty || 1),
                    0
                  );
                  return (
                    <div key={stu.id} className="quick-student-card">
                      <div>
                        <strong style={{ fontSize: '13.5px' }}>🎓 {stu.name}</strong>
                        <small style={{ display: 'block', color: 'var(--text-muted)', fontSize: '11.5px' }}>
                          {formatCurrency(stu.unitPrice || 90)}/h
                          {pendingTotal > 0
                            ? ` · Pendente: ${formatCurrency(pendingTotal)} (${pendingHours}h)`
                            : ' · Em dia'}
                        </small>
                      </div>
                      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '8px' }}>
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={() => {
                            const todayIso = getSmartDefaultDate();
                            onAddExtraIncome({
                              type: 'class',
                              title: stu.defaultTitle || `Aula Particular — ${stu.name}`,
                              studentOrClient: stu.name,
                              date: todayIso,
                              weekOfMonth: getAutoWeekOfMonth(todayIso),
                              hoursOrQty: 1,
                              unitPrice: Number(stu.unitPrice || 90),
                              amount: Number(stu.unitPrice || 90),
                              grossAmount: Number(stu.unitPrice || 90),
                              owner: ownerFilter === 'partner2' ? 'partner2' : 'partner1',
                              status: 'pending',
                              applyTitheAndOffering: true,
                              notes: 'Lançado em 1 clique'
                            });
                          }}
                        >
                          + 1 Aula Hoje
                        </button>
                        {pendingTotal > 0 && (
                          <button
                            type="button"
                            className="btn btn-sm btn-emerald-whatsapp"
                            onClick={async () => {
                              const lines = pendingStuClasses
                                .map(
                                  (c) =>
                                    `• ${formatDateBR(c.date).slice(0, 5)} (${c.hoursOrQty || 1}h): ${formatCurrency(
                                      computeUberItemBreakdown(c).lucroLivre
                                    )}`
                                )
                                .join('\n');
                              const msg = `Olá, ${stu.name}! 😊 Segue o resumo das nossas aulas pendentes:\n${lines}\n\n*Total: ${formatCurrency(
                                pendingTotal
                              )}*`;
                              try {
                                await navigator.clipboard.writeText(msg);
                                setCopiedStudentId(stu.id);
                                setTimeout(() => setCopiedStudentId(null), 2400);
                              } catch {
                                // ignore clipboard error
                              }
                            }}
                          >
                            <i className="fa-brands fa-whatsapp"></i>{' '}
                            {copiedStudentId === stu.id ? 'Copiado!' : 'Cobrar'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* GASOLINA AVULSA DE DESLOCAMENTO DAS AULAS POR SEMANA */}
          <div className="card" style={{ marginBottom: '18px' }}>
            <div className="card-header flex-between wrap">
              <div>
                <h3>🎓 Controle de Aulas &amp; Deslocamento Semanal</h3>
                <p className="card-subtitle">
                  Se tiver gasto de gasolina para ir até alunos presenciais, informe na semana correspondente abaixo
                </p>
              </div>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => openModalWithType('class')}
              >
                <i className="fa-solid fa-graduation-cap"></i> + Registrar Aula Particular
              </button>
            </div>

            <div className="weeks-grid">
              {weeklySummary.map((w, idx) => {
                const fuelInputId = `class-week-fuel-${idx}`;
                return (
                  <div key={w.weekLabel} className="week-card">
                    <div className="week-card-top">
                      <strong>{w.weekLabel}</strong>
                      <span className="badge-pill badge-emerald">{w.classesCount}h aulas</span>
                    </div>
                    <div style={{ marginTop: '8px' }}>
                      <label
                        htmlFor={fuelInputId}
                        style={{
                          display: 'block',
                          fontSize: '11px',
                          fontWeight: 600,
                          color: 'var(--text-muted)',
                          marginBottom: '4px'
                        }}
                      >
                        <i className="fa-solid fa-gas-pump"></i> Gasolina das aulas (R$)
                      </label>
                      <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                        <CurrencyInput
                          id={fuelInputId}
                          placeholder="0,00"
                          value={w.weeklyFuel || ''}
                          onChange={(e) =>
                            onUpdateWeeklyExtraFuel &&
                            onUpdateWeeklyExtraFuel(selectedMonth, w.weekLabel, e.target.value)
                          }
                          style={{
                            flex: 1,
                            minWidth: 0,
                            padding: '6px 8px',
                            fontSize: '12.5px',
                            borderRadius: '8px',
                            border: '1px solid var(--border-color)',
                            background: 'var(--bg-card)',
                            color: 'var(--text-main)'
                          }}
                        />
                        {idx < WEEKS.length - 1 && w.weeklyFuel > 0 && onSplitWeeklyExtraFuel && (
                          <button
                            type="button"
                            className="btn btn-sm btn-soft"
                            onClick={() =>
                              onSplitWeeklyExtraFuel(selectedMonth, w.weekLabel, WEEKS[idx + 1])
                            }
                            style={{ padding: '6px 8px', fontSize: '11px' }}
                          >
                            ÷ 2 sem.
                          </button>
                        )}
                      </div>
                      {idx >= 3 && w.fuelCarryOver > 0 && w.weeklyFuel > 0 && onCarryFuelToNextMonth && (
                        <button
                          type="button"
                          className="btn btn-sm btn-soft"
                          style={{ marginTop: '6px', padding: '3px 8px', fontSize: '11px', width: '100%' }}
                          onClick={() =>
                            onCarryFuelToNextMonth(selectedMonth, w.weekLabel, w.fuelCarryOver)
                          }
                        >
                          <i className="fa-solid fa-forward"></i> Levar {formatCurrency(w.fuelCarryOver)} p/ próximo mês
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}

      {/* =========================================================
          SUB-ABA 5: UBER & TANQUES
         ========================================================= */}
      {activeSubTab === 'uber' && (
        <>
          <div className="kpi-grid">
            <div className="kpi-card card">
              <div className="kpi-icon blue">
                <i className="fa-solid fa-car-side"></i>
              </div>
              <div className="kpi-info">
                <span className="kpi-label">Total Bruto no App</span>
                <strong className="kpi-value">{formatCurrency(uberSummary.gross)}</strong>
                <span className="kpi-sub">{uberSummary.count} tanque(s) no mês</span>
              </div>
            </div>

            <div className="kpi-card card">
              <div className="kpi-icon amber">
                <i className="fa-solid fa-gas-pump"></i>
              </div>
              <div className="kpi-info">
                <span className="kpi-label">Abastecimentos &amp; Merendas</span>
                <strong className="kpi-value text-amber">
                  - {formatCurrency(uberSummary.fuel + uberSummary.streetCost)}
                </strong>
                <span className="kpi-sub">
                  Gas.: {formatCurrency(uberSummary.fuel)} · Rua:{' '}
                  {formatCurrency(uberSummary.streetCost)}
                </span>
              </div>
            </div>

            <div className="kpi-card card">
              <div className="kpi-icon emerald">
                <i className="fa-solid fa-sack-dollar"></i>
              </div>
              <div className="kpi-info">
                <span className="kpi-label">Lucro Livre do Uber</span>
                <strong className="kpi-value text-emerald">
                  {formatCurrency(uberSummary.lucroLivre)}
                </strong>
                <span className="kpi-sub">
                  Após separar manutenção: <strong>{formatCurrency(uberSummary.freeNet)}</strong>
                </span>
              </div>
            </div>

            <div className="kpi-card card">
              <div className="kpi-icon teal">
                <i className="fa-solid fa-screwdriver-wrench"></i>
              </div>
              <div className="kpi-info">
                <span className="kpi-label">Reserva Manutenção Carro</span>
                <strong className="kpi-value">{formatCurrency(uberSummary.maintenanceReserve)}</strong>
                <span className="kpi-sub">Calculada sobre o Lucro Livre</span>
              </div>
            </div>
          </div>

          <div
            className="card"
            style={{
              marginBottom: '20px',
              borderLeft: '4px solid var(--primary)',
              background: 'var(--bg-card)'
            }}
          >
            <div className="card-header flex-between wrap" style={{ marginBottom: '12px' }}>
              <div>
                <h3>🚗 Diário dos Meus Tanques de Uber — {getMonthLabel(selectedMonth)}</h3>
                <p className="card-subtitle">
                  Cadastre o dia em que abasteceu e vá somando quanto recebeu e as merendas/gastos do dia!
                </p>
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                {uberSummary.pendingMaintenanceTransfer > 0 && onTransferUberMaintenanceToGoal && (
                  <button
                    type="button"
                    className="btn btn-sm btn-soft"
                    onClick={() =>
                      onTransferUberMaintenanceToGoal(
                        selectedMonth,
                        uberSummary.pendingMaintenanceTransfer
                      )
                    }
                  >
                    <i className="fa-solid fa-piggy-bank"></i> Guardar{' '}
                    {formatCurrency(uberSummary.pendingMaintenanceTransfer)} na Caixinha do Carro
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => openModalWithType('uber')}
                >
                  <i className="fa-solid fa-gas-pump"></i> + Abasteci Hoje
                </button>
              </div>
            </div>

            {monthUberTanks.length === 0 ? (
              <div
                style={{
                  padding: '20px',
                  borderRadius: '12px',
                  background: 'var(--bg-subtle)',
                  border: '1px dashed var(--border-color)',
                  textAlign: 'center',
                  color: 'var(--text-muted)'
                }}
              >
                Nenhum abastecimento de Uber registrado neste mês. Clique em{' '}
                <strong>&quot;+ Abasteci Hoje&quot;</strong>!
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {monthUberTanks.map((tank) => renderInteractiveBatchCard(tank, 'uber'))}
              </div>
            )}
          </div>
        </>
      )}

      {/* =========================================================
          TABELA DETALHADA (FILTRADA AUTOMATICAMENTE PELA SUB-ABA ATIVA)
         ========================================================= */}
      <div className="card table-card">
        <div className="tabs-and-filters">
          <div>
            <strong style={{ fontSize: '14.5px' }}>
              {activeSubTab === 'fruits'
                ? '📋 Histórico de Remessas de Frutas'
                : activeSubTab === 'commissions'
                ? '📋 Histórico de Comissões TikTok & Lojas'
                : activeSubTab === 'classes'
                ? '📋 Histórico de Aulas Particulares'
                : activeSubTab === 'uber'
                ? '📋 Histórico de Tanques Uber'
                : '📋 Todos os Registros do Mês'}
            </strong>
          </div>

          <div className="inline-filters">
            <div className="search-input-wrap sm">
              <i className="fa-solid fa-magnifying-glass"></i>
              <input
                id="ext-search"
                type="text"
                placeholder="Buscar fruta, loja, aluno, Uber..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <select
              id="ext-status-filter"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="all">Todos os Status</option>
              <option value="received">Já Recebidos / Sacados</option>
              <option value="pending">Pendentes / A Receber</option>
            </select>
          </div>
        </div>

        <table className="data-table responsive-cards-table">
          <thead>
            <tr>
              <th className="text-center">Data &amp; Semana</th>
              <th>Descrição</th>
              <th>Origem / Plataforma</th>
              <th className="text-center">Faturamento vs. Custos</th>
              <th className="text-center">Lucro Livre / Spread</th>
              <th className="text-center">Primícias &amp; Reservas</th>
              <th className="text-center">De Quem</th>
              <th className="text-center">Status (1 Clique)</th>
              <th className="text-center">Ações</th>
            </tr>
          </thead>
          <tbody>
            {filteredTableItems.map((item) => {
              const split = computeItemSplitOnLucroLivre(item);
              const isClass = item.type === 'class';
              const isUber = item.type === 'uber';
              const isFruits = item.type === 'fruits';
              const isComm =
                item.type === 'commission' || item.type === 'sale' || item.type === 'service';

              const badgeBg = isFruits
                ? '#fce7f3'
                : isComm
                ? '#ede9fe'
                : isUber
                ? '#dcfce7'
                : '#dbeafe';
              const badgeColor = isFruits
                ? '#db2777'
                : isComm
                ? '#7c3aed'
                : isUber
                ? '#15803d'
                : '#2563eb';
              const badgeIcon = isFruits
                ? 'fa-apple-whole'
                : isComm
                ? 'fa-mobile-screen-button'
                : isUber
                ? 'fa-car-side'
                : 'fa-chalkboard-user';

              const itemLogs = Array.isArray(item.tankLogs) ? item.tankLogs : [];
              const hasExpandableLogs = (isUber || isFruits) && (itemLogs.length > 0 || split.fuelCost > 0);
              const isRowExpanded = Boolean(expandedHistoryRows[item.id]);
              const earningDates = Array.from(
                new Set(
                  itemLogs
                    .filter((l) => l.kind !== 'expense' && l.date)
                    .sort((a, b) => a.date.localeCompare(b.date))
                    .map((l) => l.date)
                )
              );
              const uberDaysNames = earningDates
                .map((dt) => getWeekdayInfo(dt).short)
                .filter(Boolean)
                .join(', ');

              return (
                <React.Fragment key={item.id}>
                <tr>
                  <td className="text-center" data-label="Data & Semana">
                    <div>
                      <strong className="font-mono-val">{formatDateBR(item.date)}</strong>
                      <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                        {item.weekOfMonth}
                      </div>
                    </div>
                  </td>
                  <td className="mobile-card-title-cell">
                    <div className="cell-title-with-icon">
                      <span
                        className="cat-icon-badge"
                        style={{ backgroundColor: badgeBg, color: badgeColor }}
                      >
                        <i className={`fa-solid ${badgeIcon}`}></i>
                      </span>
                      <div>
                        <strong>{item.title}</strong>
                        <small style={{ display: 'block' }}>
                          {isFruits
                            ? `Venda de Frutas${
                                split.roiPct > 0 ? ` · Retorno +${split.roiPct}%` : ''
                              }`
                            : isUber
                            ? `${
                                earningDates.length > 0
                                  ? `${earningDates.length}d (${uberDaysNames})`
                                  : 'Giro Uber'
                              }${
                                split.fuelCost > 0
                                  ? ` · ⛽ ${formatCurrency(split.fuelCost)}`
                                  : ''
                              }${
                                split.streetCost > 0
                                  ? ` · 🍔 ${formatCurrency(split.streetCost)}`
                                  : ''
                              }`
                            : isClass
                            ? `${item.hoursOrQty}h × ${formatCurrency(item.unitPrice)}`
                            : `${item.notes || 'Comissão / Loja Virtual'}${
                                item.expectedReleaseDate
                                  ? ` · Prev. saque ${formatDateBR(item.expectedReleaseDate).slice(0, 5)}`
                                  : ''
                              }`}
                        </small>
                        {hasExpandableLogs && (
                          <button
                            type="button"
                            className="btn-link"
                            style={{ fontSize: '11.5px', padding: 0, marginTop: '2px' }}
                            onClick={() =>
                              setExpandedHistoryRows((prev) => ({
                                ...prev,
                                [item.id]: !isRowExpanded
                              }))
                            }
                          >
                            {isRowExpanded ? 'Ocultar dias e gastos ▴' : 'Ver dias e gastos ▾'}
                          </button>
                        )}
                      </div>
                    </div>
                  </td>
                  <td data-label="Origem / Plataforma">
                    <strong>
                      {isFruits
                        ? '🍓 Frutas (Spread)'
                        : isComm
                        ? item.storePlatform || item.studentOrClient || '🎵 TikTok Shop'
                        : isUber
                        ? item.appPlatform || 'Uber'
                        : item.studentOrClient || '-'}
                    </strong>
                  </td>
                  <td className="text-center" data-label="Bruto vs. Custos">
                    <div style={{ fontSize: '12px' }}>
                      <div className="text-emerald font-mono-val">
                        +{formatCurrency(split.rawGross)}
                      </div>
                      {split.totalDirectCost > 0 && (
                        <div className="text-amber font-mono-val" style={{ fontSize: '11px' }}>
                          -{formatCurrency(split.totalDirectCost)} custo
                        </div>
                      )}
                    </div>
                  </td>
                  <td className="text-center mobile-card-highlight-val" data-label="Lucro Livre">
                    <strong
                      className={`font-mono-val ${
                        split.lucroLivreSigned < 0 ? 'text-amber' : 'text-emerald'
                      }`}
                    >
                      {formatCurrency(split.lucroLivreSigned)}
                    </strong>
                  </td>
                  <td className="text-center" data-label="Primícias & Reservas">
                    {split.lucroLivre <= 0 ? (
                      <span style={{ color: 'var(--text-muted)', fontSize: '11.5px' }}>
                        Em apuração
                      </span>
                    ) : item.status !== 'received' ? (
                      <span style={{ color: 'var(--text-muted)', fontSize: '11.5px' }}>
                        Aguardando saque
                      </span>
                    ) : split.totalConsecrated > 0 || split.maintenanceReserve > 0 ? (
                      <div>
                        <strong className="font-mono-val">
                          {formatCurrency(split.totalConsecrated + split.maintenanceReserve)}
                        </strong>
                        <div style={{ fontSize: '11px', color: 'var(--primary)', fontWeight: 600 }}>
                          Sobra: {formatCurrency(split.finalCleanPocket)}
                        </div>
                      </div>
                    ) : (
                      <span style={{ color: 'var(--text-muted)', fontSize: '12px' }}>Isento</span>
                    )}
                  </td>
                  <td className="text-center" data-label="De Quem">{renderOwnerBadge(item.owner)}</td>
                  <td className="text-center" data-label="Status">
                    <button
                      className={`status-toggle-btn ${
                        item.status === 'received' ? 'paid' : 'pending'
                      }`}
                      title="Clique para alternar entre Já Recebido/Sacado e Pendente"
                      onClick={() => onToggleExtraIncomeStatus(item.id)}
                    >
                      <i
                        className={`fa-solid ${
                          item.status === 'received' ? 'fa-circle-check' : 'fa-clock'
                        }`}
                      ></i>
                      {item.status === 'received'
                        ? isComm
                          ? 'Sacado'
                          : 'Recebido'
                        : 'Pendente'}
                    </button>
                  </td>
                  <td className="text-center mobile-card-actions-cell" style={{ whiteSpace: 'nowrap' }}>
                    <button
                      className="icon-btn"
                      title="Editar"
                      style={{ marginRight: '6px' }}
                      onClick={() => openEditModal(item)}
                    >
                      <i className="fa-solid fa-pencil"></i>
                    </button>
                    <button
                      className="icon-btn danger"
                      title="Excluir"
                      onClick={() => handleDeleteClick(item)}
                    >
                      <i className="fa-solid fa-trash"></i>
                    </button>
                  </td>
                </tr>
                {hasExpandableLogs && isRowExpanded && (
                  <tr className="tank-expanded-history-tr">
                    <td colSpan="9" style={{ padding: '10px 14px 14px 14px', background: 'var(--bg-subtle)' }}>
                      {renderOrganizedTankLedger(item, split, itemLogs, isFruits, {
                        collapsible: false,
                        readOnlyActions: true
                      })}
                    </td>
                  </tr>
                )}
                </React.Fragment>
              );
            })}
            {filteredTableItems.length === 0 && (
              <tr>
                <td colSpan="9" className="empty-table-cell">
                  Nenhum registro encontrado para esta aba no filtro atual.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* =========================================================
          MODAL UNIFICADO SOB MEDIDA PARA CADA FONTE DE RENDA
         ========================================================= */}
      {isModalOpen && (
        <div className="modal-backdrop" onClick={() => setIsModalOpen(false)}>
          <div
            className="modal-box lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <h3>
                <i
                  className={`fa-solid ${
                    form.type === 'fruits'
                      ? 'fa-apple-whole'
                      : form.type === 'commission'
                      ? 'fa-mobile-screen-button'
                      : form.type === 'uber'
                      ? 'fa-gas-pump'
                      : 'fa-graduation-cap'
                  }`}
                ></i>{' '}
                {editingId
                  ? 'Editar Registro'
                  : form.type === 'fruits'
                  ? 'Nova Compra / Remessa de Frutas (Spread)'
                  : form.type === 'commission'
                  ? 'Registrar Comissão (TikTok / Loja Virtual)'
                  : form.type === 'uber'
                  ? 'Novo Abastecimento / Giro Uber'
                  : 'Registrar Aula Particular'}
              </h3>
              <button className="close-btn" onClick={() => setIsModalOpen(false)}>
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>

            <form onSubmit={handleSubmit} className="modal-body">
              {!editingId && (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(4, 1fr)',
                    gap: '6px',
                    marginBottom: '14px',
                    background: 'var(--bg-subtle)',
                    padding: '4px',
                    borderRadius: '10px'
                  }}
                >
                  {[
                    { id: 'fruits', label: '🍓 Frutas' },
                    { id: 'commission', label: '📱 TikTok / Loja' },
                    { id: 'classes_btn', realId: 'class', label: '🎓 Aula' },
                    { id: 'uber', label: '🚗 Uber' }
                  ].map((opt) => {
                    const targetType = opt.realId || opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        className={`btn btn-sm ${
                          form.type === targetType ? 'btn-primary' : 'btn-outline'
                        }`}
                        style={{ border: 'none', padding: '7px 6px', fontSize: '12.5px' }}
                        onClick={() => openModalWithType(targetType)}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* =================================================
                  FORM 1: LOTE DA CEASA MULTI-FRUTAS (SPREAD POR FRUTA + QUANTIDADE KG/UN)
                 ================================================= */}
              {form.type === 'fruits' && (
                <>
                  <div className="form-grid-2">
                    <div className="form-group">
                      <label htmlFor="ext-fruit-title">Identificação do Lote / Compra *</label>
                      <input
                        id="ext-fruit-title"
                        type="text"
                        required
                        placeholder="Ex: Compra Ceasa Terça-feira"
                        value={form.title}
                        onChange={(e) => setForm({ ...form, title: e.target.value })}
                      />
                    </div>

                    <div className="form-group">
                      <label htmlFor="ext-date">Data da Ida à Ceasa *</label>
                      <input
                        id="ext-date"
                        type="date"
                        required
                        value={form.date}
                        onChange={(e) => {
                          const nextDt = e.target.value;
                          setForm((prev) => ({
                            ...prev,
                            date: nextDt,
                            weekOfMonth: getAutoWeekOfMonth(nextDt),
                            title:
                              !prev.title || prev.title.startsWith('🛒 Lote Ceasa —')
                                ? `🛒 Lote Ceasa — ${formatDateBR(nextDt)}`
                                : prev.title
                          }));
                        }}
                      />
                    </div>
                  </div>

                  {/* ATALHOS DE 1 CLIQUE PARA ADICIONAR FRUTAS AO LOTE */}
                  <div className="installment-plan-box">
                    <div style={{ marginBottom: '10px' }}>
                      <small style={{ display: 'block', fontWeight: 700, marginBottom: '6px', color: 'var(--text-secondary)' }}>
                        Toque para adicionar frutas compradas neste lote:
                      </small>
                      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                        {CEASA_FRUIT_QUICK_PICKS.map((pick) => (
                          <button
                            key={pick.name}
                            type="button"
                            className="btn btn-sm btn-outline"
                            style={{ padding: '4px 9px', fontSize: '11.5px' }}
                            onClick={() =>
                              setForm((prev) => ({
                                ...prev,
                                fruitItems: [
                                  ...(prev.fruitItems || []),
                                  {
                                    id: `fr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                                    name: pick.name,
                                    boughtQty: 1,
                                    unit: pick.unit,
                                    cost: '',
                                    initialSold: ''
                                  }
                                ]
                              }))
                            }
                          >
                            + {pick.name} ({pick.unit})
                          </button>
                        ))}
                        <button
                          type="button"
                          className="btn btn-sm btn-soft"
                          style={{ padding: '4px 9px', fontSize: '11.5px' }}
                          onClick={() =>
                            setForm((prev) => ({
                              ...prev,
                              fruitItems: [
                                ...(prev.fruitItems || []),
                                {
                                  id: `fr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                                  name: '',
                                  boughtQty: 1,
                                  unit: 'kg',
                                  cost: '',
                                  initialSold: ''
                                }
                              ]
                            }))
                          }
                        >
                          + Outra Fruta
                        </button>
                      </div>
                    </div>

                    {/* CABEÇALHO ÚNICO FIXO + LISTA COMPACTA COM ROLAGEM INTERNA (SUPORTA 10, 15, 20+ FRUTAS SEM ESTICAR O MODAL!) */}
                    <div
                      style={{
                        borderRadius: '10px',
                        border: '1px solid var(--border-color)',
                        background: 'var(--bg-card)',
                        overflow: 'hidden'
                      }}
                    >
                      <div className="ceasa-fruit-modal-head">
                        <span>Fruta ({(form.fruitItems || []).length}) *</span>
                        <span>Qtd *</span>
                        <span>Tipo</span>
                        <span>Gasto (R$) *</span>
                        <span>Já Vendido</span>
                        <span></span>
                      </div>

                      <div
                        style={{
                          maxHeight: '250px',
                          overflowY: 'auto',
                          padding: '6px 8px',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '6px'
                        }}
                      >
                        {(form.fruitItems || []).map((row, idx) => {
                          const qtyNum = Math.max(0, Number(row.boughtQty) || 0);
                          const costNum = Math.max(0, Number(row.cost) || 0);
                          const unitCostCalc = qtyNum > 0 && costNum > 0 ? costNum / qtyNum : 0;

                          const updateRow = (patch) => {
                            setForm((prev) => ({
                              ...prev,
                              fruitItems: (prev.fruitItems || []).map((r, i) =>
                                i === idx ? { ...r, ...patch } : r
                              )
                            }));
                          };

                          return (
                            <div
                              key={row.id || idx}
                              className="ceasa-fruit-modal-row"
                            >
                              <div>
                                <input
                                  id={`fr-name-${idx}`}
                                  aria-label={`Nome da fruta ${idx + 1}`}
                                  type="text"
                                  required
                                  placeholder="Ex: Morango"
                                  value={row.name}
                                  onChange={(e) => updateRow({ name: e.target.value })}
                                  style={{ padding: '6px 8px', fontSize: '12.5px', width: '100%' }}
                                />
                              </div>

                              <div>
                                <input
                                  id={`fr-qty-${idx}`}
                                  aria-label={`Quantidade da fruta ${idx + 1}`}
                                  type="number"
                                  step="any"
                                  min="0"
                                  placeholder="2"
                                  value={row.boughtQty}
                                  onChange={(e) => updateRow({ boughtQty: e.target.value })}
                                  style={{ padding: '6px 8px', fontSize: '12.5px', width: '100%' }}
                                />
                              </div>

                              <div>
                                <select
                                  id={`fr-unit-${idx}`}
                                  aria-label={`Unidade da fruta ${idx + 1}`}
                                  value={row.unit || 'kg'}
                                  onChange={(e) => updateRow({ unit: e.target.value })}
                                  style={{ padding: '6px 5px', fontSize: '12.5px', width: '100%' }}
                                >
                                  {FRUIT_UNITS.map((u) => (
                                    <option key={u.id} value={u.id}>
                                      {u.label}
                                    </option>
                                  ))}
                                </select>
                              </div>

                              <div>
                                <CurrencyInput
                                  id={`fr-cost-${idx}`}
                                  aria-label={`Valor gasto na fruta ${idx + 1}`}
                                  placeholder="0,00"
                                  value={row.cost}
                                  onChange={(e) => updateRow({ cost: e.target.value })}
                                  style={{ padding: '6px 8px', fontSize: '12.5px', width: '100%' }}
                                />
                                {unitCostCalc > 0 && (
                                  <small
                                    style={{
                                      fontSize: '10px',
                                      color: 'var(--primary)',
                                      fontWeight: 600,
                                      display: 'block',
                                      marginTop: '2px'
                                    }}
                                  >
                                    {formatCurrency(unitCostCalc)}/{row.unit || 'kg'}
                                  </small>
                                )}
                              </div>

                              <div>
                                <CurrencyInput
                                  id={`fr-sold-${idx}`}
                                  aria-label={`Valor já vendido da fruta ${idx + 1}`}
                                  placeholder="0,00"
                                  value={row.initialSold}
                                  onChange={(e) => updateRow({ initialSold: e.target.value })}
                                  style={{ padding: '6px 8px', fontSize: '12.5px', width: '100%' }}
                                />
                              </div>

                              <div style={{ display: 'flex', justifyContent: 'center' }}>
                                {(form.fruitItems || []).length > 1 && (
                                  <button
                                    type="button"
                                    className="icon-btn danger"
                                    title="Remover fruta do lote"
                                    style={{ height: '32px', width: '32px' }}
                                    onClick={() =>
                                      setForm((prev) => ({
                                        ...prev,
                                        fruitItems: prev.fruitItems.filter((_, i) => i !== idx)
                                      }))
                                    }
                                  >
                                    <i className="fa-solid fa-trash"></i>
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="form-grid-2" style={{ marginTop: '10px' }}>
                      <div className="form-group" style={{ marginBottom: 0 }}>
                        <label htmlFor="ext-fruit-extra">
                          Embalagens / Saquinhos / Ida à Ceasa (R$)
                        </label>
                        <CurrencyInput
                          id="ext-fruit-extra"
                          placeholder="0,00 (opcional)"
                          value={form.extraStreetCost}
                          onChange={(e) => setForm({ ...form, extraStreetCost: e.target.value })}
                        />
                      </div>

                      <div className="form-group" style={{ marginBottom: 0 }}>
                        <label htmlFor="ext-owner-fruits">De quem é esse lote?</label>
                        <select
                          id="ext-owner-fruits"
                          value={form.owner}
                          onChange={(e) => setForm({ ...form, owner: e.target.value })}
                        >
                          <option value="joint">🏠 Casal (Conjunto 50/50)</option>
                          <option value="partner1">👤 {couple.partner1Name}</option>
                          <option value="partner2">👤 {couple.partner2Name}</option>
                        </select>
                      </div>
                    </div>

                    <div
                      className="flex-between wrap"
                      style={{
                        marginTop: '10px',
                        paddingTop: '10px',
                        borderTop: '1px dashed var(--border-color)',
                        fontSize: '12.5px',
                        gap: '8px'
                      }}
                    >
                      <span style={{ color: 'var(--text-muted)' }}>
                        Total Comprado: <strong>{formatCurrency(modalPreview.totalCost)}</strong> ·
                        Já Arrecadado: <strong>{formatCurrency(modalPreview.gross)}</strong>
                      </span>
                      <strong
                        className={modalPreview.lucroLivreSigned < 0 ? 'text-amber' : 'text-emerald'}
                      >
                        {modalPreview.lucroLivreSigned < 0
                          ? `Em venda (falta cobrir ${formatCurrency(Math.abs(modalPreview.lucroLivreSigned))})`
                          : `Lucro no Spread: ${formatCurrency(modalPreview.lucroLivre)}${
                              modalPreview.roiPct > 0 ? ` (+${modalPreview.roiPct}%)` : ''
                            }`}
                      </strong>
                    </div>
                  </div>
                </>
              )}

              {/* =================================================
                  FORM 2: COMISSÕES TIKTOK & LOJAS VIRTUAIS
                 ================================================= */}
              {form.type === 'commission' && (
                <>
                  <div className="form-group">
                    <label>Plataforma / Loja Virtual *</label>
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      {STORE_PLATFORMS.map((st) => (
                        <button
                          key={st}
                          type="button"
                          className={`btn btn-sm ${
                            form.storePlatform === st ? 'btn-primary' : 'btn-outline'
                          }`}
                          style={{ padding: '5px 10px', fontSize: '12px' }}
                          onClick={() =>
                            setForm((prev) => ({
                              ...prev,
                              storePlatform: st,
                              title:
                                !prev.title || prev.title.startsWith('Comissão ')
                                  ? `Comissão ${st.replace(/^[^\s]+\s/, '')}`
                                  : prev.title
                            }))
                          }
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="form-grid-2">
                    <div className="form-group">
                      <label htmlFor="ext-comm-title">Descrição / Produto / Saque *</label>
                      <input
                        id="ext-comm-title"
                        type="text"
                        required
                        placeholder="Ex: Saque Comissões TikTok Shop, Vídeo Viral..."
                        value={form.title}
                        onChange={(e) => setForm({ ...form, title: e.target.value })}
                      />
                    </div>

                    <div className="form-group">
                      <label htmlFor="ext-comm-date">Data *</label>
                      <input
                        id="ext-comm-date"
                        type="date"
                        required
                        value={form.date}
                        onChange={(e) => {
                          const nextDt = e.target.value;
                          setForm((prev) => ({
                            ...prev,
                            date: nextDt,
                            weekOfMonth: getAutoWeekOfMonth(nextDt)
                          }));
                        }}
                      />
                    </div>
                  </div>

                  <div className="form-group">
                    <label htmlFor="ext-comm-release">Previsão de Liberação / Saque (Opcional)</label>
                    <input
                      id="ext-comm-release"
                      type="date"
                      value={form.expectedReleaseDate || ''}
                      onChange={(e) =>
                        setForm({ ...form, expectedReleaseDate: e.target.value })
                      }
                    />
                  </div>

                  <div className="installment-plan-box">
                    <div className="form-grid-2">
                      <div className="form-group" style={{ marginBottom: 0 }}>
                        <label htmlFor="ext-comm-gross">Valor da Comissão (R$) *</label>
                        <CurrencyInput
                          id="ext-comm-gross"
                          required
                          placeholder="Ex: 120,00"
                          value={form.uberGrossAmount}
                          onChange={(e) => setForm({ ...form, uberGrossAmount: e.target.value })}
                        />
                      </div>

                      <div className="form-group" style={{ marginBottom: 0 }}>
                        <label htmlFor="ext-comm-fee">Taxa / Impulsionamento (Opcional R$)</label>
                        <CurrencyInput
                          id="ext-comm-fee"
                          placeholder="0,00"
                          value={form.extraStreetCost}
                          onChange={(e) => setForm({ ...form, extraStreetCost: e.target.value })}
                        />
                      </div>
                    </div>

                    {modalPreview.lucroLivre > 0 && (
                      <div
                        className="flex-between wrap"
                        style={{
                          marginTop: '10px',
                          paddingTop: '10px',
                          borderTop: '1px dashed var(--border-color)',
                          fontSize: '12.5px'
                        }}
                      >
                        <span style={{ color: 'var(--text-muted)' }}>
                          Comissão Líquida: <strong>{formatCurrency(modalPreview.lucroLivre)}</strong>
                          {modalPreview.titheAndOffering > 0 &&
                            ` · Dízimo+Oferta: -${formatCurrency(modalPreview.titheAndOffering)}`}
                        </span>
                        <strong className="text-emerald">
                          Disponível Limpo: {formatCurrency(modalPreview.cleanPocket)}
                        </strong>
                      </div>
                    )}
                  </div>

                  <div className="form-grid-2" style={{ marginTop: '10px' }}>
                    <div className="form-group">
                      <label htmlFor="ext-owner-comm">De quem é essa comissão?</label>
                      <select
                        id="ext-owner-comm"
                        value={form.owner}
                        onChange={(e) => setForm({ ...form, owner: e.target.value })}
                      >
                        <option value="joint">🏠 Casal (Conjunto 50/50)</option>
                        <option value="partner2">👤 {couple.partner2Name}</option>
                        <option value="partner1">👤 {couple.partner1Name}</option>
                      </select>
                    </div>

                    <div className="form-group">
                      <label htmlFor="ext-status-comm">Situação na Plataforma</label>
                      <select
                        id="ext-status-comm"
                        value={form.status}
                        onChange={(e) => setForm({ ...form, status: e.target.value })}
                      >
                        <option value="received">✅ Já Sacado / Caiu na Conta</option>
                        <option value="pending">⏳ Pendente / A Liberar no App</option>
                      </select>
                    </div>
                  </div>
                </>
              )}

              {/* =================================================
                  FORM 3: UBER & TANQUES
                 ================================================= */}
              {form.type === 'uber' && (
                <>
                  <div className="form-grid-2">
                    <div className="form-group">
                      <label htmlFor="ext-date">Dia em que Abasteci *</label>
                      <input
                        id="ext-date"
                        type="date"
                        required
                        value={form.date}
                        onChange={(e) => {
                          const nextDt = e.target.value;
                          setForm((prev) => ({
                            ...prev,
                            date: nextDt,
                            weekOfMonth: getNextUberWorkWeek(extraIncomes, nextDt, editingId)
                          }));
                        }}
                      />
                    </div>

                    <div className="form-group">
                      <label htmlFor="ext-fuel-cost">Valor do Abastecimento (R$) *</label>
                      <CurrencyInput
                        id="ext-fuel-cost"
                        required={modalPreview.gross <= 0}
                        placeholder="Ex: 180,00"
                        value={form.fuelCost}
                        onChange={(e) => setForm({ ...form, fuelCost: e.target.value })}
                      />
                    </div>
                  </div>

                  <div className="form-grid-2">
                    <div className="form-group">
                      <label htmlFor="ext-uber-week">Semana de Trabalho *</label>
                      <select
                        id="ext-uber-week"
                        value={form.weekOfMonth}
                        onChange={(e) => setForm({ ...form, weekOfMonth: e.target.value })}
                      >
                        {WEEKS.map((w) => (
                          <option key={w} value={w}>
                            {w}
                          </option>
                        ))}
                      </select>
                      <small style={{ color: 'var(--text-muted)', fontSize: '11px' }}>
                        Avança automaticamente após fechar o tanque anterior
                      </small>
                    </div>

                    <div className="form-group">
                      <label htmlFor="ext-uber-closed-date">Data de Fechamento (Opcional)</label>
                      <input
                        id="ext-uber-closed-date"
                        type="date"
                        value={form.closedDate || ''}
                        onChange={(e) => setForm({ ...form, closedDate: e.target.value })}
                      />
                      <small style={{ color: 'var(--text-muted)', fontSize: '11px' }}>
                        Preenchida automaticamente ao clicar em Fechar Tanque
                      </small>
                    </div>
                  </div>

                  <div
                    className="installment-plan-box"
                    style={{ marginTop: '4px', marginBottom: '10px' }}
                  >
                    <div className="form-grid-2">
                      <div className="form-group" style={{ marginBottom: 0 }}>
                        <label htmlFor="ext-fuel-pay">Como pagou o Abastecimento?</label>
                        <select
                          id="ext-fuel-pay"
                          value={form.fuelPaymentMethod || 'PIX'}
                          onChange={(e) =>
                            setForm((prev) => ({
                              ...prev,
                              fuelPaymentMethod: e.target.value,
                              fuelCardId:
                                e.target.value === 'Cartão de Crédito'
                                  ? prev.fuelCardId || state?.cards?.[0]?.id || ''
                                  : ''
                            }))
                          }
                        >
                          <option value="PIX">⚡ PIX / Conta</option>
                          <option value="Cartão de Crédito">💳 Cartão de Crédito</option>
                          <option value="Cartão de Débito">💳 Cartão de Débito</option>
                          <option value="Dinheiro">💵 Dinheiro</option>
                        </select>
                      </div>

                      {form.fuelPaymentMethod === 'Cartão de Crédito' && (
                        <div className="form-group" style={{ marginBottom: 0 }}>
                          <label htmlFor="ext-fuel-card">Qual Cartão usou?</label>
                          <select
                            id="ext-fuel-card"
                            value={form.fuelCardId || ''}
                            onChange={(e) =>
                              setForm((prev) => ({ ...prev, fuelCardId: e.target.value }))
                            }
                          >
                            {(state?.cards || []).map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>
                    <label
                      htmlFor="ext-fuel-link"
                      className="checkbox-label"
                      style={{ marginTop: '10px', fontSize: '12.5px' }}
                    >
                      <input
                        id="ext-fuel-link"
                        type="checkbox"
                        checked={Boolean(form.fuelLinkToTransactions)}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            fuelLinkToTransactions: e.target.checked
                          }))
                        }
                      />
                      <span>
                        Registrar abastecimento automaticamente em{' '}
                        <strong>Lançamentos &amp; Fatura do Cartão</strong>
                      </span>
                    </label>
                  </div>

                  <div className="installment-plan-box" style={{ marginTop: '4px' }}>
                    <div className="form-grid-2">
                      <div className="form-group" style={{ marginBottom: 0 }}>
                        <label htmlFor="ext-uber-gross">
                          {editingId && Array.isArray(form.existingTankLogs) && form.existingTankLogs.length > 0
                            ? 'Somar Novo Ganho ao Tanque (R$)'
                            : 'Quanto Recebi nesse Período (R$)'}
                        </label>
                        <CurrencyInput
                          id="ext-uber-gross"
                          placeholder="Opcional agora (pode lançar depois!)"
                          value={form.uberGrossAmount}
                          onChange={(e) => setForm({ ...form, uberGrossAmount: e.target.value })}
                        />
                      </div>

                      <div className="form-group" style={{ marginBottom: 0 }}>
                        <label htmlFor="ext-street-cost">
                          {editingId && Array.isArray(form.existingTankLogs) && form.existingTankLogs.length > 0
                            ? 'Somar Merenda / Gasto Extra (R$)'
                            : 'Merenda / Gasto Extra no Dia (R$)'}
                        </label>
                        <CurrencyInput
                          id="ext-street-cost"
                          placeholder="Opcional (ex: 15,00 merenda)"
                          value={form.extraStreetCost}
                          onChange={(e) => setForm({ ...form, extraStreetCost: e.target.value })}
                        />
                      </div>
                    </div>

                    <div
                      style={{
                        marginTop: '12px',
                        paddingTop: '10px',
                        borderTop: '1px dashed var(--border-color)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '8px'
                      }}
                    >
                      <label
                        htmlFor="ext-maint-enable"
                        className="checkbox-inline"
                        style={{ fontSize: '12.5px', margin: 0 }}
                      >
                        <input
                          id="ext-maint-enable"
                          type="checkbox"
                          checked={form.enableMaintenanceReserve}
                          onChange={(e) =>
                            setForm({ ...form, enableMaintenanceReserve: e.target.checked })
                          }
                        />
                        <span>
                          🔧 Reserva p/ <strong>Manutenção</strong> (% sobre o Lucro Livre)
                        </span>
                      </label>

                      {form.enableMaintenanceReserve && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                          {[5, 10, 15].map((pctVal) => (
                            <button
                              key={pctVal}
                              type="button"
                              className={`btn btn-sm ${
                                Number(form.maintenanceReservePct) === pctVal
                                  ? 'btn-primary'
                                  : 'btn-outline'
                              }`}
                              style={{ padding: '2px 8px', fontSize: '11.5px' }}
                              onClick={() =>
                                setForm({ ...form, maintenanceReservePct: pctVal })
                              }
                            >
                              {pctVal}%
                            </button>
                          ))}
                          <input
                            id="ext-maint-pct"
                            aria-label="Percentual da reserva de manutenção"
                            type="number"
                            min="1"
                            max="50"
                            step="1"
                            value={form.maintenanceReservePct}
                            onChange={(e) =>
                              setForm({ ...form, maintenanceReservePct: e.target.value })
                            }
                            style={{
                              width: '54px',
                              padding: '3px 6px',
                              fontSize: '12px',
                              borderRadius: '6px',
                              border: '1px solid var(--border-color)',
                              background: 'var(--bg-card)',
                              color: 'var(--text-main)'
                            }}
                          />
                        </div>
                      )}
                    </div>

                    <div
                      style={{
                        marginTop: '10px',
                        paddingTop: '10px',
                        borderTop: '1px dashed var(--border-color)',
                        fontSize: '12.5px'
                      }}
                    >
                      <div className="flex-between wrap" style={{ gap: '8px' }}>
                        <span style={{ color: 'var(--text-muted)' }}>
                          Recebido: <strong>{formatCurrency(modalPreview.gross)}</strong> − Abast.:{' '}
                          <strong>{formatCurrency(modalPreview.fuel)}</strong>
                          {modalPreview.street > 0 && (
                            <>
                              {' '}− Merenda: <strong>{formatCurrency(modalPreview.street)}</strong>
                            </>
                          )}
                        </span>
                        <strong
                          className={modalPreview.lucroLivreSigned < 0 ? 'text-amber' : 'text-emerald'}
                        >
                          {modalPreview.lucroLivreSigned < 0
                            ? `Tanque em aberto (${formatCurrency(Math.abs(modalPreview.lucroLivreSigned))} p/ abater)`
                            : `Lucro Livre: ${formatCurrency(modalPreview.lucroLivre)}`}
                        </strong>
                      </div>
                    </div>
                  </div>

                  <div style={{ marginTop: '10px', marginBottom: '10px' }}>
                    <button
                      type="button"
                      className="btn-link"
                      style={{ fontSize: '12.5px' }}
                      onClick={() => setShowUberAdvanced((prev) => !prev)}
                    >
                      <i className={`fa-solid ${showUberAdvanced ? 'fa-chevron-up' : 'fa-chevron-down'}`}></i>{' '}
                      {showUberAdvanced
                        ? 'Ocultar opções extras'
                        : 'Opções extras opcionais (App, KM, Horas, Quem realizou)'}
                    </button>

                    {showUberAdvanced && (
                      <div
                        style={{
                          marginTop: '10px',
                          padding: '12px',
                          borderRadius: '10px',
                          background: 'var(--bg-subtle)',
                          border: '1px solid var(--border-color)'
                        }}
                      >
                        <div className="form-grid-3">
                          <div className="form-group">
                            <label htmlFor="ext-uber-platform">App</label>
                            <select
                              id="ext-uber-platform"
                              value={form.appPlatform}
                              onChange={(e) => setForm({ ...form, appPlatform: e.target.value })}
                            >
                              {UBER_PLATFORMS.map((p) => (
                                <option key={p} value={p}>
                                  {p}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="form-group">
                            <label htmlFor="ext-uber-km">KM Rodados</label>
                            <input
                              id="ext-uber-km"
                              type="number"
                              min="0"
                              placeholder="Opcional"
                              value={form.kmDriven}
                              onChange={(e) => setForm({ ...form, kmDriven: e.target.value })}
                            />
                          </div>

                          <div className="form-group">
                            <label htmlFor="ext-uber-hours">Horas Online</label>
                            <input
                              id="ext-uber-hours"
                              type="number"
                              step="0.5"
                              min="0"
                              placeholder="Opcional"
                              value={form.onlineHours}
                              onChange={(e) => setForm({ ...form, onlineHours: e.target.value })}
                            />
                          </div>
                        </div>

                        <div className="form-grid-2">
                          <div className="form-group" style={{ marginBottom: 0 }}>
                            <label htmlFor="ext-owner">Quem realizou?</label>
                            <select
                              id="ext-owner"
                              value={form.owner}
                              onChange={(e) => setForm({ ...form, owner: e.target.value })}
                            >
                              <option value="partner1">{couple.partner1Name}</option>
                              <option value="partner2">{couple.partner2Name}</option>
                              <option value="joint">🏠 Casal (Conjunto)</option>
                            </select>
                          </div>

                          <div className="form-group" style={{ marginBottom: 0 }}>
                            <label htmlFor="ext-notes">Observações</label>
                            <input
                              id="ext-notes"
                              type="text"
                              placeholder="Opcional"
                              value={form.notes}
                              onChange={(e) => setForm({ ...form, notes: e.target.value })}
                            />
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </>
              )}

              {/* =================================================
                  FORM 4: AULAS PARTICULARES
                 ================================================= */}
              {form.type === 'class' && (
                <>
                  <div className="form-grid-2">
                    <div className="form-group">
                      <label htmlFor="ext-date-class">Data da Aula *</label>
                      <input
                        id="ext-date-class"
                        type="date"
                        required
                        value={form.date}
                        onChange={(e) => {
                          const nextDt = e.target.value;
                          setForm((prev) => ({
                            ...prev,
                            date: nextDt,
                            weekOfMonth: getAutoWeekOfMonth(nextDt)
                          }));
                        }}
                      />
                    </div>

                    <div className="form-group">
                      <label htmlFor="ext-week-class">Semana do Mês *</label>
                      <select
                        id="ext-week-class"
                        value={form.weekOfMonth}
                        onChange={(e) => setForm({ ...form, weekOfMonth: e.target.value })}
                      >
                        {WEEKS.map((w) => (
                          <option key={w} value={w}>
                            {w}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {savedStudents.length > 0 && (
                    <div className="form-group" style={{ marginBottom: '12px' }}>
                      <label htmlFor="ext-saved-student">Preencher Rápido (Aluno Frequente)</label>
                      <select
                        id="ext-saved-student"
                        defaultValue=""
                        onChange={(e) => {
                          const found = savedStudents.find((s) => s.id === e.target.value);
                          if (found) {
                            setForm((prev) => ({
                              ...prev,
                              studentOrClient: found.name,
                              title: found.defaultTitle || `Aula Particular — ${found.name}`,
                              unitPrice: found.unitPrice || prev.unitPrice
                            }));
                          }
                        }}
                      >
                        <option value="">Selecionar aluno salvo...</option>
                        {savedStudents.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name} ({formatCurrency(s.unitPrice)}/h)
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="form-grid-2">
                    <div className="form-group">
                      <label htmlFor="ext-title">Matéria / Descrição da Aula *</label>
                      <input
                        id="ext-title"
                        type="text"
                        required
                        value={form.title}
                        onChange={(e) => setForm({ ...form, title: e.target.value })}
                      />
                    </div>

                    <div className="form-group">
                      <label htmlFor="ext-client">Nome do Aluno / Turma</label>
                      <input
                        id="ext-client"
                        type="text"
                        value={form.studentOrClient}
                        onChange={(e) => setForm({ ...form, studentOrClient: e.target.value })}
                      />
                      <label
                        className="checkbox-inline"
                        htmlFor="ext-save-student"
                        style={{ marginTop: '6px', fontSize: '12px' }}
                      >
                        <input
                          id="ext-save-student"
                          type="checkbox"
                          checked={saveStudent}
                          onChange={(e) => setSaveStudent(e.target.checked)}
                        />
                        <span>Salvar aluno p/ próximas aulas</span>
                      </label>
                    </div>
                  </div>

                  <div className="installment-plan-box">
                    <div className="form-grid-3">
                      <div className="form-group">
                        <label htmlFor="ext-qty">Horas / Aulas *</label>
                        <input
                          id="ext-qty"
                          type="number"
                          step="0.5"
                          min="0.5"
                          required
                          value={form.hoursOrQty}
                          onChange={(e) => setForm({ ...form, hoursOrQty: e.target.value })}
                        />
                      </div>

                      <div className="form-group">
                        <label htmlFor="ext-unit">Valor Hora (R$) *</label>
                        <CurrencyInput
                          id="ext-unit"
                          required
                          placeholder="90,00"
                          value={form.unitPrice}
                          onChange={(e) => setForm({ ...form, unitPrice: e.target.value })}
                        />
                      </div>

                      <div className="form-group">
                        <label htmlFor="ext-fuel-cost-std">Gasolina / Deslocamento (R$)</label>
                        <CurrencyInput
                          id="ext-fuel-cost-std"
                          placeholder="0,00"
                          value={form.fuelCost}
                          onChange={(e) => setForm({ ...form, fuelCost: e.target.value })}
                        />
                      </div>
                    </div>

                    <div className="flex-between wrap" style={{ marginTop: '8px', fontSize: '13px' }}>
                      <span style={{ color: 'var(--text-muted)' }}>
                        Bruto: <strong>{formatCurrency(modalPreview.gross)}</strong>
                      </span>
                      <strong className="text-emerald">
                        Lucro Livre: {formatCurrency(modalPreview.lucroLivre)}
                      </strong>
                    </div>
                  </div>

                  <div className="form-grid-2" style={{ marginTop: '10px' }}>
                    <div className="form-group">
                      <label htmlFor="ext-owner-std">Quem ministrou?</label>
                      <select
                        id="ext-owner-std"
                        value={form.owner}
                        onChange={(e) => setForm({ ...form, owner: e.target.value })}
                      >
                        <option value="partner1">{couple.partner1Name}</option>
                        <option value="partner2">{couple.partner2Name}</option>
                        <option value="joint">🏠 Casal (Conjunto)</option>
                      </select>
                    </div>

                    <div className="form-group">
                      <label htmlFor="ext-status-std">Status do Recebimento</label>
                      <select
                        id="ext-status-std"
                        value={form.status}
                        onChange={(e) => setForm({ ...form, status: e.target.value })}
                      >
                        <option value="received">Já Recebido</option>
                        <option value="pending">A Receber</option>
                      </select>
                    </div>
                  </div>
                </>
              )}

              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => setIsModalOpen(false)}
                >
                  Cancelar
                </button>
                <button type="submit" className="btn btn-primary">
                  <i className="fa-solid fa-check"></i>{' '}
                  {editingId ? 'Salvar Alterações' : 'Salvar Registro'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
