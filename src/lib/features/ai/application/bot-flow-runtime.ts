import type { AiTool } from '../domain/ai-provider.interface';
import type { AppDb } from '#lib/server/db/index';
import { DEFAULT_BUSINESS_TIMEZONE, type DomainEventBus } from '#lib/shared/kernel';
import {
	appendFlowTrace,
	getActiveStateTransitions,
	getPublishedFlowView,
	resolveActiveStateForTurn,
	resolveManualTransitionsForState,
	validateFlowTransition,
	type AgentFlow,
	type AgentFlowState,
	type ChatAgentFlowState,
	type FlowTraceEvent,
	type ResolvedFlowTurn
} from '../domain/agent-flow.entity';
import { matchDeterministicTransition } from '../domain/agent-flow-validation';
import type { AgentFlowService } from './agent-flow.service';
import type { ChatService } from '#lib/features/messaging/application/chat.service';
import type { MessagingChannelId } from '#lib/features/messaging/domain/chat.entity';
import type { DraftService } from '#lib/features/drafts/application/draft.service';
import type { OrderService } from '#lib/features/orders/application/order.service';
import type { CustomerService } from '#lib/features/customers/application/customer.service';
import {
	interpolateLifecycleTemplate,
	runStateOnMessageHooks,
	runStateTransitionHooks,
	type CreatedOrderActionResult
} from './state-lifecycle-runner';

export interface FlowTurnSetupResult {
	allFlows: AgentFlow[];
	resolvedFlow: ResolvedFlowTurn | null;
	sessionChatId: string | null;
	sandboxFlowState: ChatAgentFlowState | null;
	lifecycleLogs: string[];
}

