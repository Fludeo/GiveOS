import { and, eq, isNull } from 'drizzle-orm';
import type { AppDb } from '#lib/server/db';
import * as schema from '#lib/server/db/schema';
import { DAY_MS } from '../domain/subscription.entity';
import { DrizzleSubscriptionRepository } from './drizzle-subscription.repository';

interface SeedProductSpec {
	code: string;
	kind: 'plan' | 'credit_pack';
	name: string;
	description: string;
	sortOrder: number;
	isDefaultFree?: boolean;
	creditsAmount: number;
	referenceAmountUsdCents: number;
	features: {
		whatsappBot: boolean;
		assistantChat: boolean;
		customAgentFlows: boolean;
		mcpEnabled: boolean;
		audioTranscription: boolean;
		mediaHandling: boolean;
		monthlyAiCredits: number;
		maxBusinesses: number | null;
		maxTeamMembers: number | null;
		maxAgentFlows: number | null;
		maxMessagingChannels: number | null;
	};
	prices: Array<{
		countryCode: string;
		currency: string;
		provider: 'mercadopago' | 'stripe' | 'manual';
		billingMode: 'prepaid' | 'auto_renew' | 'one_time';
		durationDays: number | null;
		unitAmountCents: number;
	}>;
}

const DEFAULT_CATALOG_SEED: SeedProductSpec[] = [
	{
		code: 'free',
		kind: 'plan',
		name: 'Free',
		description: 'Para empezar a ordenar pedidos, stock y recetas.',
		sortOrder: 1,
		isDefaultFree: true,
		creditsAmount: 0,
		referenceAmountUsdCents: 0,
		features: {
			whatsappBot: false,
			assistantChat: true,
			customAgentFlows: false,
			mcpEnabled: false,
			audioTranscription: false,
			mediaHandling: false,
			monthlyAiCredits: 500,
			maxBusinesses: 1,
			maxTeamMembers: 2,
			maxAgentFlows: 1,
			maxMessagingChannels: 0
		},
		prices: []
	},
	{
		code: 'starter',
		kind: 'plan',
		name: 'Starter',
		description: 'Ideal para un local con Bot de WhatsApp y equipo.',
		sortOrder: 2,
		creditsAmount: 0,
		referenceAmountUsdCents: 1500,
		features: {
			whatsappBot: true,
			assistantChat: true,
			customAgentFlows: true,
			mcpEnabled: false,
			audioTranscription: true,
			mediaHandling: true,
			monthlyAiCredits: 5000,
			maxBusinesses: 1,
			maxTeamMembers: 5,
			maxAgentFlows: 3,
			maxMessagingChannels: 1
		},
		prices: [
			{
				countryCode: 'AR',
				currency: 'ARS',
				provider: 'mercadopago',
				billingMode: 'prepaid',
				durationDays: 30,
				unitAmountCents: 1800000
			},
			{
				countryCode: 'AR',
				currency: 'ARS',
				provider: 'mercadopago',
				billingMode: 'auto_renew',
				durationDays: 30,
				unitAmountCents: 1800000
			},
			{
				countryCode: 'AR',
				currency: 'ARS',
				provider: 'mercadopago',
				billingMode: 'prepaid',
				durationDays: 90,
				unitAmountCents: 4860000
			},
			{
				countryCode: 'AR',
				currency: 'ARS',
				provider: 'mercadopago',
				billingMode: 'auto_renew',
				durationDays: 90,
				unitAmountCents: 4860000
			},
			{
				countryCode: 'AR',
				currency: 'ARS',
				provider: 'mercadopago',
				billingMode: 'prepaid',
				durationDays: 365,
				unitAmountCents: 17280000
			},
			{
				countryCode: 'AR',
				currency: 'ARS',
				provider: 'mercadopago',
				billingMode: 'auto_renew',
				durationDays: 365,
				unitAmountCents: 17280000
			},
			{
				countryCode: 'DEFAULT',
				currency: 'USD',
				provider: 'stripe',
				billingMode: 'prepaid',
				durationDays: 30,
				unitAmountCents: 1500
			}
		]
	},
	{
		code: 'pro',
		kind: 'plan',
		name: 'Pro',
		description: 'Multi-sucursal, mayor cuota de IA e integración MCP.',
		sortOrder: 3,
		creditsAmount: 0,
		referenceAmountUsdCents: 3500,
		features: {
			whatsappBot: true,
			assistantChat: true,
			customAgentFlows: true,
			mcpEnabled: true,
			audioTranscription: true,
			mediaHandling: true,
			monthlyAiCredits: 15000,
			maxBusinesses: 3,
			maxTeamMembers: 15,
			maxAgentFlows: 15,
			maxMessagingChannels: 3
		},
		prices: [
			{
				countryCode: 'AR',
				currency: 'ARS',
				provider: 'mercadopago',
				billingMode: 'prepaid',
				durationDays: 30,
				unitAmountCents: 3900000
			},
			{
				countryCode: 'AR',
				currency: 'ARS',
				provider: 'mercadopago',
				billingMode: 'auto_renew',
				durationDays: 30,
				unitAmountCents: 3900000
			},
			{
				countryCode: 'AR',
				currency: 'ARS',
				provider: 'mercadopago',
				billingMode: 'prepaid',
				durationDays: 90,
				unitAmountCents: 10530000
			},
			{
				countryCode: 'AR',
				currency: 'ARS',
				provider: 'mercadopago',
				billingMode: 'auto_renew',
				durationDays: 90,
				unitAmountCents: 10530000
			},
			{
				countryCode: 'AR',
				currency: 'ARS',
				provider: 'mercadopago',
				billingMode: 'prepaid',
				durationDays: 365,
				unitAmountCents: 37440000
			},
			{
				countryCode: 'AR',
				currency: 'ARS',
				provider: 'mercadopago',
				billingMode: 'auto_renew',
				durationDays: 365,
				unitAmountCents: 37440000
			},
			{
				countryCode: 'DEFAULT',
				currency: 'USD',
				provider: 'stripe',
				billingMode: 'prepaid',
				durationDays: 30,
				unitAmountCents: 3500
			}
		]
	},
	{
		code: 'pack_5k_ai',
		kind: 'credit_pack',
		name: 'Pack +5.000 Créditos IA',
		description: 'Créditos extra que no vencen al cambiar de mes.',
		sortOrder: 10,
		creditsAmount: 5000,
		referenceAmountUsdCents: 600,
		features: {
			whatsappBot: false,
			assistantChat: false,
			customAgentFlows: false,
			mcpEnabled: false,
			audioTranscription: false,
			mediaHandling: false,
			monthlyAiCredits: 0,
			maxBusinesses: null,
			maxTeamMembers: null,
			maxAgentFlows: null,
			maxMessagingChannels: null
		},
		prices: [
			{
				countryCode: 'AR',
				currency: 'ARS',
				provider: 'mercadopago',
				billingMode: 'one_time',
				durationDays: null,
				unitAmountCents: 750000
			},
			{
				countryCode: 'DEFAULT',
				currency: 'USD',
				provider: 'stripe',
				billingMode: 'one_time',
				durationDays: null,
				unitAmountCents: 600
			}
		]
	},
	{
		code: 'pack_20k_ai',
		kind: 'credit_pack',
		name: 'Pack +20.000 Créditos IA',
		description: 'Bolsa grande de créditos extra sin vencimiento mensual.',
		sortOrder: 11,
		creditsAmount: 20000,
		referenceAmountUsdCents: 2000,
		features: {
			whatsappBot: false,
			assistantChat: false,
			customAgentFlows: false,
			mcpEnabled: false,
			audioTranscription: false,
			mediaHandling: false,
			monthlyAiCredits: 0,
			maxBusinesses: null,
			maxTeamMembers: null,
			maxAgentFlows: null,
			maxMessagingChannels: null
		},
		prices: [
			{
				countryCode: 'AR',
				currency: 'ARS',
				provider: 'mercadopago',
				billingMode: 'one_time',
				durationDays: null,
				unitAmountCents: 2400000
			},
			{
				countryCode: 'DEFAULT',
				currency: 'USD',
				provider: 'stripe',
				billingMode: 'one_time',
				durationDays: null,
				unitAmountCents: 2000
			}
		]
	}
];

