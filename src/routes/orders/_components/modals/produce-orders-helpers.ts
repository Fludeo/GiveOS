import type {
	OrderWithItems,
	SalesProductWithItems
} from '#lib/features/orders/domain/order.entity';
import {
	getActiveUsableStock,
	isImmediateShelfLife,
	getShelfLifePolicy,
	getShelfLifeValue,
	type ShelfLifePolicy
} from '#lib/features/items/domain/item.entity';

export interface ComponentBreakdown {
	itemId: string;
	itemName: string;
	itemCode: string;
	replenishmentMode: 'buy' | 'make' | 'both';
	baseUnit: string;
	perUnitQty: number;
	requiredTotalQty: number;
	usableStock: number;
	coverableProductUnits: number;
	isImmediate: boolean;
	shelfLifePolicy: ShelfLifePolicy;
	shelfLifeValue: number | null;
	recipeStep: number;
}

export interface ConsolidatedProduct {
	salesProductId: string;
	productName: string;
	totalQty: number;
	ordersCount: number;
	isCombo: boolean;
	availableDisplayStock: number | null;
	itemId: string | null;
	componentMultiplier: number;
	recipeStep: number;
	isImmediate: boolean;
	shelfLifePolicy: ShelfLifePolicy;
	shelfLifeValue: number | null;
	components: ComponentBreakdown[];
}

export function formatQty(val: number): string {
	return new Intl.NumberFormat('es-AR', {
		maximumFractionDigits: 2,
		minimumFractionDigits: 0
	}).format(val);
}

export function formatUnit(unit: string | null | undefined): string {
	if (!unit || unit === 'unit') return 'u.';
	return unit;
}

export function consolidateOrderProducts(
	selectedOrders: OrderWithItems[],
	salesProducts: SalesProductWithItems[],
	now: Date = new Date()
): ConsolidatedProduct[] {
	const map = new Map<string, ConsolidatedProduct>();
	const spMap = new Map(salesProducts.map((sp) => [sp.id, sp]));

	for (const order of selectedOrders) {
		for (const line of order.items) {
			if (line.status !== 'pending_delivery') continue;
			const existing = map.get(line.salesProductId);
			if (existing) {
				existing.totalQty += line.quantity;
				existing.ordersCount += 1;
				for (const comp of existing.components) {
					comp.requiredTotalQty = Number((existing.totalQty * comp.perUnitQty).toFixed(4));
				}
			} else {
				const sp = spMap.get(line.salesProductId);
				const components: ComponentBreakdown[] = [];

				if (sp && sp.components.length > 0) {
					for (const comp of sp.components) {
						if (comp.quantity <= 0 || !comp.item) continue;
						const compItem = comp.item;
						const compImmediate =
							compItem.replenishmentMode !== 'buy' && isImmediateShelfLife(compItem);
						const compShelfPolicy: ShelfLifePolicy =
							compItem.replenishmentMode !== 'buy' ? getShelfLifePolicy(compItem) : 'none';
						const compShelfValue: number | null =
							compItem.replenishmentMode !== 'buy' ? getShelfLifeValue(compItem) : null;
						const usableStock = compImmediate ? 0 : getActiveUsableStock(compItem, now);
						const coverableProductUnits = compImmediate
							? 0
							: Math.floor((usableStock + 1e-9) / comp.quantity);
						const rawYield =
							compItem.yieldQuantity && compItem.yieldQuantity > 0
								? compItem.yieldQuantity
								: 1;

						components.push({
							itemId: compItem.id,
							itemName: compItem.name,
							itemCode: compItem.code,
							replenishmentMode: compItem.replenishmentMode,
							baseUnit: compItem.baseUnit,
							perUnitQty: comp.quantity,
							requiredTotalQty: Number((line.quantity * comp.quantity).toFixed(4)),
							usableStock,
							coverableProductUnits,
							isImmediate: compImmediate,
							shelfLifePolicy: compShelfPolicy,
							shelfLifeValue: compShelfValue,
							recipeStep:
								compItem.replenishmentMode !== 'buy'
									? Math.max(1, Number(rawYield.toFixed(2)))
									: 1
						});
					}
				}

				const isCombo = components.length > 1;
				const availableDisplayStock: number | null =
					components.length > 0
						? Math.max(0, Math.min(...components.map((c) => c.coverableProductUnits)))
						: null;

				let itemId: string | null = null;
				let componentMultiplier = 1;
				let recipeStep = 1;
				let isImmediate = false;
				let shelfLifePolicy: ShelfLifePolicy = 'none';
				let shelfLifeValue: number | null = null;

				if (components.length === 1) {
					const only = components[0];
					isImmediate = only.isImmediate;
					shelfLifePolicy = only.shelfLifePolicy;
					shelfLifeValue = only.shelfLifeValue;
					componentMultiplier = only.perUnitQty || 1;
					if (only.replenishmentMode !== 'buy') {
						itemId = only.itemId;
						recipeStep = Math.max(
							1,
							Number((only.recipeStep / componentMultiplier).toFixed(2))
						);
					}
				}

				map.set(line.salesProductId, {
					salesProductId: line.salesProductId,
					productName: line.productName,
					totalQty: line.quantity,
					ordersCount: 1,
					isCombo,
					availableDisplayStock,
					itemId,
					componentMultiplier,
					recipeStep,
					isImmediate,
					shelfLifePolicy,
					shelfLifeValue,
					components
				});
			}
		}
	}

	return Array.from(map.values());
}

