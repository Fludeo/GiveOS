import { eq } from 'drizzle-orm';
import type { AppDb } from '#lib/server/db/index';
import { chatSessions } from '#lib/server/db/schema';
import type { DomainEventBus } from '#lib/shared/kernel';
import type { ChatService } from '#lib/features/messaging/application/chat.service';
import type { ChatActorInfo } from '#lib/features/messaging/domain/chat-event.entity';
import type { MessagingChannelId } from '#lib/features/messaging/domain/chat.entity';
import { getPushNotificationService } from '#lib/features/notifications/application/push-notification.service';
import {
	getEffectiveNotificationTopics,
	type NotificationTopic
} from '#lib/features/notifications/domain/notification-topic.entity';
import type { DraftService } from '#lib/features/drafts/application/draft.service';
import type { OrderService } from '#lib/features/orders/application/order.service';
import type { CustomerService } from '#lib/features/customers/application/customer.service';
import type { AgentFlowState, StateLifecycleAction } from '../domain/agent-flow.entity';
import {
	discardBotOrderDraft,
	finalizeBotDraftOnPaymentProof
} from './bot-order-drafts.helper';

export interface CreatedOrderActionResult {
	orderId: string;
	orderNumber: string;
	totalAmount: number;
	status?: string;
	paidAmount?: number;
	alreadyBroadcasted?: boolean;
}

export interface StateLifecycleRunnerContext {
	businessId: string;
	businessSettings?: any;
	channel: MessagingChannelId;
	customerPhone: string;
	customerName?: string;
	messageText?: string;
	triggerMessageId?: string | null;
	flowId?: string | null;
	flowName?: string | null;
	stateId?: string | null;
	stateName?: string | null;
	actor?: ChatActorInfo;
	sessionChatId: string | null;
	isSandbox: boolean;
	now: Date;
	db: AppDb;
	chatService: ChatService;
	draftService?: DraftService;
	orderService?: OrderService;
	customerService?: CustomerService;
	eventBus?: DomainEventBus;
}

export function interpolateLifecycleTemplate(
	template: string,
	vars: Record<string, string>
): string {
	return template.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_match, key: string) => {
		return vars[key] ?? '';
	});
}

function parseOptionalPaidAmount(raw?: string): number | undefined {
	if (!raw) return undefined;
	const cleaned = raw.replace(/[$\s]/g, '').replace(',', '.');
	if (!cleaned) return undefined;
	const num = Number(cleaned);
	if (!Number.isFinite(num) || num < 0) return undefined;
	return Number(num.toFixed(2));
}

export async function dispatchCustomTopicNotification(params: {
	businessId: string;
	channel: MessagingChannelId;
	customerPhone: string;
	customerName?: string;
	sessionChatId?: string | null;
	topic: NotificationTopic;
	message: string;
	now?: Date;
	db: AppDb;
	chatService: ChatService;
	eventBus?: DomainEventBus;
	triggerMessageId?: string | null;
	flowId?: string | null;
	flowName?: string | null;
	stateId?: string | null;
	stateName?: string | null;
	actor?: ChatActorInfo;
}): Promise<void> {
	const now = params.now ?? new Date();
	const senderName = params.customerName?.trim() || params.customerPhone;
	const cleanMessage = params.message.trim() || params.topic.name;

	if (params.sessionChatId) {
		await params.db
			.update(chatSessions)
			.set({
				lastAlertTopicId: params.topic.id,
				lastAlertAt: now,
				lastAlertAcknowledgedAt: null,
				updatedAt: now
			})
			.where(eq(chatSessions.id, params.sessionChatId))
			.catch((err) => {
				console.warn('[StateLifecycle] No se pudo guardar lastAlertTopicId:', err);
			});
	}

	params.chatService.broadcast(params.businessId, {
		type: 'whatsapp:custom_notification',
		businessId: params.businessId,
		channel: params.channel,
		phone: params.customerPhone,
		senderName,
		topicId: params.topic.id,
		topicName: params.topic.name,
		topicColor: params.topic.color,
		priority: params.topic.priority,
		message: cleanMessage
	});

	await params.chatService.recordChatEvent?.({
		businessId: params.businessId,
		sessionId: params.sessionChatId ?? null,
		channel: params.channel,
		customerPhone: params.customerPhone,
		type: 'alert_triggered',
		mode: params.actor?.type === 'user' ? 'manual' : 'system',
		actorType: params.actor?.type ?? 'system',
		actorUserId: params.actor?.userId ?? null,
		actorName: params.actor?.name ?? null,
		messageId: params.triggerMessageId ?? null,
		flowId: params.flowId ?? null,
		flowName: params.flowName ?? null,
		toStateId: params.stateId ?? null,
		toStateName: params.stateName ?? null,
		title: `Alerta: ${params.topic.name}`,
		summary: cleanMessage.slice(0, 180),
		payload: {
			topicId: params.topic.id,
			topicName: params.topic.name,
			topicColor: params.topic.color
		},
		createdAt: now
	});

	const pushPayload = {
		businessId: params.businessId,
		customerPhone: params.customerPhone,
		senderName,
		topicId: params.topic.id,
		topicName: params.topic.name,
		priority: params.topic.priority,
		message: cleanMessage
	};

	if (params.eventBus) {
		void params.eventBus.emit('messaging.custom_notification', pushPayload);
	} else {
		void getPushNotificationService().notifyCustomTopic(pushPayload);
	}
}

