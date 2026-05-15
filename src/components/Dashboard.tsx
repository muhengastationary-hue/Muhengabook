import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  BarChart3,
  BookOpen,
  CreditCard,
  Package,
  PlusSquare,
  ReceiptText,
  ShoppingCart,
  Users,
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { logAudit } from '../lib/audit';
import { scheduleSyncToCloud } from '../lib/syncService';
import { formatCurrency } from '../lib/utils';
import { useApp } from '../context/AppContext';
import { calculateBusinessMetrics, calculateDailyClosingSummary, getDateRangeFromPreset } from '../lib/accounting';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { endOfDay, endOfMonth, endOfWeek, format, startOfDay, startOfMonth, startOfWeek, subDays, subMonths, subWeeks } from 'date-fns';

interface DashboardProps {
  setActiveTab: (tab: string) => void;
}

export const Dashboard: React.FC<DashboardProps> = ({ setActiveTab }) => {
  const { t } = useTranslation();
  const { business, can, currentRole, showToast, requestPrompt } = useApp();
  const [showGuide, setShowGuide] = useState(true);
  const [cashflowRange, setCashflowRange] = useState<'daily' | 'weekly' | 'monthly'>('monthly');
  const [loadingGuardExpired, setLoadingGuardExpired] = useState(false);

  const today = new Date();
  const todayStart = startOfDay(today).getTime();
  const todayEnd = endOfDay(today).getTime();
  const monthStart = startOfMonth(today).getTime();
  const monthEnd = endOfMonth(today).getTime();

  const salesQuery = useLiveQuery(() => db.sales.where('businessId').equals(business?.id ?? -1).toArray(), [business?.id]);
  const expensesQuery = useLiveQuery(() => db.expenses.where('businessId').equals(business?.id ?? -1).toArray(), [business?.id]);
  const purchasesQuery = useLiveQuery(() => db.purchases.where('businessId').equals(business?.id ?? -1).toArray(), [business?.id]);
  const paymentInsQuery = useLiveQuery(() => db.paymentIns.where('businessId').equals(business?.id ?? -1).toArray(), [business?.id]);
  const saleReturnsQuery = useLiveQuery(() => db.saleReturns.where('businessId').equals(business?.id ?? -1).toArray(), [business?.id]);
  const purchaseReturnsQuery = useLiveQuery(() => db.purchaseReturns.where('businessId').equals(business?.id ?? -1).toArray(), [business?.id]);
  const allProductsQuery = useLiveQuery(() => db.products.where('businessId').equals(business?.id ?? -1).toArray(), [business?.id]);
  const customersQuery = useLiveQuery(() => db.customers.where('businessId').equals(business?.id ?? -1).toArray(), [business?.id]);
  const suppliersQuery = useLiveQuery(() => db.suppliers.where('businessId').equals(business?.id ?? -1).toArray(), [business?.id]);
  const cashSessionsQuery = useLiveQuery(() => db.cashSessions.where('businessId').equals(business?.id ?? -1).reverse().sortBy('openedAt'), [business?.id]);

  const sales = salesQuery || [];
  const expenses = expensesQuery || [];
  const purchases = purchasesQuery || [];
  const paymentIns = paymentInsQuery || [];
  const saleReturns = saleReturnsQuery || [];
  const purchaseReturns = purchaseReturnsQuery || [];
  const allProducts = allProductsQuery || [];
  const customers = customersQuery || [];
  const suppliers = suppliersQuery || [];
  const cashSessions = cashSessionsQuery || [];
  const hasPendingDashboardQueries =
    [
      salesQuery,
      expensesQuery,
      purchasesQuery,
      paymentInsQuery,
      saleReturnsQuery,
      purchaseReturnsQuery,
      allProductsQuery,
      customersQuery,
      suppliersQuery,
      cashSessionsQuery,
    ].some((entry) => entry === undefined);

  useEffect(() => {
    if (!hasPendingDashboardQueries) {
      setLoadingGuardExpired(false);
      return;
    }

    const timeoutId = window.setTimeout(() => {
      console.warn('Dashboard queries are taking too long; rendering fallback state instead of endless loading.');
      setLoadingGuardExpired(true);
    }, 4000);

    return () => window.clearTimeout(timeoutId);
  }, [hasPendingDashboardQueries]);

  const isDashboardLoading = hasPendingDashboardQueries && !loadingGuardExpired;

  const todaySales = sales.filter((sale) => sale.date >= todayStart && sale.date <= todayEnd);
  const todayExpenses = expenses.filter((expense) => expense.date >= todayStart && expense.date <= todayEnd);
  const monthSales = sales.filter((sale) => sale.date >= monthStart && sale.date <= monthEnd);
  const monthExpenses = expenses.filter((expense) => expense.date >= monthStart && expense.date <= monthEnd);
  const monthPurchases = purchases.filter((purchase) => purchase.date >= monthStart && purchase.date <= monthEnd);

  const todaySalesTotal = todaySales.reduce((sum, sale) => sum + sale.totalAmount, 0);
  const todayExpensesTotal = todayExpenses.reduce((sum, expense) => sum + expense.amount, 0);
  const monthSalesTotal = monthSales.reduce((sum, sale) => sum + sale.totalAmount, 0);
  const monthExpensesTotal = monthExpenses.reduce((sum, expense) => sum + expense.amount, 0);
  const monthPurchasesTotal = monthPurchases.reduce((sum, purchase) => sum + purchase.totalAmount, 0);
  const debtsToReceive = customers.reduce((sum, customer) => sum + Math.max(0, customer.balance), 0);
  const debtsToPay = suppliers.reduce((sum, supplier) => sum + Math.max(0, supplier.balance), 0);
  const totalBalance = todaySalesTotal + debtsToReceive - todayExpensesTotal - debtsToPay;

  const monthMetrics = useMemo(
    () =>
      calculateBusinessMetrics({
        sales,
        purchases,
        saleReturns,
        purchaseReturns,
        expenses,
        paymentIns,
        products: allProducts,
        customers,
        suppliers,
        range: getDateRangeFromPreset('thisMonth'),
      }),
    [allProducts, customers, expenses, paymentIns, purchaseReturns, purchases, saleReturns, sales, suppliers],
  );

  const dailyClosing = useMemo(
    () =>
      calculateDailyClosingSummary({
        sales,
        expenses,
        purchases,
        paymentIns,
        saleReturns,
        purchaseReturns,
        range: { start: todayStart, end: todayEnd, label: 'Today' },
      }),
    [expenses, paymentIns, purchaseReturns, purchases, saleReturns, sales, todayEnd, todayStart],
  );

  const cashflowData = useMemo(() => {
    if (cashflowRange === 'daily') {
      return Array.from({ length: 7 }, (_, index) => {
        const day = subDays(today, 6 - index);
        const dayStart = startOfDay(day).getTime();
        const dayEnd = endOfDay(day).getTime();
        return {
          label: format(day, 'EEE'),
          moneyIn:
            sales.filter((sale) => sale.date >= dayStart && sale.date <= dayEnd).reduce((sum, sale) => sum + sale.totalAmount, 0) +
            paymentIns.filter((entry) => entry.date >= dayStart && entry.date <= dayEnd).reduce((sum, entry) => sum + entry.amount, 0) +
            purchaseReturns.filter((entry) => entry.date >= dayStart && entry.date <= dayEnd).reduce((sum, entry) => sum + entry.totalAmount, 0),
          moneyOut:
            expenses.filter((expense) => expense.date >= dayStart && expense.date <= dayEnd).reduce((sum, expense) => sum + expense.amount, 0) +
            purchases.filter((purchase) => purchase.date >= dayStart && purchase.date <= dayEnd).reduce((sum, purchase) => sum + purchase.totalAmount, 0) +
            saleReturns.filter((entry) => entry.date >= dayStart && entry.date <= dayEnd).reduce((sum, entry) => sum + entry.totalAmount, 0),
        };
      });
    }

    if (cashflowRange === 'weekly') {
      return Array.from({ length: 8 }, (_, index) => {
        const week = subWeeks(today, 7 - index);
        const weekStart = startOfWeek(week, { weekStartsOn: 1 }).getTime();
        const weekEnd = endOfWeek(week, { weekStartsOn: 1 }).getTime();
        return {
          label: `W${format(new Date(weekStart), 'd')}`,
          moneyIn:
            sales.filter((sale) => sale.date >= weekStart && sale.date <= weekEnd).reduce((sum, sale) => sum + sale.totalAmount, 0) +
            paymentIns.filter((entry) => entry.date >= weekStart && entry.date <= weekEnd).reduce((sum, entry) => sum + entry.amount, 0) +
            purchaseReturns.filter((entry) => entry.date >= weekStart && entry.date <= weekEnd).reduce((sum, entry) => sum + entry.totalAmount, 0),
          moneyOut:
            expenses.filter((expense) => expense.date >= weekStart && expense.date <= weekEnd).reduce((sum, expense) => sum + expense.amount, 0) +
            purchases.filter((purchase) => purchase.date >= weekStart && purchase.date <= weekEnd).reduce((sum, purchase) => sum + purchase.totalAmount, 0) +
            saleReturns.filter((entry) => entry.date >= weekStart && entry.date <= weekEnd).reduce((sum, entry) => sum + entry.totalAmount, 0),
        };
      });
    }

    return Array.from({ length: 12 }, (_, index) => {
      const month = subMonths(today, 11 - index);
      const start = startOfMonth(month).getTime();
      const end = endOfMonth(month).getTime();
      return {
        label: format(month, 'MMM'),
        moneyIn:
          sales.filter((sale) => sale.date >= start && sale.date <= end).reduce((sum, sale) => sum + sale.totalAmount, 0) +
          paymentIns.filter((entry) => entry.date >= start && entry.date <= end).reduce((sum, entry) => sum + entry.amount, 0) +
          purchaseReturns.filter((entry) => entry.date >= start && entry.date <= end).reduce((sum, entry) => sum + entry.totalAmount, 0),
        moneyOut:
          expenses.filter((expense) => expense.date >= start && expense.date <= end).reduce((sum, expense) => sum + expense.amount, 0) +
          purchases.filter((purchase) => purchase.date >= start && purchase.date <= end).reduce((sum, purchase) => sum + purchase.totalAmount, 0) +
          saleReturns.filter((entry) => entry.date >= start && entry.date <= end).reduce((sum, entry) => sum + entry.totalAmount, 0),
      };
    });
  }, [cashflowRange, expenses, paymentIns, purchaseReturns, purchases, saleReturns, sales, today]);

  const totalMoneyIn = cashflowData.reduce((sum, item) => sum + item.moneyIn, 0);
  const totalMoneyOut = cashflowData.reduce((sum, item) => sum + item.moneyOut, 0);
  const todaySession = useMemo(
    () => cashSessions.find((session) => session.openedAt >= todayStart && session.openedAt <= todayEnd && session.status === 'open') || null,
    [cashSessions, todayEnd, todayStart],
  );

  const openCashSession = async () => {
    if (!business?.id || !can('sales.manage')) {
      showToast('You do not have permission to open the day.', 'error');
      return;
    }
    if (todaySession) {
      showToast('A cash session is already open for today.', 'info');
      return;
    }

    const openingCashValue = await requestPrompt('Opening cash', 'Enter opening cash amount');
    if (!openingCashValue) return;
    const openingCash = Number(openingCashValue);
    if (Number.isNaN(openingCash) || openingCash < 0) {
      showToast('Opening cash must be a valid amount.', 'error');
      return;
    }
    const openingNote = await requestPrompt('Opening note', 'Optional note', '');
    const now = Date.now();
    const sessionId = await db.cashSessions.add({
      businessId: business.id,
      openedByName: business.ownerName || 'Muhenga User',
      openingCash,
      openingNote: openingNote || '',
      openedAt: now,
      status: 'open',
      updatedAt: now,
    });
    await logAudit({
      businessId: business.id,
      module: 'cash-session',
      action: 'open-day',
      entityType: 'cash-session',
      entityId: Number(sessionId),
      summary: `Opened day with ${openingCash}`,
      metadata: { openingCash, openingNote },
      role: currentRole,
    });
    scheduleSyncToCloud();
    showToast('Day opened successfully.', 'success');
  };

  const closeCashSession = async () => {
    if (!business?.id || !todaySession || !can('sales.manage')) {
      showToast('No open cash session found for today.', 'error');
      return;
    }
    const actualCashValue = await requestPrompt('Closing cash', 'Enter actual cash counted');
    if (!actualCashValue) return;
    const closingCashActual = Number(actualCashValue);
    if (Number.isNaN(closingCashActual) || closingCashActual < 0) {
      showToast('Closing cash must be a valid amount.', 'error');
      return;
    }
    const closingNote = await requestPrompt('Closing note', 'Optional closing note', '');
    const expectedCash = todaySession.openingCash + dailyClosing.netCashMovement;
    const variance = closingCashActual - expectedCash;
    const now = Date.now();
    await db.cashSessions.update(todaySession.id!, {
      closingCashActual,
      closingCashExpected: expectedCash,
      variance,
      closingNote: closingNote || '',
      closedAt: now,
      closedByName: business.ownerName || 'Muhenga User',
      status: 'closed',
      updatedAt: now,
    });
    await logAudit({
      businessId: business.id,
      module: 'cash-session',
      action: 'close-day',
      entityType: 'cash-session',
      entityId: todaySession.id,
      summary: `Closed day with variance ${variance}`,
      metadata: { expectedCash, closingCashActual, variance, closingNote },
      role: currentRole,
    });
    scheduleSyncToCloud();
    showToast('Day closed successfully.', variance === 0 ? 'success' : 'info');
  };

  const stats = [
    { label: 'To Receive', value: debtsToReceive, icon: ArrowDownCircle, accent: 'text-teal-700', bg: 'bg-teal-50', border: 'border-teal-200', action: () => setActiveTab('contacts') },
    { label: 'To Give', value: debtsToPay, icon: ArrowUpCircle, accent: 'text-rose-700', bg: 'bg-rose-50', border: 'border-rose-200', action: () => setActiveTab('contacts') },
    { label: 'Sales (Month)', value: monthSalesTotal, icon: ReceiptText, accent: 'text-slate-900', bg: 'bg-white', border: 'border-slate-200', action: () => setActiveTab('sales-insights') },
    { label: 'Purchase (Month)', value: monthPurchasesTotal, icon: ShoppingCart, accent: 'text-slate-900', bg: 'bg-white', border: 'border-slate-200', action: () => setActiveTab('purchase-insights') },
    { label: 'Expense (Month)', value: monthExpensesTotal, icon: CreditCard, accent: 'text-slate-900', bg: 'bg-white', border: 'border-slate-200', action: () => setActiveTab('expense-insights') },
    { label: 'Stock Value', value: monthMetrics.stockValue, icon: BarChart3, accent: 'text-slate-900', bg: 'bg-white', border: 'border-slate-200' },
  ];

  const exploreCards = [
    { label: 'Quick Entry', icon: PlusSquare, action: () => setActiveTab('sales') },
    { label: 'Quick POS', icon: ReceiptText, action: () => setActiveTab('sales') },
    { label: 'View Reports', icon: BarChart3, action: () => setActiveTab('reports') },
  ];

  const shortcuts = [
    { label: 'Add Party', icon: Users, action: () => setActiveTab('contacts') },
    { label: 'Sales Invoice', icon: ReceiptText, action: () => setActiveTab('sales') },
    { label: 'Payment In', icon: ArrowDownCircle, action: () => setActiveTab('sales') },
    { label: 'Payment Out', icon: ArrowUpCircle, action: () => setActiveTab('expenses') },
    { label: 'Purchase', icon: ShoppingCart, action: () => setActiveTab('purchases') },
    { label: 'Add Item', icon: Package, action: () => setActiveTab('inventory') },
    { label: 'Expense', icon: CreditCard, action: () => setActiveTab('expenses') },
  ];

  const hasDashboardData =
    sales.length > 0 ||
    expenses.length > 0 ||
    purchases.length > 0 ||
    paymentIns.length > 0 ||
    allProducts.length > 0 ||
    customers.length > 0 ||
    suppliers.length > 0;

  if (isDashboardLoading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 gap-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="card rounded-[22px] p-4">
              <div className="skeleton h-7 w-24"></div>
              <div className="mt-3 skeleton h-5 w-32"></div>
            </div>
          ))}
        </div>
        <div className="card">
          <div className="skeleton h-6 w-40"></div>
          <div className="mt-5 grid grid-cols-3 gap-3">
            {Array.from({ length: 3 }).map((_, index) => (
              <div key={index} className="rounded-[22px] border border-slate-100 p-4">
                <div className="skeleton mx-auto h-12 w-12 rounded-2xl"></div>
                <div className="mx-auto mt-4 skeleton h-4 w-20"></div>
              </div>
            ))}
          </div>
        </div>
        <div className="card">
          <div className="skeleton h-6 w-48"></div>
          <div className="mt-5 skeleton h-64 w-full"></div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {!hasDashboardData && (
        <section className="card overflow-hidden rounded-[30px] border border-teal-100 bg-[linear-gradient(135deg,rgba(20,184,166,0.10),rgba(255,255,255,0.95))]">
          <p className="text-[10px] font-black uppercase tracking-[0.24em] text-teal-700">Start Your Business Workspace</p>
          <h3 className="mt-3 text-3xl font-black tracking-tight text-slate-900">Your dashboard is ready. Add your first records to bring it to life.</h3>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600">
            Begin with inventory, create your first sale, or register customers and suppliers. Reports and cash flow will update automatically.
          </p>
          <div className="mt-6 grid gap-3 md:grid-cols-3">
            <button type="button" onClick={() => setActiveTab('inventory')} className="rounded-[22px] bg-slate-900 px-5 py-4 text-left text-white shadow-[0_14px_30px_rgba(15,23,42,0.18)]">
              <p className="text-sm font-black">Add Inventory</p>
              <p className="mt-1 text-xs text-slate-300">Create products, prices, barcode, and opening stock.</p>
            </button>
            <button type="button" onClick={() => setActiveTab('sales')} className="rounded-[22px] border border-slate-200 bg-white px-5 py-4 text-left">
              <p className="text-sm font-black text-slate-900">Open POS</p>
              <p className="mt-1 text-xs text-slate-500">Record your first sale and start daily cash flow.</p>
            </button>
            <button type="button" onClick={() => setActiveTab('contacts')} className="rounded-[22px] border border-slate-200 bg-white px-5 py-4 text-left">
              <p className="text-sm font-black text-slate-900">Add Parties</p>
              <p className="mt-1 text-xs text-slate-500">Register customers and suppliers for balance tracking.</p>
            </button>
          </div>
        </section>
      )}

      <div className="grid grid-cols-2 gap-3">
        {stats.map((stat) => (
          <button
            key={stat.label}
            type="button"
            onClick={stat.action}
            className={`card rounded-[22px] border p-4 text-left shadow-[0_6px_22px_rgba(15,23,42,0.05)] ${stat.bg} ${stat.border}`}
          >
            <div className="flex items-start justify-between">
              <div>
                <p className={`text-2xl font-black tracking-tight ${stat.accent}`}>{formatCurrency(stat.value)}</p>
                <p className="mt-1 text-sm text-slate-600">{stat.label}</p>
              </div>
              <stat.icon className={`mt-1 h-4 w-4 ${stat.accent}`} />
            </div>
          </button>
        ))}
      </div>

      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-[12px] font-black tracking-tight text-slate-900">Explore App</h3>
        </div>
        <div className="grid grid-cols-3 gap-3">
          {exploreCards.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={item.action}
              className="card rounded-[22px] p-4 text-center shadow-[0_8px_24px_rgba(15,23,42,0.04)]"
            >
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-50 text-teal-600">
                <item.icon className="h-6 w-6" />
              </div>
              <p className="mt-4 text-sm font-bold text-slate-800">{item.label}</p>
            </button>
          ))}
        </div>
      </section>

      {showGuide && (
        <section className="card rounded-[24px] p-5 shadow-[0_10px_30px_rgba(15,23,42,0.05)]">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-500">
                <BookOpen className="h-6 w-6" />
              </div>
              <div>
                <h4 className="text-lg font-black text-slate-900">How to use the app?</h4>
                <p className="mt-1 text-sm text-slate-500">To manage & grow your business better.</p>
              </div>
            </div>
            <button type="button" onClick={() => setShowGuide(false)} className="text-slate-400 transition hover:text-slate-600">
              &times;
            </button>
          </div>
        </section>
      )}

      <section className="card rounded-[24px] border border-slate-200 bg-white p-5 shadow-[0_10px_30px_rgba(15,23,42,0.05)]">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">Daily Closing Summary</p>
            <h3 className="mt-2 text-3xl font-black text-slate-900">{formatCurrency(dailyClosing.netCashMovement)}</h3>
            <p className="mt-1 text-sm text-slate-500">Net cash movement for today</p>
          </div>
          <div className="flex flex-col gap-2">
            {!todaySession ? (
              <button
                type="button"
                onClick={() => void openCashSession()}
                className="rounded-full border border-emerald-200 bg-emerald-50 px-4 py-2 text-[10px] font-black uppercase tracking-[0.18em] text-emerald-700"
              >
                Open Day
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void closeCashSession()}
                className="rounded-full border border-amber-200 bg-amber-50 px-4 py-2 text-[10px] font-black uppercase tracking-[0.18em] text-amber-700"
              >
                Close Day
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveTab('reports')}
              className="rounded-full border border-slate-200 bg-slate-50 px-4 py-2 text-[10px] font-black uppercase tracking-[0.18em] text-slate-600"
            >
              Open Reports
            </button>
          </div>
        </div>
        <div className="mt-4 grid gap-3 md:grid-cols-4">
          <div className="rounded-2xl bg-slate-50 px-4 py-4">
            <p className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-500">Session Status</p>
            <p className="mt-2 text-xl font-black text-slate-900">{todaySession ? 'Open' : 'Not Opened'}</p>
          </div>
          <div className="rounded-2xl bg-slate-50 px-4 py-4">
            <p className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-500">Opening Cash</p>
            <p className="mt-2 text-xl font-black text-slate-900">{formatCurrency(todaySession?.openingCash || 0)}</p>
          </div>
          <div className="rounded-2xl bg-slate-50 px-4 py-4">
            <p className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-500">Expected Cash</p>
            <p className="mt-2 text-xl font-black text-slate-900">{formatCurrency((todaySession?.openingCash || 0) + dailyClosing.netCashMovement)}</p>
          </div>
          <div className="rounded-2xl bg-slate-50 px-4 py-4">
            <p className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-500">Variance</p>
            <p className="mt-2 text-xl font-black text-slate-900">{formatCurrency(todaySession?.variance || 0)}</p>
          </div>
        </div>
        <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-2xl bg-teal-50 px-4 py-4">
            <p className="text-[10px] font-black uppercase tracking-[0.18em] text-teal-600">Cash Sales</p>
            <p className="mt-2 text-xl font-black text-slate-900">{formatCurrency(dailyClosing.cashSales)}</p>
          </div>
          <div className="rounded-2xl bg-emerald-50 px-4 py-4">
            <p className="text-[10px] font-black uppercase tracking-[0.18em] text-emerald-600">Payment In</p>
            <p className="mt-2 text-xl font-black text-slate-900">{formatCurrency(dailyClosing.paymentIn)}</p>
          </div>
          <div className="rounded-2xl bg-rose-50 px-4 py-4">
            <p className="text-[10px] font-black uppercase tracking-[0.18em] text-rose-600">Expenses</p>
            <p className="mt-2 text-xl font-black text-slate-900">{formatCurrency(dailyClosing.expenses)}</p>
          </div>
          <div className="rounded-2xl bg-blue-50 px-4 py-4">
            <p className="text-[10px] font-black uppercase tracking-[0.18em] text-blue-600">Purchases</p>
            <p className="mt-2 text-xl font-black text-slate-900">{formatCurrency(dailyClosing.purchases)}</p>
          </div>
        </div>
        <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-2xl bg-amber-50 px-4 py-4">
            <p className="text-[10px] font-black uppercase tracking-[0.18em] text-amber-600">Sales Returns</p>
            <p className="mt-2 text-xl font-black text-slate-900">{formatCurrency(dailyClosing.salesReturns)}</p>
          </div>
          <div className="rounded-2xl bg-cyan-50 px-4 py-4">
            <p className="text-[10px] font-black uppercase tracking-[0.18em] text-cyan-700">Purchase Returns</p>
            <p className="mt-2 text-xl font-black text-slate-900">{formatCurrency(dailyClosing.purchaseReturns)}</p>
          </div>
          <div className="rounded-2xl bg-slate-50 px-4 py-4">
            <p className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-500">Gross Cash In</p>
            <p className="mt-2 text-xl font-black text-slate-900">{formatCurrency(dailyClosing.grossCashIn)}</p>
          </div>
          <div className="rounded-2xl bg-slate-50 px-4 py-4">
            <p className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-500">Gross Cash Out</p>
            <p className="mt-2 text-xl font-black text-slate-900">{formatCurrency(dailyClosing.grossCashOut)}</p>
          </div>
        </div>
      </section>

      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-[12px] font-black tracking-tight text-slate-900">Shortcuts</h3>
          <button type="button" className="text-sm font-bold text-teal-600">
            Edit Menu
          </button>
        </div>
        <div className="card rounded-[24px] p-4">
          <div className="grid grid-cols-4 gap-x-3 gap-y-6">
            {shortcuts.map((item) => (
              <button key={item.label} type="button" onClick={item.action} className="flex flex-col items-center text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-teal-50 text-teal-600">
                  <item.icon className="h-5 w-5" />
                </div>
                <span className="mt-2 text-xs font-medium text-slate-700">{item.label}</span>
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="card rounded-[24px]">
        <div className="mb-6 flex items-center justify-between">
          <h3 className="text-[12px] font-black tracking-tight text-slate-900">
            Cashflow <span className="font-medium text-slate-400">({cashflowRange === 'monthly' ? 'Last 12 Months' : cashflowRange === 'weekly' ? 'Last 8 Weeks' : 'Last 7 Days'})</span>
          </h3>
          <select
            value={cashflowRange}
            onChange={(e) => setCashflowRange(e.target.value as 'daily' | 'weekly' | 'monthly')}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-500"
          >
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
            <option value="monthly">Monthly</option>
          </select>
        </div>
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={cashflowData}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
              <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: '#94a3b8', fontSize: 10, fontWeight: 700 }} dy={10} />
              <YAxis hide />
              <Tooltip
                cursor={{ fill: '#f8fafc' }}
                contentStyle={{ borderRadius: '12px', border: '1px solid #e2e8f0', boxShadow: '0 4px 6px -1px rgba(0,0,0,0.05)' }}
              />
              <Bar dataKey="moneyIn" fill="#2ec4a6" radius={[8, 8, 8, 8]} barSize={16} />
              <Bar dataKey="moneyOut" fill="#ef476f" radius={[8, 8, 8, 8]} barSize={16} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-4">
          <div className="rounded-2xl bg-teal-50 px-4 py-3">
            <div className="flex items-center gap-2 text-teal-600">
              <span className="h-3 w-3 rounded-full bg-teal-500"></span>
              <span className="text-sm font-medium">Total Money In</span>
            </div>
            <p className="mt-2 text-2xl font-black text-teal-700">{formatCurrency(totalMoneyIn)}</p>
          </div>
          <div className="rounded-2xl bg-rose-50 px-4 py-3">
            <div className="flex items-center gap-2 text-rose-600">
              <span className="h-3 w-3 rounded-full bg-rose-500"></span>
              <span className="text-sm font-medium">Total Money Out</span>
            </div>
            <p className="mt-2 text-2xl font-black text-rose-700">{formatCurrency(totalMoneyOut)}</p>
          </div>
        </div>
      </section>
    </div>
  );
};
