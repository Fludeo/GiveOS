import { eq } from 'drizzle-orm';
import { getServices } from '#lib/server/container';
import { getDb, type AppDb } from '#lib/server/db/index';
import { businesses } from '#lib/server/db/schema';
import type { DomainEventBus } from '#lib/shared/kernel';
import { DEFAULT_BUSINESS_TIMEZONE } from '#lib/shared/kernel';
import { getChatService, type ChatService } from '#lib/features/messaging/application/chat.service';
import type {
	ChatOrderDraftItem,
	ChatOrderDraftSummary,
	MessagingChannelId
} from '#lib/features/messaging/domain/chat.entity';
import type { DraftService } from '#lib/features/drafts/application/draft.service';
import type { OrderService } from '#lib/features/orders/application/order.service';
import type { CustomerService } from '#lib/features/customers/application/customer.service';
import type { EntitlementService } from '#lib/features/subscriptions/application/entitlement.service';
import { getAiProvider, type AiProviderType } from './ai-provider-factory';
import { recordAiUsage, type RecordAiUsageInput } from './ai-credits.service';
import type { AgentFlowService } from './agent-flow.service';
import { getBotAiTools, getBotToolDefinition } from '../domain/bot-tool-registry';
import type { AiMessage, AiTool } from '../domain/ai-provider.interface';
import type { BotSettingsConfig, BotToneLevel } from '../domain/bot-config.entity';
import {
	buildBotSystemPrompt,
	buildBusinessContextBlock,
	DEFAULT_BOT_CONFIG,
	DEFAULT_BOT_PROMPT,
	GLOBAL_BOT_SYSTEM_PROMPT
} from '../domain/bot-config.entity';
import { normalizeBotMarkdown } from '../domain/bot-message-formatter';
import {
	isPromptExtractionAttempt,
	getSafeGuardRefusal,
	sanitizeBotOutput,
	stripLeakedInternalContext
} from '../domain/prompt-guard.utils';
import { getEffectiveNotificationTopics } from '#lib/features/notifications/domain/notification-topic.entity';
import {
	getEnabledDeliveryMethods,
	getEnabledPaymentMethods
} from '#lib/features/businesses/domain/commerce-methods.entity';
import type { AgentFlowState, ChatAgentFlowState } from '../domain/agent-flow.entity';
import {
	buildBotDraftSummaryFromRecord,
	discardBotOrderDraft,
	finalizeBotDraftOnPaymentProof,
	getBotDraftSessionId,
	getFreshActiveBotDraft,
	listActiveBotOrderDrafts,
	updateBotOrderDraft,
	type BotDraftHelperDeps
} from './bot-order-drafts.helper';
import {
	buildFlowStatePromptBlock,
	buildStableBotTools,
	evaluateDeterministicFlowTurn,
	resolveBotFlowForTurn
} from './bot-flow-runtime';
import { sliceHistoryByBlocks } from '../domain/prompt-cache.utils';
import { executeBotToolCall } from './bot-tool-executor';
import { interpolateLifecycleTemplate } from './state-lifecycle-runner';

export { DEFAULT_BOT_PROMPT, buildBotSystemPrompt, DEFAULT_BOT_CONFIG };
export { isPromptExtractionAttempt, getSafeGuardRefusal, sanitizeBotOutput };
export type { BotSettingsConfig };
export { getHumanDelaySeconds, getHumanDelayMs, waitHumanDelay } from '../domain/human-delay.utils';

export interface BotProcessInput {
	businessId: string;
	channel?: MessagingChannelId;
	customerPhone: string;
	customerName?: string;
	messageText: string;
	chatHistory: Array<{ role: 'user' | 'assistant'; text: string; timestamp?: number | string | Date }>;
	customSystemPrompt?: string;
	aiProvider?: AiProviderType;
	incomingMedia?: {
		imageCount: number;
		audioCount: number;
		videoCount?: number;
	};
	triggerMessageId?: string | null;
	sandbox?: {
		flowState?: ChatAgentFlowState | null;
		draft?: ChatOrderDraftSummary | null;
		initialFlowId?: string | null;
		flowOverride?: {
			id: string;
			name?: string;
			initialStateId?: string;
			states?: AgentFlowState[];
		};
	};
}

export interface BotProcessUsage {
	inputTokens: number;
	uncachedInputTokens: number;
	cachedTokens: number;
	outputTokens: number;
	totalTokens: number;
}

export interface BotProcessFlowTrace {
	flowId: string;
	flowName: string;
	stateId: string;
	stateName: string;
	variables: Record<string, string>;
	lifecycleLogs?: string[];
	transitionedTo?: {
		flowId: string;
		flowName: string;
		stateId: string;
		stateName: string;
	};
}

export interface BotProcessOutput {
	replyText: string;
	provider?: string;
	model?: string;
	usage?: BotProcessUsage;
	flowTrace?: BotProcessFlowTrace;
	sandboxFlowState?: ChatAgentFlowState | null;
	sandboxDraft?: ChatOrderDraftSummary | null;
	toolExecuted?: string;
	toolArgs?: any;
	toolResult?: any;
	orderCreated?: {
		orderId: string;
		orderNumber: string;
		totalAmount: number;
		status?: string;
		paidAmount?: number;
		alreadyBroadcasted?: boolean;
	};
}

