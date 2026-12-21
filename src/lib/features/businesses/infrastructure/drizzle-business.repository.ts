import { and, asc, eq } from 'drizzle-orm';
import { getActiveDb, type AppDb } from '#lib/server/db/index';
import * as schema from '#lib/server/db/schema';
import type {
	Business,
	CreateBusinessForUserInput,
	UpdateBusinessInput,
	UserBusinessMembership
} from '../domain/business.entity';
import { normalizeMemberPermissions } from '../domain/permissions';
import type { IBusinessRepository } from '../domain/business.repository';

export class DrizzleBusinessRepository implements IBusinessRepository {
	constructor(private readonly rootDb: AppDb) {}

	private get db(): AppDb {
		return getActiveDb(this.rootDb);
	}

	async findById(businessId: string): Promise<Business | null> {
		const [row] = await this.db
			.select()
			.from(schema.businesses)
			.where(eq(schema.businesses.id, businessId))
			.limit(1);

		return row ?? null;
	}

	async findBusinessesByUserId(userId: string): Promise<UserBusinessMembership[]> {
		const rows = await this.db
			.select({
				business: schema.businesses,
				role: schema.userBusinesses.role,
				permissions: schema.userBusinesses.permissions,
				isActive: schema.userBusinesses.isActive,
				joinedAt: schema.userBusinesses.createdAt
			})
			.from(schema.userBusinesses)
			.innerJoin(schema.businesses, eq(schema.userBusinesses.businessId, schema.businesses.id))
			.where(
				and(eq(schema.userBusinesses.userId, userId), eq(schema.userBusinesses.isActive, true))
			)
			.orderBy(asc(schema.businesses.createdAt));

		return rows.map((r) => ({
			business: r.business,
			role: r.role,
			permissions: normalizeMemberPermissions(r.permissions),
			isActive: r.isActive,
			joinedAt: r.joinedAt
		}));
	}

	async findByIdForUser(
		businessId: string,
		userId: string
	): Promise<UserBusinessMembership | null> {
		const [row] = await this.db
			.select({
				business: schema.businesses,
				role: schema.userBusinesses.role,
				permissions: schema.userBusinesses.permissions,
				isActive: schema.userBusinesses.isActive,
				joinedAt: schema.userBusinesses.createdAt
			})
			.from(schema.userBusinesses)
			.innerJoin(schema.businesses, eq(schema.userBusinesses.businessId, schema.businesses.id))
			.where(
				and(
					eq(schema.userBusinesses.businessId, businessId),
					eq(schema.userBusinesses.userId, userId)
				)
			)
			.limit(1);

		return row
			? {
					business: row.business,
					role: row.role,
					permissions: normalizeMemberPermissions(row.permissions),
					isActive: row.isActive,
					joinedAt: row.joinedAt
				}
			: null;
	}

	async findBySlug(slug: string): Promise<Business | null> {
		const normalized = slug.trim().toLowerCase();
		if (!normalized) return null;

		const [row] = await this.db
			.select()
			.from(schema.businesses)
			.where(eq(schema.businesses.slug, normalized))
			.limit(1);

		return row ?? null;
	}

	async createForUser(input: CreateBusinessForUserInput): Promise<UserBusinessMembership> {
		const [createdBusiness] = await this.db
			.insert(schema.businesses)
			.values({
				name: input.name.trim(),
				slug: input.slug.trim().toLowerCase(),
				description: input.description.trim(),
				whatsapp: input.whatsapp.trim(),
				openingHours: input.openingHours.trim(),
				settings: input.settings ?? null
			})
			.returning();

		const [membership] = await this.db
			.insert(schema.userBusinesses)
			.values({
				userId: input.userId,
				businessId: createdBusiness.id,
				role: 'owner',
				permissions: [],
				isActive: true
			})
			.returning();

		return {
			business: createdBusiness,
			role: membership.role,
			permissions: normalizeMemberPermissions(membership.permissions),
			isActive: membership.isActive,
			joinedAt: membership.createdAt
		};
	}

	async update(businessId: string, input: UpdateBusinessInput): Promise<Business | null> {
		const updateData: Partial<typeof schema.businesses.$inferInsert> = {};
		if (input.name !== undefined) updateData.name = input.name.trim();
		if (input.slug !== undefined) {
			updateData.slug = input.slug ? input.slug.trim().toLowerCase() : null;
		}
		if (input.description !== undefined) updateData.description = input.description.trim();
		if (input.whatsapp !== undefined) updateData.whatsapp = input.whatsapp.trim();
		if (input.openingHours !== undefined) updateData.openingHours = input.openingHours.trim();
		if (input.settings !== undefined) updateData.settings = input.settings;

		const [updated] = await this.db
			.update(schema.businesses)
			.set(updateData)
			.where(eq(schema.businesses.id, businessId))
			.returning();

		return updated ?? null;
	}
}
