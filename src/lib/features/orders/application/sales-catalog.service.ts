import {
	getDirectUnitCost,
	roundStockQty,
	type Item
} from '#lib/features/items/domain/item.entity';
import type { IItemRepository } from '#lib/features/items/domain/item.repository';
import type { RecipeService } from '#lib/features/recipes/application/recipe.service';
import {
	generateNextSalesProductCode,
	type CreateSalesProductInput,
	type PriceTier,
	type SalesProduct,
	type SalesProductComponentInput,
	type SalesProductComponentWithItem,
	type SalesProductWithItems,
	type UpdateSalesProductInput
} from '../domain/order.entity';
import {
	normalizeProductOptionGroups,
	type ProductOptionGroup
} from '../domain/product-options.entity';
import type { IOrderRepository } from '../domain/order.repository';

export class SalesCatalogService {
	constructor(
		private readonly orderRepo: IOrderRepository,
		private readonly itemRepo: IItemRepository,
		private readonly recipeService: Pick<RecipeService, 'getAllRecipeSummaries'>
	) {}

	async listSalesProducts(businessId: string): Promise<SalesProductWithItems[]> {
		const [products, items, recipeSummaries] = await Promise.all([
			this.orderRepo.findSalesProductsByBusiness(businessId),
			this.itemRepo.findAllByBusiness(businessId),
			this.recipeService.getAllRecipeSummaries(businessId)
		]);

		const productIds = products.map((p) => p.id);
		const allProductItems = await this.orderRepo.findSalesProductItemsByProductIds(productIds);

		const itemsById = new Map<string, Item>(items.map((i) => [i.id, i]));
		const productItemsByProductId = new Map<string, typeof allProductItems>();

		for (const row of allProductItems) {
			const list = productItemsByProductId.get(row.salesProductId) ?? [];
			list.push(row);
			productItemsByProductId.set(row.salesProductId, list);
		}

		return products.map((prod) => {
			const rows = productItemsByProductId.get(prod.id) ?? [];
			let estimatedRecipeCost = 0;

			const components: SalesProductComponentWithItem[] = rows.map((row) => {
				const item = itemsById.get(row.itemId) ?? null;
				const unitCost = item
					? (recipeSummaries[item.id]?.estimatedUnitCost ?? getDirectUnitCost(item))
					: 0;
				const lineRecipeCost = unitCost * row.quantity;
				estimatedRecipeCost += lineRecipeCost;
				return {
					...row,
					item,
					lineRecipeCost
				};
			});

			const totalQty = components.reduce((acc, c) => acc + c.quantity, 0);

			if (
				components.length === 0 &&
				typeof prod.directCost === 'number' &&
				Number.isFinite(prod.directCost)
			) {
				estimatedRecipeCost = Math.max(0, prod.directCost);
			}

			let parsedTiers: PriceTier[] = [];
			if (Array.isArray(prod.pricingTiers)) {
				parsedTiers = prod.pricingTiers;
			} else if (typeof prod.pricingTiers === 'string') {
				try {
					parsedTiers = JSON.parse(prod.pricingTiers);
				} catch {
					parsedTiers = [];
				}
			}

			const optionGroups: ProductOptionGroup[] = normalizeProductOptionGroups(prod.optionGroups);

			return {
				...prod,
				pricingTiers: parsedTiers,
				optionGroups,
				components,
				estimatedRecipeCost,
				isCombo:
					components.length > 1 ||
					(components.length === 1 && components[0].item?.baseUnit === 'unit' && totalQty > 1)
			};
		});
	}

	private async validateAndNormalizeComponents(
		businessId: string,
		components: SalesProductComponentInput[]
	): Promise<SalesProductComponentInput[]> {
		if (!components || components.length === 0) {
			return [];
		}

		const mergedMap = new Map<string, number>();

		for (const comp of components) {
			const itemId = comp.itemId?.trim();
			const qty = Number(comp.quantity);
			if (!itemId) {
				throw new Error('Todos los componentes del producto deben tener un ítem seleccionado.');
			}
			if (!Number.isFinite(qty) || qty <= 0) {
				throw new Error('La cantidad de cada Producto Final debe ser mayor a 0.');
			}

			const linkedItem = await this.itemRepo.findById(itemId, businessId);
			if (!linkedItem) {
				throw new Error('Uno de los ítems seleccionados no existe en el inventario.');
			}
			mergedMap.set(itemId, Number(((mergedMap.get(itemId) ?? 0) + qty).toFixed(4)));
		}

		return Array.from(mergedMap.entries()).map(([itemId, quantity]) => ({
			itemId,
			quantity
		}));
	}

	normalizePricingTiers(tiers?: PriceTier[]): PriceTier[] {
		if (!tiers || !Array.isArray(tiers)) return [];
		return tiers
			.filter((t) => Number(t.minQuantity) > 1 && Number(t.value) > 0)
			.map((t) => ({
				minQuantity: Number(t.minQuantity),
				type: t.type === 'fixed_price' ? ('fixed_price' as const) : ('percentage' as const),
				value: Number(t.value)
			}))
			.sort((a, b) => a.minQuantity - b.minQuantity);
	}

