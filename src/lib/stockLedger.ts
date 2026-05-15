import { db, Product, StockMovement, StockMovementReason } from '../db';

interface StockChangeInput {
  businessId: number;
  productId: number;
  quantityChange: number;
  unitCost?: number;
  reason: StockMovementReason;
  referenceType: 'sale' | 'purchase' | 'product';
  referenceId?: number;
  note?: string;
  date?: number;
}

export const applyStockChange = async ({
  businessId,
  productId,
  quantityChange,
  unitCost,
  reason,
  referenceType,
  referenceId,
  note,
  date = Date.now(),
}: StockChangeInput) => {
  if (!quantityChange) {
    return null;
  }

  return db.transaction('rw', db.products, db.stockMovements, async () => {
    const product = await db.products.get(productId);
    if (!product) {
      throw new Error('Product not found for stock update.');
    }

    const nextBalance = Math.max(0, product.stockQuantity + quantityChange);
    const resolvedUnitCost = unitCost ?? product.buyingPrice ?? 0;
    const nextProductPatch: Partial<Product> = {
      stockQuantity: nextBalance,
      updatedAt: date,
    };

    if (quantityChange > 0 && resolvedUnitCost > 0) {
      nextProductPatch.buyingPrice = resolvedUnitCost;
    }

    await db.products.update(productId, nextProductPatch);

    const movement: StockMovement = {
      businessId,
      productId,
      productName: product.name,
      quantityChange,
      unitCost: resolvedUnitCost,
      balanceAfter: nextBalance,
      reason,
      referenceType,
      referenceId,
      note,
      date,
      updatedAt: date,
    };

    const movementId = await db.stockMovements.add(movement);
    return { ...movement, id: Number(movementId) };
  });
};
