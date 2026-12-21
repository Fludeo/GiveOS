import { redirect } from '@sveltejs/kit';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import type { Actions, PageServerLoad } from './$types';
import { getServices } from '#lib/server/container';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';
import {
	createSalesProductSchema,
	updateSalesProductSchema
} from '#lib/schemas/sales-product.schema';
import {
	createSalesProduct,
	updateSalesProduct,
	deleteSalesProduct,
	toggleSalesProductShortcut
} from '../inventory/_actions';

export const load: PageServerLoad = async ({ url, locals }) => {
	if (!locals.user) {
		throw redirect(302, '/login');
	}

	const requestedBusinessId = url.searchParams.get('business');
	const { businessesForShell, activeBusiness } = await resolveBusinessOrRedirect(
		locals.user.id,
		requestedBusinessId,
		{ requiredSection: 'products', isStaffAccount: locals.user.isStaffAccount }
	);

	const { itemService, recipeService, orderService } = getServices();

	const [items, recipeSummaries, salesProducts] = await Promise.all([
		itemService.listItems(activeBusiness.id),
		recipeService.getAllRecipeSummaries(activeBusiness.id),
		orderService.listSalesProducts(activeBusiness.id)
	]);

	const newSalesProductForm = await superValidate(zod4(createSalesProductSchema));
	const editSalesProductForm = await superValidate(zod4(updateSalesProductSchema));

	return {
		user: locals.user,
		activeBusiness,
		businesses: businessesForShell,
		items,
		recipeSummaries,
		salesProducts,
		newSalesProductForm,
		editSalesProductForm
	};
};

export const actions: Actions = {
	createSalesProduct,
	updateSalesProduct,
	deleteSalesProduct,
	toggleSalesProductShortcut
};
