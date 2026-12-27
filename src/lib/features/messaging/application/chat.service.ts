import { eq, and, isNotNull } from 'drizzle-orm';
import { getDb } from '#lib/server/db/index';
import { businesses, orders, orderItems, chatSessions } from '#lib/server/db/schema';
import {
	DEFAULT_BUSINESS_TIMEZONE,
	JOB_QUEUES,
	type DomainEventBus,
	type IJobQueue
} from '#lib/shared/kernel';
import { getServices } from '#lib/server/container';
import { getEcommerceBotService } from '#lib/features/ai/application/ecommerce-bot.service';
import {
	normalizeBotResponseDelaySeconds,
	normalizeManualReplyPauseMinutes
} from '#lib/features/ai/domain/bot-config.entity';
import {
	isBotPauseActive,
	resolveBotPauseUntil,
	type BotPauseMode
} from '../domain/bot-pause.utils';
import { sliceHistoryByBlocks } from '#lib/features/ai/domain/prompt-cache.utils';
import {
	contactsMatch,
	type ChatMessage,
	type ChatMessageKey,
	type MessagingChannelId,
	type RealtimeChatEvent
} from '../domain/chat.entity';
import type { ChatRepository } from '../domain/chat.repository';
import type {
	ChatActorInfo,
	ChatEvent,
	CreateChatEventInput
} from '../domain/chat-event.entity';
import type { IChatEventRepository } from '../domain/chat-event.repository';
import type { MessagingChannelPort } from '../domain/messaging-channel.port';
import type { IBotProcessorPort } from '../domain/bot-processor.port';
import type { DraftService } from '#lib/features/drafts/application/draft.service';
import type { OrderService } from '#lib/features/orders/application/order.service';
import type { CustomerService } from '#lib/features/customers/application/customer.service';
import { DrizzleChatRepository } from '../infrastructure/drizzle-chat.repository';
import { DrizzleChatEventRepository } from '../infrastructure/drizzle-chat-event.repository';
import { getPublishedFlowView, resolveActiveStateForTurn } from '#lib/features/ai/domain/agent-flow.entity';
import { runStateOnMessageHooks } from '#lib/features/ai/application/state-lifecycle-runner';
import { DrizzleAgentFlowRepository } from '#lib/features/ai/infrastructure/drizzle-agent-flow.repository';
import { AgentFlowService } from '#lib/features/ai/application/agent-flow.service';

export interface BotDebouncedReplyJob {
	businessId: string;
	channel: MessagingChannelId;
	customerPhone: string;
	customerName: string;
	remoteHandle?: string;
}

export interface ChatServiceDeps {
	eventBus?: DomainEventBus;
	getBotProcessor?: () => IBotProcessorPort;
	jobQueue?: IJobQueue;
	chatEventRepository?: IChatEventRepository;
	getDraftService?: () => DraftService;
	getOrderService?: () => OrderService;
	getCustomerService?: () => CustomerService;
}

export class ChatService {
	private adapters = new Map<MessagingChannelId, MessagingChannelPort>();
	private listenersByBusiness = new Map<string, Set<(event: RealtimeChatEvent) => void>>();
	private botDebounceTimers = new Map<string, NodeJS.Timeout>();
	private debounceGen = new Map<string, number>();
	private inFlightBotKeys = new Set<string>();
	private pendingReschedule = new Map<string, Parameters<ChatService['scheduleBotResponse']>[0]>();
	private eventBus?: DomainEventBus;
	private getBotProcessor?: () => IBotProcessorPort;
	private jobQueue?: IJobQueue;
	private chatEventRepository?: IChatEventRepository;
	private getDraftService?: () => DraftService;
	private getOrderService?: () => OrderService;
	private getCustomerService?: () => CustomerService;

	constructor(
		private readonly chatRepository: ChatRepository = new DrizzleChatRepository(),
		deps?: ChatServiceDeps
	) {
		this.eventBus = deps?.eventBus;
		this.getBotProcessor = deps?.getBotProcessor;
		this.jobQueue = deps?.jobQueue;
		this.chatEventRepository = deps?.chatEventRepository;
		this.getDraftService = deps?.getDraftService;
		this.getOrderService = deps?.getOrderService;
		this.getCustomerService = deps?.getCustomerService;
	}

	configureDependencies(deps: ChatServiceDeps): void {
		if (deps.eventBus) this.eventBus = deps.eventBus;
		if (deps.getBotProcessor) this.getBotProcessor = deps.getBotProcessor;
		if (deps.jobQueue) this.jobQueue = deps.jobQueue;
		if (deps.chatEventRepository) this.chatEventRepository = deps.chatEventRepository;
		if (deps.getDraftService) this.getDraftService = deps.getDraftService;
		if (deps.getOrderService) this.getOrderService = deps.getOrderService;
		if (deps.getCustomerService) this.getCustomerService = deps.getCustomerService;
	}

	private getChatEventRepo(): IChatEventRepository {
		return this.chatEventRepository ?? new DrizzleChatEventRepository(getDb());
	}

