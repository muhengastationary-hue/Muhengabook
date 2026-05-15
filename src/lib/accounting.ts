import {
  endOfMonth,
  endOfWeek,
  endOfYear,
  format,
  isWithinInterval,
  startOfDay,
  startOfMonth,
  startOfWeek,
  startOfYear,
  subDays,
  subMonths,
  subWeeks,
} from 'date-fns';
import { Customer, Expense, PaymentIn, Product, Purchase, PurchaseReturn, Sale, SaleReturn, Supplier } from '../db';

export type ReportPreset =
  | 'today'
  | 'yesterday'
  | 'thisWeek'
  | 'lastWeek'
  | 'thisMonth'
  | 'lastMonth'
  | 'last3Months'
  | 'last6Months'
  | 'thisYear'
  | 'custom';

export interface DateRange {
  start: number;
  end: number;
  label: string;
}

export interface ProductProfitRow {
  productId: number;
  name: string;
  quantitySold: number;
  revenue: number;
  estimatedCost: number;
  grossProfit: number;
}

export interface BusinessMetrics {
  range: DateRange;
  totalSales: number;
  totalPurchases: number;
  totalExpenses: number;
  totalPaymentIn: number;
  totalSalesReturns: number;
  totalPurchaseReturns: number;
  cashSales: number;
  creditSales: number;
  costOfGoodsSold: number;
  grossProfit: number;
  netProfit: number;
  stockValue: number;
  customerBalance: number;
  supplierBalance: number;
  dailyClosingTotal: number;
  salesCount: number;
  purchaseCount: number;
  expenseCount: number;
  paymentInCount: number;
  topProducts: ProductProfitRow[];
}

export interface DailyClosingSummary {
  label: string;
  cashSales: number;
  creditSales: number;
  paymentIn: number;
  expenses: number;
  purchases: number;
  salesReturns: number;
  purchaseReturns: number;
  grossCashIn: number;
  grossCashOut: number;
  netCashMovement: number;
}

const toMs = (date: Date) => date.getTime();

export const getDateRangeFromPreset = (
  preset: ReportPreset,
  custom?: { start: number; end: number },
  now = new Date(),
): DateRange => {
  switch (preset) {
    case 'today': {
      const start = startOfDay(now);
      return { start: toMs(start), end: Date.now(), label: 'Today' };
    }
    case 'yesterday': {
      const day = subDays(now, 1);
      const start = startOfDay(day);
      const end = new Date(start);
      end.setHours(23, 59, 59, 999);
      return { start: toMs(start), end: toMs(end), label: 'Yesterday' };
    }
    case 'thisWeek': {
      const start = startOfWeek(now, { weekStartsOn: 1 });
      return { start: toMs(start), end: Date.now(), label: 'This Week' };
    }
    case 'lastWeek': {
      const week = subWeeks(now, 1);
      const start = startOfWeek(week, { weekStartsOn: 1 });
      const end = endOfWeek(week, { weekStartsOn: 1 });
      return { start: toMs(start), end: toMs(end), label: 'Last Week' };
    }
    case 'thisMonth': {
      const start = startOfMonth(now);
      return { start: toMs(start), end: Date.now(), label: 'This Month' };
    }
    case 'lastMonth': {
      const month = subMonths(now, 1);
      const start = startOfMonth(month);
      const end = endOfMonth(month);
      return { start: toMs(start), end: toMs(end), label: 'Last Month' };
    }
    case 'last3Months': {
      const start = startOfMonth(subMonths(now, 2));
      return { start: toMs(start), end: Date.now(), label: 'Last 3 Months' };
    }
    case 'last6Months': {
      const start = startOfMonth(subMonths(now, 5));
      return { start: toMs(start), end: Date.now(), label: 'Last 6 Months' };
    }
    case 'thisYear': {
      const start = startOfYear(now);
      const end = endOfYear(now);
      return { start: toMs(start), end: toMs(end), label: 'This Year' };
    }
    case 'custom':
    default:
      return {
        start: custom?.start ?? toMs(startOfMonth(now)),
        end: custom?.end ?? Date.now(),
        label: 'Custom Range',
      };
  }
};

const inRange = (timestamp: number, range: DateRange) =>
  isWithinInterval(new Date(timestamp), {
    start: new Date(range.start),
    end: new Date(range.end),
  });

