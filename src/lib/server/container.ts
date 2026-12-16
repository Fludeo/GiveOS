import { dev } from '$app/env';
import { WHATSAPP_PROVIDER } from '$app/env/private';
import { getDb, runInTransaction, type AppDb } from './db';
import {
	createDomainEventBus,
	lazy,
	type DomainEventBus,
	type Lazy,
	type TransactionRunner
} from '#lib/shared/kernel';
import { DrizzleItemRepository } from '#lib/features/items/infrastructure/drizzle-item.repository';
import { DrizzleStockLossRepository } from '#lib/features/items/infrastructure/drizzle-stock-loss.repository';
import type { IItemRepository } from '#lib/features/items/domain/item.repository';
import type { IStockLossRepository } from '#lib/features/items/domain/stock-loss.repository';
import { ItemService, type ReconcileExpiredStockFn } from '#lib/features/items/application/item.service';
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
import { DrizzleOrderRepository } from '#lib/features/orders/infrastructure/drizzle-order.repository';
import type { IOrderRepository } from '#lib/features/orders/domain/order.repository';
import { OrderService } from '#lib/features/orders/application/order.service';
import { DrizzleDraftRepository } from '#lib/features/drafts/infrastructure/drizzle-draft.repository';
import type { IDraftRepository } from '#lib/features/drafts/domain/draft.repository';
import { DraftService } from '#lib/features/drafts/application/draft.service';
import { AgentFlowService } from '#lib/features/ai/application/agent-flow.service';
import {
	getWhatsAppSessionManager,
	type WhatsAppSessionManager
} from '#lib/features/integrations/whatsapp/application/whatsapp-session-manager';
import {
	getZernioWhatsAppAdapter,
	type ZernioWhatsAppAdapter
} from '#lib/features/integrations/zernio/application/zernio-whatsapp.adapter';
import { getChatService, type ChatService } from '#lib/features/messaging/application/chat.service';
import {
	getWebChatAdapter,
	type WebChatAdapter
} from '#lib/features/messaging/infrastructure/web-chat.adapter';
import {
	getPushNotificationService,
	type PushNotificationService
} from '#lib/features/notifications/application/push-notification.service';

export type ActiveWhatsAppProvider = 'zernio' | 'baileys';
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

export function getActiveWhatsAppProvider(): ActiveWhatsAppProvider {
	const raw = (WHATSAPP_PROVIDER || process.env.WHATSAPP_PROVIDER || '').trim().toLowerCase();
	if (raw === 'baileys') return 'baileys';
	return 'zernio';
}

export interface AppContainerOverrides {
	db?: AppDb;
	transactionRunner?: TransactionRunner;
	eventBus?: DomainEventBus;
	pushNotificationService?: Pick<PushNotificationService, 'notifyUnconfirmedOrder'>;
	betterAuth?: BetterAuthInstance;
	authRepository?: IAuthRepository;
	itemRepository?: IItemRepository;
	stockLossRepository?: IStockLossRepository;
	recipeRepository?: IRecipeRepository;
	businessRepository?: IBusinessRepository;
	orderRepository?: IOrderRepository;
	draftRepository?: IDraftRepository;
	agentFlowService?: AgentFlowService;
	whatsappProvider?: ActiveWhatsAppProvider;
	webChatAdapter?: WebChatAdapter;
	zernioWhatsAppAdapter?: ZernioWhatsAppAdapter;
	whatsAppSessionManager?: WhatsAppSessionManager | null;
	chatService?: ChatService;
}

