import {
	applyLotSizing,
	canItemBeBought,
	canItemBeMade,
	computeBatchExpiresAt,
	convertQuantity,
	getActiveUsableStock,
	getShelfLifePolicy,
	getShelfLifeValue,
	getUsableStockAtDate,
	isImmediateShelfLife,
	isPhantomItem,
	isRecipeDivisible,
	roundStockQty,
	type Item
} from '#lib/features/items/domain/item.entity';
import type { IItemRepository } from '#lib/features/items/domain/item.repository';
import type { IBusinessRepository } from '#lib/features/businesses/domain/business.repository';
import type { RecipeService } from '#lib/features/recipes/application/recipe.service';
import {
	DEFAULT_BUSINESS_TIMEZONE,
	doesOrderMatchHorizon,
	getProductAvailableStock,
	hasDirectStockTracking,
	hasProductStockTracking,
	type ForecastHorizon,
	type PreorderForecastLine,
	type PreorderForecastSummary,
	type PreorderRawMaterialLine,
	type ProductAvailabilityInfo,
	type RawMaterialAtpInfo
} from '../domain/order.entity';
import type { IOrderRepository } from '../domain/order.repository';
import { hasVariantDirectStockTracking } from '../domain/product-options.entity';
import type { SalesCatalogService } from './sales-catalog.service';
import {
	buildLinesByParentMap,
	simulateImmediateLinesFulfillment
} from './order-fulfillment-sim';

export class OrderForecastService {
	constructor(
		private readonly orderRepo: IOrderRepository,
		private readonly itemRepo: IItemRepository,
		private readonly recipeService: Pick<RecipeService, 'getAllRecipeSummaries' | 'getAllRecipeLines'>,
		private readonly salesCatalogService: Pick<SalesCatalogService, 'listSalesProducts'>,
		private readonly businessRepo?: IBusinessRepository
	) {}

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
			this.salesCatalogService.listSalesProducts(businessId),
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

				const effectiveComponents =
					line.configuration?.resolvedComponents && line.configuration.resolvedComponents.length > 0
						? line.configuration.resolvedComponents
						: sp.components;

				for (const comp of effectiveComponents) {
					const itemQty = line.quantity * comp.quantity;
					const list = productOrderDemandsMap.get(comp.itemId) ?? [];
					list.push({ deliveryDate: effectiveLineDeliveryDate, qty: itemQty });
					productOrderDemandsMap.set(comp.itemId, list);
				}
			}
		}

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
					explicitBatches !== undefined
						? Number(explicitBatches.toFixed(2))
						: Number((qty / y).toFixed(2));
				return {
					laborMinutes: Math.round(batches * totalTime),
					activeMinutes: Math.round(batches * activeTime),
					passiveMinutes: Math.round(batches * passive),
					batchesNeeded: batches
				};
			}
			const batches =
				explicitBatches !== undefined
					? Math.ceil(explicitBatches - 1e-9)
					: Math.ceil((qty - 1e-9) / y);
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

		for (const [itemId, demandEntries] of productOrderDemandsMap.entries()) {
			const productItem = itemsById.get(itemId);
			if (!productItem) continue;

			const shelfLifePolicy = getShelfLifePolicy(productItem);
			const shelfLifeValue = getShelfLifeValue(productItem);
			const isImmediate = shelfLifePolicy === 'immediate';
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

						const compLines = recipeSummaries[comp.id]?.nodes ?? [];
						const isMadeSub = canItemBeMade(comp) && compLines.length > 0;
						if (isMadeSub) {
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

			const { laborMinutes: laborDemand, laborCost: costDemand } = calcLaborForItem(
				productItem,
				totalOrderedQty
			);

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

		const subAssemblyForecast: PreorderForecastLine[] = [];
		const subAssemblyTotalDemandMap = new Map<string, number>();
		const subAssemblyWorkingPools = new Map<string, WorkingStockPool>();
		const subAssemblyBatchSurplus = new Map<
			string,
			Array<{ remaining: number; expiresAtMs: number }>
		>();
		const subAssemblyTotalDeficitMap = new Map<string, number>();
		const subAssemblyBatchesMap = new Map<string, number>();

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

			subAssemblyTotalDemandMap.set(itemId, (subAssemblyTotalDemandMap.get(itemId) ?? 0) + reqQty);

			const subShelfLifePolicy = getShelfLifePolicy(subItem);
			const subShelfLifeValue = getShelfLifeValue(subItem);
			const isImmediate = subShelfLifePolicy === 'immediate';
			const isEffectiveImmediate = isImmediate || preserveDisplayStock;
			const targetMs =
				deliveryDate && Number.isFinite(deliveryDate.getTime()) ? deliveryDate.getTime() : null;

			let remainingNeed = reqQty;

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

				const childNodes = recipeSummaries[childComp.id]?.nodes ?? [];
					const isChildSub = canItemBeMade(childComp) && childNodes.length > 0;
					if (!isChildSub) {
						pushRawDemand(childComp.id, childReqInBase, deliveryDate);
					} else {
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

			const { laborMinutes: laborDemand, laborCost: subCostDemand } = calcLaborForItem(
				subItem,
				reqQty
			);

			subAssemblyForecast.push({
				itemId: subItem.id,
				code: subItem.code,
				name: subItem.name,
				replenishmentMode: subItem.replenishmentMode,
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
				replenishmentMode: rawItem.replenishmentMode,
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
			if (!canItemBeBought(item)) continue;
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

	async getProductAvailabilityMap(
		businessId: string,
		now: Date = new Date(),
		existingRawAtpMap?: Record<string, RawMaterialAtpInfo>
	): Promise<Record<string, ProductAvailabilityInfo>> {
		const [salesProducts, allItems, allRecipeLines, rawMaterialAtpMap] = await Promise.all([
			this.salesCatalogService.listSalesProducts(businessId),
			this.itemRepo.findAllByBusiness(businessId),
			this.recipeService.getAllRecipeLines(businessId),
			existingRawAtpMap
				? Promise.resolve(existingRawAtpMap)
				: this.getRawMaterialAtpMap(businessId, now)
		]);

		const itemsById = new Map<string, Item>(allItems.map((i) => [i.id, i]));
		const linesByParent = buildLinesByParentMap(allRecipeLines);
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

			if (
				hasDirectStockTracking(product) ||
				(!product.components.length && hasVariantDirectStockTracking(product))
			) {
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
				(c) =>
					c.item &&
					canItemBeMade(c.item) &&
					(isImmediateShelfLife(c.item) || isPhantomItem(c.item))
			);
			const hasPreparedComponent = product.components.some(
				(c) => c.item && canItemBeMade(c.item) && (linesByParent.get(c.item.id)?.length ?? 0) > 0
			);

			let maxProducibleNow = 0;
			if (hasPreparedComponent) {
				const firstExtraSim = simulateImmediateLinesFulfillment(
					[{ product, quantity: shelfStock + 1 }],
					itemsById,
					linesByParent,
					now
				);
				if (firstExtraSim.canFulfill) {
					let low = 1;
					let high = 2;
					while (high < 10000) {
						const sim = simulateImmediateLinesFulfillment(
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
						const sim = simulateImmediateLinesFulfillment(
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

			const oneUnitSim = simulateImmediateLinesFulfillment(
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