	async recordChatEvent(
		input: Omit<CreateChatEventInput, 'sessionId'> & { sessionId?: string | null }
	): Promise<ChatEvent | null> {
		try {
			const channel: MessagingChannelId = input.channel || 'whatsapp';
			const cleanContact =
				channel === 'whatsapp'
					? input.customerPhone.replace(/\D/g, '') || input.customerPhone.trim()
					: input.customerPhone.trim();
			const sessionId =
				input.sessionId ||
				(await this.chatRepository.getOrCreateSession(
					input.businessId,
					cleanContact,
					undefined,
					channel
				));
			const event = await this.getChatEventRepo().create({
				...input,
				sessionId,
				channel,
				customerPhone: cleanContact
			});
			this.broadcast(input.businessId, {
				type: 'chat:event_created',
				businessId: input.businessId,
				channel,
				phone: cleanContact,
				event
			});
			return event;
		} catch (err) {
			console.warn('[ChatService] No se pudo registrar evento de chat:', err);
			return null;
		}
	}

	async listChatEvents(businessId: string, limit = 400): Promise<ChatEvent[]> {
		return this.getChatEventRepo().listByBusiness(businessId, limit);
	}

	async listContactChatEvents(
		businessId: string,
		customerPhone: string,
		channel?: MessagingChannelId,
		limit = 200
	): Promise<ChatEvent[]> {
		return this.getChatEventRepo().listByContact(businessId, customerPhone, channel, limit);
	}

	registerChannelAdapter(adapter: MessagingChannelPort): void {
		this.adapters.set(adapter.channelId, adapter);
	}

	getChannelAdapter(channel: MessagingChannelId = 'whatsapp'): MessagingChannelPort | undefined {
		return this.adapters.get(channel);
	}

	subscribe(businessId: string, listener: (event: RealtimeChatEvent) => void): () => void {
		let set = this.listenersByBusiness.get(businessId);
		if (!set) {
			set = new Set();
			this.listenersByBusiness.set(businessId, set);
		}
		set.add(listener);
		return () => {
			set?.delete(listener);
		};
	}

	broadcast(businessId: string, event: RealtimeChatEvent): void {
		const set = this.listenersByBusiness.get(businessId);
		if (!set) return;
		for (const listener of set) {
			try {
				listener(event);
			} catch (err) {
				console.error('[ChatService] Error en listener SSE:', err);
			}
		}
	}

	private getTimerKey(
		businessId: string,
		contactId: string,
		channel: MessagingChannelId = 'whatsapp'
	): string {
		const cleanContact =
			channel === 'whatsapp' ? contactId.replace(/\D/g, '') || contactId : contactId.trim();
		return `${businessId}:${channel}:${cleanContact}`;
	}

	/**
	 * Cancela cualquier respuesta programada del bot para un contacto (ej. cuando un humano interviene).
	 */
	cancelPendingBotResponse(
		businessId: string,
		contactId: string,
		channel: MessagingChannelId = 'whatsapp'
	): void {
		const timerKey = this.getTimerKey(businessId, contactId, channel);
		this.debounceGen.set(timerKey, (this.debounceGen.get(timerKey) ?? 0) + 1);
		this.pendingReschedule.delete(timerKey);
		const pendingTimer = this.botDebounceTimers.get(timerKey);
		if (pendingTimer) {
			clearTimeout(pendingTimer);
			this.botDebounceTimers.delete(timerKey);
			console.log(
				`[ChatService] Intervención humana en ${channel} (${contactId}). Cancelando respuesta programada del bot.`
			);
		}
		if (this.jobQueue?.isStarted()) {
			void this.jobQueue.cancelByKey(JOB_QUEUES.BOT_DEBOUNCED_REPLY, timerKey).catch((err) => {
				console.warn('[ChatService] No se pudo cancelar job de debounce pendiente:', err);
			});
		}
	}

