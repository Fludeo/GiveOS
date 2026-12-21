import { v7 as uuidv7 } from 'uuid';
import { runInTransaction } from '#lib/server/db/index';
import type { TransactionRunner } from '#lib/shared/kernel';
import { DEFAULT_BUSINESS_TIMEZONE } from '#lib/shared/kernel/timezone';
import type { IBusinessRepository } from '#lib/features/businesses/domain/business.repository';
import {
	applyStockConsumption,
	calculateRecipeOperationalSummary,
	computeBatchExpiresAt,
	getActiveUsableStock,
	getDirectUnitCost,
	getShelfLifePolicy,
	getShelfLifeValue,
	isBatchExpiredOrClosed,
	reconcileStockWithBatches,
	roundStockQty,
	trimStockBatches,
	type Item,
	type ItemStockBatch
} from '#lib/features/items/domain/item.entity';
import type { IItemRepository } from '#lib/features/items/domain/item.repository';
import type { IStockLossRepository } from '#lib/features/items/domain/stock-loss.repository';
import { invalidateBusinessExpiryCache } from '#lib/features/items/application/item.service';
import type { IOrderRepository } from '#lib/features/orders/domain/order.repository';
import type { SalesCatalogService } from '#lib/features/orders/application/sales-catalog.service';
import type { IRecipeRepository } from '#lib/features/recipes/domain/recipe.repository';
import {
	calculateMrp,
	computeBomDepthMap,
	flattenDirectConsumption,
	type MrpOverride,
	type MrpPlanResult,
	type MrpPreorderItemInput
} from '../domain/mrp-engine';
import type {
	CompleteProductionOrderInput,
	ProductionConsumedEntry,
	ProductionOrder,
	ProductionOrderMissingComponent,
	ProductionOrderWithDetails,
	TheoreticalConsumptionLine
} from '../domain/production-order.entity';
import type { IProductionOrderRepository } from '../domain/production-order.repository';

function getWeekdayAndDateKey(
	date: Date,
	timeZone: string
): { weekday: string; dateKey: string } | null {
	try {
		const parts = new Intl.DateTimeFormat('en-US', {
			timeZone,
			weekday: 'short',
			year: 'numeric',
			month: '2-digit',
			day: '2-digit'
		}).formatToParts(date);
		const weekday = parts.find((p) => p.type === 'weekday')?.value;
		const year = parts.find((p) => p.type === 'year')?.value;
		const month = parts.find((p) => p.type === 'month')?.value;
		const day = parts.find((p) => p.type === 'day')?.value;
		if (weekday && year && month && day) {
			return { weekday, dateKey: `${year}-${month}-${day}` };
		}
	} catch {
		// Fallback below
	}
	return null;
}

export class ProductionOrderService {
	private readonly txRunner: TransactionRunner;
	private readonly invalidateExpiryCache: (businessId: string) => void;

	constructor(
		private readonly productionOrderRepo: IProductionOrderRepository,
		private readonly itemRepo: IItemRepository,
		private readonly recipeRepo: IRecipeRepository,
		private readonly orderRepo: IOrderRepository,
		private readonly salesCatalogService: Pick<SalesCatalogService, 'listSalesProducts'>,
		private readonly stockLossRepo?: IStockLossRepository,
		private readonly businessRepo?: IBusinessRepository,
		options?: {
			runInTransaction?: TransactionRunner;
			invalidateExpiryCache?: (businessId: string) => void;
		}
	) {
		this.txRunner = options?.runInTransaction ?? runInTransaction;
		this.invalidateExpiryCache = options?.invalidateExpiryCache ?? invalidateBusinessExpiryCache;
	}

