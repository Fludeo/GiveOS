import { dev } from '$app/env';
import { getDb, runInTransaction, type AppDb } from './db';
import {
	createDomainEventBus,
	JOB_QUEUES,
	lazy,
	type DomainEventBus,
	type IJobQueue,
	type Lazy,
	type TransactionRunner
} from '#lib/shared/kernel';
import { getServerJobQueue } from './pg-boss-job-queue';
import { DrizzleItemRepository } from '#lib/features/items/infrastructure/drizzle-item.repository';
import { DrizzleStockLossRepository } from '#lib/features/items/infrastructure/drizzle-stock-loss.repository';
import type { IItemRepository } from '#lib/features/items/domain/item.repository';
import type { IStockLossRepository } from '#lib/features/items/domain/stock-loss.repository';
import {
	defaultExpiryCache,
	type IStockExpiryCache
} from '#lib/features/items/domain/stock-expiry-cache.port';
import {
	ItemService,
	type ReconcileExpiredStockFn
} from '#lib/features/items/application/item.service';
import { DrizzleRecipeRepository } from '#lib/features/recipes/infrastructure/drizzle-recipe.repository';
import type { IRecipeRepository } from '#lib/features/recipes/domain/recipe.repository';
import { RecipeService } from '#lib/features/recipes/application/recipe.service';
import {
	BetterAuthRepository,
	createBetterAuthInstance,
	type BetterAuthInstance
} from '#lib/features/auth/infrastructure/better-auth.provider';
import type { IAuthRepository } from '#lib/features/auth/domain/auth.repository';
import { AuthService } from '#lib/features/auth/application/auth.service';
import { DrizzleBusinessRepository } from '#lib/features/businesses/infrastructure/drizzle-business.repository';
import type { IBusinessRepository } from '#lib/features/businesses/domain/business.repository';
import { BusinessService } from '#lib/features/businesses/application/business.service';
import { DrizzleTeamMemberRepository } from '#lib/features/businesses/infrastructure/drizzle-team-member.repository';
import type { ITeamMemberRepository } from '#lib/features/businesses/domain/team-member.repository';
import { TeamMemberService } from '#lib/features/businesses/application/team-member.service';
import { hashPassword } from 'better-auth/crypto';
import { isSuperAdminEmail } from './superadmin';
import { DrizzleOrderRepository } from '#lib/features/orders/infrastructure/drizzle-order.repository';
import type { IOrderRepository } from '#lib/features/orders/domain/order.repository';
import { DrizzleCustomerRepository } from '#lib/features/customers/infrastructure/drizzle-customer.repository';
import type { ICustomerRepository } from '#lib/features/customers/domain/customer.repository';
import { CustomerService } from '#lib/features/customers/application/customer.service';
import { SalesCatalogService } from '#lib/features/orders/application/sales-catalog.service';
import { OrderForecastService } from '#lib/features/orders/application/order-forecast.service';
import { OrderService } from '#lib/features/orders/application/order.service';
import { DrizzleProductionOrderRepository } from '#lib/features/production/infrastructure/drizzle-production-order.repository';
import type { IProductionOrderRepository } from '#lib/features/production/domain/production-order.repository';
import { ProductionOrderService } from '#lib/features/production/application/production-order.service';
import { DrizzleDraftRepository } from '#lib/features/drafts/infrastructure/drizzle-draft.repository';
import type { IDraftRepository } from '#lib/features/drafts/domain/draft.repository';
import { DraftService } from '#lib/features/drafts/application/draft.service';
import type { IAgentFlowRepository } from '#lib/features/ai/domain/agent-flow.repository';
import { DrizzleAgentFlowRepository } from '#lib/features/ai/infrastructure/drizzle-agent-flow.repository';
import { AgentFlowService } from '#lib/features/ai/application/agent-flow.service';
import type { IAiUsageRepository } from '#lib/features/ai/domain/ai-usage.repository';
import { DrizzleAiUsageRepository } from '#lib/features/ai/infrastructure/drizzle-ai-usage.repository';
import {
	createAiCreditsService,
	type AiCreditsService
} from '#lib/features/ai/application/ai-credits.service';
import { EcommerceBotService } from '#lib/features/ai/application/ecommerce-bot.service';
import { McpRegistryService } from '#lib/features/mcp/application/mcp-registry.service';
import { AssistantChatService } from '#lib/features/mcp/application/assistant-chat.service';
import {
	getZernioWhatsAppAdapter,
	type ZernioWhatsAppAdapter
} from '#lib/features/integrations/zernio/application/zernio-whatsapp.adapter';
import {
	getChatService,
	type ChatService
} from '#lib/features/messaging/application/chat.service';
import type { IChatEventRepository } from '#lib/features/messaging/domain/chat-event.repository';
import { DrizzleChatEventRepository } from '#lib/features/messaging/infrastructure/drizzle-chat-event.repository';
import {
	getWebChatAdapter,
	type WebChatAdapter
} from '#lib/features/messaging/infrastructure/web-chat.adapter';
import { getPushNotificationService } from '#lib/features/notifications/application/push-notification.service';
import type { INotificationPort } from '#lib/features/notifications/domain/push-notification.port';
import type { ISubscriptionRepository } from '#lib/features/subscriptions/domain/subscription.repository';
import type { IPaymentGateway } from '#lib/features/subscriptions/domain/payment-gateway.port';
import type { PaymentProvider } from '#lib/features/subscriptions/domain/subscription.entity';
import { DrizzleSubscriptionRepository } from '#lib/features/subscriptions/infrastructure/drizzle-subscription.repository';
import { ManualPaymentGateway } from '#lib/features/subscriptions/infrastructure/manual-payment.gateway';
import { MercadoPagoPaymentGateway } from '#lib/features/subscriptions/infrastructure/mercadopago-payment.gateway';
import { SubscriptionCatalogService } from '#lib/features/subscriptions/application/subscription-catalog.service';
import { CreditWalletService } from '#lib/features/subscriptions/application/credit-wallet.service';
import { EntitlementService } from '#lib/features/subscriptions/application/entitlement.service';
import { SubscriptionCheckoutService } from '#lib/features/subscriptions/application/subscription-checkout.service';

