import { redirect } from '@sveltejs/kit';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import type { Actions, PageServerLoad } from './$types';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';
import { getServices } from '#lib/server/container';
import { ENABLE_CHAT_TEST } from '$app/env/private';
import { getDefaultAiProviderType } from '#lib/features/ai/application/ai-provider-factory';
import { isZernioConfigured } from '#lib/features/integrations/zernio/infrastructure/zernio-client';
import { DEFAULT_BOT_CONFIG, type BotSettingsConfig } from '#lib/features/ai/domain/bot-config.entity';
import { getEffectiveNotificationTopics } from '#lib/features/notifications/domain/notification-topic.entity';
import {
	getEffectiveDeliveryMethods,
	getEffectivePaymentMethods
} from '#lib/features/businesses/domain/commerce-methods.entity';
import { getBusinessMcpKeyStatus } from '#lib/features/mcp/application/mcp-tenant-auth';
import { canAccessSection } from '#lib/features/businesses/domain/permissions';
import type {
	EffectiveEntitlements,
	SubscriptionPayment
} from '#lib/features/subscriptions/domain/subscription.entity';
import type { CatalogProductWithPrices } from '#lib/features/subscriptions/application/subscription-catalog.service';
import { updateBusinessSchema } from '#lib/schemas/business.schema';
import * as settingsActions from './_actions';

export const load: PageServerLoad = async ({ url, locals }) => {
	if (!locals.user) {
		throw redirect(302, '/login');
	}

	const requestedBusinessId = url.searchParams.get('business');
	if (url.searchParams.get('tab') === 'costs') {
		const target = requestedBusinessId
			? `/inventory/costs?business=${encodeURIComponent(requestedBusinessId)}`
			: '/inventory/costs';
		throw redirect(302, target);
	}
	const { businessesForShell, activeMembership, activeBusiness } = await resolveBusinessOrRedirect(
		locals.user.id,
		requestedBusinessId,
		{ requiredSection: 'settings', isStaffAccount: locals.user.isStaffAccount }
	);

	const {
		zernioWhatsAppAdapter,
		orderService,
		entitlementService,
		subscriptionCatalogService,
		subscriptionRepository
	} = getServices();
	const initialWhatsAppSession = await zernioWhatsAppAdapter.getSessionInfoAsync(activeBusiness.id);

	const [allProducts, mcpKeyStatus] = await Promise.all([
		orderService.listSalesProducts(activeBusiness.id),
		getBusinessMcpKeyStatus(activeBusiness.id)
	]);

	const canBilling = canAccessSection(activeMembership, 'billing');
	let entitlements: EffectiveEntitlements | null = null;
	let catalog: CatalogProductWithPrices[] = [];
	let payments: SubscriptionPayment[] = [];
	let paymentReturnStatus: 'success' | 'pending' | 'failure' | null = null;

	if (canBilling) {
		await entitlementService.ensureBusinessLinkedToAccount(
			locals.user.id,
			activeBusiness.id,
			activeBusiness.name
		);
		entitlements = await entitlementService.getEntitlementsForBusiness(activeBusiness.id);
		const countryCode = entitlements?.account.countryCode ?? 'AR';
		[catalog, payments] = await Promise.all([
			subscriptionCatalogService.listCatalogForCountry(countryCode),
			entitlements
				? subscriptionRepository.listPaymentsByAccountId(entitlements.account.id, 25)
				: Promise.resolve([])
		]);
		const rawReturnStatus = url.searchParams.get('payment');
		paymentReturnStatus =
			rawReturnStatus === 'success' ||
			rawReturnStatus === 'pending' ||
			rawReturnStatus === 'failure'
				? rawReturnStatus
				: null;
	}

	const botCatalogProducts = allProducts
		.filter((p) => p.isActive)
		.map((p) => ({
			id: p.id,
			code: p.code,
			name: p.name,
			salePrice: p.salePrice
		}));

	const savedBot = activeBusiness.settings?.integrations?.bot || {};
	const botSettings: BotSettingsConfig = {
		...DEFAULT_BOT_CONFIG,
		...savedBot
	};

	const form = await superValidate(
		{
			businessId: activeBusiness.id,
			name: activeBusiness.name,
			slug: activeBusiness.slug ?? '',
			description: activeBusiness.description ?? '',
			whatsapp: activeBusiness.whatsapp ?? '',
			openingHours: activeBusiness.openingHours ?? ''
		},
		zod4(updateBusinessSchema)
	);

	return {
		user: locals.user,
		activeBusiness,
		activeRole: activeMembership.role,
		canBilling,
		entitlements,
		catalog,
		payments,
		paymentReturnStatus,
		mcpKeyStatus,
		businesses: businessesForShell,
		initialWhatsAppSession,
		zernioConfigured: isZernioConfigured(),
		allowSandbox:
			process.env.NODE_ENV !== 'production' ||
			(ENABLE_CHAT_TEST || process.env.ENABLE_CHAT_TEST) === 'true',
		isLocalDev: process.env.NODE_ENV !== 'production',
		defaultAiProvider: getDefaultAiProviderType(),
		botCatalogProducts,
		botSettings,
		notificationTopics: getEffectiveNotificationTopics(activeBusiness.settings),
		deliveryMethods: getEffectiveDeliveryMethods(activeBusiness.settings),
		paymentMethods: getEffectivePaymentMethods(activeBusiness.settings),
		form
	};
};

export const actions: Actions = {
	...settingsActions
};
