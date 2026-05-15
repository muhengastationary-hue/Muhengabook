import React, { useMemo, useState } from 'react';
import { Copy, Filter, MessageCircle, Plus, Search, Settings2, Trash2, X } from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { scheduleSyncToCloud } from '../lib/syncService';
import { cn, formatCurrency, formatDate } from '../lib/utils';
import { useApp } from '../context/AppContext';

export const Contacts: React.FC = () => {
  const { business, showToast, requestConfirm } = useApp();
  const [tab, setTab] = useState<'customers' | 'suppliers'>('customers');
  const [isAdding, setIsAdding] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [paymentFilter, setPaymentFilter] = useState<'all' | 'settled' | 'pending'>('all');
  const [formData, setFormData] = useState({ name: '', phone: '', address: '' });
  const [selectedPartyId, setSelectedPartyId] = useState<number | null>(null);

  const customers = useLiveQuery(() => db.customers.where('businessId').equals(business?.id ?? -1).toArray(), [business?.id]) || [];
  const suppliers = useLiveQuery(() => db.suppliers.where('businessId').equals(business?.id ?? -1).toArray(), [business?.id]) || [];
  const sales = useLiveQuery(() => db.sales.where('businessId').equals(business?.id ?? -1).toArray(), [business?.id]) || [];
  const paymentIns = useLiveQuery(() => db.paymentIns.where('businessId').equals(business?.id ?? -1).toArray(), [business?.id]) || [];
  const saleReturns = useLiveQuery(() => db.saleReturns.where('businessId').equals(business?.id ?? -1).toArray(), [business?.id]) || [];
  const purchases = useLiveQuery(() => db.purchases.where('businessId').equals(business?.id ?? -1).toArray(), [business?.id]) || [];
  const purchaseReturns = useLiveQuery(() => db.purchaseReturns.where('businessId').equals(business?.id ?? -1).toArray(), [business?.id]) || [];

  const list = useMemo(() => {
    const source = tab === 'customers' ? customers : suppliers;
    return source.filter((item) => {
      const matchesSearch =
        item.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (item.phone || '').toLowerCase().includes(searchTerm.toLowerCase());
      const matchesPayment =
        paymentFilter === 'all' ||
        (paymentFilter === 'settled' && (item.balance || 0) <= 0) ||
        (paymentFilter === 'pending' && (item.balance || 0) > 0);
      return matchesSearch && matchesPayment;
    });
  }, [customers, paymentFilter, searchTerm, suppliers, tab]);

  const selectedParty = useMemo(() => {
    if (selectedPartyId == null) return null;
    const source = tab === 'customers' ? customers : suppliers;
    return source.find((item) => item.id === selectedPartyId) || null;
  }, [customers, selectedPartyId, suppliers, tab]);

  const statementEntries = useMemo(() => {
    if (!selectedParty) return [];

    if (tab === 'customers') {
      const customerSales = sales
        .filter((sale) => sale.customerId === selectedParty.id)
        .map((sale) => ({
          id: `sale-${sale.id}`,
          date: sale.date,
          label: `Sale #${sale.invoiceNumber ?? sale.id}`,
          type: 'Debit',
          amount: sale.totalAmount,
          note: sale.paymentType === 'credit' ? 'Credit sale' : 'Cash sale',
        }));
      const customerPayments = paymentIns
        .filter((entry) => entry.customerId === selectedParty.id)
        .map((entry) => ({
          id: `payment-${entry.id}`,
          date: entry.date,
          label: entry.title || 'Payment In',
          type: 'Credit',
          amount: entry.amount,
          note: entry.note || 'Customer payment received',
        }));
      const customerReturns = saleReturns
        .filter((entry) => entry.customerId === selectedParty.id)
        .map((entry) => ({
          id: `return-${entry.id}`,
          date: entry.date,
          label: `Sale Return #${entry.invoiceNumber ?? entry.originalSaleId}`,
          type: 'Credit',
          amount: entry.totalAmount,
          note: entry.reason || 'Returned sale',
        }));

      return [...customerSales, ...customerPayments, ...customerReturns].sort((a, b) => b.date - a.date);
    }

    const supplierPurchases = purchases
      .filter((entry) => entry.supplierId === selectedParty.id)
      .map((entry) => ({
        id: `purchase-${entry.id}`,
        date: entry.date,
        label: entry.productName,
        type: 'Debit',
        amount: entry.totalAmount,
        note: entry.note || 'Purchase on credit',
      }));
    const supplierReturnsList = purchaseReturns
      .filter((entry) => entry.supplierId === selectedParty.id)
      .map((entry) => ({
        id: `purchase-return-${entry.id}`,
        date: entry.date,
        label: `Purchase Return - ${entry.productName}`,
        type: 'Credit',
        amount: entry.totalAmount,
        note: entry.reason || 'Returned purchase',
      }));

    return [...supplierPurchases, ...supplierReturnsList].sort((a, b) => b.date - a.date);
  }, [paymentIns, purchases, saleReturns, sales, selectedParty, tab, purchaseReturns]);

  const statementSummary = useMemo(() => {
    const debit = statementEntries
      .filter((entry) => entry.type === 'Debit')
      .reduce((sum, entry) => sum + entry.amount, 0);
    const credit = statementEntries
      .filter((entry) => entry.type === 'Credit')
      .reduce((sum, entry) => sum + entry.amount, 0);
    return { debit, credit };
  }, [statementEntries]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name || !business?.id) return;

    if (tab === 'customers') {
      await db.customers.add({ businessId: business.id, ...formData, balance: 0, updatedAt: Date.now() });
    } else {
      await db.suppliers.add({ businessId: business.id, ...formData, balance: 0, updatedAt: Date.now() });
    }

    scheduleSyncToCloud();
    setIsAdding(false);
    setFormData({ name: '', phone: '', address: '' });
    showToast('Party saved successfully.', 'success');
  };

  const handleDeleteContact = async (id: number, name: string, balance: number) => {
    if (balance > 0) {
      showToast('Huwezi kufuta contact mwenye salio. Maliza deni kwanza.', 'error');
      return;
    }

    const confirmed = await requestConfirm('Delete contact', `Futa ${name} kutoka kwenye list ya parties?`, 'Delete');
    if (!confirmed) return;

    if (tab === 'customers') {
      await db.customers.delete(id);
    } else {
      await db.suppliers.delete(id);
    }

    scheduleSyncToCloud();
    showToast(`${name} deleted successfully.`, 'success');
  };

  if (selectedParty) {
    return (
      <div className="space-y-5 pb-24">
        <div className="card rounded-[24px]">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-400">
                {tab === 'customers' ? 'Customer Statement' : 'Supplier Statement'}
              </p>
              <h2 className="mt-2 text-2xl font-black text-slate-900">{selectedParty.name}</h2>
              <p className="mt-1 text-sm text-slate-500">{selectedParty.phone || 'No phone'}</p>
            </div>
            <button type="button" onClick={() => setSelectedPartyId(null)} className="rounded-xl bg-slate-100 p-2 text-slate-500">
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="mt-5 grid gap-4 md:grid-cols-3">
            <div className="rounded-2xl bg-slate-50 px-4 py-4">
              <p className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-400">Total Debit</p>
              <p className="mt-2 text-2xl font-black text-slate-900">{formatCurrency(statementSummary.debit)}</p>
            </div>
            <div className="rounded-2xl bg-slate-50 px-4 py-4">
              <p className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-400">Total Credit</p>
              <p className="mt-2 text-2xl font-black text-slate-900">{formatCurrency(statementSummary.credit)}</p>
            </div>
            <div className="rounded-2xl bg-teal-50 px-4 py-4">
              <p className="text-[10px] font-black uppercase tracking-[0.18em] text-teal-600">Current Balance</p>
              <p className="mt-2 text-2xl font-black text-slate-900">{formatCurrency(selectedParty.balance || 0)}</p>
            </div>
          </div>
        </div>

        <div className="space-y-3">
          {statementEntries.map((entry) => (
            <div key={entry.id} className="card flex items-center justify-between rounded-[22px]">
              <div>
                <p className="font-bold text-slate-900">{entry.label}</p>
                <p className="mt-1 text-xs text-slate-400">{formatDate(entry.date)}</p>
                <p className="mt-2 text-sm text-slate-500">{entry.note}</p>
              </div>
              <div className="text-right">
                <p className={cn('text-[10px] font-black uppercase tracking-[0.16em]', entry.type === 'Debit' ? 'text-rose-600' : 'text-emerald-600')}>
                  {entry.type}
                </p>
                <p className="mt-1 font-black text-slate-900">{formatCurrency(entry.amount)}</p>
              </div>
            </div>
          ))}
          {statementEntries.length === 0 && (
            <div className="card rounded-[22px] py-16 text-center text-slate-400">
              No statement entries yet.
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-24">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-bold text-secondary">Parties</h2>
        <button type="button" className="rounded-xl bg-white p-3 text-teal-600 shadow-sm">
          <Settings2 className="h-5 w-5" />
        </button>
      </div>

      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Search parties..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full rounded-xl border border-slate-200 bg-white py-3 pl-10 pr-4"
          />
        </div>
        <button type="button" className="rounded-xl border border-slate-200 bg-white p-3 text-slate-500">
          <Filter className="h-4 w-4" />
        </button>
        <button type="button" className="rounded-xl border border-slate-200 bg-white p-3 text-slate-500">
          <Copy className="h-4 w-4" />
        </button>
      </div>

      <div className="flex items-center gap-2">
        <div className="flex flex-1 rounded-xl bg-slate-100 p-1">
          <button
            onClick={() => setTab('customers')}
            className={cn('flex-1 rounded-lg py-2 text-sm font-bold transition-all', tab === 'customers' ? 'bg-white text-secondary shadow-sm' : 'text-slate-500')}
          >
            Customer
          </button>
          <button
            onClick={() => setTab('suppliers')}
            className={cn('flex-1 rounded-lg py-2 text-sm font-bold transition-all', tab === 'suppliers' ? 'bg-white text-secondary shadow-sm' : 'text-slate-500')}
          >
            Supplier
          </button>
        </div>
        <select
          value={paymentFilter}
          onChange={(e) => setPaymentFilter(e.target.value as 'all' | 'settled' | 'pending')}
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
        >
          <option value="all">All Payment</option>
          <option value="settled">Settled</option>
          <option value="pending">Pending</option>
        </select>
      </div>

      <div className="card rounded-[22px]">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-teal-50 text-teal-600">
            <MessageCircle className="h-5 w-5" />
          </div>
          <div>
            <p className="font-black text-slate-900">Cash Transactions</p>
            <p className="text-xs text-slate-400">{business?.ownerEmail || 'no-email@example.com'}</p>
          </div>
        </div>
      </div>

      {isAdding && (
        <div className="card space-y-4 rounded-[22px] border-primary/20 bg-slate-50">
          <h3 className="font-bold">Ongeza {tab === 'customers' ? 'Mteja' : 'Muuzaji'} mpya</h3>
          <form onSubmit={handleAdd} className="space-y-3">
            <input
              placeholder="Jina"
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              className="w-full rounded-xl border border-slate-200 bg-white p-3 outline-none"
            />
            <input
              placeholder="Namba ya Simu"
              value={formData.phone}
              onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
              className="w-full rounded-xl border border-slate-200 bg-white p-3 outline-none"
            />
            <input
              placeholder="Anwani"
              value={formData.address}
              onChange={(e) => setFormData({ ...formData, address: e.target.value })}
              className="w-full rounded-xl border border-slate-200 bg-white p-3 outline-none"
            />
            <div className="flex gap-2">
              <button type="button" onClick={() => setIsAdding(false)} className="flex-1 py-3 text-slate-500 font-bold">Ghairi</button>
              <button type="submit" className="btn-primary flex-1 py-3">Hifadhi</button>
            </div>
          </form>
        </div>
      )}

      <div className="space-y-3">
        {list.map((item) => (
          <div key={item.id} className="card flex items-center justify-between rounded-[22px]">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 font-bold text-slate-700">
                {item.name.charAt(0).toUpperCase()}
              </div>
              <div>
                <h4 className="font-bold text-slate-800">{item.name}</h4>
                <p className="text-xs text-slate-500">{item.phone || 'No phone'}</p>
                {item.address && <p className="mt-1 text-xs text-slate-400">{item.address}</p>}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedPartyId(item.id!)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600 transition hover:border-teal-200 hover:text-teal-700"
              >
                Statement
              </button>
              <div className="text-right">
                <p className="font-bold text-slate-900">{formatCurrency(item.balance)}</p>
                <p className="text-[10px] uppercase tracking-[0.16em] text-slate-400">{item.balance > 0 ? 'Pending' : 'Settled'}</p>
              </div>
              <button
                onClick={() => handleDeleteContact(item.id!, item.name, item.balance)}
                className="rounded-xl p-2 text-slate-300 transition hover:bg-rose-50 hover:text-rose-600"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        ))}
      </div>

      {list.length === 0 && !isAdding && (
        <div className="py-20 text-center text-slate-400">
          Hakuna parties waliopatikana
        </div>
      )}

      {!isAdding && (
        <div className="fixed bottom-24 right-4 z-40">
          <button
            type="button"
            onClick={() => setIsAdding(true)}
            className="rounded-2xl bg-emerald-500 px-5 py-4 text-sm font-black text-white shadow-[0_14px_30px_rgba(16,185,129,0.24)]"
          >
            <span className="inline-flex items-center gap-2"><Plus className="h-4 w-4" />New Party</span>
          </button>
        </div>
      )}
    </div>
  );
};
