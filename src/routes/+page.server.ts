import { redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { canAccessSection, getDefaultRouteForMembership } from '#lib/features/businesses/domain/permissions';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';
import * as rootActions from './_actions';

export const load: PageServerLoad = async ({ url, locals }) => {
	if (!locals.user) {
		throw redirect(302, '/login');
	}

	const { activeMembership } = await resolveBusinessOrRedirect(
		locals.user.id,
		url.searchParams.get('business'),
		{ isStaffAccount: locals.user.isStaffAccount }
	);

	const selectedItem = url.searchParams.get('item');
	if (selectedItem && canAccessSection(activeMembership, 'inventory')) {
		throw redirect(302, `/inventory?tab=recipes&item=${encodeURIComponent(selectedItem)}`);
	}

	throw redirect(302, getDefaultRouteForMembership(activeMembership));
};

export const actions: Actions = {
	...rootActions
};