	/**
	 * Programa la respuesta del bot de IA con debounce estandarizado de 10 segundos.
	 * Agrupa ráfagas de N mensajes consecutivos (ej. 30 mensajes) en UNA sola llamada al LLM,
	 * con protección contra condiciones de carrera y mensajes recibidos mientras el bot responde.
	 */
	scheduleBotResponse(params: {
		businessId: string;
		channel: MessagingChannelId;
		customerPhone: string;
		customerName: string;
		remoteHandle?: string;
		getRecentMessages?: () => ChatMessage[];
		onOrderCreated?: (order: any) => void;
	}): void {
		const { businessId, channel, customerPhone, customerName } = params;
		const cleanContact =
			channel === 'whatsapp' ? customerPhone.replace(/\D/g, '') || customerPhone : customerPhone.trim();
		const timerKey = this.getTimerKey(businessId, cleanContact, channel);

		// Cancelar sincrónicamente cualquier timer anterior e incrementar generación (evita races en ráfagas)
		const gen = (this.debounceGen.get(timerKey) ?? 0) + 1;
		this.debounceGen.set(timerKey, gen);

		const existingTimer = this.botDebounceTimers.get(timerKey);
		if (existingTimer) {
			clearTimeout(existingTimer);
			this.botDebounceTimers.delete(timerKey);
		}

		// Si ya hay una ejecución del LLM en vuelo para este chat, encolar un único re-análisis al terminar
		if (this.inFlightBotKeys.has(timerKey)) {
			this.pendingReschedule.set(timerKey, params);
			console.log(
				`[ChatService] Mensaje recibido mientras el bot procesaba (${channel} ${cleanContact}). Se agrupará al finalizar.`
			);
			return;
		}

		(async () => {
			try {
				const db = getDb();
				const biz = await db.query.businesses.findFirst({
					where: eq(businesses.id, businessId)
				});
				const botConfig = biz?.settings?.integrations?.bot;

				if (!botConfig?.enabled) return;

				await this.triggerCurrentStateOnMessageHooks({
					businessId,
					businessSettings: biz?.settings,
					channel,
					cleanContact,
					customerName,
					getRecentMessages: params.getRecentMessages
				}).catch((err) => {
					console.error('[ChatService] Error ejecutando onMessage hooks:', err);
				});

				// Verificar si un humano tomó control (pausó el bot) en esta conversación puntual
				if (await this.isSessionPauseActiveOrExpire(businessId, cleanContact, channel)) {
					console.log(
						`[ChatService] Bot pausado por control humano en ${channel} (${cleanContact}). Omitiendo respuesta automática.`
					);
					return;
				}

				// Si llegó un mensaje más nuevo mientras consultábamos BD, abortar esta invocación obsoleta
				if (this.debounceGen.get(timerKey) !== gen) {
					return;
				}

				const delaySeconds = normalizeBotResponseDelaySeconds(botConfig.responseDelaySeconds);
				const delayMs = delaySeconds * 1000;

				// Si hay cola durable activa (pg-boss / InMemoryJobQueue) y no hay callbacks en memoria,
				// delegamos el debounce a la cola para que sobreviva a reinicios y respete fairness por negocio.
				const canUseDurableQueue =
					this.jobQueue?.isStarted() &&
					!params.getRecentMessages &&
					!params.onOrderCreated;

				if (canUseDurableQueue && this.jobQueue) {
					await this.jobQueue.cancelByKey(JOB_QUEUES.BOT_DEBOUNCED_REPLY, timerKey);
					if (this.debounceGen.get(timerKey) !== gen) {
						return;
					}
					await this.jobQueue.enqueue<BotDebouncedReplyJob>(
						JOB_QUEUES.BOT_DEBOUNCED_REPLY,
						{
							businessId,
							channel,
							customerPhone: cleanContact,
							customerName,
							remoteHandle: params.remoteHandle
						},
						{
							startAfterSeconds: delaySeconds,
							singletonKey: timerKey,
							groupId: businessId,
							priority: 5,
							retryLimit: 2,
							retryDelaySeconds: 10,
							retryBackoff: true
						}
					);
					console.log(
						`[ChatService] Debounce encolado en ${this.jobQueue.backend} (${delaySeconds}s) en ${channel} para "${customerName}" (${cleanContact}).`
					);
					return;
				}

				console.log(
					`[ChatService] Ventana de agrupación (${delaySeconds}s) reiniciada en ${channel} para "${customerName}" (${cleanContact}).`
				);

				const timer = setTimeout(async () => {
					this.botDebounceTimers.delete(timerKey);
					if (this.debounceGen.get(timerKey) !== gen) return;

					this.inFlightBotKeys.add(timerKey);
					try {
						await this.processDebouncedBotResponse({
							...params,
							botConfig
						});
					} finally {
						this.inFlightBotKeys.delete(timerKey);
						const queued = this.pendingReschedule.get(timerKey);
						if (queued) {
							this.pendingReschedule.delete(timerKey);
							this.scheduleBotResponse(queued);
						}
					}
				}, delayMs);

				this.botDebounceTimers.set(timerKey, timer);
			} catch (err) {
				console.error('[ChatService] Error programando bot con debounce:', err);
			}
		})();
	}

	/**
	 * Ejecutado por el worker de `bot.debounced_reply` al vencerse la ventana de debounce.
	 * Re-valida en BD que el bot siga habilitado y no pausado por un humano antes de llamar al LLM.
	 */
	async executeQueuedBotReply(job: BotDebouncedReplyJob): Promise<void> {
		const { businessId, channel, customerPhone, customerName, remoteHandle } = job;
		const cleanContact =
			channel === 'whatsapp' ? customerPhone.replace(/\D/g, '') || customerPhone : customerPhone.trim();
		const timerKey = this.getTimerKey(businessId, cleanContact, channel);

		const db = getDb();
		const biz = await db.query.businesses.findFirst({
			where: eq(businesses.id, businessId)
		});
		const botConfig = biz?.settings?.integrations?.bot;
		if (!botConfig?.enabled) return;

		if (await this.isSessionPauseActiveOrExpire(businessId, cleanContact, channel)) {
			console.log(
				`[ChatService] Bot pausado por control humano en ${channel} (${cleanContact}). Abortando job de debounce.`
			);
			return;
		}

		this.inFlightBotKeys.add(timerKey);
		try {
			await this.processDebouncedBotResponse({
				businessId,
				channel,
				customerPhone: cleanContact,
				customerName,
				remoteHandle,
				botConfig
			});
		} finally {
			this.inFlightBotKeys.delete(timerKey);
			const queued = this.pendingReschedule.get(timerKey);
			if (queued) {
				this.pendingReschedule.delete(timerKey);
				this.scheduleBotResponse(queued);
			}
		}
	}

