import { v7 as uuidv7 } from 'uuid';
import { runInTransaction } from '#lib/server/db/index';
import {
	applyStockConsumption,
	applyStockIntake,
	computeBatchExpiresAt,
	generateNextItemCode,
	getShelfLifePolicy,
	getShelfLifeValue,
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

export class ItemService {
	constructor(private readonly itemRepo: IItemRepository) {}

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
}