export type AppEnvironment = 'development' | 'staging' | 'production';

/**
 * Detecta el entorno actual usando `dev` de SvelteKit y las variables inyectadas por Coolify
 * (`NODE_ENV` o `COOLIFY_BRANCH`). En builds compilados (`!dev`), distingue `staging` vs `production`.
 */
export function getAppEnvironment(): AppEnvironment {
	if (dev) return 'development';
	const nodeEnv = (process.env.NODE_ENV || '').trim().toLowerCase();
	const branch = (process.env.COOLIFY_BRANCH || '').trim().toLowerCase();
	if (nodeEnv === 'staging' || branch === 'staging') return 'staging';
	return 'production';
}

export interface AppContainerOverrides {
	db?: AppDb;
	transactionRunner?: TransactionRunner;
	eventBus?: DomainEventBus;
	jobQueue?: IJobQueue;
	expiryCache?: IStockExpiryCache;
	pushNotificationService?: Partial<INotificationPort>;
	betterAuth?: BetterAuthInstance;
	authRepository?: IAuthRepository;
	itemRepository?: IItemRepository;
	stockLossRepository?: IStockLossRepository;
	recipeRepository?: IRecipeRepository;
	businessRepository?: IBusinessRepository;
	teamMemberRepository?: ITeamMemberRepository;
	customerRepository?: ICustomerRepository;
	orderRepository?: IOrderRepository;
	productionOrderRepository?: IProductionOrderRepository;
	draftRepository?: IDraftRepository;
	agentFlowRepository?: IAgentFlowRepository;
	aiUsageRepository?: IAiUsageRepository;
	agentFlowService?: AgentFlowService;
	subscriptionRepository?: ISubscriptionRepository;
	chatEventRepository?: IChatEventRepository;
	webChatAdapter?: WebChatAdapter;
	zernioWhatsAppAdapter?: ZernioWhatsAppAdapter;
	chatService?: ChatService;
}

const globalForServices = globalThis as unknown as {
	_betterAuth?: BetterAuthInstance;
};