export async function resolveBotFlowForTurn(params: {
	businessId: string;
	businessSettings?: any;
	activeChannel: MessagingChannelId;
	customerPhone: string;
	customerName?: string;
	triggerMessageId?: string | null;
	now: Date;
	isSandbox: boolean;
	sandboxFlowState: ChatAgentFlowState | null;
	sandboxFlowOverride?: {
		id: string;
		name?: string;
		initialStateId?: string;
		states?: AgentFlowState[];
	};
	sandboxInitialFlowId?: string | null;
	agentFlowService: AgentFlowService;
	chatService: ChatService;
	draftService?: DraftService;
	orderService?: OrderService;
	customerService?: CustomerService;
	db?: AppDb;
	eventBus?: DomainEventBus;
}): Promise<FlowTurnSetupResult> {
	let allFlows: AgentFlow[] = [];
	let resolvedFlow: ResolvedFlowTurn | null = null;
	let sessionChatId: string | null = null;
	let currentSandboxFlowState = params.sandboxFlowState;
	const lifecycleLogs: string[] = [];
	const timeZone = params.businessSettings?.timezone || DEFAULT_BUSINESS_TIMEZONE;

	try {
		const rawFlows = await params.agentFlowService.listFlows(params.businessId);
		allFlows = params.isSandbox ? rawFlows : rawFlows.map((f) => getPublishedFlowView(f));

		if (allFlows.some((f) => f.isActive)) {
			if (params.isSandbox) {
				const override = params.sandboxFlowOverride;
				const requestedInitialFlowId = params.sandboxInitialFlowId;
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
				resolvedFlow = resolveActiveStateForTurn(
					flowsForSandbox,
					currentSandboxFlowState,
					params.now.getTime(),
					undefined,
					timeZone
				);
				if (resolvedFlow) {
					if (resolvedFlow.wasReset && params.db) {
						const hookRes = await runStateTransitionHooks({
							fromState: null,
							toState: resolvedFlow.state,
							variables: resolvedFlow.variables,
							ctx: {
								businessId: params.businessId,
								businessSettings: params.businessSettings,
								channel: params.activeChannel,
								customerPhone: params.customerPhone,
								customerName: params.customerName,
								triggerMessageId: params.triggerMessageId,
								flowId: resolvedFlow.flow.id,
								flowName: resolvedFlow.flow.name,
								stateId: resolvedFlow.state.id,
								stateName: resolvedFlow.state.name,
								sessionChatId: null,
								isSandbox: true,
								now: params.now,
								db: params.db,
								chatService: params.chatService,
								draftService: params.draftService,
								orderService: params.orderService,
								customerService: params.customerService,
								eventBus: params.eventBus
							},
							persistState: async (nextVars) => {
								resolvedFlow = { ...resolvedFlow!, variables: nextVars };
							}
						});
						lifecycleLogs.push(...hookRes.sandboxLogs);
					}
					currentSandboxFlowState = {
						activeFlowId: resolvedFlow.flow.id,
						currentStateId: resolvedFlow.state.id,
						variables: resolvedFlow.variables,
						updatedAt: params.now.toISOString()
					};
				}
			} else {
				const sessionStateInfo = await params.agentFlowService.getSessionFlowState(
					params.businessId,
					params.activeChannel,
					params.customerPhone
				);
				sessionChatId = sessionStateInfo?.chatSessionId ?? null;
				resolvedFlow = resolveActiveStateForTurn(
					allFlows,
					sessionStateInfo?.state,
					params.now.getTime(),
					undefined,
					timeZone
				);
				if (resolvedFlow && sessionChatId) {
					const turnTimestamp = params.now.toISOString();
					const prevSessionState = sessionStateInfo?.state ?? null;
					const prevFlowObj = prevSessionState
						? allFlows.find((f) => f.id === prevSessionState.activeFlowId)
						: undefined;
					const prevStateObj = prevFlowObj?.states.find(
						(s) => s.id === prevSessionState?.currentStateId
					);
					const buildNextTrace = (executedActions?: string[]): FlowTraceEvent[] | undefined => {
						if (!resolvedFlow!.wasReset) return resolvedFlow!.trace;
						return appendFlowTrace(resolvedFlow!.trace, {
							at: turnTimestamp,
							kind: 'reset',
							mode: 'system',
							...(prevStateObj
								? { fromStateId: prevStateObj.id, fromStateName: prevStateObj.name }
								: {}),
							toStateId: resolvedFlow!.state.id,
							toStateName: resolvedFlow!.state.name,
							toFlowName: resolvedFlow!.flow.name,
							trigger: prevSessionState ? 'Reinicio automático del flujo' : 'Inicio de conversación',
							...(executedActions && executedActions.length > 0 ? { actions: executedActions } : {})
						});
					};
					const persistInitial = async (
						nextVars: Record<string, string>,
						executedActions?: string[]
					) => {
						const nextTrace = buildNextTrace(executedActions);
						await params.agentFlowService.saveSessionFlowState(
							params.businessId,
							params.activeChannel,
							params.customerPhone,
							{
								activeFlowId: resolvedFlow!.flow.id,
								currentStateId: resolvedFlow!.state.id,
								variables: nextVars,
								updatedAt: turnTimestamp,
								...(nextTrace && nextTrace.length > 0 ? { trace: nextTrace } : {})
							}
						);
						resolvedFlow = {
							...resolvedFlow!,
							variables: nextVars,
							...(nextTrace ? { trace: nextTrace } : {})
						};
						if (resolvedFlow.wasReset) {
							params.chatService.broadcast(params.businessId, {
								type: 'whatsapp:flow_state_updated',
								businessId: params.businessId,
								channel: params.activeChannel,
								phone: params.customerPhone,
								flowState: {
									phone: params.customerPhone,
									channel: params.activeChannel,
									flowId: resolvedFlow.flow.id,
									flowName: resolvedFlow.flow.name,
									stateId: resolvedFlow.state.id,
									stateName: resolvedFlow.state.name,
									updatedAt: turnTimestamp,
									manualTransitions: resolveManualTransitionsForState(
										resolvedFlow.flow,
										resolvedFlow.state,
										allFlows
									),
									...(nextTrace && nextTrace.length > 0 ? { trace: nextTrace } : {})
								}
							});
						}
					};

					if (resolvedFlow.wasReset && params.db) {
						const hookRes = await runStateTransitionHooks({
							fromState: null,
							toState: resolvedFlow.state,
							variables: resolvedFlow.variables,
							ctx: {
								businessId: params.businessId,
								businessSettings: params.businessSettings,
								channel: params.activeChannel,
								customerPhone: params.customerPhone,
								customerName: params.customerName,
								triggerMessageId: params.triggerMessageId,
								flowId: resolvedFlow.flow.id,
								flowName: resolvedFlow.flow.name,
								stateId: resolvedFlow.state.id,
								stateName: resolvedFlow.state.name,
								sessionChatId,
								isSandbox: false,
								now: params.now,
								db: params.db,
								chatService: params.chatService,
								draftService: params.draftService,
								orderService: params.orderService,
								customerService: params.customerService,
								eventBus: params.eventBus
							},
							persistState: persistInitial
						});
						resolvedFlow = { ...resolvedFlow, variables: hookRes.variables };
						await params.chatService.recordChatEvent?.({
							businessId: params.businessId,
							sessionId: sessionChatId,
							channel: params.activeChannel,
							customerPhone: params.customerPhone,
							type: 'flow_reset',
							mode: 'system',
							actorType: 'system',
							messageId: params.triggerMessageId ?? null,
							flowId: resolvedFlow.flow.id,
							flowName: resolvedFlow.flow.name,
							fromStateId: prevStateObj?.id ?? null,
							fromStateName: prevStateObj?.name ?? null,
							toStateId: resolvedFlow.state.id,
							toStateName: resolvedFlow.state.name,
							title: prevSessionState ? 'Reinicio automático del flujo' : 'Inicio de conversación',
							summary: `Estado: "${resolvedFlow.state.name}"`,
							payload: {
								trigger: prevSessionState
									? 'Reinicio automático del flujo'
									: 'Inicio de conversación',
								...(hookRes.executedActions.length > 0 ? { actions: hookRes.executedActions } : {}),
								variables: hookRes.variables
							}
						});
					} else {
						await persistInitial(resolvedFlow.variables);
					}
				}
			}
		}
	} catch (flowErr) {
		console.error('[EcommerceBotService] Error cargando flujo de estados:', flowErr);
	}

	return {
		allFlows,
		resolvedFlow,
		sessionChatId,
		sandboxFlowState: currentSandboxFlowState,
		lifecycleLogs
	};
}

