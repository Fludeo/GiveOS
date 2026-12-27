import { json, type RequestHandler } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { getDb } from '#lib/server/db/index';
import { businesses, chatSessions, orderItems, orders } from '#lib/server/db/schema';
import { getServices } from '#lib/server/container';
import { requireBusinessApiAccess } from '#lib/server/business-resolver';
import {
	buildBotDraftSummaryFromRecord,
	getBotDraftSessionId
} from '#lib/features/ai/application/bot-order-drafts.helper';
import {
	interpolateLifecycleTemplate,
	runStateTransitionHooks
} from '#lib/features/ai/application/state-lifecycle-runner';
import {
	appendFlowTrace,
	getPublishedFlowView,
	isTransitionEnabled,
	resolveActiveStateForTurn,
	resolveManualTransitionsForState,
	validateFlowTransition,
	type ChatAgentFlowState
} from '#lib/features/ai/domain/agent-flow.entity';
import { sliceHistoryByBlocks } from '#lib/features/ai/domain/prompt-cache.utils';
import { isBotPauseActive } from '#lib/features/messaging/domain/bot-pause.utils';
import {
	contactsMatch,
	type ChatFlowStateSummary,
	type MessagingChannelId
} from '#lib/features/messaging/domain/chat.entity';
import { DEFAULT_BUSINESS_TIMEZONE } from '#lib/shared/kernel';

