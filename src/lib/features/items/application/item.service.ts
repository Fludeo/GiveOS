import { v7 as uuidv7 } from 'uuid';
import { runInTransaction } from '#lib/server/db/index';
import type { TransactionRunner } from '#lib/shared/kernel';
import {
	defaultExpiryCache,
	type IStockExpiryCache,
	type ReconcileExpiredStockResult
} from '../domain/stock-expiry-cache.port';
import {
	applyBatchDiscard,
	applyStockConsumption,
	applyStockIntake,
	areUnitsCompatible,
	computeBatchExpiresAt,
	generateNextItemCode,
	getActiveUsableStock,
	getDirectUnitCost,
	getShelfLifePolicy,
	getShelfLifeValue,
	isBatchExpiredOrClosed,
	isImmediateShelfLife,
	isPhantomItem,
	parseExpirationDateInput,
	reconcileStockWithBatches,
	removeStockBatch,
	roundStockQty,
	trimStockBatches,
	type CreateItemInput,
	type Item,
	type ItemStockBatch,
	type ReplenishmentMode,
	type UpdateItemInput
} from '../domain/item.entity';
import type { IItemRepository } from '../domain/item.repository';
import type { IBusinessRepository } from '#lib/features/businesses/domain/business.repository';
import { DEFAULT_BUSINESS_TIMEZONE } from '#lib/shared/kernel/timezone';
import {
	aggregateStockLossesByPeriod,
	type CreateStockLossInput,
	type StockLoss,
	type StockLossPeriodMetrics,
	type StockLossReason,
	type StockLossSource
} from '../domain/stock-loss.entity';
import type { IStockLossRepository, StockLossQueryOptions } from '../domain/stock-loss.repository';

export type PreparedUnitCostResolver = (businessId: string, itemId: string) => Promise<number>;

export type { ReconcileExpiredStockResult };

export type ReconcileExpiredStockFn = (
	businessId: string,
	now?: Date
) => Promise<ReconcileExpiredStockResult>;

/**
 * Invalida el caché en memoria del próximo vencimiento (`nextEarliestExpiresAt`) para un negocio.
 * Debe invocarse tras cualquier mutación que cree, modifique, consuma, descarte o elimine lotes.
 */
export function invalidateBusinessExpiryCache(businessId: string): void {
	defaultExpiryCache.invalidate(businessId);
}

/**
 * Limpia todos los cachés de vencimiento en memoria (útil en suites de pruebas).
 */
export function clearAllExpiryCaches(): void {
	defaultExpiryCache.clearAll();
}

export class StockDiscardValidationError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'StockDiscardValidationError';
	}
}

export interface DiscardStockServiceInput {
	businessId: string;
	itemId: string;
	batchId?: string | null;
	quantity: number;
	reason: StockLossReason;
	source?: StockLossSource;
	notes?: string | null;
	recordedByUserId?: string | null;
	userId?: string | null;
	idempotencyKey?: string | null;
	referenceOrderId?: string | null;
	occurredAt?: Date;
	now?: Date;
	skipCostImpact?: boolean;
	/** Interno: evita invalidar caché cuando es llamado desde reconcileBusinessExpiredStock */
	skipCacheInvalidation?: boolean;
}

export interface DiscardStockServiceResult {
	item: Item;
	loss: StockLoss | null;
	skipped: boolean;
}

export class ItemService {
	private readonly txRunner: TransactionRunner;
	private readonly expiryCache: IStockExpiryCache;
	private readonly findRecipeLinesByBusiness?: (
		businessId: string
	) => Promise<Array<{ componentItemId: string; unit: Item['baseUnit'] }>>;

	constructor(
		private readonly itemRepo: IItemRepository,
		private readonly stockLossRepo?: IStockLossRepository,
		private readonly resolvePreparedUnitCost?: PreparedUnitCostResolver,
		private readonly businessRepo?: IBusinessRepository,
		options?: {
			runInTransaction?: TransactionRunner;
			expiryCache?: IStockExpiryCache;
			findRecipeLinesByBusiness?: (
				businessId: string
			) => Promise<Array<{ componentItemId: string; unit: Item['baseUnit'] }>>;
		}
	) {
		this.txRunner = options?.runInTransaction ?? runInTransaction;
		this.expiryCache = options?.expiryCache ?? defaultExpiryCache;
		this.findRecipeLinesByBusiness = options?.findRecipeLinesByBusiness;
	}

