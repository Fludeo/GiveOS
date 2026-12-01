import { v7 as uuidv7 } from 'uuid';

export const ITEM_TYPES = ['raw_material', 'prepared'] as const;
export type ItemType = (typeof ITEM_TYPES)[number];

export const UNITS_OF_MEASURE = ['g', 'kg', 'ml', 'l', 'unit'] as const;
export type UnitOfMeasure = (typeof UNITS_OF_MEASURE)[number];

export const ITEM_TYPE_LABELS: Record<ItemType, string> = {
	raw_material: 'Insumo',
	prepared: 'Elaboración'
};

export const ITEM_TYPE_PREFIXES: Record<ItemType, string> = {
	raw_material: 'INS',
	prepared: 'ELB'
};

export const ITEM_TYPE_CONFIG = {
	raw_material: {
		label: 'Insumo',
		shortLabel: 'Insumo',
		prefix: 'INS',
		badgeClass: 'border-tertiary/40 bg-tertiary/20 text-yellow-900 dark:text-yellow-300',
		color: 'tertiary'
	},
	prepared: {
		label: 'Elaboración',
		shortLabel: 'Elaborado',
		prefix: 'ELB',
		badgeClass: 'border-secondary/30 bg-secondary/10 text-secondary dark:text-secondary-foreground',
		color: 'secondary'
	}
} as const;

export const UNIT_LABELS: Record<UnitOfMeasure, string> = {
	g: 'Gramos (g)',
	kg: 'Kilogramos (kg)',
	ml: 'Mililitros (ml)',
	l: 'Litros (l)',
	unit: 'Unidad (un)'
};

export interface ProductionLedgerEntry {
	itemId: string;
	consumedFromStockQty: number;
	surplusAddedQty: number;
	surplusBatchId?: string;
}

export interface ItemStockBatch {
	id: string;
	createdAt: string; // ISO 8601 string
	initialQuantity: number;
	remainingQuantity: number;
	totalCost: number;
	unitCost: number;
	supplier?: string | null;
	notes?: string | null;
	/** Registro del impacto multinivel de esta tanda producida para reversión exacta */
	productionLedger?: ProductionLedgerEntry[];
}

/** Línea de costo operativo asignado a una receta */
export interface RecipeOperationalCost {
	id: string;
	resourceId?: string; // id referencial si vino de BusinessSettings.operationalCosts
	name: string;
	type: 'active' | 'passive';
	durationMinutes: number;
	ratePerHour: number;
	/** Si aplica por unidad producida (true) o por tanda completa de la receta (false) */
	isScalable: boolean;
	notes?: string | null;
}

export const RECIPE_BATCH_MODES = ['fixed_batch', 'divisible'] as const;
export type RecipeBatchMode = (typeof RECIPE_BATCH_MODES)[number];

/** Configuración de producción de la receta encapsulada en JSONB (agnóstica de la industria) */
export interface ItemRecipeConfig {
	yieldQuantity: number;
	activeTimeMinutes: number;
	passiveTimeMinutes?: number;
	/** Modalidad física de producción: 'fixed_batch' (tanda fija entera) o 'divisible' (proporcional por unidad) */
	batchMode?: RecipeBatchMode;
	/** @deprecated Usar `batchMode` para divisibilidad del lote; mantenido por compatibilidad con registros antiguos */
	isScalable?: boolean;
	/** Si se elabora únicamente a demanda (Make-to-Order / JIT) sin stock permanente */
	isMakeToOrder?: boolean;
	operationalCosts?: RecipeOperationalCost[];
	notes?: string | null;
}

export interface Item {
	id: string;
	businessId: string;
	code: string;
	name: string;
	type: ItemType;
	baseUnit: UnitOfMeasure;
	referenceCost: number;
	purchaseQuantity: number;
	yieldQuantity: number;
	prepTimeMinutes?: number;
	passiveTimeMinutes?: number;
	isPrepTimeScalable?: boolean;
	currentStock: number;
	minStock: number;
	notes: string | null;
	batches?: ItemStockBatch[];
	recipeConfig?: ItemRecipeConfig | null;
	createdAt: Date;
}

