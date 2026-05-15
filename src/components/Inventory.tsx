import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, ChevronLeft, ChevronRight, Edit3, Filter, Package, Plus, Search, Settings2, SlidersHorizontal, Trash2 } from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, Product, StockMovementReason } from '../db';
import { scheduleSyncToCloud } from '../lib/syncService';
import { applyStockChange } from '../lib/stockLedger';
import { logAudit } from '../lib/audit';
import { cn, formatCurrency } from '../lib/utils';
import { useApp } from '../context/AppContext';

const defaultProductForm = {
  name: '',
  category: 'General',
  barcode: '',
  itemType: 'product' as 'product' | 'service',
  unit: 'PCS',
  stockQuantity: '0',
  sellingPrice: '',
  buyingPrice: '',
  wholesalePrice: '',
  lowStockAlert: '5',
  lowStockEnabled: true,
};

const unitOptions = [
  'PCS', 'BAGS', 'BUNDLES', 'BOX', 'BOTTLES', 'CANS', 'CASE', 'CENTIMETER',
  'CAPSULES', 'DAY', 'DOZENS', 'FEET', 'HOUR', 'INCHES', 'KG', 'LITRE',
  'METER', 'PACK', 'PAIR', 'ROLL', 'SET',
];

const categories = ['General', 'Groceries', 'Electronics', 'Clothes', 'Service', 'Drinks', 'Construction'];

