import { redirect } from '@sveltejs/kit';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import type { Actions, PageServerLoad } from './$types';
import { getServices } from '#lib/server/container';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';
import { createSalesProductSchema } from '#lib/schemas/sales-product.schema';
import { generateNextSalesProductCode } from '#lib/features/orders/domain/order.entity';
import { createSalesProductAction as createSalesProduct } from '../../inventory/_actions/create-sales-product.action';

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

	const nextCode = generateNextSalesProductCode(salesProducts.map((p) => p.code));
	const form = await superValidate(zod4(createSalesProductSchema));

	return {
		user: locals.user,
		activeBusiness,
		businesses: businessesForShell,
		items,
		recipeSummaries,
		nextCode,
		form
	};
};

export const actions: Actions = {
	createSalesProduct
};