	private async processDebouncedBotResponse(params: {
		businessId: string;
		channel: MessagingChannelId;
		customerPhone: string;
		customerName: string;
		remoteHandle?: string;
		botConfig: any;
		getRecentMessages?: () => ChatMessage[];
		onOrderCreated?: (order: any) => void;
	}): Promise<void> {
		const {
			businessId,
			channel,
			customerPhone,
			customerName,
			remoteHandle,
			botConfig,
			getRecentMessages,
			onOrderCreated
		} = params;

		const adapter = this.getChannelAdapter(channel);

		try {
			// 1. Obtener mensajes del contacto (de memoria del adaptador o desde BD)
			const allMsgs = getRecentMessages
				? getRecentMessages()
				: await this.chatRepository.getConversationsWithMessages(businessId, channel);

			const contactMsgs = allMsgs.filter((m) => contactsMatch(m.from, customerPhone));
			if (contactMsgs.length === 0) return;

			// 2. Mensajes consecutivos del cliente desde nuestra última respuesta
			const lastAssistantIndex = contactMsgs.findIndex((m) => m.fromMe);
			const unrepliedUserMsgs = (
				lastAssistantIndex === -1 ? contactMsgs : contactMsgs.slice(0, lastAssistantIndex)
			)
				.filter((m) => !m.fromMe)
				.reverse();

			if (unrepliedUserMsgs.length === 0) return;

			let imageCount = 0;
			let audioCount = 0;
			let videoCount = 0;
			const textParts: string[] = [];

			for (const m of unrepliedUserMsgs) {
				const atts = m.key?.attachments ?? [];
				const msgImages = atts.filter((a) => a.type === 'image').length;
				const msgAudios =
					atts.filter((a) => a.type === 'audio').length || (m.key?.isAudioTranscript ? 1 : 0);
				const msgVideos = atts.filter((a) => a.type === 'video').length;
				imageCount += msgImages;
				audioCount += msgAudios;
				videoCount += msgVideos;

				const raw = m.text.trim();
				// Si el mensaje era únicamente el fallback "[Imagen]", evitamos duplicarlo al agregar el metadato semántico
				if (msgImages > 0 && /^(\[Imagen\]\s*)+$/i.test(raw)) {
					continue;
				}
				if (raw) textParts.push(raw);
			}

			if (imageCount > 0) {
				textParts.push(
					imageCount === 1
						? '[El cliente adjuntó 1 imagen (solo metadato, la IA no procesa la imagen)]'
						: `[El cliente adjuntó ${imageCount} imágenes (solo metadato, la IA no procesa las imágenes)]`
				);
			}
			if (textParts.length === 0 && videoCount > 0) {
				textParts.push(
					videoCount === 1 ? '[El cliente adjuntó 1 video]' : `[El cliente adjuntó ${videoCount} videos]`
				);
			}
			if (textParts.length === 0 && audioCount > 0) {
				textParts.push(
					audioCount === 1 ? '[El cliente adjuntó 1 audio]' : `[El cliente adjuntó ${audioCount} audios]`
				);
			}

			const combinedText = textParts.join('\n').trim();

			if (!combinedText && imageCount === 0 && audioCount === 0 && videoCount === 0) return;

			// 3. Historial conversacional previo recortado por bloques (preserva prefijo para caché de Gemini)
			const fullPriorHistory = (
				lastAssistantIndex === -1 ? [] : contactMsgs.slice(lastAssistantIndex)
			).reverse();
			const historySource = sliceHistoryByBlocks(fullPriorHistory, 20, 10);

			const chatHistory: Array<{ role: 'user' | 'assistant'; text: string; timestamp?: number }> = [];
			for (const msg of historySource) {
				const role = msg.fromMe ? ('assistant' as const) : ('user' as const);
				const text = msg.text.trim();
				if (!text) continue;
				chatHistory.push({ role, text, timestamp: msg.timestamp });
			}

			// 4. Simular presencia humana ("Escribiendo...") en el canal si lo soporta
			if (adapter?.sendPresenceUpdate) {
				await adapter
					.sendPresenceUpdate(businessId, customerPhone, 'composing', remoteHandle)
					.catch(() => {});
			}

			console.log(
				`[ChatService] Procesando mensajes acumulados (${channel}) de "${customerName}" (${customerPhone}):\n"${combinedText}"`
			);

			// 5. Resolver nombre autoritativo del cliente (cliente registrado -> sesión -> perfil webhook)
			let resolvedCustomerName = customerName;
			try {
				const registered = await getServices().customerService.findCustomerByPhone(
					businessId,
					customerPhone
				);
				if (registered?.name && /[a-zA-Z\u00C0-\u024F]/.test(registered.name)) {
					resolvedCustomerName = registered.name;
				} else {
					const db = getDb();
					const sessionRow = await db.query.chatSessions.findFirst({
						where: and(
							eq(chatSessions.businessId, businessId),
							eq(chatSessions.channel, channel),
							eq(chatSessions.customerPhone, customerPhone)
						),
						columns: { customerName: true }
					});
					if (
						sessionRow?.customerName &&
						sessionRow.customerName.trim() &&
						sessionRow.customerName.trim() !== customerPhone
					) {
						resolvedCustomerName = sessionRow.customerName.trim();
					}
				}
			} catch {}

			// 6. Ejecutar el servicio de Bot de IA agnóstico al canal
			const triggerMessageId = unrepliedUserMsgs[unrepliedUserMsgs.length - 1]?.id ?? null;
			const botService = this.getBotProcessor ? this.getBotProcessor() : getEcommerceBotService();
			const botOutput = await botService.processMessage({
				businessId,
				channel,
				customerPhone,
				customerName: resolvedCustomerName,
				messageText: combinedText,
				chatHistory,
				customSystemPrompt: botConfig?.systemPrompt,
				incomingMedia: { imageCount, audioCount, videoCount },
				triggerMessageId
			});

			// 7. Pausar presencia y enviar respuesta por el adaptador del canal
			if (adapter?.sendPresenceUpdate) {
				await adapter
					.sendPresenceUpdate(businessId, customerPhone, 'paused', remoteHandle)
					.catch(() => {});
			}

			if (botOutput.replyText && adapter) {
				await adapter.sendMessage(businessId, customerPhone, botOutput.replyText, true);
			}

			if (botOutput.orderCreated) {
				const db = getDb();
				const fullOrder = await db.query.orders.findFirst({
					where: eq(orders.id, botOutput.orderCreated.orderId)
				});
				const items = await db.query.orderItems.findMany({
					where: eq(orderItems.orderId, botOutput.orderCreated.orderId)
				});

				const enrichedOrder = {
					...(fullOrder || botOutput.orderCreated),
					items: items || []
				};

				onOrderCreated?.(enrichedOrder);
				if (!(botOutput.orderCreated as any)?.alreadyBroadcasted) {
					this.broadcast(businessId, {
						type: 'whatsapp:unconfirmed_order_created',
						businessId,
						channel,
						phone: customerPhone,
						order: enrichedOrder
					});
				}
			}
		} catch (err) {
			console.error('[ChatService] Error ejecutando bot de IA tras espera humana:', err);
		}
	}

