import { fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { getServices } from '#lib/server/container';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';
import { createItemSchema } from '#lib/schemas/item.schema';
import type { LotSizingMode, ReplenishmentMode, ShelfLifePolicy } from '#lib/features/items/domain/item.entity';

export async function createItemAction({ request, locals, url }: RequestEvent) {
	if (!locals.user) throw redirect(302, '/login');

	const form = await superValidate(request, zod4(createItemSchema));
	if (!form.valid) {
		return fail(400, { form });
	}

	const businessIdParam =
		form.data.businessId || url.searchParams.get('business');
	const { activeBusiness } = await resolveBusinessOrRedirect(locals.user.id, businessIdParam, { requiredSection: 'inventory', isStaffAccount: locals.user?.isStaffAccount });

	const { itemService } = getServices();

	try {
		const replenishmentMode: ReplenishmentMode = form.data.replenishmentMode ?? 'buy';
		const canMake = replenishmentMode === 'make' || replenishmentMode === 'both';
		const yieldQty = form.data.yieldQuantity > 0 ? form.data.yieldQuantity : 1;
		const activeMinutes = Math.max(0, Math.round(form.data.prepTimeMinutes || 0));
		const passiveMinutes = Math.max(0, Math.round(form.data.passiveTimeMinutes || 0));
		const lotSizingMode: LotSizingMode =
			form.data.lotSizingMode ??
			(form.data.isPrepTimeScalable ? 'exact' : 'batch_multiple');
		const batchStep =
			typeof form.data.batchStep === 'number' && form.data.batchStep > 0
				? form.data.batchStep
				: null;
		const minBatchQuantity =
			lotSizingMode === 'min_plus_step' &&
			typeof form.data.minBatchQuantity === 'number' &&
			form.data.minBatchQuantity > 0
				? form.data.minBatchQuantity
				: null;
		const isPhantom = canMake && Boolean(form.data.isPhantom);
		const batchMode = lotSizingMode === 'exact' ? ('divisible' as const) : ('fixed_batch' as const);
		const shelfLifePolicy: ShelfLifePolicy = canMake
			? (form.data.shelfLifePolicy ?? 'none')
			: 'none';
		const shelfLifeValue =
			canMake &&
			(shelfLifePolicy === 'hours' || shelfLifePolicy === 'days') &&
			typeof form.data.shelfLifeValue === 'number' &&
			form.data.shelfLifeValue > 0
				? form.data.shelfLifeValue
				: null;
		const isNonStockable = canMake && (shelfLifePolicy === 'immediate' || isPhantom);

		const created = await itemService.createItem({
			businessId: activeBusiness.id,
			name: form.data.name.trim(),
			replenishmentMode,
			baseUnit: form.data.baseUnit as any,
			referenceCost: form.data.referenceCost,
			purchaseQuantity: form.data.purchaseQuantity,
			yieldQuantity: yieldQty,
			prepTimeMinutes: activeMinutes,
			passiveTimeMinutes: passiveMinutes,
			isPrepTimeScalable: lotSizingMode === 'exact',
			currentStock: isNonStockable ? 0 : form.data.currentStock,
			minStock: isNonStockable ? 0 : form.data.minStock,
			recipeConfig: canMake
				? {
						yieldQuantity: yieldQty,
						activeTimeMinutes: activeMinutes,
						passiveTimeMinutes: passiveMinutes,
						lotSizingMode,
						batchStep,
						minBatchQuantity,
						isPhantom,
						batchMode,
						isScalable: lotSizingMode === 'exact',
						shelfLifePolicy,
						shelfLifeValue,
						operationalCosts: [],
						notes: form.data.notes?.trim() || null
					}
				: null,
			notes: form.data.notes?.trim() || null
		});

		return {
			form,
			success: true,
			message: `Artículo "${created.name}" creado correctamente.`
		};
	} catch (e) {
		return fail(400, {
			form,
			error: e instanceof Error ? e.message : 'Error al crear el ítem.'
		});
	}
}