export function describeLifecycleAction(
	action: StateLifecycleAction,
	topics: NotificationTopic[]
): string {
	switch (action.type) {
		case 'notify': {
			const topic = topics.find((t) => t.id === action.topicId);
			return `Notificar (${topic?.name ?? action.topicId})`;
		}
		case 'pause_bot': {
			const detail =
				action.mode === 'minutes' ? `${action.durationMinutes ?? 30}m` : 'fin del día';
			return `Pausar bot (${detail})`;
		}
		case 'resume_bot':
			return 'Reanudar bot';
		case 'discard_draft':
			return 'Descartar borrador';
		case 'commit_draft':
			return action.orderStatus === 'unconfirmed'
				? 'Crear pedido (por confirmar)'
				: 'Crear pedido desde borrador';
		case 'reset_flow':
			return 'Reiniciar flujo';
		case 'log_event':
			return action.title?.trim()
				? `Evento (${action.title.trim()})`
				: 'Registrar evento';
		case 'set_variables': {
			const keys = Object.keys(action.values ?? {}).filter((k) => k.trim());
			return keys.length > 0 ? `Guardar variables (${keys.join(', ')})` : 'Guardar variables';
		}
	}
}

export async function runStateTransitionHooks(params: {
	fromState: AgentFlowState | null;
	toState: AgentFlowState;
	transitionActions?: StateLifecycleAction[];
	variables: Record<string, string>;
	ctx: StateLifecycleRunnerContext;
	persistState: (nextVariables: Record<string, string>, executedActions?: string[]) => Promise<void>;
}): Promise<{
	variables: Record<string, string>;
	sandboxLogs: string[];
	executedActions: string[];
	orderCreated?: CreatedOrderActionResult;
}> {
	const { fromState, toState, ctx } = params;
	const activeTransitionActions = (params.transitionActions ?? []).filter((a) => a.enabled !== false);

	if (fromState && fromState.id === toState.id && activeTransitionActions.length === 0) {
		return { variables: { ...params.variables }, sandboxLogs: [], executedActions: [] };
	}

	const nextVariables: Record<string, string> = { ...params.variables };
	const sandboxLogs: string[] = [];
	const executedActions: string[] = [];
	let orderCreated: CreatedOrderActionResult | undefined = undefined;
	const topics = getEffectiveNotificationTopics(ctx.businessSettings);

	const templateVars: Record<string, string> = {
		...nextVariables,
		customerName: ctx.customerName?.trim() || ctx.customerPhone,
		customerPhone: ctx.customerPhone,
		nombreCliente: ctx.customerName?.trim() || ctx.customerPhone,
		telefonoCliente: ctx.customerPhone,
		...(ctx.messageText !== undefined
			? { mensaje: ctx.messageText, messageText: ctx.messageText }
			: {})
	};

	const executeSideEffectAction = async (
		hookLabel: 'onExit' | 'onEnter' | 'onMessage' | 'transition',
		action: StateLifecycleAction
	) => {
		if (action.enabled === false) return;

		if (action.type === 'notify') {
			const topic = topics.find((t) => t.id === action.topicId);
			if (!topic || !topic.enabled) return;

			const mergedTemplateVars = { ...templateVars, ...nextVariables };
			const rawTemplate =
				action.messageTemplate?.trim() ||
				`Estado "${toState.name}" activado por {{customerName}}`;
			const rendered = interpolateLifecycleTemplate(rawTemplate, mergedTemplateVars).trim();

			if (ctx.isSandbox) {
				sandboxLogs.push(`[${hookLabel}] Notificar (${topic.name}): ${rendered}`);
				return;
			}

			await dispatchCustomTopicNotification({
				businessId: ctx.businessId,
				channel: ctx.channel,
				customerPhone: ctx.customerPhone,
				customerName: ctx.customerName,
				sessionChatId: ctx.sessionChatId,
				topic,
				message: rendered,
				now: ctx.now,
				db: ctx.db,
				chatService: ctx.chatService,
				eventBus: ctx.eventBus,
				triggerMessageId: ctx.triggerMessageId,
				flowId: ctx.flowId,
				flowName: ctx.flowName,
				stateId: hookLabel === 'onExit' ? fromState?.id ?? toState.id : toState.id,
				stateName: hookLabel === 'onExit' ? fromState?.name ?? toState.name : toState.name,
				actor: ctx.actor
			});
			return;
		}

		if (action.type === 'log_event') {
			const mergedTemplateVars = { ...templateVars, ...nextVariables };
			const title =
				interpolateLifecycleTemplate(action.title || '', mergedTemplateVars).trim() ||
				action.eventKey?.trim() ||
				'Evento personalizado';
			const description = action.description
				? interpolateLifecycleTemplate(action.description, mergedTemplateVars).trim()
				: '';

			if (ctx.isSandbox) {
				sandboxLogs.push(
					`[${hookLabel}] Evento (${title})${description ? `: ${description}` : ''}`
				);
				return;
			}

			await ctx.chatService.recordChatEvent?.({
				businessId: ctx.businessId,
				sessionId: ctx.sessionChatId ?? null,
				channel: ctx.channel,
				customerPhone: ctx.customerPhone,
				type: 'custom_event',
				mode: ctx.actor?.type === 'user' ? 'manual' : 'system',
				actorType: ctx.actor?.type ?? 'system',
				actorUserId: ctx.actor?.userId ?? null,
				actorName: ctx.actor?.name ?? null,
				messageId: ctx.triggerMessageId ?? null,
				flowId: ctx.flowId ?? null,
				flowName: ctx.flowName ?? null,
				fromStateId: fromState?.id ?? null,
				fromStateName: fromState?.name ?? null,
				toStateId: toState.id,
				toStateName: toState.name,
				title,
				summary: description || null,
				payload: {
					...(action.eventKey?.trim() ? { eventKey: action.eventKey.trim() } : {}),
					...(action.color ? { color: action.color } : {}),
					variables: { ...nextVariables },
					...(ctx.messageText ? { triggerMessageText: ctx.messageText.trim().slice(0, 240) } : {})
				},
				createdAt: ctx.now
			});
			return;
		}

		if (action.type === 'pause_bot') {
			const mode = action.mode === 'minutes' ? 'minutes' : 'end_of_day';
			if (ctx.isSandbox) {
				const detail = mode === 'minutes' ? `${action.durationMinutes ?? 30} min` : 'fin del día';
				sandboxLogs.push(`[${hookLabel}] Pausar bot (${detail})`);
				return;
			}
			await ctx.chatService.setSessionBotPaused(
				ctx.businessId,
				ctx.customerPhone,
				true,
				ctx.channel,
				{
					mode,
					durationMinutes: action.durationMinutes,
					...(ctx.actor ? { actor: ctx.actor } : {})
				}
			);
			return;
		}

		if (action.type === 'resume_bot') {
			if (ctx.isSandbox) {
				sandboxLogs.push(`[${hookLabel}] Reanudar bot`);
				return;
			}
			if (ctx.actor) {
				await ctx.chatService.setSessionBotPaused(
					ctx.businessId,
					ctx.customerPhone,
					false,
					ctx.channel,
					{ actor: ctx.actor }
				);
			} else {
				await ctx.chatService.setSessionBotPaused(
					ctx.businessId,
					ctx.customerPhone,
					false,
					ctx.channel
				);
			}
			return;
		}

		if (action.type === 'discard_draft') {
			if (ctx.isSandbox) {
				sandboxLogs.push(`[${hookLabel}] Descartar borrador de pedido`);
				return;
			}
			await discardBotOrderDraft(
				{
					getDb: () => ctx.db,
					getChatService: () => ctx.chatService
				},
				{
					businessId: ctx.businessId,
					channel: ctx.channel,
					customerPhone: ctx.customerPhone,
					pauseBot: false,
					actor: ctx.actor,
					triggerMessageId: ctx.triggerMessageId
				}
			);
			return;
		}

		if (action.type === 'commit_draft') {
			if (ctx.isSandbox) {
				sandboxLogs.push(
					`[${hookLabel}] Crear pedido desde borrador (${action.orderStatus === 'unconfirmed' ? 'por confirmar' : 'confirmado'})`
				);
				return;
			}
			if (!ctx.draftService || !ctx.orderService) {
				throw new Error('Servicios de borradores/pedidos no disponibles para confirmar el borrador.');
			}
			const paidAmount = action.paidAmountVar
				? parseOptionalPaidAmount(nextVariables[action.paidAmountVar])
				: undefined;
			const finalized = await finalizeBotDraftOnPaymentProof(
				{
					getDb: () => ctx.db,
					getDraftService: () => ctx.draftService!,
					getOrderService: () => ctx.orderService!,
					...(ctx.customerService ? { getCustomerService: () => ctx.customerService! } : {}),
					getChatService: () => ctx.chatService
				},
				{
					businessId: ctx.businessId,
					channel: ctx.channel,
					customerPhone: ctx.customerPhone,
					customerName: ctx.customerName,
					orderStatus: action.orderStatus,
					...(paidAmount !== undefined ? { paidAmount } : {}),
					actor: ctx.actor,
					triggerMessageId: ctx.triggerMessageId
				}
			);
			if (!finalized.fromDraft || !finalized.orderCreated) {
				throw new Error(
					finalized.replyText || 'No se encontró un borrador de pedido completo para confirmar.'
				);
			}
			orderCreated = finalized.orderCreated;
			nextVariables.order_id = finalized.orderCreated.orderId;
			nextVariables.order_number = finalized.orderCreated.orderNumber;
			nextVariables.order_total = String(finalized.orderCreated.totalAmount);
			if (finalized.orderCreated.status) {
				nextVariables.order_status = finalized.orderCreated.status;
			}
			return;
		}

		if (action.type === 'reset_flow') {
			if (ctx.isSandbox) {
				sandboxLogs.push(`[${hookLabel}] Reiniciar flujo (volver al inicio)`);
			}
		}
	};

	const onExitActions = (fromState?.onExit ?? []).filter((a) => a.enabled !== false);
	const onEnterActions = (toState.onEnter ?? []).filter((a) => a.enabled !== false);

	// 1. Ejecutar fromState.onExit (mutando variables primero si aplica)
	for (const act of onExitActions) {
		if (act.type === 'set_variables') {
			for (const [k, v] of Object.entries(act.values)) {
				nextVariables[k] = v;
			}
			if (ctx.isSandbox) {
				sandboxLogs.push(`[onExit] Variables: ${JSON.stringify(act.values)}`);
			}
		} else {
			await executeSideEffectAction('onExit', act);
		}
		executedActions.push(describeLifecycleAction(act, topics));
	}

	// 1b. Ejecutar acciones propias de la transición (ej. commit_draft, discard_draft, log_event, etc.)
	// Se ejecutan ANTES de persistir el nuevo estado para abortar la transición si falla commit_draft.
	for (const act of activeTransitionActions) {
		if (act.type === 'set_variables') {
			for (const [k, v] of Object.entries(act.values)) {
				nextVariables[k] = v;
			}
			if (ctx.isSandbox) {
				sandboxLogs.push(`[transition] Variables: ${JSON.stringify(act.values)}`);
			}
		} else {
			await executeSideEffectAction('transition', act);
		}
		executedActions.push(describeLifecycleAction(act, topics));
	}

	// 2. Aplicar set_variables de toState.onEnter antes de persistir y notificar
	for (const act of onEnterActions) {
		if (act.type === 'set_variables') {
			for (const [k, v] of Object.entries(act.values)) {
				nextVariables[k] = v;
			}
			if (ctx.isSandbox) {
				sandboxLogs.push(`[onEnter] Variables: ${JSON.stringify(act.values)}`);
			}
		}
		executedActions.push(describeLifecycleAction(act, topics));
	}

	// 3. Persistir el nuevo estado + variables actualizadas (incluye resumen de acciones para la traza)
	await params.persistState(nextVariables, executedActions);

	// 4. Ejecutar acciones con efectos secundarios de toState.onEnter
	for (const act of onEnterActions) {
		if (act.type !== 'set_variables') {
			await executeSideEffectAction('onEnter', act);
		}
	}

	return {
		variables: nextVariables,
		sandboxLogs,
		executedActions,
		...(orderCreated ? { orderCreated } : {})
	};
}

