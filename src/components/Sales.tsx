import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus, Search, ShoppingCart, CreditCard, Banknote, X, Trash2, Printer, Share2, CalendarDays, CircleHelp, RefreshCcw, Pencil, RotateCcw, Wallet2, Settings2, ScanLine } from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, HeldCart, Product, Sale } from '../db';
import { scheduleSyncToCloud } from '../lib/syncService';
import { applyStockChange } from '../lib/stockLedger';
import { logAudit } from '../lib/audit';
import { formatCurrency, formatDate, cn } from '../lib/utils';
import { useApp } from '../context/AppContext';

export const Sales: React.FC = () => {
  const { t } = useTranslation();
  const { business, currentRole, can, showToast, requestConfirm, requestPrompt } = useApp();
  const [isAdding, setIsAdding] = useState(false);
  const [isAddingPaymentIn, setIsAddingPaymentIn] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [barcodeTerm, setBarcodeTerm] = useState('');
  const [listSearch, setListSearch] = useState('');
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | 'week' | 'month'>('all');
  
  // Cart State
  const [cart, setCart] = useState<{product: Product, quantity: number}[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState<number | null>(null);
  const [paymentType, setPaymentType] = useState<'cash' | 'credit'>('cash');
  const [amountPaid, setAmountPaid] = useState<number>(0);
  const [discountMode, setDiscountMode] = useState<'percent' | 'amount'>('percent');
  const [discountPercent, setDiscountPercent] = useState<number>(0);
  const [discountValue, setDiscountValue] = useState<number>(0);
  const [taxMode, setTaxMode] = useState<'percent' | 'amount'>('percent');
  const [taxPercent, setTaxPercent] = useState<number>(18);
  const [taxValue, setTaxValue] = useState<number>(18);
  const [additionalCharges, setAdditionalCharges] = useState<number>(0);
  const [notes, setNotes] = useState('');
  const [customerDetails, setCustomerDetails] = useState({
    name: '',
    phone: '',
    address: '',
  });
  const [paymentInForm, setPaymentInForm] = useState({
    customerId: '',
    title: '',
    amount: '',
    note: '',
  });
  const [returningSale, setReturningSale] = useState<Sale | null>(null);
  const [saleReturnQuantities, setSaleReturnQuantities] = useState<Record<number, number>>({});
  const [saleReturnReason, setSaleReturnReason] = useState('');
  const [loadingGuardExpired, setLoadingGuardExpired] = useState(false);
  const productsSectionRef = useRef<HTMLDivElement | null>(null);

  const salesQuery = useLiveQuery(
    () => db.sales.where('businessId').equals(business?.id ?? -1).reverse().sortBy('date').then((rows) => rows.slice(0, 20)),
    [business?.id],
  );
  const expensesQuery = useLiveQuery(
    () => db.expenses.where('businessId').equals(business?.id ?? -1).reverse().sortBy('date').then((rows) => rows.slice(0, 20)),
    [business?.id],
  );
  const paymentInsQuery = useLiveQuery(
    () => db.paymentIns.where('businessId').equals(business?.id ?? -1).reverse().sortBy('date').then((rows) => rows.slice(0, 20)),
    [business?.id],
  );
  const heldCartsQuery = useLiveQuery(
    () => db.heldCarts.where('businessId').equals(business?.id ?? -1).reverse().sortBy('updatedAt'),
    [business?.id],
  );
  const saleReturnsQuery = useLiveQuery(
    () => db.saleReturns.where('businessId').equals(business?.id ?? -1).toArray(),
    [business?.id],
  );
  const availableProductsQuery = useLiveQuery(
    () =>
      db.products
        .filter((p) => p.businessId === business?.id && p.stockQuantity > 0)
        .toArray(),
    [business?.id],
  );
  
  const customersQuery = useLiveQuery(() => db.customers.where('businessId').equals(business?.id ?? -1).toArray(), [business?.id]);
  const sales = salesQuery || [];
  const expenses = expensesQuery || [];
  const paymentIns = paymentInsQuery || [];
  const heldCarts = heldCartsQuery || [];
  const saleReturns = saleReturnsQuery || [];
  const availableProducts = availableProductsQuery || [];
  const customers = customersQuery || [];
  const hasPendingSalesQueries =
    [salesQuery, expensesQuery, paymentInsQuery, heldCartsQuery, saleReturnsQuery, availableProductsQuery, customersQuery].some(
      (entry) => entry === undefined,
    );

  useEffect(() => {
    if (!hasPendingSalesQueries) {
      setLoadingGuardExpired(false);
      return;
    }

    const timeoutId = window.setTimeout(() => {
      console.warn('Sales queries are taking too long; rendering fallback state instead of endless loading.');
      setLoadingGuardExpired(true);
    }, 4000);

    return () => window.clearTimeout(timeoutId);
  }, [hasPendingSalesQueries]);

  const isSalesLoading = hasPendingSalesQueries && !loadingGuardExpired;
  const products = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    if (!term) return availableProducts.slice(0, 12);
    return availableProducts
      .filter(
        (product) =>
          product.name.toLowerCase().includes(term) ||
          (product.barcode || '').toLowerCase().includes(term),
      )
      .slice(0, 12);
  }, [availableProducts, searchTerm]);
  const saleReturnStatus = useMemo(() => {
    const groupedReturns = new Map<number, Map<number, number>>();
    for (const entry of saleReturns) {
      if (!entry.items?.length) continue;
      const byProduct = groupedReturns.get(entry.originalSaleId) ?? new Map<number, number>();
      for (const item of entry.items || []) {
        byProduct.set(item.productId, (byProduct.get(item.productId) || 0) + item.quantity);
      }
      groupedReturns.set(entry.originalSaleId, byProduct);
    }

    const statuses = new Map<number, 'partial' | 'full'>();
    for (const sale of sales) {
      if (!sale.id) continue;
      if (saleReturns.some((entry) => entry.originalSaleId === sale.id && (!entry.items || entry.items.length === 0))) {
        statuses.set(sale.id, 'full');
        continue;
      }
      const returned = groupedReturns.get(sale.id);
      if (!returned) continue;

      const soldByProduct = new Map<number, number>();
      for (const item of sale.items) {
        soldByProduct.set(item.productId, (soldByProduct.get(item.productId) || 0) + item.quantity);
      }

      const fullyReturned = Array.from(soldByProduct.entries()).every(
        ([productId, quantity]) => (returned.get(productId) || 0) >= quantity,
      );
      statuses.set(sale.id, fullyReturned ? 'full' : 'partial');
    }

    return statuses;
  }, [saleReturns, sales]);

  const transactions = useMemo(() => {
    const now = Date.now();
    const dayAgo = now - 24 * 60 * 60 * 1000;
    const weekAgo = now - 7 * 24 * 60 * 60 * 1000;
    const monthAgo = now - 30 * 24 * 60 * 60 * 1000;

    return [
      ...sales.map((sale) => ({
        id: `sale-${sale.id}`,
        type: 'sale' as const,
        title: sale.customerName || 'Cash Sale',
        subtitle: `Sale #${sale.invoiceNumber ?? sale.id}`,
        amount: sale.totalAmount,
        date: sale.date,
        status: sale.paymentType === 'cash' ? 'Paid' : sale.amountPaid >= sale.totalAmount ? 'Paid' : 'Credit',
        raw: sale,
      })),
      ...expenses.map((expense) => ({
        id: `expense-${expense.id}`,
        type: 'expense' as const,
        title: expense.note || expense.category,
        subtitle: `Expense #${expense.id}`,
        amount: expense.amount,
        date: expense.date,
        status: '',
        raw: expense,
      })),
      ...paymentIns.map((payment) => ({
        id: `paymentin-${payment.id}`,
        type: 'payment-in' as const,
        title: payment.title || payment.customerName || 'Payment In',
        subtitle: `Payment In #${payment.id}`,
        amount: payment.amount,
        date: payment.date,
        status: 'Settled',
        raw: payment,
      })),
    ]
      .filter((entry) => {
        const matchesSearch =
          entry.title.toLowerCase().includes(listSearch.toLowerCase()) ||
          entry.subtitle.toLowerCase().includes(listSearch.toLowerCase());
        const matchesDate =
          dateFilter === 'all' ||
          (dateFilter === 'today' && entry.date >= dayAgo) ||
          (dateFilter === 'week' && entry.date >= weekAgo) ||
          (dateFilter === 'month' && entry.date >= monthAgo);
        return matchesSearch && matchesDate;
      })
      .sort((a, b) => b.date - a.date);
  }, [dateFilter, expenses, listSearch, paymentIns, sales]);

  const nextInvoiceNumber = useMemo(
    () => sales.reduce((max, sale) => Math.max(max, sale.invoiceNumber ?? sale.id ?? 0), 0) + 1,
    [sales],
  );
  const subtotal = cart.reduce((sum, item) => sum + (item.product.sellingPrice * item.quantity), 0);
  const discountAmount = discountMode === 'percent'
    ? Math.min(subtotal, subtotal * (discountValue / 100))
    : Math.min(subtotal, discountValue);
  const taxableAmount = Math.max(0, subtotal - discountAmount);
  const taxAmount = taxMode === 'percent'
    ? Math.max(0, taxableAmount * (taxValue / 100))
    : Math.max(0, taxValue);
  const grandTotal = Math.max(0, taxableAmount + taxAmount + additionalCharges);
  const effectiveAmountPaid = paymentType === 'cash' ? (amountPaid > 0 ? amountPaid : grandTotal) : amountPaid;
  const amountDue = Math.max(0, grandTotal - effectiveAmountPaid);
  const derivedDiscountPercent = subtotal > 0 ? (discountAmount / subtotal) * 100 : 0;
  const derivedTaxPercent = taxableAmount > 0 ? (taxAmount / taxableAmount) * 100 : 0;

  const resetSaleForm = () => {
    setCart([]);
    setSelectedCustomerId(null);
    setCustomerDetails({ name: '', phone: '', address: '' });
    setPaymentType('cash');
    setAmountPaid(0);
    setDiscountMode('percent');
    setDiscountPercent(0);
    setDiscountValue(0);
    setTaxMode('percent');
    setTaxPercent(18);
    setTaxValue(18);
    setAdditionalCharges(0);
    setNotes('');
    setSearchTerm('');
    setBarcodeTerm('');
  };

  const handleCustomerSelect = (value: string) => {
    const customerId = value ? Number(value) : null;
    setSelectedCustomerId(customerId);

    if (!customerId) {
      setCustomerDetails({ name: '', phone: '', address: '' });
      return;
    }

    const customer = customers.find((item) => item.id === customerId);
    if (customer) {
      setCustomerDetails({
        name: customer.name || '',
        phone: customer.phone || '',
        address: customer.address || '',
      });
    }
  };

  const handleShareReceipt = async (sale: typeof sales[number]) => {
    try {
      const { shareInvoicePDF } = await import('../lib/pdfGenerator');
      await shareInvoicePDF(sale, business);
    } catch (error) {
      console.error('Share receipt failed:', error);
      const { generateInvoicePDF } = await import('../lib/pdfGenerator');
      generateInvoicePDF(sale, business);
      showToast('Sharing is not available on this device yet. Receipt has been downloaded instead.', 'info');
    }
  };

  const handlePrintReceipt = async (sale: typeof sales[number]) => {
    const { generateInvoicePDF } = await import('../lib/pdfGenerator');
    generateInvoicePDF(sale, business);
  };

  const handleBarcodeSubmit = () => {
    const code = barcodeTerm.trim();
    if (!code) return;

    const exactMatch = availableProducts.find((product) => (product.barcode || '').trim() === code);
    if (exactMatch) {
      addToCart(exactMatch);
      setBarcodeTerm('');
      showToast(`Added ${exactMatch.name} from barcode.`, 'success');
      return;
    }

    const fallbackMatches = availableProducts.filter((product) =>
      (product.barcode || '').toLowerCase().includes(code.toLowerCase()),
    );
    if (fallbackMatches.length === 1) {
      addToCart(fallbackMatches[0]);
      setBarcodeTerm('');
      showToast(`Added ${fallbackMatches[0].name} from barcode.`, 'success');
      return;
    }

    showToast('Barcode not found in inventory.', 'error');
  };

  const holdCurrentCart = async () => {
    if (!business?.id) return;
    if (cart.length === 0) {
      showToast('Add items to cart before holding a sale.', 'error');
      return;
    }

    const label =
      (await requestPrompt('Hold sale', 'Enter a short name for this held cart', customerDetails.name || `Hold ${heldCarts.length + 1}`))?.trim();
    if (!label) return;

    const now = Date.now();
    await db.heldCarts.add({
      businessId: business.id,
      label,
      customerId: selectedCustomerId ?? undefined,
      customerName: customerDetails.name.trim() || undefined,
      customerPhone: customerDetails.phone.trim() || undefined,
      customerAddress: customerDetails.address.trim() || undefined,
      items: cart.map((item) => ({
        productId: item.product.id!,
        quantity: item.quantity,
      })),
      paymentType,
      amountPaid,
      discountMode,
      discountValue,
      taxMode,
      taxValue,
      additionalCharges,
      notes: notes.trim(),
      createdAt: now,
      updatedAt: now,
    });

    await logAudit({
      businessId: business.id,
      module: 'sales',
      action: 'hold-cart',
      entityType: 'held-cart',
      summary: `Held cart "${label}"`,
      metadata: { items: cart.length, total: grandTotal },
      role: currentRole,
    });

    scheduleSyncToCloud();
    resetSaleForm();
    setIsAdding(false);
    showToast('Sale held successfully.', 'success');
  };

  const resumeHeldCart = async (heldCart: HeldCart) => {
    const resolvedItems = heldCart.items
      .map((item) => {
        const product = availableProducts.find((entry) => entry.id === item.productId);
        if (!product) return null;
        return {
          product,
          quantity: Math.min(item.quantity, Math.max(0, product.stockQuantity)),
        };
      })
      .filter((item): item is { product: Product; quantity: number } => Boolean(item) && item.quantity > 0);

    if (resolvedItems.length === 0) {
      showToast('Products in this held cart are no longer available in stock.', 'error');
      return;
    }

    setCart(resolvedItems);
    setSelectedCustomerId(heldCart.customerId ?? null);
    setCustomerDetails({
      name: heldCart.customerName || '',
      phone: heldCart.customerPhone || '',
      address: heldCart.customerAddress || '',
    });
    setPaymentType(heldCart.paymentType);
    setAmountPaid(heldCart.amountPaid);
    setDiscountMode(heldCart.discountMode);
    setDiscountPercent(heldCart.discountMode === 'percent' ? heldCart.discountValue : 0);
    setDiscountValue(heldCart.discountValue);
    setTaxMode(heldCart.taxMode);
    setTaxPercent(heldCart.taxMode === 'percent' ? heldCart.taxValue : 18);
    setTaxValue(heldCart.taxValue);
    setAdditionalCharges(heldCart.additionalCharges);
    setNotes(heldCart.notes || '');
    setIsAdding(true);

    await db.heldCarts.delete(heldCart.id!);
    if (business?.id) {
      await logAudit({
        businessId: business.id,
        module: 'sales',
        action: 'resume-cart',
        entityType: 'held-cart',
        entityId: heldCart.id,
        summary: `Resumed held cart "${heldCart.label}"`,
        role: currentRole,
      });
    }
    scheduleSyncToCloud();
    showToast(`Resumed ${heldCart.label}.`, 'success');
  };

  const deleteHeldCart = async (heldCart: HeldCart) => {
    const confirmed = await requestConfirm(
      'Delete held cart',
      `Remove held cart "${heldCart.label}"?`,
      'Delete',
    );
    if (!confirmed) return;

    await db.heldCarts.delete(heldCart.id!);
    if (business?.id) {
      await logAudit({
        businessId: business.id,
        module: 'sales',
        action: 'delete-held-cart',
        entityType: 'held-cart',
        entityId: heldCart.id,
        summary: `Deleted held cart "${heldCart.label}"`,
        role: currentRole,
      });
    }
    scheduleSyncToCloud();
    showToast('Held cart deleted.', 'success');
  };

  const openSaleReturn = (sale: typeof sales[number]) => {
    if (!can('sales.return')) {
      showToast('You do not have permission to return sales.', 'error');
      return;
    }
    if (!sale.id) return;
    if (saleReturnStatus.get(sale.id) === 'full') {
      showToast('This sale has already been fully returned.', 'info');
      return;
    }

    setReturningSale(sale);
    setSaleReturnQuantities({});
    setSaleReturnReason('');
  };

  const returningSaleRows = useMemo(() => {
    if (!returningSale?.id) return [];
    if (saleReturns.some((entry) => entry.originalSaleId === returningSale.id && (!entry.items || entry.items.length === 0))) {
      return returningSale.items.map((item, index) => ({ index, item, remainingQuantity: 0 }));
    }
    const returnedByProduct = new Map<number, number>();
    for (const entry of saleReturns.filter((item) => item.originalSaleId === returningSale.id)) {
      for (const item of entry.items || []) {
        returnedByProduct.set(item.productId, (returnedByProduct.get(item.productId) || 0) + item.quantity);
      }
    }

    return returningSale.items.map((item, index) => {
      const remainingReturned = returnedByProduct.get(item.productId) || 0;
      const usedOnThisRow = Math.min(item.quantity, remainingReturned);
      returnedByProduct.set(item.productId, Math.max(0, remainingReturned - usedOnThisRow));

      return {
        index,
        item,
        remainingQuantity: Math.max(0, item.quantity - usedOnThisRow),
      };
    });
  }, [returningSale, saleReturns]);

  const submitSaleReturn = async () => {
    if (!business?.id || !returningSale?.id) return;

    const selectedItems = returningSaleRows
      .map((row) => ({
        ...row.item,
        quantity: Math.min(row.remainingQuantity, Math.max(0, Number(saleReturnQuantities[row.index] || 0))),
      }))
      .filter((item) => item.quantity > 0);

    if (selectedItems.length === 0) {
      showToast('Choose at least one item quantity to return.', 'error');
      return;
    }

    const confirmed = await requestConfirm(
      'Return sale',
      `Return selected items from sale #${returningSale.invoiceNumber ?? returningSale.id}? Stock will be restored.`,
      'Return sale',
    );
    if (!confirmed) return;

    const now = Date.now();
    for (const item of selectedItems) {
      await applyStockChange({
        businessId: business.id,
        productId: item.productId,
        quantityChange: item.quantity,
        unitCost: item.unitCost ?? 0,
        reason: 'sale-return',
        referenceType: 'sale',
        referenceId: returningSale.id,
        note: `Returned sale #${returningSale.invoiceNumber ?? returningSale.id}`,
        date: now,
      });
    }

    const saleSubtotal =
      returningSale.subtotal ??
      returningSale.items.reduce((sum, item) => sum + item.price * item.quantity, 0);
    const returnedSubtotal = selectedItems.reduce((sum, item) => sum + item.price * item.quantity, 0);
    const returnedAmount =
      saleSubtotal > 0
        ? Number(((returningSale.totalAmount * returnedSubtotal) / saleSubtotal).toFixed(2))
        : returnedSubtotal;

    const returnId = await db.saleReturns.add({
      businessId: business.id,
      originalSaleId: returningSale.id,
      invoiceNumber: returningSale.invoiceNumber,
      customerId: returningSale.customerId,
      customerName: returningSale.customerName,
      items: selectedItems,
      totalAmount: returnedAmount,
      reason: saleReturnReason.trim() || 'Partial sale return',
      date: now,
      updatedAt: now,
    });

    if (returningSale.customerId && returningSale.paymentType === 'credit') {
      const customer = await db.customers.get(returningSale.customerId);
      if (customer) {
        const creditOutstanding = Math.max(0, returningSale.totalAmount - returningSale.amountPaid);
        const balanceReduction =
          returningSale.totalAmount > 0
            ? Math.min(creditOutstanding, (returnedAmount * creditOutstanding) / returningSale.totalAmount)
            : 0;
        await db.customers.update(customer.id!, {
          balance: Math.max(0, (customer.balance || 0) - balanceReduction),
          updatedAt: now,
        });
      }
    }

    await logAudit({
      businessId: business.id,
      module: 'sales',
      action: 'return-sale',
      entityType: 'sale',
      entityId: returningSale.id,
      summary: `Returned sale #${returningSale.invoiceNumber ?? returningSale.id}`,
      metadata: { returnId: Number(returnId), totalAmount: returnedAmount, items: selectedItems.length },
      role: currentRole,
    });

    scheduleSyncToCloud();
    setReturningSale(null);
    setSaleReturnQuantities({});
    setSaleReturnReason('');
    showToast('Sale return saved successfully.', 'success');
  };

  const addToCart = (product: Product) => {
    const existing = cart.find(item => item.product.id === product.id);
    if (existing) {
      if (existing.quantity < product.stockQuantity) {
        setCart(cart.map(item => 
          item.product.id === product.id ? { ...item, quantity: item.quantity + 1 } : item
        ));
      }
    } else {
      setCart([...cart, { product, quantity: 1 }]);
    }
  };

  const removeFromCart = (productId: number) => {
    setCart(cart.filter(item => item.product.id !== productId));
  };

  const updateQuantity = (productId: number, q: number) => {
    const item = cart.find(i => i.product.id === productId);
    if (!item) return;
    
    if (q <= 0) {
      removeFromCart(productId);
    } else if (q <= item.product.stockQuantity) {
      setCart(cart.map(i => i.product.id === productId ? { ...i, quantity: q } : i));
    }
  };

  const completeSale = async () => {
    if (!can('sales.manage')) {
      showToast('You do not have permission to record sales.', 'error');
      return;
    }
    if (cart.length === 0 || !business?.id) return;

    try {
      const saleDate = Date.now();
      const trimmedName = customerDetails.name.trim();
      const trimmedPhone = customerDetails.phone.trim();
      const trimmedAddress = customerDetails.address.trim();
      let resolvedCustomerId = selectedCustomerId;

      if (trimmedName) {
        if (resolvedCustomerId) {
          const existingCustomer = await db.customers.get(resolvedCustomerId);
          if (existingCustomer) {
            await db.customers.update(resolvedCustomerId, {
              name: trimmedName,
              phone: trimmedPhone,
              address: trimmedAddress,
              updatedAt: saleDate,
            });
          }
        } else {
          resolvedCustomerId = await db.customers.add({
            businessId: business.id,
            name: trimmedName,
            phone: trimmedPhone,
            address: trimmedAddress,
            balance: 0,
            updatedAt: saleDate,
          });
        }
      }

      const saleId = await db.sales.add({
        businessId: business.id,
        customerId: resolvedCustomerId || undefined,
        customerName: trimmedName || undefined,
        customerPhone: trimmedPhone || undefined,
        customerAddress: trimmedAddress || undefined,
        items: cart.map(i => ({
          productId: i.product.id!,
          name: i.product.name,
          quantity: i.quantity,
          price: i.product.sellingPrice,
          unitCost: i.product.buyingPrice,
        })),
        invoiceNumber: nextInvoiceNumber,
        subtotal,
        discountMode,
        taxMode,
        discountPercent: discountMode === 'percent' ? discountValue : Number(derivedDiscountPercent.toFixed(2)),
        discountAmount,
        taxPercent: taxMode === 'percent' ? taxValue : Number(derivedTaxPercent.toFixed(2)),
        taxAmount,
        additionalCharges,
        notes: notes.trim(),
        totalAmount: grandTotal,
        amountPaid: effectiveAmountPaid,
        paymentType,
        date: saleDate,
        updatedAt: saleDate
      });

      for (const item of cart) {
        await applyStockChange({
          businessId: business.id,
          productId: item.product.id!,
          quantityChange: -item.quantity,
          unitCost: item.product.buyingPrice,
          reason: 'sale',
          referenceType: 'sale',
          referenceId: Number(saleId),
          note: `Sale #${nextInvoiceNumber}`,
          date: saleDate,
        });
      }

      // Update Customer Balance if credit
      if (resolvedCustomerId && paymentType === 'credit') {
        const customer = await db.customers.get(resolvedCustomerId);
        if (customer) {
          const debtAmount = grandTotal - effectiveAmountPaid;
          await db.customers.update(resolvedCustomerId, {
            balance: (customer.balance || 0) + debtAmount,
            updatedAt: saleDate
          });
        }
      }

      await logAudit({
        businessId: business.id,
        module: 'sales',
        action: 'create-sale',
        entityType: 'sale',
        entityId: Number(saleId),
        summary: `Created sale #${nextInvoiceNumber}`,
        metadata: { totalAmount: grandTotal, paymentType, items: cart.length },
        role: currentRole,
      });

      // Reset
      scheduleSyncToCloud();
      resetSaleForm();
      setIsAdding(false);
      
      showToast(`${t('receipt')} saved successfully.`, 'success');
    } catch (err) {
      console.error(err);
      showToast('Failed to complete sale.', 'error');
    }
  };

  const savePaymentIn = async () => {
    if (!can('sales.manage')) {
      showToast('You do not have permission to record payments.', 'error');
      return;
    }
    if (!business?.id) return;
    const amount = Number(paymentInForm.amount);
    if (amount <= 0) {
      showToast('Weka amount sahihi.', 'error');
      return;
    }

    const customer = customers.find((entry) => entry.id === Number(paymentInForm.customerId));
    const now = Date.now();

    const paymentId = await db.paymentIns.add({
      businessId: business.id,
      customerId: customer?.id,
      customerName: customer?.name || '',
      title: paymentInForm.title.trim() || customer?.name || 'Payment In',
      amount,
      note: paymentInForm.note.trim(),
      date: now,
      updatedAt: now,
    });

    if (customer?.id && customer.balance > 0) {
      await db.customers.update(customer.id, {
        balance: Math.max(0, customer.balance - amount),
        updatedAt: now,
      });
    }

    await logAudit({
      businessId: business.id,
      module: 'sales',
      action: 'payment-in',
      entityType: 'payment',
      entityId: Number(paymentId),
      summary: `Recorded payment in of ${amount}`,
      metadata: { customerId: customer?.id, amount },
      role: currentRole,
    });

    scheduleSyncToCloud();
    setPaymentInForm({ customerId: '', title: '', amount: '', note: '' });
    setIsAddingPaymentIn(false);
    showToast('Payment In saved successfully.', 'success');
  };

  const checkoutPanel = cart.length > 0 ? (
    <div className="fixed bottom-[5.75rem] left-3 right-3 z-40 max-h-[calc(100vh-8.5rem)] overflow-y-auto rounded-[28px] border border-white/80 bg-white/96 p-4 pb-5 shadow-[0_24px_60px_rgba(15,23,42,0.18)] backdrop-blur-xl lg:sticky lg:top-24 lg:max-h-none lg:overflow-visible">
      <div className="flex items-center justify-between">
        <span className="font-medium text-slate-500">{t('total')}</span>
        <span className="text-2xl font-black text-secondary">{formatCurrency(grandTotal)}</span>
      </div>

      <div className="mt-4 flex space-x-2">
        <button
          onClick={() => setPaymentType('cash')}
          className={cn(
            'flex-1 rounded-xl border-2 py-3 flex flex-col items-center justify-center transition-all',
            paymentType === 'cash' ? 'border-primary bg-emerald-50 text-primary' : 'border-slate-100 bg-slate-50 text-slate-500',
          )}
        >
          <Banknote className="mb-1 h-5 w-5" />
          <span className="text-xs font-bold uppercase">{t('paid')} (Cash)</span>
        </button>
        <button
          onClick={() => setPaymentType('credit')}
          className={cn(
            'flex-1 rounded-xl border-2 py-3 flex flex-col items-center justify-center transition-all',
            paymentType === 'credit' ? 'border-amber-500 bg-amber-50 text-amber-700' : 'border-slate-100 bg-slate-50 text-slate-500',
          )}
        >
          <CreditCard className="mb-1 h-5 w-5" />
          <span className="text-xs font-bold uppercase">{t('credit')}</span>
        </button>
      </div>

      <div className="mt-5 border-t border-slate-200 pt-4">
        <p className="mb-3 text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">Customer Details</p>
        <div className="space-y-3">
          <select
            value={selectedCustomerId ?? ''}
            onChange={(e) => handleCustomerSelect(e.target.value)}
            className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 outline-none"
          >
            <option value="">Chagua mteja aliyepo au andika mpya</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>{c.name} ({c.phone || 'No phone'})</option>
            ))}
          </select>
          <input
            type="text"
            placeholder="Jina la mteja"
            value={customerDetails.name}
            onChange={(e) => setCustomerDetails((current) => ({ ...current, name: e.target.value }))}
            className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 outline-none"
          />
          <input
            type="text"
            placeholder="Namba ya simu"
            value={customerDetails.phone}
            onChange={(e) => setCustomerDetails((current) => ({ ...current, phone: e.target.value }))}
            className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 outline-none"
          />
          <textarea
            placeholder="Anwani ya mteja"
            value={customerDetails.address}
            onChange={(e) => setCustomerDetails((current) => ({ ...current, address: e.target.value }))}
            className="min-h-[82px] w-full rounded-xl border border-slate-200 bg-slate-50 p-3 outline-none"
          />
        </div>
      </div>

      <div className="mt-4 space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-3">
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-3">
            <label className="text-sm font-medium text-slate-600">Discount</label>
            <div className="flex rounded-xl bg-white p-1 shadow-sm">
              <button
                type="button"
                onClick={() => {
                  setDiscountMode('percent');
                  setDiscountPercent(discountValue);
                }}
                className={cn(
                  'rounded-lg px-3 py-1.5 text-xs font-bold uppercase',
                  discountMode === 'percent' ? 'bg-slate-900 text-white' : 'text-slate-500',
                )}
              >
                Percent
              </button>
              <button
                type="button"
                onClick={() => setDiscountMode('amount')}
                className={cn(
                  'rounded-lg px-3 py-1.5 text-xs font-bold uppercase',
                  discountMode === 'amount' ? 'bg-slate-900 text-white' : 'text-slate-500',
                )}
              >
                Amount
              </button>
            </div>
          </div>
          <div className="grid grid-cols-[1fr_7rem] items-center gap-3">
            <span className="text-xs text-slate-500">
              {discountMode === 'percent' ? 'Weka asilimia ya discount' : 'Weka kiasi cha discount'}
            </span>
            <input
              type="number"
              min={0}
              max={discountMode === 'percent' ? 100 : undefined}
              value={discountValue}
              onChange={(e) => {
                const value = Number(e.target.value) || 0;
                setDiscountValue(value);
                if (discountMode === 'percent') setDiscountPercent(value);
              }}
              className="rounded-xl border border-slate-200 bg-white p-2 text-right outline-none"
            />
          </div>
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-3">
            <label className="text-sm font-medium text-slate-600">Tax</label>
            <div className="flex rounded-xl bg-white p-1 shadow-sm">
              <button
                type="button"
                onClick={() => {
                  setTaxMode('percent');
                  setTaxPercent(taxValue);
                }}
                className={cn(
                  'rounded-lg px-3 py-1.5 text-xs font-bold uppercase',
                  taxMode === 'percent' ? 'bg-slate-900 text-white' : 'text-slate-500',
                )}
              >
                Percent
              </button>
              <button
                type="button"
                onClick={() => setTaxMode('amount')}
                className={cn(
                  'rounded-lg px-3 py-1.5 text-xs font-bold uppercase',
                  taxMode === 'amount' ? 'bg-slate-900 text-white' : 'text-slate-500',
                )}
              >
                Amount
              </button>
            </div>
          </div>
          <div className="grid grid-cols-[1fr_7rem] items-center gap-3">
            <span className="text-xs text-slate-500">
              {taxMode === 'percent' ? 'Weka asilimia ya tax' : 'Weka kiasi cha tax'}
            </span>
            <input
              type="number"
              min={0}
              value={taxValue}
              onChange={(e) => {
                const value = Number(e.target.value) || 0;
                setTaxValue(value);
                if (taxMode === 'percent') setTaxPercent(value);
              }}
              className="rounded-xl border border-slate-200 bg-white p-2 text-right outline-none"
            />
          </div>
        </div>
        <div className="grid grid-cols-[1fr_7rem] items-center gap-3">
          <label className="text-sm font-medium text-slate-600">Additional Charges</label>
          <input
            type="number"
            min={0}
            value={additionalCharges}
            onChange={(e) => setAdditionalCharges(Number(e.target.value) || 0)}
            className="rounded-xl border border-slate-200 bg-white p-2 text-right outline-none"
          />
        </div>
      </div>

      <div className="mt-4 space-y-3 rounded-2xl bg-amber-50/70 p-3">
        <input
          type="number"
          placeholder={t('paid') + ' Amount'}
          value={amountPaid || ''}
          onChange={(e) => setAmountPaid(Number(e.target.value) || 0)}
          className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 outline-none"
        />
        <div className="grid gap-2 text-sm text-slate-700">
          <div className="flex items-center justify-between">
            <span>Subtotal</span>
            <span className="font-semibold">{formatCurrency(subtotal)}</span>
          </div>
          <div className="flex items-center justify-between">
            <span>Discount</span>
            <span className="font-semibold">{formatCurrency(discountAmount)}</span>
          </div>
          <div className="flex items-center justify-between">
            <span>Tax</span>
            <span className="font-semibold">{formatCurrency(taxAmount)}</span>
          </div>
          {additionalCharges > 0 && (
            <div className="flex items-center justify-between">
              <span>Additional</span>
              <span className="font-semibold">{formatCurrency(additionalCharges)}</span>
            </div>
          )}
          <div className="flex items-center justify-between border-t border-amber-200 pt-2 text-base font-bold text-slate-900">
            <span>Total Amount</span>
            <span>{formatCurrency(grandTotal)}</span>
          </div>
          {amountDue > 0 && (
            <div className="flex items-center justify-between text-amber-800">
              <span className="font-bold">Balance Due</span>
              <span className="font-bold">{formatCurrency(amountDue)}</span>
            </div>
          )}
        </div>
      </div>

      <div className="mt-4 space-y-3">
        <textarea
          placeholder="Notes or Remarks"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          className="min-h-[96px] w-full rounded-2xl border border-slate-200 bg-slate-50 p-3 outline-none"
        />
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-2">
        <button type="button" onClick={() => void holdCurrentCart()} className="w-full rounded-2xl border border-slate-200 bg-white py-4 text-sm font-black text-slate-700">
          Hold Sale
        </button>
        <button onClick={completeSale} className="btn-primary w-full py-4 text-lg">
          {t('save')} {t('sales')}
        </button>
      </div>
    </div>
  ) : null;

  if (isAddingPaymentIn) {
    return (
      <div className="space-y-5">
        <div className="card rounded-[28px] p-5">
          <div className="flex items-center justify-between">
            <button type="button" onClick={() => setIsAddingPaymentIn(false)} className="text-slate-500">
              <X className="h-5 w-5" />
            </button>
            <h2 className="text-lg font-black text-slate-900">Add Payment In</h2>
            <div className="w-5"></div>
          </div>
          <div className="mt-5 grid gap-4 md:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-sm text-slate-500">Receipt Number</p>
              <p className="mt-2 text-2xl font-black text-slate-900">{paymentIns.length + 1}</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-sm text-slate-500">Date</p>
              <div className="mt-2 flex items-center justify-between">
                <p className="text-2xl font-black text-slate-900">{formatDate(Date.now())}</p>
                <CalendarDays className="h-5 w-5 text-slate-400" />
              </div>
            </div>
          </div>
          <div className="mt-5 space-y-4">
            <select
              value={paymentInForm.customerId}
              onChange={(e) => setPaymentInForm((current) => ({ ...current, customerId: e.target.value, title: current.title || customers.find((c) => String(c.id) === e.target.value)?.name || '' }))}
              className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3"
            >
              <option value="">Select customer (optional)</option>
              {customers.map((customer) => (
                <option key={customer.id} value={customer.id}>{customer.name}</option>
              ))}
            </select>
            <input
              value={paymentInForm.title}
              onChange={(e) => setPaymentInForm((current) => ({ ...current, title: e.target.value }))}
              placeholder="Title"
              className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3"
            />
            <input
              type="number"
              value={paymentInForm.amount}
              onChange={(e) => setPaymentInForm((current) => ({ ...current, amount: e.target.value }))}
              placeholder="Total Amount"
              className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3"
            />
            <textarea
              value={paymentInForm.note}
              onChange={(e) => setPaymentInForm((current) => ({ ...current, note: e.target.value }))}
              placeholder="Note"
              className="min-h-[96px] w-full rounded-xl border border-slate-200 bg-white px-4 py-3"
            />
            <button type="button" onClick={savePaymentIn} className="btn-primary w-full py-4 text-lg">
              Save
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (returningSale) {
    return (
      <div className="space-y-5">
        <div className="card rounded-[28px] p-5">
          <div className="flex items-center justify-between">
            <button type="button" onClick={() => setReturningSale(null)} className="text-slate-500">
              <X className="h-5 w-5" />
            </button>
            <h2 className="text-lg font-black text-slate-900">Return Sale #{returningSale.invoiceNumber ?? returningSale.id}</h2>
            <div className="w-5"></div>
          </div>

          <div className="mt-5 rounded-2xl border border-amber-100 bg-amber-50/70 p-4">
            <p className="text-sm text-slate-500">Customer</p>
            <p className="mt-1 text-xl font-black text-slate-900">{returningSale.customerName || 'Cash Sale'}</p>
            <p className="mt-2 text-sm text-slate-500">Original total: {formatCurrency(returningSale.totalAmount)}</p>
          </div>

          <div className="mt-5 space-y-3">
            {returningSaleRows.map((row) => (
              <div key={`${row.item.productId}-${row.index}`} className="rounded-2xl border border-slate-200 bg-white p-4">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="font-black text-slate-900">{row.item.name}</p>
                    <p className="mt-1 text-sm text-slate-500">
                      Sold: {row.item.quantity} • Remaining returnable: {row.remainingQuantity}
                    </p>
                    <p className="mt-1 text-sm font-semibold text-slate-700">{formatCurrency(row.item.price)} each</p>
                  </div>
                  <input
                    type="number"
                    min={0}
                    max={row.remainingQuantity}
                    value={saleReturnQuantities[row.index] ?? ''}
                    onChange={(event) =>
                      setSaleReturnQuantities((current) => ({
                        ...current,
                        [row.index]: Math.min(row.remainingQuantity, Math.max(0, Number(event.target.value) || 0)),
                      }))
                    }
                    className="w-24 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-right font-bold text-slate-900"
                  />
                </div>
              </div>
            ))}
          </div>

          <textarea
            value={saleReturnReason}
            onChange={(event) => setSaleReturnReason(event.target.value)}
            placeholder="Reason for return"
            className="mt-5 min-h-[96px] w-full rounded-2xl border border-slate-200 bg-slate-50 p-4"
          />

          <button type="button" onClick={() => void submitSaleReturn()} className="btn-primary mt-5 w-full py-4 text-lg">
            Save Return
          </button>
        </div>
      </div>
    );
  }

  if (isSalesLoading) {
    return (
      <div className="space-y-5">
        <div className="card">
          <div className="skeleton h-12 w-full"></div>
          <div className="mt-4 skeleton h-14 w-full"></div>
        </div>
        <div className="grid gap-3">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="card">
              <div className="skeleton h-5 w-32"></div>
              <div className="mt-3 skeleton h-4 w-40"></div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (isAdding) {
    return (
      <div className="space-y-6 pb-[26rem] lg:pb-8">
        <div className="flex justify-between items-center">
          <h2 className="text-xl font-bold text-secondary">{t('addSale')}</h2>
          <div className="flex items-center gap-2">
            <button type="button" className="rounded-full p-2 text-slate-400">
              <CircleHelp className="w-5 h-5" />
            </button>
            <button onClick={() => setIsAdding(false)} className="text-slate-400 p-2">
              <X className="w-6 h-6" />
            </button>
          </div>
        </div>
        <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_28rem] lg:items-start lg:gap-6">
          <div className="space-y-6 lg:min-w-0">
            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-[24px] border border-slate-200/70 bg-white/90 p-5 shadow-[0_10px_35px_rgba(15,23,42,0.06)]">
                <p className="text-sm text-slate-500">Invoice Number</p>
                <div className="mt-2 flex items-center gap-2 text-3xl font-black text-slate-900">
                  <span>{nextInvoiceNumber}</span>
                </div>
              </div>
              <div className="rounded-[24px] border border-slate-200/70 bg-white/90 p-5 shadow-[0_10px_35px_rgba(15,23,42,0.06)]">
                <p className="text-sm text-slate-500">Date</p>
                <div className="mt-2 flex items-center justify-between">
                  <span className="text-2xl font-black text-slate-900">{formatDate(Date.now())}</span>
                  <CalendarDays className="h-5 w-5 text-slate-400" />
                </div>
              </div>
            </div>

            <div className="rounded-[24px] border border-slate-200/70 bg-white/90 p-5 shadow-[0_10px_35px_rgba(15,23,42,0.06)]">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-lg font-black text-slate-700">
                    {(customerDetails.name || business?.ownerName || 'M').trim().charAt(0).toUpperCase()}
                  </div>
                  <div>
                    <p className="text-xl font-bold text-slate-900">{customerDetails.name || 'Walk-in customer'}</p>
                    {amountDue > 0 && <p className="mt-1 text-lg text-slate-600">{formatCurrency(amountDue)}</p>}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => productsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                  className="inline-flex items-center gap-2 rounded-full border border-teal-200 bg-teal-50 px-4 py-2 text-sm font-bold text-teal-600"
                >
                  <RefreshCcw className="h-4 w-4" />
                  Change
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => productsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
              className="flex w-full items-center justify-center gap-2 rounded-[22px] border border-slate-200 bg-white px-4 py-4 text-lg font-bold text-teal-600 shadow-[0_8px_24px_rgba(15,23,42,0.05)]"
            >
              <Plus className="h-5 w-5" />
              Add Items
            </button>

            <div ref={productsSectionRef} className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-[10px] font-black uppercase tracking-[0.24em] text-slate-400">Available Stock</p>
                <span className="text-xs font-bold text-slate-500">{products.length} items</span>
              </div>

              <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_14rem]">
                <div className="relative">
                  <ScanLine className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Scan barcode here..."
                    value={barcodeTerm}
                    onChange={(e) => setBarcodeTerm(e.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        handleBarcodeSubmit();
                      }
                    }}
                    className="w-full rounded-xl border border-slate-200 bg-white py-3 pl-10 pr-4 outline-none focus:ring-2 focus:ring-primary/20"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleBarcodeSubmit}
                  className="rounded-xl bg-slate-900 px-4 py-3 text-sm font-black text-white"
                >
                  Add by Barcode
                </button>
              </div>

              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Search products by name..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white py-3 pl-10 pr-4 outline-none focus:ring-2 focus:ring-primary/20"
                />

                {searchTerm && products.length > 0 && (
                  <div className="absolute left-0 right-0 top-full z-50 mt-2 overflow-hidden rounded-xl border border-slate-100 bg-white shadow-xl">
                    {products.map((p) => (
                      <button
                        key={p.id}
                        onClick={() => { addToCart(p); setSearchTerm(''); }}
                        className="flex w-full items-center justify-between border-b border-slate-50 p-4 text-left hover:bg-slate-50 last:border-0"
                      >
                        <div>
                          <p className="font-bold text-slate-800">{p.name}</p>
                          <p className="text-xs text-slate-500">{p.stockQuantity} in stock{p.barcode ? ` • ${p.barcode}` : ''}</p>
                        </div>
                        <p className="font-bold text-primary">{formatCurrency(p.sellingPrice)}</p>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
                {products.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => addToCart(p)}
                    className="rounded-[22px] border border-slate-200/70 bg-white p-4 text-left shadow-[0_8px_24px_rgba(15,23,42,0.05)] transition hover:-translate-y-0.5 hover:border-teal-200 hover:bg-teal-50/40"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-black text-slate-900">{p.name}</p>
                        <p className="mt-1 text-[10px] font-black uppercase tracking-[0.18em] text-slate-400">
                          {p.category}{p.barcode ? ` • ${p.barcode}` : ''}
                        </p>
                      </div>
                      <div className="rounded-xl bg-slate-100 px-2 py-1 text-[10px] font-black text-slate-600">
                        {p.stockQuantity}
                      </div>
                    </div>
                    <div className="mt-4 flex items-end justify-between">
                      <div>
                        <p className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-400">Selling Price</p>
                        <p className="mt-1 text-base font-black text-teal-700">{formatCurrency(p.sellingPrice)}</p>
                      </div>
                      <span className="rounded-full bg-teal-600 px-3 py-1 text-[10px] font-black uppercase tracking-[0.16em] text-white">
                        Add
                      </span>
                    </div>
                  </button>
                ))}
              </div>

              {products.length === 0 && (
                <div className="rounded-2xl border border-dashed border-slate-200 bg-white px-4 py-10 text-center">
                  <p className="text-sm font-bold text-slate-700">No sellable products available</p>
                  <p className="mt-2 text-sm text-slate-500">
                    Add inventory or restock products first so the POS can show available stock here.
                  </p>
                </div>
              )}
            </div>

            <div className="rounded-[24px] border border-slate-200/70 bg-white/90 p-5 shadow-[0_10px_35px_rgba(15,23,42,0.06)]">
              <div className="mb-4 flex items-center justify-between">
                <h3 className="text-lg font-black text-slate-900">Billing Items ({cart.length})</h3>
                <span className="text-2xl leading-none text-slate-400">-</span>
              </div>
              <div className="space-y-4">
              {cart.map((item) => (
                <div key={item.product.id} className="border-b border-slate-100 pb-4 last:border-b-0 last:pb-0">
                  <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <h4 className="truncate text-xl font-medium text-slate-900">{item.product.name}</h4>
                    <p className="mt-2 text-sm text-slate-500">{item.quantity} x {formatCurrency(item.product.sellingPrice)} = {formatCurrency(item.product.sellingPrice * item.quantity)}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-2xl font-medium text-slate-900">{formatCurrency(item.product.sellingPrice * item.quantity)}</p>
                    <div className="mt-3 flex items-center justify-end gap-2">
                      <button type="button" className="text-slate-400">
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button onClick={() => removeFromCart(item.product.id!)} className="text-rose-500">
                        <Trash2 className="h-5 w-5" strokeWidth={1.5} />
                      </button>
                    </div>
                  </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <div className="mt-3 flex items-center overflow-hidden rounded-xl bg-slate-100">
                      <button onClick={() => updateQuantity(item.product.id!, item.quantity - 1)} className="px-4 py-2 text-lg font-black text-slate-700">-</button>
                      <span className="w-10 text-center text-sm font-black text-slate-900">{item.quantity}</span>
                      <button onClick={() => updateQuantity(item.product.id!, item.quantity + 1)} className="px-4 py-2 text-lg font-black text-slate-700">+</button>
                    </div>
                  </div>
                </div>
              ))}

              {cart.length === 0 && (
                <div className="rounded-2xl border-2 border-dashed border-slate-200 py-10 text-center text-slate-400">
                  Add items to start selling
                </div>
              )}
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-4 text-lg">
                <span className="text-slate-500">Subtotal</span>
                <span className="font-bold text-slate-900">{formatCurrency(subtotal)}</span>
              </div>
            </div>
          </div>
          <div className="hidden lg:block">{checkoutPanel}</div>
        </div>
        <div className="lg:hidden">{checkoutPanel}</div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-bold text-secondary">Transactions</h2>
        <button type="button" className="rounded-xl bg-white p-3 text-teal-600 shadow-sm">
          <Settings2 className="h-5 w-5" />
        </button>
      </div>

      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          type="text"
          placeholder="Search transactions..."
          value={listSearch}
          onChange={(e) => setListSearch(e.target.value)}
          className="w-full rounded-2xl border border-slate-200 bg-white py-3 pl-10 pr-4"
        />
      </div>

      <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white px-4 py-3">
        <div className="inline-flex items-center gap-2 text-sm text-slate-700">
          <CalendarDays className="h-4 w-4 text-slate-400" />
          <span>{dateFilter === 'all' ? 'All Time' : dateFilter === 'today' ? 'Today' : dateFilter === 'week' ? 'This Week' : 'This Month'}</span>
        </div>
        <select value={dateFilter} onChange={(e) => setDateFilter(e.target.value as 'all' | 'today' | 'week' | 'month')} className="bg-transparent text-xs font-bold uppercase tracking-[0.18em] text-teal-600 outline-none">
          <option value="all">Change</option>
          <option value="today">Today</option>
          <option value="week">This Week</option>
          <option value="month">This Month</option>
        </select>
      </div>

      {heldCarts.length > 0 && (
        <div className="space-y-3 rounded-[24px] border border-amber-100 bg-amber-50/60 p-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.2em] text-amber-700">Held Sales</p>
              <p className="mt-1 text-sm text-slate-600">Resume any pending cart below.</p>
            </div>
            <span className="rounded-full bg-white px-3 py-1 text-xs font-black text-amber-700">{heldCarts.length}</span>
          </div>

          <div className="space-y-2">
            {heldCarts.slice(0, 4).map((heldCart) => (
              <div key={heldCart.id} className="flex items-center justify-between rounded-2xl bg-white px-4 py-3 shadow-sm">
                <div className="min-w-0">
                  <p className="truncate font-black text-slate-900">{heldCart.label}</p>
                  <p className="mt-1 text-xs text-slate-500">
                    {heldCart.items.length} items • {heldCart.customerName || 'Walk-in customer'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void resumeHeldCart(heldCart)}
                    className="rounded-xl bg-slate-900 px-3 py-2 text-xs font-black text-white"
                  >
                    Resume
                  </button>
                  <button
                    type="button"
                    onClick={() => void deleteHeldCart(heldCart)}
                    className="rounded-xl p-2 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="space-y-3">
        {transactions.map((transaction) => (
          <div key={transaction.id} className="card flex items-center justify-between">
            <div className="flex-1">
              <p className="text-[10px] uppercase tracking-[0.16em] text-slate-400">{transaction.subtitle}</p>
              <p className="mt-1 font-bold text-slate-900">{transaction.title}</p>
              <p className="mt-1 text-xs text-slate-400">{formatDate(transaction.date)}</p>
            </div>
            <div className="text-right">
              <p className="font-black text-secondary">{formatCurrency(transaction.amount)}</p>
              {transaction.status && (
                <p className={cn(
                  'mt-1 text-[10px] font-bold',
                  transaction.status === 'Paid' || transaction.status === 'Settled' ? 'text-emerald-600' : 'text-amber-600',
                )}>
                  {transaction.status}
                </p>
              )}
              {transaction.type === 'sale' && (
                <div className="mt-1 flex items-center justify-end gap-2">
                  {saleReturnStatus.get(transaction.raw.id!) !== 'full' && (
                    <button
                      onClick={() => openSaleReturn(transaction.raw)}
                      className="p-1.5 text-slate-400 hover:text-amber-600 transition-colors"
                    >
                      <RotateCcw className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    onClick={() => void handlePrintReceipt(transaction.raw)}
                    className="p-1.5 text-slate-400 hover:text-primary transition-colors"
                  >
                    <Printer className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => void handleShareReceipt(transaction.raw)}
                    className="p-1.5 text-slate-400 hover:text-primary"
                  >
                    <Share2 className="w-4 h-4" />
                  </button>
                </div>
              )}
              {transaction.type === 'sale' && saleReturnStatus.get(transaction.raw.id!) && (
                <p className="mt-1 text-[10px] font-bold uppercase tracking-[0.18em] text-rose-600">
                  {saleReturnStatus.get(transaction.raw.id!) === 'full' ? 'Returned' : 'Partially Returned'}
                </p>
              )}
            </div>
          </div>
        ))}

        {transactions.length === 0 && (
          <div className="card overflow-hidden rounded-[28px] border border-dashed border-slate-200 bg-white py-16 text-center">
             <div className="w-16 h-16 bg-slate-100 rounded-full flex items-center justify-center mx-auto text-slate-300">
                <ShoppingCart className="w-8 h-8" />
            </div>
            <h3 className="mt-5 text-xl font-black text-slate-900">No transactions yet</h3>
            <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-500">
              Start with a new sale, receive customer payment, or add stock first. Your latest business activity will appear here automatically.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button type="button" onClick={() => setIsAdding(true)} className="btn-primary px-5 py-3">
                <Plus className="h-4 w-4" />
                <span>New Sale</span>
              </button>
              <button type="button" onClick={() => setIsAddingPaymentIn(true)} className="rounded-[20px] border border-slate-200 bg-white px-5 py-3 text-sm font-black text-slate-700">
                Payment In
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="fixed bottom-24 left-4 right-4 z-40 flex gap-3 md:left-auto md:right-6 md:w-[24rem]">
        <button
          type="button"
          onClick={() => setIsAddingPaymentIn(true)}
          className="flex-1 rounded-2xl bg-emerald-500 px-4 py-4 text-sm font-black text-white shadow-[0_14px_30px_rgba(16,185,129,0.24)]"
        >
          <span className="inline-flex items-center gap-2"><Wallet2 className="h-4 w-4" />Payment In</span>
        </button>
        <button
          type="button"
          onClick={() => setIsAdding(true)}
          className="flex-1 rounded-2xl bg-blue-500 px-4 py-4 text-sm font-black text-white shadow-[0_14px_30px_rgba(59,130,246,0.24)]"
        >
          <span className="inline-flex items-center gap-2"><Plus className="h-4 w-4" />New Sale</span>
        </button>
      </div>
    </div>
  );
};
