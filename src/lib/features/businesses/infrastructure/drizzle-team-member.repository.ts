import { and, asc, eq } from 'drizzle-orm';
import { getActiveDb, type AppDb } from '#lib/server/db/index';
import * as schema from '#lib/server/db/schema';
import type { BusinessRole, BusinessTeamMember } from '../domain/business.entity';
import { normalizeMemberPermissions } from '../domain/permissions';
import type {
	CreateStaffUserRecord,
	ITeamMemberRepository,
	StaffLoginLookupResult,
	TeamMemberDetail,
	UpdateTeamMembershipRecord
} from '../domain/team-member.repository';

const ROLE_ORDER: Record<BusinessRole, number> = {
	owner: 0,
	admin: 1,
	member: 2
};

export class DrizzleTeamMemberRepository implements ITeamMemberRepository {
	constructor(private readonly rootDb: AppDb) {}

	private get db(): AppDb {
		return getActiveDb(this.rootDb);
	}

	async listByBusinessId(businessId: string): Promise<BusinessTeamMember[]> {
		const rows = await this.db
			.select({
				userId: schema.user.id,
				businessId: schema.userBusinesses.businessId,
				name: schema.user.name,
				email: schema.user.email,
				isStaffAccount: schema.user.isStaffAccount,
				staffUsername: schema.user.staffUsername,
				role: schema.userBusinesses.role,
				permissions: schema.userBusinesses.permissions,
				isActive: schema.userBusinesses.isActive,
				joinedAt: schema.userBusinesses.createdAt
			})
			.from(schema.userBusinesses)
			.innerJoin(schema.user, eq(schema.userBusinesses.userId, schema.user.id))
			.where(eq(schema.userBusinesses.businessId, businessId))
			.orderBy(asc(schema.userBusinesses.createdAt));

		return rows
			.map((row) => ({
				userId: row.userId,
				businessId: row.businessId,
				name: row.name,
				email: row.email,
				isStaffAccount: row.isStaffAccount,
				staffUsername: row.staffUsername,
				role: row.role,
				permissions: normalizeMemberPermissions(row.permissions),
				isActive: row.isActive,
				joinedAt: row.joinedAt
			}))
			.sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role]);
	}

	async findByBusinessAndUserId(
		businessId: string,
		userId: string
	): Promise<TeamMemberDetail | null> {
		const [row] = await this.db
			.select({
				userId: schema.user.id,
				businessId: schema.userBusinesses.businessId,
				name: schema.user.name,
				email: schema.user.email,
				isStaffAccount: schema.user.isStaffAccount,
				staffUsername: schema.user.staffUsername,
				staffBusinessId: schema.user.staffBusinessId,
				role: schema.userBusinesses.role,
				permissions: schema.userBusinesses.permissions,
				isActive: schema.userBusinesses.isActive,
				joinedAt: schema.userBusinesses.createdAt
			})
			.from(schema.userBusinesses)
			.innerJoin(schema.user, eq(schema.userBusinesses.userId, schema.user.id))
			.where(
				and(
					eq(schema.userBusinesses.businessId, businessId),
					eq(schema.userBusinesses.userId, userId)
				)
			)
			.limit(1);

		if (!row) return null;

		return {
			userId: row.userId,
			businessId: row.businessId,
			name: row.name,
			email: row.email,
			isStaffAccount: row.isStaffAccount,
			staffUsername: row.staffUsername,
			staffBusinessId: row.staffBusinessId,
			role: row.role,
			permissions: normalizeMemberPermissions(row.permissions),
			isActive: row.isActive,
			joinedAt: row.joinedAt
		};
	}

	async findStaffLoginTarget(
		businessSlug: string,
		staffUsername: string
	): Promise<StaffLoginLookupResult | null> {
		const normalizedSlug = businessSlug.trim().toLowerCase();
		const normalizedUsername = staffUsername.trim().toLowerCase();
		if (!normalizedSlug || !normalizedUsername) return null;

		const [row] = await this.db
			.select({
				userId: schema.user.id,
				email: schema.user.email,
				isActive: schema.userBusinesses.isActive
			})
			.from(schema.businesses)
			.innerJoin(
				schema.user,
				and(
					eq(schema.user.staffBusinessId, schema.businesses.id),
					eq(schema.user.staffUsername, normalizedUsername),
					eq(schema.user.isStaffAccount, true)
				)
			)
			.innerJoin(
				schema.userBusinesses,
				and(
					eq(schema.userBusinesses.userId, schema.user.id),
					eq(schema.userBusinesses.businessId, schema.businesses.id)
				)
			)
			.where(eq(schema.businesses.slug, normalizedSlug))
			.limit(1);

		return row ?? null;
	}

	async findStaffByBusinessAndUsername(
		businessId: string,
		staffUsername: string
	): Promise<{ userId: string } | null> {
		const [row] = await this.db
			.select({ userId: schema.user.id })
			.from(schema.user)
			.where(
				and(
					eq(schema.user.staffBusinessId, businessId),
					eq(schema.user.staffUsername, staffUsername.trim().toLowerCase())
				)
			)
			.limit(1);

		return row ?? null;
	}

	async createStaffUserWithMembership(input: CreateStaffUserRecord): Promise<BusinessTeamMember> {
		const now = new Date();
		await this.db.insert(schema.user).values({
			id: input.userId,
			name: input.name,
			email: input.email,
			emailVerified: true,
			systemRole: 'user',
			isStaffAccount: true,
			staffUsername: input.staffUsername,
			staffBusinessId: input.businessId,
			createdAt: now,
			updatedAt: now
		});

		await this.db.insert(schema.account).values({
			id: input.accountId,
			accountId: input.userId,
			providerId: 'credential',
			userId: input.userId,
			password: input.passwordHash,
			createdAt: now,
			updatedAt: now
		});

		const [membership] = await this.db
			.insert(schema.userBusinesses)
			.values({
				userId: input.userId,
				businessId: input.businessId,
				role: input.role,
				permissions: input.permissions,
				isActive: true,
				createdAt: now
			})
			.returning();

		return {
			userId: input.userId,
			businessId: input.businessId,
			name: input.name,
			email: input.email,
			isStaffAccount: true,
			staffUsername: input.staffUsername,
			role: membership.role,
			permissions: normalizeMemberPermissions(membership.permissions),
			isActive: membership.isActive,
			joinedAt: membership.createdAt
		};
	}

	async updateMembership(
		businessId: string,
		userId: string,
		input: UpdateTeamMembershipRecord
	): Promise<void> {
		const updateData: Partial<typeof schema.userBusinesses.$inferInsert> = {};
		if (input.role !== undefined) updateData.role = input.role;
		if (input.permissions !== undefined) updateData.permissions = input.permissions;
		if (input.isActive !== undefined) updateData.isActive = input.isActive;

		if (Object.keys(updateData).length === 0) return;

		await this.db
			.update(schema.userBusinesses)
			.set(updateData)
			.where(
				and(
					eq(schema.userBusinesses.businessId, businessId),
					eq(schema.userBusinesses.userId, userId)
				)
			);
	}

	async updateUserName(userId: string, name: string): Promise<void> {
		await this.db
			.update(schema.user)
			.set({ name, updatedAt: new Date() })
			.where(eq(schema.user.id, userId));
	}

	async updateCredentialPassword(userId: string, passwordHash: string): Promise<void> {
		await this.db
			.update(schema.account)
			.set({ password: passwordHash, updatedAt: new Date() })
			.where(and(eq(schema.account.userId, userId), eq(schema.account.providerId, 'credential')));
	}

	async revokeUserSessions(userId: string): Promise<void> {
		await this.db.delete(schema.session).where(eq(schema.session.userId, userId));
	}

	async deleteStaffUser(userId: string): Promise<void> {
		await this.db.delete(schema.user).where(eq(schema.user.id, userId));
	}

	async removeMembership(businessId: string, userId: string): Promise<void> {
		await this.db
			.delete(schema.userBusinesses)
			.where(
				and(
					eq(schema.userBusinesses.businessId, businessId),
					eq(schema.userBusinesses.userId, userId)
				)
			);
	}
}