export interface CreateItemInput {
	businessId: string;
	/** Si no se provee, se autogenera secuencialmente según el tipo (INS-001, ELB-001) */
	code?: string;
	name: string;
	type: ItemType;
	baseUnit: UnitOfMeasure;
	referenceCost: number;
	purchaseQuantity: number;
	yieldQuantity?: number;
	prepTimeMinutes?: number;
	passiveTimeMinutes?: number;
	isPrepTimeScalable?: boolean;
	currentStock?: number;
	minStock?: number;
	notes?: string | null;
	batches?: ItemStockBatch[];
	recipeConfig?: ItemRecipeConfig | null;
}

export interface UpdateItemInput {
	code?: string;
	name?: string;
	type?: ItemType;
	baseUnit?: UnitOfMeasure;
	referenceCost?: number;
	purchaseQuantity?: number;
	yieldQuantity?: number;
	prepTimeMinutes?: number;
	passiveTimeMinutes?: number;
	isPrepTimeScalable?: boolean;
	currentStock?: number;
	minStock?: number;
	notes?: string | null;
	batches?: ItemStockBatch[];
	recipeConfig?: ItemRecipeConfig | null;
}

/**
 * Calcula el próximo código correlativo libre para el tipo de ítem dado (ej. MP-001 -> MP-002).
 */
export function generateNextItemCode(type: ItemType, existingCodes: string[]): string {
	const prefix = ITEM_TYPE_PREFIXES[type];
	const prefixesToMatch = type === 'raw_material' ? [prefix, 'MP'] : [prefix, 'SUB', 'PRD'];
	const pattern = new RegExp(`^(?:${prefixesToMatch.join('|')})-(\\d+)$`, 'i');
	let maxNumber = 0;

	for (const code of existingCodes) {
		const match = code.trim().match(pattern);
		if (match) {
			const num = parseInt(match[1], 10);
			if (Number.isFinite(num) && num > maxNumber) {
				maxNumber = num;
			}
		}
	}

	const nextNum = String(maxNumber + 1).padStart(3, '0');
	return `${prefix}-${nextNum}`;
}

const UNIT_DIMENSION: Record<UnitOfMeasure, 'mass' | 'volume' | 'count'> = {
	g: 'mass',
	kg: 'mass',
	ml: 'volume',
	l: 'volume',
	unit: 'count'
};

const TO_BASE_FACTOR: Record<UnitOfMeasure, number> = {
	g: 1,
	kg: 1000,
	ml: 1,
	l: 1000,
	unit: 1
};

export function areUnitsCompatible(from: UnitOfMeasure, to: UnitOfMeasure): boolean {
	return UNIT_DIMENSION[from] === UNIT_DIMENSION[to];
}

export function convertQuantity(
	quantity: number,
	from: UnitOfMeasure,
	to: UnitOfMeasure
): number {
	if (from === to) return quantity;
	if (!areUnitsCompatible(from, to)) {
		return quantity;
	}
	const inCanonical = quantity * TO_BASE_FACTOR[from];
	return inCanonical / TO_BASE_FACTOR[to];
}

/**
 * Calcula el consumo exacto de un ingrediente según la proporción de la receta y el tamaño del lote.
 * Evita la división prematura que ocasiona pérdida de decimales.
 */
export function calculateRecipeConsumption(
	lineQuantity: number,
	lineUnit: UnitOfMeasure,
	componentBaseUnit: UnitOfMeasure,
	producedQty: number,
	yieldQty: number
): number {
	if (yieldQty <= 0 || producedQty <= 0 || lineQuantity <= 0) return 0;

	// Convertir la cantidad de la línea a la unidad base del componente de forma exacta
	const canonicalQty = lineQuantity * TO_BASE_FACTOR[lineUnit];
	const inCompBase = canonicalQty / TO_BASE_FACTOR[componentBaseUnit];

	// Multiplicar numeradores antes de dividir para no truncar fracciones (ej. (1 * 3) / 3 = 1 exacto)
	const exactQuantity = (inCompBase * producedQty) / yieldQty;

	// Redondear a 4 decimales pero normalizando a precisión flotante limpia
	return Math.round(exactQuantity * 10000) / 10000;
}

