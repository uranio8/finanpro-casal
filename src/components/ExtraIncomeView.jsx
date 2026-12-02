import React, { useState, useMemo, useEffect } from 'react';
import {
  formatCurrency,
  formatDateBR,
  getMonthLabel,
  getMonthlyExtraNetSummary,
  getAutoWeekOfMonth,
  computeUberItemBreakdown
} from '../utils/formatters';
import CurrencyInput from './CurrencyInput';

const WEEKS = ['Semana 1', 'Semana 2', 'Semana 3', 'Semana 4', 'Semana 5'];
const UBER_PLATFORMS = ['Uber', '99Pop', 'Uber + 99', 'InDrive', 'Múltiplos Apps'];
const STREET_EXPENSE_PRESETS = [
  '🍔 Merenda / Lanche',
  '💧 Água / Café',
  '🚿 Lavagem',
  '🔧 Calibragem / Outros'
];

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
  onTransferUberMaintenanceToGoal,
  onAddUberTankLog,
  onRemoveUberTankLog,
  onToggleUberTankClosed
}) {
  const [saveStudent, setSaveStudent] = useState(false);
  const [selectedWeek, setSelectedWeek] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all'); // 'all' | 'uber' | 'class' | 'sale' | 'service'
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'received' | 'pending'
  const [search, setSearch] = useState('');

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [showUberAdvanced, setShowUberAdvanced] = useState(false);

  // Estado da barra rápida inline nos Cards de Tanque ("+ Ganho" ou "- Gasto/Merenda")
  const [quickTankAction, setQuickTankAction] = useState(null); // { tankId, kind: 'earning' | 'expense', date, label, amount }

  const { extraIncomes = [], savedStudents = [], selectedMonth, couple, ownerFilter } = state;
  const isJointFilter = ownerFilter === 'joint';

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
      type: 'uber',
      appPlatform: 'Uber',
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
      fuelCost: '',
      owner: 'partner1',
      status: 'received',
      applyTitheAndOffering: true,
      notes: ''
    };
  });

  // Fechar modal ao pressionar tecla Escape (WCAG)
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (isModalOpen) {
          setIsModalOpen(false);
          setEditingId(null);
        }
        if (quickTankAction) {
          setQuickTankAction(null);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isModalOpen, quickTankAction]);

  const openModalWithType = (type = 'uber') => {
    setEditingId(null);
    setShowUberAdvanced(false);
    const startDt = getSmartDefaultDate();
    const autoWeek = getAutoWeekOfMonth(startDt);
    const isUber = type === 'uber';

    setForm({
      title: isUber ? '' : type === 'class' ? 'Aula Particular — ' : 'Venda — ',
      type,
      appPlatform: 'Uber',
      uberGrossAmount: '',
      extraStreetCost: '',
      onlineHours: '',
      tripsCount: '',
      kmDriven: '',
      enableMaintenanceReserve: isUber,
      maintenanceReservePct: 10,
      studentOrClient: isUber ? 'Uber' : '',
      weekOfMonth: autoWeek,
      date: startDt,
      hoursOrQty: type === 'class' ? 2 : 1,
      unitPrice: type === 'class' ? 90 : 100,
      fuelCost: '',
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
    const bd = computeUberItemBreakdown(item);
    const hasLogs = Array.isArray(item.tankLogs) && item.tankLogs.length > 0;
    const hasAdvanced =
      Boolean(item.onlineHours) ||
      Boolean(item.tripsCount) ||
      Boolean(item.kmDriven) ||
      Boolean(item.notes) ||
      (!hasLogs && bd.streetCost > 0);

    setShowUberAdvanced(hasAdvanced);
    setForm({
      title: item.title || '',
      type: item.type || 'class',
      appPlatform: item.appPlatform || 'Uber',
      uberGrossAmount: isUber ? (hasLogs ? '' : bd.rawGross > 0 ? bd.rawGross : '') : '',
      extraStreetCost: isUber ? (hasLogs ? '' : bd.streetCost > 0 ? bd.streetCost : '') : '',
      onlineHours: item.onlineHours || '',
      tripsCount: item.tripsCount || '',
      kmDriven: item.kmDriven || '',
      enableMaintenanceReserve: bd.maintenanceReservePct > 0 || bd.maintenanceReserve > 0,
      maintenanceReservePct: bd.maintenanceReservePct > 0 ? bd.maintenanceReservePct : 10,
      studentOrClient: item.studentOrClient || '',
      weekOfMonth: item.weekOfMonth || getAutoWeekOfMonth(item.date),
      date: item.date || getSmartDefaultDate(),
      hoursOrQty: item.hoursOrQty || 1,
      unitPrice: item.unitPrice || Math.max(0, Number(item.amount || 0)),
      fuelCost: bd.fuelCost > 0 ? bd.fuelCost : '',
      owner: item.owner || 'partner1',
      status: item.status || 'received',
      applyTitheAndOffering: item.applyTitheAndOffering !== false,
      notes: item.notes || '',
      existingTankLogs: hasLogs ? item.tankLogs : null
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

  const monthUberTanks = useMemo(
    () =>
      monthItems
        .filter((i) => i.type === 'uber')
        .sort((a, b) => b.date.localeCompare(a.date)),
    [monthItems]
  );

  // Calcula Dízimo, Oferta e Reserva de Manutenção TODOS sobre o Lucro Livre do item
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
        offeringPct: 0,
        totalConsecrated: 0,
        finalCleanPocket: Number((bd.lucroLivreSigned - maintReserve).toFixed(2))
      };
    }

    const tithePct = Number(couple.tithePercent ?? 10);
    const offeringPct =
      item.owner === 'partner2'
        ? Number(couple.partner2OfferingPercent ?? 5)
        : Number(couple.partner1OfferingPercent ?? 5);

    const tithe = Number(((lucroLivre * tithePct) / 100).toFixed(2));
    const offering = Number(((lucroLivre * offeringPct) / 100).toFixed(2));
    const totalConsecrated = Number((tithe + offering).toFixed(2));
    const finalCleanPocket = Number(
      (lucroLivre - totalConsecrated - maintReserve).toFixed(2)
    );

    return {
      ...bd,
      tithe,
      offering,
      offeringPct,
      totalConsecrated,
      finalCleanPocket
    };
  };

  // Summary metrics
  const extraNetSummary = useMemo(
    () => getMonthlyExtraNetSummary(state, selectedMonth, ownerFilter),
    [state, selectedMonth, ownerFilter]
  );

  const uberSummary = extraNetSummary.uberSummary;

  const metrics = useMemo(() => {
    const totalLucroLivre = extraNetSummary.totalLucroLivre;
    const totalMaintReserve = extraNetSummary.totalMaintenanceReserve;
    const totalWeeklyFuel = extraNetSummary.totalWeeklyFuel;
    const totalReceived = extraNetSummary.totalReceivedLucroLivre;
    const totalPending = extraNetSummary.totalPendingLucroLivre;

    const classItems = monthItems.filter((i) => i.type === 'class');
    const totalClassesAmount = classItems.reduce(
      (acc, i) => acc + computeUberItemBreakdown(i).lucroLivre,
      0
    );
    const totalClassHours = classItems.reduce((acc, i) => acc + Number(i.hoursOrQty || 0), 0);
    const totalFuelAndStreetCost = Number(
      (extraNetSummary.totalItemFuel + extraNetSummary.totalStreetCost + totalWeeklyFuel).toFixed(2)
    );

    const salesItems = monthItems.filter((i) => i.type !== 'class' && i.type !== 'uber');
    const totalSalesAmount = salesItems.reduce(
      (acc, i) => acc + computeUberItemBreakdown(i).lucroLivre,
      0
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

    // Dízimo e Oferta calculados sobre p1TitheableNet / p2TitheableNet (= Lucro Livre!)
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
      totalClassesAmount,
      totalClassHours,
      totalFuelAndStreetCost,
      totalSalesAmount,
      salesCount: salesItems.length,
      totalTithe,
      totalOffering,
      totalConsecrated,
      totalCleanPocket
    };
  }, [monthItems, couple, extraNetSummary]);

  // Weekly breakdown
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

  // Cálculos ao vivo no modal
  const modalPreview = useMemo(() => {
    const fuel = Math.max(0, Number(form.fuelCost) || 0);
    if (!isUberForm) {
      const gross = Number(((Number(form.hoursOrQty) || 0) * (Number(form.unitPrice) || 0)).toFixed(2));
      const lucroLivre = Math.max(0, Number((gross - fuel).toFixed(2)));
      return {
        gross,
        fuel,
        street: 0,
        lucroLivreSigned: lucroLivre,
        lucroLivre,
        titheAndOffering: 0,
        maintReserve: 0,
        cleanPocket: lucroLivre
      };
    }

    const existingLogs = Array.isArray(form.existingTankLogs) ? form.existingTankLogs : null;
    const logsEarn = existingLogs
      ? existingLogs.filter((l) => l.kind === 'earning').reduce((a, l) => a + Number(l.amount || 0), 0)
      : 0;
    const logsExp = existingLogs
      ? existingLogs.filter((l) => l.kind === 'expense').reduce((a, l) => a + Number(l.amount || 0), 0)
      : 0;

    const typedGross = Math.max(0, Number(form.uberGrossAmount) || 0);
    const typedStreet = Math.max(0, Number(form.extraStreetCost) || 0);

    const gross = Number((logsEarn + typedGross).toFixed(2));
    const street = Number((logsExp + typedStreet).toFixed(2));
    const lucroLivreSigned = Number((gross - fuel - street).toFixed(2));
    const lucroLivre = Math.max(0, lucroLivreSigned);

    const maintPct = form.enableMaintenanceReserve
      ? Math.max(0, Math.min(50, Number(form.maintenanceReservePct) || 0))
      : 0;
    const maintReserve = Number(((lucroLivre * maintPct) / 100).toFixed(2));

    const tithePct =
      couple.titheEnabled && couple.includeExtraInTithe && form.applyTitheAndOffering
        ? Number(couple.tithePercent ?? 10)
        : 0;
    const offPct =
      couple.titheEnabled && couple.includeExtraInTithe && form.applyTitheAndOffering
        ? Number(
            form.owner === 'partner2'
              ? couple.partner2OfferingPercent ?? 5
              : couple.partner1OfferingPercent ?? 5
          )
        : 0;
    const titheAndOffering = Number(((lucroLivre * (tithePct + offPct)) / 100).toFixed(2));
    const cleanPocket = Number((lucroLivre - titheAndOffering - maintReserve).toFixed(2));

    return {
      gross,
      fuel,
      street,
      lucroLivreSigned,
      lucroLivre,
      titheAndOffering,
      maintReserve,
      cleanPocket
    };
  }, [form, isUberForm, couple]);

  const handleSubmit = (e) => {
    e.preventDefault();
    const autoWeek = getAutoWeekOfMonth(form.date);

    if (isUberForm) {
      if (modalPreview.fuel <= 0 && modalPreview.gross <= 0 && modalPreview.street <= 0) return;

      const baseLogs = Array.isArray(form.existingTankLogs) ? [...form.existingTankLogs] : [];
      const typedGross = Math.max(0, Number(form.uberGrossAmount) || 0);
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
          label: '🍔 Gasto no dia / Merenda',
          amount: typedStreet
        });
      }

      const maintPct = form.enableMaintenanceReserve
        ? Math.max(0, Number(form.maintenanceReservePct) || 0)
        : 0;

      const autoTitle =
        form.title.trim() ||
        `Tanque ${form.appPlatform || 'Uber'} — ${formatDateBR(form.date)}`;

      const draftItem = {
        ...form,
        title: autoTitle,
        weekOfMonth: autoWeek,
        studentOrClient: form.appPlatform || 'Uber',
        initialGrossAmount: 0,
        initialStreetCost: 0,
        tankLogs: baseLogs,
        fuelCost: modalPreview.fuel,
        onlineHours: Number(form.onlineHours) > 0 ? Number(form.onlineHours) : 0,
        tripsCount: parseInt(form.tripsCount, 10) > 0 ? parseInt(form.tripsCount, 10) : 0,
        kmDriven: Number(form.kmDriven) > 0 ? Number(form.kmDriven) : 0,
        maintenanceReservePct: maintPct
      };
      delete draftItem.existingTankLogs;

      const bd = computeUberItemBreakdown(draftItem);
      const finalPayload = {
        ...draftItem,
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

    // Fluxo padrão: Aulas, Vendas e Serviços
    if (!form.title.trim() || modalPreview.gross <= 0) return;

    const stdPayload = {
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
    delete stdPayload.existingTankLogs;

    if (editingId && onUpdateExtraIncome) {
      onUpdateExtraIncome({ id: editingId, ...stdPayload });
    } else {
      onAddExtraIncome(stdPayload);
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

  const handleOpenQuickTankBar = (tank, kind) => {
    setQuickTankAction({
      tankId: tank.id,
      kind,
      date: getSmartDefaultDate(),
      label: kind === 'expense' ? '🍔 Merenda / Lanche' : `💰 Corridas ${tank.appPlatform || 'Uber'}`,
      amount: ''
    });
  };

  const handleSaveQuickTankLog = (e) => {
    e.preventDefault();
    if (!quickTankAction || Number(quickTankAction.amount) <= 0) return;
    if (onAddUberTankLog) {
      onAddUberTankLog(quickTankAction.tankId, {
        date: quickTankAction.date,
        kind: quickTankAction.kind,
        label: quickTankAction.label,
        amount: Number(quickTankAction.amount)
      });
    }
    setQuickTankAction(null);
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
            Cadastre o dia em que abasteceu no <strong>Uber</strong> e vá lançando seus ganhos e gastos do dia
            (merenda, água, etc.) — o sistema calcula sozinho o <strong>Lucro Livre</strong>, Dízimo, Oferta e
            Reserva de Manutenção de <strong>{getMonthLabel(selectedMonth)}</strong>.
          </p>
        </div>
        <div className="header-btns" style={{ flexWrap: 'wrap' }}>
          <button className="btn btn-outline" onClick={() => openModalWithType('sale')}>
            <i className="fa-solid fa-bag-shopping"></i> + Venda / Extra
          </button>
          <button className="btn btn-soft" onClick={() => openModalWithType('class')}>
            <i className="fa-solid fa-graduation-cap"></i> + Aula Particular
          </button>
          <button className="btn btn-primary" onClick={() => openModalWithType('uber')}>
            <i className="fa-solid fa-gas-pump"></i> + Novo Abastecimento / Uber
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
            <span className="kpi-label">Lucro Livre (Base Limpa)</span>
            <strong className="kpi-value">{formatCurrency(metrics.totalLucroLivre)}</strong>
            <span className="kpi-sub">
              Sobra limpa no bolso: <strong>{formatCurrency(metrics.totalCleanPocket)}</strong>
              {metrics.totalFuelAndStreetCost > 0 &&
                ` · Gas./Rua: -${formatCurrency(metrics.totalFuelAndStreetCost)}`}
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
            <span className="kpi-label">Uber &amp; Manutenção</span>
            <strong className="kpi-value">
              {formatCurrency(uberSummary.lucroLivre + metrics.totalClassesAmount)}
            </strong>
            <span className="kpi-sub">
              {uberSummary.count > 0 ? (
                <>
                  🚗 Lucro Uber: <strong>{formatCurrency(uberSummary.lucroLivre)}</strong>
                  {uberSummary.maintenanceReserve > 0 &&
                    ` · 🔧 Manut.: ${formatCurrency(uberSummary.maintenanceReserve)}`}
                </>
              ) : (
                <>
                  🎓 <strong>{metrics.totalClassHours}h</strong> aulas
                </>
              )}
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

      {/* DIÁRIO INTERATIVO DOS TANQUES DE UBER DO MÊS */}
      {!isJointFilter && (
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
                <i className="fa-solid fa-car-side" style={{ color: 'var(--primary)' }}></i>
                Meus Abastecimentos &amp; Giros de Uber — {getMonthLabel(selectedMonth)}
              </h3>
              <p className="card-subtitle">
                1º Cadastre o abastecimento · 2º Vá somando quanto recebeu e seus gastos do dia (merenda, água) com 1 clique!
              </p>
            </div>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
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
                  {formatCurrency(uberSummary.pendingMaintenanceTransfer)} na Caixinha de Manutenção
                </button>
              )}
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => openModalWithType('uber')}
              >
                <i className="fa-solid fa-gas-pump"></i> + Abasteci Hoje
              </button>
            </div>
          </div>

          {monthUberTanks.length === 0 ? (
            <div
              style={{
                padding: '18px',
                borderRadius: '12px',
                background: 'var(--bg-subtle)',
                border: '1px dashed var(--border-color)',
                textAlign: 'center',
                color: 'var(--text-muted)',
                fontSize: '13.5px'
              }}
            >
              Nenhum abastecimento de Uber lançado em <strong>{getMonthLabel(selectedMonth)}</strong>.
              Clique em <strong>&quot;+ Abasteci Hoje&quot;</strong> para abrir um tanque e acompanhar seu lucro!
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {monthUberTanks.map((tank) => {
                const split = computeItemSplitOnLucroLivre(tank);
                const logs = Array.isArray(tank.tankLogs) ? tank.tankLogs : [];
                const isActionOpen = quickTankAction?.tankId === tank.id;

                return (
                  <div
                    key={tank.id}
                    style={{
                      padding: '14px 16px',
                      borderRadius: '14px',
                      background: 'var(--bg-subtle)',
                      border: tank.tankClosed
                        ? '1px solid var(--border-color)'
                        : '1.5px solid var(--primary)'
                    }}
                  >
                    {/* TOPO DO TANQUE */}
                    <div className="flex-between wrap" style={{ gap: '10px', marginBottom: '10px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                        <span
                          className="badge-pill badge-emerald"
                          style={{
                            background: tank.tankClosed ? 'var(--border-color)' : undefined,
                            color: tank.tankClosed ? 'var(--text-secondary)' : undefined
                          }}
                        >
                          {tank.tankClosed ? '✅ Tanque Fechado' : '🟢 Tanque Ativo'}
                        </span>
                        <strong style={{ fontSize: '15px' }}>
                          ⛽ Abastecido em {formatDateBR(tank.date)} ({tank.weekOfMonth})
                        </strong>
                        <small style={{ color: 'var(--text-muted)' }}>
                          {tank.appPlatform || 'Uber'}
                          {tank.kmDriven > 0 && ` · ${tank.kmDriven} km`}
                          {tank.onlineHours > 0 && ` · ${tank.onlineHours}h`}
                        </small>
                      </div>

                      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={() => handleOpenQuickTankBar(tank, 'earning')}
                        >
                          <i className="fa-solid fa-plus"></i> Quanto Recebi
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-outline"
                          onClick={() => handleOpenQuickTankBar(tank, 'expense')}
                        >
                          <i className="fa-solid fa-burger"></i> - Merenda / Gasto do Dia
                        </button>
                        {onToggleUberTankClosed && (
                          <button
                            type="button"
                            className="btn btn-sm btn-soft"
                            title={
                              tank.tankClosed
                                ? 'Reabrir tanque para novos lançamentos'
                                : 'Marcar que o combustível deste tanque acabou'
                            }
                            onClick={() => onToggleUberTankClosed(tank.id)}
                          >
                            {tank.tankClosed ? 'Reabrir' : '✓ Fechar Tanque'}
                          </button>
                        )}
                        <button
                          type="button"
                          className="icon-btn"
                          title="Editar dados do abastecimento"
                          onClick={() => openEditModal(tank)}
                        >
                          <i className="fa-solid fa-pencil"></i>
                        </button>
                      </div>
                    </div>

                    {/* RESUMO MATEMÁTICO EM TEMPO REAL DO TANQUE */}
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
                        gap: '8px',
                        padding: '10px 12px',
                        borderRadius: '10px',
                        background: 'var(--bg-card)',
                        border: '1px solid var(--border-color)'
                      }}
                    >
                      <div>
                        <small style={{ color: 'var(--text-muted)', display: 'block', fontSize: '11px' }}>
                          ⛽ Abastecimento
                        </small>
                        <strong className="text-amber">- {formatCurrency(split.fuelCost)}</strong>
                      </div>
                      <div>
                        <small style={{ color: 'var(--text-muted)', display: 'block', fontSize: '11px' }}>
                          🍔 Gastos / Merendas
                        </small>
                        <strong className="text-amber">- {formatCurrency(split.streetCost)}</strong>
                      </div>
                      <div>
                        <small style={{ color: 'var(--text-muted)', display: 'block', fontSize: '11px' }}>
                          💰 Total Recebido
                        </small>
                        <strong className="text-emerald">+ {formatCurrency(split.rawGross)}</strong>
                      </div>
                      <div>
                        <small style={{ color: 'var(--text-muted)', display: 'block', fontSize: '11px' }}>
                          ✨ Lucro Livre
                        </small>
                        <strong
                          className={split.lucroLivreSigned < 0 ? 'text-amber' : 'text-emerald'}
                          style={{ fontSize: '15.5px' }}
                        >
                          {split.lucroLivreSigned < 0
                            ? `Falta cobrir ${formatCurrency(Math.abs(split.lucroLivreSigned))}`
                            : formatCurrency(split.lucroLivre)}
                        </strong>
                      </div>
                    </div>

                    {/* DIVISÃO SOBRE O LUCRO LIVRE (DÍZIMO + OFERTA + MANUTENÇÃO + SOBRA FINAL) */}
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
                          Calculado sobre o Lucro Livre ({formatCurrency(split.lucroLivre)}):{' '}
                          {split.totalConsecrated > 0 && (
                            <>
                              🙏 Dízimo ({formatCurrency(split.tithe)}) + Oferta (
                              {formatCurrency(split.offering)}){' '}
                            </>
                          )}
                          {split.maintenanceReserve > 0 && (
                            <>
                              · 🔧 Manutenção {split.maintenanceReservePct}% (
                              {formatCurrency(split.maintenanceReserve)})
                            </>
                          )}
                        </span>
                        <strong className="text-emerald">
                          Disponível Livre no Bolso: {formatCurrency(split.finalCleanPocket)}
                        </strong>
                      </div>
                    )}

                    {/* BARRA RÁPIDA INLINE PARA ADICIONAR GANHO OU MERENDA EM 2 SEGUNDOS */}
                    {isActionOpen && (
                      <form
                        onSubmit={handleSaveQuickTankLog}
                        style={{
                          marginTop: '10px',
                          padding: '10px 12px',
                          borderRadius: '10px',
                          background: 'var(--bg-card)',
                          border: '1.5px solid var(--primary)'
                        }}
                      >
                        {quickTankAction.kind === 'expense' && (
                          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '8px' }}>
                            {STREET_EXPENSE_PRESETS.map((preset) => (
                              <button
                                key={preset}
                                type="button"
                                className={`btn btn-sm ${
                                  quickTankAction.label === preset ? 'btn-primary' : 'btn-outline'
                                }`}
                                style={{ padding: '3px 9px', fontSize: '11.5px' }}
                                onClick={() =>
                                  setQuickTankAction((prev) => ({ ...prev, label: preset }))
                                }
                              >
                                {preset}
                              </button>
                            ))}
                          </div>
                        )}

                        <div
                          style={{
                            display: 'grid',
                            gridTemplateColumns: '135px 1fr 130px auto',
                            gap: '8px',
                            alignItems: 'end'
                          }}
                        >
                          <div className="form-group" style={{ marginBottom: 0 }}>
                            <label htmlFor={`qlog-date-${tank.id}`} style={{ fontSize: '11px' }}>
                              Dia
                            </label>
                            <input
                              id={`qlog-date-${tank.id}`}
                              type="date"
                              required
                              value={quickTankAction.date}
                              onChange={(e) =>
                                setQuickTankAction((prev) => ({ ...prev, date: e.target.value }))
                              }
                              style={{ padding: '6px 8px', fontSize: '12.5px' }}
                            />
                          </div>

                          <div className="form-group" style={{ marginBottom: 0 }}>
                            <label htmlFor={`qlog-label-${tank.id}`} style={{ fontSize: '11px' }}>
                              {quickTankAction.kind === 'expense'
                                ? 'O que foi o gasto?'
                                : 'Descrição (opcional)'}
                            </label>
                            <input
                              id={`qlog-label-${tank.id}`}
                              type="text"
                              value={quickTankAction.label}
                              placeholder={
                                quickTankAction.kind === 'expense'
                                  ? 'Ex: Merenda, Água, Café...'
                                  : 'Ex: Corridas do período...'
                              }
                              onChange={(e) =>
                                setQuickTankAction((prev) => ({ ...prev, label: e.target.value }))
                              }
                              style={{ padding: '6px 8px', fontSize: '12.5px' }}
                            />
                          </div>

                          <div className="form-group" style={{ marginBottom: 0 }}>
                            <label htmlFor={`qlog-amt-${tank.id}`} style={{ fontSize: '11px' }}>
                              Valor (R$) *
                            </label>
                            <CurrencyInput
                              id={`qlog-amt-${tank.id}`}
                              required
                              placeholder="0,00"
                              value={quickTankAction.amount}
                              onChange={(e) =>
                                setQuickTankAction((prev) => ({ ...prev, amount: e.target.value }))
                              }
                              style={{ padding: '6px 8px', fontSize: '13px', fontWeight: 700 }}
                            />
                          </div>

                          <div style={{ display: 'flex', gap: '6px' }}>
                            <button type="submit" className="btn btn-sm btn-primary">
                              Salvar
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-outline"
                              onClick={() => setQuickTankAction(null)}
                            >
                              Cancelar
                            </button>
                          </div>
                        </div>
                      </form>
                    )}

                    {/* HISTÓRICO DE ITENS LANÇADOS NESSE TANQUE */}
                    {logs.length > 0 && (
                      <div
                        style={{
                          marginTop: '10px',
                          display: 'flex',
                          flexWrap: 'wrap',
                          gap: '6px'
                        }}
                      >
                        {logs.map((lg) => (
                          <span
                            key={lg.id}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '6px',
                              padding: '4px 9px',
                              borderRadius: '999px',
                              fontSize: '11.5px',
                              background: 'var(--bg-card)',
                              border: '1px solid var(--border-color)'
                            }}
                          >
                            <small style={{ color: 'var(--text-muted)' }}>
                              {formatDateBR(lg.date).slice(0, 5)}
                            </small>
                            <span>{lg.label}</span>
                            <strong className={lg.kind === 'expense' ? 'text-amber' : 'text-emerald'}>
                              {lg.kind === 'expense' ? '-' : '+'}
                              {formatCurrency(lg.amount)}
                            </strong>
                            {onRemoveUberTankLog && (
                              <button
                                type="button"
                                title="Remover este lançamento do tanque"
                                onClick={() => onRemoveUberTankLog(tank.id, lg.id)}
                                style={{
                                  border: 'none',
                                  background: 'transparent',
                                  color: 'var(--text-muted)',
                                  cursor: 'pointer',
                                  padding: '0 2px',
                                  fontSize: '13px',
                                  lineHeight: 1
                                }}
                              >
                                ×
                              </button>
                            )}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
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
              Cada tanque fica na semana do dia em que você abasteceu. Clique em uma semana para filtrar!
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
                {(totalCostsShown > 0 || w.fuelCarryOver > 0) && (
                  <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginBottom: '4px' }}>
                    Bruto: {formatCurrency(w.gross)} − Gas./Rua: {formatCurrency(totalCostsShown)}
                    {w.fuelCarryOver > 0 && (
                      <div style={{ color: 'var(--primary)', fontWeight: 600 }}>
                        Saldo de {formatCurrency(w.fuelCarryOver)} aguardando ganhos / abatido no mês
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
                    Lucro Livre: {formatCurrency(w.received)}
                  </span>
                  {w.pending > 0 && (
                    <span className="text-amber">
                      A receber: {formatCurrency(w.pending)}
                    </span>
                  )}
                </div>
                {(w.weekTitheAndOffering > 0 || w.maintenanceReserve > 0) && (
                  <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginTop: '4px' }}>
                    {w.weekTitheAndOffering > 0 && (
                      <>
                        Dízimo+Oferta: <strong>{formatCurrency(w.weekTitheAndOffering)}</strong>
                      </>
                    )}
                    {w.maintenanceReserve > 0 && (
                      <>
                        {w.weekTitheAndOffering > 0 ? ' · ' : ''}
                        Manut.: <strong>{formatCurrency(w.maintenanceReserve)}</strong>
                      </>
                    )}
                  </div>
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
                      <i className="fa-solid fa-gas-pump"></i> Gasolina avulsa das aulas (R$)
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
              Selecione <strong>Visão Completa</strong> ou o cônjuge específico no topo para gerenciar.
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
              { id: 'uber', label: '🚗 Uber & Tanques' },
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
              <th>Aluno / App</th>
              <th className="text-center">Abastecimento &amp; Rua</th>
              <th className="text-center">Lucro Livre</th>
              <th className="text-center">Dízimo, Oferta &amp; Manut.</th>
              <th className="text-center">Quem Realizou</th>
              <th className="text-center">Status (1 Clique)</th>
              <th className="text-center">Ações</th>
            </tr>
          </thead>
          <tbody>
            {filteredItems.map((item) => {
              const split = computeItemSplitOnLucroLivre(item);
              const isClass = item.type === 'class';
              const isUber = item.type === 'uber';

              const badgeBg = isUber ? '#dcfce7' : isClass ? '#dbeafe' : '#ede9fe';
              const badgeColor = isUber ? '#15803d' : isClass ? '#2563eb' : '#7c3aed';
              const badgeIcon = isUber
                ? 'fa-car-side'
                : isClass
                ? 'fa-chalkboard-user'
                : 'fa-bag-shopping';

              return (
                <tr key={item.id}>
                  <td className="text-center">
                    <div>
                      <strong className="font-mono-val">{formatDateBR(item.date)}</strong>
                      <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                        {item.weekOfMonth}
                      </div>
                    </div>
                  </td>
                  <td>
                    <div className="cell-title-with-icon">
                      <span
                        className="cat-icon-badge"
                        style={{ backgroundColor: badgeBg, color: badgeColor }}
                      >
                        <i className={`fa-solid ${badgeIcon}`}></i>
                      </span>
                      <div>
                        <strong>{item.title}</strong>
                        <small>
                          {isUber
                            ? `Recebido: ${formatCurrency(split.rawGross)}${
                                Array.isArray(item.tankLogs) && item.tankLogs.length > 0
                                  ? ` (${item.tankLogs.length} lançamentos no tanque)`
                                  : ''
                              }`
                            : item.notes || (isClass ? 'Aula Particular' : 'Venda / Extra')}
                        </small>
                      </div>
                    </div>
                  </td>
                  <td>
                    <strong>{isUber ? item.appPlatform || 'Uber' : item.studentOrClient || '-'}</strong>
                  </td>
                  <td className="text-center">
                    {isUber ? (
                      <div style={{ fontSize: '12px' }}>
                        {split.fuelCost > 0 && (
                          <div className="text-amber font-mono-val">
                            ⛽ -{formatCurrency(split.fuelCost)}
                          </div>
                        )}
                        {split.streetCost > 0 && (
                          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                            🍔 Rua: -{formatCurrency(split.streetCost)}
                          </div>
                        )}
                        {split.fuelCost === 0 && split.streetCost === 0 && <span>-</span>}
                      </div>
                    ) : (
                      <span className="method-pill font-mono-val">
                        {item.hoursOrQty}
                        {isClass ? 'h' : ' un.'} × {formatCurrency(item.unitPrice)}
                      </span>
                    )}
                  </td>
                  <td className="text-center">
                    <strong
                      className={`font-mono-val ${
                        split.lucroLivreSigned < 0 ? 'text-amber' : 'text-emerald'
                      }`}
                    >
                      {formatCurrency(split.lucroLivreSigned)}
                    </strong>
                  </td>
                  <td className="text-center">
                    {split.lucroLivre <= 0 ? (
                      <span style={{ color: 'var(--text-muted)', fontSize: '11.5px' }}>
                        Em apuração
                      </span>
                    ) : split.totalConsecrated > 0 || split.maintenanceReserve > 0 ? (
                      <div>
                        <strong className="font-mono-val">
                          {formatCurrency(split.totalConsecrated + split.maintenanceReserve)}
                        </strong>
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                          {split.totalConsecrated > 0 && `Díz/Of: ${formatCurrency(split.totalConsecrated)}`}
                          {split.maintenanceReserve > 0 &&
                            `${split.totalConsecrated > 0 ? ' · ' : ''}Manut: ${formatCurrency(
                              split.maintenanceReserve
                            )}`}
                        </div>
                        <div style={{ fontSize: '11px', color: 'var(--primary)', fontWeight: 600 }}>
                          Sobra: {formatCurrency(split.finalCleanPocket)}
                        </div>
                      </div>
                    ) : (
                      <span style={{ color: 'var(--text-muted)', fontSize: '12px' }}>Isento</span>
                    )}
                  </td>
                  <td className="text-center">
                    <span className={`owner-badge ${item.owner}`}>
                      {item.owner === 'partner1' ? couple.partner1Name : couple.partner2Name}
                    </span>
                  </td>
                  <td className="text-center">
                    <button
                      className={`status-toggle-btn ${
                        item.status === 'received' ? 'paid' : 'pending'
                      }`}
                      title="Clique para alternar entre Recebido e A Receber"
                      onClick={() => onToggleExtraIncomeStatus(item.id)}
                    >
                      <i
                        className={`fa-solid ${
                          item.status === 'received' ? 'fa-circle-check' : 'fa-clock'
                        }`}
                      ></i>
                      {item.status === 'received' ? 'Recebido' : 'A Receber'}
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

      {/* MODAL ENXUTO & DIRETO: UBER, AULA OU VENDA */}
      {isModalOpen && (
        <div className="modal-backdrop" onClick={() => setIsModalOpen(false)}>
          <div
            className="modal-box lg"
            style={{ maxWidth: '640px', width: '95%' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <h3>
                <i className={`fa-solid ${isUberForm ? 'fa-gas-pump' : 'fa-chalkboard-user'}`}></i>{' '}
                {editingId
                  ? 'Editar Registro'
                  : isUberForm
                  ? 'Novo Abastecimento / Giro Uber'
                  : form.type === 'class'
                  ? 'Registrar Aula Particular'
                  : 'Registrar Venda ou Ganho Extra'}
              </h3>
              <button className="close-btn" onClick={() => setIsModalOpen(false)}>
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>

            <form onSubmit={handleSubmit} className="modal-body">
              {/* SELETOR RÁPIDO DO TIPO DE RENDA EXTRA */}
              {!editingId && (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(3, 1fr)',
                    gap: '6px',
                    marginBottom: '14px',
                    background: 'var(--bg-subtle)',
                    padding: '4px',
                    borderRadius: '10px'
                  }}
                >
                  {[
                    { id: 'uber', label: '🚗 Uber / Tanque' },
                    { id: 'class', label: '🎓 Aula Particular' },
                    { id: 'sale', label: '🛍️ Venda / Extra' }
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={`btn btn-sm ${form.type === opt.id ? 'btn-primary' : 'btn-outline'}`}
                      style={{ border: 'none' }}
                      onClick={() => openModalWithType(opt.id)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}

              {isUberForm ? (
                /* FORMULÁRIO SIMPLIFICADO DE UBER: SÓ DIA DO ABASTECIMENTO, VALOR ABASTECIDO E (OPCIONAL) QUANTO RECEBEU */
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
                            weekOfMonth: getAutoWeekOfMonth(nextDt)
                          }));
                        }}
                      />
                      <small style={{ color: 'var(--primary)', fontWeight: 600, fontSize: '11.5px', marginTop: '3px', display: 'block' }}>
                        📅 Entra automaticamente na {getAutoWeekOfMonth(form.date)}
                      </small>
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

                    {/* RESERVA DE MANUTENÇÃO EM 1 LINHA LIMPA (CALCULADA SOBRE O LUCRO LIVRE) */}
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

                    {/* RESUMO AUTOMÁTICO CLARO (MOSTRANDO LUCRO LIVRE E OS DESCONTOS SOBRE ELE) */}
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
                              {' '}− Merenda/Rua: <strong>{formatCurrency(modalPreview.street)}</strong>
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

                      {modalPreview.lucroLivre > 0 && (
                        <div
                          className="flex-between wrap"
                          style={{ marginTop: '6px', color: 'var(--text-secondary)', fontSize: '12px' }}
                        >
                          <span>
                            Sobre o Lucro Livre: Dízimo+Oferta{' '}
                            <strong>-{formatCurrency(modalPreview.titheAndOffering)}</strong>
                            {modalPreview.maintReserve > 0 && (
                              <>
                                {' '}· Manutenção <strong>-{formatCurrency(modalPreview.maintReserve)}</strong>
                              </>
                            )}
                          </span>
                          <strong style={{ color: 'var(--primary)' }}>
                            Disponível Limpo: {formatCurrency(modalPreview.cleanPocket)}
                          </strong>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* DETALHES EXTRAS OPCIONAIS RECOLHIDOS PARA NÃO POLUIR */}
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
                            </select>
                          </div>

                          <div className="form-group" style={{ marginBottom: 0 }}>
                            <label htmlFor="ext-notes">Observações</label>
                            <input
                              id="ext-notes"
                              type="text"
                              placeholder="Opcional: posto abastecido, etanol/gasolina..."
                              value={form.notes}
                              onChange={(e) => setForm({ ...form, notes: e.target.value })}
                            />
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </>
              ) : (
                /* FORMULÁRIO PADRÃO DE AULA PARTICULAR / VENDA */
                <>
                  <div className="form-grid-2">
                    <div className="form-group">
                      <label htmlFor="ext-date">Data da Aula / Venda *</label>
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
                            weekOfMonth: getAutoWeekOfMonth(nextDt)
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

                  <div className="installment-plan-box">
                    <div className="form-grid-3">
                      <div className="form-group">
                        <label htmlFor="ext-qty">
                          {form.type === 'class' ? 'Horas / Aulas *' : 'Quantidade *'}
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
                          {form.type === 'class' ? 'Valor Hora (R$) *' : 'Valor Unitário (R$) *'}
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

                  <div className="form-grid-2">
                    <div className="form-group">
                      <label htmlFor="ext-owner-std">Quem realizou?</label>
                      <select
                        id="ext-owner-std"
                        value={form.owner}
                        onChange={(e) => setForm({ ...form, owner: e.target.value })}
                      >
                        <option value="partner1">{couple.partner1Name}</option>
                        <option value="partner2">{couple.partner2Name}</option>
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
