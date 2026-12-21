import { v7 as uuidv7 } from 'uuid';
import type { StockLossBatchAllocation, StockLossReason } from './stock-loss.entity';

export const REPLENISHMENT_MODES = ['buy', 'make', 'both'] as const;
export type ReplenishmentMode = (typeof REPLENISHMENT_MODES)[number];

export const UNITS_OF_MEASURE = ['g', 'kg', 'ml', 'l', 'unit'] as const;
export type UnitOfMeasure = (typeof UNITS_OF_MEASURE)[number];

export const REPLENISHMENT_MODE_LABELS: Record<ReplenishmentMode, string> = {
	buy: 'Compra',
	make: 'Producción',
	both: 'Ambos'
};

export const REPLENISHMENT_MODE_CONFIG = {
	buy: {
		label: 'Compra',
		shortLabel: 'Compra',
		prefix: 'ART',
		badgeClass: 'border-tertiary/40 bg-tertiary/20 text-yellow-900 dark:text-yellow-300',
		color: 'tertiary'
	},
	make: {
		label: 'Producción',
		shortLabel: 'Producción',
		prefix: 'ART',
		badgeClass: 'border-secondary/30 bg-secondary/10 text-secondary dark:text-secondary-foreground',
		color: 'secondary'
	},
	both: {
		label: 'Compra / Producción',
		shortLabel: 'Ambos',
		prefix: 'ART',
		badgeClass: 'border-primary/35 bg-primary/10 text-primary dark:text-primary',
		color: 'primary'
	}
} as const;

export function canItemBeBought(item: Pick<Item, 'replenishmentMode'>): boolean {
	return item.replenishmentMode === 'buy' || item.replenishmentMode === 'both';
}

export function canItemBeMade(item: Pick<Item, 'replenishmentMode'>): boolean {
	return item.replenishmentMode === 'make' || item.replenishmentMode === 'both';
}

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

export const BATCH_STATUSES = ['active', 'consumed', 'discarded', 'expired'] as const;
export type BatchStatus = (typeof BATCH_STATUSES)[number];

