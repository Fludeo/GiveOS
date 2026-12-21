import {
	applyLotSizing,
	canItemBeMade,
	convertQuantity,
	getActiveUsableStock,
	getBatchStep,
	getDirectUnitCost,
	getLotSizingMode,
	getMinBatchQuantity,
	getUsableStockAtDate,
	isImmediateShelfLife,
	isPhantomItem,
	roundStockQty,
	type Item,
	type LotSizingMode,
	type ReplenishmentMode,
	type UnitOfMeasure
} from '#lib/features/items/domain/item.entity';
import type {
	OrderItem,
	SalesProductWithItems
} from '#lib/features/orders/domain/order.entity';
import type { RecipeLine } from '#lib/features/recipes/domain/recipe.entity';
import type { ProductionOrder } from './production-order.entity';

export interface MrpPreorderItemInput {
	orderItemId?: string;
	salesProductId: string;
	quantity: number;
	deliveryDate?: Date | null;
	configuration?: OrderItem['configuration'];
}

export interface MrpOverride {
	quantity?: number | null;
	mode?: 'buy' | 'make';
}

export interface MrpCalculationInput {
	items: Item[];
	recipeLines: RecipeLine[];
	salesProducts: SalesProductWithItems[];
	preorderItems?: MrpPreorderItemInput[];
	ephemeralForecast?: Record<string, number>;
	manualItemDemands?: Array<{ itemId: string; quantity: number }>;
	openProductionOrders?: Array<
		Pick<
			ProductionOrder,
			'id' | 'itemId' | 'plannedQuantity' | 'producedQuantity' | 'status' | 'scheduledFor'
		>
	>;
	targetDate: Date;
	now?: Date;
	includeZeroDemandMinStock?: boolean;
	overrides?: Record<string, MrpOverride>;
}

export interface MrpProductionRow {
	itemId: string;
	code: string;
	name: string;
	baseUnit: UnitOfMeasure;
	replenishmentMode: ReplenishmentMode;
	resolvedMode: 'make';
	canToggleMode: boolean;
	bomDepth: number;
	grossDemand: number;
	effectiveMinStock: number;
	usableStock: number;
	reservedForOpenOrders: number;
	inProgress: number;
	rawShortage: number;
	suggestedQuantity: number;
	plannedQuantity: number;
	hasOverride: boolean;
	isOverriddenMode: boolean;
	lotSizingMode: LotSizingMode;
	yieldQuantity: number;
	batchStep: number;
	minBatchQuantity: number;
	isImmediate: boolean;
	missingRecipeWarning: boolean;
	onlyJitDemand: boolean;
}

export interface MrpPhantomRow {
	itemId: string;
	code: string;
	name: string;
	baseUnit: UnitOfMeasure;
	grossDemand: number;
	propagatedQuantity: number;
}

export interface MrpShoppingRow {
	itemId: string;
	code: string;
	name: string;
	baseUnit: UnitOfMeasure;
	replenishmentMode: ReplenishmentMode;
	resolvedMode: 'buy';
	canToggleMode: boolean;
	grossDemand: number;
	effectiveMinStock: number;
	usableStock: number;
	reservedForOpenOrders: number;
	inProgress: number;
	rawShortage: number;
	plannedQuantity: number;
	purchaseQuantity: number;
	hasOverride: boolean;
	isOverriddenMode: boolean;
	estimatedUnitCost: number;
	estimatedCost: number;
}

export interface MrpPlanResult {
	targetDate: Date;
	productionRows: MrpProductionRow[];
	phantomRows: MrpPhantomRow[];
	shoppingList: MrpShoppingRow[];
	totalEstimatedPurchaseCost: number;
}

/**
 * Adaptador para resolver los componentes de un `orderItem` considerando
 * `configuration.resolvedComponents` (cuando existe) o fallback a `salesProduct.components`.
 */
