import { v7 as uuidv7 } from 'uuid';
import { runInTransaction } from '#lib/server/db/index';
import type { TransactionRunner } from '#lib/shared/kernel';
import {
	applyStockConsumption,
	applyStockRestoration,
	areUnitsCompatible,
	calculateRecipeConsumption,
	calculateRecipeOperationalSummary,
	canItemBeMade,
	computeBatchExpiresAt,
	convertQuantity,
	getDirectUnitCost,
	getShelfLifePolicy,
	getShelfLifeValue,
	isImmediateShelfLife,
	isPhantomItem,
	reconcileStockWithBatches,
	roundStockQty,
	trimStockBatches,
	type Item,
	type ItemStockBatch,
	type ProductionLedgerEntry
} from '#lib/features/items/domain/item.entity';
import type { IItemRepository } from '#lib/features/items/domain/item.repository';
import type { IStockLossRepository } from '#lib/features/items/domain/stock-loss.repository';
import {
	invalidateBusinessExpiryCache,
	type ReconcileExpiredStockFn
} from '#lib/features/items/application/item.service';
import type { IBusinessRepository } from '#lib/features/businesses/domain/business.repository';
import { DEFAULT_BUSINESS_TIMEZONE } from '#lib/shared/kernel/timezone';
import {
	MAX_RECIPE_TREE_DEPTH,
	simulateMultiLevelProduction,
	wouldExceedMaxRecipeDepth,
	type RecipeLine,
	type RecipeTree,
	type RecipeTreeNode,
	type CreateRecipeLineInput,
	type UpdateRecipeLineInput
} from '../domain/recipe.entity';
import type { IRecipeRepository } from '../domain/recipe.repository';

export class RecipeService {
	private readonly txRunner: TransactionRunner;
	private readonly invalidateExpiryCache: (businessId: string) => void;

	constructor(
		private readonly recipeRepo: IRecipeRepository,
		private readonly itemRepo: IItemRepository,
		private readonly stockLossRepo?: IStockLossRepository,
		private readonly businessRepo?: IBusinessRepository,
		private readonly reconcileExpiredStock?: ReconcileExpiredStockFn,
		options?: {
			runInTransaction?: TransactionRunner;
			invalidateExpiryCache?: (businessId: string) => void;
		}
	) {
		this.txRunner = options?.runInTransaction ?? runInTransaction;
		this.invalidateExpiryCache = options?.invalidateExpiryCache ?? invalidateBusinessExpiryCache;
	}

	async addLine(businessId: string, input: CreateRecipeLineInput): Promise<RecipeLine> {
		if (input.parentItemId === input.componentItemId) {
			throw new Error('Un ítem no puede ser ingrediente/componente de sí mismo.');
		}
		if (input.quantity <= 0) {
			throw new Error('La cantidad debe ser mayor a 0.');
		}

		const [parent, component] = await Promise.all([
			this.itemRepo.findById(input.parentItemId, businessId),
			this.itemRepo.findById(input.componentItemId, businessId)
		]);

		if (!parent) throw new Error('El artículo padre no existe en este negocio.');
		if (!component) throw new Error('El componente seleccionado no existe en este negocio.');

		if (!canItemBeMade(parent)) {
			throw new Error(
				`El artículo "${parent.name}" está configurado solo para Compra. Cambialo a "Producción" o "Ambos" para definir su receta.`
			);
		}

		if (!areUnitsCompatible(input.unit, component.baseUnit)) {
			throw new Error(
				`La unidad seleccionada (${input.unit}) no es compatible con la unidad base del componente (${component.baseUnit}).`
			);
		}

		const allLines = await this.recipeRepo.findAllLinesByBusiness(businessId);
		if (this.wouldCreateCycle(input.parentItemId, input.componentItemId, allLines)) {
			throw new Error(
				'No se puede agregar este componente porque generaría una referencia circular en la Estructura de Recetas.'
			);
		}

		const depthCheck = wouldExceedMaxRecipeDepth(
			input.parentItemId,
			input.componentItemId,
			allLines,
			MAX_RECIPE_TREE_DEPTH
		);
		if (depthCheck.exceeds) {
			throw new Error(
				`No se puede agregar este componente porque el árbol de recetas superaría la profundidad máxima permitida (${MAX_RECIPE_TREE_DEPTH} niveles; resultado: ${depthCheck.resultingDepth}).`
			);
		}

		return this.recipeRepo.createLine(input);
	}