export function getDirectUnitCost(item: Pick<Item, 'referenceCost' | 'purchaseQuantity'>): number {
	if (!item.purchaseQuantity || item.purchaseQuantity <= 0) return 0;
	return item.referenceCost / item.purchaseQuantity;
}

/**
 * Calcula el costo unitario ponderado sobre las capas de stock activas (FIFO).
 * Si no quedan capas activas, mantiene el fallbackCost previo.
 */
export function calculateWeightedUnitCost(batches: ItemStockBatch[] = [], fallbackCost: number = 0): number {
	const active = batches.filter((b) => b.remainingQuantity > 0);
	if (active.length === 0) {
		if (batches.length > 0) {
			return batches[batches.length - 1].unitCost;
		}
		return fallbackCost;
	}
	let totalValue = 0;
	let totalQty = 0;
	for (const b of active) {
		totalValue += b.remainingQuantity * b.unitCost;
		totalQty += b.remainingQuantity;
	}
	return totalQty > 0 ? totalValue / totalQty : fallbackCost;
}

export function trimStockBatches(batches: ItemStockBatch[]): ItemStockBatch[] {
	if (batches.length <= 15) return batches;
	const activeIds = new Set(batches.filter((b) => b.remainingQuantity > 0).map((b) => b.id));
	const exhaustedIdsToKeep = new Set(
		batches
			.filter((b) => b.remainingQuantity <= 0)
			.slice(-10)
			.map((b) => b.id)
	);
	return batches.filter((b) => activeIds.has(b.id) || exhaustedIdsToKeep.has(b.id));
}

/**
 * Registra una nueva carga de stock (compra) y devuelve los lotes actualizados y el nuevo costo unitario ponderado.
 */
export function applyStockIntake(
	batches: ItemStockBatch[] = [],
	intake: {
		quantity: number;
		totalCost: number;
		supplier?: string | null;
		notes?: string | null;
	}
): { batches: ItemStockBatch[]; newReferenceCost: number; addedBatch: ItemStockBatch } {
	const qty = Math.max(0.0001, intake.quantity);
	const unitCost = intake.totalCost / qty;
	const newBatch: ItemStockBatch = {
		id: uuidv7(),
		createdAt: new Date().toISOString(),
		initialQuantity: qty,
		remainingQuantity: qty,
		totalCost: intake.totalCost,
		unitCost,
		supplier: intake.supplier?.trim() || null,
		notes: intake.notes?.trim() || null
	};

	// Conservar siempre las capas activas (remainingQuantity > 0) y hasta las últimas 10 agotadas
	// para permitir revertir elaboraciones sin perder nunca capas FIFO activas
	const updatedBatches = trimStockBatches([...batches, newBatch]);
	const newReferenceCost = calculateWeightedUnitCost(updatedBatches, unitCost);

	return {
		batches: updatedBatches,
		newReferenceCost,
		addedBatch: newBatch
	};
}

/**
 * Consume stock según la regla First-In, First-Out (FIFO) descontando de las capas más antiguas primero.
 * Devuelve `newReferenceCost` escalado a `purchaseQuantity` (mismo criterio que `Item.referenceCost`).
 */
export function applyStockConsumption(
	batches: ItemStockBatch[] = [],
	quantityToConsume: number,
	currentReferenceCost: number = 0,
	purchaseQuantity: number = 1
): { batches: ItemStockBatch[]; consumedCost: number; newReferenceCost: number } {
	let remainingToDeduct = Math.max(0, quantityToConsume);
	let consumedCost = 0;

	const updated = batches.map((batch) => {
		if (remainingToDeduct <= 0 || batch.remainingQuantity <= 0) {
			return batch;
		}
		const deductFromThis = Math.min(batch.remainingQuantity, remainingToDeduct);
		remainingToDeduct = Math.max(0, remainingToDeduct - deductFromThis);
		consumedCost += deductFromThis * batch.unitCost;
		let nextRem = batch.remainingQuantity - deductFromThis;
		// Absorción de micro-residuos de punto flotante (< 0.0005)
		if (nextRem <= 0.0005) {
			nextRem = 0;
		}
		return {
			...batch,
			remainingQuantity: Math.round(nextRem * 10000) / 10000
		};
	});

	const safePurchaseQty = purchaseQuantity > 0 ? purchaseQuantity : 1;
	const fallbackUnitCost = currentReferenceCost / safePurchaseQty;
	const newUnitCost = calculateWeightedUnitCost(updated, fallbackUnitCost);
	const newReferenceCost = Math.round(newUnitCost * safePurchaseQty * 10000) / 10000;

	return {
		batches: updated,
		consumedCost,
		newReferenceCost
	};
}

