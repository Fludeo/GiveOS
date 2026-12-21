import { describe, expect, it, vi } from 'vitest';
import type { IBusinessRepository } from '#lib/features/businesses/domain/business.repository';
import { DEFAULT_PLAN_FEATURES } from '../domain/plan-features';
import type { IPaymentGateway } from '../domain/payment-gateway.port';
import type {
	AiCreditGrant,
	PaymentProvider,
	SubscriptionAccount,
	SubscriptionPayment,
	SubscriptionProduct,
	SubscriptionRecord
} from '../domain/subscription.entity';
import type { ISubscriptionRepository } from '../domain/subscription.repository';
import { CreditWalletService } from './credit-wallet.service';
import { SubscriptionCheckoutService } from './subscription-checkout.service';

function createTestHarness() {
	const account: SubscriptionAccount = {
		id: 'acc-1',
		ownerUserId: 'owner-1',
		name: 'Pastelería Test',
		countryCode: 'AR',
		billingEmail: 'owner@test.com',
		taxId: null,
		featureOverrides: null,
		createdAt: new Date(),
		updatedAt: new Date()
	};

	const starterPlan: SubscriptionProduct = {
		id: 'prod-starter',
		code: 'starter',
		kind: 'plan',
		name: 'Starter',
		description: 'Starter',
		isActive: true,
		isDefaultFree: false,
		sortOrder: 2,
		features: { ...DEFAULT_PLAN_FEATURES, whatsappBot: true, monthlyAiCredits: 5000 },
		creditsAmount: 0,
		referenceAmountUsdCents: 1500,
		createdAt: new Date(),
		updatedAt: new Date()
	};

	const pack5k: SubscriptionProduct = {
		id: 'prod-pack-5k',
		code: 'pack_5k_ai',
		kind: 'credit_pack',
		name: 'Pack 5k',
		description: 'Pack',
		isActive: true,
		isDefaultFree: false,
		sortOrder: 10,
		features: DEFAULT_PLAN_FEATURES,
		creditsAmount: 5000,
		referenceAmountUsdCents: 600,
		createdAt: new Date(),
		updatedAt: new Date()
	};

	const payments = new Map<string, SubscriptionPayment>();
	const grants: AiCreditGrant[] = [];
	let currentSub: SubscriptionRecord | null = null;

	const repo: Partial<ISubscriptionRepository> = {
		findAccountById: vi.fn(async () => account),
		findProductById: vi.fn(async (id) =>
			id === starterPlan.id ? starterPlan : id === pack5k.id ? pack5k : null
		),
		findSubscriptionByAccountId: vi.fn(async () => currentSub),
		upsertSubscription: vi.fn(async (input) => {
			currentSub = {
				id: currentSub?.id ?? 'sub-1',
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
				createdAt: new Date(),
				updatedAt: new Date()
			};
			return currentSub;
		}),
		createPayment: vi.fn(async (input) => {
			const payment: SubscriptionPayment = {
				id: `pay-${payments.size + 1}`,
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
				amountCents: input.amountCents,
				currency: input.currency,
				countryCode: input.countryCode,
				durationDays: input.durationDays ?? null,
				creditsAmount: input.creditsAmount ?? null,
				notes: input.notes ?? null,
				paidAt: input.paidAt ?? null,
				createdAt: new Date(),
				updatedAt: new Date()
			};
			payments.set(payment.id, payment);
			return payment;
		}),
		findPaymentById: vi.fn(async (id) => payments.get(id) ?? null),
		updatePaymentStatus: vi.fn(async (id, input) => {
			const existing = payments.get(id);
			if (!existing) return null;
			const updated = {
				...existing,
				status: input.status,
				paidAt: input.paidAt ?? existing.paidAt
			};
			payments.set(id, updated);
			return updated;
		}),
		createCreditGrant: vi.fn(async (input) => {
			const grant: AiCreditGrant = {
				id: `grant-${grants.length + 1}`,
				accountId: input.accountId,
				paymentId: input.paymentId ?? null,
				subscriptionId: input.subscriptionId ?? null,
				source: input.source,
				totalCredits: input.totalCredits,
				remainingCredits: input.totalCredits,
				expiresAt: input.expiresAt ?? null,
				notes: input.notes ?? null,
				createdAt: new Date()
			};
			grants.push(grant);
			return grant;
		}),
		insertAuditLog: vi.fn(async () => {})
	};

	const runTx = async <T>(fn: () => Promise<T>) => fn();
	const walletService = new CreditWalletService(repo as ISubscriptionRepository, runTx);
	const checkoutService = new SubscriptionCheckoutService(
		repo as ISubscriptionRepository,
		{} as IBusinessRepository,
		walletService,
		new Map<PaymentProvider, IPaymentGateway>(),
		runTx
	);

	return { checkoutService, grants, payments, getCurrentSub: () => currentSub, repo };
}

describe('SubscriptionCheckoutService', () => {
	it('grants manual plan period and stays idempotent if approved twice', async () => {
		const { checkoutService, grants, getCurrentSub } = createTestHarness();

		const payment = await checkoutService.grantManualPlanPeriod('admin-1', {
			accountId: 'acc-1',
			productId: 'prod-starter',
			durationDays: 30,
			reason: 'Pago por transferencia'
		});

		expect(payment.status).toBe('paid');
		expect(getCurrentSub()?.productId).toBe('prod-starter');
		expect(grants).toHaveLength(1);
		expect(grants[0].source).toBe('plan_cycle');
		expect(grants[0].totalCredits).toBe(5000);

		// Re-aprobar el mismo pago no debe duplicar ni días ni créditos
		const again = await checkoutService.approveAndApplyPayment(payment.id, 'admin-1', 'Retry');
		expect(again.id).toBe(payment.id);
		expect(grants).toHaveLength(1);
	});

	it('credits non-expiring one_time_pack when a credit pack payment is approved', async () => {
		const { checkoutService, grants, repo } = createTestHarness();
		const created = await (repo as ISubscriptionRepository).createPayment({
			accountId: 'acc-1',
			productId: 'prod-pack-5k',
			kind: 'credit_pack',
			provider: 'manual',
			idempotencyKey: 'idem-pack-1',
			status: 'pending',
			amountCents: 750000,
			currency: 'ARS',
			countryCode: 'AR',
			creditsAmount: 5000
		});

		await checkoutService.approveAndApplyPayment(created.id, 'admin-1', 'Transferencia OK');
		expect(grants).toHaveLength(1);
		expect(grants[0].source).toBe('one_time_pack');
		expect(grants[0].expiresAt).toBeNull();
		expect(grants[0].totalCredits).toBe(5000);
	});
});