export function resolveOrderItemComponents(
	orderItem: Pick<MrpPreorderItemInput, 'configuration'>,
	salesProduct: Pick<SalesProductWithItems, 'components'>
): Array<{ itemId: string; quantity: number }> {
	const resolved = orderItem.configuration?.resolvedComponents;
	if (Array.isArray(resolved) && resolved.length > 0) {
		return resolved.map((rc) => ({ itemId: rc.itemId, quantity: rc.quantity }));
	}
	return (salesProduct.components ?? []).map((c) => ({
		itemId: c.itemId,
		quantity: c.quantity
	}));
}

/**
 * Calcula la profundidad BOM de cada ítem:
 * - 0 si no tiene líneas de receta (hoja / componente base).
 * - 1 + max(bomDepth de sus hijos) si tiene receta.
 * Ordenar Bottom-Up equivale a ordenar por `bomDepth ASC` (hijos primero, padres al último).
 */
export function computeBomDepthMap(
	items: Array<{ id: string }>,
	recipeLines: Array<{ parentItemId: string; componentItemId: string }>
): Map<string, number> {
	const childrenByParent = new Map<string, string[]>();
	for (const line of recipeLines) {
		const list = childrenByParent.get(line.parentItemId) ?? [];
		list.push(line.componentItemId);
		childrenByParent.set(line.parentItemId, list);
	}

	const memo = new Map<string, number>();
	const visiting = new Set<string>();

	const dfs = (id: string): number => {
		if (memo.has(id)) return memo.get(id)!;
		if (visiting.has(id)) return 0;
		visiting.add(id);
		let maxChild = -1;
		for (const childId of childrenByParent.get(id) ?? []) {
			const d = dfs(childId);
			if (d > maxChild) maxChild = d;
		}
		visiting.delete(id);
		const depth = maxChild + 1;
		memo.set(id, depth);
		return depth;
	};

	for (const item of items) {
		dfs(item.id);
	}
	for (const line of recipeLines) {
		dfs(line.parentItemId);
		dfs(line.componentItemId);
	}

	return memo;
}

/**
 * Acumula el consumo teórico directo de una cantidad a producir de `itemId`,
 * aplanando recursivamente cualquier sub-receta marcada como `isPhantom === true`.
 */
export function flattenDirectConsumption(
	itemId: string,
	quantityToProduce: number,
	itemsById: Map<string, Item>,
	linesByParent: Map<string, RecipeLine[]>,
	targetMap: Map<string, number> = new Map(),
	depth: number = 0
): Map<string, number> {
	if (depth > 25 || quantityToProduce <= 1e-9) return targetMap;
	const parent = itemsById.get(itemId);
	if (!parent) return targetMap;
	const yieldQty = parent.yieldQuantity > 0 ? parent.yieldQuantity : 1;
	const lines = linesByParent.get(itemId) ?? [];

	for (const line of lines) {
		const comp = itemsById.get(line.componentItemId);
		if (!comp) continue;
		const reqInBase = convertQuantity(
			(line.quantity * quantityToProduce) / yieldQty,
			line.unit,
			comp.baseUnit
		);
		if (reqInBase <= 1e-9) continue;

		if (isPhantomItem(comp) && (linesByParent.get(comp.id)?.length ?? 0) > 0) {
			flattenDirectConsumption(comp.id, reqInBase, itemsById, linesByParent, targetMap, depth + 1);
		} else {
			targetMap.set(comp.id, roundStockQty((targetMap.get(comp.id) ?? 0) + reqInBase));
		}
	}

	return targetMap;
}

/**
 * Motor MRP puro (sin acceso a DB ni efectos colaterales).
 * Puede ejecutarse tanto en servidor como reactivamente en cliente (Svelte 5 `$derived`).
 */
