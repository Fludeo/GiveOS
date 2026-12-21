import { redirect } from '@sveltejs/kit';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import type { Actions, PageServerLoad } from './$types';
import { getServices } from '#lib/server/container';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';
import { getOperationalCapabilities } from '#lib/features/businesses/domain/permissions';
import { addStockBatchSchema } from '#lib/schemas/stock-batch.schema';
import {
	prefillHistoricalForecastAction,
	confirmMrpPlanAction
} from '../orders/_actions/mrp-planning.actions';
import { addStockBatchAction } from '../inventory/_actions/add-stock-batch.action';
import { deleteStockBatchAction } from '../inventory/_actions/delete-stock-batch.action';
import { discardStockAction } from '../inventory/_actions/discard-stock.action';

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

	const addStockBatchForm = await superValidate(zod4(addStockBatchSchema));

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
		openProductionOrders,
		addStockBatchForm
	};
};

export const actions: Actions = {
	prefillHistoricalForecast: prefillHistoricalForecastAction,
	confirmMrpPlan: confirmMrpPlanAction,
	addStockBatch: addStockBatchAction,
	deleteStockBatch: deleteStockBatchAction,
	discardStock: discardStockAction
};