export interface ItemStockBatch {
	id: string;
	createdAt: string; // ISO 8601 string
	initialQuantity: number;
	remainingQuantity: number;
	totalCost: number;
	unitCost: number;
	supplier?: string | null;
	notes?: string | null;
	/** Fecha/hora ISO 8601 UTC de vencimiento del lote (null si no vence automáticamente) */
	expiresAt?: string | null;
	/** Estado del ciclo de vida del lote */
	status?: BatchStatus;
	/** Cantidad acumulada descartada manualmente o vencida automáticamente */
	discardedQuantity?: number;
	/** Fecha/hora ISO 8601 UTC en que el lote llegó a remainingQuantity = 0 */
	closedAt?: string | null;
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

export const LOT_SIZING_MODES = ['batch_multiple', 'exact', 'min_plus_step'] as const;
export type LotSizingMode = (typeof LOT_SIZING_MODES)[number];

export const LOT_SIZING_MODE_LABELS: Record<LotSizingMode, string> = {
	batch_multiple: 'Múltiplo de tanda',
	exact: 'Cantidad exacta',
	min_plus_step: 'Mínimo + paso'
};

export const RECIPE_BATCH_MODES = ['fixed_batch', 'divisible'] as const;
export type RecipeBatchMode = (typeof RECIPE_BATCH_MODES)[number];

export const SHELF_LIFE_POLICIES = ['immediate', 'hours', 'end_of_day', 'days', 'none'] as const;
export type ShelfLifePolicy = (typeof SHELF_LIFE_POLICIES)[number];

/** Configuración de producción de la receta encapsulada en JSONB (agnóstica de la industria) */
export interface ItemRecipeConfig {
	yieldQuantity: number;
	activeTimeMinutes: number;
	passiveTimeMinutes?: number;
	/** Regla de loteo al planificar / producir: 'batch_multiple' | 'exact' | 'min_plus_step' */
	lotSizingMode?: LotSizingMode;
	/** Incremento de lote (si se omite o <= 0, usa yieldQuantity) */
	batchStep?: number | null;
	/** Cantidad mínima de producción (solo aplica a 'min_plus_step'; si se omite usa yieldQuantity) */
	minBatchQuantity?: number | null;
	/** Si true, sub-receta "al vuelo" (phantom): nunca se stockea ni genera orden de producción propia */
	isPhantom?: boolean;
	/** @deprecated Compatibilidad de lectura con JSONB antiguos */
	batchMode?: RecipeBatchMode;
	/** @deprecated Compatibilidad de lectura con JSONB antiguos */
	isScalable?: boolean;
	/** Política de vida útil / conservación */
	shelfLifePolicy?: ShelfLifePolicy;
	/** Valor numérico positivo de vida útil (horas para 'hours', días para 'days'; null en el resto) */
	shelfLifeValue?: number | null;
	operationalCosts?: RecipeOperationalCost[];
	notes?: string | null;
}

export interface Item {
	id: string;
	businessId: string;
	code: string;
	name: string;
	replenishmentMode: ReplenishmentMode;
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
	/** Si no se provee, se autogenera secuencialmente (ART-001, ART-002...) */
	code?: string;
	name: string;
	replenishmentMode?: ReplenishmentMode;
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
	replenishmentMode?: ReplenishmentMode;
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
 * Calcula el próximo código correlativo libre neutro para un artículo (ej. ART-001 -> ART-002).
 * Reconoce prefijos históricos (INS, ELB, MP, SUB, PRD, ITM) para evitar colisiones numéricas.
 */
export function generateNextItemCode(existingCodes: string[]): string {
	const prefix = 'ART';
	const pattern = /^(?:ART|ITM|INS|ELB|MP|SUB|PRD)-(\d+)$/i;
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
 * Normaliza cantidades de stock a 4 decimales y absorbe micro-residuos <= 0.0005 a 0.
 */
export function roundStockQty(qty: number): number {
	if (!Number.isFinite(qty) || qty <= 0.0005) return 0;
	return Math.round(qty * 10000) / 10000;
}

/**
 * Determina si un lote está vencido o cerrado por descarte/vencimiento.
 */
export function isBatchExpiredOrClosed(batch: ItemStockBatch, now: Date = new Date()): boolean {
	if (batch.status === 'expired' || batch.status === 'discarded') {
		return true;
	}
	if (batch.expiresAt) {
		const expMs = new Date(batch.expiresAt).getTime();
		if (Number.isFinite(expMs) && expMs <= now.getTime()) {
			return true;
		}
	}
	return false;
}

/**
 * Reconcilia `currentStock` con `batches` para evitar deriva de punto flotante:
 * Si el ítem no tiene saldo heredado sin lote (`|prevStock - sum(prevBatches)| < 0.001`),
 * deriva `currentStock` directamente desde la suma de los lotes actualizados.
 */
export function reconcileStockWithBatches(
	prevCurrentStock: number,
	prevBatches: ItemStockBatch[] = [],
	nextBatches: ItemStockBatch[] = [],
	deltaFallback: number = 0
): number {
	if (prevBatches.length > 0 || nextBatches.length > 0) {
		const prevBatchSum = prevBatches.reduce((acc, b) => acc + Math.max(0, b.remainingQuantity), 0);
		if (Math.abs(prevCurrentStock - prevBatchSum) < 0.001) {
			const nextBatchSum = nextBatches.reduce((acc, b) => acc + Math.max(0, b.remainingQuantity), 0);
			return roundStockQty(nextBatchSum);
		}
	}
	return roundStockQty(Math.max(0, prevCurrentStock + deltaFallback));
}

/**
 * Devuelve la cantidad física utilizable (no vencida ni descartada) disponible para un ítem.
 * Para ítems con vida útil `'immediate'`, siempre devuelve `0`.
 */
export function getActiveUsableStock(
	item: Pick<Item, 'currentStock' | 'batches' | 'recipeConfig'>,
	now: Date = new Date()
): number {
	if (isImmediateShelfLife(item) || isPhantomItem(item)) {
		return 0;
	}
	const batches = item.batches ?? [];
	if (batches.length === 0) {
		return roundStockQty(Math.max(0, item.currentStock ?? 0));
	}
	const totalBatchRem = batches.reduce((acc, b) => acc + Math.max(0, b.remainingQuantity), 0);
	const rawUnbatched = (item.currentStock ?? 0) - totalBatchRem;
	const unbatchedRemainder = rawUnbatched >= 0.001 ? rawUnbatched : 0;
	const usableBatchRem = batches
		.filter((b) => b.remainingQuantity > 0 && !isBatchExpiredOrClosed(b, now))
		.reduce((acc, b) => acc + b.remainingQuantity, 0);
	return roundStockQty(usableBatchRem + unbatchedRemainder);
}

/**
 * Calcula el costo unitario ponderado sobre las capas de stock activas (FIFO/FEFO).
 * Si no quedan capas activas, mantiene el fallbackCost previo.
 */
export function calculateWeightedUnitCost(
	batches: ItemStockBatch[] = [],
	fallbackCost: number = 0,
	now: Date = new Date()
): number {
	const active = batches.filter(
		(b) => b.remainingQuantity > 0 && !isBatchExpiredOrClosed(b, now)
	);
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
		expiresAt?: string | null;
	}
): { batches: ItemStockBatch[]; newReferenceCost: number; addedBatch: ItemStockBatch } {
	const qty = Math.max(0.0001, Math.round(intake.quantity * 10000) / 10000);
	const unitCost = intake.totalCost / qty;
	const newBatch: ItemStockBatch = {
		id: uuidv7(),
		createdAt: new Date().toISOString(),
		initialQuantity: qty,
		remainingQuantity: qty,
		totalCost: intake.totalCost,
		unitCost,
		supplier: intake.supplier?.trim() || null,
		notes: intake.notes?.trim() || null,
		expiresAt: intake.expiresAt ?? null,
		status: 'active',
		discardedQuantity: 0,
		closedAt: null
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
 * Consume stock según FEFO/FIFO descontando primero de los lotes activos no vencidos con vencimiento más próximo
 * (y por orden de creación si no tienen vencimiento).
 * Devuelve `newReferenceCost` escalado a `purchaseQuantity` (mismo criterio que `Item.referenceCost`).
 */
export function applyStockConsumption(
	batches: ItemStockBatch[] = [],
	quantityToConsume: number,
	currentReferenceCost: number = 0,
	purchaseQuantity: number = 1,
	now: Date = new Date()
): { batches: ItemStockBatch[]; consumedCost: number; newReferenceCost: number } {
	let remainingToDeduct = Math.max(0, quantityToConsume);
	let consumedCost = 0;

	const updated = batches.map((b) => ({ ...b }));
	const eligibleIndices = updated
		.map((batch, index) => ({ batch, index }))
		.filter(({ batch }) => batch.remainingQuantity > 0 && !isBatchExpiredOrClosed(batch, now))
		.sort((a, b) => {
			const aExp = a.batch.expiresAt ? new Date(a.batch.expiresAt).getTime() : Infinity;
			const bExp = b.batch.expiresAt ? new Date(b.batch.expiresAt).getTime() : Infinity;
			const aSafe = Number.isFinite(aExp) ? aExp : Infinity;
			const bSafe = Number.isFinite(bExp) ? bExp : Infinity;
			if (aSafe !== bSafe) return aSafe - bSafe;
			const aCreated = new Date(a.batch.createdAt).getTime();
			const bCreated = new Date(b.batch.createdAt).getTime();
			const aCreatedSafe = Number.isFinite(aCreated) ? aCreated : 0;
			const bCreatedSafe = Number.isFinite(bCreated) ? bCreated : 0;
			if (aCreatedSafe !== bCreatedSafe) return aCreatedSafe - bCreatedSafe;
			return a.index - b.index;
		});

	for (const { index } of eligibleIndices) {
		if (remainingToDeduct <= 0) break;
		const batch = updated[index];
		const deductFromThis = Math.min(batch.remainingQuantity, remainingToDeduct);
		remainingToDeduct = Math.max(0, remainingToDeduct - deductFromThis);
		consumedCost += deductFromThis * batch.unitCost;
		const nextRem = roundStockQty(batch.remainingQuantity - deductFromThis);
		updated[index] = {
			...batch,
			remainingQuantity: nextRem,
			status: nextRem <= 0 ? 'consumed' : (batch.status ?? 'active'),
			closedAt: nextRem <= 0 ? now.toISOString() : (batch.closedAt ?? null)
		};
	}

	const safePurchaseQty = purchaseQuantity > 0 ? purchaseQuantity : 1;
	const fallbackUnitCost = currentReferenceCost / safePurchaseQty;
	const newUnitCost = calculateWeightedUnitCost(updated, fallbackUnitCost, now);
	const newReferenceCost = Math.round(newUnitCost * safePurchaseQty * 10000) / 10000;

	return {
		batches: updated,
		consumedCost,
		newReferenceCost
	};
}

/**
 * Revierte un consumo de stock sobre los lotes en orden LIFO inverso (reponiendo a los lotes que tenían capacidad consumida).
 * Omite lotes vencidos o descartados (`expired` / `discarded` / `expiresAt <= now`) y respeta `discardedQuantity`.
 * Devuelve `newReferenceCost` escalado a `purchaseQuantity`.
 */
export function applyStockRestoration(
	batches: ItemStockBatch[] = [],
	quantityToRestore: number,
	currentReferenceCost: number = 0,
	purchaseQuantity: number = 1,
	now: Date = new Date()
): { batches: ItemStockBatch[]; newReferenceCost: number } {
	let remainingToRestore = Math.max(0, quantityToRestore);
	if (remainingToRestore <= 0 || batches.length === 0) {
		return { batches, newReferenceCost: currentReferenceCost };
	}

	// Recorremos de más nuevo a más viejo (orden inverso de consumo), omitiendo lotes vencidos o descartados
	const updated = batches.map((b) => ({ ...b }));
	let lastEligibleIdx = -1;

	for (let i = updated.length - 1; i >= 0; i--) {
		const batch = updated[i];
		if (isBatchExpiredOrClosed(batch, now)) {
			continue;
		}
		if (lastEligibleIdx === -1) {
			lastEligibleIdx = i;
		}
		if (remainingToRestore <= 0) continue;

		const discarded = Math.max(0, batch.discardedQuantity ?? 0);
		const maxRestorableRem = Math.max(0, batch.initialQuantity - discarded);
		const capacity = Math.max(0, maxRestorableRem - batch.remainingQuantity);
		if (capacity > 0) {
			const restoreToThis = Math.min(capacity, remainingToRestore);
			const nextRem = roundStockQty(Math.min(maxRestorableRem, batch.remainingQuantity + restoreToThis));
			updated[i] = {
				...batch,
				remainingQuantity: nextRem,
				status: nextRem > 0 ? 'active' : batch.status,
				closedAt: nextRem > 0 ? null : batch.closedAt
			};
			remainingToRestore = Math.max(0, remainingToRestore - restoreToThis);
		}
	}

	// Si aún sobra cantidad por reponer, solo sumar al lote elegible más reciente (nunca a lotes vencidos/descartados)
	if (remainingToRestore > 0.0005 && lastEligibleIdx !== -1) {
		const target = updated[lastEligibleIdx];
		const nextRem = roundStockQty(target.remainingQuantity + remainingToRestore);
		updated[lastEligibleIdx] = {
			...target,
			remainingQuantity: nextRem,
			status: nextRem > 0 ? 'active' : target.status,
			closedAt: nextRem > 0 ? null : target.closedAt
		};
	}

	const safePurchaseQty = purchaseQuantity > 0 ? purchaseQuantity : 1;
	const fallbackUnitCost = currentReferenceCost / safePurchaseQty;
	const newUnitCost = calculateWeightedUnitCost(updated, fallbackUnitCost, now);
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
			newStock: roundStockQty(Math.max(0, currentStock)),
			newReferenceCost: fallbackCost,
			removedBatch: null
		};
	}

	const removedBatch = batches[targetIndex];
	const updatedBatches = batches.filter((b) => b.id !== batchId);
	const newStock = reconcileStockWithBatches(
		currentStock,
		batches,
		updatedBatches,
		-removedBatch.remainingQuantity
	);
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

export interface ApplyBatchDiscardInput {
	batches: ItemStockBatch[];
	currentStock: number;
	quantity: number;
	batchId?: string | null;
	reason: StockLossReason;
	fallbackUnitCost: number;
	replenishmentMode: ReplenishmentMode;
	referenceCost: number;
	purchaseQuantity: number;
	now?: Date;
}

export interface ApplyBatchDiscardResult {
	batches: ItemStockBatch[];
	newCurrentStock: number;
	newReferenceCost: number;
	allocations: StockLossBatchAllocation[];
	discardedQuantity: number;
	totalLossCost: number;
	weightedUnitCost: number;
}

/**
 * Aplica un descarte o vencimiento de stock de forma pura sobre las capas de lotes y el saldo actual:
 * - Si se especifica `batchId`, descuenta exclusivamente de ese lote (actualizando `remainingQuantity`,
 *   `discardedQuantity`, `status` y `closedAt` al llegar a 0).
 * - Si `batchId` es `null`/`undefined`, aplica rotación FEFO/FIFO sobre lotes activos no vencidos
 *   (primero el `expiresAt` más próximo, `null` al final, desempatando por `createdAt`) y cubre cualquier
 *   excedente con saldo legado sin lote hasta `currentStock`.
 * - Recalcula `referenceCost` para ítems comprables (`'buy'` o `'both'`); no sobreescribe `referenceCost` de ítems exclusivos de producción (`'make'`).
 */
export function applyBatchDiscard(input: ApplyBatchDiscardInput): ApplyBatchDiscardResult {
	const now = input.now ?? new Date();
	const nowIso = now.toISOString();
	const rawQty = Number(input.quantity);
	if (!Number.isFinite(rawQty) || rawQty <= 0) {
		throw new Error('La cantidad a descartar debe ser mayor a 0.');
	}

	const qty = roundStockQty(rawQty) || Math.round(rawQty * 10000) / 10000;
	const safeFallbackUnitCost =
		Number.isFinite(input.fallbackUnitCost) && input.fallbackUnitCost > 0
			? input.fallbackUnitCost
			: 0;
	const prevBatches = input.batches ?? [];
	const updated = prevBatches.map((b) => ({ ...b }));
	const allocations: StockLossBatchAllocation[] = [];
	const closedStatus: BatchStatus = input.reason === 'expired' ? 'expired' : 'discarded';

	let totalDiscarded = 0;
	let rawTotalLossCost = 0;

	const targetBatchId = input.batchId?.trim() || null;

	if (targetBatchId) {
		const targetIdx = updated.findIndex((b) => b.id === targetBatchId);
		if (targetIdx === -1) {
			throw new Error('El lote seleccionado no existe.');
		}
		const batch = updated[targetIdx];
		if (batch.remainingQuantity <= 0) {
			throw new Error('El lote seleccionado no tiene stock disponible para descartar.');
		}

		const deduct = Math.min(batch.remainingQuantity, qty);
		const nextRem = roundStockQty(batch.remainingQuantity - deduct);
		const actualDeducted = Math.round((batch.remainingQuantity - nextRem) * 10000) / 10000;
		const nextDiscarded = Math.round(((batch.discardedQuantity ?? 0) + actualDeducted) * 10000) / 10000;
		const unitCost = batch.unitCost > 0 ? batch.unitCost : safeFallbackUnitCost;
		const rawCost = actualDeducted * unitCost;

		updated[targetIdx] = {
			...batch,
			remainingQuantity: nextRem,
			discardedQuantity: nextDiscarded,
			status: nextRem === 0 ? closedStatus : (batch.status ?? 'active'),
			closedAt: nextRem === 0 ? nowIso : (batch.closedAt ?? null)
		};

		allocations.push({
			batchId: batch.id,
			quantity: actualDeducted,
			unitCost,
			totalCost: Math.round(rawCost * 100) / 100
		});
		totalDiscarded = actualDeducted;
		rawTotalLossCost = rawCost;
	} else {
		let remainingToDeduct = qty;

		const eligibleIndices = updated
			.map((batch, index) => ({ batch, index }))
			.filter(({ batch }) => batch.remainingQuantity > 0 && !isBatchExpiredOrClosed(batch, now))
			.sort((a, b) => {
				const aExp = a.batch.expiresAt ? new Date(a.batch.expiresAt).getTime() : Infinity;
				const bExp = b.batch.expiresAt ? new Date(b.batch.expiresAt).getTime() : Infinity;
				const aSafe = Number.isFinite(aExp) ? aExp : Infinity;
				const bSafe = Number.isFinite(bExp) ? bExp : Infinity;
				if (aSafe !== bSafe) return aSafe - bSafe;

				const aCreated = new Date(a.batch.createdAt).getTime();
				const bCreated = new Date(b.batch.createdAt).getTime();
				const aCreatedSafe = Number.isFinite(aCreated) ? aCreated : 0;
				const bCreatedSafe = Number.isFinite(bCreated) ? bCreated : 0;
				if (aCreatedSafe !== bCreatedSafe) return aCreatedSafe - bCreatedSafe;

				return a.index - b.index;
			});

		for (const { index } of eligibleIndices) {
			if (remainingToDeduct <= 0.0005) break;
			const batch = updated[index];
			const deduct = Math.min(batch.remainingQuantity, remainingToDeduct);
			const nextRem = roundStockQty(batch.remainingQuantity - deduct);
			const actualDeducted = Math.round((batch.remainingQuantity - nextRem) * 10000) / 10000;
			if (actualDeducted <= 0) continue;

			const nextDiscarded =
				Math.round(((batch.discardedQuantity ?? 0) + actualDeducted) * 10000) / 10000;
			const unitCost = batch.unitCost > 0 ? batch.unitCost : safeFallbackUnitCost;
			const rawCost = actualDeducted * unitCost;

			updated[index] = {
				...batch,
				remainingQuantity: nextRem,
				discardedQuantity: nextDiscarded,
				status: nextRem === 0 ? closedStatus : (batch.status ?? 'active'),
				closedAt: nextRem === 0 ? nowIso : (batch.closedAt ?? null)
			};

			allocations.push({
				batchId: batch.id,
				quantity: actualDeducted,
				unitCost,
				totalCost: Math.round(rawCost * 100) / 100
			});
			totalDiscarded = Math.round((totalDiscarded + actualDeducted) * 10000) / 10000;
			rawTotalLossCost += rawCost;
			remainingToDeduct = Math.max(0, Math.round((remainingToDeduct - actualDeducted) * 10000) / 10000);
		}

		// Si queda remanente por descartar, consumir del saldo legado sin lote hasta currentStock
		if (remainingToDeduct > 0.0005) {
			const prevTotalBatchRem = prevBatches.reduce(
				(acc, b) => acc + Math.max(0, b.remainingQuantity),
				0
			);
			const rawUnbatched = Math.max(0, input.currentStock - prevTotalBatchRem);
			const unbatchedAvailable =
				prevBatches.length === 0
					? roundStockQty(Math.max(0, input.currentStock))
					: rawUnbatched >= 0.001
						? roundStockQty(rawUnbatched)
						: 0;

			const unbatchedDeduct = roundStockQty(Math.min(remainingToDeduct, unbatchedAvailable));
			if (unbatchedDeduct > 0) {
				const rawCost = unbatchedDeduct * safeFallbackUnitCost;
				allocations.push({
					batchId: null,
					quantity: unbatchedDeduct,
					unitCost: safeFallbackUnitCost,
					totalCost: Math.round(rawCost * 100) / 100
				});
				totalDiscarded = Math.round((totalDiscarded + unbatchedDeduct) * 10000) / 10000;
				rawTotalLossCost += rawCost;
			}
		}
	}

	const newCurrentStock = reconcileStockWithBatches(
		input.currentStock,
		prevBatches,
		updated,
		-totalDiscarded
	);

	let newReferenceCost = input.referenceCost;
	if (input.replenishmentMode !== 'make') {
		const safePurchaseQty = input.purchaseQuantity > 0 ? input.purchaseQuantity : 1;
		const newUnitCost = calculateWeightedUnitCost(updated, safeFallbackUnitCost, now);
		newReferenceCost = Math.round(newUnitCost * safePurchaseQty * 10000) / 10000;
	}

	const totalLossCost = Math.round(rawTotalLossCost * 100) / 100;
	const weightedUnitCost =
		totalDiscarded > 0 ? Math.round((rawTotalLossCost / totalDiscarded) * 10000) / 10000 : 0;

	return {
		batches: updated,
		newCurrentStock,
		newReferenceCost,
		allocations,
		discardedQuantity: totalDiscarded,
		totalLossCost,
		weightedUnitCost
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
 * Indica si el ítem es una sub-receta "al vuelo" (phantom): nunca se stockea ni genera orden de producción propia.
 */
export function isPhantomItem(item: Pick<Item, 'recipeConfig'>): boolean {
	return Boolean(item.recipeConfig?.isPhantom);
}

/**
 * Resuelve la regla de loteo del ítem ('batch_multiple' | 'exact' | 'min_plus_step').
 * Prioriza `recipeConfig.lotSizingMode` y mantiene compatibilidad de lectura con `batchMode` / `isScalable` legados.
 */
export function getLotSizingMode(
	item: Pick<Item, 'isPrepTimeScalable' | 'recipeConfig'>
): LotSizingMode {
	const mode = item.recipeConfig?.lotSizingMode;
	if (mode === 'batch_multiple' || mode === 'exact' || mode === 'min_plus_step') {
		return mode;
	}
	if (item.recipeConfig?.batchMode === 'divisible') {
		return 'exact';
	}
	if (item.recipeConfig?.batchMode === 'fixed_batch') {
		return 'batch_multiple';
	}
	if (Boolean(item.recipeConfig?.isScalable) || Boolean(item.isPrepTimeScalable)) {
		return 'exact';
	}
	return 'batch_multiple';
}

/**
 * Devuelve el paso/incremento de lote efectivo del ítem (fallback a yieldQuantity o 1).
 */
export function getBatchStep(item: Pick<Item, 'yieldQuantity' | 'recipeConfig'>): number {
	const step = Number(item.recipeConfig?.batchStep);
	if (Number.isFinite(step) && step > 0) {
		return step;
	}
	const yieldQty = Number(item.yieldQuantity);
	return Number.isFinite(yieldQty) && yieldQty > 0 ? yieldQty : 1;
}

/**
 * Devuelve la cantidad mínima de producción efectiva (solo aplica a 'min_plus_step').
 */
export function getMinBatchQuantity(item: Pick<Item, 'yieldQuantity' | 'recipeConfig'>): number {
	const minQty = Number(item.recipeConfig?.minBatchQuantity);
	if (Number.isFinite(minQty) && minQty > 0) {
		return minQty;
	}
	const yieldQty = Number(item.yieldQuantity);
	return Number.isFinite(yieldQty) && yieldQty > 0 ? yieldQty : 1;
}

/**
 * Aplica la regla de loteo del ítem sobre `rawShortage` para obtener `suggestedQuantity`.
 */
export function applyLotSizing(
	rawShortage: number,
	item: Pick<Item, 'yieldQuantity' | 'isPrepTimeScalable' | 'recipeConfig'>
): number {
	const shortage = Number(rawShortage);
	if (!Number.isFinite(shortage) || shortage <= 1e-9) return 0;

	const mode = getLotSizingMode(item);
	if (mode === 'exact') {
		return roundStockQty(shortage);
	}

	const step = getBatchStep(item);
	if (mode === 'min_plus_step') {
		const minQty = getMinBatchQuantity(item);
		if (shortage <= minQty + 1e-9) {
			return roundStockQty(minQty);
		}
		const extra = shortage - minQty;
		return roundStockQty(minQty + Math.ceil((extra - 1e-9) / step) * step);
	}

	// 'batch_multiple'
	return roundStockQty(Math.ceil((shortage - 1e-9) / step) * step);
}

/**
 * Resuelve la modalidad física de producción de una receta ('divisible' vs 'fixed_batch').
 * Derivada de `getLotSizingMode` para compatibilidad con callers existentes.
 */
export function getRecipeBatchMode(
	item: Pick<Item, 'isPrepTimeScalable' | 'recipeConfig'>
): RecipeBatchMode {
	return getLotSizingMode(item) === 'exact' ? 'divisible' : 'fixed_batch';
}

/**
 * Determina si una receta permite producirse de forma exacta/divisible sin redondear a múltiplos de tanda.
 */
export function isRecipeDivisible(
	item: Pick<Item, 'isPrepTimeScalable' | 'recipeConfig'>
): boolean {
	return getLotSizingMode(item) === 'exact';
}

/**
 * Devuelve la política de vida útil de un ítem (por defecto `'none'`).
 */
export function getShelfLifePolicy(item: Pick<Item, 'recipeConfig'>): ShelfLifePolicy {
	const policy = item.recipeConfig?.shelfLifePolicy;
	if (policy && (SHELF_LIFE_POLICIES as readonly string[]).includes(policy)) {
		return policy;
	}
	return 'none';
}

/**
 * Devuelve el valor numérico de vida útil cuando la política es `'hours'` o `'days'`, o `null` en otro caso.
 */
export function getShelfLifeValue(item: Pick<Item, 'recipeConfig'>): number | null {
	const policy = getShelfLifePolicy(item);
	if (policy !== 'hours' && policy !== 'days') {
		return null;
	}
	const raw = item.recipeConfig?.shelfLifeValue;
	if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
		return raw;
	}
	return null;
}

/**
 * Indica si la elaboración es de uso inmediato (`shelfLifePolicy === 'immediate'`), sin stock físico almacenable.
 */
export function isImmediateShelfLife(item: Pick<Item, 'recipeConfig'>): boolean {
	return getShelfLifePolicy(item) === 'immediate';
}

/**
 * Formatea la etiqueta legible en español de una política de vida útil.
 */
export function formatShelfLifeLabel(
	policy: ShelfLifePolicy,
	value?: number | null
): string {
	switch (policy) {
		case 'immediate':
			return 'Uso inmediato';
		case 'hours': {
			const v = typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 1;
			return v === 1 ? `${v} h` : `${v} hs`;
		}
		case 'end_of_day':
			return 'Fin del día';
		case 'days': {
			const v = typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 1;
			return v === 1 ? `${v} día` : `${v} días`;
		}
		case 'none':
		default:
			return 'Sin vencimiento';
	}
}

const DEFAULT_SHELF_LIFE_TIMEZONE = 'America/Argentina/Buenos_Aires';

function getTimeZoneDateParts(
	date: Date,
	timeZone: string
): { year: number; month: number; day: number; hour: number; minute: number; second: number } | null {
	try {
		const parts = new Intl.DateTimeFormat('en-US', {
			timeZone,
			year: 'numeric',
			month: '2-digit',
			day: '2-digit',
			hour: '2-digit',
			minute: '2-digit',
			second: '2-digit',
			hourCycle: 'h23'
		}).formatToParts(date);

		const year = Number(parts.find((p) => p.type === 'year')?.value);
		const month = Number(parts.find((p) => p.type === 'month')?.value);
		const day = Number(parts.find((p) => p.type === 'day')?.value);
		const rawHour = Number(parts.find((p) => p.type === 'hour')?.value);
		const hour = rawHour === 24 ? 0 : rawHour;
		const minute = Number(parts.find((p) => p.type === 'minute')?.value);
		const second = Number(parts.find((p) => p.type === 'second')?.value);

		if (
			Number.isFinite(year) &&
			Number.isFinite(month) &&
			Number.isFinite(day) &&
			Number.isFinite(hour) &&
			Number.isFinite(minute) &&
			Number.isFinite(second)
		) {
			return { year, month, day, hour, minute, second };
		}
	} catch {
		// Fallback fuera de la función si la zona horaria no es válida
	}
	return null;
}

/**
 * Calcula la marca de tiempo ISO 8601 UTC de vencimiento (`expiresAt`) para un lote producido en `fromDate`.
 * - `'none'` / `'immediate'`: `null`
 * - `'hours'`: `fromDate + value horas`
 * - `'days'`: `fromDate + value días`
 * - `'end_of_day'`: `23:59:59` del mismo día calendario en la zona horaria IANA del negocio
 */
export function computeBatchExpiresAt(
	policy: ShelfLifePolicy,
	value: number | null | undefined,
	fromDate: Date,
	timezone: string = DEFAULT_SHELF_LIFE_TIMEZONE
): string | null {
	if (policy === 'none' || policy === 'immediate') {
		return null;
	}
	if (policy === 'hours') {
		if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null;
		return new Date(fromDate.getTime() + value * 3_600_000).toISOString();
	}
	if (policy === 'days') {
		if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null;
		return new Date(fromDate.getTime() + value * 86_400_000).toISOString();
	}
	if (policy === 'end_of_day') {
		const tz = timezone?.trim() || DEFAULT_SHELF_LIFE_TIMEZONE;
		const localDate = getTimeZoneDateParts(fromDate, tz);
		if (!localDate) {
			const fallback = new Date(fromDate);
			fallback.setHours(23, 59, 59, 0);
			return fallback.toISOString();
		}

		// Buscamos el instante UTC que corresponde a localDate (YYYY-MM-DD 23:59:59) en `tz`
		const desiredWallMs = Date.UTC(localDate.year, localDate.month - 1, localDate.day, 23, 59, 59);
		let candidateMs = desiredWallMs;
		for (let i = 0; i < 2; i++) {
			const parts = getTimeZoneDateParts(new Date(candidateMs), tz);
			if (!parts) break;
			const actualWallMs = Date.UTC(
				parts.year,
				parts.month - 1,
				parts.day,
				parts.hour,
				parts.minute,
				parts.second
			);
			const diff = desiredWallMs - actualWallMs;
			if (diff === 0) break;
			candidateMs += diff;
		}
		return new Date(candidateMs).toISOString();
	}
	return null;
}

/**
 * Convierte una fecha de vencimiento ingresada por formulario (`YYYY-MM-DD` o ISO 8601)
 * a una marca de tiempo ISO 8601 UTC.
 * Si recibe `YYYY-MM-DD`, la resuelve a las `23:59:59.999` de ese día en la zona horaria del negocio.
 */
export function parseExpirationDateInput(
	raw: string | null | undefined,
	timezone: string = DEFAULT_SHELF_LIFE_TIMEZONE
): string | null {
	const trimmed = raw?.trim();
	if (!trimmed) return null;

	const dateOnlyMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
	if (dateOnlyMatch) {
		const year = Number(dateOnlyMatch[1]);
		const month = Number(dateOnlyMatch[2]);
		const day = Number(dateOnlyMatch[3]);
		const calendarCheck = new Date(Date.UTC(year, month - 1, day));
		if (
			calendarCheck.getUTCFullYear() !== year ||
			calendarCheck.getUTCMonth() !== month - 1 ||
			calendarCheck.getUTCDate() !== day
		) {
			return null;
		}

		const tz = timezone?.trim() || DEFAULT_SHELF_LIFE_TIMEZONE;
		const desiredWallMs = Date.UTC(year, month - 1, day, 23, 59, 59);
		let candidateMs = desiredWallMs;
		for (let i = 0; i < 2; i++) {
			const parts = getTimeZoneDateParts(new Date(candidateMs), tz);
			if (!parts) break;
			const actualWallMs = Date.UTC(
				parts.year,
				parts.month - 1,
				parts.day,
				parts.hour,
				parts.minute,
				parts.second
			);
			const diff = desiredWallMs - actualWallMs;
			if (diff === 0) break;
			candidateMs += diff;
		}
		return new Date(candidateMs + 999).toISOString();
	}

	const parsed = new Date(trimmed);
	if (Number.isNaN(parsed.getTime())) return null;
	return parsed.toISOString();
}

/**
 * Valora el inventario físico activo de un ítem usando el costo real FIFO de cada lote activo no vencido
 * (`sum(b.remainingQuantity * (b.unitCost > 0 ? b.unitCost : fallbackUnitCost))`), más cualquier
 * saldo positivo heredado sin lote valuado al `fallbackUnitCost`.
 */
export function getBatchedInventoryValue(
	item: Pick<Item, 'currentStock' | 'batches' | 'recipeConfig'>,
	fallbackUnitCost: number,
	now: Date = new Date()
): number {
	if (isImmediateShelfLife(item)) {
		return 0;
	}
	const safeFallback =
		Number.isFinite(fallbackUnitCost) && fallbackUnitCost > 0 ? fallbackUnitCost : 0;
	const batches = item.batches ?? [];
	if (batches.length === 0) {
		const qty = Math.max(0, item.currentStock ?? 0);
		return Math.round(qty * safeFallback * 100) / 100;
	}

	let batchedValue = 0;
	for (const batch of batches) {
		if (batch.remainingQuantity <= 0 || isBatchExpiredOrClosed(batch, now)) continue;
		const unitCost = batch.unitCost > 0 ? batch.unitCost : safeFallback;
		batchedValue += batch.remainingQuantity * unitCost;
	}

	const totalBatchRem = batches.reduce((acc, b) => acc + Math.max(0, b.remainingQuantity), 0);
	const rawUnbatched = (item.currentStock ?? 0) - totalBatchRem;
	const unbatchedRemainder = rawUnbatched >= 0.001 ? rawUnbatched : 0;
	const unbatchedValue = unbatchedRemainder * safeFallback;

	return Math.round((batchedValue + unbatchedValue) * 100) / 100;
}

/**
 * Devuelve el lote activo (`remainingQuantity > 0 && status !== 'expired' && status !== 'discarded'`)
 * con la fecha de vencimiento (`expiresAt`) más próxima, o `null` si ninguno vence.
 */
export function getNextExpiringBatch(
	item: Pick<Item, 'batches'>,
	now: Date = new Date()
): { batch: ItemStockBatch; expiresAt: Date; hoursRemaining: number } | null {
	const batches = item.batches ?? [];
	let best: { batch: ItemStockBatch; expiresAt: Date; expMs: number } | null = null;

	for (const batch of batches) {
		if (batch.remainingQuantity <= 0) continue;
		if (batch.status === 'expired' || batch.status === 'discarded') continue;
		if (!batch.expiresAt) continue;

		const expDate = new Date(batch.expiresAt);
		const expMs = expDate.getTime();
		if (!Number.isFinite(expMs)) continue;

		if (!best || expMs < best.expMs) {
			best = { batch, expiresAt: expDate, expMs };
		}
	}

	if (!best) return null;

	return {
		batch: best.batch,
		expiresAt: best.expiresAt,
		hoursRemaining: (best.expMs - now.getTime()) / 3_600_000
	};
}

/**
 * Indica si una fecha `expiresAt` es válida, aún no venció (`expiresAt > now`) y vence dentro de `thresholdHours` horas.
 */
export function isBatchExpiringSoon(
	expiresAt: string | null | undefined,
	now: Date = new Date(),
	thresholdHours: number = 24
): boolean {
	if (!expiresAt) return false;
	const expMs = new Date(expiresAt).getTime();
	if (!Number.isFinite(expMs)) return false;
	const diffMs = expMs - now.getTime();
	return diffMs > 0 && diffMs <= thresholdHours * 3_600_000;
}

/**
 * Formatea una cuenta regresiva legible en español para `expiresAt`:
 * - `'Vencido'` si `<= now`
 * - `'Vence en X min'` si `< 1 h`
 * - `'Vence en 1 h'` / `'Vence en X hs'` si `< 24 h`
 * - `'Vence en 1 día'` / `'Vence en X días'` si `>= 24 h`
 * - `null` si no tiene `expiresAt` válido
 */
export function formatExpirationCountdown(
	expiresAt: string | null | undefined,
	now: Date = new Date()
): string | null {
	if (!expiresAt) return null;
	const expMs = new Date(expiresAt).getTime();
	if (!Number.isFinite(expMs)) return null;

	const diffMs = expMs - now.getTime();
	if (diffMs <= 0) return 'Vencido';

	if (diffMs < 3_600_000) {
		const mins = Math.max(1, Math.floor(diffMs / 60_000));
		return `Vence en ${mins} min`;
	}

	if (diffMs < 86_400_000) {
		const hrs = Math.max(1, Math.floor(diffMs / 3_600_000));
		return hrs === 1 ? 'Vence en 1 h' : `Vence en ${hrs} hs`;
	}

	const days = Math.max(1, Math.floor(diffMs / 86_400_000));
	return days === 1 ? 'Vence en 1 día' : `Vence en ${days} días`;
}

/**
 * Devuelve el stock físico utilizable para cubrir un pedido con fecha objetivo `targetDate`.
 * - Para ítems `'immediate'` siempre devuelve `0`.
 * - Solo cuenta lotes activos no vencidos a `now` cuya fecha `expiresAt` sea `null` o `>= targetDate`.
 * - Incluye saldo positivo heredado sin lote (`currentStock > sum(batches)`).
 */
export function getUsableStockAtDate(
	item: Pick<Item, 'currentStock' | 'batches' | 'recipeConfig'>,
	targetDate: Date | null,
	now: Date = new Date()
): number {
	if (isImmediateShelfLife(item) || isPhantomItem(item)) {
		return 0;
	}
	const batches = item.batches ?? [];
	if (batches.length === 0) {
		return roundStockQty(Math.max(0, item.currentStock ?? 0));
	}

	const totalBatchRem = batches.reduce((acc, b) => acc + Math.max(0, b.remainingQuantity), 0);
	const rawUnbatched = (item.currentStock ?? 0) - totalBatchRem;
	const unbatchedRemainder = rawUnbatched >= 0.001 ? rawUnbatched : 0;

	const nowMs = now.getTime();
	const targetMs =
		targetDate && Number.isFinite(targetDate.getTime()) ? targetDate.getTime() : null;

	const usableBatchRem = batches
		.filter((b) => {
			if (b.remainingQuantity <= 0) return false;
			if (b.status === 'expired' || b.status === 'discarded') return false;
			if (!b.expiresAt) return true;
			const expMs = new Date(b.expiresAt).getTime();
			if (!Number.isFinite(expMs)) return true;
			if (expMs <= nowMs) return false;
			if (targetMs !== null && expMs < targetMs) return false;
			return true;
		})
		.reduce((acc, b) => acc + b.remainingQuantity, 0);

	return roundStockQty(usableBatchRem + unbatchedRemainder);
}
