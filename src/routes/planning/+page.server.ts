import { redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getServices } from '#lib/server/container';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';
import { getOperationalCapabilities } from '#lib/features/businesses/domain/permissions';
import {
	prefillHistoricalForecastAction,
	confirmMrpPlanAction
} from '../orders/_actions/mrp-planning.actions';

export const load: PageServerLoad = async ({ url, locals }) => {
	if (!locals.user) {
		throw redirect(302, '/login');
	}

	const requestedBusinessId = url.searchParams.get('business');
	const { businessesForShell, activeBusiness, activeMembership } = await resolveBusinessOrRedirect(
		locals.user.id,
		requestedBusinessId,
		{
			requiredSection: 'planning',
			isStaffAccount: locals.user.isStaffAccount
		}
	);

	const capabilities = getOperationalCapabilities(activeMembership);
	const { itemService, orderService, recipeService, productionOrderRepository } = getServices();
	const now = new Date();
	await itemService.reconcileBusinessExpiredStock(activeBusiness.id, now);

	const [items, recipeLines, recipeSummaries, allSalesProducts, orders, openProductionOrders] =
		await Promise.all([
			itemService.listItems(activeBusiness.id),
			recipeService.getAllRecipeLines(activeBusiness.id),
			recipeService.getAllRecipeSummaries(activeBusiness.id),
			orderService.listSalesProducts(activeBusiness.id),
			orderService.listOrders(activeBusiness.id),
			productionOrderRepository.findOpenByBusiness(activeBusiness.id)
		]);

	return {
		user: locals.user,
		activeBusiness,
		businesses: businessesForShell,
		capabilities,
		items,
		recipeLines,
		recipeSummaries,
		allSalesProducts,
		orders,
		openProductionOrders
	};
};

export const actions: Actions = {
	prefillHistoricalForecast: prefillHistoricalForecastAction,
	confirmMrpPlan: confirmMrpPlanAction
};
