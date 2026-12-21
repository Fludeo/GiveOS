import { fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { getServices } from '#lib/server/container';
import {
	REPLENISHMENT_MODES,
	UNITS_OF_MEASURE,
	type ReplenishmentMode,
	type UnitOfMeasure
} from '#lib/features/items/domain/item.entity';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';

export async function createItemAction({ request, locals, url }: RequestEvent) {
	if (!locals.user) throw redirect(302, '/login');
	const formData = await request.formData();
	const businessIdParam =
		String(formData.get('businessId') ?? '') || url.searchParams.get('business');
	const { activeBusiness } = await resolveBusinessOrRedirect(locals.user.id, businessIdParam, { requiredSection: 'dashboard', isStaffAccount: locals.user?.isStaffAccount });

	const { itemService } = getServices();
	const name = String(formData.get('name') ?? '').trim();
	const replenishmentMode = String(
		formData.get('replenishmentMode') ?? formData.get('type') ?? 'buy'
	) as ReplenishmentMode;
	const baseUnit = String(formData.get('baseUnit') ?? 'g') as UnitOfMeasure;
	const referenceCost = Number(formData.get('referenceCost') ?? 0);
	const purchaseQuantity = Number(formData.get('purchaseQuantity') ?? 1);
	const yieldQuantity = Number(formData.get('yieldQuantity') ?? 1);
	const currentStock = Number(formData.get('currentStock') ?? 0);
	const minStock = Number(formData.get('minStock') ?? 0);
	const notes = String(formData.get('notes') ?? '').trim() || null;

	if (!REPLENISHMENT_MODES.includes(replenishmentMode)) {
		return fail(400, { error: 'Modo de obtención inválido.' });
	}
	if (!UNITS_OF_MEASURE.includes(baseUnit)) {
		return fail(400, { error: 'Unidad de medida inválida.' });
	}

	try {
		const created = await itemService.createItem({
			businessId: activeBusiness.id,
			name,
			replenishmentMode,
			baseUnit,
			referenceCost: Number.isFinite(referenceCost) ? referenceCost : 0,
			purchaseQuantity:
				Number.isFinite(purchaseQuantity) && purchaseQuantity > 0 ? purchaseQuantity : 1,
			yieldQuantity: Number.isFinite(yieldQuantity) && yieldQuantity > 0 ? yieldQuantity : 1,
			currentStock: Number.isFinite(currentStock) && currentStock >= 0 ? currentStock : 0,
			minStock: Number.isFinite(minStock) && minStock >= 0 ? minStock : 0,
			notes
		});
		return {
			success: true,
			message: `Ítem "${created.name}" (${created.code}) dado de alta correctamente.`
		};
	} catch (e) {
		return fail(400, { error: e instanceof Error ? e.message : 'Error al dar de alta el ítem.' });
	}
}