export const calculateBusinessMetrics = ({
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
}: {
  sales: Sale[];
  purchases: Purchase[];
  saleReturns: SaleReturn[];
  purchaseReturns: PurchaseReturn[];
  expenses: Expense[];
  paymentIns: PaymentIn[];
  products: Product[];
  customers: Customer[];
  suppliers: Supplier[];
  range: DateRange;
}): BusinessMetrics => {
  const rangedSales = sales.filter((entry) => inRange(entry.date, range));
  const rangedPurchases = purchases.filter((entry) => inRange(entry.date, range));
  const rangedSaleReturns = saleReturns.filter((entry) => inRange(entry.date, range));
  const rangedPurchaseReturns = purchaseReturns.filter((entry) => inRange(entry.date, range));
  const rangedExpenses = expenses.filter((entry) => inRange(entry.date, range));
  const rangedPaymentIns = paymentIns.filter((entry) => inRange(entry.date, range));

  const productMap = new Map(products.map((product) => [product.id ?? -1, product]));
  const saleMap = new Map(sales.map((sale) => [sale.id ?? -1, sale]));
  const productProfit = new Map<number, ProductProfitRow>();

  let costOfGoodsSold = 0;
  for (const sale of rangedSales) {
    for (const item of sale.items) {
      const product = productMap.get(item.productId);
      const estimatedCost = (item.unitCost ?? product?.buyingPrice ?? 0) * item.quantity;
      costOfGoodsSold += estimatedCost;

      const existing = productProfit.get(item.productId) ?? {
        productId: item.productId,
        name: item.name,
        quantitySold: 0,
        revenue: 0,
        estimatedCost: 0,
        grossProfit: 0,
      };

      existing.quantitySold += item.quantity;
      existing.revenue += item.price * item.quantity;
      existing.estimatedCost += estimatedCost;
      existing.grossProfit = existing.revenue - existing.estimatedCost;
      productProfit.set(item.productId, existing);
    }
  }

  for (const saleReturn of rangedSaleReturns) {
    for (const item of saleReturn.items || []) {
      const estimatedCost = (item.unitCost ?? productMap.get(item.productId)?.buyingPrice ?? 0) * item.quantity;
      costOfGoodsSold -= estimatedCost;

      const existing = productProfit.get(item.productId);
      if (!existing) continue;

      existing.quantitySold = Math.max(0, existing.quantitySold - item.quantity);
      existing.revenue = Math.max(0, existing.revenue - item.price * item.quantity);
      existing.estimatedCost = Math.max(0, existing.estimatedCost - estimatedCost);
      existing.grossProfit = existing.revenue - existing.estimatedCost;
      productProfit.set(item.productId, existing);
    }
  }

  costOfGoodsSold = Math.max(0, costOfGoodsSold);

  const grossSales = rangedSales.reduce((sum, sale) => sum + sale.totalAmount, 0);
  const grossPurchases = rangedPurchases.reduce((sum, entry) => sum + entry.totalAmount, 0);
  const totalSalesReturns = rangedSaleReturns.reduce((sum, entry) => sum + entry.totalAmount, 0);
  const totalPurchaseReturns = rangedPurchaseReturns.reduce((sum, entry) => sum + entry.totalAmount, 0);
  const totalSales = Math.max(0, grossSales - totalSalesReturns);
  const totalPurchases = Math.max(0, grossPurchases - totalPurchaseReturns);
  const totalExpenses = rangedExpenses.reduce((sum, entry) => sum + entry.amount, 0);
  const totalPaymentIn = rangedPaymentIns.reduce((sum, entry) => sum + entry.amount, 0);
  const cashSalesReturns = rangedSaleReturns.reduce((sum, entry) => {
    const originalSale = saleMap.get(entry.originalSaleId);
    return originalSale?.paymentType === 'cash' ? sum + entry.totalAmount : sum;
  }, 0);
  const creditSalesReturns = rangedSaleReturns.reduce((sum, entry) => {
    const originalSale = saleMap.get(entry.originalSaleId);
    return originalSale?.paymentType === 'credit' ? sum + entry.totalAmount : sum;
  }, 0);
  const cashSales = Math.max(
    0,
    rangedSales.filter((sale) => sale.paymentType === 'cash').reduce((sum, sale) => sum + sale.totalAmount, 0) - cashSalesReturns,
  );
  const creditSales = Math.max(
    0,
    rangedSales.filter((sale) => sale.paymentType === 'credit').reduce((sum, sale) => sum + sale.totalAmount, 0) - creditSalesReturns,
  );

  const stockValue = products.reduce((sum, product) => sum + product.stockQuantity * product.buyingPrice, 0);
  const customerBalance = customers.reduce((sum, customer) => sum + Math.max(0, customer.balance), 0);
  const supplierBalance = suppliers.reduce((sum, supplier) => sum + Math.max(0, supplier.balance), 0);
  const grossProfit = totalSales - costOfGoodsSold;
  const netProfit = grossProfit - totalExpenses;
  const dailyClosingTotal = cashSales + totalPaymentIn - totalExpenses;

  return {
    range,
    totalSales,
    totalPurchases,
    totalExpenses,
    totalPaymentIn,
    totalSalesReturns,
    totalPurchaseReturns,
    cashSales,
    creditSales,
    costOfGoodsSold,
    grossProfit,
    netProfit,
    stockValue,
    customerBalance,
    supplierBalance,
    dailyClosingTotal,
    salesCount: rangedSales.length,
    purchaseCount: rangedPurchases.length,
    expenseCount: rangedExpenses.length,
    paymentInCount: rangedPaymentIns.length,
    topProducts: Array.from(productProfit.values())
      .filter((item) => item.quantitySold > 0 || item.revenue > 0)
      .sort((a, b) => b.quantitySold - a.quantitySold)
      .slice(0, 5),
  };
};

