import { redirect } from '@sveltejs/kit';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import type { Actions, PageServerLoad } from './$types';
import { getServices } from '#lib/server/container';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';
import { getOperationalCapabilities } from '#lib/features/businesses/domain/permissions';
import { addStockBatchSchema } from '#lib/schemas/stock-batch.schema';
import {
	createManualProductionOrderAction,
	startProductionOrderAction,
	cancelProductionOrderAction,
	completeProductionOrderAction
} from '../inventory/_actions/production-orders.actions';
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

	const addStockBatchForm = await superValidate(zod4(addStockBatchSchema));

	return {
		user: locals.user,
		activeBusiness,
		businesses: businessesForShell,
		capabilities,
		items,
		recipeLines,
		recipeSummaries,
		productionOrders,
		addStockBatchForm,
		initialBatchFilter: url.searchParams.get('batch'),
		initialNewItemId: url.searchParams.get('newItem')
	};
};

export const actions: Actions = {
	createManualProductionOrder: createManualProductionOrderAction,
	startProductionOrder: startProductionOrderAction,
	cancelProductionOrder: cancelProductionOrderAction,
	completeProductionOrder: completeProductionOrderAction,
	addStockBatch: addStockBatchAction,
	deleteStockBatch: deleteStockBatchAction,
	discardStock: discardStockAction
};
