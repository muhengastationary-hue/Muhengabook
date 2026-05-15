import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Download, FileSpreadsheet } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import * as XLSX from 'xlsx';
import { db } from '../db';
import { useApp } from '../context/AppContext';
import { buildPeriodSeries, calculateBusinessMetrics, getDateRangeFromPreset, ReportPreset } from '../lib/accounting';
import { formatCurrency } from '../lib/utils';

const presets: Array<{ id: ReportPreset; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: 'thisWeek', label: 'This Week' },
  { id: 'lastWeek', label: 'Last Week' },
  { id: 'thisMonth', label: 'This Month' },
  { id: 'lastMonth', label: 'Last Month' },
  { id: 'last3Months', label: 'Last 3 Months' },
  { id: 'last6Months', label: 'Last 6 Months' },
  { id: 'thisYear', label: 'This Year' },
  { id: 'custom', label: 'Custom' },
];

export const Reports: React.FC = () => {
  const { business, showToast } = useApp();
  const [preset, setPreset] = useState<ReportPreset>('thisMonth');
  const [customStart, setCustomStart] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10));
  const [customEnd, setCustomEnd] = useState(() => new Date().toISOString().slice(0, 10));

  const sales = useLiveQuery(() => db.sales.where('businessId').equals(business?.id ?? -1).toArray(), [business?.id]) || [];
  const expenses = useLiveQuery(() => db.expenses.where('businessId').equals(business?.id ?? -1).toArray(), [business?.id]) || [];
  const purchases = useLiveQuery(() => db.purchases.where('businessId').equals(business?.id ?? -1).toArray(), [business?.id]) || [];
  const saleReturns = useLiveQuery(() => db.saleReturns.where('businessId').equals(business?.id ?? -1).toArray(), [business?.id]) || [];
  const purchaseReturns = useLiveQuery(() => db.purchaseReturns.where('businessId').equals(business?.id ?? -1).toArray(), [business?.id]) || [];
  const products = useLiveQuery(() => db.products.where('businessId').equals(business?.id ?? -1).toArray(), [business?.id]) || [];
  const customers = useLiveQuery(() => db.customers.where('businessId').equals(business?.id ?? -1).toArray(), [business?.id]) || [];
  const suppliers = useLiveQuery(() => db.suppliers.where('businessId').equals(business?.id ?? -1).toArray(), [business?.id]) || [];
  const paymentIns = useLiveQuery(() => db.paymentIns.where('businessId').equals(business?.id ?? -1).toArray(), [business?.id]) || [];

  const range = useMemo(
    () =>
      getDateRangeFromPreset(
        preset,
        preset === 'custom'
          ? {
              start: new Date(`${customStart}T00:00:00`).getTime(),
              end: new Date(`${customEnd}T23:59:59`).getTime(),
            }
          : undefined,
      ),
    [customEnd, customStart, preset],
  );
  const metrics = useMemo(
    () =>
      calculateBusinessMetrics({
        sales,
        purchases,
        saleReturns,
        purchaseReturns,
        expenses,
        paymentIns,
        products,
        customers,
        suppliers,
        range,
      }),
    [customers, expenses, paymentIns, products, purchaseReturns, purchases, range, saleReturns, sales, suppliers],
  );

  const chartData = useMemo(
    () =>
      buildPeriodSeries({
        sales,
        purchases,
        saleReturns,
        purchaseReturns,
        expenses,
        paymentIns,
        months: preset === 'today' || preset === 'yesterday' ? 3 : preset === 'thisYear' ? 12 : 6,
      }),
    [expenses, paymentIns, preset, purchaseReturns, purchases, saleReturns, sales],
  );

  const handleExportExcel = () => {
    const workbook = XLSX.utils.book_new();
    const summarySheet = XLSX.utils.json_to_sheet([
      {
        period: metrics.range.label,
        totalSales: metrics.totalSales,
        totalPurchases: metrics.totalPurchases,
        totalExpenses: metrics.totalExpenses,
        totalSalesReturns: metrics.totalSalesReturns,
        totalPurchaseReturns: metrics.totalPurchaseReturns,
        cashSales: metrics.cashSales,
        creditSales: metrics.creditSales,
        grossProfit: metrics.grossProfit,
        netProfit: metrics.netProfit,
        stockValue: metrics.stockValue,
        customerBalance: metrics.customerBalance,
        supplierBalance: metrics.supplierBalance,
        dailyClosingTotal: metrics.dailyClosingTotal,
      },
    ]);
    const bestSellingSheet = XLSX.utils.json_to_sheet(metrics.topProducts);
    XLSX.utils.book_append_sheet(workbook, summarySheet, 'Summary');
    XLSX.utils.book_append_sheet(workbook, bestSellingSheet, 'Best Selling');
    XLSX.writeFile(workbook, `MuhengaBook_Report_${preset}.xlsx`);
    showToast('Excel report exported successfully.', 'success');
  };

  const handleExportPdf = async () => {
    if (preset === 'custom' && new Date(customStart).getTime() > new Date(customEnd).getTime()) {
      showToast('Custom report range is invalid. End date must be after start date.', 'error');
      return;
    }

    const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([
      import('jspdf'),
      import('jspdf-autotable'),
    ]);

    const doc = new jsPDF();
    const dark = '#0f172a';
    const primary = '#14b8a6';

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(dark);
    doc.setFontSize(16);
    doc.text(business?.name || 'MuhengaBook', 14, 18);
    doc.setTextColor(primary);
    doc.text('Business Report', 196, 18, { align: 'right' });

    doc.setTextColor(dark);
    doc.setFontSize(11);
    doc.setFont('helvetica', 'normal');
    doc.text(`Period: ${metrics.range.label}`, 14, 28);
    doc.text(`Generated: ${new Date().toLocaleString()}`, 14, 34);

    autoTable(doc, {
      startY: 42,
      head: [['Metric', 'Amount']],
      body: [
        ['Total Sales', formatCurrency(metrics.totalSales)],
        ['Total Purchases', formatCurrency(metrics.totalPurchases)],
        ['Total Expenses', formatCurrency(metrics.totalExpenses)],
        ['Sales Returns', formatCurrency(metrics.totalSalesReturns)],
        ['Purchase Returns', formatCurrency(metrics.totalPurchaseReturns)],
        ['Cash Sales', formatCurrency(metrics.cashSales)],
        ['Credit Sales', formatCurrency(metrics.creditSales)],
        ['Gross Profit', formatCurrency(metrics.grossProfit)],
        ['Net Profit', formatCurrency(metrics.netProfit)],
        ['Stock Value', formatCurrency(metrics.stockValue)],
        ['Customer Balance', formatCurrency(metrics.customerBalance)],
        ['Supplier Balance', formatCurrency(metrics.supplierBalance)],
        ['Daily Closing', formatCurrency(metrics.dailyClosingTotal)],
      ],
      theme: 'grid',
      headStyles: { fillColor: primary, textColor: '#ffffff' },
      styles: { textColor: dark, fontSize: 10 },
      margin: { left: 14, right: 14 },
    });

    const tableEndY = (doc as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 42;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text('Best Selling Products', 14, tableEndY + 12);

    autoTable(doc, {
      startY: tableEndY + 18,
      head: [['Product', 'Qty Sold', 'Revenue', 'Profit']],
      body: metrics.topProducts.length
        ? metrics.topProducts.map((product) => [
            product.name,
            String(product.quantitySold),
            formatCurrency(product.revenue),
            formatCurrency(product.grossProfit),
          ])
        : [['No sales data', '-', '-', '-']],
      theme: 'grid',
      headStyles: { fillColor: primary, textColor: '#ffffff' },
      styles: { textColor: dark, fontSize: 10 },
      margin: { left: 14, right: 14 },
    });

    doc.save(`MuhengaBook_Report_${preset}_${Date.now()}.pdf`);
    showToast('PDF report exported successfully.', 'success');
  };

  return (
    <div className="space-y-6 pb-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-black text-secondary">Reports</h2>
          <p className="mt-1 text-sm text-slate-500">{metrics.range.label}</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => void handleExportPdf()} className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm font-bold text-slate-700">
            <span className="inline-flex items-center gap-2"><Download className="h-4 w-4" />Export PDF</span>
          </button>
          <button type="button" onClick={handleExportExcel} className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm font-bold text-slate-700">
            <span className="inline-flex items-center gap-2"><FileSpreadsheet className="h-4 w-4" />Export Excel</span>
          </button>
        </div>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1">
        {presets.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setPreset(item.id)}
            className={`rounded-full px-4 py-2 text-xs font-black uppercase tracking-[0.18em] ${
              preset === item.id ? 'bg-slate-900 text-white' : 'bg-white text-slate-500'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {preset === 'custom' && (
        <div className="grid gap-4 rounded-[24px] border border-slate-200 bg-white p-4 md:grid-cols-2">
          <div>
            <label className="mb-2 block text-[10px] font-black uppercase tracking-[0.18em] text-slate-400">Start Date</label>
            <input
              type="date"
              value={customStart}
              onChange={(event) => setCustomStart(event.target.value)}
              className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 font-semibold text-slate-700"
            />
          </div>
          <div>
            <label className="mb-2 block text-[10px] font-black uppercase tracking-[0.18em] text-slate-400">End Date</label>
            <input
              type="date"
              value={customEnd}
              onChange={(event) => setCustomEnd(event.target.value)}
              className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 font-semibold text-slate-700"
            />
          </div>
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <div className="card rounded-[24px] border border-teal-100 bg-teal-50/70">
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-teal-600">Total Sales</p>
          <p className="mt-2 text-3xl font-black text-slate-900">{formatCurrency(metrics.totalSales)}</p>
        </div>
        <div className="card rounded-[24px] border border-blue-100 bg-blue-50/70">
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-blue-600">Total Purchases</p>
          <p className="mt-2 text-3xl font-black text-slate-900">{formatCurrency(metrics.totalPurchases)}</p>
        </div>
        <div className="card rounded-[24px] border border-rose-100 bg-rose-50/70">
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-rose-600">Total Expenses</p>
          <p className="mt-2 text-3xl font-black text-slate-900">{formatCurrency(metrics.totalExpenses)}</p>
        </div>
        <div className="card rounded-[24px] border border-amber-100 bg-amber-50/70">
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-amber-600">Net Profit</p>
          <p className="mt-2 text-3xl font-black text-slate-900">{formatCurrency(metrics.netProfit)}</p>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <div className="card rounded-[24px]">
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">Cash Sales</p>
          <p className="mt-2 text-2xl font-black text-slate-900">{formatCurrency(metrics.cashSales)}</p>
          <p className="mt-4 text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">Credit Sales</p>
          <p className="mt-2 text-2xl font-black text-slate-900">{formatCurrency(metrics.creditSales)}</p>
        </div>
        <div className="card rounded-[24px]">
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">Customer Balance</p>
          <p className="mt-2 text-2xl font-black text-slate-900">{formatCurrency(metrics.customerBalance)}</p>
          <p className="mt-4 text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">Supplier Balance</p>
          <p className="mt-2 text-2xl font-black text-slate-900">{formatCurrency(metrics.supplierBalance)}</p>
        </div>
        <div className="card rounded-[24px]">
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">Sales Returns</p>
          <p className="mt-2 text-2xl font-black text-slate-900">{formatCurrency(metrics.totalSalesReturns)}</p>
          <p className="mt-4 text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">Purchase Returns</p>
          <p className="mt-2 text-2xl font-black text-slate-900">{formatCurrency(metrics.totalPurchaseReturns)}</p>
        </div>
        <div className="card rounded-[24px]">
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">Stock Value</p>
          <p className="mt-2 text-2xl font-black text-slate-900">{formatCurrency(metrics.stockValue)}</p>
          <p className="mt-4 text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">Daily Closing</p>
          <p className="mt-2 text-2xl font-black text-slate-900">{formatCurrency(metrics.dailyClosingTotal)}</p>
        </div>
      </div>

      <div className="card rounded-[24px]">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-sm font-black text-slate-900">Business Trend</h3>
          <span className="text-xs font-bold text-slate-400">{metrics.range.label}</span>
        </div>
        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
              <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: '#94a3b8', fontSize: 10, fontWeight: 700 }} />
              <YAxis hide />
              <Tooltip formatter={(value: number) => formatCurrency(value)} />
              <Bar dataKey="sales" fill="#14b8a6" radius={[6, 6, 0, 0]} />
              <Bar dataKey="expenses" fill="#f43f5e" radius={[6, 6, 0, 0]} />
              <Bar dataKey="netProfit" fill="#0f172a" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <div className="card rounded-[24px]">
          <h3 className="text-sm font-black text-slate-900">Operational Totals</h3>
          <div className="mt-4 space-y-3">
            <div className="flex items-center justify-between text-sm"><span className="text-slate-500">Sales Count</span><span className="font-bold text-slate-900">{metrics.salesCount}</span></div>
            <div className="flex items-center justify-between text-sm"><span className="text-slate-500">Purchase Count</span><span className="font-bold text-slate-900">{metrics.purchaseCount}</span></div>
            <div className="flex items-center justify-between text-sm"><span className="text-slate-500">Expense Count</span><span className="font-bold text-slate-900">{metrics.expenseCount}</span></div>
            <div className="flex items-center justify-between text-sm"><span className="text-slate-500">Payment In Count</span><span className="font-bold text-slate-900">{metrics.paymentInCount}</span></div>
            <div className="flex items-center justify-between text-sm"><span className="text-slate-500">Gross Profit</span><span className="font-bold text-slate-900">{formatCurrency(metrics.grossProfit)}</span></div>
            <div className="flex items-center justify-between text-sm"><span className="text-slate-500">Cost Of Goods Sold</span><span className="font-bold text-slate-900">{formatCurrency(metrics.costOfGoodsSold)}</span></div>
          </div>
        </div>

        <div className="card rounded-[24px]">
          <h3 className="text-sm font-black text-slate-900">Best Selling Products</h3>
          <div className="mt-4 space-y-3">
            {metrics.topProducts.map((product) => (
              <div key={product.productId} className="flex items-center justify-between rounded-2xl bg-slate-50 px-4 py-3">
                <div>
                  <p className="font-bold text-slate-900">{product.name}</p>
                  <p className="text-xs text-slate-500">{product.quantitySold} sold</p>
                </div>
                <div className="text-right">
                  <p className="font-bold text-slate-900">{formatCurrency(product.revenue)}</p>
                  <p className="text-xs text-teal-600">{formatCurrency(product.grossProfit)} profit</p>
                </div>
              </div>
            ))}
            {metrics.topProducts.length === 0 && (
              <div className="rounded-2xl bg-slate-50 px-4 py-6 text-center text-sm text-slate-400">No sales data for this period.</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
