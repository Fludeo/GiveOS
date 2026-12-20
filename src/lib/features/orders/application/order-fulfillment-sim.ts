import {
	getActiveUsableStock,
	isImmediateShelfLife,
	isRecipeDivisible,
	roundStockQty,
	type Item
} from '#lib/features/items/domain/item.entity';
import {
	simulateMultiLevelProduction,
	type RecipeLine
} from '#lib/features/recipes/domain/recipe.entity';
import {
	getProductAvailableStock,
	hasDirectStockTracking,
	hasProductStockTracking,
	type SalesProductWithItems
} from '../domain/order.entity';
import {
	getSelectedOptionDirectStockTargets,
	type OrderItemConfiguration
} from '../domain/product-options.entity';

export function buildLinesByParentMap(allRecipeLines: RecipeLine[]): Map<string, RecipeLine[]> {
	const linesByParent = new Map<string, RecipeLine[]>();
	for (const rl of allRecipeLines) {
		const list = linesByParent.get(rl.parentItemId) ?? [];
		list.push(rl);
		linesByParent.set(rl.parentItemId, list);
	}
	return linesByParent;
}

/**
 * Simula la entrega inmediata (mostrador + producción JIT en el acto) de un conjunto de líneas de venta,
 * consumiendo primero stock físico vigente (no vencido, salvo 'immediate') y luego auto-produciendo
 * los elaborados faltantes contra un pool compartido de stock en memoria.
 */