export interface EcommerceBotServiceDeps {
	getDb?: () => AppDb;
	getAgentFlowService?: () => AgentFlowService;
	getDraftService?: () => DraftService;
	getOrderService?: () => OrderService;
	getCustomerService?: () => CustomerService;
	getChatService?: () => ChatService;
	getEntitlementService?: () => Pick<EntitlementService, 'getEntitlementsForBusiness'>;
	eventBus?: DomainEventBus;
	recordAiUsage?: (input: RecordAiUsageInput) => Promise<void>;
}

/** TTL (1h por defecto, configurable vía env para subir en prod) para el caché del system prompt global del Bot en Gemini. */
const BOT_CACHE_TTL_SECONDS = Number(process.env.BOT_CACHE_TTL_SECONDS) || 3600;

export class EcommerceBotService {
	private readonly tools: AiTool[] = getBotAiTools();

	constructor(private readonly deps?: EcommerceBotServiceDeps) {}

	private getDbInstance(): AppDb {
		return this.deps?.getDb ? this.deps.getDb() : getDb();
	}

	private getAgentFlowServiceInstance(): AgentFlowService {
		return this.deps?.getAgentFlowService
			? this.deps.getAgentFlowService()
			: getServices().agentFlowService;
	}

	private getDraftServiceInstance(): DraftService {
		return this.deps?.getDraftService ? this.deps.getDraftService() : getServices().draftService;
	}

	private getOrderServiceInstance(): OrderService {
		return this.deps?.getOrderService ? this.deps.getOrderService() : getServices().orderService;
	}

	private getCustomerServiceInstance(): CustomerService {
		return this.deps?.getCustomerService
			? this.deps.getCustomerService()
			: getServices().customerService;
	}

	private getChatServiceInstance(): ChatService {
		return this.deps?.getChatService ? this.deps.getChatService() : getChatService();
	}

	private getDraftDeps(): BotDraftHelperDeps {
		return {
			getDb: () => this.getDbInstance(),
			getDraftService: () => this.getDraftServiceInstance(),
			getOrderService: () => this.getOrderServiceInstance(),
			getCustomerService: () => this.getCustomerServiceInstance(),
			getChatService: () => this.getChatServiceInstance()
		};
	}

	buildDraftSummaryFromRecord(
		draft: {
			id: string;
			sessionId?: string | null;
			payload: { entries: Array<{ entityType: string; data: Record<string, any> }> };
			updatedAt: Date;
		},
		fallbackChannel: MessagingChannelId = 'whatsapp',
		fallbackPhone = ''
	): ChatOrderDraftSummary | null {
		return buildBotDraftSummaryFromRecord(draft, fallbackChannel, fallbackPhone);
	}

	async listActiveOrderDrafts(businessId: string): Promise<ChatOrderDraftSummary[]> {
		return listActiveBotOrderDrafts({ getDb: () => this.getDbInstance() }, businessId);
	}

	async updateOrderDraft(params: {
		businessId: string;
		draftId?: string | null;
		channel?: MessagingChannelId;
		customerPhone: string;
		customerName?: string;
		deliveryDate?: string;
		notes?: string;
		items?: ChatOrderDraftItem[];
	}): Promise<ChatOrderDraftSummary> {
		return updateBotOrderDraft(this.getDraftDeps(), params);
	}

	async discardOrderDraft(params: {
		businessId: string;
		draftId?: string | null;
		channel?: MessagingChannelId;
		customerPhone: string;
		actor?: { type?: 'customer' | 'bot' | 'user' | 'system'; userId?: string | null; name?: string | null };
		reason?: string;
		triggerMessageId?: string | null;
	}): Promise<void> {
		return discardBotOrderDraft(this.getDraftDeps(), params);
	}

	async finalizeDraftOnPaymentProof(params: {
		businessId: string;
		channel?: MessagingChannelId;
		customerPhone: string;
		customerName?: string;
		paymentNotes?: string;
		orderStatus?: 'pending' | 'unconfirmed';
		paidAmount?: number;
		actor?: { type?: 'customer' | 'bot' | 'user' | 'system'; userId?: string | null; name?: string | null };
		triggerMessageId?: string | null;
		broadcastOrder?: boolean;
	}): Promise<{
		orderCreated?: BotProcessOutput['orderCreated'];
		replyText: string;
		fromDraft: boolean;
	}> {
		return finalizeBotDraftOnPaymentProof(this.getDraftDeps(), params);
	}

