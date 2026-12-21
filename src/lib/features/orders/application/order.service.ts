import { runInTransaction } from '#lib/server/db/index';
import type { DomainEventBus, TransactionRunner } from '#lib/shared/kernel';
import {
	applyLotSizing,
	applyStockConsumption,
	applyStockRestoration,
	canItemBeMade,
	computeBatchExpiresAt,
	convertQuantity,
	getActiveUsableStock,
	getDirectUnitCost,
	getShelfLifePolicy,
	getShelfLifeValue,
	isBatchExpiredOrClosed,
	isImmediateShelfLife,
	isPhantomItem,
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
import type { OrderItemConfiguration } from '../domain/product-options.entity';
import type { RecipeService } from '#lib/features/recipes/application/recipe.service';
import {
	computeOrderStatusFromItems,
	computePaymentStatus,
	DEFAULT_BUSINESS_TIMEZONE,
	generateNextOrderNumber,
	getProductAvailableStock,
	hasDirectStockTracking,
	hasProductStockTracking,
	type ForecastHorizon,
	type CreateOrderInput,
	type CreateSalesProductInput,
	type OrderStatus,
	type OrderWithItems,
	type PaymentStatus,
	type PreorderForecastSummary,
	type ProductAvailabilityInfo,
	type RawMaterialAtpInfo,
	type SalesProduct,
	type SalesProductWithItems,
	type UpdateSalesProductInput
} from '../domain/order.entity';
import type { IOrderRepository } from '../domain/order.repository';
import {
	applyOptionDirectStockDelta,
	getSelectedOptionDirectStockTargets
} from '../domain/product-options.entity';
import type { CustomerService } from '#lib/features/customers/application/customer.service';
import { SalesCatalogService } from './sales-catalog.service';
import { OrderForecastService } from './order-forecast.service';
import {
	buildLinesByParentMap,
	simulateImmediateLinesFulfillment
} from './order-fulfillment-sim';

export class OrderService {
	private readonly txRunner: TransactionRunner;
	private readonly eventBus?: DomainEventBus;
	private readonly invalidateExpiryCache: (businessId: string) => void;
	private readonly catalogService: SalesCatalogService;
	private readonly forecastService: OrderForecastService;
	private readonly customerService?: CustomerService;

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
			invalidateExpiryCache?: (businessId: string) => void;
			salesCatalogService?: SalesCatalogService;
			orderForecastService?: OrderForecastService;
			customerService?: CustomerService;
		}
	) {
		this.txRunner = options?.runInTransaction ?? runInTransaction;
		this.eventBus = options?.eventBus;
		this.customerService = options?.customerService;
		this.invalidateExpiryCache = options?.invalidateExpiryCache ?? invalidateBusinessExpiryCache;
		this.catalogService =
			options?.salesCatalogService ??
			new SalesCatalogService(orderRepo, itemRepo, recipeService);
		this.forecastService =
			options?.orderForecastService ??
			new OrderForecastService(
				orderRepo,
				itemRepo,
				recipeService,
				this.catalogService,
				businessRepo
			);
	}

	async listSalesProducts(businessId: string): Promise<SalesProductWithItems[]> {
		return this.catalogService.listSalesProducts(businessId);
	}

	async createSalesProduct(input: CreateSalesProductInput): Promise<SalesProduct> {
		return this.catalogService.createSalesProduct(input);
	}

	async updateSalesProduct(
		id: string,
		businessId: string,
		input: UpdateSalesProductInput
	): Promise<SalesProduct> {
		return this.catalogService.updateSalesProduct(id, businessId, input);
	}

	async deleteSalesProduct(id: string, businessId: string): Promise<{ archived: boolean }> {
		return this.catalogService.deleteSalesProduct(id, businessId);
	}

	async toggleSalesProductShortcut(id: string, businessId: string): Promise<SalesProduct> {
		return this.catalogService.toggleSalesProductShortcut(id, businessId);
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
		const linesByParent = buildLinesByParentMap(allRecipeLines);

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
			configuration: OrderItemConfiguration | null;
		}> = [];

		let totalAmount = 0;
		const now = new Date();
		const immediateLinesToValidate: Array<{
			product: SalesProductWithItems;
			quantity: number;
			configuration?: OrderItemConfiguration | null;
		}> = [];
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

			const baseUnitCost = Number(
				(salesProduct.estimatedRecipeCost ?? salesProduct.directCost ?? 0).toFixed(2)
			);
			const lineConfig = line.configuration ?? null;
			const unitCost =
				lineConfig && (lineConfig.costOverride != null || (lineConfig.optionsCostDelta ?? 0) !== 0)
					? Math.max(
							0,
							Number(
								(
									(lineConfig.costOverride ?? baseUnitCost) +
									(lineConfig.optionsCostDelta ?? 0)
								).toFixed(2)
							)
						)
					: baseUnitCost;

			const fulfillmentType =
				line.fulfillmentType === 'preorder' ? 'preorder' : 'immediate';
			const status = fulfillmentType === 'preorder' ? 'pending_delivery' : 'delivered';

			const parsedLineDate =
				line.deliveryDate && Number.isFinite(new Date(line.deliveryDate).getTime())
					? new Date(line.deliveryDate)
					: null;
			const lineDeliveryDate =
				parsedLineDate ?? (fulfillmentType === 'preorder' ? fallbackOrderDeliveryDate : null);

			const effectiveConfig = line.configuration ?? null;
			const hasConfiguredComponents = Boolean(
				effectiveConfig?.resolvedComponents && effectiveConfig.resolvedComponents.length > 0
			);
			const effectiveProductForStock = effectiveConfig && hasConfiguredComponents
				? {
						...salesProduct,
						components: effectiveConfig.resolvedComponents.map((rc) => ({
							id: `${salesProduct.id}:${rc.itemId}`,
							lineRecipeCost: 0,
							salesProductId: salesProduct.id,
							itemId: rc.itemId,
							quantity: rc.quantity,
							item: itemsById.get(rc.itemId) ?? null
						}))
					}
				: salesProduct;

			if (fulfillmentType === 'immediate' && hasProductStockTracking(effectiveProductForStock)) {
				immediateLinesToValidate.push({
					product: effectiveProductForStock,
					quantity: line.quantity,
					configuration: effectiveConfig
				});
			}

			totalAmount += line.quantity * unitPrice;

			const rawNotes = line.notes?.trim() || '';
			const configSummary = effectiveConfig?.summaryText?.trim() || '';
			const combinedNotes =
				configSummary && !rawNotes.includes(configSummary)
					? rawNotes
						? `${configSummary} · ${rawNotes}`
						: configSummary
					: rawNotes || null;

			preparedLines.push({
				salesProductId: salesProduct.id,
				productName: salesProduct.name,
				quantity: line.quantity,
				unitPrice,
				unitCost,
				fulfillmentType,
				status,
				deliveryDate: lineDeliveryDate,
				notes: combinedNotes,
				configuration: effectiveConfig
			});
		}

		// Validar disponibilidad acumulada de todas las líneas inmediatas (stock en mostrador + producción JIT al momento)
		if (immediateLinesToValidate.length > 0) {
			const simResult = simulateImmediateLinesFulfillment(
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

		let resolvedCustomerId: string | null = input.customerId?.trim() || null;
		let resolvedCustomerName = input.customerName?.trim() || 'Cliente Mostrador';
		let resolvedCustomerPhone = input.customerPhone?.trim() || null;

		if (resolvedCustomerId && this.customerService) {
			const linkedCustomer = await this.customerService.getCustomerById(
				resolvedCustomerId,
				input.businessId
			);
			if (!linkedCustomer) {
				resolvedCustomerId = null;
			} else {
				if (
					!input.customerName?.trim() ||
					input.customerName.trim().toLowerCase() === 'cliente mostrador'
				) {
					resolvedCustomerName = linkedCustomer.name;
				}
				if (!resolvedCustomerPhone && linkedCustomer.phone) {
					resolvedCustomerPhone = linkedCustomer.phone;
				}
			}
		}

		const createdOrder = await this.orderRepo.createOrderWithItems(
			{
				businessId: input.businessId,
				orderNumber,
				customerId: resolvedCustomerId,
				customerPhone: resolvedCustomerPhone,
				customerName: resolvedCustomerName,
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

		return created;
	}

	/**
	 * Ejecuta el descuento de inventario real para una línea de orden y devuelve su costo FIFO real:
	 * - Si `useDisplayStock` es true (ej. venta inmediata o usar estantería/vidriera), primero consume del stock actual disponible del ítem.
	 * - Por la cantidad restante (o el 100% si es producción dedicada para encargo / Make-to-Order), ejecuta `produceItemBatch` (+Q de receta) y consume el lote (-Q).
	 */
	private async fulfillOrderLineInventory(
		businessId: string,
		line: {
			salesProductId: string;
			quantity: number;
			configuration?: OrderItemConfiguration | null;
		},
		useDisplayStock: boolean = false,
		options?: { orderId?: string | null; now?: Date }
	): Promise<{ totalActualCost: number; actualUnitCost: number }> {
		const now = options?.now ?? new Date();
		const configuredComponents = line.configuration?.resolvedComponents;
		const productComponents =
			configuredComponents && configuredComponents.length > 0
				? configuredComponents
				: await this.orderRepo.findSalesProductItemsByProductIds([line.salesProductId]);

		const prod = await this.orderRepo.findSalesProductById(line.salesProductId, businessId);
		const variantTargets = prod
			? getSelectedOptionDirectStockTargets(prod.optionGroups, line.configuration)
			: [];
		if (prod && variantTargets.length > 0) {
			const { nextOptionGroups, changed } = applyOptionDirectStockDelta(
				prod.optionGroups,
				variantTargets,
				-line.quantity
			);
			if (changed) {
				await this.orderRepo.updateSalesProduct(prod.id, businessId, {
					optionGroups: nextOptionGroups
				});
			}
		}

		if (productComponents.length === 0) {
			if (
				variantTargets.length === 0 &&
				prod &&
				typeof prod.directStock === 'number' &&
				Number.isFinite(prod.directStock)
			) {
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
		const allRecipeLinesForFulfill = await this.recipeService.getAllRecipeLines(businessId);
		const fulfillLinesByParent = buildLinesByParentMap(allRecipeLinesForFulfill);
		let totalActualCost = 0;

		for (const comp of productComponents) {
			const totalItemQty = roundStockQty(line.quantity * comp.quantity);
			if (totalItemQty <= 0) continue;

			const targetItem = lockedMap.get(comp.itemId) ?? (await this.itemRepo.findById(comp.itemId, businessId));
			if (!targetItem) continue;

			const targetHasRecipe = (fulfillLinesByParent.get(targetItem.id)?.length ?? 0) > 0;
			const targetIsMade = canItemBeMade(targetItem) && (targetHasRecipe || targetItem.replenishmentMode === 'make');
			const isImmediate = targetIsMade && (isImmediateShelfLife(targetItem) || isPhantomItem(targetItem));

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
				if (targetIsMade) {
					const batchQtyToProduce = isPhantomItem(targetItem)
						? toProduceQty
						: applyLotSizing(toProduceQty, targetItem);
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
								itemReplenishmentModeSnapshot: targetItem.replenishmentMode,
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

		this.invalidateExpiryCache(businessId);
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

		const linesByParent = buildLinesByParentMap(allRecipeLines);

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

			const targetHasRecipe = (linesByParent.get(targetItem.id)?.length ?? 0) > 0;
			const targetIsMade = canItemBeMade(targetItem) && (targetHasRecipe || targetItem.replenishmentMode === 'make');
			const isImmediate = targetIsMade && (isImmediateShelfLife(targetItem) || isPhantomItem(targetItem));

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
				if (targetIsMade) {
					const batchQtyToProduce = isPhantomItem(targetItem)
						? toProduceQty
						: applyLotSizing(toProduceQty, targetItem);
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
								itemReplenishmentModeSnapshot: targetItem.replenishmentMode,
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

		this.invalidateExpiryCache(businessId);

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
							itemReplenishmentModeSnapshot: 'make',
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
									canItemBeMade(targetItem)
										? ((await getRecipeSummaries())[targetItem.id]?.estimatedUnitCost ?? getDirectUnitCost(targetItem))
										: getDirectUnitCost(targetItem);
								unitCost = Math.round(Math.max(0, estimatedUnitCost) * 10000) / 10000;
								totalLossCost = Math.round(lossQty * unitCost * 100) / 100;
							}

							await this.stockLossRepo.create({
								businessId,
								itemId: targetItem?.id ?? null,
								itemCodeSnapshot: targetItem?.code ?? order.orderNumber,
								itemNameSnapshot: targetItem?.name ?? line.productName,
								itemReplenishmentModeSnapshot: targetItem?.replenishmentMode ?? 'make',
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
								? canItemBeMade(targetItem)
									? (summaries[targetItem.id]?.estimatedUnitCost ?? getDirectUnitCost(targetItem))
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
								itemReplenishmentModeSnapshot: entry.targetItem?.replenishmentMode ?? 'make',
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
				const prod = await this.orderRepo.findSalesProductById(line.salesProductId, businessId);
				const variantTargets = prod
					? getSelectedOptionDirectStockTargets(prod.optionGroups, line.configuration)
					: [];
				if (prod && variantTargets.length > 0) {
					const { nextOptionGroups, changed } = applyOptionDirectStockDelta(
						prod.optionGroups,
						variantTargets,
						line.quantity
					);
					if (changed) {
						await this.orderRepo.updateSalesProduct(prod.id, businessId, {
							optionGroups: nextOptionGroups
						});
					}
				}

				const productComponents = componentsByProductId.get(line.salesProductId) ?? [];
				if (productComponents.length === 0) {
					if (
						variantTargets.length === 0 &&
						prod &&
						typeof prod.directStock === 'number' &&
						Number.isFinite(prod.directStock)
					) {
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
					if (canItemBeMade(targetItem) && (isImmediateShelfLife(targetItem) || isPhantomItem(targetItem))) continue;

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

		this.invalidateExpiryCache(businessId);

		return (await this.orderRepo.findOrderById(orderId, businessId))!;
		});
	}

	async getPreorderForecast(
		businessId: string,
		preserveDisplayStock: boolean = false,
		horizon: ForecastHorizon = 'all',
		now: Date = new Date()
	): Promise<PreorderForecastSummary> {
		return this.forecastService.getPreorderForecast(businessId, preserveDisplayStock, horizon, now);
	}

	async getRawMaterialAtpMap(
		businessId: string,
		now: Date = new Date()
	): Promise<Record<string, RawMaterialAtpInfo>> {
		return this.forecastService.getRawMaterialAtpMap(businessId, now);
	}

	async getProductAvailabilityMap(
		businessId: string,
		now: Date = new Date(),
		existingRawAtpMap?: Record<string, RawMaterialAtpInfo>
	): Promise<Record<string, ProductAvailabilityInfo>> {
		return this.forecastService.getProductAvailabilityMap(businessId, now, existingRawAtpMap);
	}
}
