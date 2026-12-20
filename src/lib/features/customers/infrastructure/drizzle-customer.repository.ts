import { and, asc, eq, isNotNull, ne, sql } from 'drizzle-orm';
import { getActiveDb, type AppDb } from '#lib/server/db/index';
import * as schema from '#lib/server/db/schema';
import {
	matchesCustomerQuery,
	type Customer,
	type CustomerStats,
	type UpdateCustomerInput
} from '../domain/customer.entity';
import type { ICustomerRepository } from '../domain/customer.repository';

export class DrizzleCustomerRepository implements ICustomerRepository {
	constructor(private readonly rootDb: AppDb) {}

	private get db(): AppDb {
		return getActiveDb(this.rootDb);
	}

	async findByBusiness(businessId: string): Promise<Customer[]> {
		return this.db
			.select()
			.from(schema.customers)
			.where(eq(schema.customers.businessId, businessId))
			.orderBy(asc(schema.customers.name));
	}

	async findById(id: string, businessId: string): Promise<Customer | null> {
		const [row] = await this.db
			.select()
			.from(schema.customers)
			.where(and(eq(schema.customers.id, id), eq(schema.customers.businessId, businessId)))
			.limit(1);
		return row ?? null;
	}

	async findByCode(code: string, businessId: string): Promise<Customer | null> {
		const [row] = await this.db
			.select()
			.from(schema.customers)
			.where(and(eq(schema.customers.code, code), eq(schema.customers.businessId, businessId)))
			.limit(1);
		return row ?? null;
	}

	async findByNormalizedPhone(
		phoneNormalized: string,
		businessId: string
	): Promise<Customer | null> {
		if (!phoneNormalized) return null;
		const [row] = await this.db
			.select()
			.from(schema.customers)
			.where(
				and(
					eq(schema.customers.businessId, businessId),
					eq(schema.customers.phoneNormalized, phoneNormalized)
				)
			)
			.limit(1);
		return row ?? null;
	}

	async searchByBusiness(businessId: string, query: string, limit = 15): Promise<Customer[]> {
		const all = await this.findByBusiness(businessId);
		const safeLimit = Math.max(1, Math.min(50, Math.floor(limit || 15)));
		if (!query.trim()) {
			return all.slice(0, safeLimit);
		}
		return all.filter((c) => matchesCustomerQuery(c, query)).slice(0, safeLimit);
	}

	async create(input: {
		businessId: string;
		code: string;
		name: string;
		phone: string;
		phoneNormalized: string;
		email?: string | null;
		notes?: string | null;
		userId?: string | null;
		metadata?: Record<string, unknown>;
	}): Promise<Customer> {
		const [created] = await this.db
			.insert(schema.customers)
			.values({
				businessId: input.businessId,
				code: input.code,
				name: input.name,
				phone: input.phone,
				phoneNormalized: input.phoneNormalized,
				email: input.email ?? null,
				notes: input.notes ?? null,
				userId: input.userId ?? null,
				metadata: input.metadata ?? {}
			})
			.returning();
		return created;
	}

	async update(
		id: string,
		businessId: string,
		input: UpdateCustomerInput & { phoneNormalized?: string }
	): Promise<Customer | null> {
		const updateData: Record<string, unknown> = {
			updatedAt: new Date()
		};
		if (input.name !== undefined) updateData.name = input.name;
		if (input.phone !== undefined) updateData.phone = input.phone ?? '';
		if (input.phoneNormalized !== undefined) updateData.phoneNormalized = input.phoneNormalized;
		if (input.email !== undefined) updateData.email = input.email;
		if (input.notes !== undefined) updateData.notes = input.notes;
		if (input.userId !== undefined) updateData.userId = input.userId;
		if (input.metadata !== undefined) updateData.metadata = input.metadata;

		const [updated] = await this.db
			.update(schema.customers)
			.set(updateData)
			.where(and(eq(schema.customers.id, id), eq(schema.customers.businessId, businessId)))
			.returning();
		return updated ?? null;
	}

	async delete(id: string, businessId: string): Promise<boolean> {
		const deleted = await this.db
			.delete(schema.customers)
			.where(and(eq(schema.customers.id, id), eq(schema.customers.businessId, businessId)))
			.returning({ id: schema.customers.id });
		return deleted.length > 0;
	}

	async getStatsByBusiness(businessId: string): Promise<Map<string, CustomerStats>> {
		const rows = await this.db
			.select({
				customerId: schema.orders.customerId,
				ordersCount: sql<number>`count(*)::int`,
				totalSpent: sql<number>`coalesce(sum(${schema.orders.totalAmount}), 0)::double precision`,
				lastOrderAt: sql<Date | null>`max(${schema.orders.createdAt})`
			})
			.from(schema.orders)
			.where(
				and(
					eq(schema.orders.businessId, businessId),
					isNotNull(schema.orders.customerId),
					ne(schema.orders.status, 'cancelled')
				)
			)
			.groupBy(schema.orders.customerId);

		const map = new Map<string, CustomerStats>();
		for (const row of rows) {
			if (!row.customerId) continue;
			map.set(row.customerId, {
				ordersCount: Number(row.ordersCount ?? 0),
				totalSpent: Number(row.totalSpent ?? 0),
				lastOrderAt: row.lastOrderAt ? new Date(row.lastOrderAt) : null
			});
		}
		return map;
	}
}
