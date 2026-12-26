import { redirect } from '@sveltejs/kit';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import type { Actions, PageServerLoad } from './$types';
import { DEFAULT_BUSINESS_TIMEZONE } from '#lib/features/orders/domain/order.entity';
import { getServices } from '#lib/server/container';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';
import { getOperationalCapabilities } from '#lib/features/businesses/domain/permissions';
import { updatePaymentSchema } from '#lib/schemas/order.schema';
import * as orderActions from './_actions';

export const load: PageServerLoad = async ({ url, locals }) => {
	if (!locals.user) {
		throw redirect(302, '/login');
	}

	const requestedBusinessId = url.searchParams.get('business');
	const requestedTab = url.searchParams.get('tab');
	if (requestedTab === 'loop') {
		const next = new URL('/orders/loop', url);
		for (const [k, v] of url.searchParams.entries()) {
			if (k !== 'tab') next.searchParams.set(k, v);
		}
		throw redirect(302, `${next.pathname}${next.search}`);
	}
	if (requestedTab === 'forecast') {
		const target = requestedBusinessId
			? `/planning?business=${encodeURIComponent(requestedBusinessId)}`
			: '/planning';
		throw redirect(302, target);
	}
	if (url.searchParams.get('new') === '1') {
		const target = requestedBusinessId
			? `/orders/new?business=${encodeURIComponent(requestedBusinessId)}`
			: '/orders/new';
		throw redirect(302, target);
	}
	const { businessesForShell, activeBusiness, activeMembership } = await resolveBusinessOrRedirect(
		locals.user.id,
		requestedBusinessId,
		{
			requiredSection: 'orders',
			isStaffAccount: locals.user.isStaffAccount
		}
	);
	const capabilities = getOperationalCapabilities(activeMembership);

	const { itemService, orderService } = getServices();

	const preserveDisplayStock = url.searchParams.get('preserveDisplay') === '1';
	const timeZone = activeBusiness.settings?.timezone || DEFAULT_BUSINESS_TIMEZONE;

	const now = new Date();
	await itemService.reconcileBusinessExpiredStock(activeBusiness.id, now);

	const [orders, salesProducts, lossMetrics] = await Promise.all([
		orderService.listOrders(activeBusiness.id),
		orderService.listSalesProducts(activeBusiness.id),
		itemService.getLossMetricsByPeriod(activeBusiness.id, timeZone)
	]);

	const updatePaymentForm = await superValidate(zod4(updatePaymentSchema));

	return {
		user: locals.user,
		activeBusiness,
		businesses: businessesForShell,
		capabilities,
		orders,
		salesProducts: salesProducts.filter((p) => p.isActive),
		allSalesProducts: salesProducts,
		monthlyLossesByPeriod: lossMetrics.monthlyLossesByPeriod,
		totalAllTimeLosses: lossMetrics.totalAllTimeLosses,
		preserveDisplayStock,
		createdOrderNumber: url.searchParams.get('created'),
		updatePaymentForm
	};
};

export const actions: Actions = {
	...orderActions
};