	async sendMessage(
		businessId: string,
		toContact: string,
		text: string,
		channel: MessagingChannelId = 'whatsapp',
		isBot = false,
		actor?: ChatActorInfo
	): Promise<ChatMessage> {
		this.cancelPendingBotResponse(businessId, toContact, channel);
		const adapter = this.getChannelAdapter(channel);
		if (!adapter) {
			throw new Error(`No hay un adaptador registrado para el canal "${channel}".`);
		}
		const sent = await adapter.sendMessage(businessId, toContact, text, isBot, actor);

		if (!isBot) {
			await this.recordChatEvent({
				businessId,
				channel,
				customerPhone: toContact,
				type: 'human_message',
				mode: 'manual',
				actorType: actor?.type ?? 'user',
				actorUserId: actor?.userId ?? null,
				actorName: actor?.name?.trim() || sent.senderName || 'Equipo',
				messageId: sent.id,
				title: 'Respuesta manual enviada',
				summary: text.trim().slice(0, 180)
			});
			await this.applyManualReplyAutoPause(businessId, toContact, channel, actor).catch((err) => {
				console.warn('[ChatService] No se pudo aplicar auto-pausa por respuesta manual:', err);
			});
			await this.acknowledgeSessionAlert(businessId, toContact, channel, true, actor).catch(
				(err) => {
					console.warn('[ChatService] No se pudo marcar alerta como atendida:', err);
				}
			);
		}

		return sent;
	}

	private async applyManualReplyAutoPause(
		businessId: string,
		contactId: string,
		channel: MessagingChannelId,
		actor?: ChatActorInfo
	): Promise<void> {
		const db = getDb();
		const biz = await db.query.businesses.findFirst({
			where: eq(businesses.id, businessId)
		});
		const botConfig = biz?.settings?.integrations?.bot;
		const pauseMinutes = normalizeManualReplyPauseMinutes(botConfig?.manualReplyPauseMinutes);
		if (pauseMinutes <= 0) return;

		const cleanContact =
			channel === 'whatsapp' ? contactId.replace(/\D/g, '') || contactId : contactId.trim();
		const now = new Date();
		const candidateUntil = resolveBotPauseUntil('minutes', {
			durationMinutes: pauseMinutes,
			now
		});

		const existing = await db.query.chatSessions.findFirst({
			where: and(
				eq(chatSessions.businessId, businessId),
				eq(chatSessions.channel, channel),
				eq(chatSessions.customerPhone, cleanContact)
			),
			columns: { botPaused: true, botPausedUntil: true }
		});

		if (
			existing?.botPaused &&
			existing.botPausedUntil &&
			existing.botPausedUntil.getTime() > candidateUntil.getTime()
		) {
			return;
		}

		await this.setSessionBotPaused(businessId, cleanContact, true, channel, {
			pausedUntil: candidateUntil,
			actor,
			reason: 'Auto-pausa por respuesta manual'
		});
	}

	async getConversationsWithMessages(
		businessId: string,
		channel?: MessagingChannelId
	): Promise<ChatMessage[]> {
		return this.chatRepository.getConversationsWithMessages(businessId, channel);
	}

	async markSessionAsRead(
		businessId: string,
		contactId: string,
		messageIds?: string[],
		channel: MessagingChannelId = 'whatsapp'
	): Promise<boolean> {
		const adapter = this.getChannelAdapter(channel);
		if (adapter) {
			return adapter.markSessionAsRead(businessId, contactId, messageIds);
		}
		await this.chatRepository.markSessionAsRead(businessId, contactId, messageIds, channel);
		return true;
	}

	async markAsRead(
		businessId: string,
		messageKey?: ChatMessageKey,
		messageId?: string,
		channel: MessagingChannelId = 'whatsapp'
	): Promise<boolean> {
		const adapter = this.getChannelAdapter(channel);
		if (adapter) {
			return adapter.markAsRead(businessId, messageKey, messageId);
		}
		if (messageId) {
			await this.chatRepository.markMessageAsRead(businessId, messageId);
		}
		return true;
	}

