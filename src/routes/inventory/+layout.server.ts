import { redirect } from '@sveltejs/kit';
import type { LayoutServerLoad } from './$types';
import { getServices } from '#lib/server/container';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';
import { canAccessSection } from '#lib/features/businesses/domain/permissions';
import { DEFAULT_BUSINESS_TIMEZONE } from '#lib/features/orders/domain/order.entity';

export const load: LayoutServerLoad = async ({ url, locals }) => {
	if (!locals.user) {
		throw redirect(302, '/login');
	}

	const requestedBusinessId = url.searchParams.get('business');
	const { businessesForShell, activeBusiness, activeMembership } = await resolveBusinessOrRedirect(
		locals.user.id,
		requestedBusinessId,
		{ requiredSection: 'inventory', isStaffAccount: locals.user.isStaffAccount }
	);

	const { itemService } = getServices();
	const timeZone = activeBusiness.settings?.timezone || DEFAULT_BUSINESS_TIMEZONE;
	const lossMetrics = await itemService.getLossMetricsByPeriod(activeBusiness.id, timeZone);

	return {
		user: locals.user,
		activeBusiness,
		businesses: businessesForShell,
		canAccessProduction: canAccessSection(activeMembership, 'production'),
		monthlyLossSummary: lossMetrics.currentMonthSummary
	};
};
