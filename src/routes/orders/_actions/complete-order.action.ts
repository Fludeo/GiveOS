import { fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { getServices } from '#lib/server/container';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';

export async function completeOrderAction({ request, locals, url }: RequestEvent) {
	if (!locals.user) throw redirect(302, '/login');
	const formData = await request.formData();
	const businessIdParam =
		String(formData.get('businessId') ?? '') || url.searchParams.get('business');
	const { activeBusiness } = await resolveBusinessOrRedirect(locals.user.id, businessIdParam, { requiredSection: 'orders', isStaffAccount: locals.user?.isStaffAccount });

	const { orderService } = getServices();
	const orderId = String(formData.get('orderId') ?? '').trim();
	const useDisplayStock = formData.get('useDisplayStock') !== 'false';
	const markAsPaid = formData.get('markAsPaid') !== 'false';

	if (!orderId) {
		return fail(400, {
			error: 'Falta el identificador de la orden.'
		});
	}

	try {
		const updated = await orderService.completeOrderJustInTime(
			activeBusiness.id,
			orderId,
			useDisplayStock,
			markAsPaid
		);
		return {
			success: true,
			message: markAsPaid
				? `Orden ${updated.orderNumber} entregada y cobrada.`
				: `Orden ${updated.orderNumber} entregada con saldo pendiente.`
		};
	} catch (e) {
		return fail(400, {
			error: e instanceof Error ? e.message : 'Error al completar la orden.'
		});
	}
}
