import { runInTransaction } from '#lib/server/db/index';
import type { DomainEventBus, TransactionRunner } from '#lib/shared/kernel';
import {
	applyStockConsumption,
	applyStockRestoration,
	computeBatchExpiresAt,
	convertQuantity,
	getActiveUsableStock,
	getDirectUnitCost,
	getShelfLifePolicy,
	getShelfLifeValue,
	getUsableStockAtDate,
	isBatchExpiredOrClosed,
	isImmediateShelfLife,
	isRecipeDivisible,
	reconcileStockWithBatches,
	roundStockQty,
	type Item,
	type ItemStockBatch
} from '#lib/features/items/domain/item.entity';
import type { IItemRepository } from '#lib/features/items/domain/item.repository';
import type { IStockLossRepository } from '#lib/features/items/domain/stock-loss.repository';
import {
	invalidateBusinessExpiryCache,
	type ReconcileExpiredStockFn
} from '#lib/features/items/application/item.service';
import type { IBusinessRepository } from '#lib/features/businesses/domain/business.repository';
import type { RecipeService } from '#lib/features/recipes/application/recipe.service';
import {
	simulateMultiLevelProduction,
	type RecipeLine
} from '#lib/features/recipes/domain/recipe.entity';
import {
	computeOrderStatusFromItems,
	computePaymentStatus,
	DEFAULT_BUSINESS_TIMEZONE,
	doesOrderMatchHorizon,
	generateNextOrderNumber,
	generateNextSalesProductCode,
	getProductAvailableStock,
	hasDirectStockTracking,
	hasProductStockTracking,
	type ForecastHorizon,
	type PriceTier,
	type CreateOrderInput,
	type CreateSalesProductInput,
	type OrderStatus,
	type OrderWithItems,
	type PaymentStatus,
	type PreorderForecastLine,
	type PreorderForecastSummary,
	type PreorderRawMaterialLine,
	type ProductAvailabilityInfo,
	type RawMaterialAtpInfo,
	type SalesProduct,
	type SalesProductComponentInput,
	type SalesProductComponentWithItem,
	type SalesProductWithItems,
	type UpdateSalesProductInput
} from '../domain/order.entity';
import type { IOrderRepository } from '../domain/order.repository';

export class OrderService {
	private readonly txRunner: TransactionRunner;
	private readonly eventBus?: DomainEventBus;

	constructor(
		private readonly orderRepo: IOrderRepository,
		private readonly itemRepo: IItemRepository,
		private readonly recipeService: RecipeService,
		private readonly stockLossRepo?: IStockLossRepository,
		private readonly businessRepo?: IBusinessRepository,
		private readonly reconcileExpiredStock?: ReconcileExpiredStockFn,
		options?: {
			runInTransaction?: TransactionRunner;
			eventBus?: DomainEventBus;
		}
	) {
		this.txRunner = options?.runInTransaction ?? runInTransaction;
		this.eventBus = options?.eventBus;
	}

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

			return {
				...prod,
				pricingTiers: parsedTiers,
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
			// Permite vincular cualquier ítem de inventario (Insumo o Elaboración)
			mergedMap.set(itemId, Number(((mergedMap.get(itemId) ?? 0) + qty).toFixed(4)));
		}