/**
 * Mantiene singleton del pool de BD (PGlite) y de la instancia de BetterAuth
 * para evitar bloqueos de archivos WASM, mientras que los servicios se instancian
 * de forma perezosa (lazy) en cada acceso para reflejar cambios en caliente (HMR)
 * y evitar instanciar módulos no utilizados en la petición actual.
 */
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
	const pushNotificationService = lazy(
		'pushNotificationService',
		() => overrides.pushNotificationService ?? getPushNotificationService()
	);
	const eventBus = lazy<DomainEventBus>('eventBus', () => {
		if (overrides.eventBus) return overrides.eventBus;
		const bus = createDomainEventBus();
		bus.on('order.unconfirmed_created', (payload) =>
			pushNotificationService().notifyUnconfirmedOrder(payload)
		);
		return bus;
	});

	const betterAuth = lazy('betterAuth', () => {
		if (overrides.betterAuth) return overrides.betterAuth;
		if (!globalForServices._betterAuth) {
			globalForServices._betterAuth = createBetterAuthInstance(db());
		}
		return globalForServices._betterAuth;
	});

	const authRepository = lazy<IAuthRepository>(
		'authRepository',
		() => overrides.authRepository ?? new BetterAuthRepository(betterAuth())
	);
	const authService = lazy('authService', () => new AuthService(authRepository()));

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
	const businessRepository = lazy<IBusinessRepository>(
		'businessRepository',
		() => overrides.businessRepository ?? new DrizzleBusinessRepository(db())
	);
	const orderRepository = lazy<IOrderRepository>(
		'orderRepository',
		() => overrides.orderRepository ?? new DrizzleOrderRepository(db())
	);
	const draftRepository = lazy<IDraftRepository>(
		'draftRepository',
		() => overrides.draftRepository ?? new DrizzleDraftRepository(db())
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
				reconcileExpiredStock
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
				businessRepository()
			)
	);

	const businessService = lazy('businessService', () => new BusinessService(businessRepository()));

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
					eventBus: eventBus()
				}
			)
	);

	const agentFlowService = lazy(
		'agentFlowService',
		() => overrides.agentFlowService ?? new AgentFlowService()
	);

	const draftService = lazy(
		'draftService',
		() =>
			new DraftService(
				draftRepository(),
				itemService(),
				recipeService(),
				orderService(),
				agentFlowService()
			)
	);

	const whatsappProvider = lazy<ActiveWhatsAppProvider>(
		'whatsappProvider',
		() => overrides.whatsappProvider ?? getActiveWhatsAppProvider()
	);
	const webChatAdapter = lazy(
		'webChatAdapter',
		() => overrides.webChatAdapter ?? getWebChatAdapter()
	);
	const zernioWhatsAppAdapter = lazy(
		'zernioWhatsAppAdapter',
		() => overrides.zernioWhatsAppAdapter ?? getZernioWhatsAppAdapter()
	);
	const whatsAppSessionManager = lazy(
		'whatsAppSessionManager',
		() =>
			overrides.whatsAppSessionManager !== undefined
				? overrides.whatsAppSessionManager
				: whatsappProvider() === 'baileys'
					? getWhatsAppSessionManager()
					: null
	);
	const chatService = lazy('chatService', () => {
		if (overrides.chatService) return overrides.chatService;
		const svc = getChatService();
		svc.registerChannelAdapter(webChatAdapter());
		if (whatsappProvider() === 'zernio') {
			svc.registerChannelAdapter(zernioWhatsAppAdapter());
		} else {
			const manager = whatsAppSessionManager();
			if (manager) {
				svc.registerChannelAdapter(manager);
			}
		}
		return svc;
	});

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
		get orderService() {
			return orderService();
		},
		get draftService() {
			return draftService();
		},
		get agentFlowService() {
			return agentFlowService();
		},
		get whatsappProvider() {
			return whatsappProvider();
		},
		get zernioWhatsAppAdapter() {
			return zernioWhatsAppAdapter();
		},
		get whatsAppSessionManager() {
			return whatsAppSessionManager();
		},
		get webChatAdapter() {
			return webChatAdapter();
		},
		get chatService() {
			return chatService();
		},
		get betterAuth() {
			return betterAuth();
		},
		get eventBus() {
			return eventBus();
		},
		get transactionRunner() {
			return transactionRunner();
		},
		get pushNotificationService() {
			return pushNotificationService();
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
