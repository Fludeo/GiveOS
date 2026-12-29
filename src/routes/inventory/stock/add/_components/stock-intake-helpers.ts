import {
	isRecipeDivisible,
	type Item,
	type UnitOfMeasure
} from '#lib/features/items/domain/item.entity';
import type { RecipeTreeNode } from '#lib/features/recipes/domain/recipe.entity';

export function resolveInitialIntakeQty(item: Item, initialQty: number | ''): number | '' {
	if (initialQty !== '' && Number(initialQty) > 0) {
		if (item.replenishmentMode === 'make') {
			const y = item.yieldQuantity && item.yieldQuantity > 0 ? item.yieldQuantity : 1;
			const div = isRecipeDivisible(item);
			return div
				? Number(Number(initialQty).toFixed(2))
				: Number((Math.max(y, Math.ceil(Number(initialQty) / y) * y)).toFixed(2));
		}
		return Number(Number(initialQty).toFixed(2));
	}
	if (item.replenishmentMode === 'make') {
		const y = item.yieldQuantity && item.yieldQuantity > 0 ? item.yieldQuantity : 1;
		return isRecipeDivisible(item) ? 1 : y;
	}
	return '';
}

export function resolveIntakeStepperStep(
	item: Item,
	isDivisible: boolean,
	yieldQuantity: number
): number {
	if (item.replenishmentMode === 'make') {
		return isDivisible ? 1 : yieldQuantity;
	}
	if (item.baseUnit === 'g' || item.baseUnit === 'ml') return 50;
	if (item.baseUnit === 'kg' || item.baseUnit === 'l') return 1;
	return 1;
}

export function buildIntakeItemsMap(allItems: Item[], item: Item): Map<string, Item> {
	const map = new Map<string, Item>();
	for (const i of allItems) {
		map.set(i.id, i);
	}
	if (!map.has(item.id)) {
		map.set(item.id, item);
	}
	return map;
}

export function buildIntakeLinesByParentMap(
	recipeSummaries: Record<string, { nodes: RecipeTreeNode[] }> | undefined,
	recipeSummary: { nodes: RecipeTreeNode[] } | undefined,
	itemId: string
): Map<string, Array<{ componentItemId: string; quantity: number; unit: UnitOfMeasure }>> {
	const map = new Map<
		string,
		Array<{ componentItemId: string; quantity: number; unit: UnitOfMeasure }>
	>();
	for (const [parentId, summary] of Object.entries(recipeSummaries ?? {})) {
		map.set(
			parentId,
			(summary?.nodes ?? []).map((n) => ({
				componentItemId: n.component.id,
				quantity: n.quantity,
				unit: n.unit
			}))
		);
	}
	if (recipeSummary && !map.has(itemId)) {
		map.set(
			itemId,
			(recipeSummary.nodes ?? []).map((n) => ({
				componentItemId: n.component.id,
				quantity: n.quantity,
				unit: n.unit
			}))
		);
	}
	return map;
}

export function computeEstimatedPrepMinutes(
	item: Item,
	inputQtyNum: number,
	isDivisible: boolean,
	yieldQuantity: number
): number {
	if (item.replenishmentMode !== 'make' || !item.prepTimeMinutes || item.prepTimeMinutes <= 0) {
		return 0;
	}
	if (isDivisible) {
		if (inputQtyNum <= 0) return 0;
		return Math.round((item.prepTimeMinutes / yieldQuantity) * inputQtyNum);
	}
	if (inputQtyNum <= 0) {
		return item.prepTimeMinutes;
	}
	const tandas = Math.ceil(inputQtyNum / yieldQuantity);
	return tandas * item.prepTimeMinutes;
}

export function formatPrepDuration(mins: number): string {
	if (mins < 60) return `${mins} min`;
	const h = Math.floor(mins / 60);
	const m = mins % 60;
	return m > 0 ? `${h}h ${m}m` : `${h}h`;
}