	async processMessage(input: BotProcessInput): Promise<BotProcessOutput> {
		const db = this.getDbInstance();
		const activeChannel = input.channel || 'whatsapp';
		const channelLabel = activeChannel.toUpperCase();

		// 1. Obtener datos del negocio y configuración para contextualizar al modelo
		const business = await db.query.businesses.findFirst({
			where: eq(businesses.id, input.businessId)
		});

		const botConfig = business?.settings?.integrations?.bot;
		const toneLevel: BotToneLevel =
			botConfig?.toneLevel === 1 ||
			botConfig?.toneLevel === 2 ||
			botConfig?.toneLevel === 3 ||
			botConfig?.toneLevel === 4
				? botConfig.toneLevel
				: 2;
		const useEmojis = botConfig?.useEmojis === true;
		const temperature = toneLevel >= 3 ? 0.0 : 0.05;
		const maxOutputTokens = 600;
		const topP = 0.8;

		const isLocalDev = process.env.NODE_ENV !== 'production';
		const resolvedProviderOverride: AiProviderType | undefined = isLocalDev
			? input.aiProvider || botConfig?.aiProvider
			: undefined;
		const aiProvider = getAiProvider(resolvedProviderOverride);

		const businessName = business?.name || 'nuestro negocio';
		const currency = business?.settings?.currencySymbol || '$';

		// Guardia de seguridad: nunca revelar el system prompt ante intentos de extracción
		if (isPromptExtractionAttempt(input.messageText)) {
			console.warn(
				`[EcommerceBotService] Intento de extracción de System Prompt bloqueado para ${input.customerPhone}`
			);
			return {
				replyText: normalizeBotMarkdown(getSafeGuardRefusal(businessName), { useEmojis })
			};
		}

		const isSandbox = Boolean(input.sandbox);
		let currentSandboxFlowState: ChatAgentFlowState | null = input.sandbox?.flowState ?? null;
		let currentSandboxDraft: ChatOrderDraftSummary | null = input.sandbox?.draft ?? null;

		const paymentInstructions = botConfig?.paymentInstructions?.trim() || '';
		const customRules = botConfig?.customRules?.trim() || '';
		const aiNotificationTopics = getEffectiveNotificationTopics(business?.settings).filter(
			(t) => t.enabled && t.allowAiTrigger
		);
		const systemPrompt = input.customSystemPrompt?.trim() || GLOBAL_BOT_SYSTEM_PROMPT;
		const businessContextBlock = buildBusinessContextBlock({
			name: businessName,
			description: business?.description,
			openingHours: business?.openingHours,
			currencySymbol: currency,
			paymentInstructions,
			deliveryMethods: getEnabledDeliveryMethods(business?.settings),
			paymentMethods: getEnabledPaymentMethods(business?.settings),
			toneLevel,
			useEmojis,
			customRules,
			aiNotificationTopics
		});

		const tz = business?.settings?.timezone || DEFAULT_BUSINESS_TIMEZONE;
		const now = new Date();
		const humanNow = new Intl.DateTimeFormat('es-AR', {
			timeZone: tz,
			weekday: 'long',
			year: 'numeric',
			month: 'long',
			day: 'numeric',
			hour: '2-digit',
			minute: '2-digit',
			hour12: false
		}).format(now);
		const isoToday = new Intl.DateTimeFormat('en-CA', {
			timeZone: tz,
			year: 'numeric',
			month: '2-digit',
			day: '2-digit'
		}).format(now);

		const catalogMode = botConfig?.catalogMode || 'all';
		const allowedProductIds =
			catalogMode === 'selected' && Array.isArray(botConfig?.allowedProductIds)
				? new Set<string>(botConfig.allowedProductIds.map((id: unknown) => String(id)))
				: null;

		const sessionIdForDraft = getBotDraftSessionId(activeChannel, input.customerPhone);
		const agentFlowService = this.getAgentFlowServiceInstance();
		const chatService = this.getChatServiceInstance();
		const draftService = this.getDraftServiceInstance();
		const orderService = this.getOrderServiceInstance();
		const customerService = this.getCustomerServiceInstance();

		// 2. Resolver flujo activo y motor determinista pre-LLM (0 tokens)
		const flowSetup = await resolveBotFlowForTurn({
			businessId: input.businessId,
			businessSettings: business?.settings,
			activeChannel,
			customerPhone: input.customerPhone,
			customerName: input.customerName,
			triggerMessageId: input.triggerMessageId,
			now,
			isSandbox,
			sandboxFlowState: currentSandboxFlowState,
			sandboxFlowOverride: input.sandbox?.flowOverride,
			sandboxInitialFlowId: input.sandbox?.initialFlowId,
			agentFlowService,
			chatService,
			draftService,
			orderService,
			customerService,
			db,
			eventBus: this.deps?.eventBus
		});

		const allFlows = flowSetup.allFlows;
		let resolvedFlow = flowSetup.resolvedFlow;
		const sessionChatId = flowSetup.sessionChatId;
		currentSandboxFlowState = flowSetup.sandboxFlowState;
		let turnLifecycleLogs: string[] = [...flowSetup.lifecycleLogs];
		let deterministicOrderCreated: BotProcessOutput['orderCreated'] = undefined;

		if (resolvedFlow) {
			// Guard de adjuntos permitidos por estado (0 tokens si el estado bloquea imágenes, audios o videos)
			const imgCount = input.incomingMedia?.imageCount ?? 0;
			const audCount = input.incomingMedia?.audioCount ?? 0;
			const vidCount = input.incomingMedia?.videoCount ?? 0;
			if (imgCount > 0 && resolvedFlow.state.allowImages === false) {
				return {
					replyText:
						'En este paso no puedo recibir imágenes. Por favor escribinos tu consulta por texto.',
					usage: {
						inputTokens: 0,
						uncachedInputTokens: 0,
						cachedTokens: 0,
						outputTokens: 0,
						totalTokens: 0
					},
					flowTrace: {
						flowId: resolvedFlow.flow.id,
						flowName: resolvedFlow.flow.name,
						stateId: resolvedFlow.state.id,
						stateName: resolvedFlow.state.name,
						variables: resolvedFlow.variables
					},
					...(isSandbox ? { sandboxFlowState: currentSandboxFlowState } : {})
				};
			}
			if (audCount > 0 && resolvedFlow.state.allowAudio === false) {
				return {
					replyText:
						'En este paso no puedo recibir audios. Por favor escribinos tu consulta por texto.',
					usage: {
						inputTokens: 0,
						uncachedInputTokens: 0,
						cachedTokens: 0,
						outputTokens: 0,
						totalTokens: 0
					},
					flowTrace: {
						flowId: resolvedFlow.flow.id,
						flowName: resolvedFlow.flow.name,
						stateId: resolvedFlow.state.id,
						stateName: resolvedFlow.state.name,
						variables: resolvedFlow.variables
					},
					...(isSandbox ? { sandboxFlowState: currentSandboxFlowState } : {})
				};
			}
			if (vidCount > 0 && resolvedFlow.state.allowVideo === false) {
				return {
					replyText:
						'En este paso no puedo recibir videos. Por favor escribinos tu consulta por texto.',
					usage: {
						inputTokens: 0,
						uncachedInputTokens: 0,
						cachedTokens: 0,
						outputTokens: 0,
						totalTokens: 0
					},
					flowTrace: {
						flowId: resolvedFlow.flow.id,
						flowName: resolvedFlow.flow.name,
						stateId: resolvedFlow.state.id,
						stateName: resolvedFlow.state.name,
						variables: resolvedFlow.variables
					},
					...(isSandbox ? { sandboxFlowState: currentSandboxFlowState } : {})
				};
			}

			const detOutcome = await evaluateDeterministicFlowTurn({
				businessId: input.businessId,
				businessSettings: business?.settings,
				activeChannel,
				customerPhone: input.customerPhone,
				customerName: input.customerName,
				messageText: input.messageText,
				triggerMessageId: input.triggerMessageId,
				incomingMedia: input.incomingMedia,
				now,
				isSandbox,
				sessionChatId,
				allFlows,
				resolvedFlow,
				sandboxFlowState: currentSandboxFlowState,
				agentFlowService,
				chatService,
				draftService,
				orderService,
				customerService,
				db,
				eventBus: this.deps?.eventBus,
				initialLifecycleLogs: turnLifecycleLogs
			});
			resolvedFlow = detOutcome.resolvedFlow;
			currentSandboxFlowState = detOutcome.sandboxFlowState;
			turnLifecycleLogs = detOutcome.lifecycleLogs;
			if (detOutcome.orderCreated) deterministicOrderCreated = detOutcome.orderCreated;

			if (detOutcome.shortCircuitReply) {
				return {
					replyText: detOutcome.shortCircuitReply.replyText,
					usage: {
						inputTokens: 0,
						uncachedInputTokens: 0,
						cachedTokens: 0,
						outputTokens: 0,
						totalTokens: 0
					},
					flowTrace: detOutcome.shortCircuitReply.flowTrace,
					...(deterministicOrderCreated ? { orderCreated: deterministicOrderCreated } : {}),
					...(isSandbox ? { sandboxFlowState: currentSandboxFlowState } : {})
				};
			}
		}

		// Bloqueo de créditos IA: solo después de resolver transiciones deterministas / estados estáticos (0 tokens)
		if (resolvedProviderOverride !== 'ollama' && this.deps?.getEntitlementService) {
			const ent = await this.deps
				.getEntitlementService()
				.getEntitlementsForBusiness(input.businessId);
			if (ent && ent.wallet.totalRemaining <= 0) {
				if (isSandbox) {
					return {
						replyText:
							'⚠️ Sin créditos IA disponibles. Mejorá tu plan o comprá un pack extra en Configuración → Mi Plan.'
					};
				}
				console.warn(
					`[EcommerceBotService] Créditos IA agotados para business=${input.businessId}; omitiendo llamada al modelo.`
				);
				return { replyText: '' };
			}
		}

		const canCheckStaleDraft =
			!isSandbox &&
			(!resolvedFlow || (resolvedFlow.state.allowedTools ?? []).includes('upsert_order_draft'));
		const freshDraftInfo = canCheckStaleDraft
			? await getFreshActiveBotDraft({ getDb: () => db }, input.businessId, sessionIdForDraft)
			: { draft: null, isStale: false, ageHours: 0 };
		let staleDraftHint = '';
		if (freshDraftInfo.draft && freshDraftInfo.isStale) {
			const summary = buildBotDraftSummaryFromRecord(
				freshDraftInfo.draft,
				activeChannel,
				input.customerPhone
			);
			if (summary && summary.items.length > 0) {
				const itemsDesc = summary.items.map((i) => `${i.quantity}x ${i.productName}`).join(', ');
				staleDraftHint = `\n[Nota interna: el cliente tiene un borrador abierto hace ${freshDraftInfo.ageHours}h con: ${itemsDesc}. Pregúntale amablemente si desea continuar con ese pedido o armar uno nuevo.]`;
			}
		}

		const stableTools = buildStableBotTools(this.tools);
		const flowStateBlock = resolvedFlow ? buildFlowStatePromptBlock(resolvedFlow, allFlows) : '';

		const formatHistoryTimestamp = (ts?: number | string | Date): string => {
			if (ts === undefined || ts === null) return '';
			const date =
				ts instanceof Date
					? ts
					: typeof ts === 'number'
						? new Date(ts < 1e12 ? ts * 1000 : ts)
						: new Date(ts);
			if (Number.isNaN(date.getTime())) return '';
			const formatted = new Intl.DateTimeFormat('es-AR', {
				timeZone: tz,
				day: '2-digit',
				month: '2-digit',
				hour: '2-digit',
				minute: '2-digit',
				hour12: false
			}).format(date);
			return `[${formatted}] `;
		};

		const stableHistory = sliceHistoryByBlocks(input.chatHistory, 20, 10);
		const userMessageWithTime = `[Fecha/hora actual: ${humanNow} (${isoToday})]${staleDraftHint}${flowStateBlock}\n${input.messageText}`;
		const messages: AiMessage[] = [
			{ role: 'system', content: systemPrompt },
			{ role: 'user', content: businessContextBlock },
			{
				role: 'assistant',
				content:
					'Entendido. Aplicaré el contexto, el tono, las reglas de brevedad y el formato de este negocio.'
			},
			...stableHistory.map((h) => ({
				role: (h.role === 'assistant' ? 'assistant' : 'user') as any,
				content: `${formatHistoryTimestamp(h.timestamp)}${
					h.role === 'assistant' ? stripLeakedInternalContext(h.text) : h.text
				}`
			})),
			{ role: 'user', content: userMessageWithTime }
		];

		// 3. Loop agéntico de herramientas (máximo 10 pasos por turno)
		const MAX_TOOL_STEPS = 10;
		let toolExecuted: string | undefined = undefined;
		const toolsExecutedList: string[] = [];
		let toolRounds = 0;
		let lastToolArgs: any = undefined;
		let lastToolResultContent = '';
		let orderCreated: BotProcessOutput['orderCreated'] = deterministicOrderCreated;
		let accInputTokens = 0;
		let accCachedTokens = 0;
		let accOutputTokens = 0;
		let accTotalTokens = 0;
		let finalReply = '';
		let flowTrace: BotProcessFlowTrace | undefined = resolvedFlow
			? {
					flowId: resolvedFlow.flow.id,
					flowName: resolvedFlow.flow.name,
					stateId: resolvedFlow.state.id,
					stateName: resolvedFlow.state.name,
					variables: { ...resolvedFlow.variables },
					...(turnLifecycleLogs.length > 0 ? { lifecycleLogs: turnLifecycleLogs } : {})
				}
			: undefined;

		for (let step = 0; step < MAX_TOOL_STEPS; step++) {
			toolRounds++;
			const stepResponse = await aiProvider.chat({
				messages,
				tools: stableTools,
				temperature,
				topP,
				maxOutputTokens,
				cacheTtlSeconds: BOT_CACHE_TTL_SECONDS
			});

			if (stepResponse.usage) {
				accInputTokens += stepResponse.usage.inputTokens ?? 0;
				accCachedTokens += stepResponse.usage.cachedTokens ?? 0;
				accOutputTokens += stepResponse.usage.outputTokens ?? 0;
				accTotalTokens += stepResponse.usage.totalTokens ?? 0;
			}

			if (!stepResponse.toolCalls || stepResponse.toolCalls.length === 0) {
				finalReply = stepResponse.content?.trim() || '';
				break;
			}

			const roundInstructions: string[] = [];
			const roundActions: string[] = [];
			let transitionedToStaticReply: string | null = null;

			for (const toolCall of stepResponse.toolCalls) {
				toolExecuted = toolCall.name;
				if (!toolsExecutedList.includes(toolCall.name)) {
					toolsExecutedList.push(toolCall.name);
				}
				lastToolArgs = toolCall.arguments;

				const execRes = await executeBotToolCall({
					toolCall,
					businessId: input.businessId,
					business,
					businessName,
					currency,
					paymentInstructions,
					channel: activeChannel,
					channelLabel,
					customerPhone: input.customerPhone,
					customerName: input.customerName,
					messageText: input.messageText,
					triggerMessageId: input.triggerMessageId,
					now,
					isSandbox,
					sessionChatId,
					allowedProductIds,
					allFlows,
					resolvedFlow,
					sandboxFlowState: currentSandboxFlowState,
					sandboxDraft: currentSandboxDraft,
					db,
					orderService,
					customerService,
					draftService,
					agentFlowService,
					chatService,
					eventBus: this.deps?.eventBus,
					finalizeDraftOnPaymentProof: (p) => this.finalizeDraftOnPaymentProof(p)
				});

				resolvedFlow = execRes.resolvedFlow;
				currentSandboxFlowState = execRes.sandboxFlowState;
				currentSandboxDraft = execRes.sandboxDraft;
				if (execRes.orderCreated) orderCreated = execRes.orderCreated;
				if (execRes.lifecycleLogs && execRes.lifecycleLogs.length > 0) {
					turnLifecycleLogs = [...turnLifecycleLogs, ...execRes.lifecycleLogs];
					if (flowTrace) {
						flowTrace = { ...flowTrace, lifecycleLogs: turnLifecycleLogs };
					}
				}
				if (execRes.flowTransitionedTo) {
					if (flowTrace) {
						flowTrace = {
							...flowTrace,
							variables: execRes.flowTransitionedTo.variables,
							...(turnLifecycleLogs.length > 0 ? { lifecycleLogs: turnLifecycleLogs } : {}),
							transitionedTo: {
								flowId: execRes.flowTransitionedTo.flowId,
								flowName: execRes.flowTransitionedTo.flowName,
								stateId: execRes.flowTransitionedTo.stateId,
								stateName: execRes.flowTransitionedTo.stateName
							}
						};
					}
				}

				const toolResultContent = execRes.toolResultContent;
				lastToolResultContent = toolResultContent;
				roundActions.push(
					toolCall.name === 'transition_flow'
						? 'Avanzando al siguiente paso de atención...'
						: (getBotToolDefinition(toolCall.name)?.progressText ?? 'Procesando el pedido...')
				);

				if (
					execRes.flowTransitionedTo &&
					resolvedFlow?.state.mode === 'static' &&
					resolvedFlow.state.staticMessage?.trim()
				) {
					const rawStatic = resolvedFlow.state.staticMessage.trim();
					transitionedToStaticReply =
						interpolateLifecycleTemplate(rawStatic, {
							...resolvedFlow.variables,
							customerName: input.customerName?.trim() || input.customerPhone,
							customerPhone: input.customerPhone,
							nombreCliente: input.customerName?.trim() || input.customerPhone,
							telefonoCliente: input.customerPhone,
							mensaje: input.messageText.trim(),
							messageText: input.messageText.trim()
						}).trim() || rawStatic;
					break;
				}

				roundInstructions.push(
					buildToolPromptInstruction(toolCall.name, toolResultContent, resolvedFlow)
				);
			}

			if (transitionedToStaticReply !== null) {
				finalReply = transitionedToStaticReply;
				break;
			}

			const assistantActionText = stepResponse.content?.trim() || roundActions.join(' ');
			messages.push({ role: 'assistant', content: assistantActionText });
			messages.push({
				role: 'user',
				content: roundInstructions.join('\n\n')
			});
		}

		const sanitizedForFallback = stripLeakedInternalContext(finalReply);

		if (
			toolExecuted &&
			(!sanitizedForFallback ||
				sanitizedForFallback.includes('[Ejecutando') ||
				sanitizedForFallback.toLowerCase().includes('no tengo acceso a un catálogo'))
		) {
			finalReply = buildToolFallbackReply(toolExecuted, lastToolResultContent, paymentInstructions);
		}

		if (
			!isSandbox &&
			toolsExecutedList.length > 0 &&
			!toolsExecutedList.includes('transition_flow')
		) {
			await chatService.recordChatEvent?.({
				businessId: input.businessId,
				sessionId: sessionChatId,
				channel: activeChannel,
				customerPhone: input.customerPhone,
				type: 'bot_action',
				mode: 'ai',
				actorType: 'bot',
				actorName: 'Bot IA',
				messageId: input.triggerMessageId ?? null,
				flowId: resolvedFlow?.flow.id ?? null,
				flowName: resolvedFlow?.flow.name ?? null,
				toStateId: resolvedFlow?.state.id ?? null,
				toStateName: resolvedFlow?.state.name ?? null,
				title: `Acción del bot (${toolsExecutedList.join(', ')})`,
				summary: input.messageText.trim().slice(0, 180) || null,
				payload: {
					toolsUsed: toolsExecutedList,
					triggerMessageText: input.messageText.trim().slice(0, 240),
					...(resolvedFlow ? { variables: resolvedFlow.variables } : {})
				}
			});
		}

		const computedTotal = accTotalTokens > 0 ? accTotalTokens : accInputTokens + accOutputTokens;
		const logUsage = this.deps?.recordAiUsage ?? recordAiUsage;

		await logUsage({
			businessId: input.businessId,
			source: 'bot',
			sessionId: `bot:${activeChannel}:${input.customerPhone}`,
			operation: 'bot_chat',
			promptPreview: input.messageText,
			toolsUsed: toolsExecutedList,
			rounds: toolRounds,
			provider: aiProvider.id,
			model: aiProvider.model,
			inputTokens: accInputTokens,
			cachedTokens: accCachedTokens,
			outputTokens: accOutputTokens,
			totalTokens: computedTotal
		});

		return {
			replyText: normalizeBotMarkdown(sanitizeBotOutput(finalReply, businessName), {
				useEmojis
			}),
			provider: aiProvider.id,
			model: aiProvider.model,
			usage: {
				inputTokens: accInputTokens,
				uncachedInputTokens: Math.max(0, accInputTokens - accCachedTokens),
				cachedTokens: accCachedTokens,
				outputTokens: accOutputTokens,
				totalTokens: computedTotal
			},
			flowTrace,
			...(isSandbox
				? {
						sandboxFlowState: currentSandboxFlowState,
						sandboxDraft: currentSandboxDraft
					}
				: {}),
			toolExecuted,
			toolArgs: lastToolArgs,
			toolResult: lastToolResultContent || undefined,
			orderCreated
		};
	}
}