	/**
	 * Calcula el promedio histórico de unidades vendidas por `salesProductId`
	 * para el mismo día de la semana de `targetDate` (en la zona horaria del negocio).
	 */
	async getHistoricalForecastPrefill(
		businessId: string,
		targetDate: Date,
		lookbackWeeks: number = 8
	): Promise<Record<string, number>> {
		const [orders, business] = await Promise.all([
			this.orderRepo.findOrdersByBusiness(businessId),
			this.businessRepo ? this.businessRepo.findById(businessId) : Promise.resolve(null)
		]);
		const timeZone = business?.settings?.timezone || DEFAULT_BUSINESS_TIMEZONE;
		const targetInfo = getWeekdayAndDateKey(targetDate, timeZone);
		if (!targetInfo) return {};

		const cutoffMs = targetDate.getTime() - lookbackWeeks * 7 * 86_400_000;
		const matchingDays = new Set<string>();
		const totalsByProduct = new Map<string, number>();

		for (const order of orders) {
			if (order.status === 'cancelled' || order.status === 'unconfirmed') continue;
			const orderDate = order.deliveryDate ?? order.createdAt;
			if (!orderDate) continue;
			const d = new Date(orderDate);
			if (Number.isNaN(d.getTime()) || d.getTime() < cutoffMs) continue;

			const info = getWeekdayAndDateKey(d, timeZone);
			if (!info || info.weekday !== targetInfo.weekday) continue;

			matchingDays.add(info.dateKey);
			for (const item of order.items) {
				if (item.status === 'cancelled') continue;
				totalsByProduct.set(
					item.salesProductId,
					(totalsByProduct.get(item.salesProductId) ?? 0) + item.quantity
				);
			}
		}

		const divisor = matchingDays.size;
		if (divisor <= 0) return {};

		const averages: Record<string, number> = {};
		for (const [productId, total] of totalsByProduct.entries()) {
			const avg = Math.round((total / divisor) * 100) / 100;
			if (avg > 0) averages[productId] = avg;
		}
		return averages;
	}

	async loadPlanningContext(businessId: string, targetDate: Date) {
		const [items, recipeLines, salesProducts, orders, openProductionOrders, business] =
			await Promise.all([
				this.itemRepo.findAllByBusiness(businessId),
				this.recipeRepo.findAllLinesByBusiness(businessId),
				this.salesCatalogService.listSalesProducts(businessId),
				this.orderRepo.findOrdersByBusiness(businessId),
				this.productionOrderRepo.findOpenByBusiness(businessId),
				this.businessRepo ? this.businessRepo.findById(businessId) : Promise.resolve(null)
			]);

		const targetMs = targetDate.getTime();
		const preorderItems: MrpPreorderItemInput[] = [];

		for (const order of orders) {
			if (order.status !== 'pending') continue;
			const orderDeliveryDate = order.deliveryDate ? new Date(order.deliveryDate) : null;
			for (const line of order.items) {
				if (line.fulfillmentType !== 'preorder' || line.status !== 'pending_delivery') continue;
				const effectiveDate = line.deliveryDate ? new Date(line.deliveryDate) : orderDeliveryDate;
				if (effectiveDate) {
					const ms = effectiveDate.getTime();
					if (Number.isFinite(ms) && ms > targetMs) continue;
				}
				preorderItems.push({
					orderItemId: line.id,
					salesProductId: line.salesProductId,
					quantity: line.quantity,
					deliveryDate: effectiveDate,
					configuration: line.configuration ?? null
				});
			}
		}

		return {
			items,
			recipeLines,
			salesProducts,
			preorderItems,
			openProductionOrders,
			timeZone: business?.settings?.timezone || DEFAULT_BUSINESS_TIMEZONE
		};
	}

	async calculateMrpPlan(
		businessId: string,
		params: {
			targetDate: Date;
			ephemeralForecast?: Record<string, number>;
			overrides?: Record<string, MrpOverride>;
			includeZeroDemandMinStock?: boolean;
			now?: Date;
		}
	): Promise<MrpPlanResult> {
		const ctx = await this.loadPlanningContext(businessId, params.targetDate);
		return calculateMrp({
			items: ctx.items,
			recipeLines: ctx.recipeLines,
			salesProducts: ctx.salesProducts,
			preorderItems: ctx.preorderItems,
			ephemeralForecast: params.ephemeralForecast ?? {},
			openProductionOrders: ctx.openProductionOrders,
			targetDate: params.targetDate,
			now: params.now ?? new Date(),
			includeZeroDemandMinStock: params.includeZeroDemandMinStock ?? false,
			overrides: params.overrides ?? {}
		});
	}

