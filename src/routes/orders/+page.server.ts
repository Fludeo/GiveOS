import { redirect } from '@sveltejs/kit';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import type { Actions, PageServerLoad } from './$types';
import {
	DEFAULT_BUSINESS_TIMEZONE,
	type ForecastHorizon
} from '#lib/features/orders/domain/order.entity';
import { getServices } from '#lib/server/container';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';
import { getOperationalCapabilities } from '#lib/features/businesses/domain/permissions';
import { updatePaymentSchema } from '#lib/schemas/order.schema';
import { addStockBatchSchema } from '#lib/schemas/stock-batch.schema';
import * as orderActions from './_actions';

export const load: PageServerLoad = async ({ url, locals }) => {
	if (!locals.user) {
		throw redirect(302, '/login');
	}

	const requestedBusinessId = url.searchParams.get('business');
	const requestedTab = url.searchParams.get('tab');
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

	const { itemService, orderService, recipeService, productionOrderService } = getServices();

	const preserveDisplayStock = url.searchParams.get('preserveDisplay') === '1';
	const horizonParam = url.searchParams.get('horizon');
	const validHorizons: ForecastHorizon[] = [
		'today',
		'1d',
		'2d',
		'3d',
		'4d',
		'5d',
		'6d',
		'7d',
		'week',
		'all'
	];
	const forecastHorizon: ForecastHorizon = validHorizons.includes(horizonParam as ForecastHorizon)
		? (horizonParam as ForecastHorizon)
		: 'all';

	const initialTab: 'orders' | 'loop' = requestedTab === 'loop' ? 'loop' : 'orders';
	const timeZone = activeBusiness.settings?.timezone || DEFAULT_BUSINESS_TIMEZONE;

	const now = new Date();
	await itemService.reconcileBusinessExpiredStock(activeBusiness.id, now);

	const [orders, salesProducts, lossMetrics] = await Promise.all([
		orderService.listOrders(activeBusiness.id),
		orderService.listSalesProducts(activeBusiness.id),
		itemService.getLossMetricsByPeriod(activeBusiness.id, timeZone)
	]);

	let items: Awaited<ReturnType<typeof itemService.listItems>> = [];
	let recipeLines: Awaited<ReturnType<typeof recipeService.getAllRecipeLines>> = [];
	let recipeSummaries: Awaited<ReturnType<typeof recipeService.getAllRecipeSummaries>> = {};
	let productionOrders: Awaited<
		ReturnType<typeof productionOrderService.listProductionOrdersWithReadiness>
	> = [];

	if (initialTab === 'loop') {
		[items, recipeLines, recipeSummaries, productionOrders] = await Promise.all([
			itemService.listItems(activeBusiness.id),
			recipeService.getAllRecipeLines(activeBusiness.id),
			recipeService.getAllRecipeSummaries(activeBusiness.id),
			productionOrderService.listProductionOrdersWithReadiness(activeBusiness.id, now)
		]);
	}

	const [updatePaymentForm, addStockBatchForm] = await Promise.all([
		superValidate(zod4(updatePaymentSchema)),
		superValidate(zod4(addStockBatchSchema))
	]);

	return {
		user: locals.user,
		activeBusiness,
		businesses: businessesForShell,
		capabilities,
		items,
		orders,
		salesProducts: salesProducts.filter((p) => p.isActive),
		allSalesProducts: salesProducts,
		recipeLines,
		recipeSummaries,
		productionOrders,
		monthlyLossesByPeriod: lossMetrics.monthlyLossesByPeriod,
		totalAllTimeLosses: lossMetrics.totalAllTimeLosses,
		preserveDisplayStock,
		forecastHorizon,
		initialTab,
		createdOrderNumber: url.searchParams.get('created'),
		updatePaymentForm,
		addStockBatchForm
	};
};

export const actions: Actions = {
	...orderActions
};