function buildToolPromptInstruction(
	toolName: string,
	toolResultContent: string,
	resolvedFlow: { state: { objective: string } } | null
): string {
	const registryInstruction = getBotToolDefinition(toolName)?.resultInstruction;
	if (toolName === 'get_catalog') {
		let hasOptions = false;
		try {
			const parsedCatalog = JSON.parse(toolResultContent);
			if (Array.isArray(parsedCatalog)) {
				hasOptions = parsedCatalog.some(
					(p: any) => Array.isArray(p?.opciones) && p.opciones.length > 0
				);
			}
		} catch {}
		const stateReminder = resolvedFlow
			? ` Respeta siempre el objetivo del estado actual ("${resolvedFlow.state.objective}") y no inventes productos o variantes fuera del resultado devuelto.`
			: '';
		const optionsReminder = hasOptions
			? ' IMPORTANTE: Los productos con campo "opciones" tienen variantes o campos configurables; cuando el cliente elija un producto para pedir, llama a upsert_order_draft() para mencionar y pedir TODOS sus grupos de opciones (requeridos y opcionales) de a 1 por vez con su texto_formateado exacto.'
			: '';
		return `[Resultado del sistema para get_catalog]:\n${toolResultContent}\n\nInstrucción: ${registryInstruction || 'Responde usando exclusivamente los productos reales devueltos.'}${optionsReminder}${stateReminder}`;
	}
	if (registryInstruction) {
		const stateReminder = resolvedFlow
			? ` Respeta siempre el objetivo del estado actual ("${resolvedFlow.state.objective}") y no inventes productos o variantes fuera del resultado devuelto. Si tras ejecutar esta herramienta ya se cumplió la condición de una transición saliente, llama primero a transition_flow antes de responder al cliente.`
			: '';
		return `[Resultado del sistema para ${toolName}]:\n${toolResultContent}\n\nInstrucción: ${registryInstruction}${stateReminder}`;
	}
	if (toolName === 'transition_flow') {
		let trParsed: any = null;
		try {
			trParsed = JSON.parse(toolResultContent);
		} catch {}
		if (trParsed?.exito === false && trParsed?.nextOptionToAsk) {
			const next = trParsed.nextOptionToAsk;
			const optNote = next.requerido
				? 'Es requerido elegir una opción.'
				: 'Es opcional (no requerido): menciónale al cliente que estas opciones están disponibles aclarando que son opcionales (puede elegir o indicar que no desea agregar nada). NO las omitas ni asumas que las descarta hasta que lo confirme.';
			return `[Resultado del sistema para transition_flow]:\n${toolResultContent}\n\nInstrucción: No se pudo avanzar todavía. Pide/menciona ÚNICAMENTE el siguiente grupo de opciones ("${next.grupo}" de **${next.producto}**). ${optNote} Copia EXACTAMENTE esta lista (una opción por línea, sin resumir ni cambiar precios):\n${next.texto_formateado}\nNo pidas todavía otros grupos, fecha ni nombre hasta resolver este.`;
		}
		return `[Resultado del sistema para transition_flow]:\n${toolResultContent}\n\nInstrucción: La conversación pasó al nuevo estado indicado arriba (con sus herramientas y transiciones actualizadas). Si aún falta procesar datos del último mensaje del cliente (como guardar productos/fecha/nombre en el borrador), ejecuta la herramienta correspondiente ahora; si no, responde directamente al cliente cumpliendo el nuevoObjetivo sin mencionar estados internos.`;
	}
	if (toolName === 'upsert_order_draft') {
		let draftParsed: any = null;
		try {
			draftParsed = JSON.parse(toolResultContent);
		} catch {}
		if (Array.isArray(draftParsed?.unmatchedItems) && draftParsed.unmatchedItems.length > 0) {
			return `[Resultado del sistema para upsert_order_draft]:\n${toolResultContent}\n\nInstrucción: ATENCIÓN: Los siguientes productos NO existen en el catálogo: ${draftParsed.unmatchedItems.join(', ')}. NO los confirmes ni digas que están disponibles. Infórmale brevemente al cliente que no disponemos de esa opción y ofrécele únicamente los productos reales listados en availableProducts.`;
		}
		if (Array.isArray(draftParsed?.optionIssues) && draftParsed.optionIssues.length > 0) {
			const issue = draftParsed.optionIssues[0];
			if (issue.kind === 'ambiguous') {
				const candidatas = Array.isArray(issue.candidatas)
					? issue.candidatas.join(', ')
					: (issue.opcionesDisponibles ?? []).join(', ');
				return `[Resultado del sistema para upsert_order_draft]:\n${toolResultContent}\n\nInstrucción: La respuesta "${issue.rawValue}" es AMBIGUA para "${issue.groupName}" de ${issue.producto} (coincide con: ${candidatas}). Pídele con amabilidad que aclare cuál prefiere y copia EXACTAMENTE esta lista (una opción por línea):\n${issue.texto_formateado}`;
			}
			return `[Resultado del sistema para upsert_order_draft]:\n${toolResultContent}\n\nInstrucción: La opción "${issue.rawValue}" NO está disponible para "${issue.groupName}" de ${issue.producto}. Infórmalo brevemente, pídele que elija una de las disponibles y copia EXACTAMENTE esta lista (una opción por línea):\n${issue.texto_formateado}`;
		}
		if (draftParsed?.nextOptionToAsk) {
			const next = draftParsed.nextOptionToAsk;
			const optNote = next.requerido
				? 'Es requerido elegir una opción.'
				: 'Es opcional (no requerido): menciónale al cliente que estas opciones están disponibles aclarando que son opcionales (puede elegir o indicar que no desea agregar nada). NO las omitas ni asumas que las descarta hasta que lo confirme.';
			return `[Resultado del sistema para upsert_order_draft]:\n${toolResultContent}\n\nInstrucción: Pide ÚNICAMENTE el siguiente grupo de opciones ("${next.grupo}" de **${next.producto}**). ${optNote} Copia EXACTAMENTE esta lista (una opción por línea, sin resumir ni cambiar precios):\n${next.texto_formateado}\nNo pidas todavía otros grupos, fecha ni nombre hasta resolver este.`;
		}
		if (resolvedFlow) {
			return `[Resultado del sistema para upsert_order_draft]:\n${toolResultContent}\n\nInstrucción: El borrador se actualizó. Prioriza el objetivo obligatorio del estado actual ("${resolvedFlow.state.objective}"): revisa si falta algún dato, nota o especificación pedida en ese objetivo (verificando los campos notes del borrador y de cada ítem) o algún campo en missingFields. Si falta algo, haz 1 pregunta breve por el siguiente dato faltante y NO muestres el resumen final ni cierres el pedido todavía. Solo cuando se cumpla TODO el objetivo del estado y readyForPayment sea true, llama a transition_flow (si corresponde) o presenta el resumen final usando exactamente los ítems y el estimatedTotal devueltos arriba.`;
		}
		if (draftParsed?.readyForPayment) {
			return `[Resultado del sistema para upsert_order_draft]:\n${toolResultContent}\n\nInstrucción: El borrador ya está COMPLETO. Muestra el **Resumen de tu pedido** usando exactamente los ítems y el estimatedTotal devueltos arriba y sigue las instrucciones del flujo actual.`;
		}
		const firstMissing = draftParsed?.missingFields?.[0] ?? 'el dato faltante';
		return `[Resultado del sistema para upsert_order_draft]:\n${toolResultContent}\n\nInstrucción: El borrador se guardó parcialmente. Pregúntale al cliente ÚNICAMENTE por: ${firstMissing} en 1 oración breve.`;
	}
	if (toolName === 'create_unconfirmed_order') {
		return `[Resultado del sistema para create_unconfirmed_order]:\n${toolResultContent}\n\nInstrucción: Confirma al cliente que su pedido fue registrado con el número de orden y monto total.`;
	}
	return `[Resultado del sistema para ${toolName}]:\n${toolResultContent}\n\nInstrucción: Responde amablemente al cliente utilizando esta información.`;
}

