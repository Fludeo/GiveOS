import { describe, expect, it, vi } from 'vitest';
import type { IItemRepository } from '#lib/features/items/domain/item.repository';
import type { SalesProduct } from '../domain/order.entity';
import type { IOrderRepository } from '../domain/order.repository';
import { SalesCatalogService } from './sales-catalog.service';

function makeSalesProduct(overrides: Partial<SalesProduct> = {}): SalesProduct {
	const now = new Date();
	return {
		id: 'prod-1',
		businessId: 'biz-1',
		code: 'PV-001',
		name: 'Torta Chocolate',
		description: null,
		salePrice: 12000,
		directCost: null,
		directStock: null,
		pricingTiers: [],
		isActive: true,
		isShortcut: false,
		createdAt: now,
		...overrides
	};
}

function createMocks() {
	const orderRepo = {
		findSalesProductsByBusiness: vi.fn(async () => [] as SalesProduct[]),
		findSalesProductItemsByProductIds: vi.fn(async () => []),
		findSalesProductByCode: vi.fn(async () => null as SalesProduct | null),
		findSalesProductById: vi.fn(async () => null as SalesProduct | null),
		createSalesProduct: vi.fn(async (input: any) =>
			makeSalesProduct({
				code: input.code,
				name: input.name,
				salePrice: input.salePrice,
				directCost: input.directCost,
				directStock: input.directStock,
				pricingTiers: input.pricingTiers ?? []
			})
		),
		updateSalesProduct: vi.fn(async (_id: string, _biz: string, patch: any) =>
			makeSalesProduct(patch)
		),
		deleteSalesProduct: vi.fn(async () => true)
	} as unknown as IOrderRepository;

	const itemRepo = {
		findAllByBusiness: vi.fn(async () => []),
		findById: vi.fn(async () => null)
	} as unknown as IItemRepository;

	const recipeService = {
		getAllRecipeSummaries: vi.fn(async () => ({}))
	};

	return { orderRepo, itemRepo, recipeService };
}

describe('SalesCatalogService', () => {
	it('normalizes and sorts pricing tiers while filtering invalid entries', () => {
		const { orderRepo, itemRepo, recipeService } = createMocks();
		const service = new SalesCatalogService(orderRepo, itemRepo, recipeService);

		const normalized = service.normalizePricingTiers([
			{ minQuantity: 1, type: 'percentage', value: 10 }, // ignored (minQuantity <= 1)
			{ minQuantity: 10, type: 'fixed_price', value: 900 },
			{ minQuantity: 4, type: 'percentage', value: 15 },
			{ minQuantity: 6, type: 'percentage', value: 0 } // ignored (value <= 0)
		]);

		expect(normalized).toEqual([
			{ minQuantity: 4, type: 'percentage', value: 15 },
			{ minQuantity: 10, type: 'fixed_price', value: 900 }
		]);
	});

	it('rejects empty product names and duplicate codes on create', async () => {
		const { orderRepo, itemRepo, recipeService } = createMocks();
		const service = new SalesCatalogService(orderRepo, itemRepo, recipeService);

		await expect(
			service.createSalesProduct({
				businessId: 'biz-1',
				name: '   ',
				salePrice: 1000,
				components: []
			})
		).rejects.toThrow('El nombre comercial del producto es obligatorio.');

		vi.mocked(orderRepo.findSalesProductByCode).mockResolvedValueOnce(
			makeSalesProduct({ code: 'CHOCO' })
		);

		await expect(
			service.createSalesProduct({
				businessId: 'biz-1',
				code: 'choco',
				name: 'Torta Choco',
				salePrice: 1000,
				components: []
			})
		).rejects.toThrow('Ya existe un producto de venta con el código "CHOCO".');
	});

	it('soft-archives the product when deletion hits a foreign key violation (23503)', async () => {
		const { orderRepo, itemRepo, recipeService } = createMocks();
		const fkError = Object.assign(new Error('violates foreign key constraint "order_items_fk"'), {
			code: '23503'
		});
		vi.mocked(orderRepo.deleteSalesProduct).mockRejectedValueOnce(fkError);

		const service = new SalesCatalogService(orderRepo, itemRepo, recipeService);
		const result = await service.deleteSalesProduct('prod-1', 'biz-1');

		expect(result).toEqual({ archived: true });
		expect(orderRepo.updateSalesProduct).toHaveBeenCalledWith('prod-1', 'biz-1', {
			isActive: false,
			isShortcut: false
		});
	});
});