	async updateContactName(
		businessId: string,
		contactId: string,
		newName: string,
		channel?: MessagingChannelId
	): Promise<void> {
		await this.chatRepository.updateContactName(businessId, contactId, newName, channel);
	}

	private async triggerCurrentStateOnMessageHooks(params: {
		businessId: string;
		businessSettings?: any;
		channel: MessagingChannelId;
		cleanContact: string;
		customerName: string;
		getRecentMessages?: () => ChatMessage[];
	}): Promise<void> {
		const db = getDb();
		const flowService = new AgentFlowService(new DrizzleAgentFlowRepository(() => db));
		const rawFlows = await flowService.listFlows(params.businessId);
		const publishedFlows = rawFlows.map((f) => getPublishedFlowView(f));
		if (!publishedFlows.some((f) => f.isActive)) return;

		const sessionStateInfo = await flowService.getSessionFlowState(
			params.businessId,
			params.channel,
			params.cleanContact
		);
		const timeZone = params.businessSettings?.timezone || DEFAULT_BUSINESS_TIMEZONE;
		const resolved = resolveActiveStateForTurn(
			publishedFlows,
			sessionStateInfo?.state,
			Date.now(),
			undefined,
			timeZone
		);
		if (!resolved) return;

		const activeOnMessage = (resolved.state.onMessage ?? []).filter((a) => a.enabled !== false);
		if (activeOnMessage.length === 0) return;

		let latestText = '';
		let latestMsgId: string | null = null;
		if (params.getRecentMessages) {
			const recent = params.getRecentMessages();
			const lastClientMsg = [...recent].reverse().find((m) => !m.fromMe && !m.isBot);
			latestText = lastClientMsg?.text ?? '';
			latestMsgId = lastClientMsg?.id ?? null;
		} else {
			const allMsgs = await this.chatRepository.getConversationsWithMessages(
				params.businessId,
				params.channel
			);
			const contactMsgs = allMsgs.filter((m) => contactsMatch(m.from, params.cleanContact));
			const lastClientMsg = [...contactMsgs].reverse().find((m) => !m.fromMe && !m.isBot);
			latestText = lastClientMsg?.text ?? '';
			latestMsgId = lastClientMsg?.id ?? null;
		}

		const hookRes = await runStateOnMessageHooks({
			state: resolved.state,
			variables: resolved.variables,
			messageText: latestText,
			ctx: {
				businessId: params.businessId,
				businessSettings: params.businessSettings,
				channel: params.channel,
				customerPhone: params.cleanContact,
				customerName: params.customerName,
				messageText: latestText,
				triggerMessageId: latestMsgId,
				flowId: resolved.flow.id,
				flowName: resolved.flow.name,
				stateId: resolved.state.id,
				stateName: resolved.state.name,
				sessionChatId: sessionStateInfo?.chatSessionId ?? null,
				isSandbox: false,
				now: new Date(),
				db,
				chatService: this,
				draftService: this.getDraftService?.(),
				orderService: this.getOrderService?.(),
				customerService: this.getCustomerService?.(),
				eventBus: this.eventBus
			},
			persistVariables: async (nextVars) => {
				await flowService.saveSessionFlowState(
					params.businessId,
					params.channel,
					params.cleanContact,
					{
						activeFlowId: resolved.flow.id,
						currentStateId: resolved.state.id,
						variables: nextVars,
						updatedAt: new Date().toISOString(),
						...(sessionStateInfo?.state?.trace ? { trace: sessionStateInfo.state.trace } : {})
					}
				);
			}
		});

		if (hookRes.executedActions.length > 0) {
			await this.recordChatEvent({
				businessId: params.businessId,
				sessionId: sessionStateInfo?.chatSessionId ?? null,
				channel: params.channel,
				customerPhone: params.cleanContact,
				type: 'flow_on_message',
				mode: 'system',
				actorType: 'customer',
				actorName: params.customerName || params.cleanContact,
				messageId: latestMsgId,
				flowId: resolved.flow.id,
				flowName: resolved.flow.name,
				fromStateId: resolved.state.id,
				fromStateName: resolved.state.name,
				toStateId: resolved.state.id,
				toStateName: resolved.state.name,
				title: `Acción al recibir mensaje en "${resolved.state.name}"`,
				summary: hookRes.executedActions.join(' · '),
				payload: {
					triggerMessageText: latestText.trim().slice(0, 240),
					actions: hookRes.executedActions,
					variables: hookRes.variables
				}
			});
		}
	}

	private async isSessionPauseActiveOrExpire(
		businessId: string,
		cleanContact: string,
		channel: MessagingChannelId = 'whatsapp'
	): Promise<boolean> {
		const db = getDb();
		const row = await db.query.chatSessions.findFirst({
			where: and(
				eq(chatSessions.businessId, businessId),
				eq(chatSessions.channel, channel),
				eq(chatSessions.customerPhone, cleanContact)
			),
			columns: { id: true, botPaused: true, botPausedUntil: true }
		});

		const state = isBotPauseActive(row);
		if (state.expired && row) {
			await db
				.update(chatSessions)
				.set({
					botPaused: false,
					botPausedAt: null,
					botPausedUntil: null,
					updatedAt: new Date()
				})
				.where(eq(chatSessions.id, row.id));

			this.broadcast(businessId, {
				type: 'whatsapp:bot_pause_changed',
				businessId,
				channel,
				phone: cleanContact,
				botPaused: false,
				botPausedAt: null,
				botPausedUntil: null
			});
			return false;
		}

		return state.active;
	}