export async function evaluateDeterministicFlowTurn(params: {
	businessId: string;
	businessSettings?: any;
	activeChannel: MessagingChannelId;
	customerPhone: string;
	customerName?: string;
	messageText: string;
	triggerMessageId?: string | null;
	incomingMedia?: {
		imageCount: number;
		audioCount: number;
		videoCount?: number;
	};
	now: Date;
	isSandbox: boolean;
	sessionChatId: string | null;
	allFlows: AgentFlow[];
	resolvedFlow: ResolvedFlowTurn;
	sandboxFlowState: ChatAgentFlowState | null;
	agentFlowService: AgentFlowService;
	chatService: ChatService;
	draftService?: DraftService;
	orderService?: OrderService;
	customerService?: CustomerService;
	db?: AppDb;
	eventBus?: DomainEventBus;
	initialLifecycleLogs?: string[];
}): Promise<{
	resolvedFlow: ResolvedFlowTurn;
	sandboxFlowState: ChatAgentFlowState | null;
	lifecycleLogs: string[];
	orderCreated?: CreatedOrderActionResult;
	shortCircuitReply?: {
		replyText: string;
		flowTrace: {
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
		};
	};
}> {
	let resolvedFlow = params.resolvedFlow;
	let currentSandboxFlowState = params.sandboxFlowState;
	let orderCreated: CreatedOrderActionResult | undefined = undefined;
	const lifecycleLogs: string[] = [...(params.initialLifecycleLogs ?? [])];
	const prevFlow = resolvedFlow.flow;
	const prevState = resolvedFlow.state;
	if (params.isSandbox && params.db && (prevState.onMessage ?? []).some((a) => a.enabled !== false)) {
		const msgHookRes = await runStateOnMessageHooks({
			state: prevState,
			variables: resolvedFlow.variables,
			messageText: params.messageText,
			ctx: {
				businessId: params.businessId,
				businessSettings: params.businessSettings,
				channel: params.activeChannel,
				customerPhone: params.customerPhone,
				customerName: params.customerName,
				messageText: params.messageText,
				triggerMessageId: params.triggerMessageId,
				flowId: prevFlow.id,
				flowName: prevFlow.name,
				stateId: prevState.id,
				stateName: prevState.name,
				sessionChatId: params.sessionChatId,
				isSandbox: true,
				now: params.now,
				db: params.db,
				chatService: params.chatService,
				draftService: params.draftService,
				orderService: params.orderService,
				customerService: params.customerService,
				eventBus: params.eventBus
			},
			persistVariables: async (nextVars) => {
				resolvedFlow = { ...resolvedFlow, variables: nextVars };
			}
		});
		lifecycleLogs.push(...msgHookRes.sandboxLogs);
	}
	const buildStaticTemplateVars = (vars: Record<string, string>): Record<string, string> => ({
		...vars,
		customerName: params.customerName?.trim() || params.customerPhone,
		customerPhone: params.customerPhone,
		nombreCliente: params.customerName?.trim() || params.customerPhone,
		telefonoCliente: params.customerPhone,
		mensaje: params.messageText.trim(),
		messageText: params.messageText.trim()
	});

	const activePrevTransitions = getActiveStateTransitions(prevFlow, prevState, params.allFlows);
	const matchedDet = matchDeterministicTransition(
		activePrevTransitions,
		params.messageText,
		params.incomingMedia
	);

	if (matchedDet) {
		const check = validateFlowTransition(
			params.allFlows,
			prevFlow,
			prevState,
			matchedDet.targetType,
			matchedDet.targetId,
			{ allowDeterministic: true }
		);
		if (check.valid) {
			const mediaLabels: Record<string, string> = {
				media_image: 'Imagen adjunta',
				media_audio: 'Audio adjunto',
				media_video: 'Video adjunto',
				media_any: 'Archivo adjunto'
			};
			const detTrigger =
				matchedDet.matchType && mediaLabels[matchedDet.matchType]
					? mediaLabels[matchedDet.matchType]
					: matchedDet.patterns && matchedDet.patterns.length > 0
						? `Regla (${matchedDet.matchType ?? 'exact'}): ${matchedDet.patterns.slice(0, 3).join(', ')}`
						: matchedDet.when?.trim() || 'Regla determinista';
			const hasResetFlowAction = (matchedDet.actions ?? []).some(
				(a) => a.enabled !== false && a.type === 'reset_flow'
			);
			let nextTraceState: FlowTraceEvent[] = resolvedFlow.trace ?? [];
			const persistDetTransition = async (
				nextVars: Record<string, string>,
				executedActions?: string[]
			) => {
				if (hasResetFlowAction && !params.isSandbox && params.sessionChatId) {
					await params.agentFlowService.saveSessionFlowState(
						params.businessId,
						params.activeChannel,
						params.customerPhone,
						null
					);
					await params.chatService
						.clearSessionAlert(params.businessId, params.customerPhone, params.activeChannel)
						.catch(() => {});
					params.chatService.broadcast(params.businessId, {
						type: 'whatsapp:flow_state_updated',
						businessId: params.businessId,
						channel: params.activeChannel,
						phone: params.customerPhone,
						flowState: null
					});
					return;
				}
				nextTraceState = appendFlowTrace(resolvedFlow.trace, {
					at: params.now.toISOString(),
					kind: 'transition',
					mode: 'deterministic',
					fromStateId: prevState.id,
					fromStateName: prevState.name,
					toStateId: check.nextState.id,
					toStateName: check.nextState.name,
					toFlowName: check.nextFlow.name,
					trigger: detTrigger,
					...(executedActions && executedActions.length > 0 ? { actions: executedActions } : {})
				});
				const nextFlowState: ChatAgentFlowState = {
					activeFlowId: check.nextFlow.id,
					currentStateId: check.nextState.id,
					variables: nextVars,
					updatedAt: params.now.toISOString(),
					trace: nextTraceState
				};
				if (params.isSandbox) {
					currentSandboxFlowState = hasResetFlowAction ? null : nextFlowState;
				} else if (params.sessionChatId) {
					await params.agentFlowService.saveSessionFlowState(
						params.businessId,
						params.activeChannel,
						params.customerPhone,
						nextFlowState
					);
					params.chatService.broadcast(params.businessId, {
						type: 'whatsapp:flow_state_updated',
						businessId: params.businessId,
						channel: params.activeChannel,
						phone: params.customerPhone,
						flowState: {
							phone: params.customerPhone,
							channel: params.activeChannel,
							flowId: check.nextFlow.id,
							flowName: check.nextFlow.name,
							stateId: check.nextState.id,
							stateName: check.nextState.name,
							updatedAt: nextFlowState.updatedAt,
							manualTransitions: resolveManualTransitionsForState(
								check.nextFlow,
								check.nextState,
								params.allFlows
							),
							trace: nextTraceState
						}
					});
				}
			};

			let nextVars = resolvedFlow.variables;
			let transitionFailed = false;
			let executedActions: string[] = [];
			if (params.db) {
				try {
					const hookRes = await runStateTransitionHooks({
						fromState: prevState,
						toState: check.nextState,
						transitionActions: matchedDet.actions,
						variables: resolvedFlow.variables,
						ctx: {
							businessId: params.businessId,
							businessSettings: params.businessSettings,
							channel: params.activeChannel,
							customerPhone: params.customerPhone,
							customerName: params.customerName,
							messageText: params.messageText,
							triggerMessageId: params.triggerMessageId,
							flowId: check.nextFlow.id,
							flowName: check.nextFlow.name,
							stateId: check.nextState.id,
							stateName: check.nextState.name,
							sessionChatId: params.sessionChatId,
							isSandbox: params.isSandbox,
							now: params.now,
							db: params.db,
							chatService: params.chatService,
							draftService: params.draftService,
							orderService: params.orderService,
							customerService: params.customerService,
							eventBus: params.eventBus
						},
						persistState: persistDetTransition
					});
					nextVars = hookRes.variables;
					executedActions = hookRes.executedActions;
					if (hookRes.orderCreated) orderCreated = hookRes.orderCreated;
					lifecycleLogs.push(...hookRes.sandboxLogs);
				} catch (hookErr) {
					transitionFailed = true;
					const errMsg =
						hookErr instanceof Error ? hookErr.message : 'Error ejecutando acción de transición.';
					console.warn('[BotFlowRuntime] Transición determinista abortada por error en acción:', errMsg);
					if (params.isSandbox) {
						lifecycleLogs.push(`[transition] Error (abortada): ${errMsg}`);
					}
				}
			} else {
				await persistDetTransition(nextVars);
			}

			if (!transitionFailed) {
				if (!params.isSandbox) {
					await params.chatService.recordChatEvent?.({
						businessId: params.businessId,
						sessionId: params.sessionChatId,
						channel: params.activeChannel,
						customerPhone: params.customerPhone,
						type: hasResetFlowAction ? 'flow_reset' : 'flow_transition',
						mode: 'deterministic',
						actorType: 'customer',
						actorName: params.customerName || params.customerPhone,
						messageId: params.triggerMessageId ?? null,
						flowId: check.nextFlow.id,
						flowName: check.nextFlow.name,
						fromStateId: prevState.id,
						fromStateName: prevState.name,
						toStateId: hasResetFlowAction ? null : check.nextState.id,
						toStateName: hasResetFlowAction ? null : check.nextState.name,
						title: hasResetFlowAction
							? 'Flujo reiniciado por regla'
							: `${prevState.name} → ${check.nextState.name}`,
						summary: detTrigger,
						payload: {
							trigger: detTrigger,
							triggerMessageText: params.messageText.trim().slice(0, 240),
							...(executedActions.length > 0 ? { actions: executedActions } : {}),
							variables: nextVars
						}
					});
				}

				resolvedFlow = {
					flow: check.nextFlow,
					state: check.nextState,
					variables: nextVars,
					wasReset: false,
					trace: nextTraceState
				};

				if (check.nextState.mode === 'static' && check.nextState.staticMessage?.trim()) {
					const renderedStatic =
						interpolateLifecycleTemplate(
							check.nextState.staticMessage.trim(),
							buildStaticTemplateVars(resolvedFlow.variables)
						).trim() || check.nextState.staticMessage.trim();
					return {
						resolvedFlow,
						sandboxFlowState: currentSandboxFlowState,
						lifecycleLogs,
						...(orderCreated ? { orderCreated } : {}),
						shortCircuitReply: {
							replyText: renderedStatic,
							flowTrace: {
								flowId: prevFlow.id,
								flowName: prevFlow.name,
								stateId: prevState.id,
								stateName: prevState.name,
								variables: resolvedFlow.variables,
								...(lifecycleLogs.length > 0 ? { lifecycleLogs } : {}),
								transitionedTo: {
									flowId: check.nextFlow.id,
									flowName: check.nextFlow.name,
									stateId: check.nextState.id,
									stateName: check.nextState.name
								}
							}
						}
					};
				}
			}
		}
	} else if (prevState.mode === 'static') {
		const hasAiTransitions = activePrevTransitions.some(
			(t) => (t.mode ?? 'ai') === 'ai'
		);
		if (!hasAiTransitions) {
			const staticReply = resolvedFlow.wasReset
				? prevState.staticMessage?.trim()
				: prevState.fallbackMessage?.trim() || prevState.staticMessage?.trim();
			if (staticReply) {
				const renderedStatic =
					interpolateLifecycleTemplate(
						staticReply,
						buildStaticTemplateVars(resolvedFlow.variables)
					).trim() || staticReply;
				return {
					resolvedFlow,
					sandboxFlowState: currentSandboxFlowState,
					lifecycleLogs,
					shortCircuitReply: {
						replyText: renderedStatic,
						flowTrace: {
							flowId: prevFlow.id,
							flowName: prevFlow.name,
							stateId: prevState.id,
							stateName: prevState.name,
							variables: resolvedFlow.variables,
							...(lifecycleLogs.length > 0 ? { lifecycleLogs } : {})
						}
					}
				};
			}
		}
	}

	return {
		resolvedFlow,
		sandboxFlowState: currentSandboxFlowState,
		lifecycleLogs,
		...(orderCreated ? { orderCreated } : {})
	};
}

