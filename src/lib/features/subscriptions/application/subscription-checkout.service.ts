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
	type SubscriptionBillingMode,
	type SubscriptionPayment,
	type SubscriptionRecord
} from '../domain/subscription.entity';
import type {
	MercadoPagoAuthorizedPaymentDetails,
	MercadoPagoPaymentDetails,
	MercadoPagoPreapprovalDetails
} from '../infrastructure/mercadopago-payment.gateway';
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
		actorEmail?: string | null;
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
		const checkoutInput = {
			paymentId,
			idempotencyKey,
			account,
			product,
			price,
			payerEmail: account.billingEmail || input.actorEmail || null,
			notificationUrl: origin ? `${origin}/api/webhooks/mercadopago` : null,
			successUrl: `${origin}/settings?tab=plan&payment=success`,
			failureUrl: `${origin}/settings?tab=plan&payment=failure`,
			pendingUrl: `${origin}/settings?tab=plan&payment=pending`
		};

		const checkoutResult =
			price.billingMode === 'auto_renew' && gateway.createRecurringCheckout
				? await gateway.createRecurringCheckout(checkoutInput)
				: await gateway.createOneTimeCheckout(checkoutInput);

		const kind = product.kind === 'credit_pack' ? 'credit_pack' : 'plan_period';

		const payment = await this.repo.createPayment({
			id: paymentId,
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
		actorUserId: string | null,
		reason?: string | null,
		options?: {
			externalPaymentId?: string | null;
			externalSubscriptionId?: string | null;
			billingModeOverride?: SubscriptionBillingMode;
		}
	): Promise<SubscriptionPayment> {
		let subToCancelAfterTx: {
			accountId: string;
			provider: PaymentProvider;
			externalSubscriptionId: string;
		} | null = null;

		const resultPayment = await this.runInTransaction(async () => {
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
			let updatedPayment: SubscriptionPayment | null = null;
			if (this.repo.claimPaymentAsPaid) {
				updatedPayment = await this.repo.claimPaymentAsPaid(payment.id, {
					externalPaymentId: options?.externalPaymentId,
					paidAt: now
				});
				if (!updatedPayment) {
					// Otro webhook concurrente ya reclamó y aplicó este pago
					return payment;
				}
			} else {
				updatedPayment = await this.repo.updatePaymentStatus(payment.id, {
					status: 'paid',
					...(options?.externalPaymentId ? { externalPaymentId: options.externalPaymentId } : {}),
					paidAt: now
				});
			}

			if (payment.kind === 'plan_period' || payment.kind === 'manual_grant') {
				const existingSub = await this.repo.findSubscriptionByAccountId(payment.accountId);
				let effectiveBillingMode: SubscriptionBillingMode = options?.billingModeOverride ?? 'prepaid';
				if (!options?.billingModeOverride && payment.priceId) {
					const price = await this.repo.findPriceById(payment.priceId);
					if (price?.billingMode === 'auto_renew') {
						effectiveBillingMode = 'auto_renew';
					}
				}

				const previousAutoRenewSub =
					existingSub?.billingMode === 'auto_renew' && existingSub.externalSubscriptionId
						? {
								provider: existingSub.provider,
								externalSubscriptionId: existingSub.externalSubscriptionId
							}
						: null;

				const nextExternalSubId =
					effectiveBillingMode === 'auto_renew'
						? (options?.externalSubscriptionId ?? existingSub?.externalSubscriptionId ?? null)
						: null;

				if (
					previousAutoRenewSub &&
					previousAutoRenewSub.externalSubscriptionId !== nextExternalSubId
				) {
					subToCancelAfterTx = {
						accountId: payment.accountId,
						provider: previousAutoRenewSub.provider,
						externalSubscriptionId: previousAutoRenewSub.externalSubscriptionId
					};
				}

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
					billingMode: effectiveBillingMode,
					externalSubscriptionId: nextExternalSubId,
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

		// Cancelar suscripción recurrente anterior fuera de la transacción para evitar doble cobro
		if (subToCancelAfterTx) {
			const { accountId, provider, externalSubscriptionId } = subToCancelAfterTx as {
				accountId: string;
				provider: PaymentProvider;
				externalSubscriptionId: string;
			};
			const oldGateway = this.gateways.get(provider);
			if (oldGateway?.cancelSubscription) {
				try {
					await oldGateway.cancelSubscription(externalSubscriptionId);
					await this.repo.insertAuditLog({
						actorUserId,
						accountId,
						action: 'previous_subscription_canceled',
						entityType: 'subscription',
						entityId: externalSubscriptionId,
						payload: { provider },
						reason: 'Cancelada automáticamente al cambiar o reemplazar de plan.'
					});
				} catch (err) {
					console.error(
						`[SubscriptionCheckoutService] Error cancelando suscripción anterior ${externalSubscriptionId}:`,
						err
					);
				}
			}
		}

		return resultPayment;
	}

	async handleMercadoPagoPaymentEvent(
		mpPayment: MercadoPagoPaymentDetails
	): Promise<{ handled: boolean; reason?: string }> {
		const externalId = String(mpPayment.id);
		const payment =
			(mpPayment.external_reference
				? await this.repo.findPaymentById(mpPayment.external_reference)
				: null) ?? (await this.repo.findPaymentByExternalId(externalId));

		if (!payment) {
			return { handled: false, reason: 'payment_not_found' };
		}

		const expectedMajor = payment.amountCents / 100;
		const currencyMatches =
			(mpPayment.currency_id || '').toUpperCase() === payment.currency.toUpperCase();
		const amountMatches = Math.abs(Number(mpPayment.transaction_amount) - expectedMajor) <= 0.05;

		if (!currencyMatches || !amountMatches) {
			await this.repo.insertAuditLog({
				accountId: payment.accountId,
				action: 'mercadopago_amount_mismatch',
				entityType: 'subscription_payment',
				entityId: payment.id,
				payload: {
					mpPaymentId: externalId,
					mpAmount: mpPayment.transaction_amount,
					mpCurrency: mpPayment.currency_id,
					expectedAmount: expectedMajor,
					expectedCurrency: payment.currency
				}
			});
			return { handled: false, reason: 'amount_or_currency_mismatch' };
		}

		if (mpPayment.status === 'approved') {
			await this.approveAndApplyPayment(
				payment.id,
				null,
				`Pago aprobado en Mercado Pago (#${externalId})`,
				{ externalPaymentId: externalId }
			);
			return { handled: true };
		}

		if ((mpPayment.status === 'rejected' || mpPayment.status === 'cancelled') && payment.status === 'pending') {
			await this.repo.updatePaymentStatus(payment.id, {
				status: mpPayment.status === 'cancelled' ? 'canceled' : 'failed',
				externalPaymentId: externalId
			});
			return { handled: true };
		}

		if (mpPayment.status === 'refunded' || mpPayment.status === 'charged_back') {
			if (payment.status === 'refunded') {
				return { handled: true, reason: 'already_refunded' };
			}
			const now = new Date();
			await this.repo.updatePaymentStatus(payment.id, {
				status: 'refunded',
				externalPaymentId: externalId
			});
			const revokedGrants = (await this.repo.revokeCreditGrantsByPaymentId?.(payment.id)) ?? 0;

			if (payment.kind === 'plan_period') {
				const existingSub = await this.repo.findSubscriptionByAccountId(payment.accountId);
				if (
					existingSub &&
					existingSub.productId === payment.productId &&
					existingSub.status === 'active'
				) {
					await this.repo.upsertSubscription({
						accountId: existingSub.accountId,
						productId: existingSub.productId,
						priceId: existingSub.priceId,
						provider: existingSub.provider,
						billingMode: 'prepaid',
						externalSubscriptionId: null,
						status: 'canceled',
						currentPeriodStart: existingSub.currentPeriodStart,
						currentPeriodEnd: now,
						gracePeriodEndsAt: now,
						canceledAt: now
					});
				}
			}

			await this.repo.insertAuditLog({
				accountId: payment.accountId,
				action: 'payment_refunded',
				entityType: 'subscription_payment',
				entityId: payment.id,
				payload: { mpPaymentId: externalId, status: mpPayment.status, revokedGrants }
			});
			return { handled: true };
		}

		return { handled: true, reason: `ignored_status_${mpPayment.status}` };
	}

	async handleMercadoPagoPreapprovalEvent(
		preapproval: MercadoPagoPreapprovalDetails
	): Promise<{ handled: boolean; reason?: string }> {
		const existingSub = await this.repo.findSubscriptionByExternalId(preapproval.id);
		const initialPayment = preapproval.external_reference
			? await this.repo.findPaymentById(preapproval.external_reference)
			: null;

		if (preapproval.status === 'authorized') {
			if (initialPayment && initialPayment.status === 'pending') {
				await this.approveAndApplyPayment(
					initialPayment.id,
					null,
					`Suscripción autorizada en Mercado Pago (${preapproval.id})`,
					{
						externalPaymentId: preapproval.id,
						externalSubscriptionId: preapproval.id,
						billingModeOverride: 'auto_renew'
					}
				);
				return { handled: true };
			}
			if (existingSub) {
				await this.repo.upsertSubscription({
					accountId: existingSub.accountId,
					productId: existingSub.productId,
					priceId: existingSub.priceId,
					provider: 'mercadopago',
					billingMode: 'auto_renew',
					externalSubscriptionId: preapproval.id,
					status: 'active',
					currentPeriodStart: existingSub.currentPeriodStart,
					currentPeriodEnd: existingSub.currentPeriodEnd,
					gracePeriodEndsAt: existingSub.gracePeriodEndsAt,
					canceledAt: null
				});
				return { handled: true };
			}
			return { handled: false, reason: 'subscription_or_payment_not_found' };
		}

		if (!existingSub) {
			return { handled: false, reason: 'subscription_not_found' };
		}

		const now = new Date();
		if (preapproval.status === 'cancelled') {
			const hasRemainingPaidDays = Boolean(
				existingSub.currentPeriodEnd && existingSub.currentPeriodEnd.getTime() > now.getTime()
			);
			await this.repo.upsertSubscription({
				accountId: existingSub.accountId,
				productId: existingSub.productId,
				priceId: existingSub.priceId,
				provider: existingSub.provider,
				billingMode: 'prepaid',
				externalSubscriptionId: preapproval.id,
				status: hasRemainingPaidDays ? 'active' : 'canceled',
				currentPeriodStart: existingSub.currentPeriodStart,
				currentPeriodEnd: existingSub.currentPeriodEnd,
				gracePeriodEndsAt: existingSub.gracePeriodEndsAt,
				canceledAt: now
			});
			await this.repo.insertAuditLog({
				accountId: existingSub.accountId,
				action: 'auto_renew_canceled',
				entityType: 'subscription',
				entityId: existingSub.id,
				payload: { externalSubscriptionId: preapproval.id }
			});
			return { handled: true };
		}

		if (preapproval.status === 'paused') {
			await this.repo.upsertSubscription({
				accountId: existingSub.accountId,
				productId: existingSub.productId,
				priceId: existingSub.priceId,
				provider: existingSub.provider,
				billingMode: existingSub.billingMode,
				externalSubscriptionId: preapproval.id,
				status: 'past_due',
				currentPeriodStart: existingSub.currentPeriodStart,
				currentPeriodEnd: existingSub.currentPeriodEnd,
				gracePeriodEndsAt: existingSub.gracePeriodEndsAt,
				canceledAt: existingSub.canceledAt
			});
			await this.repo.insertAuditLog({
				accountId: existingSub.accountId,
				action: 'auto_renew_paused',
				entityType: 'subscription',
				entityId: existingSub.id,
				payload: { externalSubscriptionId: preapproval.id }
			});
			return { handled: true };
		}

		return { handled: true, reason: `ignored_status_${preapproval.status}` };
	}

	async handleMercadoPagoAuthorizedPaymentEvent(
		authPay: MercadoPagoAuthorizedPaymentDetails
	): Promise<{ handled: boolean; duplicate?: boolean; reason?: string }> {
		const sub = await this.repo.findSubscriptionByExternalId(authPay.preapproval_id);
		if (!sub) {
			return { handled: false, reason: 'subscription_not_found' };
		}

		const idempotencyKey = `mp_auth_pay_${authPay.id}`;
		const existing = await this.repo.findPaymentByIdempotencyKey(idempotencyKey);
		if (existing?.status === 'paid') {
			return { handled: true, duplicate: true };
		}

		const isApproved =
			authPay.status === 'processed' &&
			(!authPay.payment?.status || authPay.payment.status === 'approved');
		if (!isApproved) {
			return { handled: true, reason: `ignored_status_${authPay.status}` };
		}

		const linkedPrice = sub.priceId ? await this.repo.findPriceById(sub.priceId) : null;
		const account = await this.repo.findAccountById(sub.accountId);
		const durationDays = linkedPrice?.durationDays ?? 30;
		const payment =
			existing ??
			(await this.repo.createPayment({
				accountId: sub.accountId,
				subscriptionId: sub.id,
				productId: sub.productId,
				priceId: sub.priceId,
				kind: 'plan_period',
				provider: 'mercadopago',
				externalPaymentId: String(authPay.payment?.id ?? authPay.id),
				idempotencyKey,
				status: 'pending',
				amountCents: Math.max(
					0,
					Math.round((authPay.transaction_amount ?? (linkedPrice ? linkedPrice.unitAmountCents / 100 : 0)) * 100)
				),
				currency: (authPay.currency_id || linkedPrice?.currency || 'ARS').toUpperCase(),
				countryCode: account?.countryCode || linkedPrice?.countryCode || 'AR',
				durationDays,
				notes: `Débito automático Mercado Pago (#${authPay.id})`
			}));

		await this.approveAndApplyPayment(
			payment.id,
			null,
			`Cobro recurrente Mercado Pago (#${authPay.id})`,
			{
				externalPaymentId: String(authPay.payment?.id ?? authPay.id),
				externalSubscriptionId: sub.externalSubscriptionId,
				billingModeOverride: 'auto_renew'
			}
		);

		return { handled: true };
	}

	async cancelAutoRenewForBusiness(
		businessId: string,
		actorUserId: string
	): Promise<SubscriptionRecord> {
		const membership = await this.businessRepo.findByIdForUser(businessId, actorUserId);
		if (!membership || !membership.isActive || membership.role !== 'owner') {
			throw new Error('Solo el dueño del negocio puede cancelar la renovación automática.');
		}

		const account = await this.repo.findAccountByBusinessId(businessId);
		if (!account) {
			throw new Error('Cuenta de suscripción no encontrada.');
		}

		const sub = await this.repo.findSubscriptionByAccountId(account.id);
		if (!sub || sub.billingMode !== 'auto_renew') {
			throw new Error('No tienes una suscripción con renovación automática activa.');
		}

		if (sub.externalSubscriptionId) {
			const gateway = this.gateways.get(sub.provider);
			if (gateway?.cancelSubscription) {
				await gateway.cancelSubscription(sub.externalSubscriptionId);
			}
		}

		const now = new Date();
		const updated = await this.repo.upsertSubscription({
			accountId: sub.accountId,
			productId: sub.productId,
			priceId: sub.priceId,
			provider: sub.provider,
			billingMode: 'prepaid',
			externalSubscriptionId: sub.externalSubscriptionId,
			status: sub.currentPeriodEnd && sub.currentPeriodEnd > now ? 'active' : 'canceled',
			currentPeriodStart: sub.currentPeriodStart,
			currentPeriodEnd: sub.currentPeriodEnd,
			gracePeriodEndsAt: sub.gracePeriodEndsAt,
			canceledAt: now
		});

		await this.repo.insertAuditLog({
			actorUserId,
			accountId: account.id,
			action: 'auto_renew_canceled_by_owner',
			entityType: 'subscription',
			entityId: sub.id,
			payload: { externalSubscriptionId: sub.externalSubscriptionId }
		});

		return updated;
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
