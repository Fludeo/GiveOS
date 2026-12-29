import { and, asc, count, desc, eq, gt, isNull, ne, or, sql } from 'drizzle-orm';
import { getActiveDb, type AppDb } from '#lib/server/db/index';
import * as schema from '#lib/server/db/schema';
import { parsePlanFeatures, type PlanFeatures } from '../domain/plan-features';
import type {
	AiCreditGrant,
	SubscriptionAccount,
	SubscriptionAuditLog,
	SubscriptionPayment,
	SubscriptionPaymentStatus,
	SubscriptionPrice,
	SubscriptionPriceStatus,
	SubscriptionProduct,
	SubscriptionRecord
} from '../domain/subscription.entity';
import type {
	AdminAccountOverviewRow,
	AdminPaymentOverviewRow,
	CreateCreditGrantInput,
	CreatePaymentRecordInput,
	CreatePriceVersionInput,
	ISubscriptionRepository,
	SaveProductInput,
	UpsertSubscriptionInput
} from '../domain/subscription.repository';

function mapProduct(row: typeof schema.subscriptionProducts.$inferSelect): SubscriptionProduct {
	return {
		...row,
		features: parsePlanFeatures(row.features)
	};
}

export class DrizzleSubscriptionRepository implements ISubscriptionRepository {
	constructor(private readonly rootDb: AppDb) {}

	private get db(): AppDb {
		return getActiveDb(this.rootDb);
	}

	async findAccountById(accountId: string): Promise<SubscriptionAccount | null> {
		const [row] = await this.db
			.select()
			.from(schema.subscriptionAccounts)
			.where(eq(schema.subscriptionAccounts.id, accountId))
			.limit(1);
		return row ?? null;
	}

	async findAccountByOwnerUserId(ownerUserId: string): Promise<SubscriptionAccount | null> {
		const [row] = await this.db
			.select()
			.from(schema.subscriptionAccounts)
			.where(eq(schema.subscriptionAccounts.ownerUserId, ownerUserId))
			.limit(1);
		return row ?? null;
	}

	async findAccountByBusinessId(businessId: string): Promise<SubscriptionAccount | null> {
		const [row] = await this.db
			.select({ account: schema.subscriptionAccounts })
			.from(schema.businesses)
			.innerJoin(
				schema.subscriptionAccounts,
				eq(schema.businesses.subscriptionAccountId, schema.subscriptionAccounts.id)
			)
			.where(eq(schema.businesses.id, businessId))
			.limit(1);
		return row?.account ?? null;
	}

	async createAccount(input: {
		ownerUserId: string;
		name: string;
		countryCode?: string;
		billingEmail?: string | null;
	}): Promise<SubscriptionAccount> {
		const now = new Date();
		const [created] = await this.db
			.insert(schema.subscriptionAccounts)
			.values({
				ownerUserId: input.ownerUserId,
				name: input.name.trim() || 'Cuenta GiveOS',
				countryCode: (input.countryCode || 'AR').trim().toUpperCase(),
				billingEmail: input.billingEmail ?? null,
				createdAt: now,
				updatedAt: now
			})
			.returning();
		return created;
	}

	async linkBusinessToAccount(businessId: string, accountId: string): Promise<void> {
		await this.db
			.update(schema.businesses)
			.set({ subscriptionAccountId: accountId })
			.where(eq(schema.businesses.id, businessId));
	}

	async updateAccount(
		accountId: string,
		input: {
			countryCode?: string;
			billingEmail?: string | null;
			taxId?: string | null;
			featureOverrides?: Partial<PlanFeatures> | null;
		}
	): Promise<SubscriptionAccount | null> {
		const updateData: Partial<typeof schema.subscriptionAccounts.$inferInsert> = {
			updatedAt: new Date()
		};
		if (input.countryCode !== undefined) {
			updateData.countryCode = input.countryCode.trim().toUpperCase() || 'AR';
		}
		if (input.billingEmail !== undefined) updateData.billingEmail = input.billingEmail;
		if (input.taxId !== undefined) updateData.taxId = input.taxId;
		if (input.featureOverrides !== undefined) {
			updateData.featureOverrides = input.featureOverrides;
		}

		const [updated] = await this.db
			.update(schema.subscriptionAccounts)
			.set(updateData)
			.where(eq(schema.subscriptionAccounts.id, accountId))
			.returning();
		return updated ?? null;
	}