export function calculateMrp(input: MrpCalculationInput): MrpPlanResult {
	const {
		items,
		recipeLines,
		salesProducts,
		preorderItems = [],
		ephemeralForecast = {},
		manualItemDemands = [],
		openProductionOrders = [],
		targetDate,
		now = new Date(),
		includeZeroDemandMinStock = false,
		overrides = {}
	} = input;

	const itemsById = new Map<string, Item>(items.map((i) => [i.id, i]));
	const salesProductsById = new Map<string, SalesProductWithItems>(
		salesProducts.map((sp) => [sp.id, sp])
	);
	const linesByParent = new Map<string, RecipeLine[]>();
	for (const line of recipeLines) {
		const list = linesByParent.get(line.parentItemId) ?? [];
		list.push(line);
		linesByParent.set(line.parentItemId, list);
	}

	const bomDepthByItemId = computeBomDepthMap(items, recipeLines);

	// 1. Demanda raíz (por ítem) y trazabilidad de si la demanda viene exclusivamente de productos 'jit'
	const grossDemandByItemId = new Map<string, number>();
	const hasJitDemandByItemId = new Map<string, boolean>();
	const hasNonJitDemandByItemId = new Map<string, boolean>();
	const manualRootIds = new Set<string>();

	const addDemand = (itemId: string, qty: number, sourceKind: 'jit' | 'stock' | 'manual_root') => {
		if (!itemsById.has(itemId) || !Number.isFinite(qty) || qty <= 1e-9) return;
		grossDemandByItemId.set(
			itemId,
			Number(((grossDemandByItemId.get(itemId) ?? 0) + qty).toFixed(6))
		);
		if (sourceKind === 'jit') {
			hasJitDemandByItemId.set(itemId, true);
		} else if (sourceKind === 'stock') {
			hasNonJitDemandByItemId.set(itemId, true);
		} else {
			manualRootIds.add(itemId);
		}
	};

	// 1a. Forecast efímero por salesProductId (solo productos con salesProductItems)
	for (const [productId, rawQty] of Object.entries(ephemeralForecast)) {
		const qty = Number(rawQty);
		if (!Number.isFinite(qty) || qty <= 0) continue;
		const sp = salesProductsById.get(productId);
		if (!sp || !sp.components || sp.components.length === 0) continue;
		const sourceKind = sp.defaultFulfillmentMode === 'jit' ? 'jit' : 'stock';
		for (const comp of sp.components) {
			addDemand(comp.itemId, qty * comp.quantity, sourceKind);
		}
	}

	// 1b. Preorders confirmados (dentro del rango hasta targetDate)
	const targetMs = targetDate.getTime();
	for (const poItem of preorderItems) {
		const qty = Number(poItem.quantity);
		if (!Number.isFinite(qty) || qty <= 0) continue;
		if (poItem.deliveryDate) {
			const dMs = new Date(poItem.deliveryDate).getTime();
			if (Number.isFinite(dMs) && dMs > targetMs) continue;
		}
		const sp = salesProductsById.get(poItem.salesProductId);
		if (!sp) continue;
		const effectiveComponents = resolveOrderItemComponents(poItem, sp);
		if (effectiveComponents.length === 0) continue;
		const sourceKind = sp.defaultFulfillmentMode === 'jit' ? 'jit' : 'stock';
		for (const comp of effectiveComponents) {
			addDemand(comp.itemId, qty * comp.quantity, sourceKind);
		}
	}

	// 1c. Demanda directa manual (para preview/creación de una orden manual de un padre)
	for (const m of manualItemDemands) {
		const qty = Number(m.quantity);
		if (!Number.isFinite(qty) || qty <= 0) continue;
		addDemand(m.itemId, qty, 'manual_root');
	}

	// 1d. Toggle opcional: ítems con minStock > 0 sin demanda
	if (includeZeroDemandMinStock) {
		for (const item of items) {
			if (item.minStock <= 0) continue;
			if (isImmediateShelfLife(item) || isPhantomItem(item)) continue;
			if (!grossDemandByItemId.has(item.id)) {
				grossDemandByItemId.set(item.id, 0);
				hasNonJitDemandByItemId.set(item.id, true);
			}
		}
	}

	// 2. Calcular `inProgress` y reserva de componentes comprometidos por production_orders abiertas
	const inProgressByItemId = new Map<string, number>();
	const reservedForOpenOrdersByItemId = new Map<string, number>();

	for (const po of openProductionOrders) {
		if (po.status !== 'planned' && po.status !== 'in_progress') continue;
		if (po.scheduledFor) {
			const sMs = new Date(po.scheduledFor).getTime();
			if (Number.isFinite(sMs) && sMs > targetMs) continue;
		}
		const remaining = Math.max(0, Number(po.plannedQuantity) - Number(po.producedQuantity));
		if (remaining <= 1e-9) continue;

		inProgressByItemId.set(
			po.itemId,
			roundStockQty((inProgressByItemId.get(po.itemId) ?? 0) + remaining)
		);

		// Reservar componentes directos (aplanando phantom, sin bajar por sub-ensambles no-phantom)
		flattenDirectConsumption(
			po.itemId,
			remaining,
			itemsById,
			linesByParent,
			reservedForOpenOrdersByItemId
		);
	}

	// 3. Recolectar todos los ítems alcanzables desde la demanda inicial o con override
	const reachableIds = new Set<string>();
	const bfsQueue: string[] = [
		...grossDemandByItemId.keys(),
		...Object.keys(overrides).filter((id) => itemsById.has(id))
	];
	for (const id of bfsQueue) reachableIds.add(id);

	let head = 0;
	while (head < bfsQueue.length) {
		const curr = bfsQueue[head++];
		for (const line of linesByParent.get(curr) ?? []) {
			if (itemsById.has(line.componentItemId) && !reachableIds.has(line.componentItemId)) {
				reachableIds.add(line.componentItemId);
				bfsQueue.push(line.componentItemId);
			}
		}
	}

	// 4. Orden topológico (Kahn) top-down: padres antes que hijos
	const inDegree = new Map<string, number>();
	const adj = new Map<string, string[]>();
	for (const id of reachableIds) {
		inDegree.set(id, 0);
		adj.set(id, []);
	}
	for (const parentId of reachableIds) {
		const childrenSeen = new Set<string>();
		for (const line of linesByParent.get(parentId) ?? []) {
			const childId = line.componentItemId;
			if (!reachableIds.has(childId) || childrenSeen.has(childId)) continue;
			childrenSeen.add(childId);
			adj.get(parentId)!.push(childId);
			inDegree.set(childId, (inDegree.get(childId) ?? 0) + 1);
		}
	}

	const kahnQueue: string[] = [];
	for (const [id, deg] of inDegree.entries()) {
		if (deg === 0) kahnQueue.push(id);
	}
	kahnQueue.sort((a, b) => (bomDepthByItemId.get(b) ?? 0) - (bomDepthByItemId.get(a) ?? 0));

	const topoOrder: string[] = [];
	while (kahnQueue.length > 0) {
		const curr = kahnQueue.shift()!;
		topoOrder.push(curr);
		for (const childId of adj.get(curr) ?? []) {
			const nextDeg = (inDegree.get(childId) ?? 0) - 1;
			inDegree.set(childId, nextDeg);
			if (nextDeg === 0) kahnQueue.push(childId);
		}
	}

	// Agregar cualquier nodo restante (defensivo ante ciclos legacy)
	for (const id of reachableIds) {
		if (!topoOrder.includes(id)) topoOrder.push(id);
	}

	// 5. Procesar cada nodo en orden topológico
	const productionRows: MrpProductionRow[] = [];
	const phantomRows: MrpPhantomRow[] = [];
	const shoppingList: MrpShoppingRow[] = [];

	for (const itemId of topoOrder) {
		const item = itemsById.get(itemId);
		if (!item) continue;

		const grossDemand = roundStockQty(grossDemandByItemId.get(itemId) ?? 0);
		const override = overrides[itemId];
		const hasQtyOverride = override?.quantity !== undefined && override.quantity !== null;
		const lines = linesByParent.get(itemId) ?? [];
		const hasRecipeLines = lines.length > 0;

		// Si no hay demanda ni override ni se incluyó por minStock, saltar
		if (grossDemand <= 0 && !grossDemandByItemId.has(itemId) && !hasQtyOverride && !override?.mode) {
			continue;
		}

		const isManualRoot = manualRootIds.has(itemId);
		const isImmediate = isImmediateShelfLife(item);
		const isPhantom = isPhantomItem(item);
		const hasJit = Boolean(hasJitDemandByItemId.get(itemId));
		const hasNonJit = Boolean(hasNonJitDemandByItemId.get(itemId));
		const onlyJitDemand = hasJit && !hasNonJit && grossDemand > 0;

		const reservedForOpenOrders = roundStockQty(reservedForOpenOrdersByItemId.get(itemId) ?? 0);
		const rawUsable =
			isImmediate || isPhantom || isManualRoot ? 0 : getUsableStockAtDate(item, targetDate, now);
		const usableStock =
			isImmediate || isPhantom || isManualRoot
				? 0
				: roundStockQty(Math.max(0, rawUsable - reservedForOpenOrders));
		const inProgress = isManualRoot ? 0 : roundStockQty(inProgressByItemId.get(itemId) ?? 0);

		const effectiveMinStock =
			isImmediate || isPhantom || isManualRoot || onlyJitDemand ? 0 : Math.max(0, item.minStock);

		const rawShortage = roundStockQty(
			Math.max(0, grossDemand + effectiveMinStock - (usableStock + inProgress))
		);

		let resolvedMode: 'buy' | 'make';
		let isOverriddenMode = false;
		if (item.replenishmentMode === 'buy') {
			resolvedMode = 'buy';
		} else if (item.replenishmentMode === 'make') {
			resolvedMode = 'make';
		} else {
			// 'both'
			if (override?.mode === 'buy' || override?.mode === 'make') {
				resolvedMode = override.mode;
				isOverriddenMode = true;
			} else {
				resolvedMode = hasRecipeLines ? 'make' : 'buy';
			}
		}

		const canToggleMode = item.replenishmentMode === 'both';

		if (resolvedMode === 'make') {
			if (isPhantom) {
				const propagatedQuantity = hasQtyOverride
					? Math.max(0, roundStockQty(Number(override!.quantity)))
					: rawShortage;
				if (grossDemand > 0 || propagatedQuantity > 0) {
					phantomRows.push({
						itemId: item.id,
						code: item.code,
						name: item.name,
						baseUnit: item.baseUnit,
						grossDemand,
						propagatedQuantity
					});
				}
				if (propagatedQuantity > 0 && hasRecipeLines) {
					const yieldQty = item.yieldQuantity > 0 ? item.yieldQuantity : 1;
					const childSource = onlyJitDemand ? 'jit' : 'stock';
					for (const line of lines) {
						const child = itemsById.get(line.componentItemId);
						if (!child) continue;
						const reqQty = convertQuantity(
							(line.quantity * propagatedQuantity) / yieldQty,
							line.unit,
							child.baseUnit
						);
						addDemand(child.id, reqQty, childSource);
					}
				}
				continue;
			}

			const suggestedQuantity = rawShortage > 0 ? applyLotSizing(rawShortage, item) : 0;
			const plannedQuantity = hasQtyOverride
				? Math.max(0, roundStockQty(Number(override!.quantity)))
				: suggestedQuantity;

			// Corte y propagación: solo la cantidad planificada a fabricar se explota hacia hijos
			if (plannedQuantity > 0 && hasRecipeLines) {
				const yieldQty = item.yieldQuantity > 0 ? item.yieldQuantity : 1;
				const childSource = onlyJitDemand ? 'jit' : 'stock';
				for (const line of lines) {
					const child = itemsById.get(line.componentItemId);
					if (!child) continue;
					const reqQty = convertQuantity(
						(line.quantity * plannedQuantity) / yieldQty,
						line.unit,
						child.baseUnit
					);
					addDemand(child.id, reqQty, childSource);
				}
			}

			if (grossDemand > 0 || rawShortage > 0 || plannedQuantity > 0 || hasQtyOverride) {
				productionRows.push({
					itemId: item.id,
					code: item.code,
					name: item.name,
					baseUnit: item.baseUnit,
					replenishmentMode: item.replenishmentMode,
					resolvedMode: 'make',
					canToggleMode,
					bomDepth: bomDepthByItemId.get(item.id) ?? 0,
					grossDemand,
					effectiveMinStock,
					usableStock,
					reservedForOpenOrders,
					inProgress,
					rawShortage,
					suggestedQuantity,
					plannedQuantity,
					hasOverride: hasQtyOverride,
					isOverriddenMode,
					lotSizingMode: getLotSizingMode(item),
					yieldQuantity: item.yieldQuantity > 0 ? item.yieldQuantity : 1,
					batchStep: getBatchStep(item),
					minBatchQuantity: getMinBatchQuantity(item),
					isImmediate,
					missingRecipeWarning: plannedQuantity > 0 && !hasRecipeLines && canItemBeMade(item),
					onlyJitDemand
				});
			}
		} else {
			// resolvedMode === 'buy'
			const suggestedQuantity = rawShortage;
			const plannedQuantity = hasQtyOverride
				? Math.max(0, roundStockQty(Number(override!.quantity)))
				: suggestedQuantity;

			// Redondeo hacia arriba recién en la lista de compras final para baseUnit === 'unit'
			const purchaseQuantity =
				plannedQuantity <= 0
					? 0
					: item.baseUnit === 'unit'
						? Math.ceil(plannedQuantity - 1e-9)
						: plannedQuantity;

			const estimatedUnitCost = getDirectUnitCost(item);
			const estimatedCost = Math.round(purchaseQuantity * estimatedUnitCost * 100) / 100;

			if (purchaseQuantity > 0 || hasQtyOverride || isOverriddenMode) {
				shoppingList.push({
					itemId: item.id,
					code: item.code,
					name: item.name,
					baseUnit: item.baseUnit,
					replenishmentMode: item.replenishmentMode,
					resolvedMode: 'buy',
					canToggleMode,
					grossDemand,
					effectiveMinStock,
					usableStock,
					reservedForOpenOrders,
					inProgress,
					rawShortage,
					plannedQuantity,
					purchaseQuantity,
					hasOverride: hasQtyOverride,
					isOverriddenMode,
					estimatedUnitCost: Math.round(estimatedUnitCost * 10000) / 10000,
					estimatedCost
				});
			}
		}
	}

	const totalEstimatedPurchaseCost =
		Math.round(shoppingList.reduce((acc, r) => acc + r.estimatedCost, 0) * 100) / 100;

	return {
		targetDate,
		productionRows,
		phantomRows,
		shoppingList,
		totalEstimatedPurchaseCost
	};
}