export const Inventory: React.FC = () => {
  const { business, createBusiness, currentRole, can, showToast, requestConfirm, requestPrompt } = useApp();
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [stockFilter, setStockFilter] = useState<'all' | 'low' | 'in-stock' | 'out'>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | 'product' | 'service'>('all');
  const [isAdding, setIsAdding] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [restockProduct, setRestockProduct] = useState<Product | null>(null);
  const [adjustmentProduct, setAdjustmentProduct] = useState<Product | null>(null);
  const [activeTab, setActiveTab] = useState<'stock' | 'additional'>('stock');
  const [unitPickerOpen, setUnitPickerOpen] = useState(false);
  const [unitSearch, setUnitSearch] = useState('');
  const [loadingGuardExpired, setLoadingGuardExpired] = useState(false);
  const [form, setForm] = useState(defaultProductForm);
  const [restockForm, setRestockForm] = useState({
    supplierId: '',
    quantity: '',
    unitCost: '',
    note: '',
  });
  const [adjustmentForm, setAdjustmentForm] = useState({
    reason: 'adjustment' as StockMovementReason,
    direction: 'decrease' as 'increase' | 'decrease',
    quantity: '',
    note: '',
  });

  const productsQuery = useLiveQuery(
    () => db.products.where('businessId').equals(business?.id ?? -1).toArray(),
    [business?.id],
  );
  const suppliersQuery = useLiveQuery(
    () => db.suppliers.where('businessId').equals(business?.id ?? -1).toArray(),
    [business?.id],
  );
  const stockMovementsQuery = useLiveQuery(
    () => db.stockMovements.where('businessId').equals(business?.id ?? -1).reverse().sortBy('date').then((rows) => rows.slice(0, 12)),
    [business?.id],
  );
  const products = productsQuery || [];
  const suppliers = suppliersQuery || [];
  const stockMovements = stockMovementsQuery || [];
  const hasPendingInventoryQueries =
    productsQuery === undefined || suppliersQuery === undefined || stockMovementsQuery === undefined;

  useEffect(() => {
    if (!hasPendingInventoryQueries) {
      setLoadingGuardExpired(false);
      return;
    }

    const timeoutId = window.setTimeout(() => {
      console.warn('Inventory queries are taking too long; rendering fallback state instead of endless loading.');
      setLoadingGuardExpired(true);
    }, 4000);

    return () => window.clearTimeout(timeoutId);
  }, [hasPendingInventoryQueries]);

  const isInventoryLoading = hasPendingInventoryQueries && !loadingGuardExpired;

  const filteredProducts = useMemo(() => {
    return products.filter((product) => {
      const nameMatch = product.name.toLowerCase().includes(searchTerm.toLowerCase());
      const barcodeMatch = (product.barcode || '').toLowerCase().includes(searchTerm.toLowerCase());
      const categoryMatch = categoryFilter === 'all' || product.category === categoryFilter;
      const itemType = product.itemType || 'product';
      const typeMatch = typeFilter === 'all' || itemType === typeFilter;
      const lowStockEnabled = product.lowStockEnabled !== false;
      const isLow = lowStockEnabled && product.stockQuantity <= product.lowStockAlert;
      const stockMatch =
        stockFilter === 'all' ||
        (stockFilter === 'low' && isLow) ||
        (stockFilter === 'in-stock' && product.stockQuantity > 0) ||
        (stockFilter === 'out' && product.stockQuantity <= 0);

      return (nameMatch || barcodeMatch) && categoryMatch && typeMatch && stockMatch;
    });
  }, [categoryFilter, products, searchTerm, stockFilter, typeFilter]);

  const availableUnits = unitOptions.filter((unit) => unit.toLowerCase().includes(unitSearch.toLowerCase()));
  const hasInventoryItems = products.length > 0;

  const openAddForm = () => {
    if (!can('inventory.manage')) {
      showToast('You do not have permission to manage inventory.', 'error');
      return;
    }
    setEditingProduct(null);
    setForm(defaultProductForm);
    setActiveTab('stock');
    setIsAdding(true);
  };

  const openEditForm = (product: Product) => {
    if (!can('inventory.manage')) {
      showToast('You do not have permission to manage inventory.', 'error');
      return;
    }
    setEditingProduct(product);
    setForm({
      name: product.name,
      category: product.category,
      barcode: product.barcode || '',
      itemType: product.itemType || 'product',
      unit: product.unit || 'PCS',
      stockQuantity: String(product.stockQuantity),
      sellingPrice: String(product.sellingPrice),
      buyingPrice: String(product.buyingPrice),
      wholesalePrice: String(product.wholesalePrice),
      lowStockAlert: String(product.lowStockAlert),
      lowStockEnabled: product.lowStockEnabled !== false,
    });
    setActiveTab('stock');
    setIsAdding(true);
  };

  const saveProduct = async () => {
    if (!can('inventory.manage')) {
      showToast('You do not have permission to manage inventory.', 'error');
      return;
    }
    if (form.name.trim().length < 2) {
      showToast('Andika item name sahihi.', 'error');
      return;
    }
    if (
      form.barcode.trim() &&
      products.some(
        (product) =>
          product.businessId === business?.id &&
          (product.barcode || '').trim() === form.barcode.trim() &&
          product.id !== editingProduct?.id,
      )
    ) {
      showToast('Barcode already exists for another item.', 'error');
      return;
    }

    let businessId = business?.id;
    if (!businessId) {
      businessId = await createBusiness({
        name: 'Muhenga Business',
        ownerName: '',
        phone: '',
        address: '',
        currency: 'TZS',
        ownerEmail: '',
      });
      showToast('Business profile created automatically for this item.', 'info');
    }

    const now = Date.now();
    const openingStock = Number(form.stockQuantity) || 0;
    const payload: Product = {
      businessId,
      name: form.name.trim(),
      category: form.category.trim() || 'General',
      barcode: form.barcode.trim(),
      itemType: form.itemType,
      unit: form.unit.trim() || 'PCS',
      stockQuantity: editingProduct ? openingStock : 0,
      sellingPrice: Number(form.sellingPrice) || 0,
      buyingPrice: Number(form.buyingPrice) || 0,
      wholesalePrice: Number(form.wholesalePrice) || 0,
      lowStockAlert: Number(form.lowStockAlert) || 0,
      lowStockEnabled: form.lowStockEnabled,
      updatedAt: now,
    };

    if (editingProduct?.id) {
      await db.products.update(editingProduct.id, payload);
      await logAudit({
        businessId,
        module: 'inventory',
        action: 'update-product',
        entityType: 'product',
        entityId: editingProduct.id,
        summary: `Updated product ${payload.name}`,
        metadata: payload,
        role: currentRole,
      });
      showToast('Item updated successfully.', 'success');
    } else {
      const productId = await db.products.add(payload);
      if (payload.itemType !== 'service' && openingStock > 0) {
        await applyStockChange({
          businessId,
          productId: Number(productId),
          quantityChange: openingStock,
          unitCost: payload.buyingPrice,
          reason: 'opening',
          referenceType: 'product',
          referenceId: Number(productId),
          note: 'Opening stock',
          date: now,
        });
      }
      await logAudit({
        businessId,
        module: 'inventory',
        action: 'create-product',
        entityType: 'product',
        entityId: Number(productId),
        summary: `Created product ${payload.name}`,
        metadata: payload,
        role: currentRole,
      });
      showToast('Item saved successfully.', 'success');
    }

    scheduleSyncToCloud();
    setIsAdding(false);
    setEditingProduct(null);
    setForm(defaultProductForm);
  };

  const deleteProduct = async (id: number) => {
    if (!can('inventory.manage')) {
      showToast('You do not have permission to manage inventory.', 'error');
      return;
    }
    const confirmed = await requestConfirm('Delete item', 'This item will be removed from inventory.', 'Delete');
    if (!confirmed) return;
    const product = await db.products.get(id);
    await db.products.delete(id);
    if (business?.id) {
      await logAudit({
        businessId: business.id,
        module: 'inventory',
        action: 'delete-product',
        entityType: 'product',
        entityId: id,
        summary: `Deleted product ${product?.name || id}`,
        role: currentRole,
      });
    }
    scheduleSyncToCloud();
    showToast('Item deleted.', 'success');
  };

  const addNewUnit = async () => {
    const customUnit = await requestPrompt('Add New Unit', 'Enter unit name');
    if (!customUnit) return;
    setForm((current) => ({ ...current, unit: customUnit.toUpperCase() }));
    setUnitSearch('');
    setUnitPickerOpen(false);
    showToast('Unit selected.', 'success');
  };

  const saveRestock = async () => {
    if (!can('purchase.manage')) {
      showToast('You do not have permission to record purchases.', 'error');
      return;
    }
    if (!business?.id || !restockProduct?.id) return;

    const quantity = Number(restockForm.quantity);
    const unitCost = Number(restockForm.unitCost);
    if (quantity <= 0 || unitCost <= 0) {
      showToast('Weka quantity na buying price sahihi.', 'error');
      return;
    }

    const supplier = suppliers.find((entry) => entry.id === Number(restockForm.supplierId));
    const now = Date.now();
    const totalAmount = quantity * unitCost;

    await db.purchases.add({
      businessId: business.id,
      supplierId: supplier?.id,
      supplierName: supplier?.name || '',
      productId: restockProduct.id,
      productName: restockProduct.name,
      quantity,
      unitCost,
      totalAmount,
      note: restockForm.note.trim(),
      date: now,
      updatedAt: now,
    });
    if (supplier?.id) {
      await db.suppliers.update(supplier.id, {
        balance: (supplier.balance || 0) + totalAmount,
        updatedAt: now,
      });
    }
    await applyStockChange({
      businessId: business.id,
      productId: restockProduct.id,
      quantityChange: quantity,
      unitCost,
      reason: 'purchase',
      referenceType: 'purchase',
      note: restockForm.note.trim() || `Restock ${restockProduct.name}`,
      date: now,
    });
    await logAudit({
      businessId: business.id,
      module: 'inventory',
      action: 'restock-product',
      entityType: 'product',
      entityId: restockProduct.id,
      summary: `Restocked ${restockProduct.name} by ${quantity}`,
      metadata: { quantity, unitCost, supplierId: supplier?.id },
      role: currentRole,
    });

    scheduleSyncToCloud();
    showToast('Stock updated kupitia Purchase.', 'success');
    setRestockProduct(null);
    setRestockForm({
      supplierId: '',
      quantity: '',
      unitCost: '',
      note: '',
    });
  };

  const openAdjustmentForm = (product: Product) => {
    if (!can('inventory.manage')) {
      showToast('You do not have permission to adjust stock.', 'error');
      return;
    }
    setAdjustmentProduct(product);
    setAdjustmentForm({
      reason: 'adjustment',
      direction: 'decrease',
      quantity: '',
      note: '',
    });
  };

  const saveAdjustment = async () => {
    if (!can('inventory.manage')) {
      showToast('You do not have permission to adjust stock.', 'error');
      return;
    }
    if (!business?.id || !adjustmentProduct?.id) return;

    const quantity = Number(adjustmentForm.quantity);
    if (quantity <= 0) {
      showToast('Weka quantity sahihi.', 'error');
      return;
    }

    const quantityChange = adjustmentForm.direction === 'increase' ? quantity : -quantity;
    if (adjustmentForm.direction === 'decrease' && quantity > adjustmentProduct.stockQuantity) {
      showToast('Quantity cannot be greater than current stock.', 'error');
      return;
    }

    const reason =
      adjustmentForm.reason === 'damaged' || adjustmentForm.reason === 'lost'
        ? adjustmentForm.reason
        : 'adjustment';
    const now = Date.now();

    await applyStockChange({
      businessId: business.id,
      productId: adjustmentProduct.id,
      quantityChange,
      unitCost: adjustmentProduct.buyingPrice,
      reason,
      referenceType: 'product',
      referenceId: adjustmentProduct.id,
      note: adjustmentForm.note.trim() || `${reason} stock update`,
      date: now,
    });
    await logAudit({
      businessId: business.id,
      module: 'inventory',
      action: 'stock-adjustment',
      entityType: 'product',
      entityId: adjustmentProduct.id,
      summary: `${adjustmentForm.direction} ${quantity} on ${adjustmentProduct.name}`,
      metadata: { reason, quantity, direction: adjustmentForm.direction, note: adjustmentForm.note },
      role: currentRole,
    });

    scheduleSyncToCloud();
    showToast('Stock adjusted successfully.', 'success');
    setAdjustmentProduct(null);
    setAdjustmentForm({
      reason: 'adjustment',
      direction: 'decrease',
      quantity: '',
      note: '',
    });
  };

  if (restockProduct) {
    return (
      <div className="space-y-5">
        <div className="card rounded-[28px] p-5">
          <div className="flex items-center justify-between">
            <button type="button" onClick={() => setRestockProduct(null)} className="text-slate-500">
              <ChevronLeft className="h-5 w-5" />
            </button>
            <h2 className="text-lg font-black text-slate-900">Restock Item</h2>
            <div className="w-5"></div>
          </div>

          <div className="mt-5 space-y-4">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-4">
              <p className="text-xs uppercase tracking-[0.18em] text-slate-400">Selected Item</p>
              <p className="mt-2 text-xl font-black text-slate-900">{restockProduct.name}</p>
              <p className="mt-1 text-sm text-slate-500">
                Current Stock: {restockProduct.stockQuantity} {restockProduct.unit || 'PCS'}
              </p>
            </div>

            <div>
              <label className="mb-1 block text-xs text-slate-500">Supplier</label>
              <select
                value={restockForm.supplierId}
                onChange={(event) => setRestockForm((current) => ({ ...current, supplierId: event.target.value }))}
                className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-slate-900 outline-none"
              >
                <option value="">Choose supplier (optional)</option>
                {suppliers.map((supplier) => (
                  <option key={supplier.id} value={supplier.id}>{supplier.name}</option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="mb-1 block text-xs text-slate-500">Quantity Added</label>
                <input
                  type="number"
                  value={restockForm.quantity}
                  onChange={(event) => setRestockForm((current) => ({ ...current, quantity: event.target.value }))}
                  className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-slate-900 outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-500">Buying Price</label>
                <input
                  type="number"
                  value={restockForm.unitCost}
                  onChange={(event) => setRestockForm((current) => ({ ...current, unitCost: event.target.value }))}
                  className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-slate-900 outline-none"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs text-slate-500">Note</label>
              <textarea
                value={restockForm.note}
                onChange={(event) => setRestockForm((current) => ({ ...current, note: event.target.value }))}
                className="min-h-[96px] w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-slate-900 outline-none"
              />
            </div>

            <button type="button" onClick={saveRestock} className="btn-primary w-full">
              Save Purchase
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (adjustmentProduct) {
    return (
      <div className="space-y-5">
        <div className="card rounded-[28px] p-5">
          <div className="flex items-center justify-between">
            <button type="button" onClick={() => setAdjustmentProduct(null)} className="text-slate-500">
              <ChevronLeft className="h-5 w-5" />
            </button>
            <h2 className="text-lg font-black text-slate-900">Stock Adjustment</h2>
            <div className="w-5"></div>
          </div>

          <div className="mt-5 space-y-4">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-4">
              <p className="text-xs uppercase tracking-[0.18em] text-slate-400">Selected Item</p>
              <p className="mt-2 text-xl font-black text-slate-900">{adjustmentProduct.name}</p>
              <p className="mt-1 text-sm text-slate-500">
                Current Stock: {adjustmentProduct.stockQuantity} {adjustmentProduct.unit || 'PCS'}
              </p>
            </div>

            <div>
              <label className="mb-2 block text-xs text-slate-500">Adjustment Type</label>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { value: 'adjustment', label: 'Manual' },
                  { value: 'damaged', label: 'Damaged' },
                  { value: 'lost', label: 'Lost' },
                ].map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setAdjustmentForm((current) => ({ ...current, reason: option.value as StockMovementReason }))}
                    className={cn(
                      'rounded-xl px-3 py-3 text-sm font-bold',
                      adjustmentForm.reason === option.value ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600',
                    )}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-2 block text-xs text-slate-500">Direction</label>
              <div className="inline-flex rounded-full bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => setAdjustmentForm((current) => ({ ...current, direction: 'decrease' }))}
                  className={cn(
                    'rounded-full px-4 py-2 text-sm font-bold',
                    adjustmentForm.direction === 'decrease' ? 'bg-rose-500 text-white' : 'text-slate-600',
                  )}
                >
                  Decrease
                </button>
                <button
                  type="button"
                  onClick={() => setAdjustmentForm((current) => ({ ...current, direction: 'increase', reason: 'adjustment' }))}
                  className={cn(
                    'rounded-full px-4 py-2 text-sm font-bold',
                    adjustmentForm.direction === 'increase' ? 'bg-emerald-500 text-white' : 'text-slate-600',
                  )}
                >
                  Increase
                </button>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs text-slate-500">Quantity</label>
              <input
                type="number"
                value={adjustmentForm.quantity}
                onChange={(event) => setAdjustmentForm((current) => ({ ...current, quantity: event.target.value }))}
                className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-slate-900 outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs text-slate-500">Reason / Note</label>
              <textarea
                value={adjustmentForm.note}
                onChange={(event) => setAdjustmentForm((current) => ({ ...current, note: event.target.value }))}
                className="min-h-[96px] w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-slate-900 outline-none"
              />
            </div>

            <button type="button" onClick={saveAdjustment} className="btn-primary w-full">
              Save Adjustment
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (isAdding) {
    return (
      <div className="space-y-5">
        <div className="card rounded-[28px] p-5">
          <div className="flex items-center justify-between">
            <button type="button" onClick={() => setIsAdding(false)} className="text-slate-500">
              <ChevronLeft className="h-5 w-5" />
            </button>
            <h2 className="text-lg font-black text-slate-900">{editingProduct ? 'Edit Item' : 'Add New Item'}</h2>
            <button type="button" className="text-slate-400">
              <AlertCircle className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-5 space-y-4">
            <div>
              <label className="mb-1 block text-xs text-slate-500">Item Name</label>
              <input
                value={form.name}
                onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
                className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-slate-900 outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs text-slate-500">Category</label>
              <select
                value={form.category}
                onChange={(event) => setForm((current) => ({ ...current, category: event.target.value }))}
                className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-slate-900 outline-none"
              >
                {categories.map((category) => (
                  <option key={category} value={category}>{category}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs text-slate-500">Barcode</label>
              <input
                value={form.barcode}
                onChange={(event) => setForm((current) => ({ ...current, barcode: event.target.value }))}
                placeholder="Scan or enter barcode"
                className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-slate-900 outline-none"
              />
            </div>

            <div>
              <label className="mb-2 block text-xs text-slate-500">Item Type</label>
              <div className="inline-flex rounded-full bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => setForm((current) => ({ ...current, itemType: 'product' }))}
                  className={cn(
                    'rounded-full px-4 py-2 text-sm font-bold',
                    form.itemType === 'product' ? 'bg-teal-500 text-white' : 'text-slate-600',
                  )}
                >
                  Product
                </button>
                <button
                  type="button"
                  onClick={() => setForm((current) => ({ ...current, itemType: 'service' }))}
                  className={cn(
                    'rounded-full px-4 py-2 text-sm font-bold',
                    form.itemType === 'service' ? 'bg-teal-500 text-white' : 'text-slate-600',
                  )}
                >
                  Service
                </button>
              </div>
            </div>

            <div className="border-b border-slate-200">
              <div className="flex">
                <button
                  type="button"
                  onClick={() => setActiveTab('stock')}
                  className={cn(
                    'flex-1 border-b-2 px-4 py-3 text-sm font-bold',
                    activeTab === 'stock' ? 'border-teal-500 text-teal-600' : 'border-transparent text-slate-400',
                  )}
                >
                  Stock Details
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('additional')}
                  className={cn(
                    'flex-1 border-b-2 px-4 py-3 text-sm font-bold',
                    activeTab === 'additional' ? 'border-teal-500 text-teal-600' : 'border-transparent text-slate-400',
                  )}
                >
                  Additional Details
                </button>
              </div>
            </div>

            {activeTab === 'stock' ? (
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="mb-1 block text-xs text-slate-500">
                    {editingProduct ? 'Current Stock' : 'Opening Stock'}
                  </label>
                  <input
                    type="number"
                    value={form.stockQuantity}
                    onChange={(event) => setForm((current) => ({ ...current, stockQuantity: event.target.value }))}
                    className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-slate-900 outline-none"
                    disabled={form.itemType === 'service'}
                  />
                  {editingProduct && form.itemType === 'product' && (
                    <p className="mt-1 text-xs text-slate-400">Kwa stock mpya tumia `Restock` ili history ya purchase ihifadhiwe.</p>
                  )}
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-500">Unit</label>
                  <button
                    type="button"
                    onClick={() => setUnitPickerOpen(true)}
                    className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 text-slate-900"
                  >
                    <span>{form.unit}</span>
                    <ChevronRight className="h-4 w-4 text-slate-400" />
                  </button>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-500">Sales Price</label>
                  <input
                    type="number"
                    value={form.sellingPrice}
                    onChange={(event) => setForm((current) => ({ ...current, sellingPrice: event.target.value }))}
                    className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-slate-900 outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-500">Purchase Price</label>
                  <input
                    type="number"
                    value={form.buyingPrice}
                    onChange={(event) => setForm((current) => ({ ...current, buyingPrice: event.target.value }))}
                    className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-slate-900 outline-none"
                  />
                </div>
                <div className="col-span-2 flex items-center justify-between rounded-xl bg-slate-50 px-4 py-3">
                  <div>
                    <p className="text-sm font-medium text-slate-700">Low Stock Alert</p>
                    <p className="text-xs text-slate-400">Receive alert when stock is low</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setForm((current) => ({ ...current, lowStockEnabled: !current.lowStockEnabled }))}
                    className={cn(
                      'relative h-7 w-12 rounded-full transition',
                      form.lowStockEnabled ? 'bg-teal-500' : 'bg-slate-300',
                    )}
                  >
                    <span
                      className={cn(
                        'absolute top-1 h-5 w-5 rounded-full bg-white transition',
                        form.lowStockEnabled ? 'left-6' : 'left-1',
                      )}
                    ></span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="mb-1 block text-xs text-slate-500">Wholesale Price</label>
                  <input
                    type="number"
                    value={form.wholesalePrice}
                    onChange={(event) => setForm((current) => ({ ...current, wholesalePrice: event.target.value }))}
                    className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-slate-900 outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-500">Low Stock Qty</label>
                  <input
                    type="number"
                    value={form.lowStockAlert}
                    onChange={(event) => setForm((current) => ({ ...current, lowStockAlert: event.target.value }))}
                    className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-slate-900 outline-none"
                    disabled={!form.lowStockEnabled || form.itemType === 'service'}
                  />
                </div>
                <div className="col-span-2 rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-5 text-sm text-slate-500">
                  Use this section for units, wholesale pricing, barcode setup, and alert thresholds.
                </div>
              </div>
            )}

            <button type="button" onClick={saveProduct} className="btn-primary w-full">
              Save
            </button>
          </div>
        </div>

        {unitPickerOpen && (
          <div className="fixed inset-0 z-[80] bg-slate-950/30">
            <div className="absolute inset-x-0 bottom-0 rounded-t-[28px] bg-white p-5 shadow-[0_-20px_60px_rgba(15,23,42,0.2)]">
              <div className="mb-4 flex items-center justify-between">
                <h3 className="text-lg font-black text-slate-900">Select Primary Unit</h3>
                <button type="button" onClick={() => setUnitPickerOpen(false)} className="text-slate-400">Close</button>
              </div>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={unitSearch}
                  onChange={(event) => setUnitSearch(event.target.value)}
                  placeholder="Search Unit"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-3 pl-10 pr-4"
                />
              </div>
              <div className="mt-4 max-h-72 space-y-1 overflow-y-auto">
                {availableUnits.map((unit) => (
                  <button
                    key={unit}
                    type="button"
                    onClick={() => {
                      setForm((current) => ({ ...current, unit }));
                      setUnitPickerOpen(false);
                    }}
                    className="flex w-full items-center justify-between rounded-xl px-3 py-3 text-left hover:bg-slate-50"
                  >
                    <span className="font-medium text-slate-800">{unit}</span>
                    <span className={cn('h-4 w-4 rounded-full border', form.unit === unit ? 'border-teal-500 bg-teal-500' : 'border-slate-300')}></span>
                  </button>
                ))}
              </div>
              <button type="button" onClick={addNewUnit} className="btn-primary mt-4 w-full">
                <Plus className="h-4 w-4" />
                <span>Add New Unit</span>
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  if (isInventoryLoading) {
    return (
      <div className="space-y-5">
        <div className="card">
          <div className="skeleton h-7 w-40"></div>
          <div className="mt-4 grid grid-cols-2 gap-4">
            <div className="skeleton h-28 w-full"></div>
            <div className="skeleton h-28 w-full"></div>
          </div>
        </div>
        <div className="card">
          <div className="skeleton h-12 w-full"></div>
          <div className="mt-4 grid gap-3">
            {Array.from({ length: 3 }).map((_, index) => (
              <div key={index} className="skeleton h-28 w-full"></div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-black text-slate-900">Inventory</h2>
        <button type="button" className="rounded-xl bg-white p-3 text-teal-600 shadow-sm">
          <Settings2 className="h-5 w-5" />
        </button>
      </div>

      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          type="text"
          placeholder="Search Items..."
          value={searchTerm}
          onChange={(event) => setSearchTerm(event.target.value)}
          className="w-full rounded-2xl border border-slate-200 bg-white py-3 pl-10 pr-4"
        />
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1">
        <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm">
          <option value="all">Category</option>
          {categories.map((category) => (
            <option key={category} value={category}>{category}</option>
          ))}
        </select>
        <select value={stockFilter} onChange={(e) => setStockFilter(e.target.value as 'all' | 'low' | 'in-stock' | 'out')} className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm">
          <option value="all">Stock</option>
          <option value="in-stock">In Stock</option>
          <option value="low">Low Stock</option>
          <option value="out">Out of Stock</option>
        </select>
        <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as 'all' | 'product' | 'service')} className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm">
          <option value="all">Type</option>
          <option value="product">Product</option>
          <option value="service">Service</option>
        </select>
        <button type="button" className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm">
          <Filter className="h-4 w-4" />
        </button>
      </div>

      <div className="card rounded-[22px] border border-teal-100 bg-teal-50/70">
        <p className="text-[10px] font-black uppercase tracking-[0.2em] text-teal-600">Standard Flow</p>
        <div className="mt-3 grid gap-3 text-sm text-slate-600 md:grid-cols-3">
          <div className="rounded-2xl bg-white px-4 py-4">
            <p className="font-black text-slate-900">1. Add New Item</p>
            <p className="mt-1">Tengeneza item mara moja kwenye Inventory.</p>
          </div>
          <div className="rounded-2xl bg-white px-4 py-4">
            <p className="font-black text-slate-900">2. Restock / Purchase</p>
            <p className="mt-1">Ongeza stock kwa button ya `Restock` kwenye item husika.</p>
          </div>
          <div className="rounded-2xl bg-white px-4 py-4">
            <p className="font-black text-slate-900">3. Sell</p>
            <p className="mt-1">Sales zitapunguza stock zenyewe automatically.</p>
          </div>
        </div>
      </div>

      <div className="space-y-3">
        {filteredProducts.map((product) => {
          const isLow = (product.lowStockEnabled !== false) && product.stockQuantity <= product.lowStockAlert;
          return (
            <div key={product.id} className="card rounded-[24px] p-4">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-sm font-black text-slate-700">
                      {product.name.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate font-black text-slate-900">{product.name}</p>
                      <p className="text-xs text-slate-400">{product.category}</p>
                      {product.barcode && <p className="mt-1 text-xs font-semibold text-slate-500">Barcode: {product.barcode}</p>}
                    </div>
                  </div>
                  <div className="mt-3 grid grid-cols-3 gap-3 text-sm">
                    <div>
                      <p className="text-[10px] uppercase tracking-[0.2em] text-slate-400">Sell Price</p>
                      <p className="font-bold text-slate-800">{formatCurrency(product.sellingPrice)}</p>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase tracking-[0.2em] text-slate-400">Buy Price</p>
                      <p className="font-bold text-slate-800">{formatCurrency(product.buyingPrice)}</p>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase tracking-[0.2em] text-slate-400">Quantity</p>
                      <p className="font-bold text-slate-800">{product.stockQuantity.toLocaleString()} {product.unit || 'PCS'}</p>
                    </div>
                  </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {product.itemType !== 'service' && (
                    <button
                      type="button"
                      onClick={() => setRestockProduct(product)}
                      className="rounded-full bg-blue-50 px-3 py-1 text-[10px] font-black uppercase tracking-[0.18em] text-blue-600"
                    >
                      Restock
                    </button>
                  )}
                  {product.itemType !== 'service' && (
                    <button
                      type="button"
                      onClick={() => openAdjustmentForm(product)}
                      className="rounded-full bg-amber-50 px-3 py-1 text-[10px] font-black uppercase tracking-[0.18em] text-amber-700"
                    >
                      Adjust
                    </button>
                  )}
                  <span className="rounded-full bg-slate-100 px-3 py-1 text-[10px] font-black uppercase tracking-[0.18em] text-slate-600">
                      {(product.itemType || 'product')}
                  </span>
                    {isLow && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-3 py-1 text-[10px] font-black uppercase tracking-[0.18em] text-rose-600">
                        <AlertCircle className="h-3 w-3" />
                        Low Stock
                      </span>
                    )}
                  </div>
                </div>
              <div className="flex items-center gap-2">
                  <button type="button" onClick={() => openAdjustmentForm(product)} className="rounded-xl p-2 text-slate-400 hover:bg-amber-50 hover:text-amber-700">
                    <SlidersHorizontal className="h-4 w-4" />
                  </button>
                  <button type="button" onClick={() => openEditForm(product)} className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 hover:text-blue-600">
                    <Edit3 className="h-4 w-4" />
                  </button>
                  <button type="button" onClick={() => deleteProduct(product.id!)} className="rounded-xl p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {filteredProducts.length === 0 && (
        <div className="card overflow-hidden rounded-[28px] border border-dashed border-slate-200 bg-white py-12 text-center">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-slate-100 text-slate-300">
            <Package className="h-8 w-8" />
          </div>
          <h3 className="mt-5 text-xl font-black text-slate-900">
            {hasInventoryItems ? 'No matching products found' : 'Your inventory is still empty'}
          </h3>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-500">
            {hasInventoryItems
              ? 'Try changing your search, category, stock, or type filters to see more items.'
              : 'Add your first item to start tracking stock, pricing, barcode, restocking, and low stock alerts.'}
          </p>
          <div className="mt-6">
            <button type="button" onClick={openAddForm} className="btn-primary px-5 py-3">
              <Plus className="h-4 w-4" />
              <span>{hasInventoryItems ? 'Add Another Item' : 'Add First Item'}</span>
            </button>
          </div>
        </div>
      )}

      <div className="card rounded-[24px] space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-lg font-black text-slate-900">Stock History</h3>
            <p className="mt-1 text-sm text-slate-500">Recent stock movement across your inventory.</p>
          </div>
        </div>
        <div className="space-y-3">
          {stockMovements.map((movement) => (
            <div key={movement.id} className="flex items-center justify-between rounded-2xl bg-slate-50 px-4 py-3">
              <div>
                <p className="font-bold text-slate-900">{movement.productName}</p>
                <p className="mt-1 text-xs text-slate-500">
                  {movement.reason} • {new Date(movement.date).toLocaleString()}
                </p>
              </div>
              <div className="text-right">
                <p className={cn('font-black', movement.quantityChange >= 0 ? 'text-emerald-600' : 'text-rose-600')}>
                  {movement.quantityChange >= 0 ? '+' : ''}{movement.quantityChange}
                </p>
                <p className="text-xs text-slate-400">Balance {movement.balanceAfter}</p>
              </div>
            </div>
          ))}
          {stockMovements.length === 0 && (
            <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 px-4 py-8 text-center">
              <p className="text-sm font-bold text-slate-700">No stock movement yet</p>
              <p className="mt-2 text-sm text-slate-500">Restocks, sales, adjustments, damages, and losses will appear here automatically.</p>
            </div>
          )}
        </div>
      </div>

      <div className="fixed bottom-24 right-4 z-40">
        <button
          type="button"
          onClick={openAddForm}
          className="flex h-14 w-14 items-center justify-center rounded-2xl bg-teal-500 text-white shadow-[0_14px_30px_rgba(20,184,166,0.28)]"
        >
          <Plus className="h-6 w-6" />
        </button>
      </div>
    </div>
  );
};
