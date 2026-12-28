import { error, redirect } from '@sveltejs/kit';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import type { Actions, PageServerLoad } from './$types';
import { getServices } from '#lib/server/container';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';
import { updateSalesProductSchema } from '#lib/schemas/sales-product.schema';
import { updateSalesProductAction as updateSalesProduct } from '../../../inventory/_actions/update-sales-product.action';

export const load: PageServerLoad = async ({ params, url, locals }) => {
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

	const product = salesProducts.find((p) => p.id === params.productId) ?? null;
	if (!product) {
		throw error(404, 'Producto no encontrado');
	}

	const form = await superValidate(zod4(updateSalesProductSchema));

	return {
		user: locals.user,
		activeBusiness,
		businesses: businessesForShell,
		items,
		recipeSummaries,
		product,
		form
	};
};

export const actions: Actions = {
	updateSalesProduct
};
