import { collection, doc, getDocs, writeBatch } from 'firebase/firestore';
import { auth, db as firestore, isFirebaseEnabled, OperationType, handleFirestoreError } from './firebase';
import { db as dexie, AuditLog, Business, BusinessMemberRole, CashSession, Customer, Expense, HeldCart, PaymentIn, Product, Purchase, PurchaseReturn, Sale, SaleReturn, StockMovement, Supplier } from '../db';

let syncTimer: ReturnType<typeof setTimeout> | null = null;
let restorePromise: Promise<void> | null = null;

export interface RestoreStatus {
  state: 'idle' | 'restoring' | 'success' | 'empty' | 'error';
  message: string;
  restoredCollections: number;
  restoredRecords: number;
  checkedAt: number | null;
}

const restoreStatusListeners = new Set<(status: RestoreStatus) => void>();

let lastRestoreStatus: RestoreStatus = {
  state: 'idle',
  message: 'Cloud restore has not run yet.',
  restoredCollections: 0,
  restoredRecords: 0,
  checkedAt: null,
};

const setRestoreStatus = (status: RestoreStatus) => {
  lastRestoreStatus = status;
  restoreStatusListeners.forEach((listener) => listener(status));
};

export const getRestoreStatus = () => lastRestoreStatus;

export const subscribeRestoreStatus = (listener: (status: RestoreStatus) => void) => {
  restoreStatusListeners.add(listener);
  listener(lastRestoreStatus);
  return () => {
    restoreStatusListeners.delete(listener);
  };
};

const syncCollection = async <T extends { id?: number; updatedAt: number }>(
  userId: string,
  collectionName: string,
  records: T[],
  mapRecord: (record: T) => Record<string, unknown>,
) => {
  const collectionRef = collection(firestore!, 'users', userId, collectionName);

  if (records.length === 0) {
    return;
  }

  const batch = writeBatch(firestore!);
  records.forEach((record) => {
    const recordId = String(record.id ?? record.updatedAt);
    batch.set(doc(firestore!, 'users', userId, collectionName, recordId), mapRecord(record));
  });

  await batch.commit().catch((e) =>
    handleFirestoreError(e, OperationType.WRITE, `users/${userId}/${collectionName}`),
  );
};

