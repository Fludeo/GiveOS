import {
	formatExpirationCountdown,
	getDirectUnitCost,
	isBatchExpiringSoon,
	roundStockQty,
	type Item,
	type ItemStockBatch
} from '#lib/features/items/domain/item.entity';
import type { StockLossReason } from '#lib/features/items/domain/stock-loss.entity';
import { formatCurrency, formatDate, formatQuantity, getDaysAgo } from '../utils';

export type ManualDiscardReason = Extract<
	StockLossReason,
	'expired' | 'damaged' | 'production_error' | 'leftover' | 'quality' | 'other'
>;

export const MANUAL_DISCARD_REASONS: Array<{ value: ManualDiscardReason; label: string }> = [
	{ value: 'expired', label: 'Vencido / Caducado' },
	{ value: 'damaged', label: 'Dañado / Roto' },
	{ value: 'production_error', label: 'Error de producción / Quemado' },
	{ value: 'leftover', label: 'Sobrante del día' },
	{ value: 'quality', label: 'Calidad deficiente' },
	{ value: 'other', label: 'Otro' }
];

// Orden FEFO/FIFO idéntico al consumo de dominio (vencimiento más próximo primero, luego creación)
export function sortBatchesFefo(batches: ItemStockBatch[]): ItemStockBatch[] {
	return batches
		.map((batch, index) => ({ batch, index }))
		.sort((a, b) => {
			const aExp = a.batch.expiresAt ? new Date(a.batch.expiresAt).getTime() : Infinity;
			const bExp = b.batch.expiresAt ? new Date(b.batch.expiresAt).getTime() : Infinity;
			const aSafe = Number.isFinite(aExp) ? aExp : Infinity;
			const bSafe = Number.isFinite(bExp) ? bExp : Infinity;
			if (aSafe !== bSafe) return aSafe - bSafe;
			return a.index - b.index;
		})
		.map((entry) => entry.batch);
}

export function resolveFallbackUnitCost(item: Item, estimatedUnitCost: number): number {
	if (item.replenishmentMode !== 'buy') {
		return estimatedUnitCost > 0 ? estimatedUnitCost : getDirectUnitCost(item);
	}
	const direct = getDirectUnitCost(item);
	return direct > 0 ? direct : estimatedUnitCost;
}

export function computeDiscardLossPreview(params: {
	item: Item;
	qtyNum: number;
	maxAvailableQty: number;
	selectedBatch: ItemStockBatch | null;
	fefoSortedBatches: ItemStockBatch[];
	fallbackUnitCost: number;
}): { totalCost: number; effectiveUnitCost: number } {
	const { qtyNum, maxAvailableQty, selectedBatch, fefoSortedBatches, fallbackUnitCost } = params;
	if (qtyNum <= 0) {
		return { totalCost: 0, effectiveUnitCost: fallbackUnitCost };
	}
	const effectiveQty = Math.min(qtyNum, maxAvailableQty > 0 ? maxAvailableQty : qtyNum);

	if (selectedBatch) {
		const unitCost = selectedBatch.unitCost > 0 ? selectedBatch.unitCost : fallbackUnitCost;
		return {
			totalCost: effectiveQty * unitCost,
			effectiveUnitCost: unitCost
		};
	}

	// Simulación FEFO/FIFO sobre lotes activos + posible remanente sin lote
	let remaining = effectiveQty;
	let totalCost = 0;

	for (const batch of fefoSortedBatches) {
		if (remaining <= 0) break;
		const take = Math.min(batch.remainingQuantity, remaining);
		const batchUnitCost = batch.unitCost > 0 ? batch.unitCost : fallbackUnitCost;
		totalCost += take * batchUnitCost;
		remaining = Math.max(0, remaining - take);
	}

	if (remaining > 0.0005) {
		totalCost += remaining * fallbackUnitCost;
	}

	return {
		totalCost,
		effectiveUnitCost: effectiveQty > 0 ? totalCost / effectiveQty : fallbackUnitCost
	};
}

export function isBatchExpiredOrExpiringSoon(
	expiresAt: string | null | undefined,
	now = new Date()
): boolean {
	return Boolean(
		expiresAt &&
			(new Date(expiresAt).getTime() <= now.getTime() || isBatchExpiringSoon(expiresAt, now, 6))
	);
}

export function computeQuickFractionQty(maxAvailableQty: number, fraction: number): string {
	if (maxAvailableQty <= 0) return '';
	if (fraction >= 1) {
		return String(roundStockQty(maxAvailableQty));
	}
	const half = Math.round(maxAvailableQty * fraction * 100) / 100;
	const safeVal = half > 0 ? half : roundStockQty(maxAvailableQty * fraction);
	return String(safeVal);
}

export function formatBatchOptionLabel(
	batch: ItemStockBatch,
	unitLabel: string,
	fallbackUnitCost: number
): string {
	const datePart = `${formatDate(batch.createdAt)} (${getDaysAgo(batch.createdAt)})`;
	const qtyPart = `${formatQuantity(batch.remainingQuantity)} ${unitLabel} disp.`;
	const countdown = batch.expiresAt ? formatExpirationCountdown(batch.expiresAt) : null;
	const expPart = batch.expiresAt
		? countdown
			? ` · ${countdown}`
			: ` · Vto: ${formatDate(batch.expiresAt)}`
		: '';
	const costPart =
		batch.unitCost > 0
			? ` · ${formatCurrency(batch.unitCost)}/${unitLabel}`
			: fallbackUnitCost > 0
				? ` · ~${formatCurrency(fallbackUnitCost)}/${unitLabel}`
				: '';
	return `${datePart} — ${qtyPart}${expPart}${costPart}`;
}
