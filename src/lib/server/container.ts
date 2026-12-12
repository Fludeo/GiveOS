import { getDb } from './db';
import { DrizzleItemRepository } from '#lib/features/items/infrastructure/drizzle-item.repository';
import { DrizzleStockLossRepository } from '#lib/features/items/infrastructure/drizzle-stock-loss.repository';
import { ItemService } from '#lib/features/items/application/item.service';
import { DrizzleRecipeRepository } from '#lib/features/recipes/infrastructure/drizzle-recipe.repository';
import { RecipeService } from '#lib/features/recipes/application/recipe.service';
import {
	BetterAuthRepository,
	createBetterAuthInstance,
	type BetterAuthInstance
} from '#lib/features/auth/infrastructure/better-auth.provider';
import { AuthService } from '#lib/features/auth/application/auth.service';
import { DrizzleBusinessRepository } from '#lib/features/businesses/infrastructure/drizzle-business.repository';
import { BusinessService } from '#lib/features/businesses/application/business.service';
import { DrizzleOrderRepository } from '#lib/features/orders/infrastructure/drizzle-order.repository';
import { OrderService } from '#lib/features/orders/application/order.service';
import { DrizzleDraftRepository } from '#lib/features/drafts/infrastructure/drizzle-draft.repository';
import { DraftService } from '#lib/features/drafts/application/draft.service';
import { AgentFlowService } from '#lib/features/ai/application/agent-flow.service';
import { WHATSAPP_PROVIDER } from '$app/env/private';
import { getWhatsAppSessionManager } from '#lib/features/integrations/whatsapp/application/whatsapp-session-manager';
import { getZernioWhatsAppAdapter } from '#lib/features/integrations/zernio/application/zernio-whatsapp.adapter';
import { getChatService } from '#lib/features/messaging/application/chat.service';
import { getWebChatAdapter } from '#lib/features/messaging/infrastructure/web-chat.adapter';

export type ActiveWhatsAppProvider = 'zernio' | 'baileys';

export function getActiveWhatsAppProvider(): ActiveWhatsAppProvider {
	const raw = (WHATSAPP_PROVIDER || process.env.WHATSAPP_PROVIDER || '').trim().toLowerCase();
	if (raw === 'baileys') return 'baileys';
	return 'zernio';
}

/**
 * Punto único de ensamblado de dependencias (Composición Hexagonal / Vertical Slice).
 * Mantiene singleton del pool de BD (PGlite) y de la instancia de BetterAuth
 * para evitar bloqueos de archivos WASM, mientras que los servicios se instancian
 * limpiamente para reflejar cualquier cambio en caliente (HMR).
 */
const globalForServices = globalThis as unknown as {
	_betterAuth?: BetterAuthInstance;
};

export function getServices() {
	const db = getDb();
	const itemRepository = new DrizzleItemRepository(db);
	const stockLossRepository = new DrizzleStockLossRepository(db);
	const recipeRepository = new DrizzleRecipeRepository(db);
	const businessRepository = new DrizzleBusinessRepository(db);
	const orderRepository = new DrizzleOrderRepository(db);
	const draftRepository = new DrizzleDraftRepository(db);

	if (!globalForServices._betterAuth) {
		globalForServices._betterAuth = createBetterAuthInstance(db);
	}
	const authRepository = new BetterAuthRepository(globalForServices._betterAuth);

	let itemService!: ItemService;
	const reconcileExpiredStock = (businessId: string, now?: Date) =>
		itemService.reconcileBusinessExpiredStock(businessId, now);

	const recipeService = new RecipeService(
		recipeRepository,
		itemRepository,
		stockLossRepository,
		businessRepository,
		reconcileExpiredStock
	);
	itemService = new ItemService(
		itemRepository,
		stockLossRepository,
		async (businessId, itemId) => {
			const tree = await recipeService.getRecipeTree(businessId, itemId);
			return tree?.estimatedUnitCost ?? 0;
		},
		businessRepository
	);
	const authService = new AuthService(authRepository);
	const businessService = new BusinessService(businessRepository);
	const orderService = new OrderService(
		orderRepository,
		itemRepository,
		recipeService,
		stockLossRepository,
		businessRepository,
		reconcileExpiredStock
	);
	const agentFlowService = new AgentFlowService();
	const draftService = new DraftService(
		draftRepository,
		itemService,
		recipeService,
		orderService,
		agentFlowService
	);
	const chatService = getChatService();
	const webChatAdapter = getWebChatAdapter();
	chatService.registerChannelAdapter(webChatAdapter);

	const whatsappProvider = getActiveWhatsAppProvider();
	const zernioWhatsAppAdapter = getZernioWhatsAppAdapter();

	// Solo inicializar Baileys si el proveedor activo es 'baileys' (evita reconexiones WebSocket innecesarias)
	const whatsAppSessionManager =
		whatsappProvider === 'baileys' ? getWhatsAppSessionManager() : null;

	if (whatsappProvider === 'zernio') {
		chatService.registerChannelAdapter(zernioWhatsAppAdapter);
	} else if (whatsAppSessionManager) {
		chatService.registerChannelAdapter(whatsAppSessionManager);
	}

	return {
		itemService,
		stockLossRepository,
		recipeService,
		authService,
		businessService,
		orderService,
		draftService,
		agentFlowService,
		whatsappProvider,
		zernioWhatsAppAdapter,
		whatsAppSessionManager,
		webChatAdapter,
		chatService,
		betterAuth: globalForServices._betterAuth
	};
}
