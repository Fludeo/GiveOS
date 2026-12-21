import { describe, expect, it } from 'vitest';
import { mergePlanFeatures, parsePlanFeatures } from './plan-features';
import {
	computeExtendedPeriodEnd,
	computeFifoCreditDeduction,
	DAY_MS,
	resolveCatalogPricesForCountry,
	resolveEffectiveSubscriptionState,
	type SubscriptionPrice
} from './subscription.entity';

describe('subscriptions domain helpers', () => {
	it('deducts credits in FIFO order: expiring cycle grants first, then one-time packs, ignoring expired', () => {
		const now = new Date('2026-12-20T12:00:00Z');
		const grants = [
			{
				id: 'pack-1',
				remainingCredits: 5000,
				expiresAt: null,
				createdAt: new Date('2026-12-01T00:00:00Z')
			},
			{
				id: 'expired-cycle',
				remainingCredits: 1000,
				expiresAt: new Date('2026-12-19T00:00:00Z'),
				createdAt: new Date('2026-11-19T00:00:00Z')
			},
			{
				id: 'cycle-soon',
				remainingCredits: 300,
				expiresAt: new Date('2026-12-25T00:00:00Z'),
				createdAt: new Date('2026-12-05T00:00:00Z')
			}
		];

		const plan = computeFifoCreditDeduction(grants, 500, now);
		expect(plan.deductions).toEqual([
			{ grantId: 'cycle-soon', amount: 300 },
			{ grantId: 'pack-1', amount: 200 }
		]);
		expect(plan.totalDeducted).toBe(500);
		expect(plan.shortfall).toBe(0);
	});

	it('extends period from currentPeriodEnd when renewing early, and from now when expired', () => {
		const now = new Date('2026-12-20T00:00:00Z');
		const activeEnd = new Date('2026-12-30T00:00:00Z');
		const earlyRenewed = computeExtendedPeriodEnd(activeEnd, 30, now);
		expect(earlyRenewed.toISOString()).toBe(new Date(activeEnd.getTime() + 30 * DAY_MS).toISOString());

		const expiredEnd = new Date('2026-12-10T00:00:00Z');
		const lateRenewed = computeExtendedPeriodEnd(expiredEnd, 30, now);
		expect(lateRenewed.toISOString()).toBe(new Date(now.getTime() + 30 * DAY_MS).toISOString());
	});

	it('resolves active, grace_period (3 days), and expired subscription states', () => {
		const now = new Date('2026-12-20T00:00:00Z');

		const active = resolveEffectiveSubscriptionState(
			{
				status: 'active',
				currentPeriodEnd: new Date(now.getTime() + 5 * DAY_MS),
				gracePeriodEndsAt: new Date(now.getTime() + 8 * DAY_MS)
			},
			now
		);
		expect(active.effectiveStatus).toBe('active');
		expect(active.isPaidAccessActive).toBe(true);
		expect(active.daysRemaining).toBe(5);

		const grace = resolveEffectiveSubscriptionState(
			{
				status: 'active',
				currentPeriodEnd: new Date(now.getTime() - 1 * DAY_MS),
				gracePeriodEndsAt: new Date(now.getTime() + 2 * DAY_MS)
			},
			now
		);
		expect(grace.effectiveStatus).toBe('grace_period');
		expect(grace.isPaidAccessActive).toBe(true);
		expect(grace.inGracePeriod).toBe(true);
		expect(grace.graceDaysRemaining).toBe(2);

		const expired = resolveEffectiveSubscriptionState(
			{
				status: 'active',
				currentPeriodEnd: new Date(now.getTime() - 5 * DAY_MS),
				gracePeriodEndsAt: new Date(now.getTime() - 2 * DAY_MS)
			},
			now
		);
		expect(expired.effectiveStatus).toBe('expired');
		expect(expired.isPaidAccessActive).toBe(false);
	});

	it('resolves country-specific prices with DEFAULT fallback and merges feature overrides', () => {
		const prices: SubscriptionPrice[] = [
			{
				id: 'p-ar',
				productId: 'prod-starter',
				countryCode: 'AR',
				currency: 'ARS',
				provider: 'mercadopago',
				billingMode: 'prepaid',
				durationDays: 30,
				unitAmountCents: 1800000,
				version: 1,
				status: 'active',
				externalPriceId: null,
				createdAt: new Date()
			},
			{
				id: 'p-def',
				productId: 'prod-starter',
				countryCode: 'DEFAULT',
				currency: 'USD',
				provider: 'stripe',
				billingMode: 'prepaid',
				durationDays: 30,
				unitAmountCents: 1500,
				version: 1,
				status: 'active',
				externalPriceId: null,
				createdAt: new Date()
			}
		];

		expect(resolveCatalogPricesForCountry(prices, 'AR').map((p) => p.id)).toEqual(['p-ar']);
		expect(resolveCatalogPricesForCountry(prices, 'MX').map((p) => p.id)).toEqual(['p-def']);

		const base = parsePlanFeatures({ whatsappBot: true, maxBusinesses: 1 });
		const merged = mergePlanFeatures(base, { maxBusinesses: 3, mcpEnabled: true });
		expect(merged.whatsappBot).toBe(true);
		expect(merged.maxBusinesses).toBe(3);
		expect(merged.mcpEnabled).toBe(true);
	});
});