	async updateLine(
		businessId: string,
		id: string,
		input: UpdateRecipeLineInput
	): Promise<RecipeLine> {
		const existing = await this.recipeRepo.findLineById(id);
		if (!existing) throw new Error('Línea de receta no encontrada.');

		const parent = await this.itemRepo.findById(existing.parentItemId, businessId);
		if (!parent) throw new Error('No tienes permiso para modificar esta línea de la receta.');

		if (input.quantity !== undefined && input.quantity <= 0) {
			throw new Error('La cantidad debe ser mayor a 0.');
		}

		if (input.unit) {
			const component = await this.itemRepo.findById(existing.componentItemId, businessId);
			if (component && !areUnitsCompatible(input.unit, component.baseUnit)) {
				throw new Error(
					`La unidad (${input.unit}) no es compatible con la unidad base del componente (${component.baseUnit}).`
				);
			}
		}

		const updated = await this.recipeRepo.updateLine(id, input);
		if (!updated) throw new Error('No se pudo actualizar la línea de la receta.');
		return updated;
	}

	async removeLine(businessId: string, id: string): Promise<void> {
		const existing = await this.recipeRepo.findLineById(id);
		if (!existing) throw new Error('Línea de receta no encontrada.');

		const parent = await this.itemRepo.findById(existing.parentItemId, businessId);
		if (!parent) throw new Error('No tienes permiso para eliminar esta línea de la receta.');

		const ok = await this.recipeRepo.deleteLine(id);
		if (!ok) throw new Error('No se pudo eliminar la línea de la receta.');
	}

	private buildRecipeTreeFromMaps(
		rootItemId: string,
		itemsById: Map<string, Item>,
		linesByParent: Map<string, RecipeLine[]>
	): RecipeTree | null {
		const rootItem = itemsById.get(rootItemId);
		if (!rootItem) return null;

		const buildNodes = (
			parentId: string,
			depth: number,
			visited: Set<string>
		): RecipeTreeNode[] => {
			const directLines = linesByParent.get(parentId) ?? [];
			const nodes: RecipeTreeNode[] = [];

			for (const line of directLines) {
				const component = itemsById.get(line.componentItemId);
				if (!component) continue;

				const nextVisited = new Set(visited);
				let children: RecipeTreeNode[] = [];
				if (!nextVisited.has(component.id)) {
					nextVisited.add(component.id);
					children = buildNodes(component.id, depth + 1, nextVisited);
				}

				let componentUnitCost = getDirectUnitCost(component);
				if (children.length > 0) {
					const subIngredientCost = children.reduce(
						(acc, child) => acc + child.estimatedLineCost,
						0
					);
					const subOpSummary = calculateRecipeOperationalSummary(
						component.recipeConfig,
						component.prepTimeMinutes,
						component.passiveTimeMinutes,
						Boolean(component.isPrepTimeScalable),
						component.yieldQuantity
					);
					const subRecipeTotalCost = subIngredientCost + subOpSummary.operationalTotalCost;
					const yieldQty = component.yieldQuantity > 0 ? component.yieldQuantity : 1;
					componentUnitCost = subRecipeTotalCost / yieldQty;
				} else if (canItemBeMade(component) && component.recipeConfig?.operationalCosts?.length) {
					const subOpSummary = calculateRecipeOperationalSummary(
						component.recipeConfig,
						component.prepTimeMinutes,
						component.passiveTimeMinutes,
						Boolean(component.isPrepTimeScalable),
						component.yieldQuantity
					);
					componentUnitCost = getDirectUnitCost(component) + subOpSummary.operationalUnitCost;
				}

				const quantityInComponentBaseUnit = convertQuantity(
					line.quantity,
					line.unit,
					component.baseUnit
				);
				const estimatedLineCost = quantityInComponentBaseUnit * componentUnitCost;

				nodes.push({
					lineId: line.id,
					parentItemId: parentId,
					component,
					quantity: line.quantity,
					unit: line.unit,
					notes: line.notes,
					depth,
					componentUnitCost,
					estimatedLineCost,
					children
				});
			}

			return nodes;
		};

		const nodes = buildNodes(rootItem.id, 0, new Set([rootItem.id]));
		const ingredientTotalCost =
			nodes.length > 0
				? nodes.reduce((sum, n) => sum + n.estimatedLineCost, 0)
				: rootItem.referenceCost;

		const opSummary = calculateRecipeOperationalSummary(
			rootItem.recipeConfig,
			rootItem.prepTimeMinutes,
			rootItem.passiveTimeMinutes,
			Boolean(rootItem.isPrepTimeScalable),
			rootItem.yieldQuantity
		);

		const estimatedTotalCost = Math.round((ingredientTotalCost + opSummary.operationalTotalCost) * 100) / 100;
		const yieldQty = rootItem.yieldQuantity > 0 ? rootItem.yieldQuantity : 1;
		const estimatedUnitCost =
			nodes.length > 0
				? Math.round((estimatedTotalCost / yieldQty) * 100) / 100
				: Math.round((getDirectUnitCost(rootItem) + opSummary.operationalUnitCost) * 100) / 100;

		return {
			rootItem,
			nodes,
			estimatedTotalCost,
			estimatedUnitCost,
			ingredientTotalCost,
			operationalTotalCost: opSummary.operationalTotalCost,
			activeMinutes: opSummary.activeMinutes,
			passiveMinutes: opSummary.passiveMinutes
		};
	}

