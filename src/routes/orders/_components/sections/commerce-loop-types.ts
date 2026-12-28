import {
	getActiveUsableStock,
	roundStockQty,
	type Item
} from '#lib/features/items/domain/item.entity';
import type { ForecastHorizon } from '#lib/features/orders/domain/order.entity';
import type {
	ConsolidatedComponentRequirement,
	MrpShoppingRow
} from '#lib/features/production/domain/mrp-engine';

export const HORIZON_OPTIONS: Array<{ id: ForecastHorizon; label: string }> = [
	{ id: 'today', label: 'Hoy' },
	{ id: '1d', label: 'Mañana' },
	{ id: 'week', label: '7 días' },
	{ id: 'all', label: 'Todo' }
];

export type StockPanelMode = 'required' | 'quick_stock';
export type QuickStockFilter = 'all' | 'low' | 'buy' | 'make';

export interface CombinedRequirementRow {
	itemId: string;
	item: Item;
	queueRequired: number;
	planRequired: number;
	totalRequired: number;
	usableStock: number;
	inProgressQuantity: number;
	uncoveredShortage: number;
	purchaseSuggested: number;
	afterStock: number;
	status: 'shortage' | 'in_queue' | 'low_stock' | 'ok';
	source: 'queue' | 'plan' | 'both';
	usedByOrderCount: number;
}

export function buildCombinedRequirements(params: {
	queueRequirements: ConsolidatedComponentRequirement[];
	shoppingList: MrpShoppingRow[];
	itemsById: Map<string, Item>;
}): CombinedRequirementRow[] {
	const { queueRequirements, shoppingList, itemsById } = params;
	const map = new Map<string, CombinedRequirementRow>();

	for (const q of queueRequirements) {
		map.set(q.itemId, {
			itemId: q.itemId,
			item: q.item,
			queueRequired: q.requiredQuantity,
			planRequired: 0,
			totalRequired: q.requiredQuantity,
			usableStock: q.usableStock,
			inProgressQuantity: q.inProgressQuantity,
			uncoveredShortage: q.uncoveredShortage,
			purchaseSuggested: q.uncoveredShortage,
			afterStock: q.afterStock,
			status: q.status,
			source: 'queue',
			usedByOrderCount: q.usedByOrderCount
		});
	}

	for (const buy of shoppingList) {
		const item = itemsById.get(buy.itemId);
		if (!item) continue;
		const existing = map.get(buy.itemId);
		const planReq = roundStockQty(Math.max(0, buy.grossDemand));

		if (existing) {
			const totalReq = roundStockQty(existing.queueRequired + planReq);
			const effectiveTarget = roundStockQty(
				Math.max(totalReq, buy.grossDemand + buy.effectiveMinStock)
			);
			const uncovered = roundStockQty(
				Math.max(0, effectiveTarget - (existing.usableStock + existing.inProgressQuantity))
			);
			const purchaseSuggested =
				uncovered <= 0
					? 0
					: item.baseUnit === 'unit'
						? Math.ceil(uncovered - 1e-9)
						: uncovered;
			const afterStock = roundStockQty(existing.usableStock - totalReq);
			const status: CombinedRequirementRow['status'] =
				uncovered > 1e-6
					? 'shortage'
					: existing.usableStock < totalReq && existing.inProgressQuantity > 1e-6
						? 'in_queue'
						: item.minStock > 0 && afterStock < item.minStock
							? 'low_stock'
							: 'ok';

			map.set(buy.itemId, {
				...existing,
				planRequired: planReq,
				totalRequired: totalReq,
				uncoveredShortage: uncovered,
				purchaseSuggested: Math.max(purchaseSuggested, buy.purchaseQuantity),
				afterStock,
				status,
				source: 'both'
			});
		} else {
			const usableStock = roundStockQty(getActiveUsableStock(item));
			const uncovered = roundStockQty(Math.max(0, buy.purchaseQuantity));
			const afterStock = roundStockQty(usableStock - planReq);
			const status: CombinedRequirementRow['status'] =
				uncovered > 1e-6
					? 'shortage'
					: item.minStock > 0 && afterStock < item.minStock
						? 'low_stock'
						: 'ok';

			map.set(buy.itemId, {
				itemId: buy.itemId,
				item,
				queueRequired: 0,
				planRequired: planReq,
				totalRequired: planReq,
				usableStock,
				inProgressQuantity: roundStockQty(buy.inProgress),
				uncoveredShortage: uncovered,
				purchaseSuggested: buy.purchaseQuantity,
				afterStock,
				status,
				source: 'plan',
				usedByOrderCount: 0
			});
		}
	}

	const prio: Record<CombinedRequirementRow['status'], number> = {
		shortage: 0,
		in_queue: 1,
		low_stock: 2,
		ok: 3
	};
	return Array.from(map.values()).sort((a, b) => {
		const diff = prio[a.status] - prio[b.status];
		if (diff !== 0) return diff;
		return a.item.name.localeCompare(b.item.name, 'es');
	});
}