	async confirmMrpPlan(
		businessId: string,
		params: {
			targetDate: Date;
			ephemeralForecast?: Record<string, number>;
			overrides?: Record<string, MrpOverride>;
			includeZeroDemandMinStock?: boolean;
			notes?: string | null;
			now?: Date;
		}
	): Promise<{
		planningBatchId: string;
		createdOrders: ProductionOrder[];
		shoppingList: MrpPlanResult['shoppingList'];
		totalEstimatedPurchaseCost: number;
	}> {
		return this.txRunner(async () => {
			const plan = await this.calculateMrpPlan(businessId, params);
			const planningBatchId = uuidv7();
			const rowsToCreate = plan.productionRows.filter((r) => r.plannedQuantity > 0);
			const hasForecast = Object.values(params.ephemeralForecast ?? {}).some((q) => Number(q) > 0);
			const source = hasForecast ? 'forecast' : 'preorder';

			const createdOrders = await this.productionOrderRepo.createMany(
				rowsToCreate.map((row) => ({
					businessId,
					itemId: row.itemId,
					plannedQuantity: row.plannedQuantity,
					status: 'planned' as const,
					source,
					planningBatchId,
					scheduledFor: params.targetDate,
					notes: params.notes?.trim() || `Planificado MRP (${row.code})`
				}))
			);

			return {
				planningBatchId,
				createdOrders,
				shoppingList: plan.shoppingList,
				totalEstimatedPurchaseCost: plan.totalEstimatedPurchaseCost
			};
		});
	}

	async previewManualProductionOrder(
		businessId: string,
		params: {
			itemId: string;
			quantity: number;
			scheduledFor?: Date | null;
			now?: Date;
		}
	): Promise<{
		subOrders: MrpPlanResult['productionRows'];
		shoppingList: MrpPlanResult['shoppingList'];
		totalEstimatedPurchaseCost: number;
	}> {
		const targetDate = params.scheduledFor ?? new Date();
		const ctx = await this.loadPlanningContext(businessId, targetDate);
		const plan = calculateMrp({
			items: ctx.items,
			recipeLines: ctx.recipeLines,
			salesProducts: ctx.salesProducts,
			preorderItems: [],
			ephemeralForecast: {},
			manualItemDemands: [{ itemId: params.itemId, quantity: params.quantity }],
			openProductionOrders: ctx.openProductionOrders,
			targetDate,
			now: params.now ?? new Date(),
			includeZeroDemandMinStock: false,
			overrides: {
				[params.itemId]: { quantity: params.quantity, mode: 'make' }
			}
		});

		const subOrders = plan.productionRows.filter(
			(r) => r.itemId !== params.itemId && r.plannedQuantity > 0
		);

		return {
			subOrders,
			shoppingList: plan.shoppingList,
			totalEstimatedPurchaseCost: plan.totalEstimatedPurchaseCost
		};
	}

	async createManualProductionOrder(
		businessId: string,
		params: {
			itemId: string;
			quantity: number;
			scheduledFor?: Date | null;
			notes?: string | null;
			generateSubOrders?: boolean;
			now?: Date;
		}
	): Promise<{
		parentOrder: ProductionOrder;
		subOrders: ProductionOrder[];
	}> {
		if (!Number.isFinite(params.quantity) || params.quantity <= 0) {
			throw new Error('La cantidad planificada debe ser mayor a 0.');
		}

		return this.txRunner(async () => {
			const item = await this.itemRepo.findById(params.itemId, businessId);
			if (!item) {
				throw new Error('El artículo seleccionado no existe en este negocio.');
			}

			const scheduledFor = params.scheduledFor ?? new Date();
			const preview =
				params.generateSubOrders !== false
					? await this.previewManualProductionOrder(businessId, {
							itemId: params.itemId,
							quantity: params.quantity,
							scheduledFor,
							now: params.now
						})
					: null;

			const parentOrder = await this.productionOrderRepo.create({
				businessId,
				itemId: params.itemId,
				plannedQuantity: roundStockQty(params.quantity),
				status: 'planned',
				source: 'manual',
				scheduledFor,
				notes: params.notes?.trim() || null
			});

			let subOrders: ProductionOrder[] = [];
			if (preview && preview.subOrders.length > 0) {
				subOrders = await this.productionOrderRepo.createMany(
					preview.subOrders.map((sub) => ({
						businessId,
						itemId: sub.itemId,
						plannedQuantity: sub.plannedQuantity,
						status: 'planned' as const,
						source: 'manual' as const,
						parentProductionOrderId: parentOrder.id,
						scheduledFor,
						notes: `Sub-orden generada para ${item.name}`
					}))
				);
			}

			return { parentOrder, subOrders };
		});
	}

