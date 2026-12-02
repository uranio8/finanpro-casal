import React, { useState, useMemo, useEffect } from 'react';
import {
  formatCurrency,
  formatDateBR,
  getMonthLabel,
  getMonthlyExtraNetSummary,
  addDaysToDate,
  getAutoWeekOfMonth,
  computeTankMonthSplit
} from '../utils/formatters';
import CurrencyInput from './CurrencyInput';

const WEEKS = ['Semana 1', 'Semana 2', 'Semana 3', 'Semana 4', 'Semana 5'];
const UBER_PLATFORMS = ['Uber', '99Pop', 'Uber + 99', 'InDrive', 'Múltiplos Apps'];

export default function ExtraIncomeView({
  state,
  onAddExtraIncome,
  onUpdateExtraIncome,
  onToggleExtraIncomeStatus,
  onDeleteExtraIncome,
  onUpdateWeeklyExtraFuel,
  onSplitWeeklyExtraFuel,
  onSaveStudentProfile,
  onCarryFuelToNextMonth,
  onTransferUberMaintenanceToGoal
}) {
  const [saveStudent, setSaveStudent] = useState(false);
  const [selectedWeek, setSelectedWeek] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all'); // 'all' | 'uber' | 'class' | 'sale' | 'service'
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'received' | 'pending'
  const [search, setSearch] = useState('');

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [splitTankAcrossMonths, setSplitTankAcrossMonths] = useState(true);

  const defaultDate = `${state.selectedMonth}-11`;
  const [form, setForm] = useState({
    title: '',
    type: 'class',
    uberEntryMode: 'cycle', // 'cycle' | 'daily' | 'fuel_only'
    appPlatform: 'Uber',
    daysCount: 4,
    uberGrossAmount: '',
    extraStreetCost: 0,
    onlineHours: '',
    tripsCount: '',
    kmDriven: '',
    enableMaintenanceReserve: false,
    maintenanceReservePct: 10,
    studentOrClient: '',
    weekOfMonth: getAutoWeekOfMonth(defaultDate),
    date: defaultDate,
    hoursOrQty: 2,
    unitPrice: 90,
    fuelCost: 0,
    owner: 'partner1',
    status: 'received',
    applyTitheAndOffering: true,
    notes: ''
  });

  const { extraIncomes = [], savedStudents = [], selectedMonth, couple, ownerFilter } = state;
  const isJointFilter = ownerFilter === 'joint';

  // Fechar modal ao pressionar tecla Escape (WCAG)
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && isModalOpen) {
        setIsModalOpen(false);
        setEditingId(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isModalOpen]);

  const openModalWithType = (type = 'class', uberMode = 'cycle') => {
    setEditingId(null);
    const startDt = `${selectedMonth}-05`;
    const autoWeek = getAutoWeekOfMonth(startDt);
    const isUber = type === 'uber';
    const defaultTitle = isUber
      ? uberMode === 'fuel_only'
        ? 'Abastecimento Uber (Tanque p/ 4 dias)'
        : uberMode === 'daily'
        ? 'Corridas Uber do Dia'
        : 'Ciclo Uber (Tanque 4 dias)'
      : type === 'class'
      ? 'Aula Particular — '
      : 'Venda — ';

    setSplitTankAcrossMonths(uberMode === 'fuel_only' || uberMode === 'daily');
    setForm({
      title: defaultTitle,
      type,
      uberEntryMode: uberMode,
      appPlatform: 'Uber',
      daysCount: isUber ? (uberMode === 'daily' ? 1 : 4) : 1,
      uberGrossAmount: '',
      extraStreetCost: 0,
      onlineHours: '',
      tripsCount: '',
      kmDriven: '',
      enableMaintenanceReserve: false,
      maintenanceReservePct: 10,
      studentOrClient: isUber ? 'Uber' : '',
      weekOfMonth: autoWeek,
      date: startDt,
      hoursOrQty: type === 'class' ? 2 : 1,
      unitPrice: type === 'class' ? 90 : 100,
      fuelCost: 0,
      owner: type === 'sale' ? 'partner2' : 'partner1',
      status: 'received',
      applyTitheAndOffering: true,
      notes: ''
    });
    setIsModalOpen(true);
  };

  const openEditModal = (item) => {
    setEditingId(item.id);
    const isUber = item.type === 'uber';
    const rawGross =
      item.grossAmount !== undefined
        ? Number(item.grossAmount || 0)
        : Math.max(0, Number(item.amount || 0)) + Math.max(0, Number(item.fuelCost || 0));
    const maintPct = Number(item.maintenanceReservePct || 0);

    setSplitTankAcrossMonths(false);
    setForm({
      title: item.title || '',
      type: item.type || 'class',
      uberEntryMode:
        item.uberEntryMode || (isUber && rawGross === 0 && Number(item.fuelCost) > 0 ? 'fuel_only' : 'cycle'),
      appPlatform: item.appPlatform || 'Uber',
      daysCount: Math.max(1, Number(item.daysCount || (isUber ? 4 : 1))),
      uberGrossAmount: isUber ? (rawGross > 0 ? rawGross : '') : '',
      extraStreetCost: Number(item.extraStreetCost || 0),
      onlineHours: item.onlineHours || '',
      tripsCount: item.tripsCount || '',
      kmDriven: item.kmDriven || '',
      enableMaintenanceReserve: maintPct > 0 || Number(item.maintenanceReserveAmount || 0) > 0,
      maintenanceReservePct: maintPct > 0 ? maintPct : 10,
      studentOrClient: item.studentOrClient || '',
      weekOfMonth: item.weekOfMonth || getAutoWeekOfMonth(item.date),
      date: item.date || `${selectedMonth}-11`,
      hoursOrQty: item.hoursOrQty || 1,
      unitPrice: item.unitPrice || Math.max(0, Number(item.amount || 0)),
      fuelCost: Number(item.fuelCost || 0),
      owner: item.owner || 'partner1',
      status: item.status || 'received',
      applyTitheAndOffering: item.applyTitheAndOffering !== false,
      notes: item.notes || ''
    });
    setIsModalOpen(true);
  };

  // Filter by active month & ownerFilter
  const monthItems = useMemo(() => {
    if (ownerFilter === 'joint') return [];
    return extraIncomes
      .filter((item) => {
        if (!item.date || !item.date.startsWith(selectedMonth)) return false;
        if (ownerFilter === 'partner1' && item.owner !== 'partner1') return false;
        if (ownerFilter === 'partner2' && item.owner !== 'partner2') return false;
        return true;
      })
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [extraIncomes, selectedMonth, ownerFilter]);

  // Calculate Tithe (10%) + Offering (%) for an individual row
  const computeItemTitheAndOffering = (item) => {
    const signedNet = Number(item.amount || 0);
    if (
      signedNet <= 0 ||
      !couple.titheEnabled ||
      !couple.includeExtraInTithe ||
      item.applyTitheAndOffering === false
    ) {
      return { tithe: 0, offering: 0, totalConsecrated: 0, netAmount: signedNet };
    }
    const tithePct = Number(couple.tithePercent ?? 10);
    const offeringPct =
      item.owner === 'partner2'
        ? Number(couple.partner2OfferingPercent ?? 5)
        : Number(couple.partner1OfferingPercent ?? 5);

    const tithe = Number(((signedNet * tithePct) / 100).toFixed(2));
    const offering = Number(((signedNet * offeringPct) / 100).toFixed(2));
    const totalConsecrated = Number((tithe + offering).toFixed(2));
    const netAmount = Number((signedNet - totalConsecrated).toFixed(2));

    return { tithe, offering, offeringPct, totalConsecrated, netAmount };
  };

  // Summary metrics (com desconto semanal/ciclo de gasolina, rua e primícia sobre o líquido)
  const extraNetSummary = useMemo(
    () => getMonthlyExtraNetSummary(state, selectedMonth, ownerFilter),
    [state, selectedMonth, ownerFilter]
  );

  const uberSummary = extraNetSummary.uberSummary;

  const metrics = useMemo(() => {
    const totalGrossBeforeWeeklyFuel = extraNetSummary.totalGross;
    const totalWeeklyFuel = extraNetSummary.totalWeeklyFuel;
    const totalGross = extraNetSummary.totalNet; // Total líquido após gasolina e custos
    const totalReceived = extraNetSummary.totalReceivedNet;
    const totalPending = extraNetSummary.totalPendingNet;

    const classItems = monthItems.filter((i) => i.type === 'class');
    const totalClassesAmount = classItems.reduce((acc, i) => acc + Math.max(0, Number(i.amount || 0)), 0);
    const totalClassHours = classItems.reduce((acc, i) => acc + Number(i.hoursOrQty || 0), 0);
    const totalFuelCost = Number(
      (extraNetSummary.totalItemFuel + extraNetSummary.totalStreetCost + totalWeeklyFuel).toFixed(2)
    );

    const salesItems = monthItems.filter((i) => i.type !== 'class' && i.type !== 'uber');
    const totalSalesAmount = salesItems.reduce((acc, i) => acc + Math.max(0, Number(i.amount || 0)), 0);

    const tithePct = couple.titheEnabled && couple.includeExtraInTithe ? Number(couple.tithePercent ?? 10) : 0;
    const p1OffPct = couple.titheEnabled && couple.includeExtraInTithe ? Number(couple.partner1OfferingPercent ?? 5) : 0;
    const p2OffPct = couple.titheEnabled && couple.includeExtraInTithe ? Number(couple.partner2OfferingPercent ?? 5) : 0;

    const p1Tithe = Number(((extraNetSummary.p1TitheableNet * tithePct) / 100).toFixed(2));
    const p1Offering = Number(((extraNetSummary.p1TitheableNet * p1OffPct) / 100).toFixed(2));
    const p2Tithe = Number(((extraNetSummary.p2TitheableNet * tithePct) / 100).toFixed(2));
    const p2Offering = Number(((extraNetSummary.p2TitheableNet * p2OffPct) / 100).toFixed(2));

    const totalTithe = Number((p1Tithe + p2Tithe).toFixed(2));
    const totalOffering = Number((p1Offering + p2Offering).toFixed(2));
    const totalConsecrated = Number((totalTithe + totalOffering).toFixed(2));
    const totalNet = Math.max(0, Number((totalGross - totalConsecrated).toFixed(2)));

    return {
      totalGrossBeforeWeeklyFuel,
      totalWeeklyFuel,
      totalGross,
      totalReceived,
      totalPending,
      totalClassesAmount,
      totalClassHours,
      totalFuelCost,
      totalSalesAmount,
      salesCount: salesItems.length,
      totalTithe,
      totalOffering,
      totalConsecrated,
      totalNet
    };
  }, [monthItems, couple, extraNetSummary]);

  // Weekly breakdown
  const weeklySummary = useMemo(() => {
    const tithePct = couple.titheEnabled && couple.includeExtraInTithe ? Number(couple.tithePercent ?? 10) : 0;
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
      const weekTitheAndOffering = Number(((w.net * (tithePct + offPct)) / 100).toFixed(2));
      return {
        weekLabel,
        count: w.count,
        gross: w.rawGross,
        weeklyFuel: w.weeklyFuel,
        itemFuel: w.itemFuel,
        fuelCarryOver: w.fuelCarryOver,
        total: w.net,
        received: w.receivedNet,
        pending: w.pendingNet,
        classesCount: w.classesCount,
        uberDaysCount: w.uberDaysCount,
        weekTitheAndOffering
      };
    });
  }, [extraNetSummary, couple]);

  const filteredItems = useMemo(() => {
    return monthItems.filter((item) => {
      if (selectedWeek !== 'all' && item.weekOfMonth !== selectedWeek) return false;
      if (typeFilter !== 'all' && item.type !== typeFilter) return false;
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (
        search &&
        !item.title.toLowerCase().includes(search.toLowerCase()) &&
        !(item.studentOrClient || '').toLowerCase().includes(search.toLowerCase()) &&
        !(item.appPlatform || '').toLowerCase().includes(search.toLowerCase())
      ) {
        return false;
      }
      return true;
    });
  }, [monthItems, selectedWeek, typeFilter, statusFilter, search]);

  const isUberForm = form.type === 'uber';
  const isFuelOnlyUber = isUberForm && form.uberEntryMode === 'fuel_only';

  const computedFormGross = useMemo(() => {
    if (isUberForm) {
      if (isFuelOnlyUber) return 0;
      return Math.max(0, Number(form.uberGrossAmount) || 0);
    }
    const q = Number(form.hoursOrQty) || 0;
    const u = Number(form.unitPrice) || 0;
    return Number((q * u).toFixed(2));
  }, [isUberForm, isFuelOnlyUber, form.uberGrossAmount, form.hoursOrQty, form.unitPrice]);

  const computedFormFuel = useMemo(() => {
    return Math.max(0, Number(form.fuelCost) || 0);
  }, [form.fuelCost]);

  const computedStreetCost = useMemo(() => {
    return isUberForm ? Math.max(0, Number(form.extraStreetCost) || 0) : 0;
  }, [isUberForm, form.extraStreetCost]);

  const tankSplit = useMemo(() => {
    if (!isUberForm) {
      return { crossesMonth: false, currMonthFuel: computedFormFuel, nextMonthFuel: 0 };
    }
    return computeTankMonthSplit(form.date, form.daysCount, computedFormFuel);
  }, [isUberForm, form.date, form.daysCount, computedFormFuel]);

  const effectiveCurrentFuel = useMemo(() => {
    if (!editingId && isUberForm && tankSplit.crossesMonth && splitTankAcrossMonths) {
      return tankSplit.currMonthFuel;
    }
    return computedFormFuel;
  }, [editingId, isUberForm, tankSplit, splitTankAcrossMonths, computedFormFuel]);

  const computedOperationalNet = useMemo(() => {
    return Number((computedFormGross - effectiveCurrentFuel - computedStreetCost).toFixed(2));
  }, [computedFormGross, effectiveCurrentFuel, computedStreetCost]);

  const computedMaintReserve = useMemo(() => {
    if (!isUberForm || !form.enableMaintenanceReserve || computedOperationalNet <= 0) return 0;
    const pct = Math.max(0, Math.min(50, Number(form.maintenanceReservePct) || 0));
    return Number(((computedOperationalNet * pct) / 100).toFixed(2));
  }, [isUberForm, form.enableMaintenanceReserve, form.maintenanceReservePct, computedOperationalNet]);

  const computedFormSignedTotal = useMemo(() => {
    if (isUberForm) {
      // No modo Uber, permite saldo negativo no dia do abastecimento para abater automaticamente nos outros 3-4 dias do ciclo/mês!
      return Number((computedOperationalNet - computedMaintReserve).toFixed(2));
    }
    return Math.max(0, Number((computedFormGross - computedFormFuel).toFixed(2)));
  }, [isUberForm, computedOperationalNet, computedMaintReserve, computedFormGross, computedFormFuel]);

  const uberLiveStats = useMemo(() => {
    if (!isUberForm) return null;
    const days = Math.max(1, parseInt(form.daysCount, 10) || 1);
    const hrs = Math.max(0, Number(form.onlineHours) || 0);
    const km = Math.max(0, Number(form.kmDriven) || 0);
    const endDt = addDaysToDate(form.date, days - 1);
    const baseNet = Math.max(0, computedOperationalNet);
    return {
      days,
      endDt,
      netPerDay: days > 0 ? Number((baseNet / days).toFixed(2)) : 0,
      netPerHour: hrs > 0 ? Number((baseNet / hrs).toFixed(2)) : 0,
      grossPerKm: km > 0 ? Number((computedFormGross / km).toFixed(2)) : 0,
      netPerKm: km > 0 ? Number((baseNet / km).toFixed(2)) : 0
    };
  }, [isUberForm, form.daysCount, form.onlineHours, form.kmDriven, form.date, computedOperationalNet, computedFormGross]);

  const handleUberModeChange = (nextMode) => {
    const defaultDays = nextMode === 'daily' ? 1 : 4;
    const autoTitle =
      nextMode === 'fuel_only'
        ? `Abastecimento ${form.appPlatform || 'Uber'} (Tanque p/ ${defaultDays} dias)`
        : nextMode === 'daily'
        ? `Corridas ${form.appPlatform || 'Uber'} do Dia`
        : `Ciclo ${form.appPlatform || 'Uber'} (Tanque ${defaultDays} dias)`;

    setSplitTankAcrossMonths(nextMode === 'fuel_only' || nextMode === 'daily');
    setForm((prev) => ({
      ...prev,
      uberEntryMode: nextMode,
      daysCount: defaultDays,
      title:
        !prev.title ||
        prev.title.startsWith('Ciclo ') ||
        prev.title.startsWith('Corridas ') ||
        prev.title.startsWith('Abastecimento ')
          ? autoTitle
          : prev.title
    }));
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!form.title.trim()) return;
    if (isUberForm) {
      if (isFuelOnlyUber && computedFormFuel <= 0 && computedStreetCost <= 0) return;
      if (!isFuelOnlyUber && computedFormGross <= 0 && computedFormFuel <= 0) return;
    } else if (computedFormGross <= 0) {
      return;
    }

    const safeDays = isUberForm
      ? !editingId && tankSplit.crossesMonth && splitTankAcrossMonths
        ? tankSplit.daysInCurrMonth
        : Math.max(1, parseInt(form.daysCount, 10) || 1)
      : 1;

    const payload = {
      ...form,
      studentOrClient: isUberForm ? form.appPlatform || 'Uber' : form.studentOrClient,
      daysCount: safeDays,
      endDate: isUberForm ? addDaysToDate(form.date, safeDays - 1) : form.date,
      hoursOrQty: isUberForm ? safeDays : Number(form.hoursOrQty) || 1,
      unitPrice: isUberForm
        ? Number((computedFormGross / Math.max(1, safeDays)).toFixed(2))
        : Number(form.unitPrice) || computedFormGross,
      grossAmount: computedFormGross,
      fuelCost: effectiveCurrentFuel,
      extraStreetCost: computedStreetCost,
      onlineHours: isUberForm && Number(form.onlineHours) > 0 ? Number(form.onlineHours) : 0,
      tripsCount: isUberForm && parseInt(form.tripsCount, 10) > 0 ? parseInt(form.tripsCount, 10) : 0,
      kmDriven: isUberForm && Number(form.kmDriven) > 0 ? Number(form.kmDriven) : 0,
      maintenanceReservePct:
        isUberForm && form.enableMaintenanceReserve
          ? Math.max(0, Number(form.maintenanceReservePct) || 0)
          : 0,
      maintenanceReserveAmount: computedMaintReserve,
      amount: computedFormSignedTotal
    };

    let companionNextMonthFuelItem = null;
    if (
      !editingId &&
      isUberForm &&
      tankSplit.crossesMonth &&
      splitTankAcrossMonths &&
      tankSplit.nextMonthFuel > 0
    ) {
      const nextStartDate = `${tankSplit.nextYm}-01`;
      companionNextMonthFuelItem = {
        title: `Rateio Abastecimento ${form.appPlatform || 'Uber'} (${tankSplit.daysInNextMonth}d virada de mês)`,
        type: 'uber',
        uberEntryMode: 'fuel_only',
        appPlatform: form.appPlatform || 'Uber',
        studentOrClient: form.appPlatform || 'Uber',
        daysCount: tankSplit.daysInNextMonth,
        date: nextStartDate,
        endDate: addDaysToDate(nextStartDate, Math.max(0, tankSplit.daysInNextMonth - 1)),
        weekOfMonth: 'Semana 1',
        hoursOrQty: tankSplit.daysInNextMonth,
        unitPrice: 0,
        grossAmount: 0,
        fuelCost: tankSplit.nextMonthFuel,
        extraStreetCost: 0,
        maintenanceReservePct: 0,
        maintenanceReserveAmount: 0,
        amount: -tankSplit.nextMonthFuel,
        owner: form.owner,
        status: 'received',
        applyTitheAndOffering: form.applyTitheAndOffering,
        notes: `Saldo proporcional do abastecimento de ${formatDateBR(form.date)} (${formatCurrency(computedFormFuel)})`
      };
    }

    if (editingId && onUpdateExtraIncome) {
      onUpdateExtraIncome({
        id: editingId,
        ...payload
      });
    } else {
      onAddExtraIncome(payload, companionNextMonthFuelItem);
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

  const handleDeleteClick = (item) => {
    if (window.confirm(`Deseja realmente excluir o registro "${item.title}"?`)) {
      onDeleteExtraIncome(item.id);
    }
  };

  return (
    <div className="view-container">
      {/* HEADER DA SEÇÃO */}
      <div className="section-header card">
        <div>
          <h2>
            <i className="fa-solid fa-sack-dollar"></i> Renda Extra: Uber, Aulas Particulares &amp; Vendas
          </h2>
          <p>
            Controle seus giros no <strong>Uber / 99</strong> (com abastecimentos que duram 3 a 4 dias),
            aulas particulares e vendas de <strong>{getMonthLabel(selectedMonth)}</strong> — com cálculo
            exato do lucro líquido real e primícias.
          </p>
        </div>
        <div className="header-btns" style={{ flexWrap: 'wrap' }}>
          <button
            className="btn btn-outline"
            onClick={() => openModalWithType('sale')}
          >
            <i className="fa-solid fa-bag-shopping"></i> + Venda / Extra
          </button>
          <button
            className="btn btn-soft"
            onClick={() => openModalWithType('uber', 'cycle')}
          >
            <i className="fa-solid fa-car-side"></i> + Registrar Uber / Tanque
          </button>
          <button
            className="btn btn-primary"
            onClick={() => openModalWithType('class')}
          >
            <i className="fa-solid fa-graduation-cap"></i> + Aula Particular
          </button>
        </div>
      </div>

      {/* 4 KPIs ESSENCIAIS DE RENDA EXTRA DO MÊS */}
      <div className="kpi-grid">
        <div className="kpi-card card">
          <div className="kpi-icon emerald">
            <i className="fa-solid fa-sack-dollar"></i>
          </div>
          <div className="kpi-info">
            <span className="kpi-label">Total Líquido (Após Combustível)</span>
            <strong className="kpi-value">{formatCurrency(metrics.totalGross)}</strong>
            <span className="kpi-sub">
              Livre após dízimo: <strong>{formatCurrency(metrics.totalNet)}</strong>
              {metrics.totalFuelCost > 0 && ` · Custos/Gas.: -${formatCurrency(metrics.totalFuelCost)}`}
            </span>
          </div>
        </div>

        <div className="kpi-card card">
          <div className="kpi-icon teal">
            <i className="fa-solid fa-circle-check"></i>
          </div>
          <div className="kpi-info">
            <span className="kpi-label">Recebido vs. A Receber</span>
            <strong className="kpi-value text-emerald">
              {formatCurrency(metrics.totalReceived)}
            </strong>
            <span className="kpi-sub">
              Falta receber: <strong className="text-amber">{formatCurrency(metrics.totalPending)}</strong>
            </span>
          </div>
        </div>

        <div className="kpi-card card">
          <div className="kpi-icon blue">
            <i className="fa-solid fa-car-side"></i>
          </div>
          <div className="kpi-info">
            <span className="kpi-label">Uber &amp; Aulas (Líquido)</span>
            <strong className="kpi-value">
              {formatCurrency(uberSummary.freeNet + metrics.totalClassesAmount)}
            </strong>
            <span className="kpi-sub">
              {uberSummary.count > 0 && (
                <>
                  🚗 Uber: <strong>{formatCurrency(uberSummary.freeNet)}</strong> ({uberSummary.daysDriven}d)
                  {' · '}
                </>
              )}
              🎓 <strong>{metrics.totalClassHours}h</strong> aulas
              {metrics.salesCount > 0 && ` · ${metrics.salesCount} vendas`}
            </span>
          </div>
        </div>

        <div className="kpi-card card">
          <div className="kpi-icon rose">
            <i className="fa-solid fa-hands-praying"></i>
          </div>
          <div className="kpi-info">
            <span className="kpi-label">Dízimo + Oferta (sobre Líquido)</span>
            <strong className="kpi-value">
              {formatCurrency(metrics.totalConsecrated)}
            </strong>
            <span className="kpi-sub">
              Dízimo: {formatCurrency(metrics.totalTithe)} · Oferta:{' '}
              {formatCurrency(metrics.totalOffering)}
            </span>
          </div>
        </div>
      </div>

      {/* PAINEL DE EFICIÊNCIA DO MOTORISTA (UBER / 99) */}
      {!isJointFilter && uberSummary.count > 0 && (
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
              <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <i className="fa-solid fa-gauge-high" style={{ color: 'var(--primary)' }}></i>
                Painel de Eficiência Uber &amp; Combustível — {getMonthLabel(selectedMonth)}
              </h3>
              <p className="card-subtitle">
                Visão consolidada de faturamento bruto, tanques de 3 a 4 dias, custos de rua e reserva do carro
              </p>
            </div>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-sm btn-outline"
                onClick={() => openModalWithType('uber', 'fuel_only')}
              >
                <i className="fa-solid fa-gas-pump"></i> + Só Abasteci (3-4 dias)
              </button>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => openModalWithType('uber', 'cycle')}
              >
                <i className="fa-solid fa-car-side"></i> + Novo Giro Uber
              </button>
            </div>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))',
              gap: '12px'
            }}
          >
            <div
              style={{
                padding: '12px',
                borderRadius: '12px',
                background: 'var(--bg-subtle)',
                border: '1px solid var(--border-color)'
              }}
            >
              <small style={{ color: 'var(--text-muted)', display: 'block', fontSize: '11.5px' }}>
                Faturamento Bruto no App
              </small>
              <strong style={{ fontSize: '17px', color: 'var(--text-main)' }}>
                {formatCurrency(uberSummary.gross)}
              </strong>
              <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginTop: '2px' }}>
                {uberSummary.daysDriven} {uberSummary.daysDriven === 1 ? 'dia rodado' : 'dias rodados'}
                {uberSummary.totalTrips > 0 && ` · ${uberSummary.totalTrips} corridas`}
              </div>
            </div>

            <div
              style={{
                padding: '12px',
                borderRadius: '12px',
                background: 'var(--bg-subtle)',
                border: '1px solid var(--border-color)'
              }}
            >
              <small style={{ color: 'var(--text-muted)', display: 'block', fontSize: '11.5px' }}>
                Combustível &amp; Custos de Rua
              </small>
              <strong className="text-amber" style={{ fontSize: '17px' }}>
                - {formatCurrency(uberSummary.fuel + uberSummary.streetCost)}
              </strong>
              <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginTop: '2px' }}>
                Gas.: {formatCurrency(uberSummary.fuel)}
                {uberSummary.streetCost > 0 && ` · Rua: ${formatCurrency(uberSummary.streetCost)}`}
                {uberSummary.gross > 0 && ` (${uberSummary.fuelPct}% do bruto)`}
              </div>
            </div>

            <div
              style={{
                padding: '12px',
                borderRadius: '12px',
                background: 'var(--bg-subtle)',
                border: '1px solid var(--border-color)'
              }}
            >
              <small style={{ color: 'var(--text-muted)', display: 'block', fontSize: '11.5px' }}>
                Lucro Livre Real (No Bolso)
              </small>
              <strong className="text-emerald" style={{ fontSize: '17px' }}>
                {formatCurrency(uberSummary.freeNet)}
              </strong>
              <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginTop: '2px' }}>
                Média líq.: <strong>{formatCurrency(uberSummary.netPerDay)}/dia</strong>
                {uberSummary.netPerHour > 0 && ` · ${formatCurrency(uberSummary.netPerHour)}/h`}
                {uberSummary.netPerKm > 0 && ` · R$ ${uberSummary.netPerKm.toFixed(2)}/km`}
              </div>
            </div>

            {(uberSummary.maintenanceReserve > 0 || uberSummary.totalKm > 0) && (
              <div
                style={{
                  padding: '12px',
                  borderRadius: '12px',
                  background: 'var(--bg-subtle)',
                  border: '1px solid var(--border-color)',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '6px'
                }}
              >
                <div>
                  <small style={{ color: 'var(--text-muted)', display: 'block', fontSize: '11.5px' }}>
                    Reserva Manutenção / KM
                  </small>
                  <strong style={{ fontSize: '16px', color: 'var(--primary)' }}>
                    {formatCurrency(uberSummary.maintenanceReserve)}
                  </strong>
                  <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginTop: '2px' }}>
                    {uberSummary.totalKm > 0
                      ? `${uberSummary.totalKm} km rodados (Bruto R$ ${uberSummary.grossPerKm.toFixed(2)}/km)`
                      : 'Óleo, pneus e revisão'}
                  </div>
                </div>
                {uberSummary.pendingMaintenanceTransfer > 0 && onTransferUberMaintenanceToGoal && (
                  <button
                    type="button"
                    className="btn btn-sm btn-soft"
                    style={{ fontSize: '11.5px', padding: '5px 8px', width: '100%' }}
                    onClick={() =>
                      onTransferUberMaintenanceToGoal(
                        selectedMonth,
                        uberSummary.pendingMaintenanceTransfer
                      )
                    }
                  >
                    <i className="fa-solid fa-piggy-bank"></i> Enviar{' '}
                    {formatCurrency(uberSummary.pendingMaintenanceTransfer)} p/ Caixinha do Carro
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* VISÃO POR SEMANA DO MÊS (CLICÁVEL PARA FILTRAR) */}
      <div className="card">
        <div className="card-header flex-between wrap">
          <div>
            <h3>
              <i className="fa-solid fa-calendar-week"></i> Produção por Semana —{' '}
              {getMonthLabel(selectedMonth)}
            </h3>
            <p className="card-subtitle">
              Clique em uma semana abaixo para filtrar os giros de Uber, aulas e vendas daquela semana
            </p>
          </div>
          {selectedWeek !== 'all' && (
            <button
              className="btn btn-sm btn-soft"
              onClick={() => setSelectedWeek('all')}
            >
              <i className="fa-solid fa-filter-circle-xmark"></i> Mostrando {selectedWeek} — Ver Mês
              Inteiro
            </button>
          )}
        </div>

        <div className="weeks-grid">
          {weeklySummary.map((w, idx) => {
            const isSelected = selectedWeek === w.weekLabel;
            const fuelInputId = `week-fuel-${idx}`;
            const totalFuelShown = Number((w.weeklyFuel + w.itemFuel).toFixed(2));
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
                {(totalFuelShown > 0 || w.fuelCarryOver > 0) && (
                  <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginBottom: '4px' }}>
                    Bruto: {formatCurrency(w.gross)} − Gasolina: {formatCurrency(totalFuelShown)}
                    {w.fuelCarryOver > 0 && (
                      <div style={{ color: 'var(--primary)', fontWeight: 600 }}>
                        Excedente de {formatCurrency(w.fuelCarryOver)} abatido nos outros dias do mês
                        {idx >= 3 && w.weeklyFuel > 0 && onCarryFuelToNextMonth && (
                          <div style={{ marginTop: '4px' }}>
                            <button
                              type="button"
                              className="btn btn-sm btn-soft"
                              style={{ padding: '3px 8px', fontSize: '11px' }}
                              onClick={(e) => {
                                e.stopPropagation();
                                onCarryFuelToNextMonth(selectedMonth, w.weekLabel, w.fuelCarryOver);
                              }}
                            >
                              <i className="fa-solid fa-forward"></i> Levar {formatCurrency(w.fuelCarryOver)} p/ próximo mês
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
                <div className="week-card-sub">
                  <span className="text-emerald">
                    Recebido: {formatCurrency(w.received)}
                  </span>
                  {w.pending > 0 && (
                    <span className="text-amber">
                      A receber: {formatCurrency(w.pending)}
                    </span>
                  )}
                </div>
                {w.weekTitheAndOffering > 0 && (
                  <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginTop: '4px' }}>
                    Dízimo + Oferta (sobre líquido):{' '}
                    <strong>{formatCurrency(w.weekTitheAndOffering)}</strong>
                  </div>
                )}
                {(w.classesCount > 0 || w.uberDaysCount > 0) && (
                  <small className="week-hours-tag">
                    {w.uberDaysCount > 0 && (
                      <>
                        <i className="fa-solid fa-car-side"></i> {w.uberDaysCount}d Uber
                        {w.classesCount > 0 ? ' · ' : ''}
                      </>
                    )}
                    {w.classesCount > 0 && (
                      <>
                        <i className="fa-solid fa-clock"></i> {w.classesCount}h aulas
                      </>
                    )}
                  </small>
                )}
                {!isJointFilter && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    style={{
                      marginTop: '10px',
                      paddingTop: '8px',
                      borderTop: '1px dashed var(--border-color)'
                    }}
                  >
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
                      <i className="fa-solid fa-gas-pump"></i> Gasolina extra da semana (R$)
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
                          title={`Dividir igualmente entre ${w.weekLabel} e ${WEEKS[idx + 1]}`}
                          onClick={() =>
                            onSplitWeeklyExtraFuel(selectedMonth, w.weekLabel, WEEKS[idx + 1])
                          }
                          style={{ padding: '6px 8px', fontSize: '11px', whiteSpace: 'nowrap' }}
                        >
                          ÷ 2 sem.
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* AVISO QUANDO FILTRO DE CONTAS CONJUNTAS ESTIVER ATIVO */}
      {isJointFilter && (
        <div className="card settlement-banner" style={{ background: 'var(--bg-subtle)', marginBottom: '16px' }}>
          <div className="settlement-icon" style={{ background: '#e0f2fe', color: '#0284c7' }}>
            <i className="fa-solid fa-circle-info"></i>
          </div>
          <div className="settlement-text">
            <h4>Rendas Extras são Atividades Pessoais</h4>
            <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-secondary)' }}>
              Uber, aulas particulares e vendas são gerados individualmente por{' '}
              <strong>{couple.partner1Name}</strong> ou <strong>{couple.partner2Name}</strong>.
              Para visualizá-los ou registrar novos, selecione <strong>Visão Completa</strong> ou o cônjuge específico no topo.
            </p>
          </div>
        </div>
      )}

      {/* BARRA DE FILTROS & TABELA DE UBER, AULAS E VENDAS */}
      <div className="card table-card">
        <div className="tabs-and-filters">
          <div className="tab-buttons" style={{ flexWrap: 'wrap' }}>
            {[
              { id: 'all', label: 'Todos os Ganhos' },
              { id: 'uber', label: '🚗 Uber & Apps' },
              { id: 'class', label: '🎓 Aulas Particulares' },
              { id: 'sale', label: '🛍️ Vendas & Produtos' },
              { id: 'service', label: '⚡ Serviços / Freelas' }
            ].map((t) => (
              <button
                key={t.id}
                className={`tab-btn ${typeFilter === t.id ? 'active' : ''}`}
                onClick={() => setTypeFilter(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="inline-filters">
            <div className="search-input-wrap sm">
              <i className="fa-solid fa-magnifying-glass"></i>
              <input
                id="ext-search"
                type="text"
                placeholder="Buscar Uber, aluno, cliente..."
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
              <option value="received">Já Recebidos</option>
              <option value="pending">A Receber</option>
            </select>
          </div>
        </div>

        <table className="data-table">
          <thead>
            <tr>
              <th className="text-center">Data &amp; Semana</th>
              <th>Atividade / Descrição</th>
              <th>Aluno / App / Ciclo</th>
              <th className="text-center">Volume / Eficiência</th>
              <th className="text-center">Resultado Líquido</th>
              <th className="text-center">Dízimo + Oferta</th>
              <th className="text-center">Quem Realizou</th>
              <th className="text-center">Status (1 Clique)</th>
              <th className="text-center">Ações</th>
            </tr>
          </thead>
          <tbody>
            {filteredItems.map((item) => {
              const calc = computeItemTitheAndOffering(item);
              const isClass = item.type === 'class';
              const isUber = item.type === 'uber';
              const isFuelOnly = isUber && item.uberEntryMode === 'fuel_only';
              const days = Math.max(1, Number(item.daysCount || 1));
              const signedAmt = Number(item.amount || 0);
              const rawGross =
                item.grossAmount !== undefined
                  ? Number(item.grossAmount || 0)
                  : Math.max(0, signedAmt) + Number(item.fuelCost || 0);
              const streetCost = Number(item.extraStreetCost || 0);
              const maintAmt = Number(item.maintenanceReserveAmount || 0);

              const badgeBg = isFuelOnly
                ? '#fef3c7'
                : isUber
                ? '#dcfce7'
                : isClass
                ? '#dbeafe'
                : '#ede9fe';
              const badgeColor = isFuelOnly
                ? '#d97706'
                : isUber
                ? '#15803d'
                : isClass
                ? '#2563eb'
                : '#7c3aed';
              const badgeIcon = isFuelOnly
                ? 'fa-gas-pump'
                : isUber
                ? 'fa-car-side'
                : isClass
                ? 'fa-chalkboard-user'
                : 'fa-bag-shopping';

              return (
                <tr key={item.id}>
                  <td className="text-center">
                    <div>
                      <strong className="font-mono-val">{formatDateBR(item.date)}</strong>
                      {isUber && days > 1 && item.endDate && (
                        <div style={{ fontSize: '11px', color: 'var(--primary)', fontWeight: 600 }}>
                          até {formatDateBR(item.endDate)}
                        </div>
                      )}
                      <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                        {item.weekOfMonth}
                      </div>
                    </div>
                  </td>
                  <td>
                    <div className="cell-title-with-icon">
                      <span
                        className="cat-icon-badge"
                        style={{
                          backgroundColor: badgeBg,
                          color: badgeColor
                        }}
                      >
                        <i className={`fa-solid ${badgeIcon}`}></i>
                      </span>
                      <div>
                        <strong>{item.title}</strong>
                        <small>
                          {item.notes ||
                            (isFuelOnly
                              ? `Tanque p/ ${days} dias de rodagem`
                              : isUber
                              ? `${item.appPlatform || 'Uber'}${
                                  item.tripsCount ? ` · ${item.tripsCount} corridas` : ''
                                }${item.kmDriven ? ` · ${item.kmDriven} km` : ''}${
                                  item.onlineHours ? ` · ${item.onlineHours}h` : ''
                                }`
                              : isClass
                              ? 'Aula Particular'
                              : 'Venda / Extra')}
                        </small>
                      </div>
                    </div>
                  </td>
                  <td>
                    {isUber ? (
                      <div>
                        <strong>{item.appPlatform || 'Uber'}</strong>
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                          {isFuelOnly
                            ? `⛽ Abastecimento (${days}d)`
                            : days > 1
                            ? `Ciclo de ${days} dias`
                            : 'Diária avulsa'}
                        </div>
                      </div>
                    ) : (
                      <strong>{item.studentOrClient || '-'}</strong>
                    )}
                  </td>
                  <td className="text-center">
                    {isUber ? (
                      <span className="method-pill font-mono-val">
                        {isFuelOnly
                          ? `⛽ Tanque ${days}d`
                          : `${days}d · ${formatCurrency(Math.max(0, signedAmt) / days)}/dia`}
                      </span>
                    ) : (
                      <span className="method-pill font-mono-val">
                        {item.hoursOrQty}
                        {isClass ? 'h' : ' un.'} × {formatCurrency(item.unitPrice)}
                      </span>
                    )}
                  </td>
                  <td className="text-center">
                    <strong
                      className={`font-mono-val ${signedAmt < 0 ? 'text-amber' : 'text-emerald'}`}
                    >
                      {formatCurrency(signedAmt)}
                    </strong>
                    {(Number(item.fuelCost || 0) > 0 || streetCost > 0 || maintAmt > 0) && (
                      <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                        {rawGross > 0 && `Bruto ${formatCurrency(rawGross)} `}
                        {Number(item.fuelCost || 0) > 0 && `− Gas. ${formatCurrency(item.fuelCost)} `}
                        {streetCost > 0 && `− Rua ${formatCurrency(streetCost)} `}
                        {maintAmt > 0 && `− Manut. ${formatCurrency(maintAmt)}`}
                      </div>
                    )}
                  </td>
                  <td className="text-center">
                    {signedAmt < 0 ? (
                      <span style={{ color: 'var(--text-muted)', fontSize: '11.5px' }}>
                        Abatido no ciclo
                      </span>
                    ) : calc.totalConsecrated > 0 ? (
                      <div>
                        <strong className="font-mono-val">{formatCurrency(calc.totalConsecrated)}</strong>
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                          10% + {calc.offeringPct}% (Líq: {formatCurrency(calc.netAmount)})
                        </div>
                      </div>
                    ) : (
                      <span style={{ color: 'var(--text-muted)', fontSize: '12px' }}>Isento</span>
                    )}
                  </td>
                  <td className="text-center">
                    <span className={`owner-badge ${item.owner}`}>
                      {item.owner === 'partner1'
                        ? couple.partner1Name
                        : couple.partner2Name}
                    </span>
                  </td>
                  <td className="text-center">
                    <button
                      className={`status-toggle-btn ${
                        item.status === 'received' ? 'paid' : 'pending'
                      }`}
                      title="Clique para alternar entre Recebido/Pago e Pendente"
                      onClick={() => onToggleExtraIncomeStatus(item.id)}
                    >
                      <i
                        className={`fa-solid ${
                          item.status === 'received' ? 'fa-circle-check' : 'fa-clock'
                        }`}
                      ></i>
                      {isFuelOnly
                        ? item.status === 'received'
                          ? 'Pago'
                          : 'Pendente'
                        : item.status === 'received'
                        ? 'Recebido'
                        : 'A Receber'}
                    </button>
                  </td>
                  <td className="text-center" style={{ whiteSpace: 'nowrap' }}>
                    <button
                      className="icon-btn"
                      title="Editar Registro"
                      style={{ marginRight: '6px' }}
                      onClick={() => openEditModal(item)}
                    >
                      <i className="fa-solid fa-pencil"></i>
                    </button>
                    <button
                      className="icon-btn danger"
                      title="Excluir Registro"
                      onClick={() => handleDeleteClick(item)}
                    >
                      <i className="fa-solid fa-trash"></i>
                    </button>
                  </td>
                </tr>
              );
            })}
            {filteredItems.length === 0 && (
              <tr>
                <td colSpan="9" className="empty-table-cell">
                  {isJointFilter
                    ? 'Rendas extras são atividades individuais. Selecione "Visão Completa", Wesley ou Beatriz no topo para gerenciar.'
                    : 'Nenhum registro de Uber, aula ou venda encontrado para o filtro selecionado.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* MODAL: UBER, AULA PARTICULAR OU VENDA */}
      {isModalOpen && (
        <div className="modal-backdrop" onClick={() => setIsModalOpen(false)}>
          <div
            className="modal-box lg"
            style={{ maxWidth: '760px', width: '95%' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <h3>
                <i
                  className={`fa-solid ${
                    isUberForm ? 'fa-car-side' : 'fa-chalkboard-user'
                  }`}
                ></i>{' '}
                {editingId
                  ? 'Editar Registro de Renda Extra'
                  : isUberForm
                  ? 'Registrar Giro Uber / Abastecimento (3 a 4 dias)'
                  : form.type === 'class'
                  ? 'Registrar Aula Particular da Semana'
                  : 'Registrar Venda ou Ganho Extra'}
              </h3>
              <button className="close-btn" onClick={() => setIsModalOpen(false)}>
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>

            <form onSubmit={handleSubmit} className="modal-body">
              <div className="form-grid-3">
                <div className="form-group">
                  <label htmlFor="ext-type">Modalidade de Renda Extra *</label>
                  <select
                    id="ext-type"
                    value={form.type}
                    onChange={(e) => {
                      const nextType = e.target.value;
                      setForm((prev) => ({
                        ...prev,
                        type: nextType,
                        daysCount: nextType === 'uber' ? 4 : 1,
                        title:
                          nextType === 'uber'
                            ? 'Ciclo Uber (Tanque 4 dias)'
                            : nextType === 'class'
                            ? 'Aula Particular — '
                            : 'Venda — '
                      }));
                    }}
                  >
                    <option value="uber">🚗 Uber / App de Motorista</option>
                    <option value="class">🎓 Aula Particular / Mentoria</option>
                    <option value="sale">🛍️ Venda de Produto / Encomenda</option>
                    <option value="service">⚡ Serviço / Projeto Extra</option>
                  </select>
                </div>

                <div className="form-group">
                  <label htmlFor="ext-date">
                    {isUberForm && form.daysCount > 1 ? 'Data Inicial / Abastecimento *' : 'Data *'}
                  </label>
                  <input
                    id="ext-date"
                    type="date"
                    required
                    value={form.date}
                    onChange={(e) => {
                      const nextDate = e.target.value;
                      setForm((prev) => ({
                        ...prev,
                        date: nextDate,
                        weekOfMonth: getAutoWeekOfMonth(nextDate)
                      }));
                    }}
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="ext-week">Semana do Mês *</label>
                  <select
                    id="ext-week"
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

              {/* FLUXO ESPECÍFICO DE UBER / APPS DE TRANSPORTE */}
              {isUberForm ? (
                <>
                  {/* Seletor de Modo: Ciclo do Tanque (3-4 dias) vs Diária Avulsa vs Só Abastecimento */}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
                      gap: '8px',
                      marginBottom: '14px'
                    }}
                  >
                    {[
                      {
                        id: 'cycle',
                        icon: 'fa-gas-pump',
                        title: 'Ciclo do Tanque (3-4 dias)',
                        desc: 'Soma dos dias que o tanque durou'
                      },
                      {
                        id: 'daily',
                        icon: 'fa-calendar-day',
                        title: 'Corridas do Dia (Avulso)',
                        desc: 'Lançar um único dia rodado'
                      },
                      {
                        id: 'fuel_only',
                        icon: 'fa-droplet',
                        title: 'Só Abasteci no Posto',
                        desc: 'Abate automático nos próximos dias'
                      }
                    ].map((m) => {
                      const active = form.uberEntryMode === m.id;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => handleUberModeChange(m.id)}
                          style={{
                            textAlign: 'left',
                            padding: '10px 12px',
                            borderRadius: '10px',
                            border: active
                              ? '2px solid var(--primary)'
                              : '1px solid var(--border-color)',
                            background: active ? 'var(--bg-subtle)' : 'var(--bg-card)',
                            color: 'var(--text-main)',
                            cursor: 'pointer',
                            transition: 'all 0.15s ease'
                          }}
                        >
                          <div style={{ fontWeight: 700, fontSize: '12.5px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <i className={`fa-solid ${m.icon}`} style={{ color: 'var(--primary)' }}></i>
                            {m.title}
                          </div>
                          <small style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{m.desc}</small>
                        </button>
                      );
                    })}
                  </div>

                  <div className="form-grid-3">
                    <div className="form-group">
                      <label htmlFor="ext-uber-platform">Plataforma / App *</label>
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
                      <label htmlFor="ext-uber-days">
                        {isFuelOnlyUber
                          ? 'Tanque dura quantos dias? *'
                          : form.uberEntryMode === 'cycle'
                          ? 'Dias Rodados no Tanque *'
                          : 'Quantidade de Dias *'}
                      </label>
                      <input
                        id="ext-uber-days"
                        type="number"
                        min="1"
                        max="31"
                        step="1"
                        required
                        value={form.daysCount}
                        onChange={(e) => setForm({ ...form, daysCount: e.target.value })}
                      />
                      {uberLiveStats && uberLiveStats.days > 1 && (
                        <small style={{ fontSize: '11px', color: 'var(--primary)', marginTop: '3px', display: 'block' }}>
                          Período: {formatDateBR(form.date)} até {formatDateBR(uberLiveStats.endDt)}
                        </small>
                      )}
                    </div>

                    <div className="form-group">
                      <label htmlFor="ext-title">Descrição / Identificação *</label>
                      <input
                        id="ext-title"
                        type="text"
                        required
                        placeholder="Ex: Ciclo Uber 4 dias, Giro Fim de Semana..."
                        value={form.title}
                        onChange={(e) => setForm({ ...form, title: e.target.value })}
                      />
                    </div>
                  </div>

                  {/* VALORES FINANCEIROS DO GIRO UBER */}
                  <div className="installment-plan-box">
                    <div className={isFuelOnlyUber ? 'form-grid-2' : 'form-grid-3'}>
                      {!isFuelOnlyUber && (
                        <div className="form-group">
                          <label htmlFor="ext-uber-gross">
                            {form.uberEntryMode === 'cycle'
                              ? `Ganho Bruto nos ${form.daysCount || 4} dias (R$) *`
                              : 'Ganho Bruto no App Hoje (R$) *'}
                          </label>
                          <CurrencyInput
                            id="ext-uber-gross"
                            required={!isFuelOnlyUber && computedFormFuel <= 0}
                            placeholder="550,00"
                            value={form.uberGrossAmount}
                            onChange={(e) => setForm({ ...form, uberGrossAmount: e.target.value })}
                          />
                        </div>
                      )}

                      <div className="form-group">
                        <label htmlFor="ext-fuel-cost">
                          {isFuelOnlyUber
                            ? 'Valor do Abastecimento (R$) *'
                            : 'Abastecimento / Combustível (R$)'}
                        </label>
                        <CurrencyInput
                          id="ext-fuel-cost"
                          required={isFuelOnlyUber}
                          placeholder="180,00"
                          value={form.fuelCost}
                          onChange={(e) => setForm({ ...form, fuelCost: e.target.value })}
                        />
                      </div>

                      <div className="form-group">
                        <label htmlFor="ext-street-cost">
                          Custos Extras de Rua (R$)
                        </label>
                        <CurrencyInput
                          id="ext-street-cost"
                          placeholder="0,00 (lavagem, água, pedágio)"
                          value={form.extraStreetCost}
                          onChange={(e) => setForm({ ...form, extraStreetCost: e.target.value })}
                        />
                      </div>
                    </div>

                    {/* ALERTA INTELIGENTE SE O TANQUE DE 3-4 DIAS ATRAVESSAR A VIRADA DO MÊS */}
                    {!editingId && tankSplit.crossesMonth && computedFormFuel > 0 && (
                      <div
                        style={{
                          marginTop: '10px',
                          padding: '10px 12px',
                          borderRadius: '8px',
                          background: 'var(--bg-card)',
                          border: '1px solid var(--primary)'
                        }}
                      >
                        <label
                          htmlFor="ext-split-month-tank"
                          className="checkbox-inline"
                          style={{ fontSize: '12.5px', alignItems: 'flex-start' }}
                        >
                          <input
                            id="ext-split-month-tank"
                            type="checkbox"
                            checked={splitTankAcrossMonths}
                            onChange={(e) => setSplitTankAcrossMonths(e.target.checked)}
                            style={{ marginTop: '3px' }}
                          />
                          <span>
                            <strong>⛽ Tanque atravessa a virada do mês:</strong> manter{' '}
                            <strong>{formatCurrency(tankSplit.currMonthFuel)}</strong> ({tankSplit.daysInCurrMonth}d) neste mês e
                            enviar automaticamente <strong>{formatCurrency(tankSplit.nextMonthFuel)}</strong> ({tankSplit.daysInNextMonth}d) para{' '}
                            <strong>{getMonthLabel(tankSplit.nextYm)}</strong>.
                          </span>
                        </label>
                      </div>
                    )}

                    {/* MÉTRICAS OPCIONAIS DE EFICIÊNCIA (HORAS, CORRIDAS, KM) */}
                    {!isFuelOnlyUber && (
                      <div className="form-grid-3" style={{ marginTop: '10px' }}>
                        <div className="form-group">
                          <label htmlFor="ext-uber-hours">Horas Online (Opcional)</label>
                          <input
                            id="ext-uber-hours"
                            type="number"
                            step="0.5"
                            min="0"
                            placeholder="Ex: 16"
                            value={form.onlineHours}
                            onChange={(e) => setForm({ ...form, onlineHours: e.target.value })}
                          />
                        </div>

                        <div className="form-group">
                          <label htmlFor="ext-uber-trips">Nº de Corridas (Opcional)</label>
                          <input
                            id="ext-uber-trips"
                            type="number"
                            step="1"
                            min="0"
                            placeholder="Ex: 34"
                            value={form.tripsCount}
                            onChange={(e) => setForm({ ...form, tripsCount: e.target.value })}
                          />
                        </div>

                        <div className="form-group">
                          <label htmlFor="ext-uber-km">KM Rodados (Opcional)</label>
                          <input
                            id="ext-uber-km"
                            type="number"
                            step="1"
                            min="0"
                            placeholder="Ex: 260"
                            value={form.kmDriven}
                            onChange={(e) => setForm({ ...form, kmDriven: e.target.value })}
                          />
                        </div>
                      </div>
                    )}

                    {/* RESERVA OPCIONAL DE MANUTENÇÃO DO CARRO (ÓLEO, PNEU, REVISÃO) */}
                    {!isFuelOnlyUber && (
                      <div
                        style={{
                          marginTop: '10px',
                          paddingTop: '10px',
                          borderTop: '1px dashed var(--border-color)',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          flexWrap: 'wrap',
                          gap: '10px'
                        }}
                      >
                        <label
                          htmlFor="ext-maint-enable"
                          className="checkbox-inline"
                          style={{ fontSize: '12.5px' }}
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
                            🔧 Separar reserva p/ <strong>Manutenção do Carro</strong> (óleo, pneu, revisão)
                          </span>
                        </label>

                        {form.enableMaintenanceReserve && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            {[5, 10, 15].map((pctVal) => (
                              <button
                                key={pctVal}
                                type="button"
                                className={`btn btn-sm ${
                                  Number(form.maintenanceReservePct) === pctVal
                                    ? 'btn-primary'
                                    : 'btn-outline'
                                }`}
                                style={{ padding: '3px 8px', fontSize: '11.5px' }}
                                onClick={() =>
                                  setForm({ ...form, maintenanceReservePct: pctVal })
                                }
                              >
                                {pctVal}%
                              </button>
                            ))}
                            <label htmlFor="ext-maint-pct" style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                              %:
                            </label>
                            <input
                              id="ext-maint-pct"
                              type="number"
                              min="1"
                              max="50"
                              step="1"
                              value={form.maintenanceReservePct}
                              onChange={(e) =>
                                setForm({ ...form, maintenanceReservePct: e.target.value })
                              }
                              style={{
                                width: '58px',
                                padding: '4px 6px',
                                fontSize: '12.5px',
                                borderRadius: '6px',
                                border: '1px solid var(--border-color)',
                                background: 'var(--bg-card)',
                                color: 'var(--text-main)'
                              }}
                            />
                          </div>
                        )}
                      </div>
                    )}

                    {/* RESUMO AO VIVO DO GIRO UBER */}
                    <div
                      style={{
                        marginTop: '10px',
                        paddingTop: '10px',
                        borderTop: '1px dashed var(--border-color)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '8px',
                        fontSize: '13px'
                      }}
                    >
                      <span style={{ color: 'var(--text-muted)' }}>
                        {!isFuelOnlyUber && (
                          <>
                            Bruto: <strong>{formatCurrency(computedFormGross)}</strong>{' '}
                          </>
                        )}
                        {effectiveCurrentFuel > 0 && (
                          <>
                            − Gas.: <strong>{formatCurrency(effectiveCurrentFuel)}</strong>{' '}
                          </>
                        )}
                        {computedStreetCost > 0 && (
                          <>
                            − Rua: <strong>{formatCurrency(computedStreetCost)}</strong>{' '}
                          </>
                        )}
                        {computedMaintReserve > 0 && (
                          <>
                            − Manut.: <strong>{formatCurrency(computedMaintReserve)}</strong>
                          </>
                        )}
                      </span>
                      <span
                        className={computedFormSignedTotal < 0 ? 'text-amber' : 'text-emerald'}
                        style={{ fontWeight: 700 }}
                      >
                        {computedFormSignedTotal < 0
                          ? `Saldo de Combustível a Abater: ${formatCurrency(Math.abs(computedFormSignedTotal))}`
                          : `Lucro Livre Real: ${formatCurrency(computedFormSignedTotal)}`}
                      </span>
                    </div>

                    {uberLiveStats && !isFuelOnlyUber && computedOperationalNet > 0 && (
                      <div
                        style={{
                          marginTop: '6px',
                          fontSize: '12px',
                          color: 'var(--text-secondary)',
                          display: 'flex',
                          gap: '12px',
                          flexWrap: 'wrap'
                        }}
                      >
                        <span>
                          📅 Média: <strong>{formatCurrency(uberLiveStats.netPerDay)}/dia líq.</strong>
                        </span>
                        {uberLiveStats.netPerHour > 0 && (
                          <span>
                            ⏱️ Hora: <strong>{formatCurrency(uberLiveStats.netPerHour)}/h líq.</strong>
                          </span>
                        )}
                        {uberLiveStats.netPerKm > 0 && (
                          <span>
                            🛣️ KM: <strong>R$ {uberLiveStats.netPerKm.toFixed(2)}/km líq.</strong> (Bruto R${' '}
                            {uberLiveStats.grossPerKm.toFixed(2)}/km)
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </>
              ) : (
                /* FLUXO PADRÃO: AULAS PARTICULARES, VENDAS E SERVIÇOS */
                <>
                  {form.type === 'class' && savedStudents.length > 0 && (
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
                      <label htmlFor="ext-title">
                        {form.type === 'class'
                          ? 'Matéria / Descrição da Aula *'
                          : 'Produto / Serviço Vendido *'}
                      </label>
                      <input
                        id="ext-title"
                        type="text"
                        required
                        placeholder={
                          form.type === 'class'
                            ? 'Ex: Aula de Matemática / Física...'
                            : 'Ex: Kit Encomenda, Consultoria...'
                        }
                        value={form.title}
                        onChange={(e) => setForm({ ...form, title: e.target.value })}
                      />
                    </div>

                    <div className="form-group">
                      <label htmlFor="ext-client">
                        {form.type === 'class' ? 'Nome do Aluno / Turma' : 'Nome do Cliente'}
                      </label>
                      <input
                        id="ext-client"
                        type="text"
                        placeholder="Ex: João Pedro, Mariana..."
                        value={form.studentOrClient}
                        onChange={(e) => setForm({ ...form, studentOrClient: e.target.value })}
                      />
                      {form.type === 'class' && (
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
                      )}
                    </div>
                  </div>

                  {/* CÁLCULO AUTOMÁTICO DE HORAS x VALOR - GASOLINA */}
                  <div className="installment-plan-box">
                    <div className="form-grid-3">
                      <div className="form-group">
                        <label htmlFor="ext-qty">
                          {form.type === 'class'
                            ? 'Quantidade de Horas / Aulas *'
                            : 'Quantidade Vendida *'}
                        </label>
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
                        <label htmlFor="ext-unit">
                          {form.type === 'class'
                            ? 'Valor da Hora / Aula (R$) *'
                            : 'Valor Unitário (R$) *'}
                        </label>
                        <CurrencyInput
                          id="ext-unit"
                          required
                          placeholder="90,00"
                          value={form.unitPrice}
                          onChange={(e) => setForm({ ...form, unitPrice: e.target.value })}
                        />
                      </div>

                      <div className="form-group">
                        <label htmlFor="ext-fuel-cost">Desconto Gasolina / Deslocamento (R$)</label>
                        <CurrencyInput
                          id="ext-fuel-cost"
                          placeholder="0,00"
                          value={form.fuelCost}
                          onChange={(e) => setForm({ ...form, fuelCost: e.target.value })}
                        />
                      </div>
                    </div>

                    <div
                      style={{
                        marginTop: '10px',
                        paddingTop: '10px',
                        borderTop: '1px dashed var(--border-color)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '8px',
                        fontSize: '13px'
                      }}
                    >
                      <span style={{ color: 'var(--text-muted)' }}>
                        Bruto: <strong>{formatCurrency(computedFormGross)}</strong>
                        {computedFormFuel > 0 && (
                          <>
                            {' '}− Gasolina: <strong>{formatCurrency(computedFormFuel)}</strong>
                          </>
                        )}
                      </span>
                      <span className="text-emerald" style={{ fontWeight: 700 }}>
                        Ganho Líquido da Renda: {formatCurrency(computedFormSignedTotal)}
                      </span>
                    </div>
                  </div>
                </>
              )}

              <div className="form-grid-3">
                <div className="form-group">
                  <label htmlFor="ext-owner">Quem realizou?</label>
                  <select
                    id="ext-owner"
                    value={form.owner}
                    onChange={(e) => setForm({ ...form, owner: e.target.value })}
                  >
                    <option value="partner1">{couple.partner1Name}</option>
                    <option value="partner2">{couple.partner2Name}</option>
                  </select>
                </div>

                <div className="form-group">
                  <label htmlFor="ext-status">Status do Recebimento</label>
                  <select
                    id="ext-status"
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value })}
                  >
                    <option value="received">
                      {isFuelOnlyUber
                        ? 'Já Pago no Posto'
                        : 'Já Recebido (Na conta / Pago)'}
                    </option>
                    <option value="pending">A Receber (Repasse Pendente)</option>
                  </select>
                </div>

                <div className="form-group" style={{ justifyContent: 'center' }}>
                  <label className="checkbox-inline" htmlFor="ext-tithe-chk" style={{ marginTop: '22px' }}>
                    <input
                      id="ext-tithe-chk"
                      type="checkbox"
                      checked={form.applyTitheAndOffering}
                      onChange={(e) =>
                        setForm({ ...form, applyTitheAndOffering: e.target.checked })
                      }
                    />
                    <span>Calcular Dízimo + Oferta sobre o líquido</span>
                  </label>
                </div>
              </div>

              <div className="form-group">
                <label htmlFor="ext-notes">Observações</label>
                <input
                  id="ext-notes"
                  type="text"
                  placeholder={
                    isUberForm
                      ? 'Opcional: posto abastecido, etanol/gasolina, dinâmica boa, etc.'
                      : 'Opcional: dia do pagamento combinado, pacote mensal, etc.'
                  }
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                />
              </div>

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
                  {editingId ? 'Atualizar Registro' : 'Salvar Registro'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