	async countBusinessesForAccount(accountId: string): Promise<number> {
		const [row] = await this.db
			.select({ total: count() })
			.from(schema.businesses)
			.where(eq(schema.businesses.subscriptionAccountId, accountId));
		return Number(row?.total ?? 0);
	}

	async countTeamMembersForBusiness(businessId: string): Promise<number> {
		const [row] = await this.db
			.select({ total: count() })
			.from(schema.userBusinesses)
			.where(
				and(
					eq(schema.userBusinesses.businessId, businessId),
					eq(schema.userBusinesses.isActive, true)
				)
			);
		return Number(row?.total ?? 0);
	}

	async listAdminAccountsOverview(): Promise<AdminAccountOverviewRow[]> {
		const accounts = await this.db
			.select({
				account: schema.subscriptionAccounts,
				ownerName: schema.user.name,
				ownerEmail: schema.user.email
			})
			.from(schema.subscriptionAccounts)
			.innerJoin(schema.user, eq(schema.subscriptionAccounts.ownerUserId, schema.user.id))
			.orderBy(desc(schema.subscriptionAccounts.createdAt));

		const [subs, products, bizCounts, grants] = await Promise.all([
			this.db.select().from(schema.subscriptions),
			this.db.select().from(schema.subscriptionProducts),
			this.db
				.select({
					accountId: schema.businesses.subscriptionAccountId,
					total: count()
				})
				.from(schema.businesses)
				.groupBy(schema.businesses.subscriptionAccountId),
			this.db
				.select({
					accountId: schema.aiCreditGrants.accountId,
					remaining: sql<number>`coalesce(sum(${schema.aiCreditGrants.remainingCredits}), 0)::int`
				})
				.from(schema.aiCreditGrants)
				.where(
					and(
						gt(schema.aiCreditGrants.remainingCredits, 0),
						or(
							isNull(schema.aiCreditGrants.expiresAt),
							gt(schema.aiCreditGrants.expiresAt, new Date())
						)
					)
				)
				.groupBy(schema.aiCreditGrants.accountId)
		]);

		const productMap = new Map(products.map((p) => [p.id, p]));
		const subMap = new Map(subs.map((s) => [s.accountId, s]));
		const bizCountMap = new Map(bizCounts.map((b) => [b.accountId, Number(b.total ?? 0)]));
		const creditMap = new Map(grants.map((g) => [g.accountId, Number(g.remaining ?? 0)]));
		const freePlan = products.find((p) => p.isDefaultFree) ?? null;

		return accounts.map((row) => {
			const sub = subMap.get(row.account.id);
			const plan = (sub ? productMap.get(sub.productId) : null) ?? freePlan;
			return {
				account: row.account,
				ownerName: row.ownerName,
				ownerEmail: row.ownerEmail,
				businessCount: bizCountMap.get(row.account.id) ?? 0,
				teamMemberCount: 0,
				planCode: plan?.code ?? 'free',
				planName: plan?.name ?? 'Free',
				subscriptionStatus: sub?.status ?? 'active',
				currentPeriodEnd: sub?.currentPeriodEnd ?? null,
				remainingCredits: creditMap.get(row.account.id) ?? 0
			};
		});
	}

	async listProducts(options?: { activeOnly?: boolean }): Promise<SubscriptionProduct[]> {
		const query = this.db
			.select()
			.from(schema.subscriptionProducts)
			.orderBy(asc(schema.subscriptionProducts.sortOrder), asc(schema.subscriptionProducts.code));

		const rows = options?.activeOnly
			? await query.where(eq(schema.subscriptionProducts.isActive, true))
			: await query;

		return rows.map(mapProduct);
	}

