import { runInTransaction } from '#lib/server/db/index';
import { getPushNotificationService } from '#lib/features/notifications/application/push-notification.service';
import {
	applyStockConsumption,
	applyStockRestoration,
	convertQuantity,
	getDirectUnitCost,
	isRecipeDivisible,
	type Item
} from '#lib/features/items/domain/item.entity';
import type { IItemRepository } from '#lib/features/items/domain/item.repository';
import type { RecipeService } from '#lib/features/recipes/application/recipe.service';
import type { RecipeTreeNode } from '#lib/features/recipes/domain/recipe.entity';
import {
	computeOrderStatusFromItems,
	computePaymentStatus,
	doesOrderMatchHorizon,
	generateNextOrderNumber,
	generateNextSalesProductCode,
	getProductAvailableStock,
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
	type SalesProduct,
	type SalesProductComponentInput,
	type SalesProductComponentWithItem,
	type SalesProductWithItems,
	type UpdateSalesProductInput
} from '../domain/order.entity';
import type { IOrderRepository } from '../domain/order.repository';

export class OrderService {
	constructor(
		private readonly orderRepo: IOrderRepository,
		private readonly itemRepo: IItemRepository,
		private readonly recipeService: RecipeService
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

		return this.orderRepo.createSalesProduct({
			...input,
			code: normalizedCode,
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

		const updated = await this.orderRepo.updateSalesProduct(id, businessId, {
			...input,
			components: normalizedComponents,
			pricingTiers: input.pricingTiers !== undefined ? this.normalizePricingTiers(input.pricingTiers) : undefined
		});
		if (!updated) {
			throw new Error('No se pudo actualizar el producto de venta.');
		}
		return updated;
	}

	async deleteSalesProduct(id: string, businessId: string): Promise<void> {
		try {
			const ok = await this.orderRepo.deleteSalesProduct(id, businessId);
			if (!ok) {
				throw new Error('No se pudo eliminar el producto de venta.');
			}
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
				if (archived) return;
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

	async createOrder(input: CreateOrderInput): Promise<OrderWithItems> {
		if (!input.lines || input.lines.length === 0) {
			throw new Error('La orden debe contener al menos un producto.');
		}

		const created = await runInTransaction(async () => {
		const [existingOrders, salesProducts, allItems] = await Promise.all([
			this.orderRepo.findOrdersByBusiness(input.businessId),
			this.listSalesProducts(input.businessId),
			this.itemRepo.findAllByBusiness(input.businessId)
		]);

		const productsById = new Map(salesProducts.map((p) => [p.id, p]));
		const itemsById = new Map(allItems.map((i) => [i.id, i]));

		const orderNumber = generateNextOrderNumber(existingOrders.map((o) => o.orderNumber));

		const preparedLines: Array<{
			salesProductId: string;
			productName: string;
			quantity: number;
			unitPrice: number;
			unitCost: number;
			fulfillmentType: 'immediate' | 'preorder';
			status: 'delivered' | 'pending_delivery';
			notes: string | null;
		}> = [];

		let totalAmount = 0;
		const immediateComponentUsage = new Map<string, { item: Item; requiredQty: number }>();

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

			if (fulfillmentType === 'immediate' && hasProductStockTracking(salesProduct)) {
				const availableStock = getProductAvailableStock(salesProduct);
				if (availableStock < line.quantity) {
					throw new Error(
						`Stock insuficiente para venta de "${salesProduct.name}". Disponible en mostrador: ${availableStock} u, solicitado: ${line.quantity} u. Debe registrarse como orden por encargo o producirse stock primero.`
					);
				}

				// Acumular demanda de componentes compartidos entre varias líneas inmediatas de la misma orden
				for (const comp of salesProduct.components) {
					if (!comp.item || comp.quantity <= 0) continue;
					const existingUsage = immediateComponentUsage.get(comp.itemId);
					const addedQty = Number((line.quantity * comp.quantity).toFixed(4));
					const nextQty = Number(((existingUsage?.requiredQty ?? 0) + addedQty).toFixed(4));
					if (nextQty > comp.item.currentStock + 1e-4) {
						throw new Error(
							`Stock insuficiente de "${comp.item.name}" al combinar los productos de esta orden. Disponible: ${comp.item.currentStock}, solicitado en total: ${nextQty}.`
						);
					}
					immediateComponentUsage.set(comp.itemId, { item: comp.item, requiredQty: nextQty });
				}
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
				notes: line.notes?.trim() || null
			});
		}

		// Si la orden nace como no confirmada ('unconfirmed'), NO descuenta stock en este momento.
		// Solo descuenta stock si nace confirmada (default).
		const initialStatus: OrderStatus = input.status === 'unconfirmed'
			? 'unconfirmed'
			: computeOrderStatusFromItems(preparedLines);

		if (initialStatus !== 'unconfirmed') {
			// Descontar stock directamente para todos los componentes (Productos Finales) de las líneas que se venden/entregan en el momento ('immediate')
			for (const line of preparedLines) {
				if (line.fulfillmentType === 'immediate') {
					await this.fulfillOrderLineInventory(input.businessId, line, true);
				}
			}
		}

		const { paymentStatus, normalizedPaidAmount } = computePaymentStatus(
			totalAmount,
			input.paidAmount ?? 0,
			input.paymentStatus
		);

		const effectiveDeliveryDate =
			input.deliveryDate ??
			input.lines.find((l) => l.deliveryDate)?.deliveryDate ??
			null;

		return this.orderRepo.createOrderWithItems(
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
		});

		if (created.status === 'unconfirmed') {
			void getPushNotificationService().notifyUnconfirmedOrder({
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
	 * Ejecuta el descuento de inventario real para una línea de orden:
	 * - Si `useDisplayStock` es true (ej. venta inmediata o usar estantería/vidriera), primero consume del stock actual disponible del ítem.
	 * - Por la cantidad restante (o el 100% si es producción dedicada para encargo / Make-to-Order), ejecuta `produceItemBatch` (+Q de receta) y consume el lote (-Q).
	 */
	private async fulfillOrderLineInventory(
		businessId: string,
		line: { salesProductId: string; quantity: number },
		useDisplayStock: boolean = false
	): Promise<void> {
		const productComponents = await this.orderRepo.findSalesProductItemsByProductIds([
			line.salesProductId
		]);

		for (const comp of productComponents) {
			const totalItemQty = Number((line.quantity * comp.quantity).toFixed(4));
			if (totalItemQty <= 0) continue;

			const targetItem = await this.itemRepo.findById(comp.itemId, businessId);
			if (!targetItem) continue;

			const isMakeToOrder =
				targetItem.type === 'prepared' && Boolean(targetItem.recipeConfig?.isMakeToOrder);

			let fromStockQty = 0;
			if (useDisplayStock && !isMakeToOrder && targetItem.currentStock > 0) {
				fromStockQty = Math.min(targetItem.currentStock, totalItemQty);
			}
			const toProduceQty = Number((totalItemQty - fromStockQty).toFixed(4));

			if (fromStockQty > 0) {
				const nextStock = Math.max(
					0,
					Number((targetItem.currentStock - fromStockQty).toFixed(4))
				);
				let newBatches = targetItem.batches;
				let newRefCost = targetItem.referenceCost;
				if (targetItem.batches && targetItem.batches.length > 0) {
					const res = applyStockConsumption(
						targetItem.batches,
						fromStockQty,
						targetItem.referenceCost,
						targetItem.purchaseQuantity
					);
					newBatches = res.batches;
					newRefCost = res.newReferenceCost;
				}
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
					const surplusQty = Number(Math.max(0, batchQtyToProduce - toProduceQty).toFixed(4));

					const { parent: afterProduce } = await this.recipeService.produceItemBatch(
						businessId,
						comp.itemId,
						batchQtyToProduce,
						'Producción orden'
					);
					const finalStock = Math.max(
						0,
						Number((afterProduce.currentStock - toProduceQty).toFixed(4))
					);

					let cleanedBatches = afterProduce.batches ?? [];
					if (cleanedBatches.length > 0) {
						if (surplusQty > 1e-4) {
							const lastIdx = cleanedBatches.length - 1;
							cleanedBatches = cleanedBatches.map((b, idx) =>
								idx === lastIdx ? { ...b, remainingQuantity: surplusQty } : b
							);
						} else {
							cleanedBatches = cleanedBatches.slice(0, -1);
						}
					}

					await this.itemRepo.update(comp.itemId, businessId, {
						currentStock: finalStock,
						batches: cleanedBatches
					});
				} else {
					const currentRaw = await this.itemRepo.findById(comp.itemId, businessId);
					if (currentRaw) {
						if (currentRaw.currentStock + 1e-4 < toProduceQty) {
							throw new Error(
								`Stock insuficiente de "${currentRaw.name}": necesitas ${toProduceQty} ${currentRaw.baseUnit} y hay ${currentRaw.currentStock} ${currentRaw.baseUnit} disponibles.`
							);
						}
						const nextStock = Math.max(
							0,
							Number((currentRaw.currentStock - toProduceQty).toFixed(4))
						);
						let newBatches = currentRaw.batches;
						let newRefCost = currentRaw.referenceCost;
						if (currentRaw.batches && currentRaw.batches.length > 0) {
							const res = applyStockConsumption(
								currentRaw.batches,
								toProduceQty,
								currentRaw.referenceCost,
								currentRaw.purchaseQuantity
							);
							newBatches = res.batches;
							newRefCost = res.newReferenceCost;
						}
						await this.itemRepo.update(currentRaw.id, businessId, {
							currentStock: nextStock,
							referenceCost: newRefCost,
							batches: newBatches
						});
					}
				}
			}
		}
	}

	/**
	 * Marca una línea de encargo como "Lista para entregar" (`ready`), descontando en este instante
	 * sus insumos/sub-ensambles (o stock de estantería si `useDisplayStock` es true).
	 */
	async markOrderItemReady(
		businessId: string,
		orderId: string,
		lineId: string,
		useDisplayStock: boolean = true
	): Promise<OrderWithItems> {
		return runInTransaction(async () => {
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

		await this.fulfillOrderLineInventory(businessId, line, useDisplayStock);
		await this.orderRepo.updateOrderItemStatus(line.id, 'ready');

		return (await this.orderRepo.findOrderById(order.id, businessId))!;
		});
	}

	/**
	 * Produce en lote todas las líneas pendientes (`pending_delivery`) de un conjunto de órdenes,
	 * descontando los insumos/sub-ensambles y pasando las órdenes al estado "Listo para entregar" (`ready`).
	 */
	async produceOrdersBatch(
		businessId: string,
		orderIds: string[],
		useDisplayStock: boolean = true
	): Promise<{ processedOrdersCount: number; processedLinesCount: number }> {
		return runInTransaction(async () => {
		let processedOrdersCount = 0;
		let processedLinesCount = 0;

		const uniqueIds = Array.from(new Set(orderIds.filter(Boolean)));
		for (const orderId of uniqueIds) {
			const order = await this.orderRepo.findOrderById(orderId, businessId);
			if (!order || order.status !== 'pending') continue;

			const pendingLines = order.items.filter((i) => i.status === 'pending_delivery');
			if (pendingLines.length === 0) continue;

			for (const line of pendingLines) {
				await this.fulfillOrderLineInventory(businessId, line, useDisplayStock);
				await this.orderRepo.updateOrderItemStatus(line.id, 'ready');
				processedLinesCount++;
			}
			processedOrdersCount++;
		}

		return { processedOrdersCount, processedLinesCount };
		});
	}

	/**
	 * Completa/entrega una línea por encargo:
	 * - Si la línea aún estaba en `pending_delivery` (no había sido marcada como `ready`), ejecuta el descuento de inventario en este acto.
	 * - Si la línea ya estaba en `ready`, los insumos ya fueron descontados cuando se produjo, por lo que solo pasa a `delivered`.
	 */
	async deliverOrderItemJustInTime(
		businessId: string,
		orderId: string,
		lineId: string,
		useDisplayStock: boolean = true,
		markAsPaid: boolean = true
	): Promise<OrderWithItems> {
		return runInTransaction(async () => {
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
		if (line.status === 'pending_delivery') {
			await this.fulfillOrderLineInventory(businessId, line, useDisplayStock);
		}

		await this.orderRepo.updateOrderItemStatus(line.id, 'delivered');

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
		return runInTransaction(async () => {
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
		return runInTransaction(async () => {
		const order = await this.orderRepo.findOrderById(orderId, businessId);
		if (!order) {
			throw new Error('Orden no encontrada.');
		}
		if (order.status !== 'unconfirmed') {
			throw new Error('Esta orden ya fue confirmada previamente o está cancelada.');
		}

		// Descontar stock para las líneas inmediatas al momento de confirmar
		for (const line of order.items) {
			if (line.fulfillmentType === 'immediate' && line.status !== 'cancelled') {
				await this.fulfillOrderLineInventory(businessId, line, true);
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

	async cancelOrder(businessId: string, orderId: string): Promise<OrderWithItems> {
		return runInTransaction(async () => {
		const order = await this.orderRepo.findOrderById(orderId, businessId);
		if (!order) {
			throw new Error('Orden no encontrada.');
		}
		if (order.status === 'cancelled') {
			return order;
		}

		const wasConfirmed = order.status !== 'unconfirmed';

		for (const line of order.items) {
			if (wasConfirmed && (line.status === 'delivered' || line.status === 'ready')) {
				const productComponents = await this.orderRepo.findSalesProductItemsByProductIds([
					line.salesProductId
				]);
				for (const comp of productComponents) {
					const restoreQty = Number((line.quantity * comp.quantity).toFixed(4));
					if (restoreQty <= 0) continue;
					const targetItem = await this.itemRepo.findById(comp.itemId, businessId);
					if (!targetItem) continue;

					// Los ítems Make-to-Order (JIT a pedido) no llevan stock físico de mostrador:
					// reponerlos en `currentStock` crearía stock fantasma que nunca se consume.
					const isMakeToOrder =
						targetItem.type === 'prepared' && Boolean(targetItem.recipeConfig?.isMakeToOrder);
					if (isMakeToOrder) continue;

					const nextStock = Number((targetItem.currentStock + restoreQty).toFixed(4));
					let newBatches = targetItem.batches;
					let newRefCost = targetItem.referenceCost;
					if (newBatches && newBatches.length > 0) {
						const res = applyStockRestoration(
							newBatches,
							restoreQty,
							targetItem.referenceCost,
							targetItem.purchaseQuantity
						);
						newBatches = res.batches;
						newRefCost = res.newReferenceCost;
					}
					await this.itemRepo.update(targetItem.id, businessId, {
						currentStock: nextStock,
						referenceCost: newRefCost,
						batches: newBatches
					});
				}
			}

			if (line.status !== 'cancelled') {
				await this.orderRepo.updateOrderItemStatus(line.id, 'cancelled');
			}
		}

		await this.orderRepo.updateOrder(orderId, businessId, {
			status: 'cancelled'
		});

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
		horizon: ForecastHorizon = 'all'
	): Promise<PreorderForecastSummary> {
		const [orders, allItems, recipeSummaries, salesProducts] = await Promise.all([
			this.orderRepo.findOrdersByBusiness(businessId),
			this.itemRepo.findAllByBusiness(businessId),
			this.recipeService.getAllRecipeSummaries(businessId),
			this.listSalesProducts(businessId)
		]);

		const itemsById = new Map<string, Item>(allItems.map((i) => [i.id, i]));
		const salesProductsById = new Map(salesProducts.map((sp) => [sp.id, sp]));

		const now = new Date();

		const pendingOrders = orders.filter((o) => {
			if (o.status !== 'pending') return false;
			if (!o.items.some((i) => i.status === 'pending_delivery')) return false;
			return doesOrderMatchHorizon(o.deliveryDate, horizon, now);
		});

		const productDemandMap = new Map<string, number>();
		let pendingPreorderLinesCount = 0;

		for (const order of pendingOrders) {
			for (const line of order.items) {
				if (line.status === 'pending_delivery') {
					pendingPreorderLinesCount++;
					const sp = salesProductsById.get(line.salesProductId);
					if (!sp) continue;

					for (const comp of sp.components) {
						const itemQty = line.quantity * comp.quantity;
						productDemandMap.set(
							comp.itemId,
							(productDemandMap.get(comp.itemId) ?? 0) + itemQty
						);
					}
				}
			}
		}

		const productDemands: PreorderForecastSummary['productDemands'] = [];
		const subAssemblyRequiredMap = new Map<string, number>();
		const directRawRequiredMap = new Map<string, number>();

		const calcLaborLegacy = (
			qty: number,
			prepTime: number | undefined,
			passiveTime: number | undefined,
			yieldQty: number | undefined,
			scalable: boolean | undefined
		) => {
			const activeTime = prepTime && prepTime > 0 ? prepTime : 0;
			const passive = passiveTime && passiveTime > 0 ? passiveTime : 0;
			const totalTime = activeTime + passive;
			if (totalTime <= 0 || qty <= 0) {
				return { laborMinutes: 0, activeMinutes: 0, passiveMinutes: 0, batchesNeeded: 0 };
			}
			const y = yieldQty && yieldQty > 0 ? yieldQty : 1;
			if (scalable) {
				return {
					laborMinutes: Math.round((qty / y) * totalTime),
					activeMinutes: Math.round((qty / y) * activeTime),
					passiveMinutes: Math.round((qty / y) * passive),
					batchesNeeded: Number((qty / y).toFixed(2))
				};
			}
			const batches = Math.ceil(qty / y);
			return {
				laborMinutes: batches * totalTime,
				activeMinutes: batches * activeTime,
				passiveMinutes: batches * passive,
				batchesNeeded: batches
			};
		};

		const calcLaborForItem = (item: Item, qty: number) => {
			if (qty <= 0) {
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
				const batches = divisible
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
					item.isPrepTimeScalable
				),
				laborCost: 0
			};
		};

		// 1. Explotar cada Producto Final demandado en pedidos futuros
		for (const [itemId, totalOrderedQty] of productDemandMap.entries()) {
			const productItem = itemsById.get(itemId);
			if (!productItem) continue;

			const isMakeToOrder = Boolean(productItem.recipeConfig?.isMakeToOrder);
			// Si preserveDisplayStock es true, no gastamos el stock físico del mostrador/vidriera.
			const isEffectiveMTO = isMakeToOrder || preserveDisplayStock;
			const projectedBalance = isEffectiveMTO ? productItem.currentStock : Number((productItem.currentStock - totalOrderedQty).toFixed(3));
			const deficitQuantity = isEffectiveMTO
				? totalOrderedQty
				: (projectedBalance < 0 ? Math.abs(projectedBalance) : 0);
			const isShortage = !isEffectiveMTO && deficitQuantity > 0;

			const {
				laborMinutes: laborDeficit,
				activeMinutes: activeDeficit,
				passiveMinutes: passiveDeficit,
				batchesNeeded: batchesDeficit,
				laborCost: costDeficit
			} = calcLaborForItem(productItem, deficitQuantity);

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
				currentProductStock: productItem.currentStock,
				projectedBalance,
				deficitQuantity: Number(deficitQuantity.toFixed(3)),
				isShortage,
				isMakeToOrder,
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

			const summary = recipeSummaries[productItem.id];
			const nodes = summary?.nodes ?? [];
			const yieldQty = productItem.yieldQuantity > 0 ? productItem.yieldQuantity : 1;
			// Solo necesitamos fabricar y explotar la receta de la cantidad en DÉFICIT.
			// Si no está activado "Mantener Vidriera", las unidades cubiertas por el stock disponible
			// ya están hechas en el mostrador, por lo que NO deben volver a descontar harina, huevos ni sub-ensambles.
			const qtyToExplode = deficitQuantity;
			const prodDivisible = isRecipeDivisible(productItem);
			const batchesNeeded =
				qtyToExplode > 0
					? prodDivisible
						? qtyToExplode / yieldQty
						: Math.ceil((qtyToExplode - 1e-9) / yieldQty)
					: 0;

			if (batchesNeeded > 0) {
				for (const node of nodes) {
					const comp = node.component;
					const reqInBase = convertQuantity(
						node.quantity * batchesNeeded,
						node.unit,
						comp.baseUnit
					);

					if (comp.type === 'prepared') {
						subAssemblyRequiredMap.set(
							comp.id,
							(subAssemblyRequiredMap.get(comp.id) ?? 0) + reqInBase
						);
					} else {
						directRawRequiredMap.set(
							comp.id,
							(directRawRequiredMap.get(comp.id) ?? 0) + reqInBase
						);
					}
				}
			}
		}

		// 2. Construir previsión de Sub-ensambles multinivel (N-niveles) y Materias Primas
		const subAssemblyForecast: PreorderForecastLine[] = [];
		const subAssemblyTotalDemandMap = new Map<string, number>();
		const subAssemblyRemainingStock = new Map<string, number>();
		// Sobrantes generados por tandas fijas dentro de esta misma corrida de producción
		// (se reutilizan entre pedidos del lote incluso con preserveDisplayStock activo, sin tocar el mostrador).
		const subAssemblyBatchSurplus = new Map<string, number>();
		const subAssemblyTotalDeficitMap = new Map<string, number>();
		const totalRawRequiredMap = new Map<string, number>(directRawRequiredMap);

		// Cola para explosión multinivel (BFS)
		const subAssemblyQueue: Array<{ itemId: string; reqQty: number }> = [];
		for (const [subId, reqQty] of subAssemblyRequiredMap.entries()) {
			subAssemblyQueue.push({ itemId: subId, reqQty });
		}

		let safetyLoopCounter = 0;
		const MAX_EXPLOSION_ITERATIONS = 1000;

		while (subAssemblyQueue.length > 0 && safetyLoopCounter < MAX_EXPLOSION_ITERATIONS) {
			safetyLoopCounter++;
			const itemToProcess = subAssemblyQueue.shift();
			if (!itemToProcess) break;
			const { itemId, reqQty } = itemToProcess;
			const subItem = itemsById.get(itemId);
			if (!subItem) continue;

			// Acumular demanda bruta total de este elaborado
			subAssemblyTotalDemandMap.set(
				itemId,
				(subAssemblyTotalDemandMap.get(itemId) ?? 0) + reqQty
			);

			// Si es un producto Make-to-Order (a demanda, sin stock almacenable) o si preserveDisplayStock es true,
			// no consumimos el stock físico previo del mostrador, pero SÍ reutilizamos el sobrante de tandas fijas
			// generadas dentro de este mismo lote de pedidos.
			const isMakeToOrder = Boolean(subItem.recipeConfig?.isMakeToOrder);
			const isEffectiveMTO = isMakeToOrder || preserveDisplayStock;

			let remainingNeed = reqQty;

			// 1) Reutilizar primero sobrante de tanda fija ya planificada en esta misma corrida
			const existingSurplus = subAssemblyBatchSurplus.get(itemId) ?? 0;
			if (existingSurplus > 0) {
				const usedSurplus = Math.min(existingSurplus, remainingNeed);
				subAssemblyBatchSurplus.set(itemId, Math.max(0, existingSurplus - usedSurplus));
				remainingNeed = Math.max(0, remainingNeed - usedSurplus);
			}

			// 2) Si no es MTO / Mantener vidriera, consumir del stock existente de mostrador
			let deficitPortion = 0;
			if (isEffectiveMTO) {
				deficitPortion = remainingNeed;
			} else if (remainingNeed > 0) {
				const availableStock = subAssemblyRemainingStock.has(itemId)
					? subAssemblyRemainingStock.get(itemId)!
					: subItem.currentStock;

				if (availableStock >= remainingNeed) {
					subAssemblyRemainingStock.set(itemId, availableStock - remainingNeed);
				} else {
					deficitPortion = remainingNeed - availableStock;
					subAssemblyRemainingStock.set(itemId, 0);
				}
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
				const autoProducedSub = batchesForDeficit * subYield;
				const surplusSub = Math.max(0, autoProducedSub - deficitPortion);
				if (surplusSub > 1e-6) {
					subAssemblyBatchSurplus.set(
						itemId,
						(subAssemblyBatchSurplus.get(itemId) ?? 0) + surplusSub
					);
				}

				for (const node of subNodes) {
					const childComp = node.component;
					const childReqInBase = convertQuantity(
						node.quantity * batchesForDeficit,
						node.unit,
						childComp.baseUnit
					);

					if (childComp.type === 'raw_material') {
						totalRawRequiredMap.set(
							childComp.id,
							(totalRawRequiredMap.get(childComp.id) ?? 0) + childReqInBase
						);
					} else if (childComp.type === 'prepared') {
						// Sub-ensamble anidado (Nivel 2, Nivel 3...): se encola para calcular stock, demanda y mano de obra
						subAssemblyQueue.push({
							itemId: childComp.id,
							reqQty: childReqInBase
						});
					}
				}
			}
		}

		for (const [subId, reqQty] of subAssemblyTotalDemandMap.entries()) {
			const subItem = itemsById.get(subId);
			if (!subItem) continue;

			const isMakeToOrder = Boolean(subItem.recipeConfig?.isMakeToOrder);
			const isEffectiveMTO = isMakeToOrder || preserveDisplayStock;
			const projectedBalance = isEffectiveMTO ? subItem.currentStock : Number((subItem.currentStock - reqQty).toFixed(3));
			const deficitQuantity = isEffectiveMTO
				? reqQty
				: (subAssemblyTotalDeficitMap.get(subId) ?? (projectedBalance < 0 ? Math.abs(projectedBalance) : 0));
			const isShortage = !isEffectiveMTO && deficitQuantity > 0;

			const {
				laborMinutes: laborDeficit,
				activeMinutes: subActiveDeficit,
				passiveMinutes: subPassiveDeficit,
				batchesNeeded: batchesDeficit,
				laborCost: subCostDeficit
			} = calcLaborForItem(subItem, deficitQuantity);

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
				currentStock: subItem.currentStock,
				minStock: subItem.minStock,
				requiredQuantity: Number(reqQty.toFixed(3)),
				projectedBalance,
				deficitQuantity: Number(deficitQuantity.toFixed(3)),
				isShortage,
				isBelowMinStock:
					!isShortage && subItem.minStock > 0 && projectedBalance <= subItem.minStock,
				isMakeToOrder,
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

		const rawMaterialForecast: PreorderForecastLine[] = [];
		for (const [rawId, reqQty] of totalRawRequiredMap.entries()) {
			const rawItem = itemsById.get(rawId);
			if (!rawItem) continue;

			const projectedBalance = Number((rawItem.currentStock - reqQty).toFixed(3));
			const deficitQuantity = projectedBalance < 0 ? Math.abs(projectedBalance) : 0;

			rawMaterialForecast.push({
				itemId: rawItem.id,
				code: rawItem.code,
				name: rawItem.name,
				type: rawItem.type,
				baseUnit: rawItem.baseUnit,
				currentStock: rawItem.currentStock,
				minStock: rawItem.minStock,
				requiredQuantity: Number(reqQty.toFixed(3)),
				projectedBalance,
				deficitQuantity: Number(deficitQuantity.toFixed(3)),
				isShortage: deficitQuantity > 0,
				isBelowMinStock:
					deficitQuantity <= 0 && rawItem.minStock > 0 && projectedBalance <= rawItem.minStock,
				prepTimeMinutes: rawItem.prepTimeMinutes,
				isPrepTimeScalable: rawItem.isPrepTimeScalable,
				yieldQuantity: rawItem.yieldQuantity,
				batchesNeededForDeficit: 0,
				laborMinutesForDeficit: 0,
				laborMinutesTotalDemand: 0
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
			const { activeMinutes, passiveMinutes } = item
				? calcLaborForItem(item, p.deficitQuantity)
				: calcLaborLegacy(
						p.deficitQuantity,
						p.prepTimeMinutes,
						p.passiveTimeMinutes,
						p.yieldQuantity,
						p.isPrepTimeScalable
					);
			totalActiveMinutesForDeficit += activeMinutes;
			totalPassiveMinutesForDeficit += passiveMinutes;
			if (passiveMinutes > maxSinglePassiveMinutes) {
				maxSinglePassiveMinutes = passiveMinutes;
			}
		}

		for (const s of subAssemblyForecast) {
			const item = itemsById.get(s.itemId);
			const { activeMinutes, passiveMinutes } = item
				? calcLaborForItem(item, s.deficitQuantity)
				: calcLaborLegacy(
						s.deficitQuantity,
						s.prepTimeMinutes,
						s.passiveTimeMinutes,
						s.yieldQuantity,
						s.isPrepTimeScalable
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
}
