import { redirect } from '@sveltejs/kit';
import { and, count, eq, isNotNull, isNull } from 'drizzle-orm';
import type { PageServerLoad } from './$types';
import { getDb } from '#lib/server/db/index';
import { chatSessions } from '#lib/server/db/schema';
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
		{ requiredSection: 'dashboard', isStaffAccount: locals.user.isStaffAccount }
	);

	const { itemService, recipeService, orderService } = getServices();
	const db = getDb();

	await itemService.reconcileBusinessExpiredStock(activeBusiness.id);

	const [
		items,
		recipeSummaries,
		preorderForecast,
		salesProducts,
		orders,
		[unattendedAlertsRow]
	] = await Promise.all([
		itemService.listItems(activeBusiness.id),
		recipeService.getAllRecipeSummaries(activeBusiness.id),
		orderService.getPreorderForecast(activeBusiness.id),
		orderService.listSalesProducts(activeBusiness.id),
		orderService.listOrders(activeBusiness.id),
		db
			.select({ total: count() })
			.from(chatSessions)
			.where(
				and(
					eq(chatSessions.businessId, activeBusiness.id),
					isNotNull(chatSessions.lastAlertTopicId),
					isNull(chatSessions.lastAlertAcknowledgedAt)
				)
			)
	]);

	return {
		user: locals.user,
		activeBusiness,
		businesses: businessesForShell,
		items,
		recipeSummaries,
		preorderForecast,
		salesProducts: salesProducts.filter((p) => p.isActive),
		orders,
		unattendedAlertsCount: Number(unattendedAlertsRow?.total ?? 0)
	};
};