	invalidateExpiryCache(businessId: string): void {
		this.expiryCache.invalidate(businessId);
	}

	async listItems(
		businessId: string,
		filter?: { replenishmentMode?: ReplenishmentMode; search?: string }
	): Promise<Item[]> {
		return this.itemRepo.findAllByBusiness(businessId, filter);
	}

	async getItemById(id: string, businessId: string): Promise<Item | null> {
		return this.itemRepo.findById(id, businessId);
	}

	async createItem(input: CreateItemInput): Promise<Item> {
		if (!input.name.trim()) {
			throw new Error('El nombre del artículo es obligatorio.');
		}

		const replenishmentMode: ReplenishmentMode = input.replenishmentMode ?? 'buy';
		let normalizedCode = (input.code ?? '').trim().toUpperCase();
		if (!normalizedCode) {
			const existingItems = await this.itemRepo.findAllByBusiness(input.businessId);
			normalizedCode = generateNextItemCode(existingItems.map((i) => i.code));
		} else {
			const existing = await this.itemRepo.findByCode(normalizedCode, input.businessId);
			if (existing) {
				throw new Error(
					`Ya existe un artículo con el código "${normalizedCode}" en este negocio.`
				);
			}
		}

		const isNonStockable =
			replenishmentMode !== 'buy' &&
			(isImmediateShelfLife({ recipeConfig: input.recipeConfig }) ||
				isPhantomItem({ recipeConfig: input.recipeConfig }));

		return this.itemRepo.create({
			...input,
			replenishmentMode,
			code: normalizedCode,
			currentStock: isNonStockable ? 0 : roundStockQty(Math.max(0, input.currentStock ?? 0)),
			minStock: isNonStockable ? 0 : Math.max(0, input.minStock ?? 0)
		});
	}

	async updateItem(id: string, businessId: string, input: UpdateItemInput): Promise<Item> {
		const existing = await this.itemRepo.findById(id, businessId);
		if (!existing) {
			throw new Error('Artículo no encontrado en este negocio.');
		}
		if (input.code) {
			const normalizedCode = input.code.trim().toUpperCase();
			const duplicate = await this.itemRepo.findByCode(normalizedCode, businessId);
			if (duplicate && duplicate.id !== id) {
				throw new Error(`Ya existe otro artículo con el código "${normalizedCode}".`);
			}
		}
		if (
			input.baseUnit &&
			input.baseUnit !== existing.baseUnit &&
			this.findRecipeLinesByBusiness
		) {
			const allLines = await this.findRecipeLinesByBusiness(businessId);
			const incompatibleLine = allLines.find(
				(l) => l.componentItemId === id && !areUnitsCompatible(l.unit, input.baseUnit!)
			);
			if (incompatibleLine) {
				throw new Error(
					`No se puede cambiar la unidad base a "${input.baseUnit}" porque este artículo se usa en recetas con unidad "${incompatibleLine.unit}".`
				);
			}
		}
		const updated = await this.itemRepo.update(id, businessId, input);
		if (!updated) {
			throw new Error('No se pudo actualizar el artículo.');
		}
		this.invalidateExpiryCache(businessId);
		return updated;
	}

