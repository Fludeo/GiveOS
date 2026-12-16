import { getServices } from '#lib/server/container';
import { getAiProvider, type AiProviderType } from './ai-provider-factory';
import { recordAiUsage } from './ai-credits.service';
import { getBotAiTools, getBotToolDefinition } from '../domain/bot-tool-registry';
import type { AiMessage, AiTool } from '../domain/ai-provider.interface';
import { getDb } from '#lib/server/db/index';
import { businesses, salesProducts, orders, orderItems, drafts } from '#lib/server/db/schema';
import { eq, and, desc } from 'drizzle-orm';
import { formatSmartDateTime } from '#lib/utils/format-date';
import { getChatService } from '#lib/features/messaging/application/chat.service';
import { getPushNotificationService } from '#lib/features/notifications/application/push-notification.service';
import type {
	ChatOrderDraftItem,
	ChatOrderDraftSummary,
	MessagingChannelId
} from '#lib/features/messaging/domain/chat.entity';

import {
	getProductAvailableStock,
	hasDirectStockTracking,
	hasProductStockTracking
} from '#lib/features/orders/domain/order.entity';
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
	sanitizeBotOutput
} from '../domain/prompt-guard.utils';
import {
	getActiveStateTransitions,
	getPublishedFlowView,
	resolveActiveStateForTurn,
	validateFlowTransition,
	type AgentFlow,
	type AgentFlowState,
	type ChatAgentFlowState,
	type ResolvedFlowTurn
} from '../domain/agent-flow.entity';
import { matchDeterministicTransition } from '../domain/agent-flow-validation';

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
	sandbox?: {
		flowState: ChatAgentFlowState | null;
		draft: ChatOrderDraftSummary | null;
		initialFlowId?: string | null;
		flowOverride?: {
			id: string;
			name: string;
			initialStateId: string;
			states: AgentFlowState[];
		} | null;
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
	};
}

export function isPaymentProofMessage(text: string): boolean {
	const normalized = text.trim().toLowerCase();
	if (!normalized) return false;
	return (
		normalized.includes('comprobante') ||
		normalized.includes('ya transferí') ||
		normalized.includes('ya transferi') ||
		normalized === 'transferido' ||
		normalized.includes('ya pagué') ||
		normalized.includes('ya pague')
	);
}

const DRAFT_EXPIRE_MS = 24 * 60 * 60 * 1000; // 24 horas: caduca automáticamente
const DRAFT_STALE_PROMPT_MS = 4 * 60 * 60 * 1000; // 4 horas: pregunta si desea retomar
/** TTL (1h por defecto, configurable vía env para subir en prod) para el caché del system prompt global del Bot en Gemini. */
const BOT_CACHE_TTL_SECONDS = Number(process.env.BOT_CACHE_TTL_SECONDS) || 3600;

const ORDER_STATUS_ES: Record<string, string> = {
	unconfirmed: 'Pendiente de confirmación de pago (en revisión por un encargado)',
	pending: 'Confirmado / En producción',
	completed: 'Completado / Entregado',
	cancelled: 'Cancelado / Rechazado'
};

export class EcommerceBotService {
	private getDraftSessionId(channel: MessagingChannelId, customerPhone: string): string {
		return `bot:${channel}:${customerPhone.trim()}`;
	}

