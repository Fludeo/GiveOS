import { v7 as uuidv7 } from 'uuid';
import type { IBusinessRepository } from '#lib/features/businesses/domain/business.repository';
import type { TransactionRunner } from '#lib/shared/kernel';
import type { IPaymentGateway } from '../domain/payment-gateway.port';
import type { PlanFeatures } from '../domain/plan-features';
import {
	computeExtendedPeriodEnd,
	DAY_MS,
	DEFAULT_GRACE_PERIOD_DAYS,
	type PaymentProvider,
	type SubscriptionPayment
} from '../domain/subscription.entity';
import type { ISubscriptionRepository } from '../domain/subscription.repository';
import type { CreditWalletService } from './credit-wallet.service';

export class SubscriptionCheckoutService {
	constructor(
		private readonly repo: ISubscriptionRepository,
		private readonly businessRepo: IBusinessRepository,
		private readonly walletService: CreditWalletService,
		private readonly gateways: Map<PaymentProvider, IPaymentGateway>,
		private readonly runInTransaction: TransactionRunner
	) {}

	async createCheckoutOrder(input: {
		businessId: string;
		actorUserId: string;
		priceId: string;
		notes?: string | null;
		originUrl?: string;
	}): Promise<SubscriptionPayment> {
		const membership = await this.businessRepo.findByIdForUser(
			input.businessId,
			input.actorUserId
		);
		if (!membership || !membership.isActive || membership.role !== 'owner') {
			throw new Error('Solo el dueño del negocio puede gestionar pagos y planes.');
		}

		const account = await this.repo.findAccountByBusinessId(input.businessId);
		if (!account) {
			throw new Error('No se encontró la cuenta de suscripción asociada al negocio.');
		}

		const price = await this.repo.findPriceById(input.priceId);
		if (!price || price.status !== 'active') {
			throw new Error('El precio seleccionado ya no está vigente.');
		}

		const product = await this.repo.findProductById(price.productId);
		if (!product || !product.isActive) {
			throw new Error('El plan o pack seleccionado no está disponible.');
		}

		const existingSub = await this.repo.findSubscriptionByAccountId(account.id);
		const gateway = this.gateways.get(price.provider) ?? this.gateways.get('manual');
		if (!gateway) {
			throw new Error(`No hay pasarela configurada para el proveedor ${price.provider}.`);
		}

		const paymentId = uuidv7();
		const idempotencyKey = `checkout_${account.id}_${price.id}_${paymentId}`;
		const origin = (input.originUrl || '').replace(/\/+$/, '');
		const checkoutResult = await gateway.createOneTimeCheckout({
			paymentId,
			idempotencyKey,
			account,
			product,
			price,
			successUrl: `${origin}/plan?payment=success`,
			failureUrl: `${origin}/plan?payment=failure`,
			pendingUrl: `${origin}/plan?payment=pending`
		});

		const kind = product.kind === 'credit_pack' ? 'credit_pack' : 'plan_period';

		const payment = await this.repo.createPayment({
			accountId: account.id,
			subscriptionId: existingSub?.id ?? null,
			productId: product.id,
			priceId: price.id,
			kind,
			provider: gateway.provider,
			externalPaymentId: checkoutResult.externalPaymentId,
			checkoutUrl: checkoutResult.checkoutUrl,
			idempotencyKey,
			status: checkoutResult.initialStatus,
			amountCents: price.unitAmountCents,
			currency: price.currency,
			countryCode: price.countryCode,
			durationDays: price.durationDays,
			creditsAmount: product.kind === 'credit_pack' ? product.creditsAmount : null,
			notes: input.notes?.trim() || null,
			paidAt: checkoutResult.initialStatus === 'paid' ? new Date() : null
		});

		if (checkoutResult.initialStatus === 'paid') {
			return this.approveAndApplyPayment(payment.id, input.actorUserId, 'Auto-aprobado');
		}

		return payment;
	}

