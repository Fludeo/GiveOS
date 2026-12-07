import type { ItemType, UnitOfMeasure } from './item.entity';

export const STOCK_LOSS_REASONS = [
	'expired',
	'damaged',
	'production_error',
	'production_surplus',
	'leftover',
	'quality',
	'other'
] as const;
export type StockLossReason = (typeof STOCK_LOSS_REASONS)[number];

export const STOCK_LOSS_REASON_LABELS: Record<StockLossReason, string> = {
	expired: 'Vencido / Caducado',
	damaged: 'Dañado / Roto',
	production_error: 'Error de producción',
	production_surplus: 'Excedente de tanda sin stock',
	leftover: 'Sobrante del día',
	quality: 'Control de calidad',
	other: 'Otro motivo'
};

export const STOCK_LOSS_SOURCES = [
	'manual',
	'auto_expiry',
	'production_surplus',
	'order_cancellation'
] as const;
export type StockLossSource = (typeof STOCK_LOSS_SOURCES)[number];

export interface StockLossBatchAllocation {
	batchId: string | null;
	quantity: number;
	unitCost: number;
	totalCost: number;
}

export interface StockLoss {
	id: string;
	businessId: string;
	itemId: string | null;
	itemCodeSnapshot: string;
	itemNameSnapshot: string;
	itemTypeSnapshot: ItemType;
	baseUnitSnapshot: UnitOfMeasure;
	batchId: string | null;
	batchAllocations: StockLossBatchAllocation[];
	quantity: number;
	unitCost: number;
	totalLossCost: number;
	reason: StockLossReason;
	source: StockLossSource;
	idempotencyKey: string | null;
	referenceOrderId: string | null;
	notes: string | null;
	recordedByUserId: string | null;
	occurredAt: Date;
	createdAt: Date;
}

export interface CreateStockLossInput {
	businessId: string;
	itemId?: string | null;
	itemCodeSnapshot: string;
	itemNameSnapshot: string;
	itemTypeSnapshot: ItemType;
	baseUnitSnapshot: UnitOfMeasure;
	batchId?: string | null;
	batchAllocations?: StockLossBatchAllocation[];
	quantity: number;
	unitCost: number;
	totalLossCost: number;
	reason: StockLossReason;
	source?: StockLossSource;
	idempotencyKey?: string | null;
	referenceOrderId?: string | null;
	notes?: string | null;
	recordedByUserId?: string | null;
	occurredAt?: Date;
}
