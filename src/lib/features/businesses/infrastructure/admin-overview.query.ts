import { count, desc, eq } from 'drizzle-orm';
import type { AppDb } from '#lib/server/db';
import * as schema from '#lib/server/db/schema';

export interface AdminOverviewStats {
	totalBusinesses: number;
	totalRegularUsers: number;
	totalStaffAccounts: number;
	recentBusinesses: Array<{
		id: string;
		name: string;
		slug: string | null;
		createdAt: Date;
	}>;
}

export async function getAdminOverviewStats(db: AppDb): Promise<AdminOverviewStats> {
	const [[bizCount], [regularCount], [staffCount], recentBusinesses] = await Promise.all([
		db.select({ total: count() }).from(schema.businesses),
		db
			.select({ total: count() })
			.from(schema.user)
			.where(eq(schema.user.isStaffAccount, false)),
		db
			.select({ total: count() })
			.from(schema.user)
			.where(eq(schema.user.isStaffAccount, true)),
		db
			.select({
				id: schema.businesses.id,
				name: schema.businesses.name,
				slug: schema.businesses.slug,
				createdAt: schema.businesses.createdAt
			})
			.from(schema.businesses)
			.orderBy(desc(schema.businesses.createdAt))
			.limit(10)
	]);

	return {
		totalBusinesses: Number(bizCount?.total ?? 0),
		totalRegularUsers: Number(regularCount?.total ?? 0),
		totalStaffAccounts: Number(staffCount?.total ?? 0),
		recentBusinesses
	};
}