export const syncToCloud = async (userId: string) => {
  if (!isFirebaseEnabled) return;

  try {
    // Sync Businesses
    const businesses = await dexie.businesses.toArray();
    await syncCollection(userId, 'businesses', businesses, (b) => ({
        name: b.name,
        ownerName: b.ownerName || '',
        phone: b.phone,
        address: b.address,
        currency: b.currency,
        ownerEmail: b.ownerEmail,
        updatedAt: b.updatedAt
    }));

    // Sync Products
    const products = await dexie.products.toArray();
    await syncCollection(userId, 'products', products, (p) => ({
        businessId: p.businessId,
        name: p.name,
        category: p.category,
        barcode: p.barcode || '',
        itemType: p.itemType || 'product',
        unit: p.unit || 'PCS',
        buyingPrice: p.buyingPrice,
        sellingPrice: p.sellingPrice,
        wholesalePrice: p.wholesalePrice,
        stockQuantity: p.stockQuantity,
        lowStockAlert: p.lowStockAlert,
        lowStockEnabled: p.lowStockEnabled ?? true,
        updatedAt: p.updatedAt
    }));

    // Sync Sales
    const sales = await dexie.sales.toArray();
    await syncCollection(userId, 'sales', sales, (s) => ({
        businessId: s.businessId,
        invoiceNumber: s.invoiceNumber ?? null,
        discountMode: s.discountMode ?? 'percent',
        taxMode: s.taxMode ?? 'percent',
        items: s.items,
        subtotal: s.subtotal ?? s.totalAmount,
        discountPercent: s.discountPercent ?? 0,
        discountAmount: s.discountAmount ?? 0,
        taxPercent: s.taxPercent ?? 0,
        taxAmount: s.taxAmount ?? 0,
        additionalCharges: s.additionalCharges ?? 0,
        notes: s.notes || '',
        totalAmount: s.totalAmount,
        amountPaid: s.amountPaid,
        paymentType: s.paymentType,
        customerId: s.customerId ?? null,
        customerName: s.customerName || '',
        customerPhone: s.customerPhone || '',
        customerAddress: s.customerAddress || '',
        date: s.date,
        updatedAt: s.updatedAt
    }));

    const saleReturns = await dexie.saleReturns.toArray();
    await syncCollection(userId, 'saleReturns', saleReturns, (entry) => ({
      businessId: entry.businessId,
      originalSaleId: entry.originalSaleId,
      invoiceNumber: entry.invoiceNumber ?? null,
      customerId: entry.customerId ?? null,
      customerName: entry.customerName || '',
      items: entry.items || [],
      totalAmount: entry.totalAmount,
      reason: entry.reason || '',
      date: entry.date,
      updatedAt: entry.updatedAt,
    }));

    // Sync Expenses
    const expenses = await dexie.expenses.toArray();
    await syncCollection(userId, 'expenses', expenses, (expense) => ({
      businessId: expense.businessId,
      category: expense.category,
      amount: expense.amount,
      date: expense.date,
      note: expense.note || '',
      billPhoto: expense.billPhoto || '',
      updatedAt: expense.updatedAt,
    }));

    // Sync Payment In
    const paymentIns = await dexie.paymentIns.toArray();
    await syncCollection(userId, 'paymentIns', paymentIns, (payment) => ({
      businessId: payment.businessId,
      customerId: payment.customerId ?? null,
      customerName: payment.customerName || '',
      title: payment.title,
      amount: payment.amount,
      note: payment.note || '',
      date: payment.date,
      updatedAt: payment.updatedAt,
    }));

    const heldCarts = await dexie.heldCarts.toArray();
    await syncCollection(userId, 'heldCarts', heldCarts, (cart) => ({
      businessId: cart.businessId,
      label: cart.label,
      customerId: cart.customerId ?? null,
      customerName: cart.customerName || '',
      customerPhone: cart.customerPhone || '',
      customerAddress: cart.customerAddress || '',
      items: cart.items,
      paymentType: cart.paymentType,
      amountPaid: cart.amountPaid,
      discountMode: cart.discountMode,
      discountValue: cart.discountValue,
      taxMode: cart.taxMode,
      taxValue: cart.taxValue,
      additionalCharges: cart.additionalCharges,
      notes: cart.notes || '',
      createdAt: cart.createdAt,
      updatedAt: cart.updatedAt,
    }));

    // Sync Purchases
    const purchases = await dexie.purchases.toArray();
    await syncCollection(userId, 'purchases', purchases, (purchase) => ({
      businessId: purchase.businessId,
      supplierId: purchase.supplierId ?? null,
      supplierName: purchase.supplierName || '',
      productId: purchase.productId ?? null,
      productName: purchase.productName,
      quantity: purchase.quantity,
      unitCost: purchase.unitCost,
      totalAmount: purchase.totalAmount,
      note: purchase.note || '',
      date: purchase.date,
      updatedAt: purchase.updatedAt,
    }));

    const purchaseReturns = await dexie.purchaseReturns.toArray();
    await syncCollection(userId, 'purchaseReturns', purchaseReturns, (entry) => ({
      businessId: entry.businessId,
      originalPurchaseId: entry.originalPurchaseId,
      productId: entry.productId ?? null,
      productName: entry.productName,
      supplierId: entry.supplierId ?? null,
      supplierName: entry.supplierName || '',
      quantity: entry.quantity ?? null,
      unitCost: entry.unitCost ?? null,
      totalAmount: entry.totalAmount,
      reason: entry.reason || '',
      date: entry.date,
      updatedAt: entry.updatedAt,
    }));

    const stockMovements = await dexie.stockMovements.toArray();
    await syncCollection(userId, 'stockMovements', stockMovements, (movement) => ({
      businessId: movement.businessId,
      productId: movement.productId,
      productName: movement.productName,
      quantityChange: movement.quantityChange,
      unitCost: movement.unitCost,
      balanceAfter: movement.balanceAfter,
      reason: movement.reason,
      referenceType: movement.referenceType,
      referenceId: movement.referenceId ?? null,
      note: movement.note || '',
      date: movement.date,
      updatedAt: movement.updatedAt,
    }));

    const businessMemberRoles = await dexie.businessMemberRoles.toArray();
    await syncCollection(userId, 'businessMemberRoles', businessMemberRoles, (entry) => ({
      businessId: entry.businessId,
      userId: entry.userId || '',
      email: entry.email,
      name: entry.name,
      role: entry.role,
      updatedAt: entry.updatedAt,
    }));

    const auditLogs = await dexie.auditLogs.toArray();
    await syncCollection(userId, 'auditLogs', auditLogs, (entry) => ({
      businessId: entry.businessId,
      userId: entry.userId || '',
      userEmail: entry.userEmail || '',
      userName: entry.userName || '',
      role: entry.role || 'admin',
      module: entry.module,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      summary: entry.summary,
      metadata: entry.metadata || '',
      createdAt: entry.createdAt,
      updatedAt: entry.createdAt,
    }));

    const cashSessions = await dexie.cashSessions.toArray();
    await syncCollection(userId, 'cashSessions', cashSessions, (entry) => ({
      businessId: entry.businessId,
      openedByUserId: entry.openedByUserId || '',
      openedByName: entry.openedByName || '',
      openingCash: entry.openingCash,
      openingNote: entry.openingNote || '',
      openedAt: entry.openedAt,
      closedAt: entry.closedAt ?? null,
      closedByUserId: entry.closedByUserId || '',
      closedByName: entry.closedByName || '',
      closingCashActual: entry.closingCashActual ?? null,
      closingCashExpected: entry.closingCashExpected ?? null,
      variance: entry.variance ?? null,
      closingNote: entry.closingNote || '',
      status: entry.status,
      updatedAt: entry.updatedAt,
    }));

    // Sync Customers
    const customers = await dexie.customers.toArray();
    await syncCollection(userId, 'customers', customers, (customer) => ({
      businessId: customer.businessId,
      name: customer.name,
      phone: customer.phone,
      address: customer.address || '',
      balance: customer.balance,
      updatedAt: customer.updatedAt,
    }));

    // Sync Suppliers
    const suppliers = await dexie.suppliers.toArray();
    await syncCollection(userId, 'suppliers', suppliers, (supplier) => ({
      businessId: supplier.businessId,
      name: supplier.name,
      phone: supplier.phone,
      address: supplier.address || '',
      balance: supplier.balance,
      updatedAt: supplier.updatedAt,
    }));

    console.log('Sync completed successfully');
  } catch (error) {
    console.error('Sync failed:', error);
  }
};

