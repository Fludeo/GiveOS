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
		findSubscriptionByExternalId: vi.fn(async (extId) =>
			currentSub?.externalSubscriptionId === extId ? currentSub : null
		),
		findPriceById: vi.fn(async () => null),
		findAccountByBusinessId: vi.fn(async () => account),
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
				id: input.id ?? `pay-${payments.size + 1}`,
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
		findPaymentByExternalId: vi.fn(async (extId) => {
			for (const p of payments.values()) {
				if (p.externalPaymentId === extId) return p;
			}
			return null;
		}),
		findPaymentByIdempotencyKey: vi.fn(async (key) => {
			for (const p of payments.values()) {
				if (p.idempotencyKey === key) return p;
			}
			return null;
		}),
		updatePaymentStatus: vi.fn(async (id, input) => {
			const existing = payments.get(id);
			if (!existing) return null;
			const updated = {
				...existing,
				status: input.status,
				externalPaymentId:
					input.externalPaymentId !== undefined
						? input.externalPaymentId
						: existing.externalPaymentId,
				paidAt: input.paidAt ?? existing.paidAt
			};
			payments.set(id, updated);
			return updated;
		}),
		claimPaymentAsPaid: vi.fn(async (id, input) => {
			const existing = payments.get(id);
			if (!existing || existing.status === 'paid') return null;
			const updated = {
				...existing,
				status: 'paid' as const,
				externalPaymentId:
					input.externalPaymentId !== undefined
						? input.externalPaymentId
						: existing.externalPaymentId,
				paidAt: input.paidAt
			};
			payments.set(id, updated);
			return updated;
		}),
		revokeCreditGrantsByPaymentId: vi.fn(async (paymentId) => {
			let count = 0;
			for (const g of grants) {
				if (g.paymentId === paymentId) {
					g.remainingCredits = 0;
					count++;
				}
			}
			return count;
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
	const cancelSubscriptionMock = vi.fn(async () => {});
	const mpGateway: IPaymentGateway = {
		provider: 'mercadopago',
		createOneTimeCheckout: vi.fn(async (input) => ({
			externalPaymentId: `pref_${input.paymentId}`,
			checkoutUrl: 'https://mp/checkout',
			initialStatus: 'pending' as const
		})),
		createRecurringCheckout: vi.fn(async (input) => ({
			externalPaymentId: `preapp_${input.paymentId}`,
			checkoutUrl: 'https://mp/preapproval',
			initialStatus: 'pending' as const
		})),
		cancelSubscription: cancelSubscriptionMock
	};
	const businessRepo = {
		findByIdForUser: vi.fn(async () => ({
			business: { id: 'biz-1' },
			role: 'owner',
			isActive: true
		}))
	} as unknown as IBusinessRepository;

	const checkoutService = new SubscriptionCheckoutService(
		repo as ISubscriptionRepository,
		businessRepo,
		walletService,
		new Map<PaymentProvider, IPaymentGateway>([['mercadopago', mpGateway]]),
		runTx
	);

	return {
		checkoutService,
		grants,
		payments,
		getCurrentSub: () => currentSub,
		repo,
		cancelSubscriptionMock
	};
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

	it('approves Mercado Pago one-time payment webhook and rejects amount mismatch', async () => {
		const { checkoutService, grants, repo } = createTestHarness();
		const created = await (repo as ISubscriptionRepository).createPayment({
			id: 'pay-mp-1',
			accountId: 'acc-1',
			productId: 'prod-pack-5k',
			kind: 'credit_pack',
			provider: 'mercadopago',
			idempotencyKey: 'idem-mp-1',
			status: 'pending',
			amountCents: 750000,
			currency: 'ARS',
			countryCode: 'AR',
			creditsAmount: 5000
		});

		const mismatch = await checkoutService.handleMercadoPagoPaymentEvent({
			id: 1001,
			status: 'approved',
			external_reference: created.id,
			transaction_amount: 100,
			currency_id: 'ARS'
		});
		expect(mismatch).toEqual({ handled: false, reason: 'amount_or_currency_mismatch' });
		expect(grants).toHaveLength(0);

		const ok = await checkoutService.handleMercadoPagoPaymentEvent({
			id: 1002,
			status: 'approved',
			external_reference: created.id,
			transaction_amount: 7500,
			currency_id: 'ARS'
		});
		expect(ok).toEqual({ handled: true });
		expect(grants).toHaveLength(1);
		expect(grants[0].totalCredits).toBe(5000);
	});

	it('handles Mercado Pago Preapproval lifecycle: authorize, recurring charge, and owner cancel', async () => {
		const { checkoutService, grants, getCurrentSub, repo, cancelSubscriptionMock } =
			createTestHarness();

		const initial = await (repo as ISubscriptionRepository).createPayment({
			id: 'pay-sub-init',
			accountId: 'acc-1',
			productId: 'prod-starter',
			kind: 'plan_period',
			provider: 'mercadopago',
			idempotencyKey: 'idem-sub-init',
			status: 'pending',
			amountCents: 1800000,
			currency: 'ARS',
			countryCode: 'AR',
			durationDays: 30
		});

		await checkoutService.handleMercadoPagoPreapprovalEvent({
			id: 'preapp_abc',
			status: 'authorized',
			external_reference: initial.id
		});

		expect(getCurrentSub()?.billingMode).toBe('auto_renew');
		expect(getCurrentSub()?.externalSubscriptionId).toBe('preapp_abc');
		expect(grants).toHaveLength(1);

		const firstEnd = getCurrentSub()!.currentPeriodEnd!.getTime();

		// Cobro recurrente del mes 2 (y reintento idempotente)
		const renewalRes = await checkoutService.handleMercadoPagoAuthorizedPaymentEvent({
			id: 'auth_pay_2',
			preapproval_id: 'preapp_abc',
			status: 'processed',
			transaction_amount: 18000,
			currency_id: 'ARS',
			payment: { id: 'mp_pay_2', status: 'approved' }
		});
		expect(renewalRes).toEqual({ handled: true });
		expect(grants).toHaveLength(2);
		expect(getCurrentSub()!.currentPeriodEnd!.getTime()).toBeGreaterThan(firstEnd);

		const dupRes = await checkoutService.handleMercadoPagoAuthorizedPaymentEvent({
			id: 'auth_pay_2',
			preapproval_id: 'preapp_abc',
			status: 'processed',
			transaction_amount: 18000,
			currency_id: 'ARS'
		});
		expect(dupRes).toEqual({ handled: true, duplicate: true });
		expect(grants).toHaveLength(2);

		// Cancelación por el dueño: conserva los días pagados y pasa a prepaid (con aviso)
		const canceled = await checkoutService.cancelAutoRenewForBusiness('biz-1', 'owner-1');
		expect(cancelSubscriptionMock).toHaveBeenCalledWith('preapp_abc');
		expect(canceled.billingMode).toBe('prepaid');
		expect(canceled.status).toBe('active');
		expect(canceled.canceledAt).not.toBeNull();
	});

	it('claims payment atomically so concurrent approvals grant credits only once', async () => {
		const { checkoutService, grants, repo } = createTestHarness();

		const payment = await (repo as ISubscriptionRepository).createPayment({
			id: 'pay-race-1',
			accountId: 'acc-1',
			productId: 'prod-pack-5k',
			kind: 'credit_pack',
			provider: 'mercadopago',
			idempotencyKey: 'idem-race-1',
			status: 'pending',
			amountCents: 750000,
			currency: 'ARS',
			countryCode: 'AR',
			creditsAmount: 5000
		});

		await Promise.all([
			checkoutService.approveAndApplyPayment(payment.id, null, 'webhook 1'),
			checkoutService.approveAndApplyPayment(payment.id, null, 'webhook 2')
		]);

		expect(grants).toHaveLength(1);
		expect(grants[0].totalCredits).toBe(5000);
	});

	it('cancels previous auto_renew subscription when switching to a new plan', async () => {
		const { checkoutService, repo, cancelSubscriptionMock } = createTestHarness();

		await (repo as ISubscriptionRepository).upsertSubscription({
			accountId: 'acc-1',
			productId: 'prod-starter',
			priceId: 'price-starter-ars',
			provider: 'mercadopago',
			billingMode: 'auto_renew',
			externalSubscriptionId: 'preapp_old',
			status: 'active',
			currentPeriodStart: new Date(),
			currentPeriodEnd: new Date(Date.now() + 15 * 86_400_000),
			gracePeriodEndsAt: new Date(Date.now() + 18 * 86_400_000)
		});

		const payment = await (repo as ISubscriptionRepository).createPayment({
			id: 'pay-switch-1',
			accountId: 'acc-1',
			productId: 'prod-starter',
			kind: 'plan_period',
			provider: 'mercadopago',
			idempotencyKey: 'idem-switch-1',
			status: 'pending',
			amountCents: 1800000,
			currency: 'ARS',
			countryCode: 'AR',
			durationDays: 30
		});

		await checkoutService.approveAndApplyPayment(payment.id, null, 'new plan', {
			externalSubscriptionId: 'preapp_new',
			billingModeOverride: 'auto_renew'
		});

		expect(cancelSubscriptionMock).toHaveBeenCalledWith('preapp_old');
	});

	it('revokes credit grants and expires active plan on refund/chargeback', async () => {
		const { checkoutService, grants, getCurrentSub, repo } = createTestHarness();

		const packPayment = await (repo as ISubscriptionRepository).createPayment({
			id: 'pay-ref-pack',
			accountId: 'acc-1',
			productId: 'prod-pack-5k',
			kind: 'credit_pack',
			provider: 'mercadopago',
			idempotencyKey: 'idem-ref-pack',
			status: 'pending',
			amountCents: 750000,
			currency: 'ARS',
			countryCode: 'AR',
			creditsAmount: 5000
		});
		await checkoutService.approveAndApplyPayment(packPayment.id, null, 'paid', {
			externalPaymentId: 'mp_pack_1'
		});
		expect(grants[0].remainingCredits).toBe(5000);

		await checkoutService.handleMercadoPagoPaymentEvent({
			id: 'mp_pack_1',
			status: 'refunded',
			external_reference: packPayment.id,
			transaction_amount: 7500,
			currency_id: 'ARS'
		});
		expect(grants[0].remainingCredits).toBe(0);

		const planPayment = await (repo as ISubscriptionRepository).createPayment({
			id: 'pay-ref-plan',
			accountId: 'acc-1',
			productId: 'prod-starter',
			kind: 'plan_period',
			provider: 'mercadopago',
			idempotencyKey: 'idem-ref-plan',
			status: 'pending',
			amountCents: 1800000,
			currency: 'ARS',
			countryCode: 'AR',
			durationDays: 30
		});
		await checkoutService.approveAndApplyPayment(planPayment.id, null, 'paid', {
			externalPaymentId: 'mp_plan_1'
		});
		expect(getCurrentSub()?.status).toBe('active');

		await checkoutService.handleMercadoPagoPaymentEvent({
			id: 'mp_plan_1',
			status: 'charged_back',
			external_reference: planPayment.id,
			transaction_amount: 18000,
			currency_id: 'ARS'
		});
		expect(getCurrentSub()?.status).toBe('canceled');
	});
});