export type ConsolidatedComponentStatus = 'shortage' | 'in_queue' | 'low_stock' | 'ok';

export interface ConsolidatedComponentRequirement {
	itemId: string;
	item: Item;
	requiredQuantity: number;
	usableStock: number;
	inProgressQuantity: number;
	immediateShortage: number;
	uncoveredShortage: number;
	afterStock: number;
	afterWithInProgress: number;
	isCoveredByQueue: boolean;
	isBelowMinStock: boolean;
	status: ConsolidatedComponentStatus;
	usedByOrderCount: number;
	usedByItemNames: string[];
}

export interface ConsolidateOpenOrderRequirementsInput {
	items: Item[];
	recipeLines: RecipeLine[];
	scopedOpenOrders: Array<
		Pick<ProductionOrder, 'id' | 'itemId' | 'plannedQuantity' | 'producedQuantity' | 'status'>
	>;
	allOpenOrders?: Array<
		Pick<ProductionOrder, 'id' | 'itemId' | 'plannedQuantity' | 'producedQuantity' | 'status'>
	>;
	now?: Date;
}

const CONSOLIDATED_STATUS_PRIORITY: Record<ConsolidatedComponentStatus, number> = {
	shortage: 0,
	in_queue: 1,
	low_stock: 2,
	ok: 3
};