const restoreCollection = async <T extends { id?: number; updatedAt: number }>(
  userId: string,
  collectionName: string,
  readLocal: () => Promise<T[]>,
  writeLocal: (records: T[]) => Promise<unknown>,
  mapRemote: (id: string, data: Record<string, unknown>) => T,
) => {
  const collectionRef = collection(firestore!, 'users', userId, collectionName);
  const snapshot = await getDocs(collectionRef).catch((e) =>
    handleFirestoreError(e, OperationType.LIST, `users/${userId}/${collectionName}`),
  );

  if (!snapshot || snapshot.empty) {
    return { remoteCount: 0, restoredCount: 0 };
  }

  const localRecords = await readLocal();
  const localById = new Map(localRecords.map((record) => [record.id, record]));
  const recordsToWrite: T[] = [];

  snapshot.docs.forEach((remoteDoc) => {
    const remoteRecord = mapRemote(remoteDoc.id, remoteDoc.data() as Record<string, unknown>);
    const localRecord = localById.get(remoteRecord.id);

    if (!localRecord || remoteRecord.updatedAt > localRecord.updatedAt) {
      recordsToWrite.push(remoteRecord);
    }
  });

  if (recordsToWrite.length > 0) {
    await writeLocal(recordsToWrite);
  }

  return {
    remoteCount: snapshot.docs.length,
    restoredCount: recordsToWrite.length,
  };
};

