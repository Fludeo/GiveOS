import { v7 as uuidv7 } from 'uuid';
import { runInTransaction } from '#lib/server/db/index';
import {
	applyBatchDiscard,
	applyStockConsumption,
	applyStockIntake,
	computeBatchExpiresAt,
	generateNextItemCode,
	getActiveUsableStock,
	getDirectUnitCost,
	getShelfLifePolicy,
	getShelfLifeValue,
	isBatchExpiredOrClosed,
	isImmediateShelfLife,
	reconcileStockWithBatches,
	removeStockBatch,
	roundStockQty,
	trimStockBatches,
	type CreateItemInput,
	type Item,
	type ItemStockBatch,
	type ItemType,
	type UpdateItemInput
} from '../domain/item.entity';
import type { IItemRepository } from '../domain/item.repository';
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
}

export interface DiscardStockServiceResult {
	item: Item;
	loss: StockLoss | null;
	skipped: boolean;
}

export class ItemService {
	constructor(
		private readonly itemRepo: IItemRepository,
		private readonly stockLossRepo?: IStockLossRepository,
		private readonly resolvePreparedUnitCost?: PreparedUnitCostResolver
	) {}

	async listItems(
		businessId: string,
		filter?: { type?: ItemType; search?: string }
	): Promise<Item[]> {
		return this.itemRepo.findAllByBusiness(businessId, filter);
	}

	async getItemById(id: string, businessId: string): Promise<Item | null> {
		return this.itemRepo.findById(id, businessId);
	}

	async createItem(input: CreateItemInput): Promise<Item> {
		if (!input.name.trim()) {
			throw new Error('El nombre del ítem es obligatorio.');
		}

		let normalizedCode = (input.code ?? '').trim().toUpperCase();
		if (!normalizedCode) {
			const existingItems = await this.itemRepo.findAllByBusiness(input.businessId);
			normalizedCode = generateNextItemCode(
				input.type,
				existingItems.map((i) => i.code)
			);
		} else {
			const existing = await this.itemRepo.findByCode(normalizedCode, input.businessId);
			if (existing) {
				throw new Error(`Ya existe un ítem con el código "${normalizedCode}" en este negocio.`);
			}
		}

		const isImmediate =
			input.type === 'prepared' && isImmediateShelfLife({ recipeConfig: input.recipeConfig });

		return this.itemRepo.create({
			...input,
			code: normalizedCode,
			currentStock: isImmediate ? 0 : roundStockQty(Math.max(0, input.currentStock ?? 0)),
			minStock: isImmediate ? 0 : Math.max(0, input.minStock ?? 0)
		});
	}

	async updateItem(id: string, businessId: string, input: UpdateItemInput): Promise<Item> {
		const existing = await this.itemRepo.findById(id, businessId);
		if (!existing) {
			throw new Error('Ítem no encontrado en este negocio.');
		}
		if (input.code) {
			const normalizedCode = input.code.trim().toUpperCase();
			const duplicate = await this.itemRepo.findByCode(normalizedCode, businessId);
			if (duplicate && duplicate.id !== id) {
				throw new Error(`Ya existe otro ítem con el código "${normalizedCode}".`);
			}
		}
		const updated = await this.itemRepo.update(id, businessId, input);
		if (!updated) {
			throw new Error('No se pudo actualizar el ítem.');
		}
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
		}
	): Promise<{ item: Item; addedBatch: ItemStockBatch }> {
		return runInTransaction(async () => {
			const [existing] = await this.itemRepo.findByIdsForUpdate([id], businessId);
			if (!existing) {
				throw new Error('Ítem no encontrado en este negocio.');
			}
			if (!intake.quantity || intake.quantity <= 0) {
				throw new Error('La cantidad ingresada debe ser mayor a 0.');
			}
			if (isImmediateShelfLife(existing)) {
				throw new Error(
					`La elaboración "${existing.name}" es de uso inmediato (sin stock físico) y no admite cargas manuales de stock.`
				);
			}

			const now = new Date();

			if (existing.type === 'prepared') {
				const qty = Math.max(0.0001, Math.round(intake.quantity * 10000) / 10000);
				const computedExpiresAt =
					intake.expiresAt ??
					computeBatchExpiresAt(
						getShelfLifePolicy(existing),
						getShelfLifeValue(existing),
						now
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
				intake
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
	}

	async consumeStock(
		id: string,
		businessId: string,
		quantityToConsume: number
	): Promise<{ item: Item; consumedCost: number }> {
		return runInTransaction(async () => {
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
	}

	async deleteStockBatch(
		id: string,
		businessId: string,
		batchId: string
	): Promise<{ item: Item; removedBatch: ItemStockBatch }> {
		return runInTransaction(async () => {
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
	}

	async deleteItem(id: string, businessId: string): Promise<void> {
		const ok = await this.itemRepo.delete(id, businessId);
		if (!ok) {
			throw new Error('No se pudo eliminar el ítem.');
		}
	}

	async discardStock(input: DiscardStockServiceInput): Promise<DiscardStockServiceResult> {
		if (!this.stockLossRepo) {
			throw new Error('StockLossRepository no configurado en ItemService.');
		}
		if (!Number.isFinite(input.quantity) || input.quantity <= 0) {
			throw new StockDiscardValidationError('La cantidad a descartar debe ser mayor a 0.');
		}

		const stockLossRepo = this.stockLossRepo;

		return runInTransaction(async () => {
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
			if (existing.type === 'raw_material') {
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
			}

			const discardResult = applyBatchDiscard({
				batches: currentBatches,
				currentStock: existing.currentStock,
				quantity: qty,
				batchId: targetBatchId,
				reason: input.reason,
				fallbackUnitCost,
				itemType: existing.type,
				referenceCost: existing.referenceCost,
				purchaseQuantity: existing.purchaseQuantity,
				now
			});

			const resolvedBatchId =
				targetBatchId ??
				(discardResult.allocations.length === 1 ? discardResult.allocations[0].batchId : null);

			const lossInput: CreateStockLossInput = {
				businessId: input.businessId,
				itemId: existing.id,
				itemCodeSnapshot: existing.code,
				itemNameSnapshot: existing.name,
				itemTypeSnapshot: existing.type,
				baseUnitSnapshot: existing.baseUnit,
				batchId: resolvedBatchId,
				batchAllocations: discardResult.allocations,
				quantity: discardResult.discardedQuantity,
				unitCost: discardResult.weightedUnitCost,
				totalLossCost: discardResult.totalLossCost,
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
				...(existing.type === 'raw_material'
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
