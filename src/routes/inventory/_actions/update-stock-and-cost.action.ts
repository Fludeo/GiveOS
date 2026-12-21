import { fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { getServices } from '#lib/server/container';
import {
	applyStockConsumption,
	isImmediateShelfLife,
	reconcileStockWithBatches,
	type UnitOfMeasure
} from '#lib/features/items/domain/item.entity';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';

export async function updateStockAndCostAction({ request, locals, url }: RequestEvent) {
	if (!locals.user) throw redirect(302, '/login');
	const formData = await request.formData();
	const businessIdParam =
		String(formData.get('businessId') ?? '') || url.searchParams.get('business');
	const { activeBusiness } = await resolveBusinessOrRedirect(locals.user.id, businessIdParam, { requiredSection: 'inventory', isStaffAccount: locals.user?.isStaffAccount });

	const { itemService, recipeService } = getServices();
	const id = String(formData.get('id') ?? '');
	const name = formData.has('name') ? String(formData.get('name') ?? '').trim() : undefined;
	const baseUnit = formData.has('baseUnit')
		? (String(formData.get('baseUnit') ?? '') as UnitOfMeasure)
		: undefined;
	const currentStock = Number(formData.get('currentStock') ?? 0);
	const minStock = Number(formData.get('minStock') ?? 0);
	const referenceCost = Number(formData.get('referenceCost') ?? 0);
	const purchaseQuantity = Number(formData.get('purchaseQuantity') ?? 1);

	try {
		const existing = await itemService.getItemById(id, activeBusiness.id);
		if (!existing) {
			return fail(404, { error: 'Ítem no encontrado.' });
		}

		const targetStock = Number.isFinite(currentStock) && currentStock >= 0 ? currentStock : 0;
		const stockDelta = targetStock - existing.currentStock;

		if (isImmediateShelfLife(existing) && formData.has('currentStock') && (targetStock > 0 || stockDelta > 0)) {
			return fail(400, {
				error: `"${existing.name}" es de uso inmediato (sin stock físico) y no admite carga manual de stock.`
			});
		}

		// Si es un artículo de solo producción y se incrementa su stock, descontar proporcionalmente sus ingredientes
		if (existing.replenishmentMode === 'make' && stockDelta > 0) {
			await recipeService.produceItemBatch(activeBusiness.id, id, stockDelta);
		}

		let nextBatches = existing.batches;
		let nextRefCost =
			Number.isFinite(referenceCost) && referenceCost >= 0 ? referenceCost : existing.referenceCost;

		if (formData.has('currentStock') && stockDelta < 0 && existing.batches && existing.batches.length > 0) {
			const effectivePurchaseQty =
				Number.isFinite(purchaseQuantity) && purchaseQuantity > 0
					? purchaseQuantity
					: existing.purchaseQuantity;
			const res = applyStockConsumption(
				existing.batches,
				Math.abs(stockDelta),
				nextRefCost,
				effectivePurchaseQty
			);
			nextBatches = res.batches;
			if (!formData.has('referenceCost')) {
				nextRefCost = res.newReferenceCost;
			}
		}

		const reconciledTargetStock =
			nextBatches !== existing.batches
				? reconcileStockWithBatches(
						existing.currentStock,
						existing.batches ?? [],
						nextBatches ?? [],
						stockDelta
					)
				: targetStock;

		const updated = await itemService.updateItem(id, activeBusiness.id, {
			name: name ? name : undefined,
			baseUnit: baseUnit ? baseUnit : undefined,
			currentStock: formData.has('currentStock') && !(existing.replenishmentMode === 'make' && stockDelta > 0)
				? reconciledTargetStock
				: undefined,
			minStock: Number.isFinite(minStock) && minStock >= 0 ? minStock : 0,
			referenceCost: nextRefCost,
			purchaseQuantity:
				Number.isFinite(purchaseQuantity) && purchaseQuantity > 0 ? purchaseQuantity : 1,
			...(nextBatches !== existing.batches ? { batches: nextBatches } : {})
		});
		return {
			success: true,
			message:
				existing.replenishmentMode === 'make' && stockDelta > 0
					? `Stock de "${updated.name}" incrementado (+${stockDelta} ${updated.baseUnit}) e ingredientes de su receta descontados.`
					: `Existencias y costos de "${updated.name}" (${updated.code}) actualizados.`
		};
	} catch (e) {
		return fail(400, {
			error: e instanceof Error ? e.message : 'Error al actualizar el inventario.'
		});
	}
}
