import type { PlanFeatures } from './plan-features';

export const SUBSCRIPTION_PRODUCT_KINDS = ['plan', 'credit_pack', 'addon'] as const;
export type SubscriptionProductKind = (typeof SUBSCRIPTION_PRODUCT_KINDS)[number];

export const PAYMENT_PROVIDERS = ['mercadopago', 'stripe', 'paddle', 'manual'] as const;
export type PaymentProvider = (typeof PAYMENT_PROVIDERS)[number];

export const SUBSCRIPTION_BILLING_MODES = ['prepaid', 'auto_renew', 'one_time'] as const;
export type SubscriptionBillingMode = (typeof SUBSCRIPTION_BILLING_MODES)[number];

export const SUBSCRIPTION_PRICE_STATUSES = ['active', 'archived'] as const;
export type SubscriptionPriceStatus = (typeof SUBSCRIPTION_PRICE_STATUSES)[number];

export const SUBSCRIPTION_STATUSES = [
	'active',
	'grace_period',
	'past_due',
	'canceled',
	'expired'
] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

export const SUBSCRIPTION_PAYMENT_KINDS = [
	'plan_period',
	'credit_pack',
	'addon',
	'manual_grant'
] as const;
export type SubscriptionPaymentKind = (typeof SUBSCRIPTION_PAYMENT_KINDS)[number];

export const SUBSCRIPTION_PAYMENT_STATUSES = [
	'pending',
	'paid',
	'failed',
	'refunded',
	'canceled'
] as const;
export type SubscriptionPaymentStatus = (typeof SUBSCRIPTION_PAYMENT_STATUSES)[number];

export const CREDIT_GRANT_SOURCES = [
	'plan_cycle',
	'one_time_pack',
	'promo_bonus',
	'manual_adjustment'
] as const;
export type CreditGrantSource = (typeof CREDIT_GRANT_SOURCES)[number];

export const DEFAULT_GRACE_PERIOD_DAYS = 3;
export const DAY_MS = 24 * 60 * 60 * 1000;

export interface SubscriptionAccount {
	id: string;
	ownerUserId: string;
	name: string;
	countryCode: string;
	billingEmail: string | null;
	taxId: string | null;
	featureOverrides: Partial<PlanFeatures> | null;
	createdAt: Date;
	updatedAt: Date;
}

export interface SubscriptionProduct {
	id: string;
	code: string;
	kind: SubscriptionProductKind;
	name: string;
	description: string;
	isActive: boolean;
	isDefaultFree: boolean;
	sortOrder: number;
	features: PlanFeatures;
	creditsAmount: number;
	referenceAmountUsdCents: number;
	createdAt: Date;
	updatedAt: Date;
}

export interface SubscriptionPrice {
	id: string;
	productId: string;
	countryCode: string;
	currency: string;
	provider: PaymentProvider;
	billingMode: SubscriptionBillingMode;
	durationDays: number | null;
	unitAmountCents: number;
	version: number;
	status: SubscriptionPriceStatus;
	externalPriceId: string | null;
	createdAt: Date;
}

export interface SubscriptionRecord {
	id: string;
	accountId: string;
	productId: string;
	priceId: string | null;
	provider: PaymentProvider;
	billingMode: SubscriptionBillingMode;
	externalSubscriptionId: string | null;
	status: SubscriptionStatus;
	currentPeriodStart: Date;
	currentPeriodEnd: Date | null;
	gracePeriodEndsAt: Date | null;
	lastCreditGrantAt: Date | null;
	canceledAt: Date | null;
	createdAt: Date;
	updatedAt: Date;
}

export interface SubscriptionPayment {
	id: string;
	accountId: string;
	subscriptionId: string | null;
	productId: string;
	priceId: string | null;
	kind: SubscriptionPaymentKind;
	provider: PaymentProvider;
	externalPaymentId: string | null;
	checkoutUrl: string | null;
	idempotencyKey: string;
	status: SubscriptionPaymentStatus;
	amountCents: number;
	currency: string;
	countryCode: string;
	durationDays: number | null;
	creditsAmount: number | null;
	notes: string | null;
	paidAt: Date | null;
	createdAt: Date;
	updatedAt: Date;
}

export interface AiCreditGrant {
	id: string;
	accountId: string;
	paymentId: string | null;
	subscriptionId: string | null;
	source: CreditGrantSource;
	totalCredits: number;
	remainingCredits: number;
	expiresAt: Date | null;
	notes: string | null;
	createdAt: Date;
}

export interface SubscriptionAuditLog {
	id: string;
	actorUserId: string | null;
	accountId: string | null;
	action: string;
	entityType: string;
	entityId: string;
	payload: Record<string, unknown>;
	reason: string | null;
	createdAt: Date;
}

export interface CreditWalletSummary {
	planCycleRemaining: number;
	planCycleTotal: number;
	packRemaining: number;
	packTotal: number;
	totalRemaining: number;
	nextExpirationAt: string | null;
}

export interface EffectiveSubscriptionState {
	effectiveStatus: SubscriptionStatus;
	isPaidAccessActive: boolean;
	inGracePeriod: boolean;
	daysRemaining: number | null;
	graceDaysRemaining: number | null;
}

export interface EffectiveEntitlements {
	account: SubscriptionAccount;
	subscription: SubscriptionRecord | null;
	plan: SubscriptionProduct;
	effectiveState: EffectiveSubscriptionState;
	features: PlanFeatures;
	wallet: CreditWalletSummary;
	usage: {
		businessCount: number;
		teamMemberCount: number;
	};
}