/**
 * Revierte un consumo de stock sobre los lotes en orden LIFO inverso (reponiendo a los lotes que tenían capacidad consumida).
 * Devuelve `newReferenceCost` escalado a `purchaseQuantity`.
 */
export function applyStockRestoration(
	batches: ItemStockBatch[] = [],
	quantityToRestore: number,
	currentReferenceCost: number = 0,
	purchaseQuantity: number = 1
): { batches: ItemStockBatch[]; newReferenceCost: number } {
	let remainingToRestore = Math.max(0, quantityToRestore);
	if (remainingToRestore <= 0 || batches.length === 0) {
		return { batches, newReferenceCost: currentReferenceCost };
	}

	// Recorremos de más nuevo a más viejo (orden inverso de consumo)
	const updated = [...batches];
	for (let i = updated.length - 1; i >= 0 && remainingToRestore > 0; i--) {
		const batch = updated[i];
		const capacity = Math.max(0, batch.initialQuantity - batch.remainingQuantity);
		if (capacity > 0) {
			const restoreToThis = Math.min(capacity, remainingToRestore);
			const nextRem = Math.min(batch.initialQuantity, batch.remainingQuantity + restoreToThis);
			updated[i] = {
				...batch,
				remainingQuantity: Math.round(nextRem * 10000) / 10000
			};
			remainingToRestore = Math.max(0, remainingToRestore - restoreToThis);
		}
	}

	// Si aún sobra cantidad por reponer (por ejemplo, si el stock original no alcanzaba en los lotes existentes)
	// se suma al lote más reciente
	if (remainingToRestore > 0 && updated.length > 0) {
		const lastIdx = updated.length - 1;
		updated[lastIdx] = {
			...updated[lastIdx],
			remainingQuantity: Math.round((updated[lastIdx].remainingQuantity + remainingToRestore) * 10000) / 10000
		};
	}

	const safePurchaseQty = purchaseQuantity > 0 ? purchaseQuantity : 1;
	const fallbackUnitCost = currentReferenceCost / safePurchaseQty;
	const newUnitCost = calculateWeightedUnitCost(updated, fallbackUnitCost);
	const newReferenceCost = Math.round(newUnitCost * safePurchaseQty * 10000) / 10000;

	return {
		batches: updated,
		newReferenceCost
	};
}

/**
 * Elimina una carga de stock (lote) existente, ajustando el stock actual y recalculando el costo de referencia.
 * Devuelve `newReferenceCost` escalado a `purchaseQuantity`.
 */
export function removeStockBatch(
	batches: ItemStockBatch[] = [],
	batchId: string,
	currentStock: number,
	fallbackCost: number = 0,
	purchaseQuantity: number = 1
): {
	batches: ItemStockBatch[];
	newStock: number;
	newReferenceCost: number;
	removedBatch: ItemStockBatch | null;
} {
	const targetIndex = batches.findIndex((b) => b.id === batchId);
	if (targetIndex === -1) {
		return {
			batches,
			newStock: currentStock,
			newReferenceCost: fallbackCost,
			removedBatch: null
		};
	}

	const removedBatch = batches[targetIndex];
	const updatedBatches = batches.filter((b) => b.id !== batchId);
	const newStock = Math.max(0, currentStock - removedBatch.remainingQuantity);
	const safePurchaseQty = purchaseQuantity > 0 ? purchaseQuantity : 1;
	const fallbackUnitCost = fallbackCost / safePurchaseQty;
	const newUnitCost = calculateWeightedUnitCost(updatedBatches, fallbackUnitCost);
	const newReferenceCost = Math.round(newUnitCost * safePurchaseQty * 10000) / 10000;

	return {
		batches: updatedBatches,
		newStock,
		newReferenceCost,
		removedBatch
	};
}

