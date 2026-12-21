import { redirect } from '@sveltejs/kit';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import type { Actions, PageServerLoad } from './$types';
import { getServices } from '#lib/server/container';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';
import { canAccessSection } from '#lib/features/businesses/domain/permissions';
import { addRecipeLineSchema } from '#lib/schemas/recipe-line.schema';
import { saveRecipeOperationalCostsSchema } from '#lib/schemas/recipe-operational-costs.schema';
import { createItemSchema, updateItemSchema } from '#lib/schemas/item.schema';
import { createSalesProductSchema, updateSalesProductSchema } from '#lib/schemas/sales-product.schema';
import { addStockBatchSchema } from '#lib/schemas/stock-batch.schema';
import { DEFAULT_BUSINESS_TIMEZONE } from '#lib/features/orders/domain/order.entity';
import * as inventoryActions from './_actions';

export const load: PageServerLoad = async ({ url, locals }) => {
	if (!locals.user) {
		throw redirect(302, '/login');
	}

	const requestedBusinessId = url.searchParams.get('business');
	if (url.searchParams.get('tab') === 'products') {
		const target = requestedBusinessId
			? `/products?business=${encodeURIComponent(requestedBusinessId)}`
			: '/products';
		throw redirect(302, target);
	}
	if (url.searchParams.get('tab') === 'production') {
		const target = requestedBusinessId
			? `/production?business=${encodeURIComponent(requestedBusinessId)}`
			: '/production';
		throw redirect(302, target);
	}

	const { businessesForShell, activeBusiness, activeMembership } = await resolveBusinessOrRedirect(
		locals.user.id,
		requestedBusinessId,
		{ requiredSection: 'inventory', isStaffAccount: locals.user.isStaffAccount }
	);

	const { itemService, recipeService, orderService } = getServices();
	const timeZone = activeBusiness.settings?.timezone || DEFAULT_BUSINESS_TIMEZONE;

	const now = new Date();
	await itemService.reconcileBusinessExpiredStock(activeBusiness.id, now);

	const [
		items,
		recipeSummaries,
		salesProducts,
		stockLosses,
		lossMetrics,
		rawMaterialAtpMap
	] = await Promise.all([
		itemService.listItems(activeBusiness.id),
		recipeService.getAllRecipeSummaries(activeBusiness.id),
		orderService.listSalesProducts(activeBusiness.id),
		itemService.listStockLosses(activeBusiness.id, { limit: 200 }),
		itemService.getLossMetricsByPeriod(activeBusiness.id, timeZone),
		orderService.getRawMaterialAtpMap(activeBusiness.id, now)
	]);

	const selectedParam = url.searchParams.get('item');
	const defaultItem =
		items.find((i) => i.id === selectedParam) ??
		items.find((i) => i.replenishmentMode === 'make' || i.replenishmentMode === 'both') ??
		items[0] ??
		null;

	const selectedRecipeTree = defaultItem
		? await recipeService.getRecipeTree(activeBusiness.id, defaultItem.id)
		: null;

	const tabParam = url.searchParams.get('tab');
	const initialTab: 'stock' | 'recipes' | 'costs' | 'products' | 'losses' =
		tabParam === 'recipes' || tabParam === 'bom'
			? 'recipes'
			: tabParam === 'costs'
				? 'costs'
				: tabParam === 'products'
					? 'products'
					: tabParam === 'losses'
						? 'losses'
						: tabParam === 'stock'
							? 'stock'
							: selectedParam
								? 'recipes'
								: 'stock';

	const addRecipeLineForm = await superValidate(zod4(addRecipeLineSchema));
	const recipeCostsForm = await superValidate(zod4(saveRecipeOperationalCostsSchema));
	const createItemForm = await superValidate(zod4(createItemSchema));
	const newSalesProductForm = await superValidate(zod4(createSalesProductSchema));
	const editSalesProductForm = await superValidate(zod4(updateSalesProductSchema));
	const adjustItemForm = await superValidate(zod4(updateItemSchema));
	const editRecipeItemForm = await superValidate(zod4(updateItemSchema));
	const addStockBatchForm = await superValidate(zod4(addStockBatchSchema));

	return {
		user: locals.user,
		activeBusiness,
		businesses: businessesForShell,
		items,
		recipeSummaries,
		selectedRecipeTree,
		salesProducts,
		stockLosses,
		rawMaterialAtpMap,
		canAccessProduction: canAccessSection(activeMembership, 'production'),
		monthlyLossSummary: lossMetrics.currentMonthSummary,
		initialTab,
		restockItemId: url.searchParams.get('restock'),
		addRecipeLineForm,
		recipeCostsForm,
		createItemForm,
		newSalesProductForm,
		editSalesProductForm,
		adjustItemForm,
		editRecipeItemForm,
		addStockBatchForm
	};
};

export const actions: Actions = {
	...inventoryActions
};