export async function ensureDefaultSubscriptionCatalogAndAccounts(db: AppDb): Promise<void> {
	const repo = new DrizzleSubscriptionRepository(db);
	const allExistingPrices = await repo.listPrices();

	for (const spec of DEFAULT_CATALOG_SEED) {
		let product = await repo.findProductByCode(spec.code);
		if (!product) {
			product = await repo.saveProduct({
				code: spec.code,
				kind: spec.kind,
				name: spec.name,
				description: spec.description,
				isActive: true,
				isDefaultFree: Boolean(spec.isDefaultFree),
				sortOrder: spec.sortOrder,
				features: spec.features,
				creditsAmount: spec.creditsAmount,
				referenceAmountUsdCents: spec.referenceAmountUsdCents
			});
		}

		for (const priceSpec of spec.prices) {
			const exists = allExistingPrices.some(
				(p) =>
					p.productId === product!.id &&
					p.countryCode.toUpperCase() === priceSpec.countryCode.toUpperCase() &&
					p.currency.toUpperCase() === priceSpec.currency.toUpperCase() &&
					p.provider === priceSpec.provider &&
					p.billingMode === priceSpec.billingMode &&
					p.durationDays === priceSpec.durationDays
			);
			if (!exists) {
				await repo.createPriceVersion({
					productId: product.id,
					...priceSpec
				});
			}
		}
	}

	const freePlan = await repo.findDefaultFreePlan();
	if (!freePlan) return;

	// Backfill idempotente para negocios que aún no tienen subscription_account_id
	const unlinkedBusinesses = await db
		.select({
			id: schema.businesses.id,
			name: schema.businesses.name
		})
		.from(schema.businesses)
		.where(isNull(schema.businesses.subscriptionAccountId));

	for (const biz of unlinkedBusinesses) {
		const [ownerRow] = await db
			.select({
				userId: schema.user.id,
				name: schema.user.name,
				email: schema.user.email
			})
			.from(schema.userBusinesses)
			.innerJoin(schema.user, eq(schema.userBusinesses.userId, schema.user.id))
			.where(
				and(
					eq(schema.userBusinesses.businessId, biz.id),
					eq(schema.userBusinesses.role, 'owner')
				)
			)
			.limit(1);

		if (!ownerRow) continue;

		let account = await repo.findAccountByOwnerUserId(ownerRow.userId);
		if (!account) {
			account = await repo.createAccount({
				ownerUserId: ownerRow.userId,
				name: biz.name || ownerRow.name || 'Cuenta GiveOS',
				countryCode: 'AR',
				billingEmail: ownerRow.email
			});
		}

		await repo.linkBusinessToAccount(biz.id, account.id);

		let sub = await repo.findSubscriptionByAccountId(account.id);
		const now = new Date();
		if (!sub) {
			sub = await repo.upsertSubscription({
				accountId: account.id,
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
		}

		const grants = await repo.listCreditGrantsByAccountId(account.id);
		if (grants.length === 0 && freePlan.features.monthlyAiCredits > 0) {
			await repo.createCreditGrant({
				accountId: account.id,
				subscriptionId: sub.id,
				source: 'plan_cycle',
				totalCredits: freePlan.features.monthlyAiCredits,
				expiresAt: new Date(now.getTime() + 30 * DAY_MS),
				notes: 'Cuota inicial plan Free'
			});
		}
	}
}