export async function runStateOnMessageHooks(params: {
	state: AgentFlowState;
	variables: Record<string, string>;
	messageText: string;
	ctx: StateLifecycleRunnerContext;
	persistVariables?: (nextVariables: Record<string, string>) => Promise<void>;
}): Promise<{
	variables: Record<string, string>;
	sandboxLogs: string[];
	executedActions: string[];
	orderCreated?: CreatedOrderActionResult;
}> {
	const onMessageActions = (params.state.onMessage ?? []).filter((a) => a.enabled !== false);
	if (onMessageActions.length === 0) {
		return { variables: { ...params.variables }, sandboxLogs: [], executedActions: [] };
	}

	const { ctx } = params;
	const nextVariables: Record<string, string> = { ...params.variables };
	const sandboxLogs: string[] = [];
	const executedActions: string[] = [];
	let orderCreated: CreatedOrderActionResult | undefined = undefined;
	const topics = getEffectiveNotificationTopics(ctx.businessSettings);
	const cleanMsg = params.messageText.trim();

	const templateVars: Record<string, string> = {
		...nextVariables,
		customerName: ctx.customerName?.trim() || ctx.customerPhone,
		customerPhone: ctx.customerPhone,
		nombreCliente: ctx.customerName?.trim() || ctx.customerPhone,
		telefonoCliente: ctx.customerPhone,
		mensaje: cleanMsg,
		messageText: cleanMsg
	};

	let varsMutated = false;
	for (const act of onMessageActions) {
		if (act.type === 'set_variables') {
			for (const [k, v] of Object.entries(act.values)) {
				nextVariables[k] = v;
			}
			varsMutated = true;
			if (ctx.isSandbox) {
				sandboxLogs.push(`[onMessage] Variables: ${JSON.stringify(act.values)}`);
			}
		}
	}

	for (const act of onMessageActions) {
		if (act.type === 'set_variables') continue;

		if (act.type === 'notify') {
			const topic = topics.find((t) => t.id === act.topicId);
			if (!topic || !topic.enabled) continue;

			const mergedTemplateVars = { ...templateVars, ...nextVariables };
			const rawTemplate =
				act.messageTemplate?.trim() ||
				`Nuevo mensaje de {{nombreCliente}}: {{mensaje}}`;
			const rendered = interpolateLifecycleTemplate(rawTemplate, mergedTemplateVars).trim();

			if (ctx.isSandbox) {
				sandboxLogs.push(`[onMessage] Notificar (${topic.name}): ${rendered}`);
				continue;
			}

			await dispatchCustomTopicNotification({
				businessId: ctx.businessId,
				channel: ctx.channel,
				customerPhone: ctx.customerPhone,
				customerName: ctx.customerName,
				sessionChatId: ctx.sessionChatId,
				topic,
				message: rendered,
				now: ctx.now,
				db: ctx.db,
				chatService: ctx.chatService,
				eventBus: ctx.eventBus,
				triggerMessageId: ctx.triggerMessageId,
				flowId: ctx.flowId,
				flowName: ctx.flowName,
				stateId: params.state.id,
				stateName: params.state.name,
				actor: ctx.actor
			});
		} else if (act.type === 'log_event') {
			const mergedTemplateVars = { ...templateVars, ...nextVariables };
			const title =
				interpolateLifecycleTemplate(act.title || '', mergedTemplateVars).trim() ||
				act.eventKey?.trim() ||
				'Evento personalizado';
			const description = act.description
				? interpolateLifecycleTemplate(act.description, mergedTemplateVars).trim()
				: '';

			if (ctx.isSandbox) {
				sandboxLogs.push(
					`[onMessage] Evento (${title})${description ? `: ${description}` : ''}`
				);
				continue;
			}

			await ctx.chatService.recordChatEvent?.({
				businessId: ctx.businessId,
				sessionId: ctx.sessionChatId ?? null,
				channel: ctx.channel,
				customerPhone: ctx.customerPhone,
				type: 'custom_event',
				mode: ctx.actor?.type === 'user' ? 'manual' : 'system',
				actorType: ctx.actor?.type ?? 'customer',
				actorUserId: ctx.actor?.userId ?? null,
				actorName: ctx.actor?.name ?? ctx.customerName ?? null,
				messageId: ctx.triggerMessageId ?? null,
				flowId: ctx.flowId ?? null,
				flowName: ctx.flowName ?? null,
				fromStateId: params.state.id,
				fromStateName: params.state.name,
				toStateId: params.state.id,
				toStateName: params.state.name,
				title,
				summary: description || null,
				payload: {
					...(act.eventKey?.trim() ? { eventKey: act.eventKey.trim() } : {}),
					...(act.color ? { color: act.color } : {}),
					variables: { ...nextVariables },
					...(cleanMsg ? { triggerMessageText: cleanMsg.slice(0, 240) } : {})
				},
				createdAt: ctx.now
			});
		} else if (act.type === 'pause_bot') {
			const mode = actionMode(act.mode);
			if (ctx.isSandbox) {
				const detail = mode === 'minutes' ? `${act.durationMinutes ?? 30} min` : 'fin del día';
				sandboxLogs.push(`[onMessage] Pausar bot (${detail})`);
				continue;
			}
			await ctx.chatService.setSessionBotPaused(
				ctx.businessId,
				ctx.customerPhone,
				true,
				ctx.channel,
				{
					mode,
					durationMinutes: act.durationMinutes,
					...(ctx.actor ? { actor: ctx.actor } : {})
				}
			);
		} else if (act.type === 'resume_bot') {
			if (ctx.isSandbox) {
				sandboxLogs.push(`[onMessage] Reanudar bot`);
				continue;
			}
			if (ctx.actor) {
				await ctx.chatService.setSessionBotPaused(
					ctx.businessId,
					ctx.customerPhone,
					false,
					ctx.channel,
					{ actor: ctx.actor }
				);
			} else {
				await ctx.chatService.setSessionBotPaused(
					ctx.businessId,
					ctx.customerPhone,
					false,
					ctx.channel
				);
			}
		} else if (act.type === 'discard_draft') {
			if (ctx.isSandbox) {
				sandboxLogs.push(`[onMessage] Descartar borrador de pedido`);
				continue;
			}
			await discardBotOrderDraft(
				{
					getDb: () => ctx.db,
					getChatService: () => ctx.chatService
				},
				{
					businessId: ctx.businessId,
					channel: ctx.channel,
					customerPhone: ctx.customerPhone,
					pauseBot: false,
					actor: ctx.actor,
					triggerMessageId: ctx.triggerMessageId
				}
			);
		} else if (act.type === 'commit_draft') {
			if (ctx.isSandbox) {
				sandboxLogs.push(
					`[onMessage] Crear pedido desde borrador (${act.orderStatus === 'unconfirmed' ? 'por confirmar' : 'confirmado'})`
				);
				continue;
			}
			if (!ctx.draftService || !ctx.orderService) {
				throw new Error('Servicios de borradores/pedidos no disponibles para confirmar el borrador.');
			}
			const paidAmount = act.paidAmountVar
				? parseOptionalPaidAmount(nextVariables[act.paidAmountVar])
				: undefined;
			const finalized = await finalizeBotDraftOnPaymentProof(
				{
					getDb: () => ctx.db,
					getDraftService: () => ctx.draftService!,
					getOrderService: () => ctx.orderService!,
					...(ctx.customerService ? { getCustomerService: () => ctx.customerService! } : {}),
					getChatService: () => ctx.chatService
				},
				{
					businessId: ctx.businessId,
					channel: ctx.channel,
					customerPhone: ctx.customerPhone,
					customerName: ctx.customerName,
					orderStatus: act.orderStatus,
					...(paidAmount !== undefined ? { paidAmount } : {}),
					actor: ctx.actor,
					triggerMessageId: ctx.triggerMessageId
				}
			);
			if (!finalized.fromDraft || !finalized.orderCreated) {
				throw new Error(
					finalized.replyText || 'No se encontró un borrador de pedido completo para confirmar.'
				);
			}
			orderCreated = finalized.orderCreated;
			nextVariables.order_id = finalized.orderCreated.orderId;
			nextVariables.order_number = finalized.orderCreated.orderNumber;
			nextVariables.order_total = String(finalized.orderCreated.totalAmount);
			if (finalized.orderCreated.status) {
				nextVariables.order_status = finalized.orderCreated.status;
			}
			varsMutated = true;
		}
	}

	if (varsMutated && params.persistVariables) {
		await params.persistVariables(nextVariables);
	}

	for (const act of onMessageActions) {
		executedActions.push(describeLifecycleAction(act, topics));
	}

	return {
		variables: nextVariables,
		sandboxLogs,
		executedActions,
		...(orderCreated ? { orderCreated } : {})
	};
}

function actionMode(mode: string): 'minutes' | 'end_of_day' {
	return mode === 'minutes' ? 'minutes' : 'end_of_day';
}
