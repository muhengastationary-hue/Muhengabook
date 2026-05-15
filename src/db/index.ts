import Dexie, { Table } from 'dexie';

export interface Business {
  id?: number;
  name: string;
  ownerName?: string;
  logo?: string;
  phone: string;
  address: string;
  currency: string; // Default TZS
  ownerEmail: string;
  updatedAt: number;
}

export type UserRole = 'admin' | 'cashier' | 'accountant';

export interface Product {
  id?: number;
  businessId: number;
  name: string;
  category: string;
  barcode?: string;
  itemType?: 'product' | 'service';
  unit?: string;
  buyingPrice: number;
  sellingPrice: number;
  wholesalePrice: number;
  stockQuantity: number;
  lowStockAlert: number;
  lowStockEnabled?: boolean;
  updatedAt: number;
}

export type StockMovementReason =
  | 'opening'
  | 'purchase'
  | 'sale'
  | 'sale-return'
  | 'purchase-edit'
  | 'purchase-delete'
  | 'purchase-return'
  | 'adjustment'
  | 'damaged'
  | 'lost';

export interface Sale {
  id?: number;
  businessId: number;
  invoiceNumber?: number;
  discountMode?: 'percent' | 'amount';
  taxMode?: 'percent' | 'amount';
  customerId?: number;
  customerName?: string;
  customerPhone?: string;
  customerAddress?: string;
  items: {
    productId: number;
    name: string;
    quantity: number;
    price: number;
    unitCost?: number;
  }[];
  subtotal?: number;
  discountPercent?: number;
  discountAmount?: number;
  taxPercent?: number;
  taxAmount?: number;
  additionalCharges?: number;
  notes?: string;
  totalAmount: number;
  amountPaid: number;
  paymentType: 'cash' | 'credit';
  date: number;
  updatedAt: number;
}

export interface Expense {
  id?: number;
  businessId: number;
  category: string;
  amount: number;
  date: number;
  note?: string;
  billPhoto?: string;
  updatedAt: number;
}

export interface PaymentIn {
  id?: number;
  businessId: number;
  customerId?: number;
  customerName?: string;
  title: string;
  amount: number;
  note?: string;
  date: number;
  updatedAt: number;
}

export interface HeldCart {
  id?: number;
  businessId: number;
  label: string;
  customerId?: number;
  customerName?: string;
  customerPhone?: string;
  customerAddress?: string;
  items: {
    productId: number;
    quantity: number;
  }[];
  paymentType: 'cash' | 'credit';
  amountPaid: number;
  discountMode: 'percent' | 'amount';
  discountValue: number;
  taxMode: 'percent' | 'amount';
  taxValue: number;
  additionalCharges: number;
  notes?: string;
  createdAt: number;
  updatedAt: number;
}

export interface Purchase {
  id?: number;
  businessId: number;
  supplierId?: number;
  supplierName?: string;
  productId?: number;
  productName: string;
  quantity: number;
  unitCost: number;
  totalAmount: number;
  note?: string;
  date: number;
  updatedAt: number;
}

export interface SaleReturn {
  id?: number;
  businessId: number;
  originalSaleId: number;
  invoiceNumber?: number;
  customerId?: number;
  customerName?: string;
  items?: {
    productId: number;
    name: string;
    quantity: number;
    price: number;
    unitCost?: number;
  }[];
  totalAmount: number;
  reason?: string;
  date: number;
  updatedAt: number;
}

export interface PurchaseReturn {
  id?: number;
  businessId: number;
  originalPurchaseId: number;
  productId?: number;
  productName: string;
  supplierId?: number;
  supplierName?: string;
  quantity?: number;
  unitCost?: number;
  totalAmount: number;
  reason?: string;
  date: number;
  updatedAt: number;
}

export interface StockMovement {
  id?: number;
  businessId: number;
  productId: number;
  productName: string;
  quantityChange: number;
  unitCost: number;
  balanceAfter: number;
  reason: StockMovementReason;
  referenceType: 'sale' | 'purchase' | 'product';
  referenceId?: number;
  note?: string;
  date: number;
  updatedAt: number;
}

