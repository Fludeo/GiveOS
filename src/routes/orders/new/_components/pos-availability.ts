import {
	getProductAvailableStock,
	hasProductStockTracking,
	type SalesProductWithItems
} from '#lib/features/orders/domain/order.entity';
import type { DraftOrderLine } from '../../_components/utils';

export interface ProductAvailabilityInfo {
	shelfStock: number;
	maxProducibleNow: number;
	hasImmediateComponent: boolean;
	atpWarningMaterials: string[];
}

export function computeReservedItemStock(
	salesProducts: SalesProductWithItems[],
	draftLines: DraftOrderLine[]
): Record<string, number> {
	const reserved: Record<string, number> = {};
	const byId = new Map(salesProducts.map((p) => [p.id, p]));
	for (const line of draftLines) {
		if (line.fulfillmentType !== 'immediate' || line.quantity <= 0) continue;
		const prod = byId.get(line.salesProductId);
		if (!prod?.components) continue;
		for (const comp of prod.components) {
			if (comp.quantity <= 0 || !comp.itemId) continue;
			reserved[comp.itemId] = (reserved[comp.itemId] ?? 0) + comp.quantity * line.quantity;
		}
	}
	return reserved;
}

export function computeLiveSalesProducts(
	salesProducts: SalesProductWithItems[],
	shortcutOverrides: Record<string, boolean>,
	reservedItemStock: Record<string, number>
): SalesProductWithItems[] {
	return salesProducts.map((prod) => ({
		...prod,
		isShortcut: shortcutOverrides[prod.id] ?? prod.isShortcut,
		components: prod.components.map((comp) => ({
			...comp,
			item: comp.item
				? {
						...comp.item,
						currentStock: Math.max(
							0,
							Number(
								((comp.item.currentStock ?? 0) - (reservedItemStock[comp.itemId] ?? 0)).toFixed(4)
							)
						)
					}
				: comp.item
		}))
	}));
}

export function computeImmediateQtyByProduct(
	draftLines: DraftOrderLine[]
): Record<string, number> {
	const map: Record<string, number> = {};
	for (const line of draftLines) {
		if (line.fulfillmentType !== 'immediate' || line.quantity <= 0) continue;
		map[line.salesProductId] = Number(
			((map[line.salesProductId] ?? 0) + line.quantity).toFixed(4)
		);
	}
	return map;
}

export function computeLiveAvailabilityMap(
	liveSalesProducts: SalesProductWithItems[],
	baseMap: Record<string, ProductAvailabilityInfo>,
	immediateQtyByProduct: Record<string, number>
): Record<string, ProductAvailabilityInfo> {
	const map: Record<string, ProductAvailabilityInfo> = {};
	for (const prod of liveSalesProducts) {
		const base = baseMap[prod.id];
		const inCart = immediateQtyByProduct[prod.id] ?? 0;
		if (base) {
			const remShelf = Math.max(0, Number((base.shelfStock - inCart).toFixed(4)));
			const jitUsed = Math.max(0, inCart - base.shelfStock);
			const remProducible = Math.max(0, Number((base.maxProducibleNow - jitUsed).toFixed(4)));
			map[prod.id] = {
				shelfStock: Math.floor(remShelf + 1e-9),
				maxProducibleNow: Math.floor(remProducible + 1e-9),
				hasImmediateComponent: base.hasImmediateComponent,
				atpWarningMaterials: base.atpWarningMaterials ?? []
			};
		} else {
			const fallbackShelf = Math.max(0, getProductAvailableStock(prod));
			map[prod.id] = {
				shelfStock: fallbackShelf,
				maxProducibleNow: 0,
				hasImmediateComponent: false,
				atpWarningMaterials: []
			};
		}
	}
	return map;
}

export function computeCartQtyByProduct(draftLines: DraftOrderLine[]): Record<string, number> {
	const map: Record<string, number> = {};
	for (const line of draftLines) {
		if (line.quantity <= 0) continue;
		map[line.salesProductId] = Number(((map[line.salesProductId] ?? 0) + line.quantity).toFixed(2));
	}
	return map;
}

export function getMaxImmediateQtyForProduct(
	liveProd: SalesProductWithItems | undefined,
	availability: ProductAvailabilityInfo | undefined
): number {
	if (!liveProd || !hasProductStockTracking(liveProd)) return Infinity;
	if (!availability) return getProductAvailableStock(liveProd);
	return availability.hasImmediateComponent
		? availability.maxProducibleNow
		: availability.shelfStock + availability.maxProducibleNow;
}
