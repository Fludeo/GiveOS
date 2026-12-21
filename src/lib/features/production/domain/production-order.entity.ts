import type { Item, UnitOfMeasure } from '#lib/features/items/domain/item.entity';
import type { StockLossReason } from '#lib/features/items/domain/stock-loss.entity';

export const PRODUCTION_ORDER_STATUSES = [
	'planned',
	'in_progress',
	'completed',
	'cancelled'
] as const;
export type ProductionOrderStatus = (typeof PRODUCTION_ORDER_STATUSES)[number];

export const PRODUCTION_ORDER_STATUS_LABELS: Record<ProductionOrderStatus, string> = {
	planned: 'Planificada',
	in_progress: 'En curso',
	completed: 'Completada',
	cancelled: 'Cancelada'
};

export const PRODUCTION_ORDER_SOURCES = ['manual', 'forecast', 'preorder'] as const;
export type ProductionOrderSource = (typeof PRODUCTION_ORDER_SOURCES)[number];

export const PRODUCTION_ORDER_SOURCE_LABELS: Record<ProductionOrderSource, string> = {
	manual: 'Manual',
	forecast: 'Planificación / Forecast',
	preorder: 'Encargo'
};

export interface ProductionConsumedBatchAllocation {
	batchId: string | null;
	quantity: number;
	unitCost: number;
	totalCost: number;
}

export interface ProductionConsumedEntry {
	itemId: string;
	itemCode: string;
	itemName: string;
	baseUnit: UnitOfMeasure;
	plannedQuantity: number;
	actualQuantity: number;
	unitCost: number;
	totalCost: number;
	allocations?: ProductionConsumedBatchAllocation[];
}

export interface ProductionOrder {
	id: string;
	businessId: string;
	itemId: string;
	plannedQuantity: number;
	producedQuantity: number;
	status: ProductionOrderStatus;
	source: ProductionOrderSource;
	referenceOrderItemId: string | null;
	planningBatchId: string | null;
	parentProductionOrderId: string | null;
	consumedSnapshot: ProductionConsumedEntry[] | null;
	generatedBatchId: string | null;
	scheduledFor: Date | null;
	completedAt: Date | null;
	notes: string | null;
	createdAt: Date;
	updatedAt: Date;
}

export interface CreateProductionOrderInput {
	businessId: string;
	itemId: string;
	plannedQuantity: number;
	producedQuantity?: number;
	status?: ProductionOrderStatus;
	source?: ProductionOrderSource;
	referenceOrderItemId?: string | null;
	planningBatchId?: string | null;
	parentProductionOrderId?: string | null;
	scheduledFor?: Date | null;
	notes?: string | null;
}

export interface UpdateProductionOrderInput {
	plannedQuantity?: number;
	producedQuantity?: number;
	status?: ProductionOrderStatus;
	consumedSnapshot?: ProductionConsumedEntry[] | null;
	generatedBatchId?: string | null;
	scheduledFor?: Date | null;
	completedAt?: Date | null;
	notes?: string | null;
}

export interface CompleteProductionOrderInput {
	productionOrderId: string;
	producedQuantity: number;
	actualConsumptions: Array<{
		itemId: string;
		quantity: number;
	}>;
	scraps?: Array<{
		itemId: string;
		quantity: number;
		reason: StockLossReason;
		notes?: string | null;
	}>;
	recordedByUserId?: string | null;
	notes?: string | null;
	now?: Date;
}

export interface ProductionOrderMissingComponent {
	itemId: string;
	itemCode: string;
	itemName: string;
	baseUnit: UnitOfMeasure;
	requiredQuantity: number;
	availableQuantity: number;
	shortageQuantity: number;
}

export type ProductionOrderReadinessStatus = 'ready' | 'waiting_components';

export interface ProductionOrderReadiness {
	status: ProductionOrderReadinessStatus;
	missingComponents: ProductionOrderMissingComponent[];
}

export interface ProductionOrderWithDetails extends ProductionOrder {
	item: Item | null;
	bomDepth: number;
	readiness: ProductionOrderReadiness;
}

export interface TheoreticalConsumptionLine {
	itemId: string;
	itemCode: string;
	itemName: string;
	baseUnit: UnitOfMeasure;
	theoreticalQuantity: number;
	availableStock: number;
	unitCost: number;
}