	async acknowledgeSessionAlert(
		businessId: string,
		contactId: string,
		channel: MessagingChannelId = 'whatsapp',
		acknowledged: boolean = true,
		actor?: ChatActorInfo
	): Promise<{ topicId: string | null; alertAt: string | null; acknowledgedAt: string | null }> {
		const db = getDb();
		const now = new Date();
		const sessions = await db.query.chatSessions.findMany({
			where: and(
				eq(chatSessions.businessId, businessId),
				eq(chatSessions.channel, channel),
				isNotNull(chatSessions.lastAlertTopicId)
			)
		});
		const matching = sessions.filter((s) => contactsMatch(s.customerPhone, contactId));
		if (matching.length === 0) {
			return { topicId: null, alertAt: null, acknowledgedAt: null };
		}

		const hadPendingAlert = matching.some((s) => !s.lastAlertAcknowledgedAt);
		const nextAcknowledgedAt = acknowledged ? now : null;
		const acknowledgedAtIso = nextAcknowledgedAt ? nextAcknowledgedAt.toISOString() : null;
		for (const session of matching) {
			await db
				.update(chatSessions)
				.set({
					lastAlertAcknowledgedAt: nextAcknowledgedAt,
					updatedAt: now
				})
				.where(eq(chatSessions.id, session.id));
		}

		const primary = matching[0];
		this.broadcast(businessId, {
			type: 'whatsapp:alert_updated',
			businessId,
			channel,
			phone: primary.customerPhone,
			topicId: primary.lastAlertTopicId ?? null,
			alertAt: primary.lastAlertAt ? primary.lastAlertAt.toISOString() : null,
			acknowledgedAt: acknowledgedAtIso
		});

		if ((acknowledged && hadPendingAlert) || (!acknowledged && actor?.type === 'user')) {
			await this.recordChatEvent({
				businessId,
				sessionId: primary.id,
				channel,
				customerPhone: primary.customerPhone,
				type: 'alert_acknowledged',
				mode: actor?.type === 'user' ? 'manual' : 'system',
				actorType: actor?.type ?? 'system',
				actorUserId: actor?.userId ?? null,
				actorName: actor?.name ?? null,
				title: acknowledged ? 'Alerta marcada como atendida' : 'Alerta reabierta',
				payload: {
					topicId: primary.lastAlertTopicId ?? undefined,
					acknowledged
				}
			});
		}

		return {
			topicId: primary.lastAlertTopicId ?? null,
			alertAt: primary.lastAlertAt ? primary.lastAlertAt.toISOString() : null,
			acknowledgedAt: acknowledgedAtIso
		};
	}

	async clearSessionAlert(
		businessId: string,
		contactId: string,
		channel: MessagingChannelId = 'whatsapp'
	): Promise<void> {
		const db = getDb();
		const now = new Date();
		const sessions = await db.query.chatSessions.findMany({
			where: and(
				eq(chatSessions.businessId, businessId),
				eq(chatSessions.channel, channel),
				isNotNull(chatSessions.lastAlertTopicId)
			)
		});
		const matching = sessions.filter((s) => contactsMatch(s.customerPhone, contactId));
		if (matching.length === 0) return;

		for (const session of matching) {
			await db
				.update(chatSessions)
				.set({
					lastAlertTopicId: null,
					lastAlertAt: null,
					lastAlertAcknowledgedAt: null,
					updatedAt: now
				})
				.where(eq(chatSessions.id, session.id));
		}

		this.broadcast(businessId, {
			type: 'whatsapp:alert_updated',
			businessId,
			channel,
			phone: matching[0].customerPhone,
			topicId: null,
			alertAt: null,
			acknowledgedAt: null
		});
	}

