import { redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getServices } from '#lib/server/container';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';
import { deleteSalesProductAction as deleteSalesProduct } from '../inventory/_actions/delete-sales-product.action';
import { toggleSalesProductShortcutAction as toggleSalesProductShortcut } from '../inventory/_actions/toggle-sales-product-shortcut.action';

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

	const { itemService, orderService } = getServices();

	const [items, salesProducts] = await Promise.all([
		itemService.listItems(activeBusiness.id),
		orderService.listSalesProducts(activeBusiness.id)
	]);

	return {
		user: locals.user,
		activeBusiness,
		businesses: businessesForShell,
		items,
		salesProducts
	};
};

export const actions: Actions = {
	deleteSalesProduct,
	toggleSalesProductShortcut
};