	async addStockBatch(
		id: string,
		businessId: string,
		intake: {
			quantity: number;
			totalCost: number;
			supplier?: string | null;
			notes?: string | null;
			expiresAt?: string | null;
			timezone?: string;
		}
	): Promise<{ item: Item; addedBatch: ItemStockBatch }> {
		const result = await this.txRunner(async () => {
			const [existing] = await this.itemRepo.findByIdsForUpdate([id], businessId);
			if (!existing) {
				throw new Error('Ítem no encontrado en este negocio.');
			}
			if (!intake.quantity || intake.quantity <= 0) {
				throw new Error('La cantidad ingresada debe ser mayor a 0.');
			}
			if (isImmediateShelfLife(existing) || isPhantomItem(existing)) {
				throw new Error(
					`El artículo "${existing.name}" no admite stock físico (uso inmediato o sub-receta al vuelo).`
				);
			}

			const now = new Date();
			let timezone = intake.timezone?.trim() || '';
			if (!timezone && this.businessRepo) {
				const business = await this.businessRepo.findById(businessId);
				timezone = business?.settings?.timezone?.trim() || '';
			}
			if (!timezone) {
				timezone = DEFAULT_BUSINESS_TIMEZONE;
			}

			const parsedExpiresAt = parseExpirationDateInput(intake.expiresAt, timezone);

			if (existing.replenishmentMode === 'make') {
				const qty = Math.max(0.0001, Math.round(intake.quantity * 10000) / 10000);
				const computedExpiresAt =
					parsedExpiresAt ??
					computeBatchExpiresAt(
						getShelfLifePolicy(existing),
						getShelfLifeValue(existing),
						now,
						timezone
					);
				const newBatch: ItemStockBatch = {
					id: uuidv7(),
					createdAt: now.toISOString(),
					initialQuantity: qty,
					remainingQuantity: qty,
					totalCost: 0,
					unitCost: 0,
					supplier: null,
					notes: intake.notes?.trim() || null,
					expiresAt: computedExpiresAt,
					status: 'active',
					discardedQuantity: 0,
					closedAt: null
				};
				const currentBatches = existing.batches ?? [];
				const updatedBatches = trimStockBatches([...currentBatches, newBatch]);
				const newStock = reconcileStockWithBatches(
					existing.currentStock,
					currentBatches,
					updatedBatches,
					qty
				);

				const updated = await this.itemRepo.update(id, businessId, {
					currentStock: newStock,
					batches: updatedBatches
				});

				if (!updated) {
					throw new Error('No se pudo registrar la carga de stock de la elaboración.');
				}

				return { item: updated, addedBatch: newBatch };
			}

			if (intake.totalCost === undefined || intake.totalCost < 0) {
				throw new Error('El costo total debe ser mayor o igual a 0.');
			}

			const currentBatches = existing.batches ?? [];
			const { batches: newBatches, newReferenceCost, addedBatch } = applyStockIntake(
				currentBatches,
				{
					...intake,
					expiresAt: parsedExpiresAt
				}
			);

			const newStock = reconcileStockWithBatches(
				existing.currentStock,
				currentBatches,
				newBatches,
				addedBatch.initialQuantity
			);
			const purchaseQty = existing.purchaseQuantity > 0 ? existing.purchaseQuantity : 1;

			const updated = await this.itemRepo.update(id, businessId, {
				currentStock: newStock,
				referenceCost: Math.round(newReferenceCost * purchaseQty * 10000) / 10000,
				purchaseQuantity: purchaseQty,
				batches: newBatches
			});

			if (!updated) {
				throw new Error('No se pudo registrar la carga de stock.');
			}

			return { item: updated, addedBatch };
		});

		this.invalidateExpiryCache(businessId);
		return result;
	}

	async consumeStock(
		id: string,
		businessId: string,
		quantityToConsume: number
	): Promise<{ item: Item; consumedCost: number }> {
		const result = await this.txRunner(async () => {
			const [existing] = await this.itemRepo.findByIdsForUpdate([id], businessId);
			if (!existing) {
				throw new Error('Ítem no encontrado en este negocio.');
			}
			if (quantityToConsume <= 0) {
				return { item: existing, consumedCost: 0 };
			}

			const now = new Date();
			const currentBatches = existing.batches ?? [];
			const { batches: newBatches, consumedCost, newReferenceCost } = applyStockConsumption(
				currentBatches,
				quantityToConsume,
				existing.referenceCost,
				existing.purchaseQuantity,
				now
			);

			const newStock = reconcileStockWithBatches(
				existing.currentStock,
				currentBatches,
				newBatches,
				-quantityToConsume
			);

			const updated = await this.itemRepo.update(id, businessId, {
				currentStock: newStock,
				referenceCost: newReferenceCost,
				batches: newBatches
			});

			if (!updated) {
				throw new Error('No se pudo descontar el stock del ítem.');
			}

			return { item: updated, consumedCost };
		});

		this.invalidateExpiryCache(businessId);
		return result;
	}