	/**
	 * Construye el árbol de receta multinivel completo de un ítem del negocio y calcula costos de referencia en cascada.
	 */
	async getRecipeTree(businessId: string, rootItemId: string): Promise<RecipeTree | null> {
		const [allItems, allLines] = await Promise.all([
			this.itemRepo.findAllByBusiness(businessId),
			this.recipeRepo.findAllLinesByBusiness(businessId)
		]);

		const itemsById = new Map<string, Item>(allItems.map((item) => [item.id, item]));
		const linesByParent = new Map<string, RecipeLine[]>();
		for (const line of allLines) {
			const list = linesByParent.get(line.parentItemId) ?? [];
			list.push(line);
			linesByParent.set(line.parentItemId, list);
		}

		return this.buildRecipeTreeFromMaps(rootItemId, itemsById, linesByParent);
	}

	async getAllRecipeLines(businessId: string): Promise<RecipeLine[]> {
		return this.recipeRepo.findAllLinesByBusiness(businessId);
	}

	/**
	 * Devuelve un resumen rápido del conteo de ingredientes directos y costo estimado para todos los ítems del negocio.
	 */
	async getAllRecipeSummaries(
		businessId: string
	): Promise<
		Record<
			string,
			{
				directComponentsCount: number;
				estimatedTotalCost: number;
				estimatedUnitCost: number;
				ingredientTotalCost?: number;
				operationalTotalCost?: number;
				activeMinutes?: number;
				passiveMinutes?: number;
				nodes: RecipeTreeNode[];
			}
		>
	> {
		const [allItems, allLines] = await Promise.all([
			this.itemRepo.findAllByBusiness(businessId),
			this.recipeRepo.findAllLinesByBusiness(businessId)
		]);

		const itemsById = new Map<string, Item>(allItems.map((item) => [item.id, item]));
		const linesByParent = new Map<string, RecipeLine[]>();
		const directCounts = new Map<string, number>();

		for (const line of allLines) {
			const list = linesByParent.get(line.parentItemId) ?? [];
			list.push(line);
			linesByParent.set(line.parentItemId, list);
			directCounts.set(line.parentItemId, (directCounts.get(line.parentItemId) ?? 0) + 1);
		}

		const summaries: Record<
			string,
			{
				directComponentsCount: number;
				estimatedTotalCost: number;
				estimatedUnitCost: number;
				ingredientTotalCost?: number;
				operationalTotalCost?: number;
				activeMinutes?: number;
				passiveMinutes?: number;
				nodes: RecipeTreeNode[];
			}
		> = {};

		for (const item of allItems) {
			const tree = this.buildRecipeTreeFromMaps(item.id, itemsById, linesByParent);
			summaries[item.id] = {
				directComponentsCount: directCounts.get(item.id) ?? 0,
				estimatedTotalCost: tree?.estimatedTotalCost ?? item.referenceCost,
				estimatedUnitCost: tree?.estimatedUnitCost ?? getDirectUnitCost(item),
				ingredientTotalCost: tree?.ingredientTotalCost,
				operationalTotalCost: tree?.operationalTotalCost,
				activeMinutes: tree?.activeMinutes,
				passiveMinutes: tree?.passiveMinutes,
				nodes: tree?.nodes ?? []
			};
		}

		return summaries;
	}