		return Array.from(mergedMap.entries()).map(([itemId, quantity]) => ({
			itemId,
			quantity
		}));
	}

	private normalizePricingTiers(tiers?: PriceTier[]): PriceTier[] {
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
			pricingTiers: this.normalizePricingTiers(input.pricingTiers)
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
			pricingTiers: input.pricingTiers !== undefined ? this.normalizePricingTiers(input.pricingTiers) : undefined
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
				// Si el producto ya tiene órdenes históricas asociadas, lo desactivamos (soft-delete)
				// para quitarlo del catálogo activo sin romper el historial de pedidos.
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

	async listOrders(businessId: string): Promise<OrderWithItems[]> {
		return this.orderRepo.findOrdersByBusiness(businessId);
	}

	private computeStockConsumptionFifoCost(
		item: Item,
		prevBatches: ItemStockBatch[],
		qtyConsumed: number,
		batchedConsumedCost: number,
		now: Date
	): number {
		if (qtyConsumed <= 0) return 0;
		if (prevBatches.length === 0) {
			return qtyConsumed * getDirectUnitCost(item);
		}
		const activeBatchedRem = prevBatches
			.filter((b) => b.remainingQuantity > 0 && !isBatchExpiredOrClosed(b, now))
			.reduce((sum, b) => sum + b.remainingQuantity, 0);
		const batchedTaken = Math.min(qtyConsumed, activeBatchedRem);
		const unbatchedTaken = Math.max(0, qtyConsumed - batchedTaken);
		return batchedConsumedCost + unbatchedTaken * getDirectUnitCost(item);
	}

	private buildLinesByParentMap(allRecipeLines: RecipeLine[]): Map<string, RecipeLine[]> {
		const linesByParent = new Map<string, RecipeLine[]>();
		for (const rl of allRecipeLines) {
			const list = linesByParent.get(rl.parentItemId) ?? [];
			list.push(rl);
			linesByParent.set(rl.parentItemId, list);
		}
		return linesByParent;
	}

	/**
	 * Simula la entrega inmediata (mostrador + producción JIT en el acto) de un conjunto de líneas de venta,
	 * consumiendo primero stock físico vigente (no vencido, salvo 'immediate') y luego auto-produciendo
	 * los elaborados faltantes contra un pool compartido de stock en memoria.
	 */
	private simulateImmediateLinesFulfillment(
		lines: Array<{ product: SalesProductWithItems; quantity: number }>,
		itemsById: Map<string, Item>,
		linesByParent: Map<string, RecipeLine[]>,
		now: Date
	): {
		canFulfill: boolean;
		error: string | null;
		rawConsumedMap: Map<string, number>;
	} {
		const workingStock = new Map<string, number>();
		for (const [id, it] of itemsById.entries()) {
			workingStock.set(id, isImmediateShelfLife(it) ? 0 : getActiveUsableStock(it, now));
		}

		const rawConsumedMap = new Map<string, number>();
		const workingDirectStock = new Map<string, number>();

		const buildVirtualItemsById = (): Map<string, Item> => {
			const map = new Map<string, Item>();
			for (const [id, it] of itemsById.entries()) {
				map.set(id, {
					...it,
					currentStock: workingStock.get(id) ?? 0,
					batches: []
				});
			}
			return map;
		};

		for (const { product, quantity } of lines) {
			if (!hasProductStockTracking(product) || quantity <= 0) continue;

			if (product.components.length === 0 && hasDirectStockTracking(product)) {
				const availDirect = workingDirectStock.has(product.id)
					? workingDirectStock.get(product.id)!
					: Math.max(0, roundStockQty(product.directStock ?? 0));
				if (quantity > availDirect + 1e-9) {
					return {
						canFulfill: false,
						error: `Stock insuficiente para venta inmediata de "${product.name}". Disponible: ${availDirect} u, solicitado: ${quantity} u.`,
						rawConsumedMap
					};
				}
				workingDirectStock.set(product.id, roundStockQty(Math.max(0, availDirect - quantity)));
				continue;
			}

			for (const comp of product.components) {
				if (comp.quantity <= 0) continue;
				const targetItem = itemsById.get(comp.itemId);
				if (!targetItem) {
					return {
						canFulfill: false,
						error: `Uno de los componentes de "${product.name}" no existe en el inventario.`,
						rawConsumedMap
					};
				}

				const totalItemQty = roundStockQty(quantity * comp.quantity);
				if (totalItemQty <= 0) continue;

				const isImmediate = targetItem.type === 'prepared' && isImmediateShelfLife(targetItem);
				const availStock = isImmediate ? 0 : Math.max(0, workingStock.get(targetItem.id) ?? 0);
				const fromStockQty = Math.min(availStock, totalItemQty);

				if (fromStockQty > 0) {
					workingStock.set(targetItem.id, roundStockQty(Math.max(0, availStock - fromStockQty)));
					if (targetItem.type === 'raw_material') {
						rawConsumedMap.set(
							targetItem.id,
							roundStockQty((rawConsumedMap.get(targetItem.id) ?? 0) + fromStockQty)
						);
					}
				}

				const toProduceQty = roundStockQty(totalItemQty - fromStockQty);
				if (toProduceQty <= 0) continue;

				if (targetItem.type !== 'prepared') {
					return {
						canFulfill: false,
						error: `Stock insuficiente de "${targetItem.name}" para venta inmediata de "${product.name}". Disponible: ${availStock} ${targetItem.baseUnit}, solicitado: ${totalItemQty} ${targetItem.baseUnit}.`,
						rawConsumedMap
					};
				}

				const compRecipeLines = linesByParent.get(targetItem.id) ?? [];
				if (compRecipeLines.length === 0) {
					const availShelf = getProductAvailableStock(product, now);
					return {
						canFulfill: false,
						error: `Stock insuficiente para venta de "${product.name}". Disponible en mostrador: ${availShelf} u, solicitado: ${quantity} u, y "${targetItem.name}" no tiene receta configurada para producirse al momento.`,
						rawConsumedMap
					};
				}

				const divisible = isRecipeDivisible(targetItem);
				const targetYield = targetItem.yieldQuantity > 0 ? targetItem.yieldQuantity : 1;
				const batchQtyToProduce = divisible
					? toProduceQty
					: Number((Math.ceil((toProduceQty - 1e-9) / targetYield) * targetYield).toFixed(4));
				const surplusQty = roundStockQty(Math.max(0, batchQtyToProduce - toProduceQty));

				const sim = simulateMultiLevelProduction({
					rootItemId: targetItem.id,
					producedQty: batchQtyToProduce,
					itemsById: buildVirtualItemsById(),
					linesByParent,
					now
				});

				for (const raw of sim.rawMaterials) {
					rawConsumedMap.set(
						raw.item.id,
						roundStockQty((rawConsumedMap.get(raw.item.id) ?? 0) + raw.requiredQty)
					);
				}

				if (!sim.canProduce) {
					return {
						canFulfill: false,
						error: `Stock insuficiente para venta inmediata de "${product.name}": ${sim.blockingErrors.join(' ')}`,
						rawConsumedMap
					};
				}

				for (const sub of sim.subAssemblies) {
					workingStock.set(sub.item.id, sub.projectedFinalStock);
				}
				for (const raw of sim.rawMaterials) {
					workingStock.set(raw.item.id, raw.projectedFinalStock);
				}
				if (!isImmediate && surplusQty > 0) {
					workingStock.set(
						targetItem.id,
						roundStockQty((workingStock.get(targetItem.id) ?? 0) + surplusQty)
					);
				}
			}
		}

		return { canFulfill: true, error: null, rawConsumedMap };
	}

	async createOrder(input: CreateOrderInput): Promise<OrderWithItems> {
		if (!input.lines || input.lines.length === 0) {
			throw new Error('La orden debe contener al menos un producto.');
		}

		await this.reconcileExpiredStock?.(input.businessId);

		const created = await this.txRunner(async () => {
		const [existingOrders, salesProducts, allItems, allRecipeLines] = await Promise.all([
			this.orderRepo.findOrdersByBusiness(input.businessId),
			this.listSalesProducts(input.businessId),
			this.itemRepo.findAllByBusiness(input.businessId),
			this.recipeService.getAllRecipeLines(input.businessId)
		]);

		const productsById = new Map(salesProducts.map((p) => [p.id, p]));
		const itemsById = new Map(allItems.map((i) => [i.id, i]));
		const linesByParent = this.buildLinesByParentMap(allRecipeLines);

		const orderNumber = generateNextOrderNumber(existingOrders.map((o) => o.orderNumber));

		const preparedLines: Array<{
			salesProductId: string;
			productName: string;
			quantity: number;
			unitPrice: number;
			unitCost: number;
			fulfillmentType: 'immediate' | 'preorder';
			status: 'delivered' | 'pending_delivery';
			deliveryDate: Date | null;
			notes: string | null;
		}> = [];

		let totalAmount = 0;
		const now = new Date();
		const immediateLinesToValidate: Array<{ product: SalesProductWithItems; quantity: number }> = [];
		const fallbackOrderDeliveryDate =
			input.deliveryDate && Number.isFinite(new Date(input.deliveryDate).getTime())
				? new Date(input.deliveryDate)
				: null;

		for (const line of input.lines) {
			if (line.quantity <= 0) {
				throw new Error('La cantidad de cada producto en la orden debe ser mayor a 0.');
			}
			const salesProduct = productsById.get(line.salesProductId);
			if (!salesProduct) {
				throw new Error('Uno de los productos seleccionados no existe en el catálogo de venta.');
			}

			const unitPrice =
				line.unitPrice !== undefined && Number.isFinite(line.unitPrice) && line.unitPrice >= 0
					? line.unitPrice
					: salesProduct.salePrice;

			const unitCost = Number((salesProduct.estimatedRecipeCost ?? 0).toFixed(2));

			const fulfillmentType =
				line.fulfillmentType === 'preorder' ? 'preorder' : 'immediate';
			const status = fulfillmentType === 'preorder' ? 'pending_delivery' : 'delivered';

			const parsedLineDate =
				line.deliveryDate && Number.isFinite(new Date(line.deliveryDate).getTime())
					? new Date(line.deliveryDate)
					: null;
			const lineDeliveryDate =
				parsedLineDate ?? (fulfillmentType === 'preorder' ? fallbackOrderDeliveryDate : null);

			if (fulfillmentType === 'immediate' && hasProductStockTracking(salesProduct)) {
				immediateLinesToValidate.push({ product: salesProduct, quantity: line.quantity });
			}

			totalAmount += line.quantity * unitPrice;

			preparedLines.push({
				salesProductId: salesProduct.id,
				productName: salesProduct.name,
				quantity: line.quantity,
				unitPrice,
				unitCost,
				fulfillmentType,
				status,
				deliveryDate: lineDeliveryDate,
				notes: line.notes?.trim() || null
			});
		}

		// Validar disponibilidad acumulada de todas las líneas inmediatas (stock en mostrador + producción JIT al momento)
		if (immediateLinesToValidate.length > 0) {
			const simResult = this.simulateImmediateLinesFulfillment(
				immediateLinesToValidate,
				itemsById,
				linesByParent,
				now
			);
			if (!simResult.canFulfill) {
				throw new Error(
					simResult.error ||
						'Stock insuficiente para venta inmediata. Debe registrarse como orden por encargo o reponer insumos primero.'
				);
			}
		}

		// Si la orden nace como no confirmada ('unconfirmed'), NO descuenta stock en este momento.
		// Solo descuenta stock si nace confirmada (default).
		const initialStatus: OrderStatus = input.status === 'unconfirmed'
			? 'unconfirmed'
			: computeOrderStatusFromItems(preparedLines);

		const { paymentStatus, normalizedPaidAmount } = computePaymentStatus(
			totalAmount,
			input.paidAmount ?? 0,
			input.paymentStatus
		);

		const sortedLineDates = preparedLines
			.map((l) => l.deliveryDate)
			.filter((d): d is Date => d instanceof Date && Number.isFinite(d.getTime()))
			.sort((a, b) => a.getTime() - b.getTime());
		const effectiveDeliveryDate = sortedLineDates[0] ?? fallbackOrderDeliveryDate ?? null;

		const createdOrder = await this.orderRepo.createOrderWithItems(
			{
				businessId: input.businessId,
				orderNumber,
				customerName: input.customerName?.trim() || 'Cliente Mostrador',
				status: initialStatus,
				paymentStatus,
				totalAmount: Number(totalAmount.toFixed(2)),
				paidAmount: Number(normalizedPaidAmount.toFixed(2)),
				deliveryDate: effectiveDeliveryDate,
				notes: input.notes?.trim() || null,
				transactionId: input.transactionId?.trim() || null
			},
			preparedLines
		);

		if (initialStatus !== 'unconfirmed') {
			// Descontar stock (o producir al momento vía Counter JIT) y sincronizar costo FIFO real en cada línea inmediata
			for (const createdLine of createdOrder.items) {
				if (createdLine.fulfillmentType === 'immediate') {
					const { actualUnitCost } = await this.fulfillOrderLineInventory(
						input.businessId,
						createdLine,
						true,
						{
							orderId: createdOrder.id,
							now
						}
					);
					if (actualUnitCost > 0) {
						await this.orderRepo.updateOrderItemUnitCost?.(createdLine.id, actualUnitCost);
						createdLine.unitCost = actualUnitCost;
					}
				}
			}
		}

		return createdOrder;
		});

		if (created.status === 'unconfirmed' && this.eventBus) {
			void this.eventBus.emit('order.unconfirmed_created', {
				businessId: created.businessId,
				orderNumber: created.orderNumber,
				customerName: created.customerName,
				totalAmount: created.totalAmount,
				customerPhone: created.transactionId || undefined
			});
		}

		return created;
	}

	/**
	 * Ejecuta el descuento de inventario real para una línea de orden y devuelve su costo FIFO real:
	 * - Si `useDisplayStock` es true (ej. venta inmediata o usar estantería/vidriera), primero consume del stock actual disponible del ítem.
	 * - Por la cantidad restante (o el 100% si es producción dedicada para encargo / Make-to-Order), ejecuta `produceItemBatch` (+Q de receta) y consume el lote (-Q).
	 */
	private async fulfillOrderLineInventory(
		businessId: string,
		line: { salesProductId: string; quantity: number },
		useDisplayStock: boolean = false,
		options?: { orderId?: string | null; now?: Date }
	): Promise<{ totalActualCost: number; actualUnitCost: number }> {
		const now = options?.now ?? new Date();
		const productComponents = await this.orderRepo.findSalesProductItemsByProductIds([
			line.salesProductId
		]);
		if (productComponents.length === 0) {
			const prod = await this.orderRepo.findSalesProductById(line.salesProductId, businessId);
			if (prod && typeof prod.directStock === 'number' && Number.isFinite(prod.directStock)) {
				const nextStock = Math.max(0, roundStockQty(prod.directStock - line.quantity));
				await this.orderRepo.updateSalesProduct(prod.id, businessId, {
					directStock: nextStock
				});
			}
			return { totalActualCost: 0, actualUnitCost: 0 };
		}

		// Bloquear todos los ítems componentes en orden determinístico (ORDER BY id ASC) dentro de la transacción
		const lockedComponents = await this.itemRepo.findByIdsForUpdate(
			productComponents.map((c) => c.itemId),
			businessId
		);
		const lockedMap = new Map<string, Item>(lockedComponents.map((i) => [i.id, i]));
		let totalActualCost = 0;

		for (const comp of productComponents) {
			const totalItemQty = roundStockQty(line.quantity * comp.quantity);
			if (totalItemQty <= 0) continue;

			const targetItem = lockedMap.get(comp.itemId) ?? (await this.itemRepo.findById(comp.itemId, businessId));
			if (!targetItem) continue;

			const isImmediate = targetItem.type === 'prepared' && isImmediateShelfLife(targetItem);

			let fromStockQty = 0;
			if (useDisplayStock && !isImmediate) {
				const usableStock = getActiveUsableStock(targetItem, now);
				if (usableStock > 0) {
					fromStockQty = Math.min(usableStock, totalItemQty);
				}
			}
			const toProduceQty = roundStockQty(totalItemQty - fromStockQty);

			if (fromStockQty > 0) {
				const prevBatches = targetItem.batches ?? [];
				let newBatches = prevBatches;
				let newRefCost = targetItem.referenceCost;
				let batchedConsumedCost = 0;
				if (prevBatches.length > 0) {
					const res = applyStockConsumption(
						prevBatches,
						fromStockQty,
						targetItem.referenceCost,
						targetItem.purchaseQuantity,
						now
					);
					newBatches = res.batches;
					newRefCost = res.newReferenceCost;
					batchedConsumedCost = res.consumedCost;
				}
				totalActualCost += this.computeStockConsumptionFifoCost(
					targetItem,
					prevBatches,
					fromStockQty,
					batchedConsumedCost,
					now
				);
				const nextStock = reconcileStockWithBatches(
					targetItem.currentStock,
					prevBatches,
					newBatches,
					-fromStockQty
				);
				const updated = await this.itemRepo.update(targetItem.id, businessId, {
					currentStock: nextStock,
					referenceCost: newRefCost,
					batches: newBatches
				});
				if (updated) lockedMap.set(updated.id, updated);
			}

			if (toProduceQty > 0) {
				if (targetItem.type === 'prepared') {
					const divisible = isRecipeDivisible(targetItem);
					const targetYield = targetItem.yieldQuantity > 0 ? targetItem.yieldQuantity : 1;
					const batchQtyToProduce = divisible
						? toProduceQty
						: Number((Math.ceil((toProduceQty - 1e-9) / targetYield) * targetYield).toFixed(4));
					const surplusQty = roundStockQty(Math.max(0, batchQtyToProduce - toProduceQty));

					const { parent: afterProduce, addedBatch } = await this.recipeService.produceItemBatch(
						businessId,
						comp.itemId,
						batchQtyToProduce,
						'Producción orden',
						{ referenceOrderId: options?.orderId ?? null, now }
					);

					if (batchQtyToProduce > 0) {
						const producedPortionCost =
							addedBatch.totalCost > 0
								? (addedBatch.totalCost * toProduceQty) / batchQtyToProduce
								: toProduceQty * addedBatch.unitCost;
						totalActualCost += producedPortionCost;
					}

					const afterBatches = afterProduce.batches ?? [];

					if (isImmediate) {
						// Elaboración de uso inmediato ('immediate'): JAMÁS persistir stock ni sobrantes en currentStock/batches.
						const cleanedBatches = afterBatches.filter((b) => b.id !== addedBatch.id);
						await this.itemRepo.update(comp.itemId, businessId, {
							currentStock: 0,
							batches: cleanedBatches
						});

						// Si una tanda fija generó sobrante en uso inmediato, registrarlo directamente como pérdida (stock_losses)
						if (surplusQty > 0 && this.stockLossRepo) {
							const unitCost =
								addedBatch.unitCost > 0 ? addedBatch.unitCost : getDirectUnitCost(targetItem);
							await this.stockLossRepo.create({
								businessId,
								itemId: targetItem.id,
								itemCodeSnapshot: targetItem.code,
								itemNameSnapshot: targetItem.name,
								itemTypeSnapshot: targetItem.type,
								baseUnitSnapshot: targetItem.baseUnit,
								batchId: null,
								batchAllocations: [],
								quantity: surplusQty,
								unitCost: Math.round(unitCost * 10000) / 10000,
								totalLossCost: Math.round(surplusQty * unitCost * 100) / 100,
								reason: 'production_surplus',
								source: 'production_surplus',
								referenceOrderId: options?.orderId ?? null,
								notes: 'Excedente de tanda fija en elaboración de uso inmediato',
								occurredAt: now
							});
						}
					} else {
						let cleanedBatches = afterBatches;
						if (cleanedBatches.length > 0) {
							if (surplusQty > 0) {
								cleanedBatches = cleanedBatches.map((b) =>
									b.id === addedBatch.id ? { ...b, remainingQuantity: surplusQty } : b
								);
							} else {
								cleanedBatches = cleanedBatches.filter((b) => b.id !== addedBatch.id);
							}
						}

						const finalStock = reconcileStockWithBatches(
							afterProduce.currentStock,
							afterBatches,
							cleanedBatches,
							-toProduceQty
						);

						const updated = await this.itemRepo.update(comp.itemId, businessId, {
							currentStock: finalStock,
							batches: cleanedBatches
						});
						if (updated) lockedMap.set(updated.id, updated);
					}
				} else {
					const [currentRaw] = await this.itemRepo.findByIdsForUpdate([comp.itemId], businessId);
					if (currentRaw) {
						const usableRawStock = getActiveUsableStock(currentRaw, now);
						if (usableRawStock + 1e-4 < toProduceQty) {
							throw new Error(
								`Stock insuficiente de "${currentRaw.name}": necesitas ${toProduceQty} ${currentRaw.baseUnit} y hay ${usableRawStock} ${currentRaw.baseUnit} disponibles.`
							);
						}
						const prevBatches = currentRaw.batches ?? [];
						let newBatches = prevBatches;
						let newRefCost = currentRaw.referenceCost;
						let batchedConsumedCost = 0;
						if (prevBatches.length > 0) {
							const res = applyStockConsumption(
								prevBatches,
								toProduceQty,
								currentRaw.referenceCost,
								currentRaw.purchaseQuantity,
								now
							);
							newBatches = res.batches;
							newRefCost = res.newReferenceCost;
							batchedConsumedCost = res.consumedCost;
						}
						totalActualCost += this.computeStockConsumptionFifoCost(
							currentRaw,
							prevBatches,
							toProduceQty,
							batchedConsumedCost,
							now
						);
						const nextStock = reconcileStockWithBatches(
							currentRaw.currentStock,
							prevBatches,
							newBatches,
							-toProduceQty
						);
						const updated = await this.itemRepo.update(currentRaw.id, businessId, {
							currentStock: nextStock,
							referenceCost: newRefCost,
							batches: newBatches
						});
						if (updated) lockedMap.set(updated.id, updated);
					}
				}
			}
		}

		invalidateBusinessExpiryCache(businessId);
		const roundedTotalCost = Math.round(totalActualCost * 100) / 100;
		const actualUnitCost =
			line.quantity > 0 && totalActualCost > 0
				? Math.round((totalActualCost / line.quantity) * 100) / 100
				: 0;
		return { totalActualCost: roundedTotalCost, actualUnitCost };
	}

	/**
	 * Marca una línea de encargo como "Lista para entregar" (`ready`), descontando en este instante
	 * sus insumos/sub-ensambles (o stock de estantería si `useDisplayStock` es true) y sincronizando su costo FIFO real.
	 */
	async markOrderItemReady(
		businessId: string,
		orderId: string,
		lineId: string,
		useDisplayStock: boolean = true
	): Promise<OrderWithItems> {
		await this.reconcileExpiredStock?.(businessId);

		return this.txRunner(async () => {
		const order = await this.orderRepo.findOrderById(orderId, businessId);
		if (!order) {
			throw new Error('Orden no encontrada.');
		}
		if (order.status === 'cancelled' || order.status === 'unconfirmed') {
			throw new Error('La orden debe estar confirmada para marcar producción.');
		}

		const line = order.items.find((i) => i.id === lineId);
		if (!line) {
			throw new Error('Línea de orden no encontrada.');
		}
		if (line.status !== 'pending_delivery') {
			return order;
		}

		const { actualUnitCost } = await this.fulfillOrderLineInventory(
			businessId,
			line,
			useDisplayStock,
			{ orderId: order.id }
		);
		const syncedUnitCost = actualUnitCost > 0 ? actualUnitCost : (line.unitCost ?? 0);
		await this.orderRepo.updateOrderItemStatus(line.id, 'ready', syncedUnitCost);

		const updatedItems = order.items.map((i) =>
			i.id === line.id ? { ...i, status: 'ready' as const, unitCost: syncedUnitCost } : i
		);
		const nextOrderStatus = computeOrderStatusFromItems(updatedItems, order.status);
		if (nextOrderStatus !== order.status) {
			await this.orderRepo.updateOrder?.(order.id, businessId, { status: nextOrderStatus });
		}

		return (await this.orderRepo.findOrderById(order.id, businessId))!;
		});
	}

	/**
	 * Produce en lote consolidado todas las líneas pendientes (`pending_delivery`) de un conjunto de órdenes
	 * dentro de una única transacción:
	 * - Agrega la demanda total por componente (`itemId`) a través de todas las órdenes seleccionadas.
	 * - Si `useDisplayStock = true`, consume primero el stock físico FEFO vigente y produce UNA sola vez el déficit consolidado.
	 * - Si `useDisplayStock = false` ("Fabricar desde cero"), ignora el stock de mostrador y produce UNA sola vez la demanda consolidada
	 *   (evitando multiplicar sobrantes en recetas de tanda fija).
	 * - Asigna el costo FIFO real proporcional de vuelta a cada `order_item` (`unit_cost`) y actualiza `status = 'ready'`.
	 */
	async produceOrdersBatch(
		businessId: string,
		orderIds: string[],
		useDisplayStock: boolean = true
	): Promise<{ processedOrdersCount: number; processedLinesCount: number }> {
		await this.reconcileExpiredStock?.(businessId);

		return this.txRunner(async () => {
		const now = new Date();
		const uniqueIds = Array.from(new Set(orderIds.filter(Boolean)));
		if (uniqueIds.length === 0) {
			return { processedOrdersCount: 0, processedLinesCount: 0 };
		}

		const participatingOrders: Array<{
			order: OrderWithItems;
			pendingLines: OrderWithItems['items'];
		}> = [];

		for (const orderId of uniqueIds) {
			const order = await this.orderRepo.findOrderById(orderId, businessId);
			if (!order || order.status !== 'pending') continue;
			const pendingLines = order.items.filter((i) => i.status === 'pending_delivery');
			if (pendingLines.length === 0) continue;
			participatingOrders.push({ order, pendingLines });
		}

		if (participatingOrders.length === 0) {
			return { processedOrdersCount: 0, processedLinesCount: 0 };
		}

		const allPendingLines = participatingOrders.flatMap((entry) =>
			entry.pendingLines.map((line) => ({ order: entry.order, line }))
		);
		const distinctProductIds = Array.from(
			new Set(allPendingLines.map((e) => e.line.salesProductId))
		);

		const [allProductComponents, allRecipeLines] = await Promise.all([
			this.orderRepo.findSalesProductItemsByProductIds(distinctProductIds),
			this.recipeService.getAllRecipeLines(businessId)
		]);

		const componentsByProductId = new Map<string, typeof allProductComponents>();
		for (const comp of allProductComponents) {
			const list = componentsByProductId.get(comp.salesProductId) ?? [];
			list.push(comp);
			componentsByProductId.set(comp.salesProductId, list);
		}

		const linesByParent = this.buildLinesByParentMap(allRecipeLines);

		// Agregar demanda total por componente (`itemId`) y registrar el desglose por línea
		const totalDemandByItemId = new Map<string, number>();
		const lineRequirements: Array<{
			order: OrderWithItems;
			line: OrderWithItems['items'][number];
			components: Array<{ itemId: string; qty: number }>;
		}> = [];

		for (const { order, line } of allPendingLines) {
			const comps = componentsByProductId.get(line.salesProductId) ?? [];
			const reqComps: Array<{ itemId: string; qty: number }> = [];
			for (const comp of comps) {
				const qty = roundStockQty(line.quantity * comp.quantity);
				if (qty <= 0) continue;
				reqComps.push({ itemId: comp.itemId, qty });
				totalDemandByItemId.set(
					comp.itemId,
					roundStockQty((totalDemandByItemId.get(comp.itemId) ?? 0) + qty)
				);
			}
			lineRequirements.push({ order, line, components: reqComps });
		}

		// Recolectar TODOS los ítems relevantes (componentes directos + sub-ensambles/insumos alcanzables en BOM)
		// y bloquearlos en orden determinístico (id ASC) para prevenir deadlocks.
		const reachableItemIds = new Set<string>(totalDemandByItemId.keys());
		const bfsQueue = Array.from(reachableItemIds);
		while (bfsQueue.length > 0) {
			const curr = bfsQueue.shift()!;
			for (const rl of linesByParent.get(curr) ?? []) {
				if (!reachableItemIds.has(rl.componentItemId)) {
					reachableItemIds.add(rl.componentItemId);
					bfsQueue.push(rl.componentItemId);
				}
			}
		}

		if (reachableItemIds.size > 0) {
			await this.itemRepo.findByIdsForUpdate(Array.from(reachableItemIds).sort(), businessId);
		}

		// Ordenar componentes de producción: primero los padres (ítems que no son ingrediente de otro componente demandado)
		// y desempatar por itemId ASC para orden determinístico.
		const demandedIds = Array.from(totalDemandByItemId.keys()).sort();
		const childComponentSet = new Set<string>();
		for (const id of demandedIds) {
			for (const rl of linesByParent.get(id) ?? []) {
				childComponentSet.add(rl.componentItemId);
			}
		}
		demandedIds.sort((a, b) => {
			const aIsChild = childComponentSet.has(a) ? 1 : 0;
			const bIsChild = childComponentSet.has(b) ? 1 : 0;
			if (aIsChild !== bIsChild) return aIsChild - bIsChild;
			return a.localeCompare(b);
		});

		const singleRefOrderId =
			participatingOrders.length === 1 ? participatingOrders[0].order.id : null;
		const componentUnitFifoCostMap = new Map<string, number>();

		for (const itemId of demandedIds) {
			const totalReqQty = totalDemandByItemId.get(itemId) ?? 0;
			if (totalReqQty <= 0) continue;

			const targetItem = await this.itemRepo.findById(itemId, businessId);
			if (!targetItem) continue;

			const isImmediate = targetItem.type === 'prepared' && isImmediateShelfLife(targetItem);

			let fromStockQty = 0;
			if (useDisplayStock && !isImmediate) {
				const usableStock = getActiveUsableStock(targetItem, now);
				if (usableStock > 0) {
					fromStockQty = Math.min(usableStock, totalReqQty);
				}
			}
			const toProduceQty = roundStockQty(totalReqQty - fromStockQty);
			let componentTotalFifoCost = 0;

			if (fromStockQty > 0) {
				const prevBatches = targetItem.batches ?? [];
				let newBatches = prevBatches;
				let newRefCost = targetItem.referenceCost;
				let batchedConsumedCost = 0;
				if (prevBatches.length > 0) {
					const res = applyStockConsumption(
						prevBatches,
						fromStockQty,
						targetItem.referenceCost,
						targetItem.purchaseQuantity,
						now
					);
					newBatches = res.batches;
					newRefCost = res.newReferenceCost;
					batchedConsumedCost = res.consumedCost;
				}
				componentTotalFifoCost += this.computeStockConsumptionFifoCost(
					targetItem,
					prevBatches,
					fromStockQty,
					batchedConsumedCost,
					now
				);
				const nextStock = reconcileStockWithBatches(
					targetItem.currentStock,
					prevBatches,
					newBatches,
					-fromStockQty
				);
				await this.itemRepo.update(targetItem.id, businessId, {
					currentStock: nextStock,
					referenceCost: newRefCost,
					batches: newBatches
				});
			}

			if (toProduceQty > 0) {
				if (targetItem.type === 'prepared') {
					const divisible = isRecipeDivisible(targetItem);
					const targetYield = targetItem.yieldQuantity > 0 ? targetItem.yieldQuantity : 1;
					const batchQtyToProduce = divisible
						? toProduceQty
						: Number((Math.ceil((toProduceQty - 1e-9) / targetYield) * targetYield).toFixed(4));
					const surplusQty = roundStockQty(Math.max(0, batchQtyToProduce - toProduceQty));

					const { parent: afterProduce, addedBatch } = await this.recipeService.produceItemBatch(
						businessId,
						itemId,
						batchQtyToProduce,
						participatingOrders.length > 1
							? `Producción consolidada (${participatingOrders.length} pedidos)`
							: 'Producción orden',
						{ referenceOrderId: singleRefOrderId, now }
					);

					if (batchQtyToProduce > 0) {
						const producedPortionCost =
							addedBatch.totalCost > 0
								? (addedBatch.totalCost * toProduceQty) / batchQtyToProduce
								: toProduceQty * addedBatch.unitCost;
						componentTotalFifoCost += producedPortionCost;
					}

					const afterBatches = afterProduce.batches ?? [];

					if (isImmediate) {
						const cleanedBatches = afterBatches.filter((b) => b.id !== addedBatch.id);
						await this.itemRepo.update(itemId, businessId, {
							currentStock: 0,
							batches: cleanedBatches
						});

						if (surplusQty > 0 && this.stockLossRepo) {
							const unitCost =
								addedBatch.unitCost > 0 ? addedBatch.unitCost : getDirectUnitCost(targetItem);
							await this.stockLossRepo.create({
								businessId,
								itemId: targetItem.id,
								itemCodeSnapshot: targetItem.code,
								itemNameSnapshot: targetItem.name,
								itemTypeSnapshot: targetItem.type,
								baseUnitSnapshot: targetItem.baseUnit,
								batchId: null,
								batchAllocations: [],
								quantity: surplusQty,
								unitCost: Math.round(unitCost * 10000) / 10000,
								totalLossCost: Math.round(surplusQty * unitCost * 100) / 100,
								reason: 'production_surplus',
								source: 'production_surplus',
								referenceOrderId: singleRefOrderId,
								notes: 'Excedente de tanda fija en producción consolidada de uso inmediato',
								occurredAt: now
							});
						}
					} else {
						let cleanedBatches = afterBatches;
						if (cleanedBatches.length > 0) {
							if (surplusQty > 0) {
								cleanedBatches = cleanedBatches.map((b) =>
									b.id === addedBatch.id ? { ...b, remainingQuantity: surplusQty } : b
								);
							} else {
								cleanedBatches = cleanedBatches.filter((b) => b.id !== addedBatch.id);
							}
						}

						const finalStock = reconcileStockWithBatches(
							afterProduce.currentStock,
							afterBatches,
							cleanedBatches,
							-toProduceQty
						);

						await this.itemRepo.update(itemId, businessId, {
							currentStock: finalStock,
							batches: cleanedBatches
						});
					}
				} else {
					const currentRaw = await this.itemRepo.findById(itemId, businessId);
					if (currentRaw) {
						const usableRawStock = getActiveUsableStock(currentRaw, now);
						if (usableRawStock + 1e-4 < toProduceQty) {
							throw new Error(
								`Stock insuficiente de "${currentRaw.name}": necesitas ${toProduceQty} ${currentRaw.baseUnit} y hay ${usableRawStock} ${currentRaw.baseUnit} disponibles.`
							);
						}
						const prevBatches = currentRaw.batches ?? [];
						let newBatches = prevBatches;
						let newRefCost = currentRaw.referenceCost;
						let batchedConsumedCost = 0;
						if (prevBatches.length > 0) {
							const res = applyStockConsumption(
								prevBatches,
								toProduceQty,
								currentRaw.referenceCost,
								currentRaw.purchaseQuantity,
								now
							);
							newBatches = res.batches;
							newRefCost = res.newReferenceCost;
							batchedConsumedCost = res.consumedCost;
						}
						componentTotalFifoCost += this.computeStockConsumptionFifoCost(
							currentRaw,
							prevBatches,
							toProduceQty,
							batchedConsumedCost,
							now
						);
						const nextStock = reconcileStockWithBatches(
							currentRaw.currentStock,
							prevBatches,
							newBatches,
							-toProduceQty
						);
						await this.itemRepo.update(currentRaw.id, businessId, {
							currentStock: nextStock,
							referenceCost: newRefCost,
							batches: newBatches
						});
					}
				}
			}

			componentUnitFifoCostMap.set(
				itemId,
				totalReqQty > 0 ? componentTotalFifoCost / totalReqQty : 0
			);
		}

		// Asignar el costo FIFO real proporcional a cada línea producida y actualizar estado a 'ready'
		let processedLinesCount = 0;
		const updatedLineStatusByOrder = new Map<string, Map<string, number>>();
		for (const req of lineRequirements) {
			let lineTotalActualCost = 0;
			for (const comp of req.components) {
				lineTotalActualCost += comp.qty * (componentUnitFifoCostMap.get(comp.itemId) ?? 0);
			}
			const actualUnitCost =
				req.line.quantity > 0 && lineTotalActualCost > 0
					? Math.round((lineTotalActualCost / req.line.quantity) * 100) / 100
					: 0;
			const syncedUnitCost = actualUnitCost > 0 ? actualUnitCost : (req.line.unitCost ?? 0);

			await this.orderRepo.updateOrderItemStatus(req.line.id, 'ready', syncedUnitCost);
			processedLinesCount++;

			const orderMap = updatedLineStatusByOrder.get(req.order.id) ?? new Map<string, number>();
			orderMap.set(req.line.id, syncedUnitCost);
			updatedLineStatusByOrder.set(req.order.id, orderMap);
		}

		// Recalcular el estado de cada orden afectada
		let processedOrdersCount = 0;
		for (const { order } of participatingOrders) {
			const producedLineIds = updatedLineStatusByOrder.get(order.id);
			const updatedItems = order.items.map((item) =>
				producedLineIds?.has(item.id)
					? { ...item, status: 'ready' as const, unitCost: producedLineIds.get(item.id) }
					: item
			);
			const nextOrderStatus = computeOrderStatusFromItems(updatedItems, order.status);
			await this.orderRepo.updateOrder?.(order.id, businessId, { status: nextOrderStatus });
			processedOrdersCount++;
		}

		invalidateBusinessExpiryCache(businessId);

		return { processedOrdersCount, processedLinesCount };
		});
	}

	/**
	 * Completa/entrega una línea por encargo:
	 * - Si la línea aún estaba en `pending_delivery` (no había sido marcada como `ready`), ejecuta el descuento de inventario en este acto y sincroniza costo FIFO.
	 * - Si la línea ya estaba en `ready`, los insumos ya fueron descontados cuando se produjo, por lo que solo pasa a `delivered`.
	 */
	async deliverOrderItemJustInTime(
		businessId: string,
		orderId: string,
		lineId: string,
		useDisplayStock: boolean = true,
		markAsPaid: boolean = true
	): Promise<OrderWithItems> {
		await this.reconcileExpiredStock?.(businessId);

		return this.txRunner(async () => {
		const order = await this.orderRepo.findOrderById(orderId, businessId);
		if (!order) {
			throw new Error('Orden no encontrada.');
		}
		if (order.status === 'cancelled') {
			throw new Error('No se pueden entregar ítems de una orden cancelada.');
		}

		const line = order.items.find((i) => i.id === lineId);
		if (!line) {
			throw new Error('Línea de orden no encontrada.');
		}
		if (line.status === 'delivered') {
			return order;
		}

		// Solo descontar inventario si no fue producido previamente (es decir, si sigue en 'pending_delivery')
		let syncedUnitCost: number | undefined = undefined;
		if (line.status === 'pending_delivery') {
			const { actualUnitCost } = await this.fulfillOrderLineInventory(
				businessId,
				line,
				useDisplayStock,
				{
					orderId: order.id
				}
			);
			syncedUnitCost = actualUnitCost > 0 ? actualUnitCost : (line.unitCost ?? 0);
		}

		await this.orderRepo.updateOrderItemStatus(line.id, 'delivered', syncedUnitCost);

		const updatedItems = order.items.map((i) =>
			i.id === line.id ? { ...i, status: 'delivered' as const } : i
		);
		const nextOrderStatus = computeOrderStatusFromItems(updatedItems);

		await this.orderRepo.updateOrder(order.id, businessId, {
			status: nextOrderStatus,
			...(nextOrderStatus === 'completed' && markAsPaid
				? { paymentStatus: 'paid', paidAmount: order.totalAmount }
				: {})
		});

		return (await this.orderRepo.findOrderById(order.id, businessId))!;
		});
	}

	/**
	 * Completa todas las líneas pendientes o listas de una orden.
	 * @param markAsPaid Si es true (default), registra el cobro del saldo pendiente al entregar;
	 *                   si es false, permite entregar dejando el saldo pendiente (cuenta corriente).
	 */
	async completeOrderJustInTime(
		businessId: string,
		orderId: string,
		useDisplayStock: boolean = true,
		markAsPaid: boolean = true
	): Promise<OrderWithItems> {
		await this.reconcileExpiredStock?.(businessId);

		return this.txRunner(async () => {
		const order = await this.orderRepo.findOrderById(orderId, businessId);
		if (!order) {
			throw new Error('Orden no encontrada.');
		}
		if (order.status === 'cancelled') {
			throw new Error('No se puede completar una orden cancelada.');
		}

		const remainingLines = order.items.filter(
			(i) => i.status === 'pending_delivery' || i.status === 'ready'
		);
		for (const line of remainingLines) {
			await this.deliverOrderItemJustInTime(
				businessId,
				orderId,
				line.id,
				useDisplayStock,
				markAsPaid
			);
		}

		await this.orderRepo.updateOrder(orderId, businessId, {
			status: 'completed',
			...(markAsPaid ? { paymentStatus: 'paid', paidAmount: order.totalAmount } : {})
		});

		return (await this.orderRepo.findOrderById(orderId, businessId))!;
		});
	}

	async updateOrderPayment(
		businessId: string,
		orderId: string,
		paidAmount: number,
		explicitStatus?: PaymentStatus,
		transactionId?: string | null
	): Promise<OrderWithItems> {
		const order = await this.orderRepo.findOrderById(orderId, businessId);
		if (!order) {
			throw new Error('Orden no encontrada.');
		}

		const { paymentStatus, normalizedPaidAmount } = computePaymentStatus(
			order.totalAmount,
			paidAmount,
			explicitStatus
		);

		await this.orderRepo.updateOrder(orderId, businessId, {
			paymentStatus,
			paidAmount: Number(normalizedPaidAmount.toFixed(2)),
			...(transactionId !== undefined ? { transactionId: transactionId?.trim() || null } : {})
		});

		return (await this.orderRepo.findOrderById(orderId, businessId))!;
	}

	/**
	 * Confirma una orden que estaba en estado 'unconfirmed'.
	 * Al confirmarla:
	 * 1. Descuenta stock inmediato de los productos elaborados (si contiene ítems de entrega inmediata).
	 * 2. Actualiza el estado a 'pending' (si tiene encargos por entregar) o 'completed' (si eran todos inmediatos).
	 * 3. Opcionalmente actualiza el monto de seña / pago y el ID de transacción.
	 */
	async confirmOrder(
		businessId: string,
		orderId: string,
		options?: {
			paidAmount?: number;
			transactionId?: string | null;
		}
	): Promise<OrderWithItems> {
		await this.reconcileExpiredStock?.(businessId);

		return this.txRunner(async () => {
		const order = await this.orderRepo.findOrderById(orderId, businessId);
		if (!order) {
			throw new Error('Orden no encontrada.');
		}
		if (order.status !== 'unconfirmed') {
			throw new Error('Esta orden ya fue confirmada previamente o está cancelada.');
		}

		// Descontar stock para las líneas inmediatas al momento de confirmar y sincronizar costo FIFO
		for (const line of order.items) {
			if (line.fulfillmentType === 'immediate' && line.status !== 'cancelled') {
				const { actualUnitCost } = await this.fulfillOrderLineInventory(businessId, line, true, {
					orderId: order.id
				});
				if (actualUnitCost > 0) {
					await this.orderRepo.updateOrderItemUnitCost?.(line.id, actualUnitCost);
				}
			}
		}

		// Determinar nuevo estado según sus ítems activos
		const nextStatus = computeOrderStatusFromItems(order.items, 'pending');

		const newPaidAmount = options?.paidAmount !== undefined && options.paidAmount !== null
			? Number(options.paidAmount)
			: order.paidAmount;

		const { paymentStatus, normalizedPaidAmount } = computePaymentStatus(
			order.totalAmount,
			newPaidAmount
		);

		await this.orderRepo.updateOrder(orderId, businessId, {
			status: nextStatus,
			paymentStatus,
			paidAmount: Number(normalizedPaidAmount.toFixed(2)),
			...(options?.transactionId !== undefined
				? { transactionId: options.transactionId?.trim() || null }
				: {})
		});

		return (await this.orderRepo.findOrderById(orderId, businessId))!;
		});
	}

	async cancelOrder(
		businessId: string,
		orderId: string,
		options?: {
			discardProducedStock?: boolean;
			recordedByUserId?: string | null;
		}
	): Promise<OrderWithItems> {
		return this.txRunner(async () => {
		const order = await this.orderRepo.findOrderById(orderId, businessId);
		if (!order) {
			throw new Error('Orden no encontrada.');
		}
		if (order.status === 'cancelled') {
			return order;
		}

		const wasConfirmed = order.status !== 'unconfirmed';
		const discardProducedStock = Boolean(options?.discardProducedStock);
		const now = new Date();

		// Pre-cargar y bloquear todos los componentes de las líneas a restituir o descartar en orden determinístico (ORDER BY id ASC)
		const affectedLines = wasConfirmed
			? order.items.filter((l) => l.status === 'delivered' || l.status === 'ready')
			: [];
		const allAffectedProductIds = Array.from(new Set(affectedLines.map((l) => l.salesProductId)));
		const allAffectedComponents =
			allAffectedProductIds.length > 0
				? await this.orderRepo.findSalesProductItemsByProductIds(allAffectedProductIds)
				: [];
		const componentsByProductId = new Map<string, typeof allAffectedComponents>();
		for (const comp of allAffectedComponents) {
			const list = componentsByProductId.get(comp.salesProductId) ?? [];
			list.push(comp);
			componentsByProductId.set(comp.salesProductId, list);
		}
		const lockedItems =
			allAffectedComponents.length > 0
				? await this.itemRepo.findByIdsForUpdate(
						allAffectedComponents.map((c) => c.itemId),
						businessId
					)
				: [];
		const lockedItemsMap = new Map<string, Item>(lockedItems.map((i) => [i.id, i]));

		let cachedRecipeSummaries: Awaited<
			ReturnType<RecipeService['getAllRecipeSummaries']>
		> | null = null;
		const getRecipeSummaries = async () => {
			if (!cachedRecipeSummaries) {
				cachedRecipeSummaries = await this.recipeService.getAllRecipeSummaries(businessId);
			}
			return cachedRecipeSummaries;
		};

		for (const line of order.items) {
			if (wasConfirmed && line.status === 'ready' && discardProducedStock) {
				// En lugar de devolver productos terminados al stock, registramos la merma por cancelación
				if (this.stockLossRepo) {
					const productComponents = componentsByProductId.get(line.salesProductId) ?? [];
					const lineTargetTotalCost =
						line.unitCost !== undefined && line.unitCost > 0
							? Math.round(line.unitCost * line.quantity * 100) / 100
							: 0;
					const cancellationNotes = `Cancelación de orden ${order.orderNumber} (${line.productName})`;

					if (productComponents.length === 0) {
						const unitCost =
							line.quantity > 0
								? Math.round((lineTargetTotalCost / line.quantity) * 10000) / 10000
								: 0;
						await this.stockLossRepo.create({
							businessId,
							itemId: null,
							itemCodeSnapshot: order.orderNumber,
							itemNameSnapshot: line.productName,
							itemTypeSnapshot: 'prepared',
							baseUnitSnapshot: 'unit',
							batchId: null,
							batchAllocations: [
								{
									batchId: null,
									quantity: roundStockQty(line.quantity),
									unitCost,
									totalCost: lineTargetTotalCost
								}
							],
							quantity: roundStockQty(line.quantity),
							unitCost,
							totalLossCost: lineTargetTotalCost,
							reason: 'leftover',
							source: 'order_cancellation',
							referenceOrderId: orderId,
							notes: cancellationNotes,
							recordedByUserId: options?.recordedByUserId ?? null,
							occurredAt: now
						});
					} else if (productComponents.length === 1) {
						const comp = productComponents[0];
						const lossQty = roundStockQty(line.quantity * comp.quantity);
						if (lossQty > 0) {
							const targetItem =
								lockedItemsMap.get(comp.itemId) ??
								(await this.itemRepo.findById(comp.itemId, businessId));
							let totalLossCost = lineTargetTotalCost;
							let unitCost =
								totalLossCost > 0 ? Math.round((totalLossCost / lossQty) * 10000) / 10000 : 0;

							if (totalLossCost <= 0 && targetItem) {
								const estimatedUnitCost =
									targetItem.type === 'prepared'
										? ((await getRecipeSummaries())[targetItem.id]?.estimatedUnitCost ?? 0)
										: getDirectUnitCost(targetItem);
								unitCost = Math.round(Math.max(0, estimatedUnitCost) * 10000) / 10000;
								totalLossCost = Math.round(lossQty * unitCost * 100) / 100;
							}

							await this.stockLossRepo.create({
								businessId,
								itemId: targetItem?.id ?? null,
								itemCodeSnapshot: targetItem?.code ?? order.orderNumber,
								itemNameSnapshot: targetItem?.name ?? line.productName,
								itemTypeSnapshot: targetItem?.type ?? 'prepared',
								baseUnitSnapshot: targetItem?.baseUnit ?? 'unit',
								batchId: null,
								batchAllocations: [
									{
										batchId: null,
										quantity: lossQty,
										unitCost,
										totalCost: totalLossCost
									}
								],
								quantity: lossQty,
								unitCost,
								totalLossCost,
								reason: 'leftover',
								source: 'order_cancellation',
								referenceOrderId: orderId,
								notes: cancellationNotes,
								recordedByUserId: options?.recordedByUserId ?? null,
								occurredAt: now
							});
						}
					} else {
						const summaries = await getRecipeSummaries();
						const resolvedEntries: Array<{
							targetItem: Item | null;
							lossQty: number;
							estimatedTotalCost: number;
						}> = [];

						for (const comp of productComponents) {
							const lossQty = roundStockQty(line.quantity * comp.quantity);
							if (lossQty <= 0) continue;
							const targetItem =
								lockedItemsMap.get(comp.itemId) ??
								(await this.itemRepo.findById(comp.itemId, businessId));
							const estimatedUnitCost = targetItem
								? targetItem.type === 'prepared'
									? (summaries[targetItem.id]?.estimatedUnitCost ?? 0)
									: getDirectUnitCost(targetItem)
								: 0;
							resolvedEntries.push({
								targetItem,
								lossQty,
								estimatedTotalCost: Math.max(0, estimatedUnitCost) * lossQty
							});
						}

						const estimatedSum = resolvedEntries.reduce(
							(acc, e) => acc + e.estimatedTotalCost,
							0
						);

						for (const entry of resolvedEntries) {
							let totalLossCost = Math.round(entry.estimatedTotalCost * 100) / 100;
							if (lineTargetTotalCost > 0) {
								if (estimatedSum > 0) {
									totalLossCost =
										Math.round(
											((entry.estimatedTotalCost / estimatedSum) * lineTargetTotalCost) * 100
										) / 100;
								} else if (resolvedEntries.length > 0) {
									totalLossCost =
										Math.round((lineTargetTotalCost / resolvedEntries.length) * 100) / 100;
								}
							}
							const unitCost =
								entry.lossQty > 0
									? Math.round((totalLossCost / entry.lossQty) * 10000) / 10000
									: 0;

							await this.stockLossRepo.create({
								businessId,
								itemId: entry.targetItem?.id ?? null,
								itemCodeSnapshot: entry.targetItem?.code ?? order.orderNumber,
								itemNameSnapshot: entry.targetItem?.name ?? line.productName,
								itemTypeSnapshot: entry.targetItem?.type ?? 'prepared',
								baseUnitSnapshot: entry.targetItem?.baseUnit ?? 'unit',
								batchId: null,
								batchAllocations: [
									{
										batchId: null,
										quantity: entry.lossQty,
										unitCost,
										totalCost: totalLossCost
									}
								],
								quantity: entry.lossQty,
								unitCost,
								totalLossCost,
								reason: 'leftover',
								source: 'order_cancellation',
								referenceOrderId: orderId,
								notes: cancellationNotes,
								recordedByUserId: options?.recordedByUserId ?? null,
								occurredAt: now
							});
						}
					}
				}
			} else if (wasConfirmed && (line.status === 'delivered' || line.status === 'ready')) {
				const productComponents = componentsByProductId.get(line.salesProductId) ?? [];
				if (productComponents.length === 0) {
					const prod = await this.orderRepo.findSalesProductById(line.salesProductId, businessId);
					if (prod && typeof prod.directStock === 'number' && Number.isFinite(prod.directStock)) {
						const nextStock = roundStockQty(prod.directStock + line.quantity);
						await this.orderRepo.updateSalesProduct(prod.id, businessId, {
							directStock: nextStock
						});
					}
					continue;
				}
				for (const comp of productComponents) {
					const restoreQty = roundStockQty(line.quantity * comp.quantity);
					if (restoreQty <= 0) continue;
					const targetItem =
						lockedItemsMap.get(comp.itemId) ?? (await this.itemRepo.findById(comp.itemId, businessId));
					if (!targetItem) continue;

					// Los ítems de uso inmediato ('immediate') no llevan stock físico de mostrador:
					// reponerlos en `currentStock` crearía stock fantasma que nunca se consume.
					if (targetItem.type === 'prepared' && isImmediateShelfLife(targetItem)) continue;

					const prevBatches = targetItem.batches ?? [];
					let newBatches = prevBatches;
					let newRefCost = targetItem.referenceCost;
					if (prevBatches.length > 0) {
						const res = applyStockRestoration(
							prevBatches,
							restoreQty,
							targetItem.referenceCost,
							targetItem.purchaseQuantity,
							now
						);
						newBatches = res.batches;
						newRefCost = res.newReferenceCost;
					}
					const nextStock = reconcileStockWithBatches(
						targetItem.currentStock,
						prevBatches,
						newBatches,
						restoreQty
					);
					const updated = await this.itemRepo.update(targetItem.id, businessId, {
						currentStock: nextStock,
						referenceCost: newRefCost,
						batches: newBatches
					});
					if (updated) lockedItemsMap.set(updated.id, updated);
				}
			}

			if (line.status !== 'cancelled') {
				await this.orderRepo.updateOrderItemStatus(line.id, 'cancelled');
			}
		}

		await this.orderRepo.updateOrder(orderId, businessId, {
			status: 'cancelled'
		});

		invalidateBusinessExpiryCache(businessId);

		return (await this.orderRepo.findOrderById(orderId, businessId))!;
		});
	}

	/**
	 * Cruza las órdenes pendientes (pedidos a futuro / `pending_delivery`) con el árbol de Recetas
	 * desglosando primero los componentes de cada producto de venta (incluyendo Combos)
	 * para prever si alcanza el stock actual de Sub-ensambles y Materias Primas o si hay sobreventa/déficit.
	 *
	 * @param preserveDisplayStock Si es true (Mantener vidriera), no descuenta el stock de productos/ensambles terminados,
	 * calculando la producción total a fabricar para los pedidos sin tocar el mostrador.
	 * @param horizon Ventana de tiempo a considerar ('today', '3d', '7d', 'all')
	 */
	async getPreorderForecast(
		businessId: string,
		preserveDisplayStock: boolean = false,
		horizon: ForecastHorizon = 'all',
		now: Date = new Date()
	): Promise<PreorderForecastSummary> {
		const [orders, allItems, recipeSummaries, salesProducts, business] = await Promise.all([
			this.orderRepo.findOrdersByBusiness(businessId),
			this.itemRepo.findAllByBusiness(businessId),
			this.recipeService.getAllRecipeSummaries(businessId),
			this.listSalesProducts(businessId),
			this.businessRepo ? this.businessRepo.findById(businessId) : Promise.resolve(null)
		]);

		const itemsById = new Map<string, Item>(allItems.map((i) => [i.id, i]));
		const salesProductsById = new Map(salesProducts.map((sp) => [sp.id, sp]));

		const timeZone = business?.settings?.timezone || DEFAULT_BUSINESS_TIMEZONE;
		const nowMs = now.getTime();

		interface WorkingBatch {
			expiresAtMs: number;
			createdAtMs: number;
			remaining: number;
		}

		interface WorkingStockPool {
			batches: WorkingBatch[];
			unbatchedRemaining: number;
		}

		const createWorkingStockPool = (item: Item): WorkingStockPool => {
			if (isImmediateShelfLife(item)) {
				return { batches: [], unbatchedRemaining: 0 };
			}
			const allBatches = item.batches ?? [];
			if (allBatches.length === 0) {
				return {
					batches: [],
					unbatchedRemaining: getUsableStockAtDate(item, null, now)
				};
			}

			const totalBatchRem = allBatches.reduce((acc, b) => acc + Math.max(0, b.remainingQuantity), 0);
			const rawUnbatched = (item.currentStock ?? 0) - totalBatchRem;
			const unbatchedRemaining = rawUnbatched >= 0.001 ? roundStockQty(rawUnbatched) : 0;

			const activeBatches: WorkingBatch[] = [];
			for (const b of allBatches) {
				if (b.remainingQuantity <= 0) continue;
				if (b.status === 'expired' || b.status === 'discarded') continue;
				let expiresAtMs = Infinity;
				if (b.expiresAt) {
					const parsed = new Date(b.expiresAt).getTime();
					if (Number.isFinite(parsed)) {
						if (parsed <= nowMs) continue;
						expiresAtMs = parsed;
					}
				}
				const createdMs = new Date(b.createdAt).getTime();
				activeBatches.push({
					expiresAtMs,
					createdAtMs: Number.isFinite(createdMs) ? createdMs : 0,
					remaining: b.remainingQuantity
				});
			}

			// FEFO: earliest expiresAt first, Infinity (no expiry) last, tie-broken by createdAt
			activeBatches.sort((a, b) => {
				if (a.expiresAtMs !== b.expiresAtMs) return a.expiresAtMs - b.expiresAtMs;
				return a.createdAtMs - b.createdAtMs;
			});

			return { batches: activeBatches, unbatchedRemaining };
		};

		const consumeFromWorkingPool = (
			pool: WorkingStockPool,
			qtyNeeded: number,
			targetDate: Date | null
		): { covered: number; deficit: number } => {
			let remainingNeed = Math.max(0, qtyNeeded);
			if (remainingNeed <= 1e-9) return { covered: 0, deficit: 0 };

			const targetMs =
				targetDate && Number.isFinite(targetDate.getTime()) ? targetDate.getTime() : null;

			for (const batch of pool.batches) {
				if (remainingNeed <= 1e-9) break;
				if (batch.remaining <= 1e-9) continue;
				if (targetMs !== null && batch.expiresAtMs < targetMs) continue;

				const take = Math.min(batch.remaining, remainingNeed);
				batch.remaining = Math.max(0, batch.remaining - take);
				remainingNeed = Math.max(0, remainingNeed - take);
			}

			if (remainingNeed > 1e-9 && pool.unbatchedRemaining > 1e-9) {
				const take = Math.min(pool.unbatchedRemaining, remainingNeed);
				pool.unbatchedRemaining = Math.max(0, pool.unbatchedRemaining - take);
				remainingNeed = Math.max(0, remainingNeed - take);
			}

			const covered = Math.max(0, qtyNeeded - remainingNeed);
			return { covered, deficit: remainingNeed };
		};

		const getDateSortKey = (d: Date | null): number => {
			if (!d) return nowMs;
			const ms = d.getTime();
			return Number.isFinite(ms) ? ms : nowMs;
		};

		const pendingOrders = orders.filter((o) => {
			if (o.status !== 'pending') return false;
			return o.items.some(
				(line) =>
					line.status === 'pending_delivery' &&
					doesOrderMatchHorizon(line.deliveryDate ?? o.deliveryDate, horizon, now, timeZone)
			);
		});

		const productOrderDemandsMap = new Map<
			string,
			Array<{ deliveryDate: Date | null; qty: number }>
		>();
		let pendingPreorderLinesCount = 0;

		for (const order of pendingOrders) {
			const orderDeliveryDate = order.deliveryDate ? new Date(order.deliveryDate) : null;
			for (const line of order.items) {
				if (line.status !== 'pending_delivery') continue;
				const effectiveLineDeliveryDate = line.deliveryDate
					? new Date(line.deliveryDate)
					: orderDeliveryDate;
				if (!doesOrderMatchHorizon(effectiveLineDeliveryDate, horizon, now, timeZone)) {
					continue;
				}

				pendingPreorderLinesCount++;
				const sp = salesProductsById.get(line.salesProductId);
				if (!sp) continue;

				for (const comp of sp.components) {
					const itemQty = line.quantity * comp.quantity;
					const list = productOrderDemandsMap.get(comp.itemId) ?? [];
					list.push({ deliveryDate: effectiveLineDeliveryDate, qty: itemQty });
					productOrderDemandsMap.set(comp.itemId, list);
				}
			}
		}

		// Ordenar cronológicamente las demandas de cada componente por su fecha efectiva por línea
		for (const demandList of productOrderDemandsMap.values()) {
			demandList.sort((a, b) => getDateSortKey(a.deliveryDate) - getDateSortKey(b.deliveryDate));
		}

		const productDemands: PreorderForecastSummary['productDemands'] = [];
		const initialSubAssemblyDemands: Array<{
			itemId: string;
			reqQty: number;
			deliveryDate: Date | null;
		}> = [];
		const rawMaterialDemandsMap = new Map<
			string,
			Array<{ deliveryDate: Date | null; qty: number }>
		>();
		const pushRawDemand = (itemId: string, qty: number, deliveryDate: Date | null) => {
			if (qty <= 1e-9) return;
			const list = rawMaterialDemandsMap.get(itemId) ?? [];
			list.push({ deliveryDate, qty });
			rawMaterialDemandsMap.set(itemId, list);
		};

		const calcLaborLegacy = (
			qty: number,
			prepTime: number | undefined,
			passiveTime: number | undefined,
			yieldQty: number | undefined,
			scalable: boolean | undefined,
			explicitBatches?: number
		) => {
			const activeTime = prepTime && prepTime > 0 ? prepTime : 0;
			const passive = passiveTime && passiveTime > 0 ? passiveTime : 0;
			const totalTime = activeTime + passive;
			if (totalTime <= 0 || (qty <= 0 && (!explicitBatches || explicitBatches <= 0))) {
				return { laborMinutes: 0, activeMinutes: 0, passiveMinutes: 0, batchesNeeded: 0 };
			}
			const y = yieldQty && yieldQty > 0 ? yieldQty : 1;
			if (scalable) {
				const batches =
					explicitBatches !== undefined ? Number(explicitBatches.toFixed(2)) : Number((qty / y).toFixed(2));
				return {
					laborMinutes: Math.round(batches * totalTime),
					activeMinutes: Math.round(batches * activeTime),
					passiveMinutes: Math.round(batches * passive),
					batchesNeeded: batches
				};
			}
			const batches =
				explicitBatches !== undefined ? Math.ceil(explicitBatches - 1e-9) : Math.ceil((qty - 1e-9) / y);
			return {
				laborMinutes: batches * totalTime,
				activeMinutes: batches * activeTime,
				passiveMinutes: batches * passive,
				batchesNeeded: batches
			};
		};

		const calcLaborForItem = (item: Item, qty: number, explicitBatches?: number) => {
			if (qty <= 0 && (!explicitBatches || explicitBatches <= 0)) {
				return {
					laborMinutes: 0,
					activeMinutes: 0,
					passiveMinutes: 0,
					batchesNeeded: 0,
					laborCost: 0
				};
			}
			const opCosts = item.recipeConfig?.operationalCosts;
			if (opCosts && opCosts.length > 0) {
				const yieldQty = item.yieldQuantity > 0 ? item.yieldQuantity : 1;
				const divisible = isRecipeDivisible(item);
				const batches =
					explicitBatches !== undefined
						? divisible
							? Number(explicitBatches.toFixed(2))
							: Math.ceil(explicitBatches - 1e-9)
						: divisible
							? Number((qty / yieldQty).toFixed(2))
							: Math.ceil((qty - 1e-9) / yieldQty);
				let activeMinutes = 0;
				let passiveMinutes = 0;
				let totalLaborCost = 0;

				for (const cost of opCosts) {
					const dur = Number(cost.durationMinutes) || 0;
					const rate = Number(cost.ratePerHour) || 0;
					const effectiveDur = cost.isScalable ? dur * (qty / yieldQty) : dur * batches;
					if (cost.type === 'active') {
						activeMinutes += effectiveDur;
					} else {
						passiveMinutes += effectiveDur;
					}
					totalLaborCost += (effectiveDur / 60) * rate;
				}

				const roundedActive = Math.round(activeMinutes);
				const roundedPassive = Math.round(passiveMinutes);

				return {
					laborMinutes: roundedActive + roundedPassive,
					activeMinutes: roundedActive,
					passiveMinutes: roundedPassive,
					batchesNeeded: batches,
					laborCost: Math.round(totalLaborCost * 100) / 100
				};
			}

			// Fallback a tiempos legados en caso de que aún no tenga operationalCosts desglosados
			return {
				...calcLaborLegacy(
					qty,
					item.prepTimeMinutes,
					item.passiveTimeMinutes,
					item.yieldQuantity,
					item.isPrepTimeScalable,
					explicitBatches
				),
				laborCost: 0
			};
		};

		const productExplicitBatchesMap = new Map<string, number>();

		// 1. Explotar cada Producto Final demandado en pedidos futuros (respetando vencimientos por fecha de entrega)
		for (const [itemId, demandEntries] of productOrderDemandsMap.entries()) {
			const productItem = itemsById.get(itemId);
			if (!productItem) continue;

			const shelfLifePolicy = getShelfLifePolicy(productItem);
			const shelfLifeValue = getShelfLifeValue(productItem);
			const isImmediate = shelfLifePolicy === 'immediate';
			// Si preserveDisplayStock es true, no gastamos el stock físico del mostrador/vidriera.
			const isEffectiveImmediate = isImmediate || preserveDisplayStock;
			const usableStock = isImmediate ? 0 : getActiveUsableStock(productItem, now);
			const totalOrderedQty = demandEntries.reduce((acc, e) => acc + e.qty, 0);

			const deficitEntries: Array<{ deliveryDate: Date | null; qty: number }> = [];
			let totalDeficitQty = 0;

			if (isEffectiveImmediate) {
				for (const entry of demandEntries) {
					if (entry.qty > 1e-9) {
						deficitEntries.push({ deliveryDate: entry.deliveryDate, qty: entry.qty });
						totalDeficitQty += entry.qty;
					}
				}
			} else {
				const pool = createWorkingStockPool(productItem);
				for (const entry of demandEntries) {
					const { deficit } = consumeFromWorkingPool(pool, entry.qty, entry.deliveryDate);
					if (deficit > 1e-6) {
						deficitEntries.push({ deliveryDate: entry.deliveryDate, qty: deficit });
						totalDeficitQty += deficit;
					}
				}
			}

			const deficitQuantity = Number(totalDeficitQty.toFixed(3));
			const projectedBalance = isEffectiveImmediate
				? usableStock
				: deficitQuantity > 0
					? Number((-deficitQuantity).toFixed(3))
					: Number((usableStock - totalOrderedQty).toFixed(3));
			const isShortage = !isEffectiveImmediate && deficitQuantity > 0;

			const summary = recipeSummaries[productItem.id];
			const nodes = summary?.nodes ?? [];
			const yieldQty = productItem.yieldQuantity > 0 ? productItem.yieldQuantity : 1;
			const prodDivisible = isRecipeDivisible(productItem);

			// Calcular tandas necesarias por horizonte de entrega, reutilizando sobrantes de tandas fijas
			// solo mientras no venzan antes de la siguiente entrega (y nunca en 'immediate').
			let totalBatchesForProduct = 0;
			const productSurplusBatches: Array<{ remaining: number; expiresAtMs: number }> = [];

			for (const defEntry of deficitEntries) {
				let remDeficit = defEntry.qty;
				const entryTargetMs =
					defEntry.deliveryDate && Number.isFinite(defEntry.deliveryDate.getTime())
						? defEntry.deliveryDate.getTime()
						: null;

				if (!isImmediate && !prodDivisible) {
					for (const sb of productSurplusBatches) {
						if (remDeficit <= 1e-9) break;
						if (sb.remaining <= 1e-9) continue;
						if (entryTargetMs !== null && sb.expiresAtMs < entryTargetMs) continue;
						const take = Math.min(sb.remaining, remDeficit);
						sb.remaining = Math.max(0, sb.remaining - take);
						remDeficit = Math.max(0, remDeficit - take);
					}
				}

				if (remDeficit <= 1e-6) continue;

				const batchesForEntry = prodDivisible
					? remDeficit / yieldQty
					: Math.ceil((remDeficit - 1e-9) / yieldQty);
				totalBatchesForProduct += batchesForEntry;

				if (!isImmediate && !prodDivisible) {
					const surplus = Math.max(0, batchesForEntry * yieldQty - remDeficit);
					if (surplus > 1e-6) {
						const surplusExpIso = computeBatchExpiresAt(
							shelfLifePolicy,
							shelfLifeValue,
							defEntry.deliveryDate ?? now,
							timeZone
						);
						const surplusExpMs = surplusExpIso ? new Date(surplusExpIso).getTime() : Infinity;
						productSurplusBatches.push({
							remaining: surplus,
							expiresAtMs: Number.isFinite(surplusExpMs) ? surplusExpMs : Infinity
						});
					}
				}

				if (batchesForEntry > 0) {
					for (const node of nodes) {
						const comp = node.component;
						const reqInBase = convertQuantity(
							node.quantity * batchesForEntry,
							node.unit,
							comp.baseUnit
						);

						if (comp.type === 'prepared') {
							initialSubAssemblyDemands.push({
								itemId: comp.id,
								reqQty: reqInBase,
								deliveryDate: defEntry.deliveryDate
							});
						} else {
							pushRawDemand(comp.id, reqInBase, defEntry.deliveryDate);
						}
					}
				}
			}

			productExplicitBatchesMap.set(productItem.id, totalBatchesForProduct);

			const {
				laborMinutes: laborDeficit,
				batchesNeeded: batchesDeficit,
				laborCost: costDeficit
			} = calcLaborForItem(productItem, deficitQuantity, totalBatchesForProduct);

			const {
				laborMinutes: laborDemand,
				laborCost: costDemand
			} = calcLaborForItem(productItem, totalOrderedQty);

			productDemands.push({
				itemId: productItem.id,
				code: productItem.code,
				name: productItem.name,
				baseUnit: productItem.baseUnit,
				totalOrderedQty: Number(totalOrderedQty.toFixed(3)),
				currentProductStock: usableStock,
				projectedBalance,
				deficitQuantity,
				isShortage,
				shelfLifePolicy,
				shelfLifeValue,
				prepTimeMinutes: productItem.prepTimeMinutes,
				passiveTimeMinutes: productItem.passiveTimeMinutes,
				isPrepTimeScalable: productItem.isPrepTimeScalable,
				yieldQuantity: productItem.yieldQuantity,
				batchesNeededForDeficit: batchesDeficit,
				laborMinutesForDeficit: laborDeficit,
				laborMinutesTotalDemand: laborDemand,
				laborCostForDeficit: costDeficit,
				laborCostTotalDemand: costDemand
			});
		}

		// 2. Construir previsión de Sub-ensambles multinivel (N-niveles) y Materias Primas (respetando vencimientos por entrega)
		const subAssemblyForecast: PreorderForecastLine[] = [];
		const subAssemblyTotalDemandMap = new Map<string, number>();
		const subAssemblyWorkingPools = new Map<string, WorkingStockPool>();
		// Sobrantes generados por tandas fijas dentro de esta misma corrida de producción
		// (se reutilizan entre pedidos mientras no venzan antes de la entrega destino).
		const subAssemblyBatchSurplus = new Map<
			string,
			Array<{ remaining: number; expiresAtMs: number }>
		>();
		const subAssemblyTotalDeficitMap = new Map<string, number>();
		const subAssemblyBatchesMap = new Map<string, number>();

		// Cola cronológica para explosión multinivel (BFS priorizando entregas más tempranas)
		const subAssemblyQueue: Array<{
			itemId: string;
			reqQty: number;
			deliveryDate: Date | null;
		}> = [...initialSubAssemblyDemands].sort(
			(a, b) => getDateSortKey(a.deliveryDate) - getDateSortKey(b.deliveryDate)
		);

		let safetyLoopCounter = 0;
		const MAX_EXPLOSION_ITERATIONS = 1000;

		while (subAssemblyQueue.length > 0 && safetyLoopCounter < MAX_EXPLOSION_ITERATIONS) {
			safetyLoopCounter++;
			const itemToProcess = subAssemblyQueue.shift();
			if (!itemToProcess) break;
			const { itemId, reqQty, deliveryDate } = itemToProcess;
			const subItem = itemsById.get(itemId);
			if (!subItem) continue;

			// Acumular demanda bruta total de este elaborado
			subAssemblyTotalDemandMap.set(
				itemId,
				(subAssemblyTotalDemandMap.get(itemId) ?? 0) + reqQty
			);

			const subShelfLifePolicy = getShelfLifePolicy(subItem);
			const subShelfLifeValue = getShelfLifeValue(subItem);
			const isImmediate = subShelfLifePolicy === 'immediate';
			const isEffectiveImmediate = isImmediate || preserveDisplayStock;
			const targetMs =
				deliveryDate && Number.isFinite(deliveryDate.getTime()) ? deliveryDate.getTime() : null;

			let remainingNeed = reqQty;

			// 1) Reutilizar primero sobrante de tanda fija ya planificada en esta misma corrida (solo si no es 'immediate' y sigue vigente a deliveryDate)
			if (!isImmediate) {
				const surplusList = subAssemblyBatchSurplus.get(itemId);
				if (surplusList && surplusList.length > 0) {
					for (const sb of surplusList) {
						if (remainingNeed <= 1e-9) break;
						if (sb.remaining <= 1e-9) continue;
						if (targetMs !== null && sb.expiresAtMs < targetMs) continue;
						const usedSurplus = Math.min(sb.remaining, remainingNeed);
						sb.remaining = Math.max(0, sb.remaining - usedSurplus);
						remainingNeed = Math.max(0, remainingNeed - usedSurplus);
					}
				}
			}

			// 2) Si no es 'immediate' / Mantener vidriera, consumir FEFO del stock físico vigente en deliveryDate
			let deficitPortion = 0;
			if (isEffectiveImmediate) {
				deficitPortion = remainingNeed;
			} else if (remainingNeed > 1e-9) {
				let pool = subAssemblyWorkingPools.get(itemId);
				if (!pool) {
					pool = createWorkingStockPool(subItem);
					subAssemblyWorkingPools.set(itemId, pool);
				}
				const { deficit } = consumeFromWorkingPool(pool, remainingNeed, deliveryDate);
				deficitPortion = deficit;
			}

			// Si hay déficit, necesitamos fabricar esta porción y por tanto explotar su receta
			if (deficitPortion > 1e-6) {
				subAssemblyTotalDeficitMap.set(
					itemId,
					(subAssemblyTotalDeficitMap.get(itemId) ?? 0) + deficitPortion
				);

				const subSummary = recipeSummaries[itemId];
				const subNodes = subSummary?.nodes ?? [];
				const subYield = subItem.yieldQuantity > 0 ? subItem.yieldQuantity : 1;
				const subDivisible = isRecipeDivisible(subItem);
				const batchesForDeficit = subDivisible
					? deficitPortion / subYield
					: Math.ceil((deficitPortion - 1e-9) / subYield);
				subAssemblyBatchesMap.set(
					itemId,
					(subAssemblyBatchesMap.get(itemId) ?? 0) + batchesForDeficit
				);
				const autoProducedSub = batchesForDeficit * subYield;
				const surplusSub = Math.max(0, autoProducedSub - deficitPortion);
				if (!isImmediate && surplusSub > 1e-6) {
					const surplusExpIso = computeBatchExpiresAt(
						subShelfLifePolicy,
						subShelfLifeValue,
						deliveryDate ?? now,
						timeZone
					);
					const surplusExpMs = surplusExpIso ? new Date(surplusExpIso).getTime() : Infinity;
					const list = subAssemblyBatchSurplus.get(itemId) ?? [];
					list.push({
						remaining: surplusSub,
						expiresAtMs: Number.isFinite(surplusExpMs) ? surplusExpMs : Infinity
					});
					subAssemblyBatchSurplus.set(itemId, list);
				}

				let insertedSub = false;
				for (const node of subNodes) {
					const childComp = node.component;
					const childReqInBase = convertQuantity(
						node.quantity * batchesForDeficit,
						node.unit,
						childComp.baseUnit
					);

					if (childComp.type === 'raw_material') {
						pushRawDemand(childComp.id, childReqInBase, deliveryDate);
					} else if (childComp.type === 'prepared') {
						// Sub-ensamble anidado (Nivel 2, Nivel 3...): hereda la fecha de entrega del pedido padre
						subAssemblyQueue.push({
							itemId: childComp.id,
							reqQty: childReqInBase,
							deliveryDate
						});
						insertedSub = true;
					}
				}
				if (insertedSub && subAssemblyQueue.length > 1) {
					subAssemblyQueue.sort(
						(a, b) => getDateSortKey(a.deliveryDate) - getDateSortKey(b.deliveryDate)
					);
				}
			}
		}

		for (const [subId, reqQty] of subAssemblyTotalDemandMap.entries()) {
			const subItem = itemsById.get(subId);
			if (!subItem) continue;

			const shelfLifePolicy = getShelfLifePolicy(subItem);
			const shelfLifeValue = getShelfLifeValue(subItem);
			const isImmediate = shelfLifePolicy === 'immediate';
			const isEffectiveImmediate = isImmediate || preserveDisplayStock;
			const usableStock = isImmediate ? 0 : getActiveUsableStock(subItem, now);
			const deficitQuantity = isEffectiveImmediate
				? Number(reqQty.toFixed(3))
				: Number((subAssemblyTotalDeficitMap.get(subId) ?? 0).toFixed(3));
			const projectedBalance = isEffectiveImmediate
				? usableStock
				: deficitQuantity > 0
					? Number((-deficitQuantity).toFixed(3))
					: Number((usableStock - reqQty).toFixed(3));
			const isShortage = !isEffectiveImmediate && deficitQuantity > 0;
			const accumulatedBatches = subAssemblyBatchesMap.get(subId) ?? 0;

			const {
				laborMinutes: laborDeficit,
				batchesNeeded: batchesDeficit,
				laborCost: subCostDeficit
			} = calcLaborForItem(subItem, deficitQuantity, accumulatedBatches);

			const {
				laborMinutes: laborDemand,
				laborCost: subCostDemand
			} = calcLaborForItem(subItem, reqQty);

			subAssemblyForecast.push({
				itemId: subItem.id,
				code: subItem.code,
				name: subItem.name,
				type: subItem.type,
				baseUnit: subItem.baseUnit,
				currentStock: usableStock,
				minStock: isImmediate ? 0 : subItem.minStock,
				requiredQuantity: Number(reqQty.toFixed(3)),
				projectedBalance,
				deficitQuantity,
				isShortage,
				isBelowMinStock:
					!isImmediate && !isShortage && subItem.minStock > 0 && projectedBalance <= subItem.minStock,
				shelfLifePolicy,
				shelfLifeValue,
				prepTimeMinutes: subItem.prepTimeMinutes,
				passiveTimeMinutes: subItem.passiveTimeMinutes,
				isPrepTimeScalable: subItem.isPrepTimeScalable,
				yieldQuantity: subItem.yieldQuantity,
				batchesNeededForDeficit: batchesDeficit,
				laborMinutesForDeficit: laborDeficit,
				laborMinutesTotalDemand: laborDemand,
				laborCostForDeficit: subCostDeficit,
				laborCostTotalDemand: subCostDemand
			});
		}

		// Ordenar primero los que tienen déficit
		subAssemblyForecast.sort((a, b) => {
			if (a.isShortage !== b.isShortage) return a.isShortage ? -1 : 1;
			return a.projectedBalance - b.projectedBalance;
		});

		const rawMaterialForecast: PreorderRawMaterialLine[] = [];
		for (const [rawId, rawDemands] of rawMaterialDemandsMap.entries()) {
			const rawItem = itemsById.get(rawId);
			if (!rawItem) continue;

			const usableRawStock = getActiveUsableStock(rawItem, now);
			const reqQty = rawDemands.reduce((acc, d) => acc + d.qty, 0);
			const sortedDemands = [...rawDemands].sort(
				(a, b) => getDateSortKey(a.deliveryDate) - getDateSortKey(b.deliveryDate)
			);
			const rawPool = createWorkingStockPool(rawItem);
			let totalRawDeficit = 0;
			for (const entry of sortedDemands) {
				const { deficit } = consumeFromWorkingPool(rawPool, entry.qty, entry.deliveryDate);
				if (deficit > 1e-6) {
					totalRawDeficit += deficit;
				}
			}

			const deficitQuantity = Number(totalRawDeficit.toFixed(3));
			const committedQty = Number(reqQty.toFixed(3));
			const availableToPromise = roundStockQty(Math.max(0, usableRawStock - committedQty));
			const projectedBalance =
				deficitQuantity > 0
					? Number((-deficitQuantity).toFixed(3))
					: Number((usableRawStock - reqQty).toFixed(3));

			rawMaterialForecast.push({
				itemId: rawItem.id,
				code: rawItem.code,
				name: rawItem.name,
				type: rawItem.type,
				baseUnit: rawItem.baseUnit,
				currentStock: usableRawStock,
				minStock: rawItem.minStock,
				requiredQuantity: committedQty,
				projectedBalance,
				deficitQuantity,
				isShortage: deficitQuantity > 0,
				isBelowMinStock:
					deficitQuantity <= 0 && rawItem.minStock > 0 && projectedBalance <= rawItem.minStock,
				prepTimeMinutes: rawItem.prepTimeMinutes,
				isPrepTimeScalable: rawItem.isPrepTimeScalable,
				yieldQuantity: rawItem.yieldQuantity,
				batchesNeededForDeficit: 0,
				laborMinutesForDeficit: 0,
				laborMinutesTotalDemand: 0,
				committedQty,
				availableToPromise
			});
		}

		rawMaterialForecast.sort((a, b) => {
			if (a.isShortage !== b.isShortage) return a.isShortage ? -1 : 1;
			return a.projectedBalance - b.projectedBalance;
		});

		// Cálculo de tiempo: Activo (humano/operario), Pasivo (máquina/espera) y Ruta Crítica (paralelo)
		let totalActiveMinutesForDeficit = 0;
		let totalPassiveMinutesForDeficit = 0;
		let maxSinglePassiveMinutes = 0;

		for (const p of productDemands) {
			const item = itemsById.get(p.itemId);
			const explicitBatches = productExplicitBatchesMap.get(p.itemId);
			const { activeMinutes, passiveMinutes } = item
				? calcLaborForItem(item, p.deficitQuantity, explicitBatches)
				: calcLaborLegacy(
						p.deficitQuantity,
						p.prepTimeMinutes,
						p.passiveTimeMinutes,
						p.yieldQuantity,
						p.isPrepTimeScalable,
						explicitBatches
					);
			totalActiveMinutesForDeficit += activeMinutes;
			totalPassiveMinutesForDeficit += passiveMinutes;
			if (passiveMinutes > maxSinglePassiveMinutes) {
				maxSinglePassiveMinutes = passiveMinutes;
			}
		}

		for (const s of subAssemblyForecast) {
			const item = itemsById.get(s.itemId);
			const explicitBatches = subAssemblyBatchesMap.get(s.itemId);
			const { activeMinutes, passiveMinutes } = item
				? calcLaborForItem(item, s.deficitQuantity, explicitBatches)
				: calcLaborLegacy(
						s.deficitQuantity,
						s.prepTimeMinutes,
						s.passiveTimeMinutes,
						s.yieldQuantity,
						s.isPrepTimeScalable,
						explicitBatches
					);
			totalActiveMinutesForDeficit += activeMinutes;
			totalPassiveMinutesForDeficit += passiveMinutes;
			if (passiveMinutes > maxSinglePassiveMinutes) {
				maxSinglePassiveMinutes = passiveMinutes;
			}
		}

		const totalLaborMinutesForDeficit = totalActiveMinutesForDeficit + totalPassiveMinutesForDeficit;

		// Ruta Crítica (Lead Time realista):
		// El trabajo activo es secuencial, y aunque varios tiempos pasivos de distintos lotes se solapen con otras tareas,
		// al menos el último tramo pasivo (o el exceso de tiempo pasivo sobre el activo) se suma al tiempo real de entrega.
		const criticalPathMinutesForDeficit =
			totalLaborMinutesForDeficit > 0
				? Math.max(
						totalActiveMinutesForDeficit + maxSinglePassiveMinutes,
						totalPassiveMinutesForDeficit
					)
				: 0;

		const totalLaborMinutesTotalDemand =
			subAssemblyForecast.reduce((acc, i) => acc + (i.laborMinutesTotalDemand ?? 0), 0) +
			productDemands.reduce((acc, p) => acc + (p.laborMinutesTotalDemand ?? 0), 0);

		const totalLaborCostForDeficit =
			subAssemblyForecast.reduce((acc, i) => acc + (i.laborCostForDeficit ?? 0), 0) +
			productDemands.reduce((acc, p) => acc + (p.laborCostForDeficit ?? 0), 0);

		const totalLaborCostTotalDemand =
			subAssemblyForecast.reduce((acc, i) => acc + (i.laborCostTotalDemand ?? 0), 0) +
			productDemands.reduce((acc, p) => acc + (p.laborCostTotalDemand ?? 0), 0);

		return {
			horizon,
			pendingOrdersCount: pendingOrders.length,
			pendingPreorderLinesCount,
			productDemands,
			subAssemblyForecast,
			rawMaterialForecast,
			totalLaborMinutesForDeficit,
			totalLaborMinutesTotalDemand,
			totalActiveMinutesForDeficit,
			totalPassiveMinutesForDeficit,
			criticalPathMinutesForDeficit,
			totalLaborCostForDeficit: Math.round(totalLaborCostForDeficit * 100) / 100,
			totalLaborCostTotalDemand: Math.round(totalLaborCostTotalDemand * 100) / 100
		};
	}

	/**
	 * Calcula la asignación blanda (ATP / Available-to-Promise) por materia prima (`raw_material`):
	 * - `activeStock`: stock físico vigente (no vencido ni descartado).
	 * - `committedQty`: cantidad comprometida para cubrir todos los pedidos confirmados pendientes (`horizon: 'all'`).
	 * - `availableToPromise`: `max(0, activeStock - committedQty)`.
	 */
	async getRawMaterialAtpMap(
		businessId: string,
		now: Date = new Date()
	): Promise<Record<string, RawMaterialAtpInfo>> {
		const [allItems, forecast] = await Promise.all([
			this.itemRepo.findAllByBusiness(businessId),
			this.getPreorderForecast(businessId, false, 'all', now)
		]);

		const rawForecastById = new Map(forecast.rawMaterialForecast.map((r) => [r.itemId, r]));
		const directProductDemandById = new Map(forecast.productDemands.map((p) => [p.itemId, p]));

		const atpMap: Record<string, RawMaterialAtpInfo> = {};
		for (const item of allItems) {
			if (item.type !== 'raw_material') continue;
			const activeStock = getActiveUsableStock(item, now);
			const fromRecipes = rawForecastById.get(item.id)?.requiredQuantity ?? 0;
			const fromDirectSales = directProductDemandById.get(item.id)?.totalOrderedQty ?? 0;
			const committedQty = roundStockQty(fromRecipes + fromDirectSales);
			const availableToPromise = roundStockQty(Math.max(0, activeStock - committedQty));
			atpMap[item.id] = {
				activeStock,
				committedQty,
				availableToPromise
			};
		}

		return atpMap;
	}

	/**
	 * Calcula la disponibilidad comercial en mostrador + capacidad Counter JIT ("Venta al momento")
	 * y alertas ATP de materias primas comprometidas para cada producto comercial del negocio.
	 */
	async getProductAvailabilityMap(
		businessId: string,
		now: Date = new Date(),
		existingRawAtpMap?: Record<string, RawMaterialAtpInfo>
	): Promise<Record<string, ProductAvailabilityInfo>> {
		const [salesProducts, allItems, allRecipeLines, rawMaterialAtpMap] = await Promise.all([
			this.listSalesProducts(businessId),
			this.itemRepo.findAllByBusiness(businessId),
			this.recipeService.getAllRecipeLines(businessId),
			existingRawAtpMap
				? Promise.resolve(existingRawAtpMap)
				: this.getRawMaterialAtpMap(businessId, now)
		]);

		const itemsById = new Map<string, Item>(allItems.map((i) => [i.id, i]));
		const linesByParent = this.buildLinesByParentMap(allRecipeLines);
		const availabilityMap: Record<string, ProductAvailabilityInfo> = {};

		for (const product of salesProducts) {
			if (!hasProductStockTracking(product)) {
				availabilityMap[product.id] = {
					shelfStock: 0,
					maxProducibleNow: 0,
					hasImmediateComponent: false,
					atpWarningMaterials: []
				};
				continue;
			}

			if (hasDirectStockTracking(product)) {
				availabilityMap[product.id] = {
					shelfStock: getProductAvailableStock(product, now),
					maxProducibleNow: 0,
					hasImmediateComponent: false,
					atpWarningMaterials: []
				};
				continue;
			}

			const shelfStock = getProductAvailableStock(product, now);
			const hasImmediateComponent = product.components.some(
				(c) => c.item?.type === 'prepared' && isImmediateShelfLife(c.item)
			);
			const hasPreparedComponent = product.components.some((c) => c.item?.type === 'prepared');

			let maxProducibleNow = 0;
			if (hasPreparedComponent) {
				const firstExtraSim = this.simulateImmediateLinesFulfillment(
					[{ product, quantity: shelfStock + 1 }],
					itemsById,
					linesByParent,
					now
				);
				if (firstExtraSim.canFulfill) {
					let low = 1;
					let high = 2;
					while (high < 10000) {
						const sim = this.simulateImmediateLinesFulfillment(
							[{ product, quantity: shelfStock + high }],
							itemsById,
							linesByParent,
							now
						);
						if (!sim.canFulfill) break;
						low = high;
						high *= 2;
					}
					let best = low;
					let left = low;
					let right = Math.min(high - 1, 10000);
					while (left <= right) {
						const mid = Math.floor((left + right) / 2);
						const sim = this.simulateImmediateLinesFulfillment(
							[{ product, quantity: shelfStock + mid }],
							itemsById,
							linesByParent,
							now
						);
						if (sim.canFulfill) {
							best = mid;
							left = mid + 1;
						} else {
							right = mid - 1;
						}
					}
					maxProducibleNow = best;
				}
			}

			// Evaluar si vender 1 unidad inmediata hoy consume materias primas con ATP insuficiente frente a encargos confirmados
			const oneUnitSim = this.simulateImmediateLinesFulfillment(
				[{ product, quantity: 1 }],
				itemsById,
				linesByParent,
				now
			);
			const warningNamesSet = new Set<string>();
			for (const [rawId, reqQty] of oneUnitSim.rawConsumedMap.entries()) {
				if (reqQty <= 1e-9) continue;
				const atp = rawMaterialAtpMap[rawId];
				if (atp && atp.committedQty > 1e-9 && atp.availableToPromise + 1e-6 < reqQty) {
					const rawItem = itemsById.get(rawId);
					if (rawItem) warningNamesSet.add(rawItem.name);
				}
			}

			availabilityMap[product.id] = {
				shelfStock,
				maxProducibleNow,
				hasImmediateComponent,
				atpWarningMaterials: Array.from(warningNamesSet)
			};
		}

		return availabilityMap;
	}
}
