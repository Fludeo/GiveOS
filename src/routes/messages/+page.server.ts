import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';
import { canAccessSection } from '#lib/features/businesses/domain/permissions';
import { getServices } from '#lib/server/container';
import {
	getPublishedFlowView,
	resolveDefaultFlow,
	resolveManualTransitionsForState
} from '#lib/features/ai/domain/agent-flow.entity';
import { getDb } from '#lib/server/db/index';
import { orders, orderItems, chatSessions } from '#lib/server/db/schema';
import { eq, and, desc, isNotNull } from 'drizzle-orm';
import { DEFAULT_BOT_CONFIG, type BotSettingsConfig } from '#lib/features/ai/domain/bot-config.entity';
import { getEffectiveNotificationTopics } from '#lib/features/notifications/domain/notification-topic.entity';
import { getEcommerceBotService } from '#lib/features/ai/application/ecommerce-bot.service';

export const load: PageServerLoad = async ({ url, locals }) => {
	if (!locals.user) {
		throw redirect(302, '/login');
	}

	const requestedBusinessId = url.searchParams.get('business');
	const { businessesForShell, activeMembership, activeBusiness } = await resolveBusinessOrRedirect(
		locals.user.id,
		requestedBusinessId,
		{ requiredSection: 'messages', isStaffAccount: locals.user.isStaffAccount }
	);
	const canManageIntegrations = canAccessSection(activeMembership, 'integrations');

	const {
		zernioWhatsAppAdapter,
		chatService,
		orderService,
		agentFlowService,
		customerService
	} = getServices();
	const initialWhatsAppSession = await zernioWhatsAppAdapter.getSessionInfoAsync(activeBusiness.id);

	// Determinar si el negocio tiene credenciales guardadas en DB o configuración activa
	const hasConfiguredSession = !!(
		initialWhatsAppSession.phone ||
		activeBusiness.settings?.integrations?.whatsapp?.phone ||
		activeBusiness.settings?.integrations?.whatsapp?.zernioAccountId ||
		activeBusiness.settings?.integrations?.whatsapp?.status === 'connected'
	);

	// Cargar historial de mensajes persistidos desde PostgreSQL (agnóstico al canal)
	const dbMessages = await chatService.getConversationsWithMessages(activeBusiness.id);
	if (dbMessages.length > 0) {
		initialWhatsAppSession.messages = dbMessages;
	}

	// Cargar TODOS los pedidos asociados a chats (en cualquier estado: unconfirmed, pending, completed, cancelled)
	const db = getDb();
	const rawChatOrders = await db.query.orders.findMany({
		where: and(eq(orders.businessId, activeBusiness.id), isNotNull(orders.transactionId)),
		orderBy: [desc(orders.createdAt)],
		limit: 200
	});

	const chatOrders = await Promise.all(
		rawChatOrders.map(async (ord) => {
			const items = await db.query.orderItems.findMany({
				where: eq(orderItems.orderId, ord.id)
			});
			return {
				...ord,
				items
			};
		})
	);

	const unconfirmedOrders = chatOrders.filter((ord: any) => ord.status === 'unconfirmed');

	// Configuración del bot
	const savedBot = activeBusiness.settings?.integrations?.bot || {};
	const botSettings: BotSettingsConfig = {
		...DEFAULT_BOT_CONFIG,
		...savedBot
	};

	// Cargar drafts de pedidos activos, sesiones con bot pausado y catálogo activo para edición de drafts
	const botService = getEcommerceBotService();
	const [activeOrderDrafts, pausedSessions, allCatalogProducts, sessionFlowStates, allAgentFlows, alertSessions, rawCustomers] =
		await Promise.all([
			botService.listActiveOrderDrafts(activeBusiness.id),
			chatService.getPausedSessions(activeBusiness.id),
			orderService.listSalesProducts(activeBusiness.id),
			agentFlowService.listSessionFlowStates(activeBusiness.id),
			agentFlowService.listFlows(activeBusiness.id),
			db.query.chatSessions.findMany({
				where: and(
					eq(chatSessions.businessId, activeBusiness.id),
					isNotNull(chatSessions.lastAlertTopicId)
				),
				columns: {
					customerPhone: true,
					lastAlertTopicId: true,
					lastAlertAt: true,
					lastAlertAcknowledgedAt: true
				}
			}),
			customerService.listCustomers(activeBusiness.id)
		]);

	const publishedActiveFlows = allAgentFlows
		.map((f) => getPublishedFlowView(f))
		.filter((f) => f.isActive && f.states.some((s) => s.enabled));
	const defaultPublishedFlow = resolveDefaultFlow(publishedActiveFlows);
	const defaultEnabledStates = defaultPublishedFlow
		? defaultPublishedFlow.states.filter((s) => s.enabled)
		: [];
	const defaultInitialState = defaultPublishedFlow
		? (defaultEnabledStates.find((s) => s.id === defaultPublishedFlow.initialStateId) ??
			defaultEnabledStates[0] ??
			null)
		: null;
	const defaultFlowInitialState =
		defaultPublishedFlow && defaultInitialState
			? {
					flowId: defaultPublishedFlow.id,
					flowName: defaultPublishedFlow.name,
					stateId: defaultInitialState.id,
					stateName: defaultInitialState.name,
					manualTransitions: resolveManualTransitionsForState(
						defaultPublishedFlow,
						defaultInitialState,
						publishedActiveFlows
					)
				}
			: null;

	const sessionAlerts = alertSessions
		.filter((s) => Boolean(s.lastAlertTopicId))
		.map((s) => ({
			phone: s.customerPhone,
			topicId: s.lastAlertTopicId!,
			alertAt: s.lastAlertAt ? s.lastAlertAt.toISOString() : null,
			acknowledgedAt: s.lastAlertAcknowledgedAt ? s.lastAlertAcknowledgedAt.toISOString() : null
		}));

	const catalogProducts = allCatalogProducts
		.filter((p) => p.isActive)
		.map((p) => ({
			id: p.id,
			code: p.code,
			name: p.name,
			salePrice: p.salePrice
		}));

	const customers = rawCustomers.map((c) => ({
		id: c.id,
		code: c.code,
		name: c.name,
		phone: c.phone,
		phoneNormalized: c.phoneNormalized
	}));

	return {
		user: locals.user,
		activeBusiness,
		businesses: businessesForShell,
		canManageIntegrations,
		initialWhatsAppSession,
		hasConfiguredSession,
		unconfirmedOrders,
		chatOrders,
		activeOrderDrafts,
		pausedSessions,
		sessionFlowStates,
		defaultFlowInitialState,
		sessionAlerts,
		customers,
		notificationTopics: getEffectiveNotificationTopics(activeBusiness.settings),
		catalogProducts,
		initialChatParam: url.searchParams.get('chat') || '',
		botSettings
	};
};