	async listProductionOrdersWithReadiness(
		businessId: string,
		now: Date = new Date()
	): Promise<ProductionOrderWithDetails[]> {
		const [orders, items, recipeLines] = await Promise.all([
			this.productionOrderRepo.findByBusiness(businessId),
			this.itemRepo.findAllByBusiness(businessId),
			this.recipeRepo.findAllLinesByBusiness(businessId)
		]);

		const itemsById = new Map<string, Item>(items.map((i) => [i.id, i]));
		const linesByParent = new Map<string, typeof recipeLines>();
		for (const line of recipeLines) {
			const list = linesByParent.get(line.parentItemId) ?? [];
			list.push(line);
			linesByParent.set(line.parentItemId, list);
		}
		const depthMap = computeBomDepthMap(items, recipeLines);

		const detailed: ProductionOrderWithDetails[] = orders.map((order) => {
			const item = itemsById.get(order.itemId) ?? null;
			const bomDepth = depthMap.get(order.itemId) ?? 0;

			let missingComponents: ProductionOrderMissingComponent[] = [];
			if (order.status === 'planned' || order.status === 'in_progress') {
				const remaining = Math.max(0, order.plannedQuantity - order.producedQuantity);
				const reqMap = flattenDirectConsumption(
					order.itemId,
					remaining,
					itemsById,
					linesByParent
				);
				for (const [compId, reqQty] of reqMap.entries()) {
					const comp = itemsById.get(compId);
					if (!comp) continue;
					const avail = getActiveUsableStock(comp, now);
					if (avail + 1e-4 < reqQty) {
						missingComponents.push({
							itemId: comp.id,
							itemCode: comp.code,
							itemName: comp.name,
							baseUnit: comp.baseUnit,
							requiredQuantity: reqQty,
							availableQuantity: avail,
							shortageQuantity: roundStockQty(reqQty - avail)
						});
					}
				}
			}

			return {
				...order,
				item,
				bomDepth,
				readiness: {
					status: missingComponents.length === 0 ? 'ready' : 'waiting_components',
					missingComponents
				}
			};
		});

		// Orden Bottom-Up para órdenes activas: menor bomDepth primero (sub-ensambles antes que padres)
		detailed.sort((a, b) => {
			const aOpen = a.status === 'planned' || a.status === 'in_progress' ? 0 : 1;
			const bOpen = b.status === 'planned' || b.status === 'in_progress' ? 0 : 1;
			if (aOpen !== bOpen) return aOpen - bOpen;
			if (aOpen === 0) {
				if (a.bomDepth !== b.bomDepth) return a.bomDepth - b.bomDepth;
				const aTime = a.scheduledFor ? new Date(a.scheduledFor).getTime() : Infinity;
				const bTime = b.scheduledFor ? new Date(b.scheduledFor).getTime() : Infinity;
				if (aTime !== bTime) return aTime - bTime;
				return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
			}
			return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
		});

		return detailed;
	}