export function getTakenFromDisplay(
	prod: ConsolidatedProduct,
	useDisplayStock: boolean
): number {
	if (!useDisplayStock || !prod.availableDisplayStock || prod.availableDisplayStock <= 0) {
		return 0;
	}
	return Math.min(prod.totalQty, prod.availableDisplayStock);
}

export function getMinKitchenQty(
	prod: ConsolidatedProduct,
	useDisplayStock: boolean
): number {
	return Math.max(0, prod.totalQty - getTakenFromDisplay(prod, useDisplayStock));
}

export function getSuggestedBatchQty(minQty: number, step: number): number {
	if (minQty <= 0 || step <= 1) return minQty;
	return Math.max(step, Math.ceil(minQty / step) * step);
}

export function getProducedQty(
	prod: ConsolidatedProduct,
	useDisplayStock: boolean,
	customProducedByProduct: Record<string, number>
): number {
	const minQty = getMinKitchenQty(prod, useDisplayStock);
	if (prod.isImmediate) {
		return minQty;
	}
	const custom = customProducedByProduct[prod.salesProductId];
	if (custom === undefined || Number.isNaN(custom) || custom < minQty) {
		return minQty;
	}
	return custom;
}

export function getCompKey(salesProductId: string, itemId: string): string {
	return `${salesProductId}:${itemId}`;
}

export function getCompTakenFromDisplay(
	comp: ComponentBreakdown,
	useDisplayStock: boolean
): number {
	if (!useDisplayStock || comp.isImmediate || comp.usableStock <= 0) return 0;
	return Number(Math.min(comp.requiredTotalQty, comp.usableStock).toFixed(4));
}

export function getCompMinKitchenQty(
	comp: ComponentBreakdown,
	useDisplayStock: boolean
): number {
	return Number(
		Math.max(0, comp.requiredTotalQty - getCompTakenFromDisplay(comp, useDisplayStock)).toFixed(4)
	);
}

export function getCompProducedQty(
	salesProductId: string,
	comp: ComponentBreakdown,
	useDisplayStock: boolean,
	customProducedByComponent: Record<string, number>
): number {
	const minQty = getCompMinKitchenQty(comp, useDisplayStock);
	if (comp.isImmediate || comp.replenishmentMode === 'buy') return minQty;
	const key = getCompKey(salesProductId, comp.itemId);
	const custom = customProducedByComponent[key];
	if (custom === undefined || Number.isNaN(custom) || custom < minQty) {
		return minQty;
	}
	return custom;
}

export function computeExtraStockMap(
	consolidatedProducts: ConsolidatedProduct[],
	useDisplayStock: boolean,
	customProducedByProduct: Record<string, number>,
	customProducedByComponent: Record<string, number>
): Record<string, number> {
	const extra: Record<string, number> = {};
	for (const prod of consolidatedProducts) {
		if (prod.isCombo) {
			for (const comp of prod.components) {
				if (comp.replenishmentMode === 'buy' || comp.isImmediate) continue;
				const minQty = getCompMinKitchenQty(comp, useDisplayStock);
				const actual = getCompProducedQty(
					prod.salesProductId,
					comp,
					useDisplayStock,
					customProducedByComponent
				);
				const diff = Number((actual - minQty).toFixed(4));
				if (diff > 0) {
					extra[comp.itemId] = Number(((extra[comp.itemId] ?? 0) + diff).toFixed(4));
				}
			}
		} else {
			if (!prod.itemId || prod.isImmediate) continue;
			const minQty = getMinKitchenQty(prod, useDisplayStock);
			const actual = getProducedQty(prod, useDisplayStock, customProducedByProduct);
			const diff = Number((actual - minQty).toFixed(4));
			if (diff > 0) {
				extra[prod.itemId] = Number(
					((extra[prod.itemId] ?? 0) + diff * prod.componentMultiplier).toFixed(4)
				);
			}
		}
	}
	return extra;
}
