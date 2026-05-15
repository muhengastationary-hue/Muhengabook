import React, { useMemo, useState } from 'react';
import { Calendar, Edit3, Plus, RotateCcw, Search, ShoppingCart, Trash2 } from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, Product, Purchase } from '../db';
import { useApp } from '../context/AppContext';
import { scheduleSyncToCloud } from '../lib/syncService';
import { applyStockChange } from '../lib/stockLedger';
import { logAudit } from '../lib/audit';
import { cn, formatCurrency, formatDate } from '../lib/utils';

type PurchaseFormState = {
  productId: string;
  supplierId: string;
  quantity: string;
  unitCost: string;
  note: string;
};

const emptyForm: PurchaseFormState = {
  productId: '',
  supplierId: '',
  quantity: '',
  unitCost: '',
  note: '',
};

export const Purchases: React.FC = () => {
  const { business, currentRole, can, showToast, requestConfirm, requestPrompt } = useApp();
  const [isAdding, setIsAdding] = useState(false);
  const [editingPurchase, setEditingPurchase] = useState<Purchase | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [supplierFilter, setSupplierFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | 'week' | 'month'>('all');
  const [form, setForm] = useState<PurchaseFormState>(emptyForm);

  const products = useLiveQuery(() => db.products.where('businessId').equals(business?.id ?? -1).toArray(), [business?.id]) || [];
  const suppliers = useLiveQuery(() => db.suppliers.where('businessId').equals(business?.id ?? -1).toArray(), [business?.id]) || [];
  const purchases = useLiveQuery(
    () => db.purchases.where('businessId').equals(business?.id ?? -1).reverse().sortBy('date'),
    [business?.id],
  ) || [];
  const purchaseReturns = useLiveQuery(
    () => db.purchaseReturns.where('businessId').equals(business?.id ?? -1).toArray(),
    [business?.id],
  ) || [];
  const purchaseReturnSummary = useMemo(() => {
    const purchaseLookup = new Map(purchases.map((purchase) => [purchase.id ?? -1, purchase]));
    const summary = new Map<number, { quantity: number; totalAmount: number }>();
    for (const entry of purchaseReturns) {
      const current = summary.get(entry.originalPurchaseId) ?? { quantity: 0, totalAmount: 0 };
      const originalPurchase = purchaseLookup.get(entry.originalPurchaseId);
      const inferredQuantity =
        entry.quantity ??
        (entry.unitCost && entry.unitCost > 0
          ? Number((entry.totalAmount / entry.unitCost).toFixed(2))
          : originalPurchase?.quantity ?? 0);
      current.quantity += inferredQuantity;
      current.totalAmount += entry.totalAmount;
      summary.set(entry.originalPurchaseId, current);
    }
    return summary;
  }, [purchaseReturns, purchases]);

  const filteredPurchases = useMemo(() => {
    const now = Date.now();
    const dayAgo = now - 24 * 60 * 60 * 1000;
    const weekAgo = now - 7 * 24 * 60 * 60 * 1000;
    const monthAgo = now - 30 * 24 * 60 * 60 * 1000;

    return purchases.filter((purchase) => {
      const matchesSearch =
        purchase.productName.toLowerCase().includes(searchTerm.toLowerCase()) ||
        purchase.supplierName?.toLowerCase().includes(searchTerm.toLowerCase()) ||
        purchase.note?.toLowerCase().includes(searchTerm.toLowerCase());

      const matchesSupplier =
        supplierFilter === 'all' ||
        String(purchase.supplierId ?? '') === supplierFilter;

      const matchesDate =
        dateFilter === 'all' ||
        (dateFilter === 'today' && purchase.date >= dayAgo) ||
        (dateFilter === 'week' && purchase.date >= weekAgo) ||
        (dateFilter === 'month' && purchase.date >= monthAgo);

      return matchesSearch && matchesSupplier && matchesDate;
    });
  }, [dateFilter, purchases, searchTerm, supplierFilter]);

  const totalPurchases = filteredPurchases.reduce((sum, purchase) => sum + purchase.totalAmount, 0);

  const openAddForm = () => {
    if (!can('purchase.manage')) {
      showToast('You do not have permission to manage purchases.', 'error');
      return;
    }
    setEditingPurchase(null);
    setForm(emptyForm);
    setIsAdding(true);
  };

  const openEditForm = (purchase: Purchase) => {
    if (!can('purchase.manage')) {
      showToast('You do not have permission to manage purchases.', 'error');
      return;
    }
    setEditingPurchase(purchase);
    setForm({
      productId: String(purchase.productId ?? ''),
      supplierId: String(purchase.supplierId ?? ''),
      quantity: String(purchase.quantity),
      unitCost: String(purchase.unitCost),
      note: purchase.note || '',
    });
    setIsAdding(true);
  };

  const savePurchase = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!can('purchase.manage')) {
      showToast('You do not have permission to manage purchases.', 'error');
      return;
    }
    if (!business?.id) return;

    const product = products.find((item) => item.id === Number(form.productId));
    if (!product) {
      showToast('Choose a product first.', 'error');
      return;
    }

    const supplier = suppliers.find((item) => item.id === Number(form.supplierId));
    const quantity = Number(form.quantity);
    const unitCost = Number(form.unitCost);
    if (quantity <= 0 || unitCost <= 0) {
      showToast('Quantity and unit cost must be greater than zero.', 'error');
      return;
    }

    const now = Date.now();
    const totalAmount = quantity * unitCost;

    if (editingPurchase) {
      const previousProduct = products.find((item) => item.id === editingPurchase.productId);
      const previousSupplier = suppliers.find((item) => item.id === editingPurchase.supplierId);

      if (previousProduct?.id) {
        await applyStockChange({
          businessId: business.id,
          productId: previousProduct.id,
          quantityChange: -editingPurchase.quantity,
          unitCost: editingPurchase.unitCost,
          reason: 'purchase-edit',
          referenceType: 'purchase',
          referenceId: editingPurchase.id,
          note: 'Reversing previous purchase before update',
          date: now,
        });
      }
      if (previousSupplier?.id) {
        await db.suppliers.update(previousSupplier.id, {
          balance: Math.max(0, (previousSupplier.balance || 0) - editingPurchase.totalAmount),
          updatedAt: now,
        });
      }

      await db.purchases.update(editingPurchase.id!, {
        productId: product.id,
        productName: product.name,
        supplierId: supplier?.id,
        supplierName: supplier?.name || '',
        quantity,
        unitCost,
        totalAmount,
        note: form.note,
        updatedAt: now,
      });
      await applyStockChange({
        businessId: business.id,
        productId: product.id!,
        quantityChange: quantity,
        unitCost,
        reason: 'purchase-edit',
        referenceType: 'purchase',
        referenceId: editingPurchase.id,
        note: form.note || `Updated purchase for ${product.name}`,
        date: now,
      });
      if (supplier?.id) {
        await db.suppliers.update(supplier.id, {
          balance: (supplier.balance || 0) + totalAmount,
          updatedAt: now,
        });
      }
      await logAudit({
        businessId: business.id,
        module: 'purchases',
        action: 'update-purchase',
        entityType: 'purchase',
        entityId: editingPurchase.id,
        summary: `Updated purchase for ${product.name}`,
        metadata: { quantity, unitCost, totalAmount },
        role: currentRole,
      });
      showToast('Purchase updated successfully.', 'success');
    } else {
      const purchaseId = await db.purchases.add({
        businessId: business.id,
        productId: product.id,
        productName: product.name,
        supplierId: supplier?.id,
        supplierName: supplier?.name || '',
        quantity,
        unitCost,
        totalAmount,
        note: form.note,
        date: now,
        updatedAt: now,
      });
      await applyStockChange({
        businessId: business.id,
        productId: product.id!,
        quantityChange: quantity,
        unitCost,
        reason: 'purchase',
        referenceType: 'purchase',
        referenceId: Number(purchaseId),
        note: form.note || `Purchase of ${product.name}`,
        date: now,
      });
      if (supplier?.id) {
        await db.suppliers.update(supplier.id, {
          balance: (supplier.balance || 0) + totalAmount,
          updatedAt: now,
        });
      }
      await logAudit({
        businessId: business.id,
        module: 'purchases',
        action: 'create-purchase',
        entityType: 'purchase',
        entityId: Number(purchaseId),
        summary: `Recorded purchase for ${product.name}`,
        metadata: { quantity, unitCost, totalAmount },
        role: currentRole,
      });
      showToast('Purchase recorded successfully.', 'success');
    }

    scheduleSyncToCloud();
    setForm(emptyForm);
    setEditingPurchase(null);
    setIsAdding(false);
  };

  const deletePurchase = async (purchase: Purchase) => {
    if (!can('purchase.manage')) {
      showToast('You do not have permission to manage purchases.', 'error');
      return;
    }
    const confirmed = await requestConfirm(
      'Delete purchase',
      `Delete purchase of ${purchase.productName} worth ${formatCurrency(purchase.totalAmount)}?`,
      'Delete',
    );
    if (!confirmed) return;

    const product = products.find((item) => item.id === purchase.productId);
    const supplier = suppliers.find((item) => item.id === purchase.supplierId);
    const now = Date.now();
    if (product?.id) {
      await applyStockChange({
        businessId: purchase.businessId,
        productId: product.id,
        quantityChange: -purchase.quantity,
        unitCost: purchase.unitCost,
        reason: 'purchase-delete',
        referenceType: 'purchase',
        referenceId: purchase.id,
        note: `Deleted purchase for ${purchase.productName}`,
        date: now,
      });
    }
    if (supplier?.id) {
      await db.suppliers.update(supplier.id, {
        balance: Math.max(0, (supplier.balance || 0) - purchase.totalAmount),
        updatedAt: now,
      });
    }
    await db.purchases.delete(purchase.id!);
    await logAudit({
      businessId: purchase.businessId,
      module: 'purchases',
      action: 'delete-purchase',
      entityType: 'purchase',
      entityId: purchase.id,
      summary: `Deleted purchase for ${purchase.productName}`,
      role: currentRole,
    });
    scheduleSyncToCloud();
    showToast('Purchase deleted.', 'success');
  };

  const returnPurchase = async (purchase: Purchase) => {
    if (!can('purchase.manage')) {
      showToast('You do not have permission to manage purchases.', 'error');
      return;
    }
    if (!business?.id || !purchase.id) return;
    const returnedQuantity = purchaseReturnSummary.get(purchase.id)?.quantity || 0;
    const remainingQuantity = Math.max(0, purchase.quantity - returnedQuantity);
    if (remainingQuantity <= 0) {
      showToast('This purchase has already been fully returned.', 'info');
      return;
    }

    const quantityValue = await requestPrompt(
      'Return quantity',
      `Enter quantity to return (max ${remainingQuantity})`,
      String(remainingQuantity),
    );
    if (quantityValue === null) return;

    const quantity = Number(quantityValue);
    if (quantity <= 0 || quantity > remainingQuantity) {
      showToast('Return quantity is invalid.', 'error');
      return;
    }

    const reason = await requestPrompt('Return reason', 'Optional reason', 'Purchase return');
    const confirmed = await requestConfirm(
      'Return purchase',
      `Return ${quantity} of ${purchase.productName}? Stock will be reduced.`,
      'Return purchase',
    );
    if (!confirmed) return;

    const product = products.find((item) => item.id === purchase.productId);
    if (product && product.stockQuantity < quantity) {
      showToast('Not enough stock available to process this purchase return.', 'error');
      return;
    }

    const now = Date.now();
    const returnAmount = Number((quantity * purchase.unitCost).toFixed(2));
    if (product?.id) {
      await applyStockChange({
        businessId: purchase.businessId,
        productId: product.id,
        quantityChange: -quantity,
        unitCost: purchase.unitCost,
        reason: 'purchase-return',
        referenceType: 'purchase',
        referenceId: purchase.id,
        note: `Returned purchase for ${purchase.productName}`,
        date: now,
      });
    }

    await db.purchaseReturns.add({
      businessId: purchase.businessId,
      originalPurchaseId: purchase.id,
      productId: purchase.productId,
      productName: purchase.productName,
      supplierId: purchase.supplierId,
      supplierName: purchase.supplierName,
      quantity,
      unitCost: purchase.unitCost,
      totalAmount: returnAmount,
      reason: reason?.trim() || 'Partial purchase return',
      date: now,
      updatedAt: now,
    });

    const supplier = suppliers.find((item) => item.id === purchase.supplierId);
    if (supplier?.id) {
      await db.suppliers.update(supplier.id, {
        balance: Math.max(0, (supplier.balance || 0) - returnAmount),
        updatedAt: now,
      });
    }

    await logAudit({
      businessId: purchase.businessId,
      module: 'purchases',
      action: 'return-purchase',
      entityType: 'purchase',
      entityId: purchase.id,
      summary: `Returned purchase for ${purchase.productName}`,
      metadata: { amount: returnAmount, quantity },
      role: currentRole,
    });

    scheduleSyncToCloud();
    showToast('Purchase returned successfully.', 'success');
  };

  if (isAdding) {
    return (
      <div className="card space-y-5">
        <div className="flex items-center justify-between">
          <h2 className="text-2xl font-black text-slate-900">{editingPurchase ? 'Edit Purchase' : 'Record Purchase'}</h2>
          <button type="button" onClick={() => setIsAdding(false)} className="text-sm font-bold text-slate-400">
            Cancel
          </button>
        </div>

        <form onSubmit={savePurchase} className="space-y-4">
          <select
            value={form.productId}
            onChange={(event) => setForm((current) => ({ ...current, productId: event.target.value }))}
            className="w-full rounded-2xl border border-slate-200 bg-slate-50 p-4 font-semibold text-slate-700"
          >
            <option value="">Choose product</option>
            {products.map((product) => (
              <option key={product.id} value={product.id}>
                {product.name} ({product.stockQuantity} in stock)
              </option>
            ))}
          </select>

          <select
            value={form.supplierId}
            onChange={(event) => setForm((current) => ({ ...current, supplierId: event.target.value }))}
            className="w-full rounded-2xl border border-slate-200 bg-slate-50 p-4 font-semibold text-slate-700"
          >
            <option value="">Choose supplier (optional)</option>
            {suppliers.map((supplier) => (
              <option key={supplier.id} value={supplier.id}>
                {supplier.name}
              </option>
            ))}
          </select>

          <div className="grid grid-cols-2 gap-4">
            <input
              type="number"
              placeholder="Quantity"
              value={form.quantity}
              onChange={(event) => setForm((current) => ({ ...current, quantity: event.target.value }))}
              className="w-full rounded-2xl border border-slate-200 bg-slate-50 p-4 font-semibold text-slate-700"
            />
            <input
              type="number"
              placeholder="Unit cost"
              value={form.unitCost}
              onChange={(event) => setForm((current) => ({ ...current, unitCost: event.target.value }))}
              className="w-full rounded-2xl border border-slate-200 bg-slate-50 p-4 font-semibold text-slate-700"
            />
          </div>

          <textarea
            placeholder="Purchase note"
            value={form.note}
            onChange={(event) => setForm((current) => ({ ...current, note: event.target.value }))}
            className="min-h-[96px] w-full rounded-2xl border border-slate-200 bg-slate-50 p-4 font-semibold text-slate-700"
          />

          <button type="submit" className="btn-primary w-full">
            {editingPurchase ? 'Update Purchase' : 'Save Purchase'}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-black text-slate-900">Purchases</h2>
          <p className="mt-1 text-sm text-slate-500">Track stock coming in from suppliers.</p>
        </div>
        <button type="button" onClick={openAddForm} className="btn-primary px-4 py-3">
          <Plus className="h-5 w-5" />
          <span>Add</span>
        </button>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="card rounded-[24px] border border-blue-100 bg-blue-50/70">
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-blue-500">Purchase Total</p>
          <p className="mt-2 text-3xl font-black text-slate-900">{formatCurrency(totalPurchases)}</p>
        </div>
        <div className="card rounded-[24px] border border-slate-200 bg-white">
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">Records</p>
          <p className="mt-2 text-3xl font-black text-slate-900">{filteredPurchases.length}</p>
        </div>
      </div>

      <div className="card rounded-[24px] space-y-4">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(event) => setSearchTerm(event.target.value)}
            placeholder="Search purchases..."
            className="w-full rounded-2xl border border-slate-200 bg-slate-50 py-3 pl-10 pr-4"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <select
            value={supplierFilter}
            onChange={(event) => setSupplierFilter(event.target.value)}
            className="rounded-2xl border border-slate-200 bg-slate-50 p-3 font-semibold text-slate-700"
          >
            <option value="all">All suppliers</option>
            {suppliers.map((supplier) => (
              <option key={supplier.id} value={supplier.id}>
                {supplier.name}
              </option>
            ))}
          </select>

          <select
            value={dateFilter}
            onChange={(event) => setDateFilter(event.target.value as 'all' | 'today' | 'week' | 'month')}
            className="rounded-2xl border border-slate-200 bg-slate-50 p-3 font-semibold text-slate-700"
          >
            <option value="all">All dates</option>
            <option value="today">Today</option>
            <option value="week">This week</option>
            <option value="month">This month</option>
          </select>
        </div>
      </div>

      <div className="space-y-3">
        {filteredPurchases.map((purchase) => (
          <div key={purchase.id} className="card flex items-start justify-between gap-4 rounded-[24px]">
            <div className="flex items-start gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-600">
                <ShoppingCart className="h-5 w-5" />
              </div>
              <div>
                <h3 className="font-black text-slate-900">{purchase.productName}</h3>
                <p className="mt-1 text-xs text-slate-500">
                  {purchase.quantity} x {formatCurrency(purchase.unitCost)}
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  {purchase.supplierName || 'No supplier'} • {formatDate(purchase.date)}
                </p>
                {purchase.note && <p className="mt-2 text-sm text-slate-500">{purchase.note}</p>}
              </div>
            </div>

            <div className="flex items-start gap-2">
              <div className="text-right">
                <p className="font-black text-blue-700">{formatCurrency(purchase.totalAmount)}</p>
                <p className="mt-1 text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">
                  {(purchaseReturnSummary.get(purchase.id!)?.quantity || 0) >= purchase.quantity
                    ? 'Returned'
                    : (purchaseReturnSummary.get(purchase.id!)?.quantity || 0) > 0
                      ? 'Partially Returned'
                      : 'Purchase'}
                </p>
              </div>
              {(purchaseReturnSummary.get(purchase.id!)?.quantity || 0) < purchase.quantity && (
                <button type="button" onClick={() => void returnPurchase(purchase)} className="rounded-xl p-2 text-slate-400 transition hover:bg-amber-50 hover:text-amber-600">
                  <RotateCcw className="h-4 w-4" />
                </button>
              )}
              <button type="button" onClick={() => openEditForm(purchase)} className="rounded-xl p-2 text-slate-400 transition hover:bg-slate-100 hover:text-blue-600">
                <Edit3 className="h-4 w-4" />
              </button>
              <button type="button" onClick={() => deletePurchase(purchase)} className="rounded-xl p-2 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600">
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </div>
        ))}

        {filteredPurchases.length === 0 && (
          <div className="card rounded-[24px] py-16 text-center text-slate-400">
            No purchases found for this filter.
          </div>
        )}
      </div>
    </div>
  );
};