export const restoreFromCloud = async (userId: string) => {
  if (!isFirebaseEnabled) return;

  if (restorePromise) {
    return restorePromise;
  }

  restorePromise = (async () => {
    try {
      setRestoreStatus({
        state: 'restoring',
        message: 'Checking cloud backup...',
        restoredCollections: 0,
        restoredRecords: 0,
        checkedAt: Date.now(),
      });

      const stats = await Promise.all([
      restoreCollection<Business>(
        userId,
        'businesses',
        () => dexie.businesses.toArray(),
        (records) => dexie.businesses.bulkPut(records),
        (id, data) => ({
          id: Number(id),
          name: String(data.name || ''),
          ownerName: String(data.ownerName || ''),
          phone: String(data.phone || ''),
          address: String(data.address || ''),
          currency: String(data.currency || 'TZS'),
          ownerEmail: String(data.ownerEmail || ''),
          updatedAt: Number(data.updatedAt || 0),
        }),
      ),

      restoreCollection<Product>(
        userId,
        'products',
        () => dexie.products.toArray(),
        (records) => dexie.products.bulkPut(records),
        (id, data) => ({
          id: Number(id),
          businessId: Number(data.businessId || 0),
          name: String(data.name || ''),
          category: String(data.category || ''),
          barcode: String(data.barcode || ''),
          itemType: data.itemType === 'service' ? 'service' : 'product',
          unit: String(data.unit || 'PCS'),
          buyingPrice: Number(data.buyingPrice || 0),
          sellingPrice: Number(data.sellingPrice || 0),
          wholesalePrice: Number(data.wholesalePrice || 0),
          stockQuantity: Number(data.stockQuantity || 0),
          lowStockAlert: Number(data.lowStockAlert || 0),
          lowStockEnabled: data.lowStockEnabled !== false,
          updatedAt: Number(data.updatedAt || 0),
        }),
      ),

      restoreCollection<Sale>(
        userId,
        'sales',
        () => dexie.sales.toArray(),
        (records) => dexie.sales.bulkPut(records),
        (id, data) => ({
          id: Number(id),
          businessId: Number(data.businessId || 0),
          invoiceNumber: data.invoiceNumber == null ? undefined : Number(data.invoiceNumber),
          discountMode: data.discountMode === 'amount' ? 'amount' : 'percent',
          taxMode: data.taxMode === 'amount' ? 'amount' : 'percent',
          customerId: data.customerId == null ? undefined : Number(data.customerId),
          customerName: String(data.customerName || ''),
          customerPhone: String(data.customerPhone || ''),
          customerAddress: String(data.customerAddress || ''),
          items: Array.isArray(data.items) ? (data.items as Sale['items']) : [],
          subtotal: Number(data.subtotal || data.totalAmount || 0),
          discountPercent: Number(data.discountPercent || 0),
          discountAmount: Number(data.discountAmount || 0),
          taxPercent: Number(data.taxPercent || 0),
          taxAmount: Number(data.taxAmount || 0),
          additionalCharges: Number(data.additionalCharges || 0),
          notes: String(data.notes || ''),
          totalAmount: Number(data.totalAmount || 0),
          amountPaid: Number(data.amountPaid || 0),
          paymentType: data.paymentType === 'credit' ? 'credit' : 'cash',
          date: Number(data.date || 0),
          updatedAt: Number(data.updatedAt || 0),
        }),
      ),

      restoreCollection<SaleReturn>(
        userId,
        'saleReturns',
        () => dexie.saleReturns.toArray(),
        (records) => dexie.saleReturns.bulkPut(records),
        (id, data) => ({
          id: Number(id),
          businessId: Number(data.businessId || 0),
          originalSaleId: Number(data.originalSaleId || 0),
          invoiceNumber: data.invoiceNumber == null ? undefined : Number(data.invoiceNumber),
          customerId: data.customerId == null ? undefined : Number(data.customerId),
          customerName: String(data.customerName || ''),
          items: Array.isArray(data.items)
            ? data.items.map((item) => ({
                productId: Number(item?.productId || 0),
                name: String(item?.name || ''),
                quantity: Number(item?.quantity || 0),
                price: Number(item?.price || 0),
                unitCost: item?.unitCost == null ? undefined : Number(item.unitCost),
              }))
            : [],
          totalAmount: Number(data.totalAmount || 0),
          reason: String(data.reason || ''),
          date: Number(data.date || 0),
          updatedAt: Number(data.updatedAt || 0),
        }),
      ),

      restoreCollection<Expense>(
        userId,
        'expenses',
        () => dexie.expenses.toArray(),
        (records) => dexie.expenses.bulkPut(records),
        (id, data) => ({
          id: Number(id),
          businessId: Number(data.businessId || 0),
          category: String(data.category || ''),
          amount: Number(data.amount || 0),
          date: Number(data.date || 0),
          note: String(data.note || ''),
          billPhoto: String(data.billPhoto || ''),
          updatedAt: Number(data.updatedAt || 0),
        }),
      ),

      restoreCollection<PaymentIn>(
        userId,
        'paymentIns',
        () => dexie.paymentIns.toArray(),
        (records) => dexie.paymentIns.bulkPut(records),
        (id, data) => ({
          id: Number(id),
          businessId: Number(data.businessId || 0),
          customerId: data.customerId == null ? undefined : Number(data.customerId),
          customerName: String(data.customerName || ''),
          title: String(data.title || ''),
          amount: Number(data.amount || 0),
          note: String(data.note || ''),
          date: Number(data.date || 0),
          updatedAt: Number(data.updatedAt || 0),
        }),
      ),

      restoreCollection<Purchase>(
        userId,
        'purchases',
        () => dexie.purchases.toArray(),
        (records) => dexie.purchases.bulkPut(records),
        (id, data) => ({
          id: Number(id),
          businessId: Number(data.businessId || 0),
          supplierId: data.supplierId == null ? undefined : Number(data.supplierId),
          supplierName: String(data.supplierName || ''),
          productId: data.productId == null ? undefined : Number(data.productId),
          productName: String(data.productName || ''),
          quantity: Number(data.quantity || 0),
          unitCost: Number(data.unitCost || 0),
          totalAmount: Number(data.totalAmount || 0),
          note: String(data.note || ''),
          date: Number(data.date || 0),
          updatedAt: Number(data.updatedAt || 0),
        }),
      ),

      restoreCollection<HeldCart>(
        userId,
        'heldCarts',
        () => dexie.heldCarts.toArray(),
        (records) => dexie.heldCarts.bulkPut(records),
        (id, data) => ({
          id: Number(id),
          businessId: Number(data.businessId || 0),
          label: String(data.label || ''),
          customerId: data.customerId == null ? undefined : Number(data.customerId),
          customerName: String(data.customerName || ''),
          customerPhone: String(data.customerPhone || ''),
          customerAddress: String(data.customerAddress || ''),
          items: Array.isArray(data.items)
            ? data.items.map((item) => ({
                productId: Number(item?.productId || 0),
                quantity: Number(item?.quantity || 0),
              }))
            : [],
          paymentType: data.paymentType === 'credit' ? 'credit' : 'cash',
          amountPaid: Number(data.amountPaid || 0),
          discountMode: data.discountMode === 'amount' ? 'amount' : 'percent',
          discountValue: Number(data.discountValue || 0),
          taxMode: data.taxMode === 'amount' ? 'amount' : 'percent',
          taxValue: Number(data.taxValue || 0),
          additionalCharges: Number(data.additionalCharges || 0),
          notes: String(data.notes || ''),
          createdAt: Number(data.createdAt || 0),
          updatedAt: Number(data.updatedAt || 0),
        }),
      ),

      restoreCollection<PurchaseReturn>(
        userId,
        'purchaseReturns',
        () => dexie.purchaseReturns.toArray(),
        (records) => dexie.purchaseReturns.bulkPut(records),
        (id, data) => ({
          id: Number(id),
          businessId: Number(data.businessId || 0),
          originalPurchaseId: Number(data.originalPurchaseId || 0),
          productId: data.productId == null ? undefined : Number(data.productId),
          productName: String(data.productName || ''),
          supplierId: data.supplierId == null ? undefined : Number(data.supplierId),
          supplierName: String(data.supplierName || ''),
          quantity: data.quantity == null ? undefined : Number(data.quantity),
          unitCost: data.unitCost == null ? undefined : Number(data.unitCost),
          totalAmount: Number(data.totalAmount || 0),
          reason: String(data.reason || ''),
          date: Number(data.date || 0),
          updatedAt: Number(data.updatedAt || 0),
        }),
      ),

      restoreCollection<StockMovement>(
        userId,
        'stockMovements',
        () => dexie.stockMovements.toArray(),
        (records) => dexie.stockMovements.bulkPut(records),
        (id, data) => ({
          id: Number(id),
          businessId: Number(data.businessId || 0),
          productId: Number(data.productId || 0),
          productName: String(data.productName || ''),
          quantityChange: Number(data.quantityChange || 0),
          unitCost: Number(data.unitCost || 0),
          balanceAfter: Number(data.balanceAfter || 0),
          reason: String(data.reason || 'adjustment') as StockMovement['reason'],
          referenceType: data.referenceType === 'product' ? 'product' : data.referenceType === 'purchase' ? 'purchase' : 'sale',
          referenceId: data.referenceId == null ? undefined : Number(data.referenceId),
          note: String(data.note || ''),
          date: Number(data.date || 0),
          updatedAt: Number(data.updatedAt || 0),
        }),
      ),

      restoreCollection<BusinessMemberRole>(
        userId,
        'businessMemberRoles',
        () => dexie.businessMemberRoles.toArray(),
        (records) => dexie.businessMemberRoles.bulkPut(records),
        (id, data) => ({
          id: Number(id),
          businessId: Number(data.businessId || 0),
          userId: String(data.userId || ''),
          email: String(data.email || ''),
          name: String(data.name || ''),
          role: (String(data.role || 'admin') as BusinessMemberRole['role']),
          updatedAt: Number(data.updatedAt || 0),
        }),
      ),

      restoreCollection<AuditLog>(
        userId,
        'auditLogs',
        () => dexie.auditLogs.toArray(),
        (records) => dexie.auditLogs.bulkPut(records),
        (id, data) => ({
          id: Number(id),
          businessId: Number(data.businessId || 0),
          userId: String(data.userId || ''),
          userEmail: String(data.userEmail || ''),
          userName: String(data.userName || ''),
          role: String(data.role || 'admin') as AuditLog['role'],
          module: String(data.module || ''),
          action: String(data.action || ''),
          entityType: String(data.entityType || ''),
          entityId: data.entityId == null ? undefined : String(data.entityId),
          summary: String(data.summary || ''),
          metadata: String(data.metadata || ''),
          createdAt: Number(data.createdAt || data.updatedAt || 0),
          updatedAt: Number(data.updatedAt || data.createdAt || 0),
        }),
      ),

      restoreCollection<CashSession>(
        userId,
        'cashSessions',
        () => dexie.cashSessions.toArray(),
        (records) => dexie.cashSessions.bulkPut(records),
        (id, data) => ({
          id: Number(id),
          businessId: Number(data.businessId || 0),
          openedByUserId: String(data.openedByUserId || ''),
          openedByName: String(data.openedByName || ''),
          openingCash: Number(data.openingCash || 0),
          openingNote: String(data.openingNote || ''),
          openedAt: Number(data.openedAt || 0),
          closedAt: data.closedAt == null ? undefined : Number(data.closedAt),
          closedByUserId: String(data.closedByUserId || ''),
          closedByName: String(data.closedByName || ''),
          closingCashActual: data.closingCashActual == null ? undefined : Number(data.closingCashActual),
          closingCashExpected: data.closingCashExpected == null ? undefined : Number(data.closingCashExpected),
          variance: data.variance == null ? undefined : Number(data.variance),
          closingNote: String(data.closingNote || ''),
          status: data.status === 'closed' ? 'closed' : 'open',
          updatedAt: Number(data.updatedAt || 0),
        }),
      ),

      restoreCollection<Customer>(
        userId,
        'customers',
        () => dexie.customers.toArray(),
        (records) => dexie.customers.bulkPut(records),
        (id, data) => ({
          id: Number(id),
          businessId: Number(data.businessId || 0),
          name: String(data.name || ''),
          phone: String(data.phone || ''),
          address: String(data.address || ''),
          balance: Number(data.balance || 0),
          updatedAt: Number(data.updatedAt || 0),
        }),
      ),

      restoreCollection<Supplier>(
        userId,
        'suppliers',
        () => dexie.suppliers.toArray(),
        (records) => dexie.suppliers.bulkPut(records),
        (id, data) => ({
          id: Number(id),
          businessId: Number(data.businessId || 0),
          name: String(data.name || ''),
          phone: String(data.phone || ''),
          address: String(data.address || ''),
          balance: Number(data.balance || 0),
          updatedAt: Number(data.updatedAt || 0),
        }),
      ),
      ]);

      const remoteCollections = stats.filter((entry) => entry.remoteCount > 0).length;
      const restoredRecords = stats.reduce((sum, entry) => sum + entry.restoredCount, 0);

      console.log('Restore completed successfully');
      setRestoreStatus({
        state: remoteCollections === 0 ? 'empty' : 'success',
        message:
          remoteCollections === 0
            ? 'No cloud backup data found for this account yet.'
            : restoredRecords > 0
              ? `Cloud restore completed. ${restoredRecords} record(s) refreshed from Firebase.`
              : 'Cloud restore checked successfully. Local data was already up to date.',
        restoredCollections: remoteCollections,
        restoredRecords,
        checkedAt: Date.now(),
      });
    } catch (error) {
      console.error('Restore failed:', error);
      setRestoreStatus({
        state: 'error',
        message: error instanceof Error ? error.message : 'Cloud restore failed.',
        restoredCollections: 0,
        restoredRecords: 0,
        checkedAt: Date.now(),
      });
      throw error;
    } finally {
      restorePromise = null;
    }
  })();

  return restorePromise;
};

export const scheduleSyncToCloud = (delayMs = 1200) => {
  if (!isFirebaseEnabled || !auth?.currentUser) {
    return;
  }

  if (syncTimer) {
    clearTimeout(syncTimer);
  }

  syncTimer = setTimeout(() => {
    syncTimer = null;
    void syncToCloud(auth.currentUser!.uid);
  }, delayMs);
};
