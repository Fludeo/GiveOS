import { and, asc, eq, inArray } from 'drizzle-orm';
import { getActiveDb, type AppDb } from '#lib/server/db/index';
import * as schema from '#lib/server/db/schema';
import {
	calculateRecipeOperationalSummary,
	isRecipeDivisible,
	type CreateItemInput,
	type Item,
	type ReplenishmentMode,
	type UpdateItemInput
} from '../domain/item.entity';
import type { IItemRepository } from '../domain/item.repository';

export class DrizzleItemRepository implements IItemRepository {
	constructor(private readonly rootDb: AppDb) {}

	private get db(): AppDb {
		return getActiveDb(this.rootDb);
	}

	private mapRow(row: typeof schema.items.$inferSelect): Item {
		const opSummary = calculateRecipeOperationalSummary(
			row.recipeConfig,
			0,
			0,
			Boolean(row.recipeConfig?.isScalable),
			row.yieldQuantity
		);
		return {
			...row,
			prepTimeMinutes: opSummary.activeMinutes,
			passiveTimeMinutes: opSummary.passiveMinutes,
			isPrepTimeScalable: isRecipeDivisible(row)
		};
	}

	async findAllByBusiness(
		businessId: string,
		filter?: { replenishmentMode?: ReplenishmentMode; search?: string }
	): Promise<Item[]> {
		const rows = await this.db
			.select()
			.from(schema.items)
			.where(eq(schema.items.businessId, businessId))
			.orderBy(asc(schema.items.replenishmentMode), asc(schema.items.code));

		return rows
			.filter((row) => {
				if (filter?.replenishmentMode && row.replenishmentMode !== filter.replenishmentMode) {
					return false;
				}
				if (filter?.search) {
					const q = filter.search.toLowerCase().trim();
					if (
						!row.name.toLowerCase().includes(q) &&
						!row.code.toLowerCase().includes(q)
					) {
						return false;
					}
				}
				return true;
			})
			.map((row) => this.mapRow(row));
	}

	async findById(id: string, businessId: string): Promise<Item | null> {
		const [row] = await this.db
			.select()
			.from(schema.items)
			.where(and(eq(schema.items.id, id), eq(schema.items.businessId, businessId)))
			.limit(1);
		return row ? this.mapRow(row) : null;
	}

	async findByIdsForUpdate(ids: string[], businessId: string): Promise<Item[]> {
		const uniqueSortedIds = Array.from(new Set(ids.filter(Boolean))).sort();
		if (uniqueSortedIds.length === 0) return [];

		const rows = await this.db
			.select()
			.from(schema.items)
			.where(
				and(eq(schema.items.businessId, businessId), inArray(schema.items.id, uniqueSortedIds))
			)
			.orderBy(asc(schema.items.id))
			.for('update');

		return rows.map((row) => this.mapRow(row));
	}

	async findByCode(code: string, businessId: string): Promise<Item | null> {
		const [row] = await this.db
			.select()
			.from(schema.items)
			.where(and(eq(schema.items.code, code), eq(schema.items.businessId, businessId)))
			.limit(1);
		return row ? this.mapRow(row) : null;
	}

	async create(input: CreateItemInput & { code: string }): Promise<Item> {
		const [created] = await this.db
			.insert(schema.items)
			.values({
				businessId: input.businessId,
				code: input.code.trim().toUpperCase(),
				name: input.name.trim(),
				replenishmentMode: input.replenishmentMode ?? 'buy',
				baseUnit: input.baseUnit,
				referenceCost: input.referenceCost,
				purchaseQuantity: input.purchaseQuantity > 0 ? input.purchaseQuantity : 1,
				yieldQuantity: input.yieldQuantity && input.yieldQuantity > 0 ? input.yieldQuantity : 1,
				currentStock: input.currentStock ?? 0,
				minStock: input.minStock ?? 0,
				batches: input.batches ?? [],
				recipeConfig: input.recipeConfig ?? null,
				notes: input.notes?.trim() || null
			})
			.returning();

		return this.mapRow(created);
	}

	async update(id: string, businessId: string, input: UpdateItemInput): Promise<Item | null> {
		const updateData: Partial<typeof schema.items.$inferInsert> = {};
		if (input.code !== undefined) updateData.code = input.code.trim().toUpperCase();
		if (input.name !== undefined) updateData.name = input.name.trim();
		if (input.replenishmentMode !== undefined) {
			updateData.replenishmentMode = input.replenishmentMode;
		}
		if (input.baseUnit !== undefined) updateData.baseUnit = input.baseUnit;
		if (input.referenceCost !== undefined) updateData.referenceCost = input.referenceCost;
		if (input.purchaseQuantity !== undefined) {
			updateData.purchaseQuantity = input.purchaseQuantity > 0 ? input.purchaseQuantity : 1;
		}
		if (input.yieldQuantity !== undefined) {
			updateData.yieldQuantity = input.yieldQuantity > 0 ? input.yieldQuantity : 1;
		}
		if (input.recipeConfig !== undefined) {
			updateData.recipeConfig = input.recipeConfig;
		}
		if (input.currentStock !== undefined) {
			updateData.currentStock = input.currentStock >= 0 ? input.currentStock : 0;
		}
		if (input.minStock !== undefined) {
			updateData.minStock = input.minStock >= 0 ? input.minStock : 0;
		}
		if (input.batches !== undefined) {
			updateData.batches = input.batches;
		}
		if (input.notes !== undefined) updateData.notes = input.notes?.trim() || null;

		const [updated] = await this.db
			.update(schema.items)
			.set(updateData)
			.where(and(eq(schema.items.id, id), eq(schema.items.businessId, businessId)))
			.returning();

		return updated ? this.mapRow(updated) : null;
	}

	async delete(id: string, businessId: string): Promise<boolean> {
		const deleted = await this.db
			.delete(schema.items)
			.where(and(eq(schema.items.id, id), eq(schema.items.businessId, businessId)))
			.returning();

		return deleted.length > 0;
	}
}