	/**
	 * Produce `producedQty` (en la unidad base del ítem padre) con explosión multinivel (BOM Backflushing):
	 * 1. Valida que la receta tenga ingredientes y que todos los artículos requeridos alcancen; de lo contrario bloquea con error.
	 * 2. Para cada sub-ensamble intermedio (`make`/`both`), consume primero su stock disponible y, si falta, auto-produce la cantidad necesaria
	 *    (respetando `yieldQuantity` en Tanda Fija y dejando el excedente en stock, o exacto si es Divisible).
	 * 3. Descuenta todos los insumos base consumidos y suma `+producedQty` al ítem padre.
	 */
	async produceItemBatch(
		businessId: string,
		parentItemId: string,
		producedQty: number,
		notes?: string | null,
		options?: {
			referenceOrderId?: string | null;
			recordedByUserId?: string | null;
			now?: Date;
		}
	): Promise<{
		parent: Item;
		consumedComponents: Array<{ item: Item; consumedQty: number }>;
		addedBatch: ItemStockBatch;
	}> {
		if (producedQty <= 0) {
			throw new Error('La cantidad a producir debe ser mayor a 0.');
		}

		const now = options?.now ?? new Date();

		await this.reconcileExpiredStock?.(businessId, now);

		const result = await this.txRunner(async () => {
		const [allItems, allLines, business] = await Promise.all([
			this.itemRepo.findAllByBusiness(businessId),
			this.recipeRepo.findAllLinesByBusiness(businessId),
			this.businessRepo ? this.businessRepo.findById(businessId) : Promise.resolve(null)
		]);

		const linesByParent = new Map<string, RecipeLine[]>();
		for (const line of allLines) {
			const list = linesByParent.get(line.parentItemId) ?? [];
			list.push(line);
			linesByParent.set(line.parentItemId, list);
		}

		// Recolectar todos los ítems alcanzables en el árbol BOM y bloquearlos con SELECT ... FOR UPDATE (ORDER BY id ASC)
		const reachableIds = new Set<string>([parentItemId]);
		const bfsQueue: string[] = [parentItemId];
		while (bfsQueue.length > 0) {
			const curr = bfsQueue.shift()!;
			const childLines = linesByParent.get(curr) ?? [];
			for (const line of childLines) {
				if (!reachableIds.has(line.componentItemId)) {
					reachableIds.add(line.componentItemId);
					bfsQueue.push(line.componentItemId);
				}
			}
		}

		const lockedItems = await this.itemRepo.findByIdsForUpdate(Array.from(reachableIds), businessId);
		const itemsById = new Map<string, Item>(allItems.map((i) => [i.id, i]));
		for (const locked of lockedItems) {
			itemsById.set(locked.id, locked);
		}

		const parent = itemsById.get(parentItemId);
		if (!parent) {
			throw new Error('El ítem a producir no existe en este negocio.');
		}

		const timezone = business?.settings?.timezone || DEFAULT_BUSINESS_TIMEZONE;

		const simulation = simulateMultiLevelProduction({
			rootItemId: parentItemId,
			producedQty,
			itemsById,
			linesByParent,
			now
		});

		if (!simulation.canProduce) {
			throw new Error(
				simulation.blockingErrors.join(' ') ||
					'No hay insumos suficientes para registrar esta producción.'
			);
		}

		const consumedComponents: Array<{ item: Item; consumedQty: number }> = [];
		const productionLedger: ProductionLedgerEntry[] = [];
		let totalConsumedIngredientsCost = 0;
		let autoProducedSubOperationalCost = 0;
		let surplusInventoryCredit = 0;

		// 1. Procesar sub-elaborados intermedios (consumo de stock existente y/o alta de excedentes de tanda fija)
		for (const sub of simulation.subAssemblies) {
			const comp = itemsById.get(sub.item.id);
			if (!comp) continue;

			if (sub.autoProducedQty > 0) {
				const subOpSummary = calculateRecipeOperationalSummary(
					comp.recipeConfig,
					comp.prepTimeMinutes,
					comp.passiveTimeMinutes,
					Boolean(comp.isPrepTimeScalable),
					comp.yieldQuantity
				);
				autoProducedSubOperationalCost += subOpSummary.operationalUnitCost * sub.autoProducedQty;
			}

			const prevBatches = comp.batches ?? [];
			let newBatches = prevBatches;
			let newRefCost = comp.referenceCost;

			if (sub.usedFromStockQty > 0) {
				if (newBatches.length > 0) {
					const res = applyStockConsumption(
						newBatches,
						sub.usedFromStockQty,
						newRefCost,
						comp.purchaseQuantity,
						now
					);
					newBatches = res.batches;
					newRefCost = res.newReferenceCost;
					totalConsumedIngredientsCost += res.consumedCost;
				} else {
					const subTree = this.buildRecipeTreeFromMaps(comp.id, itemsById, linesByParent);
					totalConsumedIngredientsCost +=
						sub.usedFromStockQty * (subTree?.estimatedUnitCost ?? getDirectUnitCost(comp));
				}
			}

			let surplusBatchId: string | undefined;
			if (sub.surplusToStockQty > 0) {
				const subTree = this.buildRecipeTreeFromMaps(comp.id, itemsById, linesByParent);
				const subUnitCost = subTree?.estimatedUnitCost ?? getDirectUnitCost(comp);
				surplusInventoryCredit += sub.surplusToStockQty * subUnitCost;
				surplusBatchId = uuidv7();
				const surplusExpiresAt = computeBatchExpiresAt(
					getShelfLifePolicy(comp),
					getShelfLifeValue(comp),
					now,
					timezone
				);
				const surplusBatch: ItemStockBatch = {
					id: surplusBatchId,
					createdAt: now.toISOString(),
					initialQuantity: sub.autoProducedQty,
					remainingQuantity: sub.surplusToStockQty,
					totalCost: Math.round(sub.autoProducedQty * subUnitCost * 100) / 100,
					unitCost: Math.round(subUnitCost * 10000) / 10000,
					notes: `Sobrante de tanda (auto-producción para ${parent.name})`,
					expiresAt: surplusExpiresAt,
					status: 'active',
					discardedQuantity: 0,
					closedAt: null
				};
				newBatches = trimStockBatches([...newBatches, surplusBatch]);
			}

			// Si el sub-elaborado es de uso inmediato ('immediate') y la tanda fija dejó excedente,
			// contabilizar el excedente directamente como pérdida (stock_losses) y acreditar el costo al padre
			if (sub.surplusToLossQty > 0) {
				const subTree = this.buildRecipeTreeFromMaps(comp.id, itemsById, linesByParent);
				const subUnitCost = subTree?.estimatedUnitCost ?? getDirectUnitCost(comp);
				surplusInventoryCredit += sub.surplusToLossQty * subUnitCost;
				if (this.stockLossRepo) {
					await this.stockLossRepo.create({
						businessId,
						itemId: comp.id,
						itemCodeSnapshot: comp.code,
						itemNameSnapshot: comp.name,
						itemReplenishmentModeSnapshot: comp.replenishmentMode,
						baseUnitSnapshot: comp.baseUnit,
						batchId: null,
						batchAllocations: [],
						quantity: sub.surplusToLossQty,
						unitCost: Math.round(subUnitCost * 10000) / 10000,
						totalLossCost: Math.round(sub.surplusToLossQty * subUnitCost * 100) / 100,
						reason: 'production_surplus',
						source: 'production_surplus',
						referenceOrderId: options?.referenceOrderId ?? null,
						recordedByUserId: options?.recordedByUserId ?? null,
						notes: `Excedente de tanda fija en uso inmediato al producir ${parent.name}`,
						occurredAt: now
					});
				}
			}

			if (sub.usedFromStockQty > 0 || sub.surplusToStockQty > 0) {
				const nextSubStock = reconcileStockWithBatches(
					comp.currentStock,
					prevBatches,
					newBatches,
					sub.surplusToStockQty - sub.usedFromStockQty
				);
				const updatedSub = await this.itemRepo.update(comp.id, businessId, {
					currentStock: nextSubStock,
					referenceCost: newRefCost,
					batches: newBatches
				});
				if (updatedSub) {
					itemsById.set(comp.id, updatedSub);
					consumedComponents.push({ item: updatedSub, consumedQty: sub.requiredQty });
				}
				productionLedger.push({
					itemId: comp.id,
					consumedFromStockQty: sub.usedFromStockQty,
					surplusAddedQty: sub.surplusToStockQty,
					...(surplusBatchId ? { surplusBatchId } : {})
				});
			}
		}

		// 2. Procesar materias primas / insumos base
		for (const raw of simulation.rawMaterials) {
			const comp = itemsById.get(raw.item.id);
			if (!comp || raw.requiredQty <= 0) continue;

			const prevBatches = comp.batches ?? [];
			let newBatches = prevBatches;
			let newRefCost = comp.referenceCost;
			if (newBatches.length > 0) {
				const res = applyStockConsumption(
					newBatches,
					raw.requiredQty,
					comp.referenceCost,
					comp.purchaseQuantity,
					now
				);
				newBatches = res.batches;
				newRefCost = res.newReferenceCost;
				totalConsumedIngredientsCost += res.consumedCost;
			} else {
				totalConsumedIngredientsCost += raw.requiredQty * getDirectUnitCost(comp);
			}

			const nextRawStock = reconcileStockWithBatches(
				comp.currentStock,
				prevBatches,
				newBatches,
				-raw.requiredQty
			);

			const updatedRaw = await this.itemRepo.update(comp.id, businessId, {
				currentStock: nextRawStock,
				referenceCost: newRefCost,
				batches: newBatches
			});
			if (updatedRaw) {
				itemsById.set(comp.id, updatedRaw);
				consumedComponents.push({ item: updatedRaw, consumedQty: raw.requiredQty });
			}
			productionLedger.push({
				itemId: comp.id,
				consumedFromStockQty: raw.requiredQty,
				surplusAddedQty: 0
			});
		}

		const parentOpSummary = calculateRecipeOperationalSummary(
			parent.recipeConfig,
			parent.prepTimeMinutes,
			parent.passiveTimeMinutes,
			Boolean(parent.isPrepTimeScalable),
			parent.yieldQuantity
		);
		// Costo real FIFO consumido + costo operativo de sub-elaborados auto-producidos - crédito de sobrantes (stock o merma)
		// + costo operativo del padre; respaldo con árbol estimado solo si el costo resultante es <= 0.
		const netConsumedIngredientsCost = Math.max(
			0,
			totalConsumedIngredientsCost + autoProducedSubOperationalCost - surplusInventoryCredit
		);
		const actualFifoBatchCost =
			Math.round(
				(netConsumedIngredientsCost + parentOpSummary.operationalUnitCost * producedQty) * 100
			) / 100;
		const parentTree =
			actualFifoBatchCost <= 0
				? this.buildRecipeTreeFromMaps(parent.id, itemsById, linesByParent)
				: null;
		const batchTotalCost =
			actualFifoBatchCost > 0
				? actualFifoBatchCost
				: parentTree && parentTree.estimatedUnitCost > 0
					? Math.round(parentTree.estimatedUnitCost * producedQty * 100) / 100
					: 0;
		const batchUnitCost =
			producedQty > 0 ? Math.round((batchTotalCost / producedQty) * 10000) / 10000 : 0;

		const parentExpiresAt = computeBatchExpiresAt(
			getShelfLifePolicy(parent),
			getShelfLifeValue(parent),
			now,
			timezone
		);
		const normalizedProducedQty = roundStockQty(producedQty) || Math.round(producedQty * 10000) / 10000;
		const newBatch: ItemStockBatch = {
			id: uuidv7(),
			createdAt: now.toISOString(),
			initialQuantity: normalizedProducedQty,
			remainingQuantity: normalizedProducedQty,
			totalCost: batchTotalCost,
			unitCost: batchUnitCost,
			notes: notes?.trim() || null,
			expiresAt: parentExpiresAt,
			status: 'active',
			discardedQuantity: 0,
			closedAt: null,
			productionLedger
		};
		const currentBatches = parent.batches ?? [];
		const updatedBatches = trimStockBatches([...currentBatches, newBatch]);
		const nextParentStock = reconcileStockWithBatches(
			parent.currentStock,
			currentBatches,
			updatedBatches,
			normalizedProducedQty
		);

		const updatedParent = await this.itemRepo.update(parent.id, businessId, {
			currentStock: nextParentStock,
			batches: updatedBatches
		});

		return {
			parent: updatedParent ?? parent,
			consumedComponents,
			addedBatch: newBatch
		};
		});

		this.invalidateExpiryCache(businessId);
		return result;
	}