export function simulateImmediateLinesFulfillment(
	lines: Array<{
		product: SalesProductWithItems;
		quantity: number;
		configuration?: OrderItemConfiguration | null;
	}>,
	itemsById: Map<string, Item>,
	linesByParent: Map<string, RecipeLine[]>,
	now: Date
): {
	canFulfill: boolean;
	error: string | null;
	rawConsumedMap: Map<string, number>;
} {
	const workingStock = new Map<string, number>();
	for (const [id, it] of itemsById.entries()) {
		workingStock.set(id, isImmediateShelfLife(it) ? 0 : getActiveUsableStock(it, now));
	}

	const rawConsumedMap = new Map<string, number>();
	const workingDirectStock = new Map<string, number>();
	const workingOptionDirectStock = new Map<string, number>();

	const buildVirtualItemsById = (): Map<string, Item> => {
		const map = new Map<string, Item>();
		for (const [id, it] of itemsById.entries()) {
			map.set(id, {
				...it,
				currentStock: workingStock.get(id) ?? 0,
				batches: []
			});
		}
		return map;
	};

	for (const { product, quantity, configuration } of lines) {
		if (!hasProductStockTracking(product) || quantity <= 0) continue;

		const variantTargets = getSelectedOptionDirectStockTargets(
			product.optionGroups,
			configuration
		);
		if (variantTargets.length > 0) {
			for (const target of variantTargets) {
				const key = `${product.id}:${target.groupId}:${target.optionId}`;
				const avail = workingOptionDirectStock.has(key)
					? workingOptionDirectStock.get(key)!
					: Math.max(0, roundStockQty(target.directStock));
				if (quantity > avail + 1e-9) {
					return {
						canFulfill: false,
						error: `Stock insuficiente para "${product.name} (${target.label})". Disponible: ${avail} u, solicitado: ${quantity} u.`,
						rawConsumedMap
					};
				}
				workingOptionDirectStock.set(key, roundStockQty(Math.max(0, avail - quantity)));
			}
			if (product.components.length === 0) {
				continue;
			}
		}

		if (product.components.length === 0 && hasDirectStockTracking(product)) {
			const availDirect = workingDirectStock.has(product.id)
				? workingDirectStock.get(product.id)!
				: Math.max(0, roundStockQty(product.directStock ?? 0));
			if (quantity > availDirect + 1e-9) {
				return {
					canFulfill: false,
					error: `Stock insuficiente para venta inmediata de "${product.name}". Disponible: ${availDirect} u, solicitado: ${quantity} u.`,
					rawConsumedMap
				};
			}
			workingDirectStock.set(product.id, roundStockQty(Math.max(0, availDirect - quantity)));
			continue;
		}

		for (const comp of product.components) {
			if (comp.quantity <= 0) continue;
			const targetItem = itemsById.get(comp.itemId);
			if (!targetItem) {
				return {
					canFulfill: false,
					error: `Uno de los componentes de "${product.name}" no existe en el inventario.`,
					rawConsumedMap
				};
			}

			const totalItemQty = roundStockQty(quantity * comp.quantity);
			if (totalItemQty <= 0) continue;

			const isImmediate = targetItem.type === 'prepared' && isImmediateShelfLife(targetItem);
			const availStock = isImmediate ? 0 : Math.max(0, workingStock.get(targetItem.id) ?? 0);
			const fromStockQty = Math.min(availStock, totalItemQty);

			if (fromStockQty > 0) {
				workingStock.set(targetItem.id, roundStockQty(Math.max(0, availStock - fromStockQty)));
				if (targetItem.type === 'raw_material') {
					rawConsumedMap.set(
						targetItem.id,
						roundStockQty((rawConsumedMap.get(targetItem.id) ?? 0) + fromStockQty)
					);
				}
			}

			const toProduceQty = roundStockQty(totalItemQty - fromStockQty);
			if (toProduceQty <= 0) continue;

			if (targetItem.type !== 'prepared') {
				return {
					canFulfill: false,
					error: `Stock insuficiente de "${targetItem.name}" para venta inmediata de "${product.name}". Disponible: ${availStock} ${targetItem.baseUnit}, solicitado: ${totalItemQty} ${targetItem.baseUnit}.`,
					rawConsumedMap
				};
			}

			const compRecipeLines = linesByParent.get(targetItem.id) ?? [];
			if (compRecipeLines.length === 0) {
				const availShelf = getProductAvailableStock(product, now);
				return {
					canFulfill: false,
					error: `Stock insuficiente para venta de "${product.name}". Disponible en mostrador: ${availShelf} u, solicitado: ${quantity} u, y "${targetItem.name}" no tiene receta configurada para producirse al momento.`,
					rawConsumedMap
				};
			}

			const divisible = isRecipeDivisible(targetItem);
			const targetYield = targetItem.yieldQuantity > 0 ? targetItem.yieldQuantity : 1;
			const batchQtyToProduce = divisible
				? toProduceQty
				: Number((Math.ceil((toProduceQty - 1e-9) / targetYield) * targetYield).toFixed(4));
			const surplusQty = roundStockQty(Math.max(0, batchQtyToProduce - toProduceQty));

			const sim = simulateMultiLevelProduction({
				rootItemId: targetItem.id,
				producedQty: batchQtyToProduce,
				itemsById: buildVirtualItemsById(),
				linesByParent,
				now
			});

			for (const raw of sim.rawMaterials) {
				rawConsumedMap.set(
					raw.item.id,
					roundStockQty((rawConsumedMap.get(raw.item.id) ?? 0) + raw.requiredQty)
				);
			}

			if (!sim.canProduce) {
				return {
					canFulfill: false,
					error: `Stock insuficiente para venta inmediata de "${product.name}": ${sim.blockingErrors.join(' ')}`,
					rawConsumedMap
				};
			}

			for (const sub of sim.subAssemblies) {
				workingStock.set(sub.item.id, sub.projectedFinalStock);
			}
			for (const raw of sim.rawMaterials) {
				workingStock.set(raw.item.id, raw.projectedFinalStock);
			}
			if (!isImmediate && surplusQty > 0) {
				workingStock.set(
					targetItem.id,
					roundStockQty((workingStock.get(targetItem.id) ?? 0) + surplusQty)
				);
			}
		}
	}

	return { canFulfill: true, error: null, rawConsumedMap };
}