	private parseDraftSessionId(sessionId?: string | null): {
		channel: MessagingChannelId;
		phone: string;
	} | null {
		if (!sessionId || !sessionId.startsWith('bot:')) return null;
		const rest = sessionId.slice(4);
		const sepIdx = rest.indexOf(':');
		if (sepIdx <= 0) return null;
		return {
			channel: rest.slice(0, sepIdx) as MessagingChannelId,
			phone: rest.slice(sepIdx + 1)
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
		const orderEntry = draft.payload?.entries?.find((e) => e.entityType === 'order');
		if (!orderEntry) return null;

		const parsedSession = this.parseDraftSessionId(draft.sessionId);
		const channel = parsedSession?.channel || fallbackChannel;
		const phone = parsedSession?.phone || fallbackPhone;
		const data = orderEntry.data || {};
		const items: ChatOrderDraftItem[] = Array.isArray(data.lines)
			? data.lines.map((l: any) => ({
					salesProductId: String(l.salesProductId || ''),
					productName: String(l.productName || 'Producto'),
					unitPrice: Number(l.unitPrice) || 0,
					quantity: Number(l.quantity) || 1,
					fulfillmentType: l.fulfillmentType === 'immediate' ? 'immediate' : 'preorder',
					notes: typeof l.notes === 'string' && l.notes.trim() ? l.notes.trim() : null
				}))
			: [];

		const estimatedTotal = items.reduce((acc, l) => acc + l.unitPrice * l.quantity, 0);
		const missingFields: string[] = [];
		if (items.length === 0) missingFields.push('productos y cantidades');
		if (!data.deliveryDate) missingFields.push('fecha y horario de entrega/retiro');
		if (!data.customerName) missingFields.push('nombre completo del cliente');

		return {
			draftId: draft.id,
			sessionId: draft.sessionId || this.getDraftSessionId(channel, phone),
			phone,
			channel,
			customerName: String(data.customerName || ''),
			deliveryDate: String(data.deliveryDate || ''),
			notes: String(data.notes || ''),
			items,
			estimatedTotal,
			missingFields,
			readyForPayment: missingFields.length === 0,
			updatedAt: draft.updatedAt instanceof Date ? draft.updatedAt.toISOString() : new Date().toISOString()
		};
	}

	async listActiveOrderDrafts(businessId: string): Promise<ChatOrderDraftSummary[]> {
		const db = getDb();
		const activeDrafts = await db.query.drafts.findMany({
			where: and(eq(drafts.businessId, businessId), eq(drafts.status, 'active')),
			orderBy: [desc(drafts.updatedAt)]
		});

		const nowMs = Date.now();
		const results: ChatOrderDraftSummary[] = [];
		for (const d of activeDrafts) {
			if (!d.sessionId?.startsWith('bot:')) continue;
			// Expiración automática lazy tras 24h sin actividad
			const updatedMs = d.updatedAt instanceof Date ? d.updatedAt.getTime() : 0;
			if (updatedMs > 0 && nowMs - updatedMs > DRAFT_EXPIRE_MS) {
				await db
					.update(drafts)
					.set({ status: 'discarded', updatedAt: new Date() })
					.where(eq(drafts.id, d.id));
				continue;
			}
			const summary = this.buildDraftSummaryFromRecord(d as any);
			if (summary && summary.phone) {
				results.push(summary);
			}
		}
		return results;
	}

	/**
	 * Busca el borrador activo del cliente, caducándolo automáticamente si superó 24h sin actividad.
	 */
	private async getFreshActiveDraft(
		businessId: string,
		sessionId: string
	): Promise<{ draft: any | null; isStale: boolean; ageHours: number }> {
		const db = getDb();
		const active = await db.query.drafts.findFirst({
			where: and(
				eq(drafts.businessId, businessId),
				eq(drafts.sessionId, sessionId),
				eq(drafts.status, 'active')
			),
			orderBy: [desc(drafts.updatedAt)]
		});
		if (!active) return { draft: null, isStale: false, ageHours: 0 };

		const ageMs = Date.now() - (active.updatedAt instanceof Date ? active.updatedAt.getTime() : 0);
		if (ageMs > DRAFT_EXPIRE_MS) {
			await db
				.update(drafts)
				.set({ status: 'discarded', updatedAt: new Date() })
				.where(eq(drafts.id, active.id));
			return { draft: null, isStale: false, ageHours: 0 };
		}

		return {
			draft: active,
			isStale: ageMs >= DRAFT_STALE_PROMPT_MS,
			ageHours: Math.max(1, Math.round(ageMs / (60 * 60 * 1000)))
		};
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
		const channel = params.channel || 'whatsapp';
		const sessionId = this.getDraftSessionId(channel, params.customerPhone);
		const { draftService } = getServices();

		const currentSummary = params.draftId
			? (await draftService.getDraftById(params.draftId, params.businessId)) ||
				(await draftService.getOrCreateActiveDraft(
					params.businessId,
					sessionId,
					`Pedido ${channel.toUpperCase()} ${params.customerPhone}`
				))
			: await draftService.getOrCreateActiveDraft(
					params.businessId,
					sessionId,
					`Pedido ${channel.toUpperCase()} ${params.customerPhone}`
				);

		const existingEntry = currentSummary.draft.payload.entries.find((e) => e.entityType === 'order');
		const prevData = existingEntry?.data || {};

		const mergedData = {
			customerName:
				typeof params.customerName === 'string' ? params.customerName : prevData.customerName || '',
			deliveryDate:
				typeof params.deliveryDate === 'string' ? params.deliveryDate : prevData.deliveryDate || '',
			notes: typeof params.notes === 'string' ? params.notes : prevData.notes || '',
			lines: Array.isArray(params.items)
				? params.items.filter((i) => i.salesProductId && i.quantity > 0)
				: Array.isArray(prevData.lines)
					? prevData.lines
					: []
		};

		const updated = await draftService.upsertEntry({
			businessId: params.businessId,
			draftId: currentSummary.draft.id,
			sessionId,
			entryId: 'order-1',
			entityType: 'order',
			action: 'create',
			data: mergedData,
			merge: false
		});

		const summary = this.buildDraftSummaryFromRecord(
			updated.summary.draft as any,
			channel,
			params.customerPhone
		)!;

		getChatService().broadcast(params.businessId, {
			type: 'whatsapp:draft_updated',
			businessId: params.businessId,
			channel,
			phone: params.customerPhone,
			draft: summary
		});

		return summary;
	}

	async discardOrderDraft(params: {
		businessId: string;
		draftId?: string | null;
		channel?: MessagingChannelId;
		customerPhone: string;
	}): Promise<void> {
		const db = getDb();
		const channel = params.channel || 'whatsapp';
		const sessionId = this.getDraftSessionId(channel, params.customerPhone);

		if (params.draftId) {
			await db
				.update(drafts)
				.set({ status: 'discarded', updatedAt: new Date() })
				.where(and(eq(drafts.id, params.draftId), eq(drafts.businessId, params.businessId)));
		} else {
			await db
				.update(drafts)
				.set({ status: 'discarded', updatedAt: new Date() })
				.where(
					and(
						eq(drafts.businessId, params.businessId),
						eq(drafts.sessionId, sessionId),
						eq(drafts.status, 'active')
					)
				);
		}

		getChatService().broadcast(params.businessId, {
			type: 'whatsapp:draft_updated',
			businessId: params.businessId,
			channel,
			phone: params.customerPhone,
			draft: null
		});

		await getChatService().setSessionBotPaused(
			params.businessId,
			params.customerPhone,
			true,
			channel
		);
	}

	private readonly tools: AiTool[] = getBotAiTools();

	/**
	 * Finaliza el borrador activo del cliente cuando envía su comprobante de pago,
	 * creando la orden en estado 'unconfirmed' lista para confirmación humana.
	 */
	async finalizeDraftOnPaymentProof(params: {
		businessId: string;
		channel?: MessagingChannelId;
		customerPhone: string;
		customerName?: string;
	}): Promise<{
		orderCreated?: BotProcessOutput['orderCreated'];
		replyText: string;
		fromDraft: boolean;
	}> {
		const channel = params.channel || 'whatsapp';
		const channelLabel = channel.toUpperCase();
		const sessionId = this.getDraftSessionId(channel, params.customerPhone);
		const { draftService, orderService } = getServices();
		const db = getDb();

		const summary = await draftService.getOrCreateActiveDraft(
			params.businessId,
			sessionId,
			`Pedido ${channelLabel} ${params.customerPhone}`
		);

		const orderEntry = summary.draft.payload.entries.find((e) => e.entityType === 'order');
		const draftData = orderEntry?.data || {};
		const draftLines: Array<{
			salesProductId: string;
			quantity: number;
			fulfillmentType: 'preorder' | 'immediate';
		}> = Array.isArray(draftData.lines) ? draftData.lines : [];

		if (draftLines.length === 0) {
			const name = params.customerName || 'cliente';
			return {
				fromDraft: false,
				replyText: `¡Muchas gracias ${name}! ✨ Recibimos tu aviso de pago. Un encargado del negocio está verificando la transferencia en la cuenta para confirmar tu pedido a la brevedad.`
			};
		}

		let parsedDeliveryDate: Date | undefined = undefined;
		if (draftData.deliveryDate) {
			const candidate = new Date(draftData.deliveryDate);
			if (!Number.isNaN(candidate.getTime())) {
				parsedDeliveryDate = candidate;
			}
		}

		const itemNotesSummary = draftLines
			.filter((l: any) => typeof l.notes === 'string' && l.notes.trim().length > 0)
			.map((l: any) => `${l.productName || 'Ítem'}: ${String(l.notes).trim()}`)
			.join(' | ');

		const created = await orderService.createOrder({
			businessId: params.businessId,
			customerName:
				draftData.customerName || params.customerName || `Cliente ${channelLabel}`,
			status: 'unconfirmed',
			transactionId: params.customerPhone,
			deliveryDate: parsedDeliveryDate,
			notes: `[Bot ${channelLabel} ${params.customerPhone}] [Comprobante recibido - Atención humana requerida] ${[draftData.notes, itemNotesSummary].filter(Boolean).join(' · ')}`.trim(),
			lines: draftLines
		});

		await db
			.update(orders)
			.set({ transactionId: params.customerPhone })
			.where(eq(orders.id, created.id));

		await db
			.update(drafts)
			.set({ status: 'committed', updatedAt: new Date() })
			.where(eq(drafts.id, summary.draft.id));

		getChatService().broadcast(params.businessId, {
			type: 'whatsapp:draft_updated',
			businessId: params.businessId,
			channel,
			phone: params.customerPhone,
			draft: null
		});

		await getChatService().setSessionBotPaused(
			params.businessId,
			params.customerPhone,
			true,
			channel
		);

		const business = await db.query.businesses.findFirst({
			where: eq(businesses.id, params.businessId)
		});
		const currency = business?.settings?.currencySymbol || '$';
		const useEmojis = business?.settings?.integrations?.bot?.useEmojis === true;
		const displayName = draftData.customerName || params.customerName || '';

		return {
			fromDraft: true,
			orderCreated: {
				orderId: created.id,
				orderNumber: created.orderNumber,
				totalAmount: created.totalAmount
			},
			replyText: normalizeBotMarkdown(
				`¡Muchas gracias${displayName ? ` ${displayName}` : ''}! Recibimos tu comprobante y registramos tu pedido **#${created.orderNumber}** por **${currency}${created.totalAmount.toLocaleString('es-AR')}**. Un encargado verificará el pago para confirmarlo a la brevedad.`,
				{ useEmojis }
			)
		};
	}

	async processMessage(input: BotProcessInput): Promise<BotProcessOutput> {
		const db = getDb();
		const channelLabel = (input.channel || 'whatsapp').toUpperCase();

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
		const maxOutputTokens = 320;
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

		// Si el cliente envió su comprobante, finalizar el borrador activo en orden lista para confirmación humana
		const isSandbox = Boolean(input.sandbox);
		let currentSandboxFlowState: ChatAgentFlowState | null = input.sandbox?.flowState ?? null;
		let currentSandboxDraft: ChatOrderDraftSummary | null = input.sandbox?.draft ?? null;

		if (isPaymentProofMessage(input.messageText)) {
			if (isSandbox) {
				if (!currentSandboxDraft || currentSandboxDraft.items.length === 0) {
					return {
						replyText: normalizeBotMarkdown(
							'[Simulación] Recibimos tu mensaje de comprobante, pero todavía no hay un borrador armado con productos.',
							{ useEmojis }
						),
						provider: aiProvider.id,
						model: aiProvider.model,
						sandboxFlowState: currentSandboxFlowState,
						sandboxDraft: currentSandboxDraft
					};
				}
				const totalFormatted = `${currency}${currentSandboxDraft.estimatedTotal.toLocaleString('es-AR')}`;
				const simName = currentSandboxDraft.customerName || input.customerName || '';
				currentSandboxDraft = null;
				return {
					replyText: normalizeBotMarkdown(
						`[Simulación] ¡Muchas gracias${simName ? ` ${simName}` : ''}! Comprobante recibido por **${totalFormatted}**. En producción aquí se crearía la orden para confirmación humana (sin guardar datos reales).`,
						{ useEmojis }
					),
					provider: aiProvider.id,
					model: aiProvider.model,
					toolExecuted: 'finalize_order_draft',
					sandboxFlowState: currentSandboxFlowState,
					sandboxDraft: null
				};
			}

			const finalized = await this.finalizeDraftOnPaymentProof({
				businessId: input.businessId,
				channel: input.channel || 'whatsapp',
				customerPhone: input.customerPhone,
				customerName: input.customerName
			});
			return {
				replyText: normalizeBotMarkdown(finalized.replyText, { useEmojis }),
				toolExecuted: finalized.fromDraft ? 'finalize_order_draft' : undefined,
				orderCreated: finalized.orderCreated
			};
		}

		const paymentInstructions = botConfig?.paymentInstructions?.trim() || '';
		const customRules = botConfig?.customRules?.trim() || '';

		// System prompt GLOBAL 100% estático (reutiliza un único cache global en Gemini y Ollama entre todos los negocios)
		// Solo se sobreescribe si /chat-test envía explícitamente un customSystemPrompt distinto al global
		const systemPrompt = input.customSystemPrompt?.trim() || GLOBAL_BOT_SYSTEM_PROMPT;
		const businessContextBlock = buildBusinessContextBlock({
			name: businessName,
			description: business?.description,
			openingHours: business?.openingHours,
			currencySymbol: currency,
			paymentInstructions,
			toneLevel,
			useEmojis,
			customRules
		});

		// Calcular fecha/hora del mensaje actual (se adjunta solo al último mensaje del usuario para no invalidar el KV-cache del systemPrompt)
		const tz = business?.settings?.timezone || 'America/Argentina/Buenos_Aires';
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
				? new Set(botConfig.allowedProductIds)
				: null;

		const activeChannel = input.channel || 'whatsapp';
		const sessionIdForDraft = this.getDraftSessionId(activeChannel, input.customerPhone);
		const { agentFlowService } = getServices();

		let allFlows: AgentFlow[] = [];
		let resolvedFlow: ResolvedFlowTurn | null = null;
		let sessionChatId: string | null = null;
		try {
			const rawFlows = await agentFlowService.listFlows(input.businessId);
			// En producción usamos siempre la versión publicada; en sandbox usamos el borrador en edición
			allFlows = isSandbox ? rawFlows : rawFlows.map((f) => getPublishedFlowView(f));
			if (allFlows.some((f) => f.isActive)) {
				if (isSandbox) {
					const override = input.sandbox?.flowOverride;
					const requestedInitialFlowId = input.sandbox?.initialFlowId;
					const baseFlows = override
						? allFlows.map((f) =>
								f.id === override.id
									? {
											...f,
											name: override.name || f.name,
											initialStateId: override.initialStateId || f.initialStateId,
											states:
												Array.isArray(override.states) && override.states.length > 0
													? override.states
													: f.states
										}
									: f
							)
						: allFlows;
					const flowsForSandbox =
						requestedInitialFlowId && baseFlows.some((f) => f.id === requestedInitialFlowId)
							? baseFlows.map((f) => ({
									...f,
									isActive: f.id === requestedInitialFlowId ? true : f.isActive,
									isDefault: f.id === requestedInitialFlowId
								}))
							: baseFlows;
					resolvedFlow = resolveActiveStateForTurn(flowsForSandbox, currentSandboxFlowState);
					if (resolvedFlow) {
						currentSandboxFlowState = {
							activeFlowId: resolvedFlow.flow.id,
							currentStateId: resolvedFlow.state.id,
							variables: resolvedFlow.variables,
							updatedAt: now.toISOString()
						};
					}
				} else {
					const sessionStateInfo = await agentFlowService.getSessionFlowState(
						input.businessId,
						activeChannel,
						input.customerPhone
					);
					sessionChatId = sessionStateInfo?.chatSessionId ?? null;
					resolvedFlow = resolveActiveStateForTurn(allFlows, sessionStateInfo?.state, now.getTime());
					if (resolvedFlow && sessionChatId) {
						const turnTimestamp = now.toISOString();
						await agentFlowService.saveSessionFlowState(
							input.businessId,
							activeChannel,
							input.customerPhone,
							{
								activeFlowId: resolvedFlow.flow.id,
								currentStateId: resolvedFlow.state.id,
								variables: resolvedFlow.variables,
								updatedAt: turnTimestamp
							}
						);
						if (resolvedFlow.wasReset) {
							getChatService().broadcast(input.businessId, {
								type: 'whatsapp:flow_state_updated',
								businessId: input.businessId,
								channel: activeChannel,
								phone: input.customerPhone,
								flowState: {
									phone: input.customerPhone,
									channel: activeChannel,
									flowId: resolvedFlow.flow.id,
									flowName: resolvedFlow.flow.name,
									stateId: resolvedFlow.state.id,
									stateName: resolvedFlow.state.name,
									updatedAt: turnTimestamp
								}
							});
						}
					}
				}
			}
		} catch (flowErr) {
			console.error('[EcommerceBotService] Error cargando flujo de estados:', flowErr);
		}

		// Motor determinista pre-LLM (0 tokens): evalúa transiciones deterministas activas y estados estáticos
		if (resolvedFlow) {
			const prevFlow = resolvedFlow.flow;
			const prevState = resolvedFlow.state;
			const activePrevTransitions = getActiveStateTransitions(prevFlow, prevState, allFlows);
			const matchedDet = matchDeterministicTransition(activePrevTransitions, input.messageText);

			if (matchedDet) {
				const check = validateFlowTransition(
					allFlows,
					prevFlow,
					prevState,
					matchedDet.targetType,
					matchedDet.targetId
				);
				if (check.valid) {
					const nextFlowState: ChatAgentFlowState = {
						activeFlowId: check.nextFlow.id,
						currentStateId: check.nextState.id,
						variables: resolvedFlow.variables,
						updatedAt: now.toISOString()
					};
					if (isSandbox) {
						currentSandboxFlowState = nextFlowState;
					} else if (sessionChatId) {
						await agentFlowService.saveSessionFlowState(
							input.businessId,
							activeChannel,
							input.customerPhone,
							nextFlowState
						);
						getChatService().broadcast(input.businessId, {
							type: 'whatsapp:flow_state_updated',
							businessId: input.businessId,
							channel: activeChannel,
							phone: input.customerPhone,
							flowState: {
								phone: input.customerPhone,
								channel: activeChannel,
								flowId: check.nextFlow.id,
								flowName: check.nextFlow.name,
								stateId: check.nextState.id,
								stateName: check.nextState.name,
								updatedAt: nextFlowState.updatedAt
							}
						});
					}
					resolvedFlow = {
						flow: check.nextFlow,
						state: check.nextState,
						variables: resolvedFlow.variables,
						wasReset: false
					};

					if (check.nextState.mode === 'static' && check.nextState.staticMessage?.trim()) {
						return {
							replyText: check.nextState.staticMessage.trim(),
							usage: {
								inputTokens: 0,
								uncachedInputTokens: 0,
								cachedTokens: 0,
								outputTokens: 0,
								totalTokens: 0
							},
							flowTrace: {
								flowId: prevFlow.id,
								flowName: prevFlow.name,
								stateId: prevState.id,
								stateName: prevState.name,
								variables: resolvedFlow.variables,
								transitionedTo: {
									flowId: check.nextFlow.id,
									flowName: check.nextFlow.name,
									stateId: check.nextState.id,
									stateName: check.nextState.name
								}
							},
							...(isSandbox ? { sandboxFlowState: currentSandboxFlowState } : {})
						};
					}
				}
			} else if (prevState.mode === 'static') {
				const hasAiTransitions = activePrevTransitions.some((t) => (t.mode ?? 'ai') === 'ai');
				if (!hasAiTransitions) {
					const staticReply = resolvedFlow.wasReset
						? prevState.staticMessage?.trim()
						: prevState.fallbackMessage?.trim() || prevState.staticMessage?.trim();
					if (staticReply) {
						return {
							replyText: staticReply,
							usage: {
								inputTokens: 0,
								uncachedInputTokens: 0,
								cachedTokens: 0,
								outputTokens: 0,
								totalTokens: 0
							},
							flowTrace: {
								flowId: prevFlow.id,
								flowName: prevFlow.name,
								stateId: prevState.id,
								stateName: prevState.name,
								variables: resolvedFlow.variables
							},
							...(isSandbox ? { sandboxFlowState: currentSandboxFlowState } : {})
						};
					}
				}
			}
		}

		const freshDraftInfo = isSandbox
			? { draft: null, isStale: false, ageHours: 0 }
			: await this.getFreshActiveDraft(input.businessId, sessionIdForDraft);
		let staleDraftHint = '';
		if (freshDraftInfo.draft && freshDraftInfo.isStale) {
			const summary = this.buildDraftSummaryFromRecord(
				freshDraftInfo.draft,
				activeChannel,
				input.customerPhone
			);
			if (summary && summary.items.length > 0) {
				const itemsDesc = summary.items.map((i) => `${i.quantity}x ${i.productName}`).join(', ');
				staleDraftHint = `\n[Nota interna: el cliente tiene un borrador abierto hace ${freshDraftInfo.ageHours}h con: ${itemsDesc}. Pregúntale amablemente si desea continuar con ese pedido o armar uno nuevo.]`;
			}
		}

		const buildToolsForResolvedFlow = (turnFlow: ResolvedFlowTurn | null): AiTool[] => {
			if (!turnFlow) return this.tools;
			const allowedToolSet = new Set<string>(turnFlow.state.allowedTools ?? []);
			const filtered = this.tools.filter((t) => allowedToolSet.has(t.name));
			const activeTransitions = getActiveStateTransitions(turnFlow.flow, turnFlow.state, allFlows);
			if (activeTransitions.length === 0) return filtered;
			return [
				...filtered,
				{
					name: 'transition_flow',
					description:
						'Cambia la conversación al siguiente estado o flujo permitido cuando se cumple la condición indicada, y opcionalmente guarda variables clave del cliente.',
					parameters: {
						type: 'object',
						properties: {
							target_type: {
								type: 'string',
								description: '"state" para ir a otro paso de este flujo, o "flow" para saltar a otro flujo.'
							},
							target_id: {
								type: 'string',
								description: 'ID exacto del estado o flujo destino listado en las transiciones permitidas.'
							},
							variables: {
								type: 'object',
								description: 'Mapa clave-valor de datos recolectados en este paso (opcional).'
							}
						},
						required: ['target_type', 'target_id']
					}
				}
			];
		};

		const formatTransitionsList = (turnFlow: ResolvedFlowTurn): string => {
			const activeTransitions = getActiveStateTransitions(turnFlow.flow, turnFlow.state, allFlows);
			if (activeTransitions.length === 0) {
				return turnFlow.state.isEnd
					? '(Estado final de cierre del flujo)'
					: '(Sin transiciones salientes en este paso)';
			}
			return activeTransitions
				.map((t) => {
					if (t.targetType === 'state') {
						const st = turnFlow.flow.states.find((s) => s.id === t.targetId && s.enabled);
						return `- target_type="state", target_id="${t.targetId}" (${st?.name ?? t.targetId}) -> Cuando: ${t.when}`;
					}
					const fl = allFlows.find((f) => f.id === t.targetId && f.isActive);
					return `- target_type="flow", target_id="${t.targetId}" (Flujo: ${fl?.name ?? t.targetId}) -> Cuando: ${t.when}`;
				})
				.join('\n');
		};

		let flowStateBlock = '';
		let currentTools: AiTool[] = buildToolsForResolvedFlow(resolvedFlow);
		if (resolvedFlow) {
			const { flow, state, variables } = resolvedFlow;
			const varsJson = Object.keys(variables).length > 0 ? JSON.stringify(variables) : '{}';
			flowStateBlock = `\n\n[ESTADO ACTUAL DEL FLUJO: "${flow.name}" -> "${state.name}"]\nObjetivo obligatorio de este paso (PRIORIDAD MÁXIMA): ${state.objective}\nVariables capturadas: ${varsJson}\nTransiciones permitidas:\n${formatTransitionsList(resolvedFlow)}\nRegla del paso: Cumple TODOS los requisitos del objetivo de este paso (incluyendo notas, personalizaciones o datos obligatorios) antes de cerrar el pedido o llamar a transition_flow.`;
		}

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

		const userMessageWithTime = `[Fecha/hora actual: ${humanNow} (${isoToday})]${staleDraftHint}${flowStateBlock}\n${input.messageText}`;
		const messages: AiMessage[] = [
			{ role: 'system', content: systemPrompt },
			{ role: 'user', content: businessContextBlock },
			{
				role: 'assistant',
				content: 'Entendido. Aplicaré el contexto, el tono, las reglas de brevedad y el formato de este negocio.'
			},
			...input.chatHistory.map((h) => ({
				role: (h.role === 'assistant' ? 'assistant' : 'user') as any,
				content: `${formatHistoryTimestamp(h.timestamp)}${h.text}`
			})),
			{ role: 'user', content: userMessageWithTime }
		];

		// 3. Loop agéntico de herramientas (máximo 10 pasos por turno)
		const MAX_TOOL_STEPS = 10;
		let toolExecuted: string | undefined = undefined;
		let lastToolArgs: any = undefined;
		let lastToolResultContent = '';
		let orderCreated: BotProcessOutput['orderCreated'] = undefined;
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
					variables: { ...resolvedFlow.variables }
				}
			: undefined;

		for (let step = 0; step < MAX_TOOL_STEPS; step++) {
			const stepResponse = await aiProvider.chat({
				messages,
				tools: currentTools,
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

			const toolCall = stepResponse.toolCalls[0];
			toolExecuted = toolCall.name;
			lastToolArgs = toolCall.arguments;
			let toolResultContent = '';

			if (toolCall.name === 'transition_flow' && resolvedFlow) {
				const args = toolCall.arguments || {};
				const targetType = args.target_type === 'flow' ? 'flow' : 'state';
				const targetId = String(args.target_id || '').trim();
				const incomingVars =
					args.variables && typeof args.variables === 'object' ? args.variables : {};

				const check = validateFlowTransition(
					allFlows,
					resolvedFlow.flow,
					resolvedFlow.state,
					targetType,
					targetId
				);

				if (!check.valid) {
					toolResultContent = JSON.stringify({
						exito: false,
						error: check.reason
					});
				} else {
					const mergedVars: Record<string, string> = { ...resolvedFlow.variables };
					for (const [k, v] of Object.entries(incomingVars)) {
						if (v !== undefined && v !== null) {
							mergedVars[k] = String(v);
						}
					}

					const nextFlowStatePayload: ChatAgentFlowState = {
						activeFlowId: check.nextFlow.id,
						currentStateId: check.nextState.id,
						variables: mergedVars,
						updatedAt: now.toISOString()
					};

					if (isSandbox) {
						currentSandboxFlowState = nextFlowStatePayload;
					} else {
						await agentFlowService.saveSessionFlowState(
							input.businessId,
							activeChannel,
							input.customerPhone,
							nextFlowStatePayload
						);
						getChatService().broadcast(input.businessId, {
							type: 'whatsapp:flow_state_updated',
							businessId: input.businessId,
							channel: activeChannel,
							phone: input.customerPhone,
							flowState: {
								phone: input.customerPhone,
								channel: activeChannel,
								flowId: check.nextFlow.id,
								flowName: check.nextFlow.name,
								stateId: check.nextState.id,
								stateName: check.nextState.name,
								updatedAt: nextFlowStatePayload.updatedAt
							}
						});
					}

					resolvedFlow = {
						flow: check.nextFlow,
						state: check.nextState,
						variables: mergedVars,
						wasReset: false
					};
					currentTools = buildToolsForResolvedFlow(resolvedFlow);

					if (flowTrace) {
						flowTrace = {
							...flowTrace,
							variables: mergedVars,
							transitionedTo: {
								flowId: check.nextFlow.id,
								flowName: check.nextFlow.name,
								stateId: check.nextState.id,
								stateName: check.nextState.name
							}
						};
					}

					toolResultContent = JSON.stringify({
						exito: true,
						nuevoFlujo: check.nextFlow.name,
						nuevoEstado: check.nextState.name,
						nuevoObjetivo: check.nextState.objective,
						transicionesPermitidas: formatTransitionsList(resolvedFlow),
						variables: mergedVars
					});
				}
			} else if (toolCall.name === 'get_catalog') {
				if (resolvedFlow?.state.catalogMode === 'none') {
					toolResultContent = JSON.stringify([]);
				} else {
					const { orderService } = getServices();
					const [allSalesProducts, availabilityMap] = await Promise.all([
						orderService.listSalesProducts(input.businessId),
						orderService.getProductAvailabilityMap(input.businessId)
					]);

					const allProducts = allSalesProducts.filter((p) => p.isActive);

					const stateAllowedIds =
						resolvedFlow?.state.catalogMode === 'selected'
							? new Set(resolvedFlow.state.allowedProductIds ?? [])
							: null;

					const products = stateAllowedIds
						? allProducts.filter((p) => stateAllowedIds.has(p.id))
						: allowedProductIds
							? allProducts.filter((p) => allowedProductIds.has(p.id))
							: allProducts;

					const catalogSummary = products.map((p) => {
						const tracksInventory = p.components.length > 0;
						const tracksDirect = hasDirectStockTracking(p);
						const avail = availabilityMap[p.id];

						let stockInmediato: number | null = null;
						let disponibilidadInmediata = 'Por encargo (sin límite de stock)';

						if (tracksInventory) {
							const shelf = avail?.shelfStock ?? getProductAvailableStock(p);
							const jit = avail?.maxProducibleNow ?? 0;
							const immediateCap = avail?.hasImmediateComponent ? jit : shelf + jit;
							stockInmediato = Math.max(0, Math.floor(immediateCap));

							if (stockInmediato <= 0) {
								disponibilidadInmediata = 'No hay disponibilidad inmediata (solo por encargo)';
							} else if (avail?.hasImmediateComponent || (shelf === 0 && jit > 0)) {
								disponibilidadInmediata = `Sí (hasta ${stockInmediato} al momento)`;
							} else if (shelf > 0 && jit > 0) {
								disponibilidadInmediata = `Sí (${shelf} en stock + hasta ${jit} al momento)`;
							} else {
								disponibilidadInmediata = `Sí (${stockInmediato} en stock)`;
							}
						} else if (tracksDirect || hasProductStockTracking(p)) {
							stockInmediato = Math.max(0, getProductAvailableStock(p));
							disponibilidadInmediata =
								stockInmediato > 0
									? `Sí (${stockInmediato} unidades en stock)`
									: 'Sin stock para entrega inmediata (solo por encargo)';
						}

						return {
							codigo: p.code,
							nombre: p.name,
							descripcion: p.description,
							precio: `${currency}${p.salePrice}`,
							stock_inmediato: stockInmediato,
							disponibilidad_inmediata: disponibilidadInmediata
						};
					});

					toolResultContent = JSON.stringify(catalogSummary);
				}
			} else if (toolCall.name === 'get_business_info') {
				toolResultContent = JSON.stringify({
					negocio: businessName,
					descripcion: business?.description || 'Venta de productos y atención al cliente',
					horarios: business?.openingHours || 'Consultar por mensaje',
					contacto: business?.whatsapp || '',
					moneda: currency,
					...(paymentInstructions ? { datosPago: paymentInstructions } : {})
				});
			} else if (toolCall.name === 'get_customer_orders') {
				const customerOrders = await db.query.orders.findMany({
					where: and(
						eq(orders.businessId, input.businessId),
						eq(orders.transactionId, input.customerPhone)
					),
					orderBy: [desc(orders.createdAt)],
					limit: 5
				});

				if (customerOrders.length === 0) {
					toolResultContent = JSON.stringify({
						pedidos: [],
						mensaje: 'Este cliente no tiene pedidos registrados todavía.'
					});
				} else {
					const enriched = await Promise.all(
						customerOrders.map(async (ord) => {
							const ordItems = await db.query.orderItems.findMany({
								where: eq(orderItems.orderId, ord.id)
							});
							const balance = Math.max(0, (ord.totalAmount || 0) - (ord.paidAmount || 0));
							return {
								numero: ord.orderNumber,
								estado: ORDER_STATUS_ES[ord.status] || ord.status,
								entrega: formatSmartDateTime(ord.deliveryDate),
								productos: ordItems.map((i) => `${i.quantity}x ${i.productName}`),
								total: `${currency}${(ord.totalAmount || 0).toLocaleString('es-AR')}`,
								pagado: `${currency}${(ord.paidAmount || 0).toLocaleString('es-AR')}`,
								saldoPendiente:
									ord.status === 'cancelled'
										? `${currency}0`
										: `${currency}${balance.toLocaleString('es-AR')}`
							};
						})
					);
					toolResultContent = JSON.stringify({ pedidos: enriched });
				}
			} else if (
				toolCall.name === 'upsert_order_draft' ||
				toolCall.name === 'create_unconfirmed_order'
			) {
				try {
					const args = toolCall.arguments || {};
					const { draftService, orderService } = getServices();
					const fullCatalog = (await orderService.listSalesProducts(input.businessId)).filter(
						(p) => p.isActive
					);
					const stateAllowedIds =
						resolvedFlow?.state.catalogMode === 'selected'
							? new Set(resolvedFlow.state.allowedProductIds ?? [])
							: null;
					const catalog =
						resolvedFlow?.state.catalogMode === 'none'
							? []
							: stateAllowedIds
								? fullCatalog.filter((p) => stateAllowedIds.has(p.id))
								: allowedProductIds
									? fullCatalog.filter((p) => allowedProductIds.has(p.id))
									: fullCatalog;

					const channel = input.channel || 'whatsapp';
					const sessionId = this.getDraftSessionId(channel, input.customerPhone);
					let currentSummary: any = null;
					let prevData: Record<string, any> = {};

					if (isSandbox) {
						prevData = {
							customerName: currentSandboxDraft?.customerName || '',
							deliveryDate: currentSandboxDraft?.deliveryDate || '',
							notes: currentSandboxDraft?.notes || '',
							lines: currentSandboxDraft?.items ?? []
						};
					} else {
						currentSummary = await draftService.getOrCreateActiveDraft(
							input.businessId,
							sessionId,
							`Pedido ${channelLabel} ${input.customerPhone}`
						);
						const existingEntry = currentSummary.draft.payload.entries.find(
							(e: any) => e.entityType === 'order'
						);
						prevData = existingEntry?.data || {};
					}

					const resolvedLines: Array<{
						salesProductId: string;
						productName: string;
						unitPrice: number;
						quantity: number;
						fulfillmentType: 'preorder' | 'immediate';
						notes?: string | null;
					}> = Array.isArray(prevData.lines) ? [...prevData.lines] : [];

					const unmatchedItems: string[] = [];

					if (Array.isArray(args.items) && args.items.length > 0) {
						const prevLinesSnapshot = [...resolvedLines];
						const shouldReplaceAll = args.replace_items === true;
						if (shouldReplaceAll) {
							resolvedLines.length = 0;
						}
						for (const item of args.items) {
							const rawQuery = String(item.product_code_or_name || '').trim();
							const search = rawQuery.toLowerCase();
							if (!search) continue;

							const searchNumbers = search.match(/\d+/g) ?? [];
							const matchesNumbers = (productNameLower: string) =>
								searchNumbers.every((num) => productNameLower.includes(num));

							const found =
								catalog.find(
									(p) =>
										p.code.toLowerCase() === search || p.name.toLowerCase().trim() === search
								) ??
								catalog.find((p) => {
									const nameLower = p.name.toLowerCase();
									if (!matchesNumbers(nameLower)) return false;
									return nameLower.includes(search) || search.includes(nameLower);
								});

							if (!found) {
								unmatchedItems.push(rawQuery);
								continue;
							}

							if (found) {
								const rawQty = item.quantity !== undefined ? Number(item.quantity) : 1;
								const qty = Number.isFinite(rawQty) ? rawQty : 1;

								if (qty <= 0) {
									for (let idx = resolvedLines.length - 1; idx >= 0; idx--) {
										if (resolvedLines[idx].salesProductId === found.id) {
											resolvedLines.splice(idx, 1);
										}
									}
									continue;
								}

								const prevMatch = prevLinesSnapshot.find((p) => p.salesProductId === found.id);
								const itemNotes =
									typeof item.notes === 'string' && item.notes.trim()
										? item.notes.trim()
										: prevMatch?.notes ?? null;

								const nextLine = {
									salesProductId: found.id,
									productName: found.name,
									unitPrice: found.salePrice,
									quantity: qty,
									fulfillmentType: (
										args.delivery_date || prevData.deliveryDate ? 'preorder' : 'immediate'
									) as 'preorder' | 'immediate',
									notes: itemNotes
								};

								if (shouldReplaceAll) {
									resolvedLines.push(nextLine);
								} else {
									const existingIdx = resolvedLines.findIndex(
										(l) => l.salesProductId === found.id
									);
									if (existingIdx >= 0) {
										resolvedLines[existingIdx] = nextLine;
									} else {
										resolvedLines.push(nextLine);
									}
								}
							}
						}
					}

					const mergedData = {
						customerName: args.customer_name || prevData.customerName || '',
						deliveryDate: args.delivery_date || prevData.deliveryDate || '',
						notes: args.notes || prevData.notes || '',
						lines: resolvedLines
					};

					const estimatedTotal = resolvedLines.reduce(
						(acc, l) => acc + (l.unitPrice || 0) * (l.quantity || 1),
						0
					);

					const missingFields: string[] = [];
					if (resolvedLines.length === 0) missingFields.push('productos y cantidades');
					if (!mergedData.deliveryDate) missingFields.push('fecha y horario de entrega/retiro');
					if (!mergedData.customerName) missingFields.push('nombre completo del cliente');

					const readyForPayment = missingFields.length === 0 && unmatchedItems.length === 0;
					let draftIdOut = 'sandbox-draft';

					if (isSandbox) {
						currentSandboxDraft = {
							draftId: 'sandbox-draft',
							sessionId,
							phone: input.customerPhone,
							channel,
							customerName: mergedData.customerName,
							deliveryDate: mergedData.deliveryDate,
							notes: mergedData.notes,
							items: resolvedLines,
							estimatedTotal,
							missingFields,
							readyForPayment,
							updatedAt: now.toISOString()
						};
					} else {
						draftIdOut = currentSummary.draft.id;
						const upserted = await draftService.upsertEntry({
							businessId: input.businessId,
							draftId: currentSummary.draft.id,
							sessionId,
							entryId: 'order-1',
							entityType: 'order',
							action: 'create',
							data: mergedData,
							merge: false
						});

						if (sessionChatId) {
							await db
								.update(drafts)
								.set({ chatSessionId: sessionChatId })
								.where(eq(drafts.id, currentSummary.draft.id))
								.catch(() => {});
						}

						const liveDraftSummary = this.buildDraftSummaryFromRecord(
							upserted.summary.draft as any,
							channel,
							input.customerPhone
						);
						if (liveDraftSummary) {
							getChatService().broadcast(input.businessId, {
								type: 'whatsapp:draft_updated',
								businessId: input.businessId,
								channel,
								phone: input.customerPhone,
								draft: liveDraftSummary
							});
						}
					}

					toolResultContent = JSON.stringify({
						exito: unmatchedItems.length === 0,
						draftId: draftIdOut,
						customerName: mergedData.customerName || null,
						deliveryDate: mergedData.deliveryDate || null,
						notes: mergedData.notes || null,
						items: resolvedLines.map((l) => ({
							producto: l.productName,
							cantidad: l.quantity,
							subtotal: `${currency}${(l.unitPrice * l.quantity).toLocaleString('es-AR')}`,
							...(l.notes ? { notas: l.notes } : {})
						})),
						...(unmatchedItems.length > 0
							? {
									unmatchedItems,
									availableProducts: catalog.map((p) => p.name)
								}
							: {}),
						estimatedTotal: `${currency}${estimatedTotal.toLocaleString('es-AR')}`,
						missingFields,
						readyForPayment,
						paymentInstructions: paymentInstructions || null
					});
				} catch (err: any) {
					toolResultContent = JSON.stringify({
						exito: false,
						error: err.message
					});
				}
			} else if (toolCall.name === 'finalize_order_draft') {
				try {
					if (isSandbox) {
						if (!currentSandboxDraft || currentSandboxDraft.items.length === 0) {
							toolResultContent = JSON.stringify({
								exito: false,
								error: 'No hay un borrador activo con productos para finalizar.'
							});
						} else {
							const totalFormatted = `${currency}${currentSandboxDraft.estimatedTotal.toLocaleString('es-AR')}`;
							const simName = currentSandboxDraft.customerName || input.customerName || '';
							currentSandboxDraft = null;
							toolResultContent = JSON.stringify({
								exito: true,
								simulado: true,
								mensaje: `[Simulación] Comprobante recibido${simName ? ` de ${simName}` : ''} por ${totalFormatted}. Orden registrada para confirmación humana.`
							});
						}
					} else {
						const finalized = await this.finalizeDraftOnPaymentProof({
							businessId: input.businessId,
							channel: input.channel || 'whatsapp',
							customerPhone: input.customerPhone,
							customerName: input.customerName
						});
						if (finalized.orderCreated) {
							orderCreated = finalized.orderCreated;
						}
						toolResultContent = JSON.stringify({
							exito: true,
							fromDraft: finalized.fromDraft,
							orderCreated: finalized.orderCreated ?? null,
							mensaje: finalized.replyText
						});
					}
				} catch (err: any) {
					toolResultContent = JSON.stringify({
						exito: false,
						error: err.message
					});
				}
			} else if (toolCall.name === 'request_human_attention') {
				try {
					const args = toolCall.arguments || {};
					const reason = String(args.reason || 'Solicitud de atención humana').trim();
					const pauseBot = args.pause_bot !== false;

					if (isSandbox) {
						toolResultContent = JSON.stringify({
							exito: true,
							simulado: true,
							botPaused: pauseBot,
							reason,
							mensaje: `[Simulación] Conversación derivada a atención humana (${reason}).`
						});
					} else {
						const channel = input.channel || 'whatsapp';
						if (pauseBot) {
							await getChatService().setSessionBotPaused(
								input.businessId,
								input.customerPhone,
								true,
								channel
							);
						}
						getChatService().broadcast(input.businessId, {
							type: 'whatsapp:human_attention_requested',
							businessId: input.businessId,
							channel,
							phone: input.customerPhone,
							senderName: input.customerName || input.customerPhone,
							reason,
							botPaused: pauseBot
						});
						void getPushNotificationService().notifyIncomingMessage({
							businessId: input.businessId,
							customerPhone: input.customerPhone,
							senderName: input.customerName || input.customerPhone,
							text: `[Atención humana requerida] ${reason}`
						});
						toolResultContent = JSON.stringify({
							exito: true,
							botPaused: pauseBot,
							reason
						});
					}
				} catch (err: any) {
					toolResultContent = JSON.stringify({
						exito: false,
						error: err.message
					});
				}
			}

			lastToolResultContent = toolResultContent;
			const assistantActionText =
				stepResponse.content?.trim() ||
				(toolCall.name === 'transition_flow'
					? 'Avanzando al siguiente paso de atención...'
					: (getBotToolDefinition(toolCall.name)?.progressText ?? 'Procesando el pedido...'));

			messages.push({
				role: 'assistant',
				content: assistantActionText
			});

			let toolPromptInstruction = '';
			const registryInstruction = getBotToolDefinition(toolCall.name)?.resultInstruction;
			if (registryInstruction) {
				const stateReminder = resolvedFlow
					? ` Respeta siempre el objetivo del estado actual ("${resolvedFlow.state.objective}") y no inventes productos o variantes fuera del resultado devuelto.`
					: '';
				toolPromptInstruction = `[Resultado del sistema para ${toolCall.name}]:\n${toolResultContent}\n\nInstrucción: ${registryInstruction}${stateReminder}`;
			} else if (toolCall.name === 'transition_flow') {
				toolPromptInstruction = `[Resultado del sistema para transition_flow]:\n${toolResultContent}\n\nInstrucción: La conversación pasó al nuevo estado indicado arriba (con sus herramientas y transiciones actualizadas). Si aún falta procesar datos del último mensaje del cliente (como guardar productos/fecha/nombre en el borrador), ejecuta la herramienta correspondiente ahora; si no, responde directamente al cliente cumpliendo el nuevoObjetivo sin mencionar estados internos.`;
			} else if (toolCall.name === 'upsert_order_draft') {
				let draftParsed: any = null;
				try {
					draftParsed = JSON.parse(toolResultContent);
				} catch {}
				if (Array.isArray(draftParsed?.unmatchedItems) && draftParsed.unmatchedItems.length > 0) {
					toolPromptInstruction = `[Resultado del sistema para upsert_order_draft]:\n${toolResultContent}\n\nInstrucción: ATENCIÓN: Los siguientes productos NO existen en el catálogo: ${draftParsed.unmatchedItems.join(', ')}. NO los confirmes ni digas que están disponibles. Infórmale brevemente al cliente que no disponemos de esa opción y ofrécele únicamente los productos reales listados en availableProducts.`;
				} else if (resolvedFlow) {
					toolPromptInstruction = `[Resultado del sistema para upsert_order_draft]:\n${toolResultContent}\n\nInstrucción: El borrador se actualizó. Prioriza el objetivo obligatorio del estado actual ("${resolvedFlow.state.objective}"): revisa si falta algún dato, nota o especificación pedida en ese objetivo (verificando los campos notes del borrador y de cada ítem) o algún campo en missingFields. Si falta algo, haz 1 pregunta breve por el siguiente dato faltante y NO muestres el resumen final ni cierres el pedido todavía. Solo cuando se cumpla TODO el objetivo del estado y readyForPayment sea true, llama a transition_flow (si corresponde) o presenta el resumen final usando exactamente los ítems y el estimatedTotal devueltos arriba.`;
				} else if (draftParsed?.readyForPayment) {
					toolPromptInstruction = `[Resultado del sistema para upsert_order_draft]:\n${toolResultContent}\n\nInstrucción: El borrador ya está COMPLETO (readyForPayment = true). Muestra el **Resumen de tu pedido** usando exactamente los ítems y el estimatedTotal devueltos arriba, incluye los datos de pago/seña y pídele al cliente que envíe **"comprobante"** al transferir.`;
				} else {
					const firstMissing = draftParsed?.missingFields?.[0] ?? 'el dato faltante';
					toolPromptInstruction = `[Resultado del sistema para upsert_order_draft]:\n${toolResultContent}\n\nInstrucción: El borrador se guardó parcialmente. Pregúntale al cliente ÚNICAMENTE por: ${firstMissing} en 1 oración breve.`;
				}
			} else if (toolCall.name === 'create_unconfirmed_order') {
				toolPromptInstruction = `[Resultado del sistema para create_unconfirmed_order]:\n${toolResultContent}\n\nInstrucción: Confirma al cliente que su pedido fue registrado con el número de orden y monto total.`;
			} else {
				toolPromptInstruction = `[Resultado del sistema para ${toolCall.name}]:\n${toolResultContent}\n\nInstrucción: Responde amablemente al cliente utilizando esta información.`;
			}

			messages.push({
				role: 'user',
				content: toolPromptInstruction
			});
		}

		if (
			toolExecuted &&
			(!finalReply ||
				finalReply.includes('[Ejecutando') ||
				finalReply.toLowerCase().includes('no tengo acceso a un catálogo'))
		) {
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
						finalReply = `**Catálogo disponible:**\n${list}\n\n¿Qué producto te gustaría encargar?`;
					} else {
						finalReply = 'Por el momento no tenemos productos activos en el catálogo.';
					}
				} catch {
					finalReply = '¿Qué producto te gustaría consultar o encargar?';
				}
			} else if (
				toolExecuted === 'upsert_order_draft' ||
				toolExecuted === 'create_unconfirmed_order'
			) {
				try {
					const parsed = JSON.parse(lastToolResultContent);
					if (parsed?.readyForPayment) {
						finalReply = `**Resumen de tu pedido:**\n**Total estimado:** ${parsed.estimatedTotal}${parsed.paymentInstructions ? `\n${parsed.paymentInstructions}` : ''}\n\nCuando realices el pago, responde **"comprobante"** para confirmar tu pedido.`;
					} else if (Array.isArray(parsed?.missingFields) && parsed.missingFields.length > 0) {
						finalReply = `Anotado. Para completar tu pedido, ¿me indicas ${parsed.missingFields[0]}?`;
					}
				} catch {
					finalReply = 'Anotado. Seguimos armando tu pedido.';
				}
			} else if (toolExecuted === 'transition_flow') {
				finalReply =
					'¡Perfecto! Para continuar con tu pedido, confírmame los productos, cantidades, fecha/hora de entrega y tu nombre.';
			} else {
				finalReply = '¡Listo! ¿En qué más te puedo ayudar?';
			}
		}

		const computedTotal =
			accTotalTokens > 0 ? accTotalTokens : accInputTokens + accOutputTokens;

		await recordAiUsage({
			businessId: input.businessId,
			source: 'bot',
			sessionId: `bot:${input.channel || 'whatsapp'}:${input.customerPhone}`,
			operation: 'bot_chat',
			promptPreview: input.messageText,
			toolsUsed: toolExecuted ? [toolExecuted] : [],
			rounds: toolExecuted ? 2 : 1,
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

// Singleton
let _ecommerceBotService: EcommerceBotService | null = null;
export function getEcommerceBotService(): EcommerceBotService {
	if (!_ecommerceBotService) {
		_ecommerceBotService = new EcommerceBotService();
	}
	return _ecommerceBotService;
}