/**
 * Composition Root funcional sin librerías externas de DI.
 * Cada dependencia se resuelve bajo demanda con `lazy()` y detección de ciclos.
 * Permite pasar `overrides` parciales en tests unitarios sin tocar DB ni red.
 */
export function createAppContainer(overrides: AppContainerOverrides = {}) {
	const db = lazy('db', () => overrides.db ?? getDb());
	const transactionRunner = lazy<TransactionRunner>(
		'transactionRunner',
		() => overrides.transactionRunner ?? runInTransaction
	);
	const expiryCache = lazy<IStockExpiryCache>(
		'expiryCache',
		() => overrides.expiryCache ?? defaultExpiryCache
	);
	const jobQueue = lazy<IJobQueue>('jobQueue', () => overrides.jobQueue ?? getServerJobQueue());
	const pushNotificationService = lazy<INotificationPort>('pushNotificationService', () => {
		if (overrides.pushNotificationService) {
			return {
				notifyCustomTopic:
					overrides.pushNotificationService.notifyCustomTopic ?? (async () => {})
			};
		}
		return getPushNotificationService();
	});
	const eventBus = lazy<DomainEventBus>('eventBus', () => {
		if (overrides.eventBus) return overrides.eventBus;
		const bus = createDomainEventBus();
		bus.on('messaging.custom_notification', async (payload) => {
			if (!overrides.pushNotificationService && jobQueue().isStarted()) {
				await jobQueue().enqueue(
					JOB_QUEUES.NOTIFICATIONS_WEB_PUSH,
					{ kind: 'custom_notification', payload },
					{
						groupId: payload.businessId,
						priority: payload.priority === 'high' ? 9 : 6,
						retryLimit: 3,
						retryDelaySeconds: 5,
						retryBackoff: true
					}
				);
				return;
			}
			await pushNotificationService().notifyCustomTopic(payload);
		});
		return bus;
	});

	const betterAuth = lazy('betterAuth', () => {
		if (overrides.betterAuth) return overrides.betterAuth;
		if (!globalForServices._betterAuth) {
			globalForServices._betterAuth = createBetterAuthInstance(db());
		}
		return globalForServices._betterAuth;
	});

	const businessRepository = lazy<IBusinessRepository>(
		'businessRepository',
		() => overrides.businessRepository ?? new DrizzleBusinessRepository(db())
	);
	const teamMemberRepository = lazy<ITeamMemberRepository>(
		'teamMemberRepository',
		() => overrides.teamMemberRepository ?? new DrizzleTeamMemberRepository(db())
	);
	const subscriptionRepository = lazy<ISubscriptionRepository>(
		'subscriptionRepository',
		() => overrides.subscriptionRepository ?? new DrizzleSubscriptionRepository(db())
	);
	const manualPaymentGateway = lazy(
		'manualPaymentGateway',
		() => new ManualPaymentGateway()
	);
	const mercadoPagoGateway = lazy('mercadoPagoGateway', () => {
		const token = process.env.MERCADOPAGO_ACCESS_TOKEN?.trim();
		const testPayerEmail = process.env.MERCADOPAGO_TEST_PAYER_EMAIL?.trim() || undefined;
		return token ? new MercadoPagoPaymentGateway({ accessToken: token, testPayerEmail }) : null;
	});
	const subscriptionCatalogService = lazy(
		'subscriptionCatalogService',
		() => new SubscriptionCatalogService(subscriptionRepository(), transactionRunner())
	);
	const creditWalletService = lazy(
		'creditWalletService',
		() => new CreditWalletService(subscriptionRepository(), transactionRunner())
	);
	const entitlementService = lazy(
		'entitlementService',
		() =>
			new EntitlementService(
				subscriptionRepository(),
				businessRepository(),
				creditWalletService()
			)
	);
	const subscriptionCheckoutService = lazy(
		'subscriptionCheckoutService',
		() => {
			const gateways = new Map<PaymentProvider, IPaymentGateway>([
				['manual', manualPaymentGateway()]
			]);
			const mp = mercadoPagoGateway();
			if (mp) {
				gateways.set('mercadopago', mp);
			}
			return new SubscriptionCheckoutService(
				subscriptionRepository(),
				businessRepository(),
				creditWalletService(),
				gateways,
				transactionRunner()
			);
		}
	);
	const authRepository = lazy<IAuthRepository>(
		'authRepository',
		() => overrides.authRepository ?? new BetterAuthRepository(betterAuth())
	);
	const authService = lazy(
		'authService',
		() =>
			new AuthService(authRepository(), {
				findStaffLoginTarget: (businessSlug, username) =>
					teamMemberRepository().findStaffLoginTarget(businessSlug, username),
				isReservedEmail: (email) => isSuperAdminEmail(email)
			})
	);

	const itemRepository = lazy<IItemRepository>(
		'itemRepository',
		() => overrides.itemRepository ?? new DrizzleItemRepository(db())
	);
	const stockLossRepository = lazy<IStockLossRepository>(
		'stockLossRepository',
		() => overrides.stockLossRepository ?? new DrizzleStockLossRepository(db())
	);
	const recipeRepository = lazy<IRecipeRepository>(
		'recipeRepository',
		() => overrides.recipeRepository ?? new DrizzleRecipeRepository(db())
	);
	const customerRepository = lazy<ICustomerRepository>(
		'customerRepository',
		() => overrides.customerRepository ?? new DrizzleCustomerRepository(db())
	);
	const orderRepository = lazy<IOrderRepository>(
		'orderRepository',
		() => overrides.orderRepository ?? new DrizzleOrderRepository(db())
	);
	const productionOrderRepository = lazy<IProductionOrderRepository>(
		'productionOrderRepository',
		() => overrides.productionOrderRepository ?? new DrizzleProductionOrderRepository(db())
	);
	const draftRepository = lazy<IDraftRepository>(
		'draftRepository',
		() => overrides.draftRepository ?? new DrizzleDraftRepository(db())
	);
	const agentFlowRepository = lazy<IAgentFlowRepository>(
		'agentFlowRepository',
		() => overrides.agentFlowRepository ?? new DrizzleAgentFlowRepository(() => db())
	);
	const aiUsageRepository = lazy<IAiUsageRepository>(
		'aiUsageRepository',
		() => overrides.aiUsageRepository ?? new DrizzleAiUsageRepository(() => db())
	);
	const chatEventRepository = lazy<IChatEventRepository>(
		'chatEventRepository',
		() => overrides.chatEventRepository ?? new DrizzleChatEventRepository(db())
	);

	let itemService!: Lazy<ItemService>;
	const reconcileExpiredStock: ReconcileExpiredStockFn = (businessId, now) =>
		itemService().reconcileBusinessExpiredStock(businessId, now);

	const recipeService: Lazy<RecipeService> = lazy(
		'recipeService',
		() =>
			new RecipeService(
				recipeRepository(),
				itemRepository(),
				stockLossRepository(),
				businessRepository(),
				reconcileExpiredStock,
				{
					runInTransaction: transactionRunner(),
					invalidateExpiryCache: (businessId) => expiryCache().invalidate(businessId)
				}
			)
	);

	itemService = lazy(
		'itemService',
		() =>
			new ItemService(
				itemRepository(),
				stockLossRepository(),
				async (businessId, itemId) => {
					const tree = await recipeService().getRecipeTree(businessId, itemId);
					return tree?.estimatedUnitCost ?? 0;
				},
				businessRepository(),
				{
					runInTransaction: transactionRunner(),
					expiryCache: expiryCache(),
					findRecipeLinesByBusiness: (businessId) =>
						recipeRepository().findAllLinesByBusiness(businessId)
				}
			)
	);

	const businessService = lazy(
		'businessService',
		() =>
			new BusinessService(businessRepository(), {
				assertCanCreateBusiness: (userId) => entitlementService().assertCanCreateBusiness(userId),
				ensureBusinessLinkedToAccount: async (userId, businessId, businessName) => {
					await entitlementService().ensureBusinessLinkedToAccount(
						userId,
						businessId,
						businessName
					);
				}
			})
	);
	const teamMemberService = lazy(
		'teamMemberService',
		() =>
			new TeamMemberService(teamMemberRepository(), businessRepository(), {
				runInTransaction: transactionRunner(),
				hashPassword,
				assertCanAddTeamMember: (businessId) =>
					entitlementService().assertCanAddTeamMember(businessId)
			})
	);
	const customerService = lazy('customerService', () => new CustomerService(customerRepository()));

	const salesCatalogService = lazy(
		'salesCatalogService',
		() => new SalesCatalogService(orderRepository(), itemRepository(), recipeService())
	);

	const productionOrderService = lazy(
		'productionOrderService',
		() =>
			new ProductionOrderService(
				productionOrderRepository(),
				itemRepository(),
				recipeRepository(),
				orderRepository(),
				salesCatalogService(),
				stockLossRepository(),
				businessRepository(),
				{
					runInTransaction: transactionRunner(),
					invalidateExpiryCache: (businessId) => expiryCache().invalidate(businessId)
				}
			)
	);

	const orderForecastService = lazy(
		'orderForecastService',
		() =>
			new OrderForecastService(
				orderRepository(),
				itemRepository(),
				recipeService(),
				salesCatalogService(),
				businessRepository()
			)
	);

	const orderService = lazy(
		'orderService',
		() =>
			new OrderService(
				orderRepository(),
				itemRepository(),
				recipeService(),
				stockLossRepository(),
				businessRepository(),
				reconcileExpiredStock,
				{
					runInTransaction: transactionRunner(),
					eventBus: eventBus(),
					invalidateExpiryCache: (businessId) => expiryCache().invalidate(businessId),
					salesCatalogService: salesCatalogService(),
					orderForecastService: orderForecastService(),
					customerService: customerService()
				}
			)
	);

	const agentFlowService = lazy(
		'agentFlowService',
		() =>
			overrides.agentFlowService ??
			new AgentFlowService(agentFlowRepository(), (businessId, currentCount) =>
				entitlementService().assertLimit(businessId, 'maxAgentFlows', currentCount)
			)
	);

	const aiCreditsService = lazy<AiCreditsService>('aiCreditsService', () =>
		createAiCreditsService(aiUsageRepository(), {
			onCreditsRecorded: async (businessId, creditsUsed) => {
				const account = await entitlementService().resolveAccountForBusiness(businessId);
				if (account) {
					await creditWalletService().consumeCreditsForAccount(account.id, creditsUsed);
				}
			},
			getWalletForBusiness: async (businessId) => {
				const entitlements = await entitlementService().getEntitlementsForBusiness(businessId);
				if (!entitlements) return null;
				return {
					planName: entitlements.plan.name,
					planCode: entitlements.plan.code,
					planCycleRemaining: entitlements.wallet.planCycleRemaining,
					planCycleTotal: entitlements.wallet.planCycleTotal,
					packRemaining: entitlements.wallet.packRemaining,
					packTotal: entitlements.wallet.packTotal,
					totalRemaining: entitlements.wallet.totalRemaining,
					nextExpirationAt: entitlements.wallet.nextExpirationAt
				};
			}
		})
	);

	const draftService = lazy(
		'draftService',
		() =>
			new DraftService(
				draftRepository(),
				itemService(),
				recipeService(),
				orderService(),
				agentFlowService(),
				customerService()
			)
	);

	const webChatAdapter = lazy(
		'webChatAdapter',
		() => overrides.webChatAdapter ?? getWebChatAdapter()
	);
	const zernioWhatsAppAdapter = lazy('zernioWhatsAppAdapter', () => {
		const adapter = overrides.zernioWhatsAppAdapter ?? getZernioWhatsAppAdapter();
		if (!overrides.zernioWhatsAppAdapter) {
			adapter.configureJobQueue(jobQueue());
		}
		return adapter;
	});

	let chatService!: Lazy<ChatService>;
	const ecommerceBotService: Lazy<EcommerceBotService> = lazy(
		'ecommerceBotService',
		() =>
			new EcommerceBotService({
				getDb: () => db(),
				getAgentFlowService: () => agentFlowService(),
				getDraftService: () => draftService(),
				getOrderService: () => orderService(),
				getCustomerService: () => customerService(),
				getChatService: () => chatService(),
				getEntitlementService: () => entitlementService(),
				eventBus: eventBus(),
				recordAiUsage: (usage) => aiCreditsService().recordAiUsage(usage)
			})
	);

	chatService = lazy('chatService', () => {
		if (overrides.chatService) return overrides.chatService;
		const svc = getChatService();
		svc.configureDependencies({
			eventBus: eventBus(),
			getBotProcessor: () => ecommerceBotService(),
			jobQueue: jobQueue(),
			chatEventRepository: chatEventRepository(),
			getDraftService: () => draftService(),
			getOrderService: () => orderService(),
			getCustomerService: () => customerService()
		});
		svc.registerChannelAdapter(webChatAdapter());
		svc.registerChannelAdapter(zernioWhatsAppAdapter());
		return svc;
	});

	const mcpRegistry = lazy('mcpRegistry', () => new McpRegistryService());
	const assistantChatService = lazy(
		'assistantChatService',
		() =>
			new AssistantChatService({
				mcpRegistry: mcpRegistry(),
				draftService: draftService(),
				businessRepo: businessRepository(),
				recordAiUsage: (usage) => aiCreditsService().recordAiUsage(usage)
			})
	);

	return {
		get itemService() {
			return itemService();
		},
		get stockLossRepository() {
			return stockLossRepository();
		},
		get recipeService() {
			return recipeService();
		},
		get authService() {
			return authService();
		},
		get businessService() {
			return businessService();
		},
		get teamMemberService() {
			return teamMemberService();
		},
		get customerService() {
			return customerService();
		},
		get salesCatalogService() {
			return salesCatalogService();
		},
		get orderForecastService() {
			return orderForecastService();
		},
		get orderService() {
			return orderService();
		},
		get productionOrderRepository() {
			return productionOrderRepository();
		},
		get productionOrderService() {
			return productionOrderService();
		},
		get draftService() {
			return draftService();
		},
		get agentFlowRepository() {
			return agentFlowRepository();
		},
		get agentFlowService() {
			return agentFlowService();
		},
		get aiUsageRepository() {
			return aiUsageRepository();
		},
		get aiCreditsService() {
			return aiCreditsService();
		},
		get ecommerceBotService() {
			return ecommerceBotService();
		},
		get mcpRegistry() {
			return mcpRegistry();
		},
		get assistantChatService() {
			return assistantChatService();
		},
		get zernioWhatsAppAdapter() {
			return zernioWhatsAppAdapter();
		},
		get webChatAdapter() {
			return webChatAdapter();
		},
		get chatService() {
			return chatService();
		},
		get chatEventRepository() {
			return chatEventRepository();
		},
		get betterAuth() {
			return betterAuth();
		},
		get eventBus() {
			return eventBus();
		},
		get jobQueue() {
			return jobQueue();
		},
		get transactionRunner() {
			return transactionRunner();
		},
		get expiryCache() {
			return expiryCache();
		},
		get pushNotificationService() {
			return pushNotificationService();
		},
		get subscriptionRepository() {
			return subscriptionRepository();
		},
		get subscriptionCatalogService() {
			return subscriptionCatalogService();
		},
		get creditWalletService() {
			return creditWalletService();
		},
		get entitlementService() {
			return entitlementService();
		},
		get subscriptionCheckoutService() {
			return subscriptionCheckoutService();
		},
		get mercadoPagoGateway() {
			return mercadoPagoGateway();
		}
	};
}

export type AppContainer = ReturnType<typeof createAppContainer>;

let singletonContainer: AppContainer | null = null;

export function resetServicesSingleton(): void {
	singletonContainer = null;
}

/**
 * En staging/producción (`!dev`) reutiliza una única instancia singleton lazy en todo el proceso.
 * En desarrollo local (`dev`) crea un contenedor lazy fresco por acceso para preservar HMR.
 */
export function getServices(): AppContainer {
	if (dev) {
		return createAppContainer();
	}
	if (!singletonContainer) {
		singletonContainer = createAppContainer();
	}
	return singletonContainer;
}
