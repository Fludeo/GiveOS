import type { CreateItemInput, Item, ReplenishmentMode, UpdateItemInput } from './item.entity';

export interface IItemRepository {
	findAllByBusiness(
		businessId: string,
		filter?: { replenishmentMode?: ReplenishmentMode; search?: string }
	): Promise<Item[]>;
	findById(id: string, businessId: string): Promise<Item | null>;
	findByIdsForUpdate(ids: string[], businessId: string): Promise<Item[]>;
	findByCode(code: string, businessId: string): Promise<Item | null>;
	create(input: CreateItemInput): Promise<Item>;
	update(id: string, businessId: string, input: UpdateItemInput): Promise<Item | null>;
	delete(id: string, businessId: string): Promise<boolean>;
}
