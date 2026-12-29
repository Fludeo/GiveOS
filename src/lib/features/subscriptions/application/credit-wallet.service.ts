import type { TransactionRunner } from '#lib/shared/kernel';
import {
	computeFifoCreditDeduction,
	DAY_MS,
	type AiCreditGrant,
	type CreditWalletSummary,
	type SubscriptionRecord
} from '../domain/subscription.entity';
import type { CreateCreditGrantInput, ISubscriptionRepository } from '../domain/subscription.repository';

export class CreditWalletService {
	constructor(
		private readonly repo: ISubscriptionRepository,
		private readonly runInTransaction: TransactionRunner
	) {}

	async getWalletSummary(accountId: string, now: Date = new Date()): Promise<CreditWalletSummary> {
		const grants = await this.repo.listCreditGrantsByAccountId(accountId);
		return this.summarizeGrants(grants, now);
	}

	summarizeGrants(grants: readonly AiCreditGrant[], now: Date = new Date()): CreditWalletSummary {
		const nowMs = now.getTime();
		let planCycleRemaining = 0;
		let planCycleTotal = 0;
		let packRemaining = 0;
		let packTotal = 0;
		let nextExpirationMs: number | null = null;

		for (const grant of grants) {
			const isExpired = grant.expiresAt ? grant.expiresAt.getTime() <= nowMs : false;
			if (isExpired) continue;

			if (grant.source === 'plan_cycle') {
				planCycleRemaining += grant.remainingCredits;
				planCycleTotal += grant.totalCredits;
			} else {
				packRemaining += grant.remainingCredits;
				if (grant.remainingCredits > 0) {
					packTotal += grant.totalCredits;
				}
			}

			if (grant.remainingCredits > 0 && grant.expiresAt) {
				const expMs = grant.expiresAt.getTime();
				if (nextExpirationMs === null || expMs < nextExpirationMs) {
					nextExpirationMs = expMs;
				}
			}
		}

		return {
			planCycleRemaining,
			planCycleTotal,
			packRemaining,
			packTotal,
			totalRemaining: planCycleRemaining + packRemaining,
			nextExpirationAt: nextExpirationMs ? new Date(nextExpirationMs).toISOString() : null
		};
	}

	async consumeCreditsForAccount(
		accountId: string,
		creditsUsed: number,
		now: Date = new Date()
	): Promise<{ totalDeducted: number; shortfall: number }> {
		if (!Number.isFinite(creditsUsed) || creditsUsed <= 0) {
			return { totalDeducted: 0, shortfall: 0 };
		}

		return this.runInTransaction(async () => {
			const grants = await this.repo.listCreditGrantsByAccountId(accountId);
			const plan = computeFifoCreditDeduction(grants, creditsUsed, now);
			for (const item of plan.deductions) {
				await this.repo.deductCreditsFromGrant(item.grantId, item.amount);
			}
			return {
				totalDeducted: plan.totalDeducted,
				shortfall: plan.shortfall
			};
		});
	}

	async grantCredits(input: CreateCreditGrantInput): Promise<AiCreditGrant> {
		if (input.totalCredits <= 0) {
			throw new Error('La cantidad de créditos debe ser mayor a 0.');
		}
		return this.repo.createCreditGrant(input);
	}

	async ensureActiveCycleGrant(
		accountId: string,
		subscription: SubscriptionRecord | null,
		monthlyCredits: number,
		now: Date = new Date()
	): Promise<void> {
		if (monthlyCredits <= 0) return;

		const grants = await this.repo.listCreditGrantsByAccountId(accountId);
		const nowMs = now.getTime();
		const hasActiveCycleGrant = grants.some(
			(g) => g.source === 'plan_cycle' && (!g.expiresAt || g.expiresAt.getTime() > nowMs)
		);

		if (hasActiveCycleGrant) return;

		// Si tiene suscripción paga vigente o es Free (currentPeriodEnd === null), otorgamos ciclo de 30 días
		const isFree = !subscription || subscription.currentPeriodEnd === null;
		const isPaidStillActive =
			subscription?.currentPeriodEnd !== null &&
			subscription !== null &&
			subscription.currentPeriodEnd!.getTime() > nowMs &&
			subscription.status !== 'canceled' &&
			subscription.status !== 'expired';

		if (!isFree && !isPaidStillActive) return;

		const cycleEnd =
			subscription?.currentPeriodEnd &&
			subscription.currentPeriodEnd.getTime() < nowMs + 30 * DAY_MS
				? subscription.currentPeriodEnd
				: new Date(nowMs + 30 * DAY_MS);

		await this.repo.createCreditGrant({
			accountId,
			subscriptionId: subscription?.id ?? null,
			source: 'plan_cycle',
			totalCredits: monthlyCredits,
			expiresAt: cycleEnd,
			notes: 'Renovación de cuota mensual'
		});
	}
}
