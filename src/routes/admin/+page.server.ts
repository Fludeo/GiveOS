import type { PageServerLoad } from './$types';
import { getDb } from '#lib/server/db';
import { requireSuperAdmin } from '#lib/server/superadmin';
import { getAdminOverviewStats } from '#lib/features/businesses/infrastructure/admin-overview.query';
import { getServices } from '#lib/server/container';

export const load: PageServerLoad = async ({ locals }) => {
	const adminUser = requireSuperAdmin(locals);
	const { subscriptionCatalogService, subscriptionRepository } = getServices();

	const [overview, catalog, accounts, payments, auditLogs] = await Promise.all([
		getAdminOverviewStats(getDb()),
		subscriptionCatalogService.listAllProductsWithPrices(),
		subscriptionRepository.listAdminAccountsOverview(),
		subscriptionRepository.listRecentPaymentsAdmin(50),
		subscriptionRepository.listRecentAuditLogs(40)
	]);

	return {
		adminUser,
		overview,
		catalog,
		accounts,
		payments,
		auditLogs
	};
};
