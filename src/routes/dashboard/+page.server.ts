import { redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getServices } from '#lib/server/container';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';
import * as dashboardActions from './_actions';

export const load: PageServerLoad = async ({ url, locals }) => {
	if (!locals.user) {
		throw redirect(302, '/login');
	}

	const requestedBusinessId = url.searchParams.get('business');
	const { businessesForShell, activeBusiness } = await resolveBusinessOrRedirect(
		locals.user.id,
		requestedBusinessId,
		{ requiredSection: 'dashboard', isStaffAccount: locals.user.isStaffAccount }
	);

	const { itemService, recipeService, orderService } = getServices();

	await itemService.reconcileBusinessExpiredStock(activeBusiness.id);

	const [items, recipeSummaries, preorderForecast, salesProducts, orders] = await Promise.all([
		itemService.listItems(activeBusiness.id),
		recipeService.getAllRecipeSummaries(activeBusiness.id),
		orderService.getPreorderForecast(activeBusiness.id),
		orderService.listSalesProducts(activeBusiness.id),
		orderService.listOrders(activeBusiness.id)
	]);

	return {
		user: locals.user,
		activeBusiness,
		businesses: businessesForShell,
		items,
		recipeSummaries,
		preorderForecast,
		salesProducts: salesProducts.filter((p) => p.isActive),
		orders
	};
};

export const actions: Actions = {
	...dashboardActions
};