	/**
	 * Revierte una carga de producción de elaboración:
	 * 1. Descuenta remainingQuantity del ítem padre y remueve el batch.
	 * 2. Si el batch cuenta con `productionLedger`, revierte con exactitud los consumos y retira los sobrantes de tanda generados.
	 *    Para lotes antiguos sin `productionLedger`, utiliza el cálculo proporcional de respaldo.
	 */
	async revertProducedBatch(
		businessId: string,
		parentItemId: string,
		batchId: string
	): Promise<{
		parent: Item;
		restoredComponents: Array<{ item: Item; restoredQty: number }>;
		removedBatch: ItemStockBatch;
	}> {
		const now = new Date();
		const result = await this.txRunner(async () => {
		const [allItems, allLines] = await Promise.all([
			this.itemRepo.findAllByBusiness(businessId),
			this.recipeRepo.findAllLinesByBusiness(businessId)
		]);

		const preItemsById = new Map<string, Item>(allItems.map((i) => [i.id, i]));
		const preParent = preItemsById.get(parentItemId);
		if (!preParent) {
			throw new Error('El ítem elaborado no existe en este negocio.');
		}
		const preBatch = (preParent.batches ?? []).find((b) => b.id === batchId);
		if (!preBatch) {
			throw new Error('El lote de elaboración seleccionado no existe.');
		}

		// Recolectar los IDs de todos los ítems afectados y bloquearlos con FOR UPDATE en orden determinístico
		const idsToLock = new Set<string>([parentItemId]);
		if (preBatch.productionLedger && preBatch.productionLedger.length > 0) {
			for (const entry of preBatch.productionLedger) {
				idsToLock.add(entry.itemId);
			}
		} else {
			const linesByParentPre = new Map<string, RecipeLine[]>();
			for (const line of allLines) {
				const list = linesByParentPre.get(line.parentItemId) ?? [];
				list.push(line);
				linesByParentPre.set(line.parentItemId, list);
			}
			const q = [parentItemId];
			while (q.length > 0) {
				const curr = q.shift()!;
				for (const line of linesByParentPre.get(curr) ?? []) {
					if (!idsToLock.has(line.componentItemId)) {
						idsToLock.add(line.componentItemId);
						q.push(line.componentItemId);
					}
				}
			}
		}

		const lockedItems = await this.itemRepo.findByIdsForUpdate(Array.from(idsToLock), businessId);
		const itemsById = new Map<string, Item>(allItems.map((i) => [i.id, i]));
		for (const locked of lockedItems) {
			itemsById.set(locked.id, locked);
		}

		const parent = itemsById.get(parentItemId);
		if (!parent) {
			throw new Error('El ítem elaborado no existe en este negocio.');
		}

		const currentBatches = parent.batches ?? [];
		const batchToDelete = currentBatches.find((b) => b.id === batchId);
		if (!batchToDelete) {
			throw new Error('El lote de elaboración seleccionado no existe.');
		}

		if (
			batchToDelete.remainingQuantity < batchToDelete.initialQuantity - 1e-4 ||
			(batchToDelete.discardedQuantity ?? 0) > 0 ||
			batchToDelete.status === 'expired' ||
			batchToDelete.status === 'discarded'
		) {
			throw new Error(
				'No se puede revertir un lote que ya fue consumido parcialmente, descartado o vencido.'
			);
		}

		const restoredComponents: Array<{ item: Item; restoredQty: number }> = [];

		if (batchToDelete.productionLedger && batchToDelete.productionLedger.length > 0) {
			for (const entry of batchToDelete.productionLedger) {
				const comp = itemsById.get(entry.itemId);
				if (!comp) continue;

				const prevBatches = comp.batches ?? [];
				let newBatches = prevBatches;
				let newRefCost = comp.referenceCost;

				if (entry.surplusAddedQty > 0 && entry.surplusBatchId) {
					newBatches = newBatches.filter((b) => b.id !== entry.surplusBatchId);
				}

				if (entry.consumedFromStockQty > 0 && newBatches.length > 0) {
					const res = applyStockRestoration(
						newBatches,
						entry.consumedFromStockQty,
						newRefCost,
						comp.purchaseQuantity,
						now
					);
					newBatches = res.batches;
					newRefCost = res.newReferenceCost;
				}

				const nextStock = reconcileStockWithBatches(
					comp.currentStock,
					prevBatches,
					newBatches,
					entry.consumedFromStockQty - entry.surplusAddedQty
				);

				const updatedComp = await this.itemRepo.update(comp.id, businessId, {
					currentStock: nextStock,
					referenceCost: newRefCost,
					batches: newBatches
				});

				if (updatedComp) {
					itemsById.set(comp.id, updatedComp);
					restoredComponents.push({
						item: updatedComp,
						restoredQty: entry.consumedFromStockQty
					});
				}
			}
		} else {
			const producedQty = batchToDelete.initialQuantity;
			const linesByParent = new Map<string, RecipeLine[]>();
			for (const line of allLines) {
				const list = linesByParent.get(line.parentItemId) ?? [];
				list.push(line);
				linesByParent.set(line.parentItemId, list);
			}

			const restorationsMap = new Map<string, { item: Item; qty: number }>();
			const queue: Array<{ itemId: string; qtyNeeded: number }> = [
				{ itemId: parentItemId, qtyNeeded: producedQty }
			];

			let safetyCount = 0;
			while (queue.length > 0 && safetyCount < 1000) {
				safetyCount++;
				const current = queue.shift()!;
				const currentItem = itemsById.get(current.itemId);
				if (!currentItem) continue;

				const lines = linesByParent.get(current.itemId) ?? [];
				const currentYield = currentItem.yieldQuantity > 0 ? currentItem.yieldQuantity : 1;

				for (const line of lines) {
					const comp = itemsById.get(line.componentItemId);
					if (!comp) continue;

					const requiredInCompBase = calculateRecipeConsumption(
						line.quantity,
						line.unit,
						comp.baseUnit,
						current.qtyNeeded,
						currentYield
					);

					const isImmediate =
						canItemBeMade(comp) && (isImmediateShelfLife(comp) || isPhantomItem(comp));
					if (isImmediate) {
						queue.push({ itemId: comp.id, qtyNeeded: requiredInCompBase });
					} else {
						const existing = restorationsMap.get(comp.id);
						if (existing) {
							existing.qty += requiredInCompBase;
						} else {
							restorationsMap.set(comp.id, { item: comp, qty: requiredInCompBase });
						}
					}
				}
			}

			for (const { item: comp, qty: qtyToRestore } of restorationsMap.values()) {
				const prevBatches = comp.batches ?? [];
				let newBatches = prevBatches;
				let newRefCost = comp.referenceCost;

				if (newBatches.length > 0) {
					const res = applyStockRestoration(
						newBatches,
						qtyToRestore,
						comp.referenceCost,
						comp.purchaseQuantity,
						now
					);
					newBatches = res.batches;
					newRefCost = res.newReferenceCost;
				}

				const nextStock = reconcileStockWithBatches(
					comp.currentStock,
					prevBatches,
					newBatches,
					qtyToRestore
				);

				const updatedComp = await this.itemRepo.update(comp.id, businessId, {
					currentStock: nextStock,
					referenceCost: newRefCost,
					batches: newBatches
				});

				if (updatedComp) {
					itemsById.set(comp.id, updatedComp);
					restoredComponents.push({ item: updatedComp, restoredQty: qtyToRestore });
				}
			}
		}

		// Descontar del padre y eliminar el lote
		const updatedBatches = currentBatches.filter((b) => b.id !== batchId);
		const nextParentStock = reconcileStockWithBatches(
			parent.currentStock,
			currentBatches,
			updatedBatches,
			-batchToDelete.remainingQuantity
		);

		const updatedParent = await this.itemRepo.update(parent.id, businessId, {
			currentStock: nextParentStock,
			batches: updatedBatches
		});

		return {
			parent: updatedParent ?? parent,
			restoredComponents,
			removedBatch: batchToDelete
		};
		});

		this.invalidateExpiryCache(businessId);
		return result;
	}

	private wouldCreateCycle(
		parentItemId: string,
		candidateComponentId: string,
		allLines: RecipeLine[]
	): boolean {
		if (parentItemId === candidateComponentId) return true;

		const childrenMap = new Map<string, string[]>();
		for (const line of allLines) {
			const list = childrenMap.get(line.parentItemId) ?? [];
			list.push(line.componentItemId);
			childrenMap.set(line.parentItemId, list);
		}

		const stack = [candidateComponentId];
		const visited = new Set<string>();

		while (stack.length > 0) {
			const current = stack.pop()!;
			if (current === parentItemId) return true;
			if (visited.has(current)) continue;
			visited.add(current);

			const children = childrenMap.get(current) ?? [];
			for (const childId of children) {
				stack.push(childId);
			}
		}

		return false;
	}
}