export const POST: RequestHandler = async ({ request, locals }) => {
	const body = await request.json().catch(() => ({}));
	const {
		businessId,
		contactId,
		transitionId,
		channel = 'whatsapp',
		variables: extraVariables
	} = body;

	if (!businessId || !contactId || !transitionId) {
		return json(
			{ error: 'businessId, contactId y transitionId son requeridos' },
			{ status: 400 }
		);
	}

	const access = await requireBusinessApiAccess(locals, businessId, 'messages');
	if (!access.ok) return access.response;

	const activeChannel = (channel || 'whatsapp') as MessagingChannelId;
	const cleanContact =
		activeChannel === 'whatsapp'
			? String(contactId).replace(/\D/g, '') || String(contactId).trim()
			: String(contactId).trim();

	const actor = {
		type: 'user' as const,
		userId: locals.user?.id ?? null,
		name: locals.user?.name || locals.user?.email || 'Equipo'
	};

	const db = getDb();
	const { agentFlowService, chatService, draftService, orderService, customerService, eventBus } =
		getServices();
	const now = new Date();

	const [business, rawFlows, directSession] = await Promise.all([
		db.query.businesses.findFirst({ where: eq(businesses.id, businessId) }),
		agentFlowService.listFlows(businessId),
		agentFlowService.getSessionFlowState(businessId, activeChannel, cleanContact)
	]);

	let targetPhone = cleanContact;
	let sessionChatId = directSession?.chatSessionId ?? null;
	let currentSessionFlowState: ChatAgentFlowState | null = directSession?.state ?? null;

	// Si no hubo coincidencia exacta, buscar sesión por coincidencia de contacto (ej. prefijo 9 de Argentina)
	if (!sessionChatId) {
		const allChannelSessions = await db.query.chatSessions.findMany({
			where: and(
				eq(chatSessions.businessId, businessId),
				eq(chatSessions.channel, activeChannel)
			)
		});
		const matchedSession = allChannelSessions.find((s) =>
			contactsMatch(s.customerPhone, cleanContact)
		);
		if (matchedSession) {
			targetPhone = matchedSession.customerPhone;
			sessionChatId = matchedSession.id;
			currentSessionFlowState = matchedSession.agentFlowState ?? null;
		}
	}

	const publishedFlows = rawFlows.map((f) => getPublishedFlowView(f));
	const timezone = business?.settings?.timezone || DEFAULT_BUSINESS_TIMEZONE;
	const resolved = resolveActiveStateForTurn(
		publishedFlows,
		currentSessionFlowState,
		now.getTime(),
		undefined,
		timezone
	);

	if (!resolved) {
		return json(
			{ error: 'No hay un flujo publicado activo para esta conversación.' },
			{ status: 400 }
		);
	}

	const transition = resolved.state.transitions.find(
		(t) => t.id === transitionId && isTransitionEnabled(t) && t.mode === 'manual'
	);
	if (!transition) {
		return json(
			{
				error: `La transición manual "${transitionId}" no existe o no está habilitada en el estado "${resolved.state.name}".`
			},
			{ status: 400 }
		);
	}

	const check = validateFlowTransition(
		publishedFlows,
		resolved.flow,
		resolved.state,
		transition.targetType,
		transition.targetId,
		{ allowManual: true }
	);
	if (!check.valid) {
		return json({ error: check.reason }, { status: 400 });
	}

	// Validar inputFields declarados en la transición manual antes de modificar el estado
	const validatedInputVars: Record<string, string> = {};
	let draftUnitPriceOverride: number | null = null;
	const rawVarsObj =
		extraVariables && typeof extraVariables === 'object' ? (extraVariables as Record<string, unknown>) : {};

	for (const field of transition.inputFields ?? []) {
		const rawVal = rawVarsObj[field.key];
		const strVal = rawVal !== undefined && rawVal !== null ? String(rawVal).trim() : '';
		if (field.required && !strVal) {
			return json(
				{ error: `El campo "${field.label || field.key}" es obligatorio.` },
				{ status: 400 }
			);
		}
		if (field.applyToDraftUnitPrice && strVal) {
			const normalizedNum = Number(strVal.replace(/[$\s]/g, '').replace(',', '.'));
			if (!Number.isFinite(normalizedNum) || normalizedNum < 0) {
				return json(
					{
						error: `El campo "${field.label || field.key}" debe ser un número válido mayor o igual a 0.`
					},
					{ status: 400 }
				);
			}
			draftUnitPriceOverride = Number(normalizedNum.toFixed(2));
			validatedInputVars[field.key] = String(draftUnitPriceOverride);
		} else if (strVal) {
			validatedInputVars[field.key] = strVal;
		}
	}

	// Marcar la alerta actual como atendida antes de ejecutar onEnter del nuevo estado
	await chatService
		.acknowledgeSessionAlert(businessId, targetPhone, activeChannel, true, actor)
		.catch(() => {});

	const mergedVars: Record<string, string> = { ...resolved.variables };
	for (const [k, v] of Object.entries(rawVarsObj)) {
		const cleanKey = String(k).trim();
		if (cleanKey && v !== undefined && v !== null) {
			mergedVars[cleanKey] = String(v).trim();
		}
	}
	Object.assign(mergedVars, validatedInputVars);

	// Si un campo aplica como precio unitario custom del borrador activo, actualizar y bloquear el unitPrice
	if (draftUnitPriceOverride !== null) {
		const draftSessionId = getBotDraftSessionId(activeChannel, targetPhone);
		const summary = await draftService.getOrCreateActiveDraft(
			businessId,
			draftSessionId,
			`Pedido ${activeChannel.toUpperCase()} ${targetPhone}`
		);
		const orderEntry = summary.draft.payload.entries.find((e) => e.entityType === 'order');
		const existingLines = Array.isArray(orderEntry?.data?.lines) ? orderEntry!.data.lines : [];
		if (orderEntry && existingLines.length > 0) {
			let targetIdx = -1;
			for (let i = existingLines.length - 1; i >= 0; i--) {
				if ((Number(existingLines[i]?.unitPrice) || 0) === 0) {
					targetIdx = i;
					break;
				}
			}
			if (targetIdx === -1) {
				targetIdx = existingLines.length - 1;
			}
			const nextLines = existingLines.map((line: any, idx: number) =>
				idx === targetIdx
					? {
							...line,
							unitPrice: draftUnitPriceOverride,
							customPriceLocked: true
						}
					: line
			);
			const upserted = await draftService.upsertEntry({
				businessId,
				sessionId: draftSessionId,
				entryId: orderEntry.entryId || 'order-1',
				entityType: 'order',
				action: 'create',
				data: {
					...orderEntry.data,
					lines: nextLines
				},
				merge: false
			});
			const liveDraft = buildBotDraftSummaryFromRecord(
				upserted.summary.draft as any,
				activeChannel,
				targetPhone
			);
			if (liveDraft) {
				chatService.broadcast(businessId, {
					type: 'whatsapp:draft_updated',
					businessId,
					channel: activeChannel,
					phone: targetPhone,
					draft: liveDraft
				});
			}
		}
	}

	const sessionRow = sessionChatId
		? await db.query.chatSessions.findFirst({ where: eq(chatSessions.id, sessionChatId) })
		: null;
	const customerName = sessionRow?.customerName?.trim() || targetPhone;

	const hasResetFlowAction = (transition.actions ?? []).some(
		(a) => a.enabled !== false && a.type === 'reset_flow'
	);

	let finalFlowStateSummary: ChatFlowStateSummary | null = {
		phone: targetPhone,
		channel: activeChannel,
		flowId: check.nextFlow.id,
		flowName: check.nextFlow.name,
		stateId: check.nextState.id,
		stateName: check.nextState.name,
		updatedAt: now.toISOString(),
		manualTransitions: resolveManualTransitionsForState(
			check.nextFlow,
			check.nextState,
			publishedFlows
		)
	};

	const persistManualTransition = async (
		finalVars: Record<string, string>,
		executedActions?: string[]
	) => {
		if (hasResetFlowAction) {
			await agentFlowService.saveSessionFlowState(businessId, activeChannel, targetPhone, null);
			await chatService.clearSessionAlert(businessId, targetPhone, activeChannel).catch(() => {});
			finalFlowStateSummary = null;
			chatService.broadcast(businessId, {
				type: 'whatsapp:flow_state_updated',
				businessId,
				channel: activeChannel,
				phone: targetPhone,
				flowState: null
			});
			return;
		}
		const updatedAt = now.toISOString();
		const nextTrace = appendFlowTrace(resolved.trace, {
			at: updatedAt,
			kind: 'transition',
			mode: 'manual',
			fromStateId: resolved.state.id,
			fromStateName: resolved.state.name,
			toStateId: check.nextState.id,
			toStateName: check.nextState.name,
			toFlowName: check.nextFlow.name,
			trigger: transition.buttonLabel?.trim() || transition.when?.trim() || 'Avance manual',
			...(executedActions && executedActions.length > 0 ? { actions: executedActions } : {})
		});
		const nextFlowStatePayload: ChatAgentFlowState = {
			activeFlowId: check.nextFlow.id,
			currentStateId: check.nextState.id,
			variables: finalVars,
			updatedAt,
			trace: nextTrace
		};
		await agentFlowService.saveSessionFlowState(
			businessId,
			activeChannel,
			targetPhone,
			nextFlowStatePayload
		);
		finalFlowStateSummary = {
			...finalFlowStateSummary!,
			updatedAt,
			trace: nextTrace
		};
		chatService.broadcast(businessId, {
			type: 'whatsapp:flow_state_updated',
			businessId,
			channel: activeChannel,
			phone: targetPhone,
			flowState: finalFlowStateSummary
		});
	};

	let hookRes: Awaited<ReturnType<typeof runStateTransitionHooks>>;
	try {
		hookRes = await runStateTransitionHooks({
			fromState: resolved.state,
			toState: check.nextState,
			transitionActions: transition.actions,
			variables: mergedVars,
			ctx: {
				businessId,
				businessSettings: business?.settings,
				channel: activeChannel,
				customerPhone: targetPhone,
				customerName,
				actor,
				flowId: check.nextFlow.id,
				flowName: check.nextFlow.name,
				stateId: check.nextState.id,
				stateName: check.nextState.name,
				sessionChatId,
				isSandbox: false,
				now,
				db,
				chatService,
				draftService,
				orderService,
				customerService,
				eventBus
			},
			persistState: persistManualTransition
		});
	} catch (err) {
		const message =
			err instanceof Error ? err.message : 'No se pudo ejecutar la acción de la transición manual.';
		return json({ error: message }, { status: 400 });
	}

	const manualTriggerLabel =
		transition.buttonLabel?.trim() || transition.when?.trim() || 'Avance manual';
	await chatService.recordChatEvent({
		businessId,
		sessionId: sessionChatId,
		channel: activeChannel,
		customerPhone: targetPhone,
		type: hasResetFlowAction ? 'flow_reset' : 'flow_transition',
		mode: 'manual',
		actorType: 'user',
		actorUserId: actor.userId,
		actorName: actor.name,
		flowId: check.nextFlow.id,
		flowName: check.nextFlow.name,
		fromStateId: resolved.state.id,
		fromStateName: resolved.state.name,
		toStateId: hasResetFlowAction ? null : check.nextState.id,
		toStateName: hasResetFlowAction ? null : check.nextState.name,
		title: hasResetFlowAction
			? `Flujo reiniciado (${manualTriggerLabel})`
			: `${resolved.state.name} → ${check.nextState.name}`,
		summary: manualTriggerLabel,
		payload: {
			trigger: manualTriggerLabel,
			...(hookRes.executedActions.length > 0 ? { actions: hookRes.executedActions } : {}),
			variables: hookRes.variables
		}
	});

	let autoResponded = false;
	let replyText = '';

	const templateVars: Record<string, string> = {
		...hookRes.variables,
		customerName,
		customerPhone: targetPhone,
		nombreCliente: customerName,
		telefonoCliente: targetPhone
	};

	if (transition.replyMessage?.trim()) {
		const rendered = interpolateLifecycleTemplate(
			transition.replyMessage.trim(),
			templateVars
		).trim();
		if (rendered) {
			await chatService.sendMessage(businessId, targetPhone, rendered, activeChannel, true);
			autoResponded = true;
			replyText = rendered;
		}
	} else if (!hasResetFlowAction && transition.autoRespond !== false) {
		const latestSession = sessionChatId
			? await db.query.chatSessions.findFirst({ where: eq(chatSessions.id, sessionChatId) })
			: await db.query.chatSessions.findFirst({
					where: and(
						eq(chatSessions.businessId, businessId),
						eq(chatSessions.channel, activeChannel),
						eq(chatSessions.customerPhone, targetPhone)
					)
				});

		const stillPaused = isBotPauseActive(latestSession ?? null, now);
		if (!stillPaused) {
			if (check.nextState.mode === 'static' && check.nextState.staticMessage?.trim()) {
				const rendered = interpolateLifecycleTemplate(
					check.nextState.staticMessage.trim(),
					templateVars
				).trim();
				if (rendered) {
					await chatService.sendMessage(businessId, targetPhone, rendered, activeChannel, true);
					autoResponded = true;
					replyText = rendered;
				}
			} else if (check.nextState.mode !== 'static') {
				const allMsgs = await chatService.getConversationsWithMessages(businessId, activeChannel);
				const contactMsgs = allMsgs
					.filter((m) => contactsMatch(m.from, targetPhone))
					.reverse();
				const historySource = sliceHistoryByBlocks(contactMsgs, 20, 10);
				const chatHistory = historySource
					.map((msg) => ({
						role: msg.fromMe ? ('assistant' as const) : ('user' as const),
						text: msg.text.trim(),
						timestamp: msg.timestamp
					}))
					.filter((m) => Boolean(m.text));

				const { ecommerceBotService: botService } = getServices();
				const botOutput = await botService.processMessage({
					businessId,
					channel: activeChannel,
					customerPhone: targetPhone,
					customerName,
					messageText:
						'[Sistema: el equipo humano acaba de aprobar y avanzar la conversación a este estado. Continúa atendiendo al cliente directamente según el objetivo actual sin mencionar transiciones ni pasos internos.]',
					chatHistory,
					customSystemPrompt: business?.settings?.integrations?.bot?.systemPrompt
				});

				if (botOutput.replyText?.trim()) {
					await chatService.sendMessage(
						businessId,
						targetPhone,
						botOutput.replyText,
						activeChannel,
						true
					);
					autoResponded = true;
					replyText = botOutput.replyText;
				}

				if (botOutput.orderCreated && !botOutput.orderCreated.alreadyBroadcasted) {
					const fullOrder = await db.query.orders.findFirst({
						where: eq(orders.id, botOutput.orderCreated.orderId)
					});
					const items = await db.query.orderItems.findMany({
						where: eq(orderItems.orderId, botOutput.orderCreated.orderId)
					});
					chatService.broadcast(businessId, {
						type: 'whatsapp:unconfirmed_order_created',
						businessId,
						channel: activeChannel,
						phone: targetPhone,
						order: {
							...(fullOrder || botOutput.orderCreated),
							items: items || []
						}
					});
				}
			}
		}
	}

	return json({
		success: true,
		flowState: finalFlowStateSummary,
		autoResponded,
		replyText,
		orderCreated: hookRes.orderCreated ?? null
	});
};
