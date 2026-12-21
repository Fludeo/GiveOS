import { fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { getServices } from '#lib/server/container';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';

export async function markOrderItemReadyAction({ request, locals, url }: RequestEvent) {
	if (!locals.user) throw redirect(302, '/login');
	const formData = await request.formData();
	const businessIdParam =
		String(formData.get('businessId') ?? '') || url.searchParams.get('business');
	const { activeBusiness } = await resolveBusinessOrRedirect(locals.user.id, businessIdParam, { requiredSection: 'orders', isStaffAccount: locals.user?.isStaffAccount });

	const { orderService } = getServices();
	const orderId = String(formData.get('orderId') ?? '').trim();
	const orderItemId = String(
		formData.get('orderItemId') ?? formData.get('lineId') ?? ''
	).trim();
	const useDisplayStock = formData.get('useDisplayStock') !== 'false';

	if (!orderId || !orderItemId) {
		return fail(400, {
			error: 'Faltan datos de la orden o línea para marcar como lista.'
		});
	}

	try {
		const updated = await orderService.markOrderItemReady(
			activeBusiness.id,
			orderId,
			orderItemId,
			useDisplayStock
		);
		return {
			success: true,
			message: `Ítem marcado como listo para entregar en ${updated.orderNumber}.`
		};
	} catch (e) {
		return fail(400, {
			error: e instanceof Error ? e.message : 'Error al marcar el ítem como listo.'
		});
	}
}
