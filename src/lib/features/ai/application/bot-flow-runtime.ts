import type { AiTool } from '../domain/ai-provider.interface';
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
import type { AgentFlowService } from './agent-flow.service';
import type { ChatService } from '#lib/features/messaging/application/chat.service';
import type { MessagingChannelId } from '#lib/features/messaging/domain/chat.entity';

export interface FlowTurnSetupResult {
	allFlows: AgentFlow[];
	resolvedFlow: ResolvedFlowTurn | null;
	sessionChatId: string | null;
	sandboxFlowState: ChatAgentFlowState | null;
}

export async function resolveBotFlowForTurn(params: {
	businessId: string;
	activeChannel: MessagingChannelId;
	customerPhone: string;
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
}): Promise<FlowTurnSetupResult> {
	let allFlows: AgentFlow[] = [];
	let resolvedFlow: ResolvedFlowTurn | null = null;
	let sessionChatId: string | null = null;
	let currentSandboxFlowState = params.sandboxFlowState;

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
					params.now.getTime()
				);
				if (resolvedFlow) {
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
					params.now.getTime()
				);
				if (resolvedFlow && sessionChatId) {
					const turnTimestamp = params.now.toISOString();
					await params.agentFlowService.saveSessionFlowState(
						params.businessId,
						params.activeChannel,
						params.customerPhone,
						{
							activeFlowId: resolvedFlow.flow.id,
							currentStateId: resolvedFlow.state.id,
							variables: resolvedFlow.variables,
							updatedAt: turnTimestamp
						}
					);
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

	return {
		allFlows,
		resolvedFlow,
		sessionChatId,
		sandboxFlowState: currentSandboxFlowState
	};
}

export async function evaluateDeterministicFlowTurn(params: {
	businessId: string;
	activeChannel: MessagingChannelId;
	customerPhone: string;
	messageText: string;
	now: Date;
	isSandbox: boolean;
	sessionChatId: string | null;
	allFlows: AgentFlow[];
	resolvedFlow: ResolvedFlowTurn;
	sandboxFlowState: ChatAgentFlowState | null;
	agentFlowService: AgentFlowService;
	chatService: ChatService;
}): Promise<{
	resolvedFlow: ResolvedFlowTurn;
	sandboxFlowState: ChatAgentFlowState | null;
	shortCircuitReply?: {
		replyText: string;
		flowTrace: {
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
		};
	};
}> {
	let resolvedFlow = params.resolvedFlow;
	let currentSandboxFlowState = params.sandboxFlowState;
	const prevFlow = resolvedFlow.flow;
	const prevState = resolvedFlow.state;
	const activePrevTransitions = getActiveStateTransitions(prevFlow, prevState, params.allFlows);
	const matchedDet = matchDeterministicTransition(activePrevTransitions, params.messageText);

	if (matchedDet) {
		const check = validateFlowTransition(
			params.allFlows,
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
				updatedAt: params.now.toISOString()
			};
			if (params.isSandbox) {
				currentSandboxFlowState = nextFlowState;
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
					resolvedFlow,
					sandboxFlowState: currentSandboxFlowState,
					shortCircuitReply: {
						replyText: check.nextState.staticMessage.trim(),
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
						}
					}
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
					resolvedFlow,
					sandboxFlowState: currentSandboxFlowState,
					shortCircuitReply: {
						replyText: staticReply,
						flowTrace: {
							flowId: prevFlow.id,
							flowName: prevFlow.name,
							stateId: prevState.id,
							stateName: prevState.name,
							variables: resolvedFlow.variables
						}
					}
				};
			}
		}
	}

	return {
		resolvedFlow,
		sandboxFlowState: currentSandboxFlowState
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
	const activeTransitions = getActiveStateTransitions(turnFlow.flow, turnFlow.state, allFlows);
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
	const activeTransitions = getActiveStateTransitions(flow, state, allFlows);
	const allowedToolNames = [...(state.allowedTools ?? [])];
	if (activeTransitions.length > 0) {
		allowedToolNames.push('transition_flow' as any);
	}
	const toolsLine =
		allowedToolNames.length > 0
			? allowedToolNames.join(', ')
			: '(ninguna — respondé únicamente con texto sin invocar herramientas)';

	return `\n\n[ESTADO ACTUAL DEL FLUJO: "${flow.name}" -> "${state.name}"]\nObjetivo obligatorio de este paso (PRIORIDAD MÁXIMA): ${state.objective}\nHerramientas permitidas en este paso (PROHIBIDO usar otras): ${toolsLine}\nVariables capturadas: ${varsJson}\nTransiciones permitidas:\n${formatFlowTransitionsList(resolvedFlow, allFlows)}\nRegla del paso: Cumple TODOS los requisitos del objetivo de este paso (incluyendo notas, personalizaciones o datos obligatorios) antes de cerrar el pedido o llamar a transition_flow.`;
}