function buildToolFallbackReply(
	toolExecuted: string,
	lastToolResultContent: string,
	paymentInstructions: string
): string {
	if (toolExecuted === 'get_catalog') {
		try {
			const prods = JSON.parse(lastToolResultContent);
			if (Array.isArray(prods) && prods.length > 0) {
				const list = prods
					.map(
						(p) =>
							`- **${p.nombre}** — ${p.precio}${p.descripcion ? ` (${p.descripcion})` : ''}`
					)
					.join('\n');
				return `**Catálogo disponible:**\n${list}\n\n¿Qué producto te gustaría encargar?`;
			}
			return 'Por el momento no tenemos productos activos en el catálogo.';
		} catch {
			return '¿Qué producto te gustaría consultar o encargar?';
		}
	}
	if (toolExecuted === 'upsert_order_draft' || toolExecuted === 'create_unconfirmed_order') {
		try {
			const parsed = JSON.parse(lastToolResultContent);
			if (parsed?.readyForPayment) {
				return `**Resumen de tu pedido:**\n**Total estimado:** ${parsed.estimatedTotal}`;
			}
			if (Array.isArray(parsed?.missingFields) && parsed.missingFields.length > 0) {
				return `Anotado. Para completar tu pedido, ¿me indicas ${parsed.missingFields[0]}?`;
			}
			return 'Anotado. Seguimos armando tu pedido.';
		} catch {
			return 'Anotado. Seguimos armando tu pedido.';
		}
	}
	if (toolExecuted === 'transition_flow') {
		return '¡Perfecto! Para continuar con tu pedido, confírmame los productos, cantidades, fecha/hora de entrega y tu nombre.';
	}
	return '¡Listo! ¿En qué más te puedo ayudar?';
}

// Facade compatible hacia atrás (preferir `getServices().ecommerceBotService` vía container)
let _ecommerceBotService: EcommerceBotService | null = null;
export function getEcommerceBotService(): EcommerceBotService {
	if (!_ecommerceBotService) {
		_ecommerceBotService = new EcommerceBotService();
	}
	return _ecommerceBotService;
}
