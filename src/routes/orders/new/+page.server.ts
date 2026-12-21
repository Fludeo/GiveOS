import { redirect } from '@sveltejs/kit';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import type { Actions, PageServerLoad } from './$types';
import { getServices } from '#lib/server/container';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';
import { createOrderSchema } from '#lib/schemas/order.schema';
import * as newOrderActions from './_actions';

export const load: PageServerLoad = async ({ url, locals }) => {
	if (!locals.user) {
		throw redirect(302, '/login');
	}

	const requestedBusinessId = url.searchParams.get('business');
	const { businessesForShell, activeBusiness } = await resolveBusinessOrRedirect(
		locals.user.id,
		requestedBusinessId,
		{ requiredSection: 'orders', isStaffAccount: locals.user.isStaffAccount }
	);

	const { itemService, orderService } = getServices();

	const now = new Date();
	await itemService.reconcileBusinessExpiredStock(activeBusiness.id, now);

	const [salesProducts, rawMaterialAtpMap] = await Promise.all([
		orderService.listSalesProducts(activeBusiness.id),
		orderService.getRawMaterialAtpMap(activeBusiness.id, now)
	]);
	const productAvailabilityMap = await orderService.getProductAvailabilityMap(
		activeBusiness.id,
		now,
		rawMaterialAtpMap
	);

	const form = await superValidate(
		{
			businessId: activeBusiness.id,
			customerName: 'Cliente Mostrador',
			paymentStatus: 'paid',
			paidAmount: 0,
			lines: []
		},
		zod4(createOrderSchema),
		{ errors: false }
	);

	return {
		user: locals.user,
		activeBusiness,
		businesses: businessesForShell,
		salesProducts: salesProducts.filter((p) => p.isActive),
		productAvailabilityMap,
		rawMaterialAtpMap,
		form
	};
};

export const actions: Actions = {
	...newOrderActions
};