export const buildPeriodSeries = ({
  sales,
  purchases,
  saleReturns,
  purchaseReturns,
  expenses,
  paymentIns,
  months = 6,
}: {
  sales: Sale[];
  purchases: Purchase[];
  saleReturns: SaleReturn[];
  purchaseReturns: PurchaseReturn[];
  expenses: Expense[];
  paymentIns: PaymentIn[];
  months?: number;
}) => {
  const now = new Date();
  return Array.from({ length: months }, (_, index) => {
    const date = subMonths(now, months - 1 - index);
    const start = startOfMonth(date);
    const end = endOfMonth(date);
    const label = format(date, 'MMM');
    const range: DateRange = { start: toMs(start), end: toMs(end), label };
    const metrics = calculateBusinessMetrics({
      sales,
      purchases,
      saleReturns,
      purchaseReturns,
      expenses,
      paymentIns,
      products: [],
      customers: [],
      suppliers: [],
      range,
    });

    return {
      label,
      sales: metrics.totalSales,
      purchases: metrics.totalPurchases,
      expenses: metrics.totalExpenses,
      netProfit: metrics.netProfit,
      cashflow: metrics.totalSales + metrics.totalPaymentIn - metrics.totalPurchases - metrics.totalExpenses,
    };
  });
};

export const calculateDailyClosingSummary = ({
  sales,
  expenses,
  purchases,
  paymentIns,
  saleReturns,
  purchaseReturns,
  range,
}: {
  sales: Sale[];
  expenses: Expense[];
  purchases: Purchase[];
  paymentIns: PaymentIn[];
  saleReturns: SaleReturn[];
  purchaseReturns: PurchaseReturn[];
  range: DateRange;
}): DailyClosingSummary => {
  const rangedSales = sales.filter((entry) => inRange(entry.date, range));
  const rangedExpenses = expenses.filter((entry) => inRange(entry.date, range));
  const rangedPurchases = purchases.filter((entry) => inRange(entry.date, range));
  const rangedPaymentIns = paymentIns.filter((entry) => inRange(entry.date, range));
  const rangedSaleReturns = saleReturns.filter((entry) => inRange(entry.date, range));
  const rangedPurchaseReturns = purchaseReturns.filter((entry) => inRange(entry.date, range));

  const cashSales = rangedSales
    .filter((sale) => sale.paymentType === 'cash')
    .reduce((sum, sale) => sum + sale.totalAmount, 0);
  const creditSales = rangedSales
    .filter((sale) => sale.paymentType === 'credit')
    .reduce((sum, sale) => sum + sale.totalAmount, 0);
  const paymentInTotal = rangedPaymentIns.reduce((sum, entry) => sum + entry.amount, 0);
  const expensesTotal = rangedExpenses.reduce((sum, entry) => sum + entry.amount, 0);
  const purchasesTotal = rangedPurchases.reduce((sum, entry) => sum + entry.totalAmount, 0);
  const salesReturnsTotal = rangedSaleReturns.reduce((sum, entry) => sum + entry.totalAmount, 0);
  const purchaseReturnsTotal = rangedPurchaseReturns.reduce((sum, entry) => sum + entry.totalAmount, 0);
  const grossCashIn = cashSales + paymentInTotal + purchaseReturnsTotal;
  const grossCashOut = expensesTotal + purchasesTotal + salesReturnsTotal;

  return {
    label: range.label,
    cashSales,
    creditSales,
    paymentIn: paymentInTotal,
    expenses: expensesTotal,
    purchases: purchasesTotal,
    salesReturns: salesReturnsTotal,
    purchaseReturns: purchaseReturnsTotal,
    grossCashIn,
    grossCashOut,
    netCashMovement: grossCashIn - grossCashOut,
  };
};