	async findProductById(productId: string): Promise<SubscriptionProduct | null> {
		const [row] = await this.db
			.select()
			.from(schema.subscriptionProducts)
			.where(eq(schema.subscriptionProducts.id, productId))
			.limit(1);
		return row ? mapProduct(row) : null;
	}

	async findProductByCode(code: string): Promise<SubscriptionProduct | null> {
		const [row] = await this.db
			.select()
			.from(schema.subscriptionProducts)
			.where(eq(schema.subscriptionProducts.code, code.trim().toLowerCase()))
			.limit(1);
		return row ? mapProduct(row) : null;
	}

	async findDefaultFreePlan(): Promise<SubscriptionProduct | null> {
		const [row] = await this.db
			.select()
			.from(schema.subscriptionProducts)
			.where(eq(schema.subscriptionProducts.isDefaultFree, true))
			.limit(1);
		if (row) return mapProduct(row);
		return this.findProductByCode('free');
	}

	async saveProduct(input: SaveProductInput): Promise<SubscriptionProduct> {
		const now = new Date();
		const normalizedCode = input.code.trim().toLowerCase();
		const features = parsePlanFeatures(input.features);

		if (input.id) {
			const [updated] = await this.db
				.update(schema.subscriptionProducts)
				.set({
					code: normalizedCode,
					kind: input.kind,
					name: input.name.trim(),
					description: input.description.trim(),
					isActive: input.isActive,
					isDefaultFree: Boolean(input.isDefaultFree),
					sortOrder: input.sortOrder ?? 0,
					features,
					creditsAmount: Math.max(0, Math.floor(input.creditsAmount ?? 0)),
					referenceAmountUsdCents: Math.max(0, Math.floor(input.referenceAmountUsdCents ?? 0)),
					updatedAt: now
				})
				.where(eq(schema.subscriptionProducts.id, input.id))
				.returning();
			if (!updated) throw new Error('Producto de suscripción no encontrado.');
			return mapProduct(updated);
		}

		const [created] = await this.db
			.insert(schema.subscriptionProducts)
			.values({
				code: normalizedCode,
				kind: input.kind,
				name: input.name.trim(),
				description: input.description.trim(),
				isActive: input.isActive,
				isDefaultFree: Boolean(input.isDefaultFree),
				sortOrder: input.sortOrder ?? 0,
				features,
				creditsAmount: Math.max(0, Math.floor(input.creditsAmount ?? 0)),
				referenceAmountUsdCents: Math.max(0, Math.floor(input.referenceAmountUsdCents ?? 0)),
				createdAt: now,
				updatedAt: now
			})
			.returning();
		return mapProduct(created);
	}

	async listPrices(options?: { status?: SubscriptionPriceStatus }): Promise<SubscriptionPrice[]> {
		const query = this.db
			.select()
			.from(schema.subscriptionPrices)
			.orderBy(
				asc(schema.subscriptionPrices.countryCode),
				asc(schema.subscriptionPrices.durationDays),
				desc(schema.subscriptionPrices.version)
			);
		return options?.status
			? query.where(eq(schema.subscriptionPrices.status, options.status))
			: query;
	}

	async findPriceById(priceId: string): Promise<SubscriptionPrice | null> {
		const [row] = await this.db
			.select()
			.from(schema.subscriptionPrices)
			.where(eq(schema.subscriptionPrices.id, priceId))
			.limit(1);
		return row ?? null;
	}