/**
 * Consolida todos los componentes requeridos por un conjunto de órdenes de producción abiertas.
 * - Explota recetas phantom hacia sus insumos reales; frena en sub-ensambles no-phantom (sin doble conteo).
 * - Cruza contra stock utilizable y contra cantidades ya en cola (`planned` / `in_progress`) para
 *   distinguir faltantes reales de compra (`shortage`) de sub-ensambles cubiertos por otra orden (`in_queue`).
 */
export function consolidateOpenOrderRequirements(
	input: ConsolidateOpenOrderRequirementsInput
): ConsolidatedComponentRequirement[] {
	const { items, recipeLines, scopedOpenOrders, allOpenOrders, now = new Date() } = input;
	const itemsById = new Map<string, Item>(items.map((i) => [i.id, i]));
	const linesByParent = new Map<string, RecipeLine[]>();
	for (const line of recipeLines) {
		const list = linesByParent.get(line.parentItemId) ?? [];
		list.push(line);
		linesByParent.set(line.parentItemId, list);
	}

	const queueSource = allOpenOrders ?? scopedOpenOrders;
	const inProgressByItemId = new Map<string, number>();
	for (const order of queueSource) {
		if (order.status !== 'planned' && order.status !== 'in_progress') continue;
		const remaining = Math.max(0, order.plannedQuantity - order.producedQuantity);
		if (remaining <= 1e-9) continue;
		inProgressByItemId.set(
			order.itemId,
			roundStockQty((inProgressByItemId.get(order.itemId) ?? 0) + remaining)
		);
	}

	const requiredByItemId = new Map<string, number>();
	const orderCountByItemId = new Map<string, number>();
	const parentNamesByItemId = new Map<string, Set<string>>();

	for (const order of scopedOpenOrders) {
		if (order.status !== 'planned' && order.status !== 'in_progress') continue;
		const remaining = Math.max(0, order.plannedQuantity - order.producedQuantity);
		if (remaining <= 1e-9) continue;

		const parentItem = itemsById.get(order.itemId);
		const reqMap = flattenDirectConsumption(order.itemId, remaining, itemsById, linesByParent);
		for (const [compId, qty] of reqMap.entries()) {
			if (qty <= 1e-9) continue;
			requiredByItemId.set(compId, roundStockQty((requiredByItemId.get(compId) ?? 0) + qty));
			orderCountByItemId.set(compId, (orderCountByItemId.get(compId) ?? 0) + 1);
			if (parentItem) {
				const names = parentNamesByItemId.get(compId) ?? new Set<string>();
				names.add(parentItem.name);
				parentNamesByItemId.set(compId, names);
			}
		}
	}

	const results: ConsolidatedComponentRequirement[] = [];
	for (const [itemId, requiredQuantity] of requiredByItemId.entries()) {
		const item = itemsById.get(itemId);
		if (!item) continue;

		const usableStock = roundStockQty(getActiveUsableStock(item, now));
		const inProgressQuantity = roundStockQty(inProgressByItemId.get(itemId) ?? 0);
		const immediateShortage = roundStockQty(Math.max(0, requiredQuantity - usableStock));
		const uncoveredShortage = roundStockQty(
			Math.max(0, requiredQuantity - (usableStock + inProgressQuantity))
		);
		const afterStock = roundStockQty(usableStock - requiredQuantity);
		const afterWithInProgress = roundStockQty(usableStock + inProgressQuantity - requiredQuantity);

		let status: ConsolidatedComponentStatus;
		let isCoveredByQueue = false;
		let isBelowMinStock = false;

		if (uncoveredShortage > 1e-6) {
			status = 'shortage';
		} else if (immediateShortage > 1e-6 && inProgressQuantity > 1e-6) {
			status = 'in_queue';
			isCoveredByQueue = true;
		} else if (item.minStock > 0 && afterStock < item.minStock) {
			status = 'low_stock';
			isBelowMinStock = true;
		} else {
			status = 'ok';
		}

		results.push({
			itemId,
			item,
			requiredQuantity,
			usableStock,
			inProgressQuantity,
			immediateShortage,
			uncoveredShortage,
			afterStock,
			afterWithInProgress,
			isCoveredByQueue,
			isBelowMinStock,
			status,
			usedByOrderCount: orderCountByItemId.get(itemId) ?? 0,
			usedByItemNames: Array.from(parentNamesByItemId.get(itemId) ?? [])
		});
	}

	return results.sort((a, b) => {
		const prioDiff = CONSOLIDATED_STATUS_PRIORITY[a.status] - CONSOLIDATED_STATUS_PRIORITY[b.status];
		if (prioDiff !== 0) return prioDiff;
		return a.item.name.localeCompare(b.item.name, 'es');
	});
}
