import { redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getServices } from '#lib/server/container';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';
import { getOperationalCapabilities } from '#lib/features/businesses/domain/permissions';
import {
	createManualProductionOrderAction,
	startProductionOrderAction,
	cancelProductionOrderAction,
	completeProductionOrderAction
} from '../inventory/_actions/production-orders.actions';

export const load: PageServerLoad = async ({ url, locals }) => {
	if (!locals.user) {
		throw redirect(302, '/login');
	}

	const requestedBusinessId = url.searchParams.get('business');
	const { businessesForShell, activeBusiness, activeMembership } = await resolveBusinessOrRedirect(
		locals.user.id,
		requestedBusinessId,
		{
			requiredSection: 'production',
			isStaffAccount: locals.user.isStaffAccount
		}
	);

	const capabilities = getOperationalCapabilities(activeMembership);
	const { itemService, recipeService, productionOrderService } = getServices();
	const now = new Date();
	await itemService.reconcileBusinessExpiredStock(activeBusiness.id, now);

	const [items, recipeLines, recipeSummaries, productionOrders] = await Promise.all([
		itemService.listItems(activeBusiness.id),
		recipeService.getAllRecipeLines(activeBusiness.id),
		recipeService.getAllRecipeSummaries(activeBusiness.id),
		productionOrderService.listProductionOrdersWithReadiness(activeBusiness.id, now)
	]);

	return {
		user: locals.user,
		activeBusiness,
		businesses: businessesForShell,
		capabilities,
		items,
		recipeLines,
		recipeSummaries,
		productionOrders,
		initialBatchFilter: url.searchParams.get('batch'),
		initialNewItemId: url.searchParams.get('newItem')
	};
};

export const actions: Actions = {
	createManualProductionOrder: createManualProductionOrderAction,
	startProductionOrder: startProductionOrderAction,
	cancelProductionOrder: cancelProductionOrderAction,
	completeProductionOrder: completeProductionOrderAction
};
