import type { PlanFeatures } from './plan-features';
import type {
	AiCreditGrant,
	CreditGrantSource,
	PaymentProvider,
	SubscriptionAccount,
	SubscriptionAuditLog,
	SubscriptionBillingMode,
	SubscriptionPayment,
	SubscriptionPaymentKind,
	SubscriptionPaymentStatus,
	SubscriptionPrice,
	SubscriptionPriceStatus,
	SubscriptionProduct,
	SubscriptionProductKind,
	SubscriptionRecord,
	SubscriptionStatus
} from './subscription.entity';

export interface SaveProductInput {
	id?: string;
	code: string;
	kind: SubscriptionProductKind;
	name: string;
	description: string;
	isActive: boolean;
	isDefaultFree?: boolean;
	sortOrder?: number;
	features: PlanFeatures;
	creditsAmount?: number;
	referenceAmountUsdCents?: number;
}

export interface CreatePriceVersionInput {
	productId: string;
	countryCode: string;
	currency: string;
	provider: PaymentProvider;
	billingMode: SubscriptionBillingMode;
	durationDays: number | null;
	unitAmountCents: number;
	externalPriceId?: string | null;
}

export interface UpsertSubscriptionInput {
	accountId: string;
	productId: string;
	priceId: string | null;
	provider: PaymentProvider;
	billingMode: SubscriptionBillingMode;
	externalSubscriptionId?: string | null;
	status: SubscriptionStatus;
	currentPeriodStart: Date;
	currentPeriodEnd: Date | null;
	gracePeriodEndsAt: Date | null;
	lastCreditGrantAt?: Date | null;
	canceledAt?: Date | null;
}

export interface CreatePaymentRecordInput {
	id?: string;
	accountId: string;
	subscriptionId?: string | null;
	productId: string;
	priceId?: string | null;
	kind: SubscriptionPaymentKind;
	provider: PaymentProvider;
	externalPaymentId?: string | null;
	checkoutUrl?: string | null;
	idempotencyKey: string;
	status: SubscriptionPaymentStatus;
	amountCents: number;
	currency: string;
	countryCode: string;
	durationDays?: number | null;
	creditsAmount?: number | null;
	notes?: string | null;
	paidAt?: Date | null;
}

export interface CreateCreditGrantInput {
	accountId: string;
	paymentId?: string | null;
	subscriptionId?: string | null;
	source: CreditGrantSource;
	totalCredits: number;
	expiresAt?: Date | null;
	notes?: string | null;
}

export interface AdminAccountOverviewRow {
	account: SubscriptionAccount;
	ownerName: string;
	ownerEmail: string;
	businessCount: number;
	teamMemberCount: number;
	planCode: string;
	planName: string;
	subscriptionStatus: SubscriptionStatus;
	currentPeriodEnd: Date | null;
	remainingCredits: number;
}

export interface AdminPaymentOverviewRow extends SubscriptionPayment {
	accountName: string;
	ownerEmail: string;
	productName: string;
}

export interface ISubscriptionRepository {
	// Accounts & Businesses link
	findAccountById(accountId: string): Promise<SubscriptionAccount | null>;
	findAccountByOwnerUserId(ownerUserId: string): Promise<SubscriptionAccount | null>;
	findAccountByBusinessId(businessId: string): Promise<SubscriptionAccount | null>;
	createAccount(input: {
		ownerUserId: string;
		name: string;
		countryCode?: string;
		billingEmail?: string | null;
	}): Promise<SubscriptionAccount>;
	linkBusinessToAccount(businessId: string, accountId: string): Promise<void>;
	updateAccount(
		accountId: string,
		input: {
			countryCode?: string;
			billingEmail?: string | null;
			taxId?: string | null;
			featureOverrides?: Partial<PlanFeatures> | null;
		}
	): Promise<SubscriptionAccount | null>;
	countBusinessesForAccount(accountId: string): Promise<number>;
	countTeamMembersForBusiness(businessId: string): Promise<number>;
	listAdminAccountsOverview(): Promise<AdminAccountOverviewRow[]>;

	// Catalog: Products & Prices
	listProducts(options?: { activeOnly?: boolean }): Promise<SubscriptionProduct[]>;
	findProductById(productId: string): Promise<SubscriptionProduct | null>;
	findProductByCode(code: string): Promise<SubscriptionProduct | null>;
	findDefaultFreePlan(): Promise<SubscriptionProduct | null>;
	saveProduct(input: SaveProductInput): Promise<SubscriptionProduct>;

	listPrices(options?: { status?: SubscriptionPriceStatus }): Promise<SubscriptionPrice[]>;
	findPriceById(priceId: string): Promise<SubscriptionPrice | null>;
	createPriceVersion(input: CreatePriceVersionInput): Promise<SubscriptionPrice>;
	archivePrice(priceId: string): Promise<void>;

	// Subscriptions
	findSubscriptionByAccountId(accountId: string): Promise<SubscriptionRecord | null>;
	findSubscriptionByExternalId(externalSubscriptionId: string): Promise<SubscriptionRecord | null>;
	upsertSubscription(input: UpsertSubscriptionInput): Promise<SubscriptionRecord>;

	// Payments
	findPaymentById(paymentId: string): Promise<SubscriptionPayment | null>;
	findPaymentByExternalId(externalPaymentId: string): Promise<SubscriptionPayment | null>;
	findPaymentByIdempotencyKey(idempotencyKey: string): Promise<SubscriptionPayment | null>;
	listPaymentsByAccountId(accountId: string, limit?: number): Promise<SubscriptionPayment[]>;
	listRecentPaymentsAdmin(limit?: number): Promise<AdminPaymentOverviewRow[]>;
	createPayment(input: CreatePaymentRecordInput): Promise<SubscriptionPayment>;
	updatePaymentStatus(
		paymentId: string,
		input: {
			status: SubscriptionPaymentStatus;
			externalPaymentId?: string | null;
			checkoutUrl?: string | null;
			paidAt?: Date | null;
		}
	): Promise<SubscriptionPayment | null>;
	claimPaymentAsPaid?(
		paymentId: string,
		input: {
			externalPaymentId?: string | null;
			paidAt: Date;
		}
	): Promise<SubscriptionPayment | null>;
	revokeCreditGrantsByPaymentId?(paymentId: string): Promise<number>;

	// Credit Grants (FIFO Wallet)
	listCreditGrantsByAccountId(accountId: string): Promise<AiCreditGrant[]>;
	createCreditGrant(input: CreateCreditGrantInput): Promise<AiCreditGrant>;
	deductCreditsFromGrant(grantId: string, amount: number): Promise<void>;

	// Audit
	insertAuditLog(input: {
		actorUserId?: string | null;
		accountId?: string | null;
		action: string;
		entityType: string;
		entityId: string;
		payload?: Record<string, unknown>;
		reason?: string | null;
	}): Promise<void>;
	listRecentAuditLogs(limit?: number): Promise<SubscriptionAuditLog[]>;
}
