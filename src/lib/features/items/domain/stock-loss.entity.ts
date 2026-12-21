import type { ReplenishmentMode, UnitOfMeasure } from './item.entity';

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
	itemReplenishmentModeSnapshot: ReplenishmentMode;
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
	itemReplenishmentModeSnapshot: ReplenishmentMode;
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

export interface MonthlyLossSummary {
	totalLossCost: number;
	count: number;
	periodKey: string;
}

export interface StockLossPeriodMetrics {
	monthlyLossesByPeriod: Record<string, number>;
	monthlyCountsByPeriod: Record<string, number>;
	totalAllTimeLosses: number;
	currentMonthSummary: MonthlyLossSummary;
}

const DEFAULT_LOSS_TIMEZONE = 'America/Argentina/Buenos_Aires';

/**
 * Devuelve la clave de período mensual `'YYYY-MM'` correspondiente a `date`
 * en la zona horaria IANA del negocio.
 */
export function getLossPeriodKey(
	date: Date,
	timeZone: string = DEFAULT_LOSS_TIMEZONE
): string {
	const d = date instanceof Date ? date : new Date(date);
	if (Number.isNaN(d.getTime())) {
		const fallback = new Date();
		return `${fallback.getFullYear()}-${String(fallback.getMonth() + 1).padStart(2, '0')}`;
	}
	try {
		const tz = timeZone?.trim() || DEFAULT_LOSS_TIMEZONE;
		const parts = new Intl.DateTimeFormat('en-US', {
			timeZone: tz,
			year: 'numeric',
			month: '2-digit'
		}).formatToParts(d);
		const year = parts.find((p) => p.type === 'year')?.value;
		const month = parts.find((p) => p.type === 'month')?.value;
		if (year && month) {
			return `${year}-${month.padStart(2, '0')}`;
		}
	} catch {
		// Fallback seguro si la zona horaria no es válida
	}
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * Agrega pérdidas de stock por período mensual `'YYYY-MM'` en la zona horaria del negocio,
 * devolviendo totales mensuales, conteos, acumulado histórico y resumen del mes corriente.
 */
export function aggregateStockLossesByPeriod(
	losses: Array<Pick<StockLoss, 'occurredAt' | 'totalLossCost'>>,
	timeZone: string = DEFAULT_LOSS_TIMEZONE,
	now: Date = new Date()
): StockLossPeriodMetrics {
	const monthlyLossesRaw: Record<string, number> = {};
	const monthlyCountsByPeriod: Record<string, number> = {};
	let totalAllTimeRaw = 0;

	for (const loss of losses) {
		const cost = Number.isFinite(loss.totalLossCost) ? Math.max(0, loss.totalLossCost) : 0;
		const periodKey = getLossPeriodKey(loss.occurredAt, timeZone);
		monthlyLossesRaw[periodKey] = (monthlyLossesRaw[periodKey] ?? 0) + cost;
		monthlyCountsByPeriod[periodKey] = (monthlyCountsByPeriod[periodKey] ?? 0) + 1;
		totalAllTimeRaw += cost;
	}

	const monthlyLossesByPeriod: Record<string, number> = {};
	for (const [period, sum] of Object.entries(monthlyLossesRaw)) {
		monthlyLossesByPeriod[period] = Math.round(sum * 100) / 100;
	}

	const currentPeriodKey = getLossPeriodKey(now, timeZone);

	return {
		monthlyLossesByPeriod,
		monthlyCountsByPeriod,
		totalAllTimeLosses: Math.round(totalAllTimeRaw * 100) / 100,
		currentMonthSummary: {
			totalLossCost: monthlyLossesByPeriod[currentPeriodKey] ?? 0,
			count: monthlyCountsByPeriod[currentPeriodKey] ?? 0,
			periodKey: currentPeriodKey
		}
	};
}
