import type { PageServerLoad } from './$types';
import { getDb } from '#lib/server/db';
import { requireSuperAdmin } from '#lib/server/superadmin';
import { getAdminOverviewStats } from '#lib/features/businesses/infrastructure/admin-overview.query';

export const load: PageServerLoad = async ({ locals }) => {
	const adminUser = requireSuperAdmin(locals);
	const overview = await getAdminOverviewStats(getDb());

	return {
		adminUser,
		overview
	};
};
