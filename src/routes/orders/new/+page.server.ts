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
	const { memberships, activeBusiness } = await resolveBusinessOrRedirect(
		locals.user.id,
		requestedBusinessId
	);

	const { itemService, orderService } = getServices();

	await itemService.reconcileBusinessExpiredStock(activeBusiness.id);

	const salesProducts = await orderService.listSalesProducts(activeBusiness.id);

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
		businesses: memberships.map((m) => ({ ...m.business, role: m.role })),
		salesProducts: salesProducts.filter((p) => p.isActive),
		form
	};
};

export const actions: Actions = {
	...newOrderActions
};
