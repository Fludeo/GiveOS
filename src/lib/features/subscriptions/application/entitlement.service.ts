import type { IBusinessRepository } from '#lib/features/businesses/domain/business.repository';
import {
	DEFAULT_PLAN_FEATURES,
	PLAN_FEATURE_DEFINITIONS,
	mergePlanFeatures,
	type BooleanFeatureKey,
	type LimitFeatureKey
} from '../domain/plan-features';

export class FeatureLockedError extends Error {
	readonly status = 403;
	constructor(
		message: string,
		readonly featureKey: BooleanFeatureKey | LimitFeatureKey,
		readonly planName: string
	) {
		super(message);
		this.name = 'FeatureLockedError';
	}
}

export class InsufficientCreditsError extends Error {
	readonly status = 402;
	constructor(message: string) {
		super(message);
		this.name = 'InsufficientCreditsError';
	}
}
import {
	DAY_MS,
	resolveEffectiveSubscriptionState,
	type EffectiveEntitlements,
	type SubscriptionAccount,
	type SubscriptionProduct
} from '../domain/subscription.entity';
import type { ISubscriptionRepository } from '../domain/subscription.repository';
import type { CreditWalletService } from './credit-wallet.service';

export class EntitlementService {
	constructor(
		private readonly repo: ISubscriptionRepository,
		private readonly businessRepo: IBusinessRepository,
		private readonly walletService: CreditWalletService
	) {}

	private async resolveOrCreateFreePlan(): Promise<SubscriptionProduct> {
		const free = await this.repo.findDefaultFreePlan();
		if (free) return free;
		return this.repo.saveProduct({
			code: 'free',
			kind: 'plan',
			name: 'Free',
			description: 'Plan inicial gratuito',
			isActive: true,
			isDefaultFree: true,
			sortOrder: 1,
			features: DEFAULT_PLAN_FEATURES,
			creditsAmount: 0,
			referenceAmountUsdCents: 0
		});
	}

	async ensureAccountForUser(
		userId: string,
		fallbackName = 'Cuenta GiveOS',
		billingEmail: string | null = null
	): Promise<SubscriptionAccount> {
		const existing = await this.repo.findAccountByOwnerUserId(userId);
		if (existing) return existing;

		const created = await this.repo.createAccount({
			ownerUserId: userId,
			name: fallbackName,
			countryCode: 'AR',
			billingEmail
		});
		const freePlan = await this.resolveOrCreateFreePlan();
		const now = new Date();
		const sub = await this.repo.upsertSubscription({
			accountId: created.id,
			productId: freePlan.id,
			priceId: null,
			provider: 'manual',
			billingMode: 'prepaid',
			status: 'active',
			currentPeriodStart: now,
			currentPeriodEnd: null,
			gracePeriodEndsAt: null,
			lastCreditGrantAt: now
		});
		if (freePlan.features.monthlyAiCredits > 0) {
			await this.walletService.grantCredits({
				accountId: created.id,
				subscriptionId: sub.id,
				source: 'plan_cycle',
				totalCredits: freePlan.features.monthlyAiCredits,
				expiresAt: new Date(now.getTime() + 30 * DAY_MS),
				notes: 'Cuota inicial plan Free'
			});
		}
		return created;
	}

	async ensureBusinessLinkedToAccount(
		userId: string,
		businessId: string,
		businessName: string
	): Promise<SubscriptionAccount> {
		const account = await this.ensureAccountForUser(userId, businessName);
		await this.repo.linkBusinessToAccount(businessId, account.id);
		return account;
	}

	async resolveAccountForBusiness(businessId: string): Promise<SubscriptionAccount | null> {
		const existing = await this.repo.findAccountByBusinessId(businessId);
		if (existing) return existing;

		const biz = await this.businessRepo.findById(businessId);
		if (!biz) return null;
		return null;
	}