	async setSessionBotPaused(
		businessId: string,
		contactId: string,
		paused: boolean,
		channel: MessagingChannelId = 'whatsapp',
		options?: {
			mode?: BotPauseMode;
			durationMinutes?: number;
			pausedUntil?: Date | null;
			actor?: ChatActorInfo;
			reason?: string;
			messageId?: string | null;
			flowId?: string | null;
			flowName?: string | null;
			stateId?: string | null;
			stateName?: string | null;
		}
	): Promise<{ botPaused: boolean; botPausedAt: string | null; botPausedUntil: string | null }> {
		const db = getDb();
		const cleanContact =
			channel === 'whatsapp' ? contactId.replace(/\D/g, '') || contactId : contactId.trim();

		if (paused) {
			this.cancelPendingBotResponse(businessId, contactId, channel);
			this.cancelPendingBotResponse(businessId, cleanContact, channel);
		}

		// Asegurar que la sesión exista en BD antes de actualizar el flag
		const sessionId = await this.chatRepository.getOrCreateSession(
			businessId,
			cleanContact,
			undefined,
			channel
		);

		const existing = await db.query.chatSessions.findFirst({
			where: eq(chatSessions.id, sessionId),
			columns: { botPaused: true, botPausedUntil: true }
		});

		const now = new Date();
		const pausedAt = paused ? now : null;
		let pausedUntil: Date | null = null;
		if (paused) {
			if (options?.pausedUntil) {
				pausedUntil = options.pausedUntil;
			} else {
				const mode: BotPauseMode = options?.mode ?? 'end_of_day';
				let timeZone: string | null | undefined;
				if (mode === 'end_of_day') {
					const biz = await db.query.businesses.findFirst({
						where: eq(businesses.id, businessId),
						columns: { settings: true }
					});
					timeZone = biz?.settings?.timezone;
				}
				pausedUntil = resolveBotPauseUntil(mode, {
					durationMinutes: options?.durationMinutes,
					now,
					timeZone
				});
			}
		}

		await db
			.update(chatSessions)
			.set({
				botPaused: paused,
				botPausedAt: pausedAt,
				botPausedUntil: pausedUntil,
				updatedAt: now
			})
			.where(eq(chatSessions.id, sessionId));

		const pausedAtIso = pausedAt ? pausedAt.toISOString() : null;
		const pausedUntilIso = pausedUntil ? pausedUntil.toISOString() : null;
		this.broadcast(businessId, {
			type: 'whatsapp:bot_pause_changed',
			businessId,
			channel,
			phone: cleanContact,
			botPaused: paused,
			botPausedAt: pausedAtIso,
			botPausedUntil: pausedUntilIso
		});

		const wasActive = Boolean(existing?.botPaused);
		const prevUntilMs = existing?.botPausedUntil ? existing.botPausedUntil.getTime() : 0;
		const nextUntilMs = pausedUntil ? pausedUntil.getTime() : 0;
		const shouldLogPause = paused && (!wasActive || nextUntilMs !== prevUntilMs);
		const shouldLogResume = !paused && wasActive;

		if (shouldLogPause || shouldLogResume) {
			await this.recordChatEvent({
				businessId,
				sessionId,
				channel,
				customerPhone: cleanContact,
				type: paused ? 'bot_paused' : 'bot_resumed',
				mode: options?.actor?.type === 'user' ? 'manual' : 'system',
				actorType: options?.actor?.type ?? 'system',
				actorUserId: options?.actor?.userId ?? null,
				actorName: options?.actor?.name ?? null,
				messageId: options?.messageId ?? null,
				flowId: options?.flowId ?? null,
				flowName: options?.flowName ?? null,
				fromStateId: options?.stateId ?? null,
				fromStateName: options?.stateName ?? null,
				toStateId: options?.stateId ?? null,
				toStateName: options?.stateName ?? null,
				title: paused ? 'Bot pausado' : 'Bot reanudado',
				summary:
					options?.reason ??
					(paused
						? options?.mode === 'minutes'
							? `Por ${options.durationMinutes ?? 30} min`
							: 'Hasta fin del día'
						: null),
				payload: {
					pauseMode: options?.mode,
					pausedUntil: pausedUntilIso,
					reason: options?.reason
				}
			});
		}

		return { botPaused: paused, botPausedAt: pausedAtIso, botPausedUntil: pausedUntilIso };
	}

	async isSessionBotPaused(
		businessId: string,
		contactId: string,
		channel: MessagingChannelId = 'whatsapp'
	): Promise<boolean> {
		const cleanContact =
			channel === 'whatsapp' ? contactId.replace(/\D/g, '') || contactId : contactId.trim();
		return this.isSessionPauseActiveOrExpire(businessId, cleanContact, channel);
	}

	async getPausedSessions(
		businessId: string
	): Promise<Array<{ phone: string; channel: string; botPausedAt: string | null; botPausedUntil: string | null }>> {
		const db = getDb();
		const now = new Date();
		const rows = await db.query.chatSessions.findMany({
			where: and(eq(chatSessions.businessId, businessId), eq(chatSessions.botPaused, true))
		});

		const activeRows: Array<{
			phone: string;
			channel: string;
			botPausedAt: string | null;
			botPausedUntil: string | null;
		}> = [];

		for (const r of rows) {
			const state = isBotPauseActive(r, now);
			if (state.expired) {
				await db
					.update(chatSessions)
					.set({
						botPaused: false,
						botPausedAt: null,
						botPausedUntil: null,
						updatedAt: now
					})
					.where(eq(chatSessions.id, r.id));
				continue;
			}
			if (state.active) {
				activeRows.push({
					phone: r.customerPhone,
					channel: r.channel,
					botPausedAt: r.botPausedAt ? r.botPausedAt.toISOString() : null,
					botPausedUntil: r.botPausedUntil ? r.botPausedUntil.toISOString() : null
				});
			}
		}

		return activeRows;
	}

	async clearChatHistory(
		businessId: string,
		contactId: string,
		channel: MessagingChannelId = 'whatsapp'
	): Promise<void> {
		const adapter = this.getChannelAdapter(channel);
		if (adapter) {
			await adapter.clearChatHistory(businessId, contactId);
			return;
		}
		await this.chatRepository.clearChatHistory(businessId, contactId, channel);
	}
}

const globalForChatService = globalThis as unknown as {
	_chatService?: ChatService;
};

export function getChatService(): ChatService {
	if (!globalForChatService._chatService) {
		globalForChatService._chatService = new ChatService();
	} else {
		Object.setPrototypeOf(globalForChatService._chatService, ChatService.prototype);
	}
	return globalForChatService._chatService;
}
