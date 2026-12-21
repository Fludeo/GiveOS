import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { getServices } from '#lib/server/container';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';

export const load: PageServerLoad = async ({ url, locals }) => {
	if (!locals.user) {
		throw redirect(302, '/login');
	}

	const requestedBusinessId = url.searchParams.get('business');
	const { businessesForShell, activeBusiness } = await resolveBusinessOrRedirect(
		locals.user.id,
		requestedBusinessId,
		{ requiredSection: 'customers', isStaffAccount: locals.user.isStaffAccount }
	);

	const { customerService } = getServices();
	const customers = await customerService.listCustomersWithStats(activeBusiness.id);

	return {
		user: locals.user,
		activeBusiness,
		businesses: businessesForShell,
		customers
	};
};