	async deleteStockBatch(
		id: string,
		businessId: string,
		batchId: string
	): Promise<{ item: Item; removedBatch: ItemStockBatch }> {
		const result = await this.txRunner(async () => {
			const [existing] = await this.itemRepo.findByIdsForUpdate([id], businessId);
			if (!existing) {
				throw new Error('Ítem no encontrado en este negocio.');
			}

			const currentBatches = existing.batches ?? [];
			const { batches: newBatches, newStock, newReferenceCost, removedBatch } = removeStockBatch(
				currentBatches,
				batchId,
				existing.currentStock,
				existing.referenceCost,
				existing.purchaseQuantity
			);

			if (!removedBatch) {
				throw new Error('El lote seleccionado no existe.');
			}

			const updated = await this.itemRepo.update(id, businessId, {
				currentStock: newStock,
				referenceCost: newReferenceCost,
				batches: newBatches
			});

			if (!updated) {
				throw new Error('No se pudo eliminar la carga de stock.');
			}

			return { item: updated, removedBatch };
		});

		this.invalidateExpiryCache(businessId);
		return result;
	}

	async deleteItem(id: string, businessId: string): Promise<void> {
		const ok = await this.itemRepo.delete(id, businessId);
		if (!ok) {
			throw new Error('No se pudo eliminar el ítem.');
		}
		this.invalidateExpiryCache(businessId);
	}

	async discardStock(input: DiscardStockServiceInput): Promise<DiscardStockServiceResult> {
		if (!this.stockLossRepo) {
			throw new Error('StockLossRepository no configurado en ItemService.');
		}
		if (!Number.isFinite(input.quantity) || input.quantity <= 0) {
			throw new StockDiscardValidationError('La cantidad a descartar debe ser mayor a 0.');
		}

		const stockLossRepo = this.stockLossRepo;

		const result = await this.txRunner(async () => {
			const [existing] = await this.itemRepo.findByIdsForUpdate([input.itemId], input.businessId);
			if (!existing) {
				throw new StockDiscardValidationError('Ítem no encontrado en este negocio.');
			}

			const idempotencyKey = input.idempotencyKey?.trim() || null;
			if (idempotencyKey && stockLossRepo.findByIdempotencyKey) {
				const alreadyRecorded = await stockLossRepo.findByIdempotencyKey(
					input.businessId,
					idempotencyKey
				);
				if (alreadyRecorded) {
					return { item: existing, loss: null, skipped: true };
				}
			}

			const now = input.now ?? new Date();
			const targetBatchId = input.batchId?.trim() || null;
			const currentBatches = existing.batches ?? [];
			const qty = roundStockQty(input.quantity) || Math.round(input.quantity * 10000) / 10000;

			let targetBatch: ItemStockBatch | undefined;
			if (targetBatchId) {
				targetBatch = currentBatches.find((b) => b.id === targetBatchId);
				if (!targetBatch) {
					throw new StockDiscardValidationError('El lote seleccionado no existe.');
				}
				if (targetBatch.remainingQuantity <= 0) {
					throw new StockDiscardValidationError(
						'El lote seleccionado no tiene stock disponible para descartar.'
					);
				}
				if (qty > targetBatch.remainingQuantity + 1e-4) {
					throw new StockDiscardValidationError(
						`La cantidad a descartar (${qty}) supera el saldo disponible del lote (${targetBatch.remainingQuantity}).`
					);
				}
			} else {
				const available = getActiveUsableStock(existing, now);
				if (available <= 0) {
					throw new StockDiscardValidationError(
						`El ítem "${existing.name}" no tiene stock disponible para descartar.`
					);
				}
				if (qty > available + 1e-4) {
					throw new StockDiscardValidationError(
						`La cantidad a descartar (${qty}) supera el stock disponible (${available}).`
					);
				}
			}

			let fallbackUnitCost = 0;
			if (existing.replenishmentMode === 'buy') {
				fallbackUnitCost = getDirectUnitCost(existing);
			} else {
				const activeUsableBatches = currentBatches.filter(
					(b) => b.remainingQuantity > 0 && !isBatchExpiredOrClosed(b, now)
				);
				const activeBatchedQty = activeUsableBatches.reduce(
					(acc, b) => acc + b.remainingQuantity,
					0
				);
				const needsPreparedFallback = targetBatchId
					? (targetBatch?.unitCost ?? 0) <= 0
					: activeUsableBatches.some((b) => b.unitCost <= 0) || qty > activeBatchedQty + 1e-4;

				if (needsPreparedFallback && this.resolvePreparedUnitCost) {
					const resolved = await this.resolvePreparedUnitCost(input.businessId, existing.id);
					if (Number.isFinite(resolved) && resolved > 0) {
						fallbackUnitCost = resolved;
					}
				}
				if (fallbackUnitCost <= 0 && existing.replenishmentMode === 'both') {
					fallbackUnitCost = getDirectUnitCost(existing);
				}
			}

			const discardResult = applyBatchDiscard({
				batches: currentBatches,
				currentStock: existing.currentStock,
				quantity: qty,
				batchId: targetBatchId,
				reason: input.reason,
				fallbackUnitCost,
				replenishmentMode: existing.replenishmentMode,
				referenceCost: existing.referenceCost,
				purchaseQuantity: existing.purchaseQuantity,
				now
			});

			const resolvedBatchId =
				targetBatchId ??
				(discardResult.allocations.length === 1 ? discardResult.allocations[0].batchId : null);

			const skipCostImpact = Boolean(input.skipCostImpact);
			const lossAllocations = skipCostImpact
				? discardResult.allocations.map((a) => ({
						...a,
						unitCost: 0,
						totalCost: 0
					}))
				: discardResult.allocations;

			const lossInput: CreateStockLossInput = {
				businessId: input.businessId,
				itemId: existing.id,
				itemCodeSnapshot: existing.code,
				itemNameSnapshot: existing.name,
				itemReplenishmentModeSnapshot: existing.replenishmentMode,
				baseUnitSnapshot: existing.baseUnit,
				batchId: resolvedBatchId,
				batchAllocations: lossAllocations,
				quantity: discardResult.discardedQuantity,
				unitCost: skipCostImpact ? 0 : discardResult.weightedUnitCost,
				totalLossCost: skipCostImpact ? 0 : discardResult.totalLossCost,
				reason: input.reason,
				source: input.source ?? 'manual',
				idempotencyKey,
				referenceOrderId: input.referenceOrderId ?? null,
				notes: input.notes?.trim() || null,
				recordedByUserId: input.recordedByUserId ?? input.userId ?? null,
				occurredAt: input.occurredAt ?? now
			};

			const createdLoss = idempotencyKey
				? await stockLossRepo.createIfNotExists(lossInput)
				: await stockLossRepo.create(lossInput);

			if (!createdLoss) {
				// Conflicto de idempotencia: omitimos la mutación de stock limpiamente
				return { item: existing, loss: null, skipped: true };
			}

			const updatePayload: UpdateItemInput = {
				currentStock: discardResult.newCurrentStock,
				batches: discardResult.batches,
				...(existing.replenishmentMode !== 'make'
					? { referenceCost: discardResult.newReferenceCost }
					: {})
			};

			const updatedItem = await this.itemRepo.update(existing.id, input.businessId, updatePayload);
			if (!updatedItem) {
				throw new Error('No se pudo actualizar el stock del ítem al registrar la pérdida.');
			}

			return {
				item: updatedItem,
				loss: createdLoss,
				skipped: false
			};
		});

		if (!result.skipped && !input.skipCacheInvalidation) {
			this.invalidateExpiryCache(input.businessId);
		}

		return result;
	}

