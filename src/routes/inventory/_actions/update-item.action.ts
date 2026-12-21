import { fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { superValidate, message } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { getServices } from '#lib/server/container';
import {
	getLotSizingMode,
	getShelfLifePolicy,
	getShelfLifeValue,
	type LotSizingMode,
	type ReplenishmentMode,
	type ShelfLifePolicy,
	type UnitOfMeasure
} from '#lib/features/items/domain/item.entity';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';
import { updateItemSchema } from '#lib/schemas/item.schema';

export async function updateItemAction({ request, locals, url }: RequestEvent) {
	if (!locals.user) throw redirect(302, '/login');

	const form = await superValidate(request, zod4(updateItemSchema));
	if (!form.valid) {
		return fail(400, { form });
	}

	const businessIdParam =
		form.data.businessId || url.searchParams.get('business');
	const { activeBusiness } = await resolveBusinessOrRedirect(locals.user.id, businessIdParam, { requiredSection: 'inventory', isStaffAccount: locals.user?.isStaffAccount });

	const { itemService } = getServices();
	const existing = await itemService.getItemById(form.data.id, activeBusiness.id);
	if (!existing) {
		return fail(404, { form, error: 'Ítem no encontrado.' });
	}

	const name = form.data.name.trim() || existing.name;
	const replenishmentMode: ReplenishmentMode =
		form.data.replenishmentMode ?? existing.replenishmentMode;
	const canMake = replenishmentMode === 'make' || replenishmentMode === 'both';
	const baseUnit = (form.data.baseUnit as UnitOfMeasure) || existing.baseUnit;
	const referenceCost = form.data.referenceCost ?? existing.referenceCost;
	const purchaseQuantity = form.data.purchaseQuantity ?? existing.purchaseQuantity;
	const yieldQuantity = form.data.yieldQuantity ?? existing.yieldQuantity;
	const minStock = form.data.minStock ?? existing.minStock;
	const notes = form.data.notes?.trim() || null;

	let recipeConfig = existing.recipeConfig;
	let effectiveMinStock = Number.isFinite(minStock) && minStock >= 0 ? minStock : 0;

	if (
		canMake ||
		form.data.shelfLifePolicy !== undefined ||
		form.data.yieldQuantity !== undefined ||
		form.data.lotSizingMode !== undefined ||
		form.data.isPhantom !== undefined ||
		form.data.isPrepTimeScalable !== undefined
	) {
		const shelfLifePolicy: ShelfLifePolicy =
			form.data.shelfLifePolicy ?? getShelfLifePolicy(existing);
		const rawShelfValue =
			form.data.shelfLifeValue !== undefined
				? form.data.shelfLifeValue
				: getShelfLifeValue(existing);
		const shelfLifeValue =
			(shelfLifePolicy === 'hours' || shelfLifePolicy === 'days') &&
			typeof rawShelfValue === 'number' &&
			rawShelfValue > 0
				? rawShelfValue
				: null;

		const lotSizingMode: LotSizingMode =
			form.data.lotSizingMode ??
			(form.data.isPrepTimeScalable !== undefined
				? form.data.isPrepTimeScalable
					? 'exact'
					: 'batch_multiple'
				: getLotSizingMode(existing));
		const batchStep =
			form.data.batchStep !== undefined
				? form.data.batchStep && form.data.batchStep > 0
					? form.data.batchStep
					: null
				: (existing.recipeConfig?.batchStep ?? null);
		const minBatchQuantity =
			form.data.minBatchQuantity !== undefined
				? form.data.minBatchQuantity && form.data.minBatchQuantity > 0
					? form.data.minBatchQuantity
					: null
				: (existing.recipeConfig?.minBatchQuantity ?? null);
		const isPhantom =
			form.data.isPhantom !== undefined
				? Boolean(form.data.isPhantom)
				: Boolean(existing.recipeConfig?.isPhantom);
		const isDivisible = lotSizingMode === 'exact';
		const batchMode = isDivisible ? ('divisible' as const) : ('fixed_batch' as const);

		if (shelfLifePolicy === 'immediate' || isPhantom) {
			effectiveMinStock = 0;
		}

		recipeConfig = {
			yieldQuantity: Number.isFinite(yieldQuantity) && yieldQuantity > 0 ? yieldQuantity : 1,
			activeTimeMinutes: existing.recipeConfig?.activeTimeMinutes ?? 0,
			passiveTimeMinutes: existing.recipeConfig?.passiveTimeMinutes ?? 0,
			lotSizingMode,
			batchStep,
			minBatchQuantity,
			isPhantom,
			batchMode,
			isScalable: isDivisible,
			shelfLifePolicy,
			shelfLifeValue,
			operationalCosts: existing.recipeConfig?.operationalCosts ?? [],
			notes
		};
	}

	try {
		const updated = await itemService.updateItem(form.data.id, activeBusiness.id, {
			name,
			replenishmentMode,
			baseUnit,
			referenceCost: Number.isFinite(referenceCost) ? referenceCost : 0,
			purchaseQuantity:
				Number.isFinite(purchaseQuantity) && purchaseQuantity > 0 ? purchaseQuantity : 1,
			yieldQuantity: Number.isFinite(yieldQuantity) && yieldQuantity > 0 ? yieldQuantity : 1,
			minStock: effectiveMinStock,
			recipeConfig,
			notes
		});
		return message(form, `Ficha técnica de "${updated.name}" (${updated.code}) actualizada.`);
	} catch (e) {
		return fail(400, { form, error: e instanceof Error ? e.message : 'Error al actualizar el ítem.' });
	}
}