export interface BusinessMemberRole {
  id?: number;
  businessId: number;
  userId?: string;
  email: string;
  name: string;
  role: UserRole;
  updatedAt: number;
}

export interface AuditLog {
  id?: number;
  businessId: number;
  userId?: string;
  userEmail?: string;
  userName?: string;
  role?: UserRole;
  module: string;
  action: string;
  entityType: string;
  entityId?: number | string;
  summary: string;
  metadata?: string;
  createdAt: number;
  updatedAt: number;
}

export interface CashSession {
  id?: number;
  businessId: number;
  openedByUserId?: string;
  openedByName?: string;
  openingCash: number;
  openingNote?: string;
  openedAt: number;
  closedAt?: number;
  closedByUserId?: string;
  closedByName?: string;
  closingCashActual?: number;
  closingCashExpected?: number;
  variance?: number;
  closingNote?: string;
  status: 'open' | 'closed';
  updatedAt: number;
}

export interface Customer {
  id?: number;
  businessId: number;
  name: string;
  phone: string;
  address?: string;
  balance: number; // Positive means they owe us
  updatedAt: number;
}

export interface Supplier {
  id?: number;
  businessId: number;
  name: string;
  phone: string;
  address?: string;
  balance: number; // Positive means we owe them
  updatedAt: number;
}

export interface SyncItem {
  id?: number;
  table: string;
  action: 'insert' | 'update' | 'delete';
  data: any;
  timestamp: number;
}

export class MuhengaBookDB extends Dexie {
  businesses!: Table<Business>;
  products!: Table<Product>;
  sales!: Table<Sale>;
  expenses!: Table<Expense>;
  paymentIns!: Table<PaymentIn>;
  heldCarts!: Table<HeldCart>;
  purchases!: Table<Purchase>;
  saleReturns!: Table<SaleReturn>;
  purchaseReturns!: Table<PurchaseReturn>;
  stockMovements!: Table<StockMovement>;
  businessMemberRoles!: Table<BusinessMemberRole>;
  auditLogs!: Table<AuditLog>;
  cashSessions!: Table<CashSession>;
  customers!: Table<Customer>;
  suppliers!: Table<Supplier>;
  syncQueue!: Table<SyncItem>;