	async createSalesProduct(input: CreateSalesProductInput): Promise<SalesProduct> {
		if (!input.name.trim()) {
			throw new Error('El nombre comercial del producto es obligatorio.');
		}

		const normalizedComponents = await this.validateAndNormalizeComponents(
			input.businessId,
			input.components
		);

		let normalizedCode = (input.code ?? '').trim().toUpperCase();
		if (!normalizedCode) {
			const existing = await this.orderRepo.findSalesProductsByBusiness(input.businessId);
			normalizedCode = generateNextSalesProductCode(existing.map((p) => p.code));
		} else {
			const duplicate = await this.orderRepo.findSalesProductByCode(
				normalizedCode,
				input.businessId
			);
			if (duplicate) {
				throw new Error(
					`Ya existe un producto de venta con el código "${normalizedCode}".`
				);
			}
		}

		const normalizedDirectStock =
			normalizedComponents.length > 0
				? null
				: typeof input.directStock === 'number' && Number.isFinite(input.directStock)
					? Math.max(0, roundStockQty(input.directStock))
					: null;

		const normalizedDirectCost =
			normalizedComponents.length > 0
				? null
				: typeof input.directCost === 'number' && Number.isFinite(input.directCost)
					? Math.max(0, Number(input.directCost.toFixed(2)))
					: null;

		return this.orderRepo.createSalesProduct({
			...input,
			code: normalizedCode,
			directStock: normalizedDirectStock,
			directCost: normalizedDirectCost,
			components: normalizedComponents,
			pricingTiers: this.normalizePricingTiers(input.pricingTiers),
			optionGroups: normalizeProductOptionGroups(input.optionGroups)
		});
	}

	async updateSalesProduct(
		id: string,
		businessId: string,
		input: UpdateSalesProductInput
	): Promise<SalesProduct> {
		const existing = await this.orderRepo.findSalesProductById(id, businessId);
		if (!existing) {
			throw new Error('Producto de venta no encontrado.');
		}

		let normalizedComponents: SalesProductComponentInput[] | undefined = undefined;
		if (input.components !== undefined) {
			normalizedComponents = await this.validateAndNormalizeComponents(
				businessId,
				input.components
			);
		}

		const effectiveComponentsCount =
			normalizedComponents !== undefined
				? normalizedComponents.length
				: (await this.orderRepo.findSalesProductItemsByProductIds([id])).length;

		let normalizedDirectStock: number | null | undefined = undefined;
		if (effectiveComponentsCount > 0) {
			normalizedDirectStock = null;
		} else if (input.directStock !== undefined) {
			normalizedDirectStock =
				typeof input.directStock === 'number' && Number.isFinite(input.directStock)
					? Math.max(0, roundStockQty(input.directStock))
					: null;
		}

		let normalizedDirectCost: number | null | undefined = undefined;
		if (effectiveComponentsCount > 0) {
			normalizedDirectCost = null;
		} else if (input.directCost !== undefined) {
			normalizedDirectCost =
				typeof input.directCost === 'number' && Number.isFinite(input.directCost)
					? Math.max(0, Number(input.directCost.toFixed(2)))
					: null;
		}

		const updated = await this.orderRepo.updateSalesProduct(id, businessId, {
			...input,
			...(normalizedDirectStock !== undefined ? { directStock: normalizedDirectStock } : {}),
			...(normalizedDirectCost !== undefined ? { directCost: normalizedDirectCost } : {}),
			components: normalizedComponents,
			pricingTiers:
				input.pricingTiers !== undefined ? this.normalizePricingTiers(input.pricingTiers) : undefined,
			optionGroups:
				input.optionGroups !== undefined
					? normalizeProductOptionGroups(input.optionGroups)
					: undefined
		});
		if (!updated) {
			throw new Error('No se pudo actualizar el producto de venta.');
		}
		return updated;
	}

	async deleteSalesProduct(id: string, businessId: string): Promise<{ archived: boolean }> {
		try {
			const ok = await this.orderRepo.deleteSalesProduct(id, businessId);
			if (!ok) {
				throw new Error('No se pudo eliminar el producto de venta.');
			}
			return { archived: false };
		} catch (err: any) {
			const code = err?.code ?? err?.cause?.code;
			const msg = String(err?.message ?? '');
			const isFkViolation =
				code === '23503' ||
				msg.includes('foreign key') ||
				msg.includes('order_items') ||
				msg.includes('Failed query: delete from "sales_products"');

			if (isFkViolation) {
				const archived = await this.orderRepo.updateSalesProduct(id, businessId, {
					isActive: false,
					isShortcut: false
				});
				if (archived) return { archived: true };
			}
			throw err;
		}
	}

	async toggleSalesProductShortcut(id: string, businessId: string): Promise<SalesProduct> {
		const existing = await this.orderRepo.findSalesProductById(id, businessId);
		if (!existing) {
			throw new Error('Producto de venta no encontrado.');
		}
		const updated = await this.orderRepo.updateSalesProduct(id, businessId, {
			isShortcut: !existing.isShortcut
		});
		if (!updated) {
			throw new Error('No se pudo actualizar el atajo del producto.');
		}
		return updated;
	}
}