	/**
	 * Conciliación lazy e idempotente de lotes vencidos del negocio:
	 * - Protegida por single-flight (`inFlightReconciliations`) y caché `nextEarliestExpiresAt` en memoria.
	 * - Para cada lote activo cuyo `expiresAt <= now`, registra el vencimiento en `stock_losses`
	 *   con `source: 'auto_expiry'`, `reason: 'expired'`, `idempotencyKey: auto_expiry:${itemId}:${batchId}`
	 *   y `occurredAt = min(batch.expiresAt, now)` para respetar el corte mensual del P&L.
	 */
	async reconcileBusinessExpiredStock(
		businessId: string,
		now: Date = new Date()
	): Promise<ReconcileExpiredStockResult> {
		if (!this.stockLossRepo) {
			return { expiredBatchCount: 0, totalLossCost: 0 };
		}

		const nowMs = now.getTime();
		if (this.expiryCache.hasEarliest(businessId)) {
			const nextEarliest = this.expiryCache.getEarliest(businessId);
			if (nextEarliest === null || (typeof nextEarliest === 'number' && nowMs < nextEarliest)) {
				return { expiredBatchCount: 0, totalLossCost: 0 };
			}
		}

		const existingInFlight = this.expiryCache.getInFlight(businessId);
		if (existingInFlight) {
			return existingInFlight;
		}

		const runPromise = (async (): Promise<ReconcileExpiredStockResult> => {
			const startVersion = this.expiryCache.getVersion(businessId);
			const items = await this.itemRepo.findAllByBusiness(businessId);

			const expiredTargets: Array<{
				itemId: string;
				batchId: string;
				remainingQuantity: number;
				expiresAtMs: number;
			}> = [];
			let earliestFutureExpMs: number | null = null;

			for (const item of items) {
				const batches = item.batches ?? [];
				for (const batch of batches) {
					if (batch.remainingQuantity <= 0) continue;
					if (batch.status === 'expired' || batch.status === 'discarded') continue;
					if (!batch.expiresAt) continue;

					const expMs = new Date(batch.expiresAt).getTime();
					if (!Number.isFinite(expMs)) continue;

					if (expMs <= nowMs) {
						expiredTargets.push({
							itemId: item.id,
							batchId: batch.id,
							remainingQuantity: batch.remainingQuantity,
							expiresAtMs: expMs
						});
					} else if (earliestFutureExpMs === null || expMs < earliestFutureExpMs) {
						earliestFutureExpMs = expMs;
					}
				}
			}

			let expiredBatchCount = 0;
			let totalLossCost = 0;

			for (const target of expiredTargets) {
				const occurredAt = new Date(Math.min(target.expiresAtMs, nowMs));
				const idempotencyKey = `auto_expiry:${target.itemId}:${target.batchId}`;

				try {
					const res = await this.discardStock({
						businessId,
						itemId: target.itemId,
						batchId: target.batchId,
						quantity: target.remainingQuantity,
						reason: 'expired',
						source: 'auto_expiry',
						idempotencyKey,
						occurredAt,
						now,
						notes: 'Vencimiento automático del lote',
						skipCacheInvalidation: true
					});
					if (!res.skipped && res.loss) {
						expiredBatchCount += 1;
						totalLossCost = Math.round((totalLossCost + res.loss.totalLossCost) * 100) / 100;
					}
				} catch (err) {
					if (err instanceof StockDiscardValidationError) {
						const freshItem = await this.itemRepo.findById(target.itemId, businessId);
						const freshBatch = freshItem?.batches?.find((b) => b.id === target.batchId);
						if (
							freshBatch &&
							freshBatch.remainingQuantity > 0 &&
							freshBatch.status !== 'expired' &&
							freshBatch.status !== 'discarded'
						) {
							const retryRes = await this.discardStock({
								businessId,
								itemId: target.itemId,
								batchId: target.batchId,
								quantity: freshBatch.remainingQuantity,
								reason: 'expired',
								source: 'auto_expiry',
								idempotencyKey,
								occurredAt,
								now,
								notes: 'Vencimiento automático del lote',
								skipCacheInvalidation: true
							});
							if (!retryRes.skipped && retryRes.loss) {
								expiredBatchCount += 1;
								totalLossCost =
									Math.round((totalLossCost + retryRes.loss.totalLossCost) * 100) / 100;
							}
						}
						continue;
					}
					throw err;
				}
			}

			if (this.expiryCache.getVersion(businessId) === startVersion) {
				this.expiryCache.setEarliest(businessId, earliestFutureExpMs);
			}

			return { expiredBatchCount, totalLossCost };
		})();

		this.expiryCache.setInFlight(businessId, runPromise);
		try {
			return await runPromise;
		} finally {
			this.expiryCache.deleteInFlight(businessId, runPromise);
		}
	}

	async listStockLosses(
		businessId: string,
		options?: StockLossQueryOptions
	): Promise<StockLoss[]> {
		if (!this.stockLossRepo) {
			return [];
		}
		return this.stockLossRepo.findByBusiness(businessId, options);
	}

	async getLossMetricsByPeriod(
		businessId: string,
		timeZone?: string,
		now: Date = new Date()
	): Promise<StockLossPeriodMetrics> {
		const losses = this.stockLossRepo
			? await this.stockLossRepo.findByBusiness(businessId)
			: [];
		return aggregateStockLossesByPeriod(losses, timeZone, now);
	}
}