  constructor() {
    super('MuhengaBookDB');
    this.version(1).stores({
      businesses: '++id, ownerEmail, updatedAt',
      products: '++id, name, category, updatedAt',
      sales: '++id, customerId, date, updatedAt',
      expenses: '++id, category, date, updatedAt',
      paymentIns: '++id, customerId, date, updatedAt',
      customers: '++id, name, phone, updatedAt',
      suppliers: '++id, name, phone, updatedAt',
      syncQueue: '++id, table, timestamp'
    });
    this.version(2).stores({
      businesses: '++id, ownerEmail, updatedAt',
      products: '++id, name, category, updatedAt',
      sales: '++id, customerId, customerName, date, updatedAt',
      expenses: '++id, category, date, updatedAt',
      paymentIns: '++id, customerId, customerName, date, updatedAt',
      customers: '++id, name, phone, address, updatedAt',
      suppliers: '++id, name, phone, address, updatedAt',
      syncQueue: '++id, table, timestamp'
    });
    this.version(3).stores({
      businesses: '++id, ownerEmail, updatedAt',
      products: '++id, businessId, name, category, updatedAt',
      sales: '++id, businessId, customerId, customerName, date, updatedAt',
      expenses: '++id, businessId, category, date, updatedAt',
      paymentIns: '++id, businessId, customerId, customerName, date, updatedAt',
      purchases: '++id, businessId, productId, supplierId, date, updatedAt',
      customers: '++id, businessId, name, phone, address, updatedAt',
      suppliers: '++id, businessId, name, phone, address, updatedAt',
      syncQueue: '++id, table, timestamp'
    });
    this.version(4).stores({
      businesses: '++id, ownerEmail, updatedAt',
      products: '++id, businessId, name, category, updatedAt',
      sales: '++id, businessId, customerId, customerName, date, updatedAt',
      expenses: '++id, businessId, category, date, updatedAt',
      paymentIns: '++id, businessId, customerId, customerName, date, updatedAt',
      purchases: '++id, businessId, productId, supplierId, date, updatedAt',
      customers: '++id, businessId, name, phone, address, updatedAt',
      suppliers: '++id, businessId, name, phone, address, updatedAt',
      syncQueue: '++id, table, timestamp'
    });
    this.version(5).stores({
      businesses: '++id, ownerEmail, updatedAt',
      products: '++id, businessId, name, category, updatedAt',
      sales: '++id, businessId, customerId, customerName, date, updatedAt',
      expenses: '++id, businessId, category, date, updatedAt',
      paymentIns: '++id, businessId, customerId, customerName, date, updatedAt',
      purchases: '++id, businessId, productId, supplierId, date, updatedAt',
      customers: '++id, businessId, name, phone, address, updatedAt',
      suppliers: '++id, businessId, name, phone, address, updatedAt',
      syncQueue: '++id, table, timestamp'
    });
    this.version(6).stores({
      businesses: '++id, ownerEmail, updatedAt',
      products: '++id, businessId, name, category, updatedAt',
      sales: '++id, businessId, customerId, customerName, date, updatedAt',
      expenses: '++id, businessId, category, date, updatedAt',
      paymentIns: '++id, businessId, customerId, customerName, date, updatedAt',
      purchases: '++id, businessId, productId, supplierId, date, updatedAt',
      stockMovements: '++id, businessId, productId, reason, date, updatedAt',
      customers: '++id, businessId, name, phone, address, updatedAt',
      suppliers: '++id, businessId, name, phone, address, updatedAt',
      syncQueue: '++id, table, timestamp'
    });
    this.version(7).stores({
      businesses: '++id, ownerEmail, updatedAt',
      products: '++id, businessId, name, category, updatedAt',
      sales: '++id, businessId, customerId, customerName, date, updatedAt',
      saleReturns: '++id, businessId, originalSaleId, customerId, date, updatedAt',
      expenses: '++id, businessId, category, date, updatedAt',
      paymentIns: '++id, businessId, customerId, customerName, date, updatedAt',
      purchases: '++id, businessId, productId, supplierId, date, updatedAt',
      purchaseReturns: '++id, businessId, originalPurchaseId, productId, supplierId, date, updatedAt',
      stockMovements: '++id, businessId, productId, reason, date, updatedAt',
      customers: '++id, businessId, name, phone, address, updatedAt',
      suppliers: '++id, businessId, name, phone, address, updatedAt',
      syncQueue: '++id, table, timestamp'
    });
    this.version(8).stores({
      businesses: '++id, ownerEmail, updatedAt',
      products: '++id, businessId, name, category, updatedAt',
      sales: '++id, businessId, customerId, customerName, date, updatedAt',
      saleReturns: '++id, businessId, originalSaleId, customerId, date, updatedAt',
      expenses: '++id, businessId, category, date, updatedAt',
      paymentIns: '++id, businessId, customerId, customerName, date, updatedAt',
      purchases: '++id, businessId, productId, supplierId, date, updatedAt',
      purchaseReturns: '++id, businessId, originalPurchaseId, productId, supplierId, date, updatedAt',
      stockMovements: '++id, businessId, productId, reason, date, updatedAt',
      businessMemberRoles: '++id, businessId, userId, email, role, updatedAt',
      auditLogs: '++id, businessId, userId, module, action, createdAt',
      cashSessions: '++id, businessId, status, openedAt, updatedAt',
      customers: '++id, businessId, name, phone, address, updatedAt',
      suppliers: '++id, businessId, name, phone, address, updatedAt',
      syncQueue: '++id, table, timestamp'
    });
    this.version(9).stores({
      businesses: '++id, ownerEmail, updatedAt',
      products: '++id, businessId, name, category, updatedAt',
      sales: '++id, businessId, customerId, customerName, date, updatedAt',
      saleReturns: '++id, businessId, originalSaleId, customerId, date, updatedAt',
      expenses: '++id, businessId, category, date, updatedAt',
      paymentIns: '++id, businessId, customerId, customerName, date, updatedAt',
      purchases: '++id, businessId, productId, supplierId, date, updatedAt',
      purchaseReturns: '++id, businessId, originalPurchaseId, productId, supplierId, date, updatedAt',
      stockMovements: '++id, businessId, productId, reason, date, updatedAt',
      businessMemberRoles: '++id, businessId, userId, email, role, updatedAt',
      auditLogs: '++id, businessId, userId, module, action, createdAt',
      cashSessions: '++id, businessId, status, openedAt, updatedAt',
      customers: '++id, businessId, name, phone, address, updatedAt',
      suppliers: '++id, businessId, name, phone, address, updatedAt',
      syncQueue: '++id, table, timestamp'
    });
    this.version(10).stores({
      businesses: '++id, ownerEmail, updatedAt',
      products: '++id, businessId, name, category, updatedAt',
      sales: '++id, businessId, customerId, customerName, date, updatedAt',
      saleReturns: '++id, businessId, originalSaleId, customerId, date, updatedAt',
      expenses: '++id, businessId, category, date, updatedAt',
      paymentIns: '++id, businessId, customerId, customerName, date, updatedAt',
      purchases: '++id, businessId, productId, supplierId, date, updatedAt',
      purchaseReturns: '++id, businessId, originalPurchaseId, productId, supplierId, date, updatedAt',
      stockMovements: '++id, businessId, productId, reason, date, updatedAt',
      businessMemberRoles: '++id, businessId, userId, email, role, updatedAt',
      auditLogs: '++id, businessId, userId, module, action, createdAt',
      cashSessions: '++id, businessId, status, openedAt, updatedAt',
      customers: '++id, businessId, name, phone, address, updatedAt',
      suppliers: '++id, businessId, name, phone, address, updatedAt',
      syncQueue: '++id, table, timestamp'
    });
    this.version(11).stores({
      businesses: '++id, ownerEmail, updatedAt',
      products: '++id, businessId, name, category, barcode, updatedAt',
      sales: '++id, businessId, customerId, customerName, date, updatedAt',
      saleReturns: '++id, businessId, originalSaleId, customerId, date, updatedAt',
      expenses: '++id, businessId, category, date, updatedAt',
      paymentIns: '++id, businessId, customerId, customerName, date, updatedAt',
      purchases: '++id, businessId, productId, supplierId, date, updatedAt',
      purchaseReturns: '++id, businessId, originalPurchaseId, productId, supplierId, date, updatedAt',
      stockMovements: '++id, businessId, productId, reason, date, updatedAt',
      businessMemberRoles: '++id, businessId, userId, email, role, updatedAt',
      auditLogs: '++id, businessId, userId, module, action, createdAt',
      cashSessions: '++id, businessId, status, openedAt, updatedAt',
      customers: '++id, businessId, name, phone, address, updatedAt',
      suppliers: '++id, businessId, name, phone, address, updatedAt',
      syncQueue: '++id, table, timestamp'
    });
    this.version(12).stores({
      businesses: '++id, ownerEmail, updatedAt',
      products: '++id, businessId, name, category, barcode, updatedAt',
      sales: '++id, businessId, customerId, customerName, date, updatedAt',
      saleReturns: '++id, businessId, originalSaleId, customerId, date, updatedAt',
      expenses: '++id, businessId, category, date, updatedAt',
      paymentIns: '++id, businessId, customerId, customerName, date, updatedAt',
      heldCarts: '++id, businessId, label, updatedAt',
      purchases: '++id, businessId, productId, supplierId, date, updatedAt',
      purchaseReturns: '++id, businessId, originalPurchaseId, productId, supplierId, date, updatedAt',
      stockMovements: '++id, businessId, productId, reason, date, updatedAt',
      businessMemberRoles: '++id, businessId, userId, email, role, updatedAt',
      auditLogs: '++id, businessId, userId, module, action, createdAt',
      cashSessions: '++id, businessId, status, openedAt, updatedAt',
      customers: '++id, businessId, name, phone, address, updatedAt',
      suppliers: '++id, businessId, name, phone, address, updatedAt',
      syncQueue: '++id, table, timestamp'
    });
  }
}

export const db = new MuhengaBookDB();
