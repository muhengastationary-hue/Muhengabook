import React, { useMemo, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { useApp } from '../context/AppContext';
import { formatCurrency } from '../lib/utils';
import { BarChart, Bar, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  eachMonthOfInterval,
  endOfDay,
  endOfMonth,
  endOfQuarter,
  endOfWeek,
  format,
  isWithinInterval,
  startOfDay,
  startOfMonth,
  startOfQuarter,
  startOfWeek,
  subDays,
  subMonths,
  subWeeks,
  subYears,
} from 'date-fns';

type InsightKind = 'sales' | 'expenses' | 'purchase';
type InsightRange = 'daily' | 'weekly' | 'monthly' | 'quarterly';

interface InsightsProps {
  kind: InsightKind;
  onBack: () => void;
}

const INSIGHT_META: Record<InsightKind, { title: string; accent: string; valueKey: string }> = {
  sales: { title: 'Sales Insights', accent: '#2ec4a6', valueKey: 'Sales' },
  expenses: { title: 'Expense Insights', accent: '#ef476f', valueKey: 'Expense' },
  purchase: { title: 'Purchase Insights', accent: '#1d9bf0', valueKey: 'Purchase' },
};

export const Insights: React.FC<InsightsProps> = ({ kind, onBack }) => {
  const { business } = useApp();
  const [range, setRange] = useState<InsightRange>('monthly');
  const sales = useLiveQuery(() => db.sales.where('businessId').equals(business?.id ?? -1).toArray(), [business?.id]) || [];
  const expenses = useLiveQuery(() => db.expenses.where('businessId').equals(business?.id ?? -1).toArray(), [business?.id]) || [];
  const purchases = useLiveQuery(() => db.purchases.where('businessId').equals(business?.id ?? -1).toArray(), [business?.id]) || [];

  const meta = INSIGHT_META[kind];
  const now = new Date();

  const chartData = useMemo(() => {
    const getValueForInterval = (start: Date, end: Date) => {
      if (kind === 'sales') {
        return sales
          .filter((sale) => isWithinInterval(new Date(sale.date), { start, end }))
          .reduce((sum, sale) => sum + sale.totalAmount, 0);
      }

      if (kind === 'expenses') {
        return expenses
          .filter((expense) => isWithinInterval(new Date(expense.date), { start, end }))
          .reduce((sum, expense) => sum + expense.amount, 0);
      }

      return purchases
        .filter((purchase) => isWithinInterval(new Date(purchase.date), { start, end }))
        .reduce((sum, purchase) => sum + purchase.totalAmount, 0);
    };

    if (range === 'daily') {
      return Array.from({ length: 7 }, (_, index) => {
        const day = subDays(now, 6 - index);
        const start = startOfDay(day);
        const end = endOfDay(day);
        return {
          label: format(day, 'EEE'),
          value: getValueForInterval(start, end),
        };
      });
    }

    if (range === 'weekly') {
      return Array.from({ length: 8 }, (_, index) => {
        const week = subWeeks(now, 7 - index);
        const start = startOfWeek(week, { weekStartsOn: 1 });
        const end = endOfWeek(week, { weekStartsOn: 1 });
        return {
          label: `W${format(start, 'd')}`,
          value: getValueForInterval(start, end),
        };
      });
    }

    if (range === 'quarterly') {
      return Array.from({ length: 4 }, (_, index) => {
        const quarterDate = subMonths(now, (3 - index) * 3);
        const start = startOfQuarter(quarterDate);
        const end = endOfQuarter(quarterDate);
        return {
          label: `Q${Math.floor(start.getMonth() / 3) + 1}`,
          value: getValueForInterval(start, end),
        };
      });
    }

    return eachMonthOfInterval({ start: subYears(now, 1), end: now }).map((month) => ({
      label: format(month, 'MMM'),
      value: getValueForInterval(startOfMonth(month), endOfMonth(month)),
    }));
  }, [expenses, kind, now, purchases, range, sales]);

  const total = chartData.reduce((sum, item) => sum + item.value, 0);
  const currentLabel = range === 'monthly' ? `${meta.valueKey} (${format(now, 'MMM')})` : `${meta.valueKey} (${range})`;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <button type="button" onClick={onBack} className="rounded-full p-2 text-slate-700 transition hover:bg-slate-100">
          <ArrowLeft className="h-5 w-5" />
        </button>
        <h2 className="text-2xl font-black tracking-tight text-slate-900">{meta.title}</h2>
      </div>

      <div className="flex gap-2 overflow-x-auto rounded-2xl bg-slate-100 p-1">
        {(['daily', 'weekly', 'monthly', 'quarterly'] as InsightRange[]).map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => setRange(item)}
            className={`rounded-xl px-4 py-2 text-sm font-bold capitalize transition ${
              range === item ? 'text-white shadow-sm' : 'text-slate-700'
            }`}
            style={{ backgroundColor: range === item ? meta.accent : 'transparent' }}
          >
            {item}
          </button>
        ))}
      </div>

      <section className="card rounded-[24px] p-5">
        <p className="text-sm text-slate-400">{currentLabel}</p>
        <h3 className="mt-1 text-4xl font-black tracking-tight text-slate-900">{formatCurrency(total)}</h3>
        <div className="mt-6 h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData}>
              <CartesianGrid strokeDasharray="4 4" vertical={false} stroke="#e2e8f0" />
              <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: '#94a3b8', fontSize: 11 }} />
              <YAxis axisLine={false} tickLine={false} tick={{ fill: '#94a3b8', fontSize: 11 }} />
              <Tooltip
                formatter={(value: number) => formatCurrency(value)}
                contentStyle={{ borderRadius: '12px', border: '1px solid #e2e8f0', boxShadow: '0 10px 30px rgba(15,23,42,0.08)' }}
              />
              <Bar dataKey="value" fill={meta.accent} radius={[10, 10, 0, 0]} barSize={18} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>
    </div>
  );
};
