import type { ReconcileExpiredStockResult } from './stock-expiry-cache.port';

export interface IStockExpiryReconciler {
	reconcileExpiredStock(businessId: string, now?: Date): Promise<ReconcileExpiredStockResult>;
}