export const TRANSITION_FLOW_TOOL: AiTool = {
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
};

/**
 * Devuelve SIEMPRE el mismo set estable y determinista de herramientas para el bot
 * (todas las tools base + `transition_flow`) para preservar intacta la clave de Context Caching
 * y el caché implícito de Gemini entre estados y transiciones.
 * La restricción real por estado se aplica tanto en las instrucciones del paso como en
 * el guard estricto de servidor dentro de `executeBotToolCall`.
 */
export function buildStableBotTools(baseTools: AiTool[]): AiTool[] {
	if (baseTools.some((t) => t.name === TRANSITION_FLOW_TOOL.name)) {
		return [...baseTools];
	}
	return [...baseTools, TRANSITION_FLOW_TOOL];
}

export function buildFlowTools(
	baseTools: AiTool[],
	_turnFlow: ResolvedFlowTurn | null,
	_allFlows: AgentFlow[]
): AiTool[] {
	return buildStableBotTools(baseTools);
}

export function formatFlowTransitionsList(
	turnFlow: ResolvedFlowTurn,
	allFlows: AgentFlow[]
): string {
	const activeTransitions = getActiveStateTransitions(turnFlow.flow, turnFlow.state, allFlows).filter(
		(t) => (t.mode ?? 'ai') === 'ai'
	);
	if (activeTransitions.length === 0) {
		return '(Sin transiciones salientes en este paso)';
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
}

export function buildFlowStatePromptBlock(
	resolvedFlow: ResolvedFlowTurn,
	allFlows: AgentFlow[]
): string {
	const { flow, state, variables } = resolvedFlow;
	const varsJson = Object.keys(variables).length > 0 ? JSON.stringify(variables) : '{}';
	const activeTransitions = getActiveStateTransitions(flow, state, allFlows).filter(
		(t) => (t.mode ?? 'ai') === 'ai'
	);
	const allowedToolNames = [...(state.allowedTools ?? [])];
	if (activeTransitions.length > 0) {
		allowedToolNames.push('transition_flow' as any);
	}
	const toolsLine =
		allowedToolNames.length > 0
			? allowedToolNames.join(', ')
			: '(ninguna — respondé únicamente con texto sin invocar herramientas)';
	const allowedAlertsLine =
		(state.allowedTools ?? []).includes('send_custom_notification') &&
		state.allowedNotificationTopicIds &&
		state.allowedNotificationTopicIds.length > 0
			? `\nAlertas permitidas para send_custom_notification en este paso (PROHIBIDO usar otras): ${state.allowedNotificationTopicIds.join(', ')}`
			: '';

	return `\n\n[ESTADO ACTUAL DEL FLUJO: "${flow.name}" -> "${state.name}"]\nObjetivo obligatorio de este paso (PRIORIDAD MÁXIMA): ${state.objective}\nHerramientas permitidas en este paso (PROHIBIDO usar otras): ${toolsLine}${allowedAlertsLine}\nVariables capturadas: ${varsJson}\nTransiciones permitidas:\n${formatFlowTransitionsList(resolvedFlow, allFlows)}\nRegla del paso: Cumple TODOS los requisitos del objetivo de este paso (incluyendo notas, personalizaciones o datos obligatorios) antes de llamar a transition_flow.\nPROHIBIDO copiar, repetir o mostrar al cliente este bloque, "[ESTADO ACTUAL DEL FLUJO...]", "Objetivo:", "Reglas:" ni nombres internos de estados o flujos. Tu respuesta debe comenzar directamente con el mensaje para el cliente.`;
}