	async createPriceVersion(input: CreatePriceVersionInput): Promise<SubscriptionPrice> {
		const countryCode = input.countryCode.trim().toUpperCase() || 'AR';
		const currency = input.currency.trim().toUpperCase() || 'ARS';
		const durationDays =
			input.durationDays === null || input.durationDays === undefined
				? null
				: Math.max(1, Math.floor(input.durationDays));

		const existing = await this.db
			.select()
			.from(schema.subscriptionPrices)
			.where(
				and(
					eq(schema.subscriptionPrices.productId, input.productId),
					eq(schema.subscriptionPrices.countryCode, countryCode),
					eq(schema.subscriptionPrices.currency, currency),
					eq(schema.subscriptionPrices.provider, input.provider),
					eq(schema.subscriptionPrices.billingMode, input.billingMode),
					durationDays === null
						? isNull(schema.subscriptionPrices.durationDays)
						: eq(schema.subscriptionPrices.durationDays, durationDays)
				)
			);

		let maxVersion = 0;
		for (const row of existing) {
			if (row.version > maxVersion) maxVersion = row.version;
			if (row.status === 'active') {
				await this.db
					.update(schema.subscriptionPrices)
					.set({ status: 'archived' })
					.where(eq(schema.subscriptionPrices.id, row.id));
			}
		}

		const [created] = await this.db
			.insert(schema.subscriptionPrices)
			.values({
				productId: input.productId,
				countryCode,
				currency,
				provider: input.provider,
				billingMode: input.billingMode,
				durationDays,
				unitAmountCents: Math.max(0, Math.floor(input.unitAmountCents)),
				version: maxVersion + 1,
				status: 'active',
				externalPriceId: input.externalPriceId ?? null,
				createdAt: new Date()
			})
			.returning();

		return created;
	}

	async archivePrice(priceId: string): Promise<void> {
		await this.db
			.update(schema.subscriptionPrices)
			.set({ status: 'archived' })
			.where(eq(schema.subscriptionPrices.id, priceId));
	}

	async findSubscriptionByAccountId(accountId: string): Promise<SubscriptionRecord | null> {
		const [row] = await this.db
			.select()
			.from(schema.subscriptions)
			.where(eq(schema.subscriptions.accountId, accountId))
			.limit(1);
		return row ?? null;
	}

	async findSubscriptionByExternalId(
		externalSubscriptionId: string
	): Promise<SubscriptionRecord | null> {
		const [row] = await this.db
			.select()
			.from(schema.subscriptions)
			.where(eq(schema.subscriptions.externalSubscriptionId, externalSubscriptionId))
			.limit(1);
		return row ?? null;
	}

	async upsertSubscription(input: UpsertSubscriptionInput): Promise<SubscriptionRecord> {
		const existing = await this.findSubscriptionByAccountId(input.accountId);
		const now = new Date();
		if (existing) {
			const [updated] = await this.db
				.update(schema.subscriptions)
				.set({
					productId: input.productId,
					priceId: input.priceId,
					provider: input.provider,
					billingMode: input.billingMode,
					externalSubscriptionId: input.externalSubscriptionId ?? existing.externalSubscriptionId,
					status: input.status,
					currentPeriodStart: input.currentPeriodStart,
					currentPeriodEnd: input.currentPeriodEnd,
					gracePeriodEndsAt: input.gracePeriodEndsAt,
					lastCreditGrantAt:
						input.lastCreditGrantAt !== undefined
							? input.lastCreditGrantAt
							: existing.lastCreditGrantAt,
					canceledAt: input.canceledAt !== undefined ? input.canceledAt : null,
					updatedAt: now
				})
				.where(eq(schema.subscriptions.id, existing.id))
				.returning();
			return updated;
		}

		const [created] = await this.db
			.insert(schema.subscriptions)
			.values({
				accountId: input.accountId,
				productId: input.productId,
				priceId: input.priceId,
				provider: input.provider,
				billingMode: input.billingMode,
				externalSubscriptionId: input.externalSubscriptionId ?? null,
				status: input.status,
				currentPeriodStart: input.currentPeriodStart,
				currentPeriodEnd: input.currentPeriodEnd,
				gracePeriodEndsAt: input.gracePeriodEndsAt,
				lastCreditGrantAt: input.lastCreditGrantAt ?? null,
				canceledAt: input.canceledAt ?? null,
				createdAt: now,
				updatedAt: now
			})
			.returning();
		return created;
	}