export function formatUnit(unit: string | null | undefined): string {
	if (!unit) return '';
	return unit === 'unit' ? 'un' : unit;
}

/**
 * Calcula los tiempos y costos operativos consolidados de una receta a partir de su recipeConfig
 */
export function calculateRecipeOperationalSummary(
	recipeConfig?: ItemRecipeConfig | null,
	fallbackActiveMinutes: number = 0,
	fallbackPassiveMinutes: number = 0,
	fallbackScalable: boolean = false,
	itemYieldQuantity?: number
): {
	activeMinutes: number;
	passiveMinutes: number;
	totalMinutes: number;
	operationalTotalCost: number;
	operationalUnitCost: number;
	costs: RecipeOperationalCost[];
} {
	const costs = recipeConfig?.operationalCosts ?? [];
	if (costs.length === 0) {
		const active = recipeConfig?.activeTimeMinutes ?? fallbackActiveMinutes;
		const passive = recipeConfig?.passiveTimeMinutes ?? fallbackPassiveMinutes;
		return {
			activeMinutes: active,
			passiveMinutes: passive,
			totalMinutes: active + passive,
			operationalTotalCost: 0,
			operationalUnitCost: 0,
			costs: []
		};
	}

	let activeMinutes = 0;
	let passiveMinutes = 0;
	let operationalTotalCost = 0;
	const yieldQty =
		itemYieldQuantity && itemYieldQuantity > 0
			? itemYieldQuantity
			: recipeConfig?.yieldQuantity && recipeConfig.yieldQuantity > 0
				? recipeConfig.yieldQuantity
				: 1;

	for (const cost of costs) {
		const dur = Number(cost.durationMinutes) || 0;
		const rate = Number(cost.ratePerHour) || 0;
		if (cost.type === 'active') {
			activeMinutes += dur;
		} else {
			passiveMinutes += dur;
		}

		// Si isScalable es true, la duración aplica por unidad producida, por lo que para el lote completo se multiplica por el rendimiento
		const batchDurationMinutes = cost.isScalable ? dur * yieldQty : dur;
		const lineCost = (batchDurationMinutes / 60) * rate;
		operationalTotalCost += lineCost;
	}

	return {
		activeMinutes,
		passiveMinutes,
		totalMinutes: activeMinutes + passiveMinutes,
		operationalTotalCost: Math.round(operationalTotalCost * 100) / 100,
		operationalUnitCost: Math.round((operationalTotalCost / yieldQty) * 100) / 100,
		costs
	};
}

/**
 * Resuelve la modalidad física de producción de una receta ('divisible' vs 'fixed_batch').
 * Prioriza el campo explícito `recipeConfig.batchMode` (desacoplado de los tiempos escalables
 * de `operationalCosts`) y mantiene compatibilidad con registros legados que solo tenían `isScalable`.
 */
export function getRecipeBatchMode(
	item: Pick<Item, 'isPrepTimeScalable' | 'recipeConfig'>
): RecipeBatchMode {
	if (item.recipeConfig?.batchMode === 'divisible' || item.recipeConfig?.batchMode === 'fixed_batch') {
		return item.recipeConfig.batchMode;
	}
	if (Boolean(item.recipeConfig?.isScalable) || Boolean(item.isPrepTimeScalable)) {
		return 'divisible';
	}
	return 'fixed_batch';
}

/**
 * Determina si una elaboración permite producirse de forma divisible/proporcional (ej. 1 unidad suelta de un lote de 9)
 * o si debe fabricarse obligatoriamente en múltiplos enteros de su rendimiento `yieldQuantity` (Tanda Fija de horno/batidora).
 */
export function isRecipeDivisible(
	item: Pick<Item, 'isPrepTimeScalable' | 'recipeConfig'>
): boolean {
	return getRecipeBatchMode(item) === 'divisible';
}