	async getTheoreticalConsumption(
		businessId: string,
		productionOrderId: string,
		targetProducedQty?: number,
		now: Date = new Date()
	): Promise<TheoreticalConsumptionLine[]> {
		const [po, items, recipeLines] = await Promise.all([
			this.productionOrderRepo.findById(productionOrderId, businessId),
			this.itemRepo.findAllByBusiness(businessId),
			this.recipeRepo.findAllLinesByBusiness(businessId)
		]);
		if (!po) {
			throw new Error('Orden de producción no encontrada.');
		}

		const itemsById = new Map<string, Item>(items.map((i) => [i.id, i]));
		const linesByParent = new Map<string, typeof recipeLines>();
		for (const line of recipeLines) {
			const list = linesByParent.get(line.parentItemId) ?? [];
			list.push(line);
			linesByParent.set(line.parentItemId, list);
		}

		const qty =
			targetProducedQty !== undefined && targetProducedQty > 0
				? targetProducedQty
				: Math.max(0, po.plannedQuantity - po.producedQuantity);

		const reqMap = flattenDirectConsumption(po.itemId, qty, itemsById, linesByParent);
		const result: TheoreticalConsumptionLine[] = [];
		for (const [itemId, theoreticalQuantity] of reqMap.entries()) {
			const item = itemsById.get(itemId);
			if (!item) continue;
			result.push({
				itemId: item.id,
				itemCode: item.code,
				itemName: item.name,
				baseUnit: item.baseUnit,
				theoreticalQuantity,
				availableStock: getActiveUsableStock(item, now),
				unitCost: getDirectUnitCost(item)
			});
		}
		return result;
	}

	async startProductionOrder(businessId: string, id: string): Promise<ProductionOrder> {
		const existing = await this.productionOrderRepo.findById(id, businessId);
		if (!existing) throw new Error('Orden de producción no encontrada.');
		if (existing.status !== 'planned') {
			throw new Error('Solo se pueden iniciar órdenes en estado Planificada.');
		}
		const updated = await this.productionOrderRepo.update(id, businessId, {
			status: 'in_progress'
		});
		if (!updated) throw new Error('No se pudo iniciar la orden de producción.');
		return updated;
	}

	async cancelProductionOrder(businessId: string, id: string): Promise<ProductionOrder> {
		const existing = await this.productionOrderRepo.findById(id, businessId);
		if (!existing) throw new Error('Orden de producción no encontrada.');
		if (existing.status === 'completed' || existing.status === 'cancelled') {
			throw new Error('No se puede cancelar una orden ya completada o cancelada.');
		}
		const updated = await this.productionOrderRepo.update(id, businessId, {
			status: 'cancelled'
		});
		if (!updated) throw new Error('No se pudo cancelar la orden de producción.');
		return updated;
	}