	async getEntitlementsForAccount(
		account: SubscriptionAccount,
		businessId?: string,
		now: Date = new Date()
	): Promise<EffectiveEntitlements> {
		const freePlan = await this.resolveOrCreateFreePlan();
		const sub = await this.repo.findSubscriptionByAccountId(account.id);
		const subProduct = sub ? await this.repo.findProductById(sub.productId) : null;
		const effectiveState = resolveEffectiveSubscriptionState(sub, now);

		const activePlan =
			sub && subProduct && (subProduct.isDefaultFree || effectiveState.isPaidAccessActive)
				? subProduct
				: freePlan;

		const features = mergePlanFeatures(activePlan.features, account.featureOverrides);

		await this.walletService.ensureActiveCycleGrant(
			account.id,
			sub,
			features.monthlyAiCredits,
			now
		);

		const [wallet, businessCount, teamMemberCount] = await Promise.all([
			this.walletService.getWalletSummary(account.id, now),
			this.repo.countBusinessesForAccount(account.id),
			businessId ? this.repo.countTeamMembersForBusiness(businessId) : Promise.resolve(0)
		]);

		return {
			account,
			subscription: sub,
			plan: activePlan,
			effectiveState,
			features,
			wallet,
			usage: {
				businessCount,
				teamMemberCount
			}
		};
	}

	async getEntitlementsForBusiness(
		businessId: string,
		now: Date = new Date()
	): Promise<EffectiveEntitlements | null> {
		const account = await this.resolveAccountForBusiness(businessId);
		if (!account) return null;
		return this.getEntitlementsForAccount(account, businessId, now);
	}

	async assertHasAiCredits(businessId: string): Promise<void> {
		const entitlements = await this.getEntitlementsForBusiness(businessId);
		if (!entitlements) return;
		if (entitlements.wallet.totalRemaining <= 0) {
			throw new InsufficientCreditsError(
				'Te quedaste sin créditos IA disponibles. Mejorá tu plan o comprá un pack extra en Configuración → Mi Plan.'
			);
		}
	}

	async assertFeature(businessId: string, featureKey: BooleanFeatureKey): Promise<void> {
		const entitlements = await this.getEntitlementsForBusiness(businessId);
		if (!entitlements) return;
		if (entitlements.features[featureKey]) return;

		const def = PLAN_FEATURE_DEFINITIONS.find((d) => d.key === featureKey);
		const label = def?.label ?? featureKey;
		throw new FeatureLockedError(
			`La función "${label}" no está incluida en tu plan ${entitlements.plan.name}. Mejora tu plan en Configuración → Mi Plan para habilitarla.`,
			featureKey,
			entitlements.plan.name
		);
	}

	async assertLimit(
		businessId: string,
		featureKey: LimitFeatureKey,
		currentCount: number
	): Promise<void> {
		const entitlements = await this.getEntitlementsForBusiness(businessId);
		if (!entitlements) return;
		const limit = entitlements.features[featureKey];
		if (limit === null) return;

		if (currentCount >= limit) {
			const def = PLAN_FEATURE_DEFINITIONS.find((d) => d.key === featureKey);
			const label = def?.label ?? featureKey;
			throw new FeatureLockedError(
				limit === 0
					? `Tu plan ${entitlements.plan.name} no incluye "${label}". Mejora tu plan en Configuración → Mi Plan para habilitarlo.`
					: `Tu plan ${entitlements.plan.name} permite hasta ${limit} en "${label}". Mejora tu plan en Configuración → Mi Plan para ampliar el límite.`,
				featureKey,
				entitlements.plan.name
			);
		}
	}

	async assertCanAddTeamMember(businessId: string): Promise<void> {
		const entitlements = await this.getEntitlementsForBusiness(businessId);
		if (!entitlements) return;
		const limit = entitlements.features.maxTeamMembers;
		if (limit === null) return;

		if (entitlements.usage.teamMemberCount >= limit) {
			throw new Error(
				`Tu plan ${entitlements.plan.name} permite hasta ${limit} miembros activos. Actualiza tu plan en Configuración → Mi Plan para sumar más.`
			);
		}
	}

	async assertCanCreateBusiness(userId: string): Promise<void> {
		const account = await this.repo.findAccountByOwnerUserId(userId);
		if (!account) return;
		const entitlements = await this.getEntitlementsForAccount(account);
		const limit = entitlements.features.maxBusinesses;
		if (limit === null) return;

		if (entitlements.usage.businessCount >= limit) {
			throw new Error(
				`Tu plan ${entitlements.plan.name} permite hasta ${limit} ${limit === 1 ? 'sucursal' : 'sucursales'}. Mejora tu plan en Configuración → Mi Plan para agregar más.`
			);
		}
	}
}