	async approveAndApplyPayment(
		paymentId: string,
		actorUserId: string,
		reason?: string | null
	): Promise<SubscriptionPayment> {
		return this.runInTransaction(async () => {
			const payment = await this.repo.findPaymentById(paymentId);
			if (!payment) {
				throw new Error('Pago no encontrado.');
			}

			// Idempotencia: si ya fue pagado/aplicado, devolver tal cual sin duplicar días ni créditos
			if (payment.status === 'paid' && payment.paidAt) {
				return payment;
			}

			const product = await this.repo.findProductById(payment.productId);
			if (!product) {
				throw new Error('Producto asociado al pago no encontrado.');
			}

			const now = new Date();
			const updatedPayment = await this.repo.updatePaymentStatus(payment.id, {
				status: 'paid',
				paidAt: now
			});

			if (payment.kind === 'plan_period' || payment.kind === 'manual_grant') {
				const existingSub = await this.repo.findSubscriptionByAccountId(payment.accountId);
				const durationDays = Math.max(1, payment.durationDays ?? 30);
				const isSamePaidPlan =
					existingSub &&
					existingSub.productId === product.id &&
					existingSub.currentPeriodEnd !== null;

				const nextEnd = computeExtendedPeriodEnd(
					isSamePaidPlan ? existingSub!.currentPeriodEnd : null,
					durationDays,
					now
				);
				const nextGraceEnd = new Date(nextEnd.getTime() + DEFAULT_GRACE_PERIOD_DAYS * DAY_MS);

				const sub = await this.repo.upsertSubscription({
					accountId: payment.accountId,
					productId: product.id,
					priceId: payment.priceId ?? null,
					provider: payment.provider,
					billingMode: 'prepaid',
					status: 'active',
					currentPeriodStart: isSamePaidPlan ? existingSub!.currentPeriodStart : now,
					currentPeriodEnd: nextEnd,
					gracePeriodEndsAt: nextGraceEnd,
					lastCreditGrantAt: now,
					canceledAt: null
				});

				if (product.features.monthlyAiCredits > 0) {
					await this.walletService.grantCredits({
						accountId: payment.accountId,
						paymentId: payment.id,
						subscriptionId: sub.id,
						source: 'plan_cycle',
						totalCredits: product.features.monthlyAiCredits,
						expiresAt: new Date(now.getTime() + 30 * DAY_MS),
						notes: `Ciclo plan ${product.name}`
					});
				}
			} else if (payment.kind === 'credit_pack') {
				const credits = Math.max(0, payment.creditsAmount ?? product.creditsAmount);
				if (credits > 0) {
					await this.walletService.grantCredits({
						accountId: payment.accountId,
						paymentId: payment.id,
						source: 'one_time_pack',
						totalCredits: credits,
						expiresAt: null,
						notes: `Pack ${product.name}`
					});
				}
			}

			await this.repo.insertAuditLog({
				actorUserId,
				accountId: payment.accountId,
				action: 'payment_approved_and_applied',
				entityType: 'subscription_payment',
				entityId: payment.id,
				payload: {
					productCode: product.code,
					kind: payment.kind,
					amountCents: payment.amountCents,
					currency: payment.currency
				},
				reason: reason ?? null
			});

			return updatedPayment ?? payment;
		});
	}

	async grantManualPlanPeriod(
		actorUserId: string,
		input: {
			accountId: string;
			productId: string;
			durationDays: number;
			amountCents?: number;
			currency?: string;
			reason: string;
		}
	): Promise<SubscriptionPayment> {
		const account = await this.repo.findAccountById(input.accountId);
		if (!account) throw new Error('Cuenta no encontrada.');

		const product = await this.repo.findProductById(input.productId);
		if (!product || product.kind !== 'plan') {
			throw new Error('Plan no encontrado.');
		}

		const payment = await this.repo.createPayment({
			accountId: account.id,
			productId: product.id,
			kind: 'manual_grant',
			provider: 'manual',
			idempotencyKey: `manual_grant_${account.id}_${uuidv7()}`,
			status: 'pending',
			amountCents: Math.max(0, Math.floor(input.amountCents ?? 0)),
			currency: input.currency || (account.countryCode === 'AR' ? 'ARS' : 'USD'),
			countryCode: account.countryCode,
			durationDays: Math.max(1, Math.floor(input.durationDays)),
			notes: input.reason
		});

		return this.approveAndApplyPayment(payment.id, actorUserId, input.reason);
	}

	async adjustManualCredits(
		actorUserId: string,
		input: {
			accountId: string;
			credits: number;
			reason: string;
		}
	): Promise<void> {
		const account = await this.repo.findAccountById(input.accountId);
		if (!account) throw new Error('Cuenta no encontrada.');
		const amount = Math.floor(input.credits);
		if (amount <= 0) throw new Error('La cantidad de créditos debe ser positiva.');

		await this.runInTransaction(async () => {
			const grant = await this.walletService.grantCredits({
				accountId: account.id,
				source: 'manual_adjustment',
				totalCredits: amount,
				expiresAt: null,
				notes: input.reason
			});
			await this.repo.insertAuditLog({
				actorUserId,
				accountId: account.id,
				action: 'manual_credits_granted',
				entityType: 'ai_credit_grant',
				entityId: grant.id,
				payload: { credits: amount },
				reason: input.reason
			});
		});
	}

	async updateAccountOverrides(
		actorUserId: string,
		input: {
			accountId: string;
			countryCode?: string;
			featureOverrides: Partial<PlanFeatures> | null;
			reason: string;
		}
	): Promise<void> {
		const account = await this.repo.findAccountById(input.accountId);
		if (!account) throw new Error('Cuenta no encontrada.');

		await this.runInTransaction(async () => {
			await this.repo.updateAccount(account.id, {
				...(input.countryCode ? { countryCode: input.countryCode } : {}),
				featureOverrides: input.featureOverrides
			});
			await this.repo.insertAuditLog({
				actorUserId,
				accountId: account.id,
				action: 'account_overrides_updated',
				entityType: 'subscription_account',
				entityId: account.id,
				payload: {
					countryCode: input.countryCode ?? account.countryCode,
					featureOverrides: input.featureOverrides
				},
				reason: input.reason
			});
		});
	}
}