	/**
	 * Cierre atómico con concurrencia segura:
	 * 1. Bloquea `production_orders` con `SELECT ... FOR UPDATE`.
	 * 2. Bloquea todos los `items` involucrados (destino + consumos + mermas) ordenados por `id ASC`.
	 * 3. Descuenta consumos reales (FEFO/FIFO), guarda `consumedSnapshot`, suma `producedQuantity` al ítem destino
	 *    con su nuevo batch y costo unitario real calculado, y registra eventuales descartes en `stock_losses`
	 *    con `idempotencyKey`.
	 */
	async completeProductionOrder(
		businessId: string,
		input: CompleteProductionOrderInput
	): Promise<{
		productionOrder: ProductionOrder;
		targetItem: Item;
		generatedBatch: ItemStockBatch;
	}> {
		const producedQty = Number(input.producedQuantity);
		if (!Number.isFinite(producedQty) || producedQty <= 0) {
			throw new Error('La cantidad realmente producida debe ser mayor a 0.');
		}

		const now = input.now ?? new Date();

		const result = await this.txRunner(async () => {
			const po = await this.productionOrderRepo.findByIdForUpdate(
				input.productionOrderId,
				businessId
			);
			if (!po) {
				throw new Error('Orden de producción no encontrada.');
			}
			if (po.status !== 'planned' && po.status !== 'in_progress') {
				throw new Error('Esta orden de producción ya fue cerrada o cancelada.');
			}

			const [recipeLines, business] = await Promise.all([
				this.recipeRepo.findAllLinesByBusiness(businessId),
				this.businessRepo ? this.businessRepo.findById(businessId) : Promise.resolve(null)
			]);
			const timezone = business?.settings?.timezone || DEFAULT_BUSINESS_TIMEZONE;

			// Recolectar todos los IDs de ítems a bloquear en orden determinístico (id ASC)
			const idsToLock = new Set<string>([po.itemId]);
			for (const c of input.actualConsumptions ?? []) {
				if (c.itemId) idsToLock.add(c.itemId);
			}
			for (const s of input.scraps ?? []) {
				if (s.itemId) idsToLock.add(s.itemId);
			}

			const lockedItems = await this.itemRepo.findByIdsForUpdate(
				Array.from(idsToLock).sort(),
				businessId
			);
			const itemsById = new Map<string, Item>(lockedItems.map((i) => [i.id, i]));

			const targetItem = itemsById.get(po.itemId);
			if (!targetItem) {
				throw new Error('El artículo destino de esta orden ya no existe.');
			}

			// Calcular cantidades teóricas para trazabilidad en `consumedSnapshot`
			const linesByParent = new Map<string, typeof recipeLines>();
			for (const line of recipeLines) {
				const list = linesByParent.get(line.parentItemId) ?? [];
				list.push(line);
				linesByParent.set(line.parentItemId, list);
			}
			const theoreticalMap = flattenDirectConsumption(
				po.itemId,
				producedQty,
				itemsById,
				linesByParent
			);

			const consumedSnapshot: ProductionConsumedEntry[] = [];
			let totalConsumedCost = 0;

			for (const consumption of input.actualConsumptions ?? []) {
				const actualQty = roundStockQty(Number(consumption.quantity));
				if (actualQty <= 0) continue;

				const comp = itemsById.get(consumption.itemId);
				if (!comp) continue;

				const prevBatches = comp.batches ?? [];
				let nextBatches = prevBatches;
				let nextRefCost = comp.referenceCost;
				let consumedCost = 0;

				if (prevBatches.length > 0) {
					const res = applyStockConsumption(
						prevBatches,
						actualQty,
						comp.referenceCost,
						comp.purchaseQuantity,
						now
					);
					nextBatches = res.batches;
					nextRefCost = res.newReferenceCost;
					const activeBatchedRem = prevBatches
						.filter((b) => b.remainingQuantity > 0 && !isBatchExpiredOrClosed(b, now))
						.reduce((sum, b) => sum + b.remainingQuantity, 0);
					const unbatchedTaken = Math.max(0, actualQty - activeBatchedRem);
					consumedCost = res.consumedCost + unbatchedTaken * getDirectUnitCost(comp);
				} else {
					consumedCost = actualQty * getDirectUnitCost(comp);
				}

				const nextStock = reconcileStockWithBatches(
					comp.currentStock,
					prevBatches,
					nextBatches,
					-actualQty
				);

				const updatedComp = await this.itemRepo.update(comp.id, businessId, {
					currentStock: nextStock,
					referenceCost: comp.replenishmentMode !== 'make' ? nextRefCost : comp.referenceCost,
					batches: nextBatches
				});
				if (updatedComp) {
					itemsById.set(comp.id, updatedComp);
				}

				const roundedTotalCost = Math.round(consumedCost * 100) / 100;
				const unitCost =
					actualQty > 0 ? Math.round((consumedCost / actualQty) * 10000) / 10000 : 0;
				totalConsumedCost += consumedCost;

				consumedSnapshot.push({
					itemId: comp.id,
					itemCode: comp.code,
					itemName: comp.name,
					baseUnit: comp.baseUnit,
					plannedQuantity: roundStockQty(theoreticalMap.get(comp.id) ?? 0),
					actualQuantity: actualQty,
					unitCost,
					totalCost: roundedTotalCost
				});
			}

			// Sumar costo operativo proporcional del artículo destino
			const opSummary = calculateRecipeOperationalSummary(
				targetItem.recipeConfig,
				targetItem.prepTimeMinutes,
				targetItem.passiveTimeMinutes,
				Boolean(targetItem.isPrepTimeScalable),
				targetItem.yieldQuantity
			);
			const batchTotalCost =
				Math.round((totalConsumedCost + opSummary.operationalUnitCost * producedQty) * 100) / 100;
			const batchUnitCost =
				producedQty > 0 ? Math.round((batchTotalCost / producedQty) * 10000) / 10000 : 0;

			const normalizedProducedQty =
				roundStockQty(producedQty) || Math.round(producedQty * 10000) / 10000;
			const expiresAt = computeBatchExpiresAt(
				getShelfLifePolicy(targetItem),
				getShelfLifeValue(targetItem),
				now,
				timezone
			);

			const generatedBatch: ItemStockBatch = {
				id: uuidv7(),
				createdAt: now.toISOString(),
				initialQuantity: normalizedProducedQty,
				remainingQuantity: normalizedProducedQty,
				totalCost: batchTotalCost,
				unitCost: batchUnitCost,
				notes: input.notes?.trim() || `Orden de producción ${po.id.slice(0, 8)}`,
				expiresAt,
				status: 'active',
				discardedQuantity: 0,
				closedAt: null
			};

			const prevTargetBatches = targetItem.batches ?? [];
			const nextTargetBatches = trimStockBatches([...prevTargetBatches, generatedBatch]);
			const nextTargetStock = reconcileStockWithBatches(
				targetItem.currentStock,
				prevTargetBatches,
				nextTargetBatches,
				normalizedProducedQty
			);

			const updatedTarget = await this.itemRepo.update(targetItem.id, businessId, {
				currentStock: nextTargetStock,
				batches: nextTargetBatches
			});
			if (updatedTarget) {
				itemsById.set(targetItem.id, updatedTarget);
			}

			// Registrar eventuales descartes/mermas con idempotencyKey
			if (this.stockLossRepo && input.scraps && input.scraps.length > 0) {
				for (let idx = 0; idx < input.scraps.length; idx++) {
					const scrap = input.scraps[idx];
					const scrapQty = roundStockQty(Number(scrap.quantity));
					if (scrapQty <= 0) continue;
					const scrapItem = itemsById.get(scrap.itemId);
					if (!scrapItem) continue;
					const unitCost =
						scrapItem.id === targetItem.id && batchUnitCost > 0
							? batchUnitCost
							: getDirectUnitCost(scrapItem);
					const totalLossCost = Math.round(scrapQty * unitCost * 100) / 100;
					await this.stockLossRepo.createIfNotExists({
						businessId,
						itemId: scrapItem.id,
						itemCodeSnapshot: scrapItem.code,
						itemNameSnapshot: scrapItem.name,
						itemReplenishmentModeSnapshot: scrapItem.replenishmentMode,
						baseUnitSnapshot: scrapItem.baseUnit,
						batchId: scrapItem.id === targetItem.id ? generatedBatch.id : null,
						batchAllocations: [],
						quantity: scrapQty,
						unitCost: Math.round(unitCost * 10000) / 10000,
						totalLossCost,
						reason: scrap.reason,
						source: 'production_surplus',
						idempotencyKey: `po_scrap:${po.id}:${scrapItem.id}:${idx}`,
						notes: scrap.notes?.trim() || `Descarte al cerrar orden de producción`,
						recordedByUserId: input.recordedByUserId ?? null,
						occurredAt: now
					});
				}
			}

			const updatedPo = await this.productionOrderRepo.update(po.id, businessId, {
				status: 'completed',
				producedQuantity: normalizedProducedQty,
				consumedSnapshot,
				generatedBatchId: generatedBatch.id,
				completedAt: now,
				...(input.notes !== undefined ? { notes: input.notes } : {})
			});

			if (!updatedPo) {
				throw new Error('No se pudo cerrar la orden de producción.');
			}

			return {
				productionOrder: updatedPo,
				targetItem: updatedTarget ?? targetItem,
				generatedBatch
			};
		});

		this.invalidateExpiryCache(businessId);
		return result;
	}
}