	async findPaymentById(paymentId: string): Promise<SubscriptionPayment | null> {
		const [row] = await this.db
			.select()
			.from(schema.subscriptionPayments)
			.where(eq(schema.subscriptionPayments.id, paymentId))
			.limit(1);
		return row ?? null;
	}

	async findPaymentByExternalId(externalPaymentId: string): Promise<SubscriptionPayment | null> {
		const [row] = await this.db
			.select()
			.from(schema.subscriptionPayments)
			.where(eq(schema.subscriptionPayments.externalPaymentId, externalPaymentId))
			.limit(1);
		return row ?? null;
	}

	async findPaymentByIdempotencyKey(idempotencyKey: string): Promise<SubscriptionPayment | null> {
		const [row] = await this.db
			.select()
			.from(schema.subscriptionPayments)
			.where(eq(schema.subscriptionPayments.idempotencyKey, idempotencyKey))
			.limit(1);
		return row ?? null;
	}

	async listPaymentsByAccountId(accountId: string, limit = 30): Promise<SubscriptionPayment[]> {
		return this.db
			.select()
			.from(schema.subscriptionPayments)
			.where(eq(schema.subscriptionPayments.accountId, accountId))
			.orderBy(desc(schema.subscriptionPayments.createdAt))
			.limit(limit);
	}

	async listRecentPaymentsAdmin(limit = 50): Promise<AdminPaymentOverviewRow[]> {
		const rows = await this.db
			.select({
				payment: schema.subscriptionPayments,
				accountName: schema.subscriptionAccounts.name,
				ownerEmail: schema.user.email,
				productName: schema.subscriptionProducts.name
			})
			.from(schema.subscriptionPayments)
			.innerJoin(
				schema.subscriptionAccounts,
				eq(schema.subscriptionPayments.accountId, schema.subscriptionAccounts.id)
			)
			.innerJoin(schema.user, eq(schema.subscriptionAccounts.ownerUserId, schema.user.id))
			.innerJoin(
				schema.subscriptionProducts,
				eq(schema.subscriptionPayments.productId, schema.subscriptionProducts.id)
			)
			.orderBy(desc(schema.subscriptionPayments.createdAt))
			.limit(limit);

		return rows.map((r) => ({
			...r.payment,
			accountName: r.accountName,
			ownerEmail: r.ownerEmail,
			productName: r.productName
		}));
	}

	async createPayment(input: CreatePaymentRecordInput): Promise<SubscriptionPayment> {
		const now = new Date();
		const [created] = await this.db
			.insert(schema.subscriptionPayments)
			.values({
				...(input.id ? { id: input.id } : {}),
				accountId: input.accountId,
				subscriptionId: input.subscriptionId ?? null,
				productId: input.productId,
				priceId: input.priceId ?? null,
				kind: input.kind,
				provider: input.provider,
				externalPaymentId: input.externalPaymentId ?? null,
				checkoutUrl: input.checkoutUrl ?? null,
				idempotencyKey: input.idempotencyKey,
				status: input.status,
				amountCents: Math.max(0, Math.floor(input.amountCents)),
				currency: input.currency.toUpperCase(),
				countryCode: input.countryCode.toUpperCase(),
				durationDays: input.durationDays ?? null,
				creditsAmount: input.creditsAmount ?? null,
				notes: input.notes ?? null,
				paidAt: input.paidAt ?? null,
				createdAt: now,
				updatedAt: now
			})
			.returning();
		return created;
	}

