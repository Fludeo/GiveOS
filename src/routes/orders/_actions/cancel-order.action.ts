import { fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { getServices } from '#lib/server/container';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';

export async function cancelOrderAction({ request, locals, url }: RequestEvent) {
	if (!locals.user) throw redirect(302, '/login');
	const formData = await request.formData();
	const businessIdParam =
		String(formData.get('businessId') ?? '') || url.searchParams.get('business');
	const { activeBusiness } = await resolveBusinessOrRedirect(locals.user.id, businessIdParam, { requiredSection: 'orders', isStaffAccount: locals.user?.isStaffAccount });

	const { orderService } = getServices();
	const orderId = String(formData.get('orderId') ?? '');
	const rawDiscard = String(formData.get('discardProducedStock') ?? '')
		.trim()
		.toLowerCase();
	const discardProducedStock = rawDiscard === 'true' || rawDiscard === 'on';

	try {
		const updated = await orderService.cancelOrder(activeBusiness.id, orderId, {
			discardProducedStock,
			recordedByUserId: locals.user.id
		});
		return {
			success: true,
			message: discardProducedStock
				? `Orden ${updated.orderNumber} cancelada y productos elaborados registrados como merma.`
				: `Orden ${updated.orderNumber} cancelada.`
		};
	} catch (e) {
		return fail(400, {
			error: e instanceof Error ? e.message : 'Error al cancelar la orden.'
		});
	}
}