export function computeExtendedPeriodEnd(
	currentPeriodEnd: Date | null,
	durationDays: number,
	now: Date = new Date()
): Date {
	const safeDays = Math.max(1, Math.floor(durationDays));
	const base =
		currentPeriodEnd && currentPeriodEnd.getTime() > now.getTime()
			? currentPeriodEnd.getTime()
			: now.getTime();
	return new Date(base + safeDays * DAY_MS);
}

export function resolveEffectiveSubscriptionState(
	sub: {
		status: SubscriptionStatus;
		currentPeriodEnd: Date | null;
		gracePeriodEndsAt: Date | null;
	} | null,
	now: Date = new Date()
): EffectiveSubscriptionState {
	if (!sub) {
		return {
			effectiveStatus: 'active',
			isPaidAccessActive: false,
			inGracePeriod: false,
			daysRemaining: null,
			graceDaysRemaining: null
		};
	}

	if (sub.currentPeriodEnd === null) {
		return {
			effectiveStatus: sub.status === 'canceled' ? 'canceled' : 'active',
			isPaidAccessActive: false,
			inGracePeriod: false,
			daysRemaining: null,
			graceDaysRemaining: null
		};
	}

	const nowMs = now.getTime();
	const endMs = sub.currentPeriodEnd.getTime();
	if (endMs > nowMs && sub.status !== 'canceled' && sub.status !== 'expired') {
		return {
			effectiveStatus: 'active',
			isPaidAccessActive: true,
			inGracePeriod: false,
			daysRemaining: Math.max(1, Math.ceil((endMs - nowMs) / DAY_MS)),
			graceDaysRemaining: null
		};
	}

	const graceEndMs = sub.gracePeriodEndsAt
		? sub.gracePeriodEndsAt.getTime()
		: endMs + DEFAULT_GRACE_PERIOD_DAYS * DAY_MS;

	if (graceEndMs > nowMs && sub.status !== 'canceled' && sub.status !== 'expired') {
		return {
			effectiveStatus: 'grace_period',
			isPaidAccessActive: true,
			inGracePeriod: true,
			daysRemaining: 0,
			graceDaysRemaining: Math.max(1, Math.ceil((graceEndMs - nowMs) / DAY_MS))
		};
	}

	return {
		effectiveStatus: sub.status === 'canceled' ? 'canceled' : 'expired',
		isPaidAccessActive: false,
		inGracePeriod: false,
		daysRemaining: 0,
		graceDaysRemaining: 0
	};
}

export interface FifoGrantCandidate {
	id: string;
	remainingCredits: number;
	expiresAt: Date | null;
	createdAt: Date;
}

export function computeFifoCreditDeduction(
	grants: readonly FifoGrantCandidate[],
	creditsToDeduct: number,
	now: Date = new Date()
): {
	deductions: Array<{ grantId: string; amount: number }>;
	totalDeducted: number;
	shortfall: number;
} {
	const target = Math.max(0, Math.floor(creditsToDeduct));
	if (target === 0) {
		return { deductions: [], totalDeducted: 0, shortfall: 0 };
	}

	const nowMs = now.getTime();
	const eligible = grants
		.filter((g) => g.remainingCredits > 0 && (!g.expiresAt || g.expiresAt.getTime() > nowMs))
		.slice()
		.sort((a, b) => {
			if (a.expiresAt && b.expiresAt) {
				const diff = a.expiresAt.getTime() - b.expiresAt.getTime();
				if (diff !== 0) return diff;
			} else if (a.expiresAt && !b.expiresAt) {
				return -1;
			} else if (!a.expiresAt && b.expiresAt) {
				return 1;
			}
			return a.createdAt.getTime() - b.createdAt.getTime();
		});

	let remainingNeeded = target;
	const deductions: Array<{ grantId: string; amount: number }> = [];

	for (const grant of eligible) {
		if (remainingNeeded <= 0) break;
		const take = Math.min(grant.remainingCredits, remainingNeeded);
		if (take > 0) {
			deductions.push({ grantId: grant.id, amount: take });
			remainingNeeded -= take;
		}
	}

	const totalDeducted = target - remainingNeeded;
	return {
		deductions,
		totalDeducted,
		shortfall: remainingNeeded
	};
}

export function resolveCatalogPricesForCountry(
	prices: readonly SubscriptionPrice[],
	countryCode: string
): SubscriptionPrice[] {
	const normalizedCountry = (countryCode || 'DEFAULT').trim().toUpperCase();
	const active = prices.filter((p) => p.status === 'active');

	const byProduct = new Map<string, SubscriptionPrice[]>();
	for (const price of active) {
		const list = byProduct.get(price.productId) ?? [];
		list.push(price);
		byProduct.set(price.productId, list);
	}

	const resolved: SubscriptionPrice[] = [];
	for (const list of byProduct.values()) {
		const exact = list.filter((p) => p.countryCode.toUpperCase() === normalizedCountry);
		if (exact.length > 0) {
			resolved.push(...exact);
		} else {
			resolved.push(...list.filter((p) => p.countryCode.toUpperCase() === 'DEFAULT'));
		}
	}

	return resolved.sort((a, b) => (a.durationDays ?? 0) - (b.durationDays ?? 0));
}

export function formatMinorCurrency(amountCents: number, currency: string): string {
	const upper = (currency || 'ARS').toUpperCase();
	const major = amountCents / 100;
	try {
		return new Intl.NumberFormat(upper === 'ARS' ? 'es-AR' : 'en-US', {
			style: 'currency',
			currency: upper,
			maximumFractionDigits: upper === 'ARS' ? 0 : 2
		}).format(major);
	} catch {
		return `${upper} ${major.toFixed(upper === 'ARS' ? 0 : 2)}`;
	}
}