	async updatePaymentStatus(
		paymentId: string,
		input: {
			status: SubscriptionPaymentStatus;
			externalPaymentId?: string | null;
			checkoutUrl?: string | null;
			paidAt?: Date | null;
		}
	): Promise<SubscriptionPayment | null> {
		const [updated] = await this.db
			.update(schema.subscriptionPayments)
			.set({
				status: input.status,
				...(input.externalPaymentId !== undefined
					? { externalPaymentId: input.externalPaymentId }
					: {}),
				...(input.checkoutUrl !== undefined ? { checkoutUrl: input.checkoutUrl } : {}),
				...(input.paidAt !== undefined ? { paidAt: input.paidAt } : {}),
				updatedAt: new Date()
			})
			.where(eq(schema.subscriptionPayments.id, paymentId))
			.returning();
		return updated ?? null;
	}

	async claimPaymentAsPaid(
		paymentId: string,
		input: {
			externalPaymentId?: string | null;
			paidAt: Date;
		}
	): Promise<SubscriptionPayment | null> {
		const [updated] = await this.db
			.update(schema.subscriptionPayments)
			.set({
				status: 'paid',
				...(input.externalPaymentId !== undefined
					? { externalPaymentId: input.externalPaymentId }
					: {}),
				paidAt: input.paidAt,
				updatedAt: new Date()
			})
			.where(
				and(
					eq(schema.subscriptionPayments.id, paymentId),
					ne(schema.subscriptionPayments.status, 'paid')
				)
			)
			.returning();
		return updated ?? null;
	}

	async revokeCreditGrantsByPaymentId(paymentId: string): Promise<number> {
		const rows = await this.db
			.update(schema.aiCreditGrants)
			.set({ remainingCredits: 0 })
			.where(eq(schema.aiCreditGrants.paymentId, paymentId))
			.returning({ id: schema.aiCreditGrants.id });
		return rows.length;
	}

	async listCreditGrantsByAccountId(accountId: string): Promise<AiCreditGrant[]> {
		return this.db
			.select()
			.from(schema.aiCreditGrants)
			.where(eq(schema.aiCreditGrants.accountId, accountId))
			.orderBy(asc(schema.aiCreditGrants.createdAt));
	}

	async createCreditGrant(input: CreateCreditGrantInput): Promise<AiCreditGrant> {
		const total = Math.max(0, Math.floor(input.totalCredits));
		const [created] = await this.db
			.insert(schema.aiCreditGrants)
			.values({
				accountId: input.accountId,
				paymentId: input.paymentId ?? null,
				subscriptionId: input.subscriptionId ?? null,
				source: input.source,
				totalCredits: total,
				remainingCredits: total,
				expiresAt: input.expiresAt ?? null,
				notes: input.notes ?? null,
				createdAt: new Date()
			})
			.returning();
		return created;
	}

	async deductCreditsFromGrant(grantId: string, amount: number): Promise<void> {
		const safeAmount = Math.max(0, Math.floor(amount));
		if (safeAmount === 0) return;
		await this.db
			.update(schema.aiCreditGrants)
			.set({
				remainingCredits: sql`GREATEST(0, ${schema.aiCreditGrants.remainingCredits} - ${safeAmount})`
			})
			.where(eq(schema.aiCreditGrants.id, grantId));
	}

	async insertAuditLog(input: {
		actorUserId?: string | null;
		accountId?: string | null;
		action: string;
		entityType: string;
		entityId: string;
		payload?: Record<string, unknown>;
		reason?: string | null;
	}): Promise<void> {
		await this.db.insert(schema.subscriptionAuditLogs).values({
			actorUserId: input.actorUserId ?? null,
			accountId: input.accountId ?? null,
			action: input.action,
			entityType: input.entityType,
			entityId: input.entityId,
			payload: input.payload ?? {},
			reason: input.reason ?? null,
			createdAt: new Date()
		});
	}

	async listRecentAuditLogs(limit = 50): Promise<SubscriptionAuditLog[]> {
		return this.db
			.select()
			.from(schema.subscriptionAuditLogs)
			.orderBy(desc(schema.subscriptionAuditLogs.createdAt))
			.limit(limit);
	}
}
