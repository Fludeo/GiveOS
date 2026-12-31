import { AGENT_FLOW_TOOLS, AGENT_FLOW_TOOL_LABELS, type AgentFlowToolId } from './bot-tool-registry';
import { DEFAULT_BUSINESS_TIMEZONE } from '#lib/shared/kernel';
import type { ChatEventColor } from '#lib/features/messaging/domain/chat-event.entity';

// Fuente única: ver bot-tool-registry.ts. Se re-exporta para no romper los imports existentes.
export { AGENT_FLOW_TOOLS, AGENT_FLOW_TOOL_LABELS, type AgentFlowToolId };

export type AgentFlowTransitionMode = 'ai' | 'deterministic' | 'manual';
export type AgentFlowTransitionMatchType =
	| 'exact'
	| 'contains'
	| 'regex'
	| 'media_any'
	| 'media_image'
	| 'media_audio'
	| 'media_video';
export type AgentFlowEndResetMode = 'manual' | 'timeout' | 'next_day';

export interface AgentFlowManualInputField {
	key: string;
	label: string;
	placeholder?: string;
	required?: boolean;
	applyToDraftUnitPrice?: boolean;
}

export interface AgentFlowTransition {
	id: string;
	when: string;
	targetType: 'state' | 'flow';
	targetId: string;
	enabled?: boolean;
	mode?: AgentFlowTransitionMode;
	matchType?: AgentFlowTransitionMatchType;
	patterns?: string[];
	buttonLabel?: string;
	autoRespond?: boolean;
	/** Si true (default), pide confirmación en un modal antes de ejecutar cuando no hay inputFields. */
	requireConfirmation?: boolean;
	/** Mensaje fijo opcional (0 tokens, soporta {{variables}}) que se envía al cliente al presionar el botón manual. */
	replyMessage?: string;
	inputFields?: AgentFlowManualInputField[];
	/** Acciones programáticas (0 tokens) ejecutadas al disparar la transición (ai, deterministic o manual). */
	actions?: StateLifecycleAction[];
	groupId?: string;
	position?: { x: number; y: number };
}

export type AgentFlowCatalogMode = 'all' | 'selected' | 'none';
export type AgentFlowStateMode = 'ai' | 'static';

export type StateLifecycleAction =
	| {
			id: string;
			type: 'notify';
			topicId: string;
			messageTemplate?: string;
			enabled?: boolean;
	  }
	| {
			id: string;
			type: 'pause_bot';
			mode: 'minutes' | 'end_of_day';
			durationMinutes?: number;
			enabled?: boolean;
	  }
	| { id: string; type: 'resume_bot'; enabled?: boolean }
	| { id: string; type: 'set_variables'; values: Record<string, string>; enabled?: boolean }
	| { id: string; type: 'discard_draft'; enabled?: boolean }
	| {
			id: string;
			type: 'commit_draft';
			orderStatus?: 'pending' | 'unconfirmed';
			paidAmountVar?: string;
			enabled?: boolean;
	  }
	| { id: string; type: 'reset_flow'; enabled?: boolean }
	| {
			id: string;
			type: 'log_event';
			eventKey?: string;
			title: string;
			description?: string;
			color?: ChatEventColor;
			enabled?: boolean;
	  };

export interface AgentFlowState {
	id: string;
	name: string;
	mode?: AgentFlowStateMode;
	objective: string;
	staticMessage?: string;
	fallbackMessage?: string;
	enabled: boolean;
	isEnd?: boolean;
	endResetMode?: AgentFlowEndResetMode;
	endResetMinutes?: number;
	catalogMode: AgentFlowCatalogMode;
	allowedProductIds: string[];
	allowedTools: AgentFlowToolId[];
	/**
	 * Opcional: limita qué IDs de alertas personalizadas con IA (`allowAiTrigger`) puede disparar
	 * `send_custom_notification` en este estado. Omitido o vacío = todas las alertas IA activas.
	 */
	allowedNotificationTopicIds?: string[];
	/** Permite recibir imágenes en este estado (solo metadato semántico, sin visión IA). Default: true. */
	allowImages?: boolean;
	/** Permite recibir y transcribir audios en este estado. Default: true. */
	allowAudio?: boolean;
	/** Permite recibir videos en este estado. Default: true. */
	allowVideo?: boolean;
	/** Acciones deterministas ejecutadas al entrar al estado. */
	onEnter?: StateLifecycleAction[];
	transitions: AgentFlowTransition[];
	position?: { x: number; y: number };
}

export function isTransitionEnabled(tr: Pick<AgentFlowTransition, 'enabled'>): boolean {
	return tr.enabled !== false;
}

/**
 * Extrae los IDs únicos de categorías de notificación (`notify`) usadas en un flujo
 * (revisando `onEnter` y `transitions[].actions`).
 */
export function extractFlowNotificationTopicIds(
	flow: Pick<AgentFlow, 'states'>
): string[] {
	const ids = new Set<string>();
	const collect = (actions?: StateLifecycleAction[]) => {
		if (!actions) return;
		for (const act of actions) {
			if (act.type === 'notify' && act.topicId?.trim()) {
				ids.add(act.topicId.trim());
			}
		}
	};
	for (const s of flow.states ?? []) {
		collect(s.onEnter);
		if (
			s.allowedTools?.includes('send_custom_notification') &&
			Array.isArray(s.allowedNotificationTopicIds)
		) {
			for (const tid of s.allowedNotificationTopicIds) {
				if (tid?.trim()) ids.add(tid.trim());
			}
		}
		for (const tr of s.transitions ?? []) {
			collect(tr.actions);
		}
	}
	return Array.from(ids);
}

/**
 * Construye un mapa `{ [topicId]: string[] }` con los nombres de los flujos que referencian cada alerta.
 */
export function buildTopicUsageMap(
	flows: Array<Pick<AgentFlow, 'name' | 'states'>>
): Record<string, string[]> {
	const map: Record<string, string[]> = {};
	for (const flow of flows) {
		for (const topicId of extractFlowNotificationTopicIds(flow)) {
			if (!map[topicId]) map[topicId] = [];
			if (!map[topicId].includes(flow.name)) {
				map[topicId].push(flow.name);
			}
		}
	}
	return map;
}

/**
 * Devuelve únicamente las transiciones efectivamente ejecutables desde un estado:
 * - La transición está habilitada (`enabled !== false`).
 * - Si apunta a un estado del mismo flujo, ese estado existe y está habilitado (`enabled === true`).
 * - Si apunta a otro flujo y se provee `allFlows`, ese flujo está activo y tiene al menos un estado habilitado.
 * Garantiza que nunca se envíen estados o transiciones deshabilitadas al prompt ni al motor determinista.
 */
export function getActiveStateTransitions(
	flow: Pick<AgentFlow, 'states'>,
	state: AgentFlowState,
	allFlows?: Array<Pick<AgentFlow, 'id' | 'isActive' | 'states'>>
): AgentFlowTransition[] {
	if (!state.enabled) return [];
	const enabledStateIds = new Set(flow.states.filter((s) => s.enabled).map((s) => s.id));
	return state.transitions.filter((t) => {
		if (!isTransitionEnabled(t)) return false;
		if (t.targetType === 'state') {
			return enabledStateIds.has(t.targetId);
		}
		if (!allFlows) return Boolean(t.targetId);
		const targetFlow = allFlows.find((f) => f.id === t.targetId && f.isActive);
		return Boolean(targetFlow && targetFlow.states.some((s) => s.enabled));
	});
}

export interface AgentFlow {
	id: string;
	businessId: string;
	name: string;
	description: string | null;
	isDefault: boolean;
	isActive: boolean;
	initialStateId: string;
	states: AgentFlowState[];
	publishedInitialStateId?: string | null;
	publishedStates?: AgentFlowState[] | null;
	publishedAt?: Date | null;
	createdAt: Date;
	updatedAt: Date;
}

/**
 * Devuelve la vista publicada en producción de un flujo.
 * Si el flujo aún no fue publicado explícitamente (`publishedStates == null`),
 * usa `states` como fallback seguro para compatibilidad hacia atrás.
 */
export function getPublishedFlowView(flow: AgentFlow): AgentFlow {
	if (!flow.publishedStates || flow.publishedStates.length === 0) {
		return flow;
	}
	return {
		...flow,
		initialStateId: flow.publishedInitialStateId || flow.initialStateId,
		states: flow.publishedStates
	};
}

function normalizeLifecycleActionsForDiff(actions?: StateLifecycleAction[]): unknown[] {
	if (!Array.isArray(actions) || actions.length === 0) return [];
	return actions.map((act) => {
		const enabled = act.enabled !== false;
		switch (act.type) {
			case 'notify':
				return {
					type: act.type,
					enabled,
					topicId: String(act.topicId ?? '').trim(),
					messageTemplate: act.messageTemplate?.trim() || ''
				};
			case 'pause_bot': {
				const mode = act.mode === 'minutes' ? 'minutes' : 'end_of_day';
				const rawMinutes = Number(act.durationMinutes);
				const durationMinutes =
					mode === 'minutes'
						? Number.isFinite(rawMinutes) && rawMinutes > 0
							? Math.round(rawMinutes)
							: 30
						: null;
				return { type: act.type, enabled, mode, durationMinutes };
			}
			case 'resume_bot':
			case 'discard_draft':
			case 'reset_flow':
				return { type: act.type, enabled };
			case 'commit_draft':
				return {
					type: act.type,
					enabled,
					orderStatus: act.orderStatus === 'unconfirmed' ? 'unconfirmed' : 'pending',
					paidAmountVar: act.paidAmountVar?.trim() || ''
				};
			case 'set_variables': {
				const values = Object.entries(act.values ?? {})
					.map(([k, v]) => [String(k).trim(), String(v ?? '').trim()] as const)
					.filter(([k]) => Boolean(k))
					.sort(([a], [b]) => a.localeCompare(b));
				return { type: act.type, enabled, values };
			}
			case 'log_event':
				return {
					type: act.type,
					enabled,
					eventKey: act.eventKey?.trim() || '',
					title: act.title?.trim() || '',
					description: act.description?.trim() || '',
					color: act.color ?? null
				};
		}
	});
}

function normalizeTransitionForDiff(tr: AgentFlowTransition) {
	const mode: AgentFlowTransitionMode =
		tr.mode === 'deterministic' ? 'deterministic' : tr.mode === 'manual' ? 'manual' : 'ai';
	return {
		mode,
		when: String(tr.when ?? '').trim(),
		targetType: tr.targetType === 'flow' ? 'flow' : 'state',
		targetId: String(tr.targetId ?? '').trim(),
		enabled: isTransitionEnabled(tr),
		matchType: mode === 'deterministic' ? (tr.matchType ?? 'exact') : null,
		patterns:
			mode === 'deterministic'
				? (tr.patterns ?? []).map((p) => String(p).trim()).filter(Boolean)
				: [],
		buttonLabel: mode === 'manual' ? tr.buttonLabel?.trim() || '' : '',
		autoRespond: mode === 'manual' ? tr.autoRespond !== false : true,
		requireConfirmation: mode === 'manual' ? tr.requireConfirmation !== false : true,
		replyMessage: mode === 'manual' ? tr.replyMessage?.trim() || '' : '',
		inputFields:
			mode === 'manual'
				? (tr.inputFields ?? []).map((f) => ({
						key: String(f.key ?? '').trim(),
						label: String(f.label ?? '').trim(),
						placeholder: f.placeholder?.trim() || '',
						required: f.required === true,
						applyToDraftUnitPrice: f.applyToDraftUnitPrice === true
					}))
				: [],
		actions: normalizeLifecycleActionsForDiff(tr.actions)
	};
}

function normalizeStateForDiff(s: AgentFlowState) {
	const mode: AgentFlowStateMode = s.mode === 'static' ? 'static' : 'ai';
	const endResetMode = s.endResetMode ?? null;
	const rawMinutes = Number(s.endResetMinutes);
	const endResetMinutes =
		endResetMode === 'timeout'
			? Number.isFinite(rawMinutes) && rawMinutes > 0
				? Math.round(rawMinutes)
				: 60
			: null;
	const allowedTools = mode === 'static' ? [] : (s.allowedTools ?? []);
	return {
		id: s.id,
		name: s.name,
		mode,
		objective: s.objective,
		staticMessage: s.staticMessage?.trim() || '',
		fallbackMessage: s.fallbackMessage?.trim() || '',
		enabled: s.enabled !== false,
		endResetMode,
		endResetMinutes,
		catalogMode: mode === 'static' ? 'none' : (s.catalogMode ?? 'all'),
		allowedProductIds: mode === 'static' ? [] : (s.allowedProductIds ?? []),
		allowedTools,
		allowedNotificationTopicIds:
			mode !== 'static' && allowedTools.includes('send_custom_notification')
				? (s.allowedNotificationTopicIds ?? [])
				: [],
		allowImages: s.allowImages !== false,
		allowAudio: s.allowAudio !== false,
		allowVideo: s.allowVideo !== false,
		onEnter: normalizeLifecycleActionsForDiff(s.onEnter),
		transitions: (s.transitions ?? []).map(normalizeTransitionForDiff)
	};
}

export function serializeFlowStatesFunctionalSnapshot(states: AgentFlowState[]): string {
	return JSON.stringify((states ?? []).map(normalizeStateForDiff));
}

/**
 * Indica si el borrador (`states` / `initialStateId`) difiere de la versión publicada en vivo.
 * Ignora coordenadas visuales (`position`) y metadatos sintéticos del canvas (`groupId`, ids).
 */
export function hasUnpublishedFlowChanges(flow: AgentFlow): boolean {
	if (!flow.publishedStates || flow.publishedStates.length === 0) {
		return false;
	}
	if ((flow.publishedInitialStateId || flow.initialStateId) !== flow.initialStateId) {
		return true;
	}
	return (
		serializeFlowStatesFunctionalSnapshot(flow.states) !==
		serializeFlowStatesFunctionalSnapshot(flow.publishedStates)
	);
}

export interface FlowTraceEvent {
	at: string;
	kind: 'reset' | 'transition';
	mode?: 'ai' | 'deterministic' | 'manual' | 'system';
	fromStateId?: string;
	fromStateName?: string;
	toStateId: string;
	toStateName: string;
	toFlowName?: string;
	trigger?: string;
	actions?: string[];
}

export const MAX_FLOW_TRACE_EVENTS = 20;

export function appendFlowTrace(
	existing: FlowTraceEvent[] | undefined,
	event: FlowTraceEvent,
	maxEvents: number = MAX_FLOW_TRACE_EVENTS
): FlowTraceEvent[] {
	const list = Array.isArray(existing) ? existing : [];
	const next = [...list, event];
	if (maxEvents <= 0) return [];
	return next.length > maxEvents ? next.slice(next.length - maxEvents) : next;
}

export interface ChatAgentFlowState {
	activeFlowId: string;
	currentStateId: string;
	variables: Record<string, string>;
	updatedAt: string;
	trace?: FlowTraceEvent[];
}

export const DEFAULT_FLOW_STATE_TTL_MS = 24 * 60 * 60 * 1000;

export interface ResolvedFlowTurn {
	flow: AgentFlow;
	state: AgentFlowState;
	variables: Record<string, string>;
	wasReset: boolean;
	trace?: FlowTraceEvent[];
}

function getCalendarDateKey(ms: number, timeZone: string): string {
	return new Intl.DateTimeFormat('en-CA', {
		timeZone,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit'
	}).format(new Date(ms));
}

/**
 * Determina cuál es el flujo principal (punto de entrada y destino de reinicios)
 * entre los flujos activos:
 * 1. Si hay un flujo marcado explícitamente como `isDefault` y NO es usado como subflujo
 *    por otro flujo activo, se usa ese.
 * 2. Si el marcado como `isDefault` es en realidad un subflujo (otro flujo activo salta hacia él)
 *    o no hay ninguno marcado como `isDefault`, prioriza un flujo raíz (que ningún otro flujo
 *    activo apunta como subflujo).
 * 3. Como último recurso (ej. ciclo mutuo entre todos los flujos), usa `isDefault` o el primero activo.
 */
export function resolveDefaultFlow(flows: AgentFlow[]): AgentFlow | null {
	const activeFlows = flows.filter((f) => f.isActive && f.states.some((s) => s.enabled));
	if (activeFlows.length === 0) return null;

	const activeFlowIds = new Set(activeFlows.map((f) => f.id));
	const subflowTargetIds = new Set<string>();

	for (const flow of activeFlows) {
		for (const state of flow.states) {
			if (!state.enabled) continue;
			for (const tr of state.transitions) {
				if (
					isTransitionEnabled(tr) &&
					tr.targetType === 'flow' &&
					tr.targetId &&
					tr.targetId !== flow.id &&
					activeFlowIds.has(tr.targetId)
				) {
					subflowTargetIds.add(tr.targetId);
				}
			}
		}
	}

	const explicitDefault = activeFlows.find((f) => f.isDefault) ?? null;
	if (explicitDefault && !subflowTargetIds.has(explicitDefault.id)) {
		return explicitDefault;
	}

	const rootFlows = activeFlows.filter((f) => !subflowTargetIds.has(f.id));
	if (rootFlows.length > 0) {
		return rootFlows[0];
	}

	return explicitDefault ?? activeFlows[0];
}

export function resolveActiveStateForTurn(
	flows: AgentFlow[],
	currentSessionState: ChatAgentFlowState | null | undefined,
	nowMs: number = Date.now(),
	ttlMs: number = DEFAULT_FLOW_STATE_TTL_MS,
	timeZone: string = DEFAULT_BUSINESS_TIMEZONE
): ResolvedFlowTurn | null {
	const activeFlows = flows.filter((f) => f.isActive && f.states.some((s) => s.enabled));
	if (activeFlows.length === 0) return null;

	const defaultFlow = resolveDefaultFlow(activeFlows) ?? activeFlows[0];

	const pickInitialState = (flow: AgentFlow): AgentFlowState | null => {
		const enabled = flow.states.filter((s) => s.enabled);
		if (enabled.length === 0) return null;
		return enabled.find((s) => s.id === flow.initialStateId) ?? enabled[0];
	};

	if (currentSessionState) {
		const updatedMs = new Date(currentSessionState.updatedAt).getTime();
		const matchedFlow = activeFlows.find((f) => f.id === currentSessionState.activeFlowId);
		const matchedState = matchedFlow?.states.find(
			(s) => s.id === currentSessionState.currentStateId && s.enabled
		);

		if (matchedFlow && matchedState) {
			let isExpired = false;
			if (matchedState.endResetMode === 'timeout') {
				const resetMinutes = Math.max(1, Number(matchedState.endResetMinutes) || 60);
				const resetMs = resetMinutes * 60_000;
				isExpired = !Number.isFinite(updatedMs) || nowMs - updatedMs >= resetMs;
			} else if (matchedState.endResetMode === 'next_day') {
				isExpired =
					!Number.isFinite(updatedMs) ||
					getCalendarDateKey(updatedMs, timeZone) !== getCalendarDateKey(nowMs, timeZone);
			} else if (matchedState.endResetMode === 'manual') {
				// Reinicio manual: permanece en este estado hasta que se reinicie manualmente.
				isExpired = false;
			} else {
				isExpired = !Number.isFinite(updatedMs) || nowMs - updatedMs > ttlMs;
			}

			if (!isExpired) {
				return {
					flow: matchedFlow,
					state: matchedState,
					variables: { ...(currentSessionState.variables ?? {}) },
					wasReset: false,
					...(currentSessionState.trace ? { trace: currentSessionState.trace } : {})
				};
			}
		}
	}

	const initialState = pickInitialState(defaultFlow);
	if (!initialState) return null;

	return {
		flow: defaultFlow,
		state: initialState,
		variables: {},
		wasReset: true,
		...(currentSessionState?.trace ? { trace: currentSessionState.trace } : {})
	};
}

export type TransitionValidationResult =
	| {
			valid: true;
			nextFlow: AgentFlow;
			nextState: AgentFlowState;
	  }
	| {
			valid: false;
			reason: string;
	  };

export function validateFlowTransition(
	flows: AgentFlow[],
	currentFlow: AgentFlow,
	currentState: AgentFlowState,
	targetType: 'state' | 'flow',
	targetId: string,
	options?: { allowManual?: boolean; allowDeterministic?: boolean }
): TransitionValidationResult {
	const allowManual = options?.allowManual === true;
	const allowDeterministic = options?.allowDeterministic === true;
	const allowed = currentState.transitions.some(
		(t) =>
			isTransitionEnabled(t) &&
			(allowManual || t.mode !== 'manual') &&
			(allowDeterministic || t.mode !== 'deterministic') &&
			t.targetType === targetType &&
			t.targetId === targetId
	);
	if (!allowed) {
		return {
			valid: false,
			reason: `La transición hacia (${targetType}:${targetId}) no está declarada o no está permitida para el bot en el estado "${currentState.name}".`
		};
	}

	if (targetType === 'state') {
		const nextState = currentFlow.states.find((s) => s.id === targetId && s.enabled);
		if (!nextState) {
			return {
				valid: false,
				reason: `El estado destino "${targetId}" no existe o está deshabilitado en "${currentFlow.name}".`
			};
		}
		return {
			valid: true,
			nextFlow: currentFlow,
			nextState
		};
	}

	const nextFlow = flows.find((f) => f.id === targetId && f.isActive);
	if (!nextFlow) {
		return {
			valid: false,
			reason: `El flujo destino "${targetId}" no existe o está inactivo.`
		};
	}

	const enabledStates = nextFlow.states.filter((s) => s.enabled);
	const initialState =
		enabledStates.find((s) => s.id === nextFlow.initialStateId) ?? enabledStates[0];
	if (!initialState) {
		return {
			valid: false,
			reason: `El flujo destino "${nextFlow.name}" no tiene estados habilitados.`
		};
	}

	return {
		valid: true,
		nextFlow,
		nextState: initialState
	};
}

export interface ResolvedManualTransition {
	id: string;
	label: string;
	targetType: 'state' | 'flow';
	targetId: string;
	targetName: string;
	autoRespond: boolean;
	requireConfirmation: boolean;
	hasReplyMessage?: boolean;
	inputFields?: AgentFlowManualInputField[];
	actions?: StateLifecycleAction[];
}

export function resolveManualTransitionsForState(
	flow: Pick<AgentFlow, 'states'>,
	state: AgentFlowState,
	allFlows: Array<Pick<AgentFlow, 'id' | 'name' | 'isActive' | 'states'>>
): ResolvedManualTransition[] {
	const activeTransitions = getActiveStateTransitions(flow, state, allFlows);
	const results: ResolvedManualTransition[] = [];

	for (const tr of activeTransitions) {
		if (tr.mode !== 'manual') continue;
		let targetName = tr.targetId;
		if (tr.targetType === 'state') {
			const st = flow.states.find((s) => s.id === tr.targetId && s.enabled);
			if (st) targetName = st.name;
		} else {
			const fl = allFlows.find((f) => f.id === tr.targetId && f.isActive);
			if (fl) targetName = fl.name;
		}
		const enabledActions = (tr.actions ?? []).filter((a) => a.enabled !== false);
		results.push({
			id: tr.id,
			label: tr.buttonLabel?.trim() || tr.when.trim() || targetName,
			targetType: tr.targetType,
			targetId: tr.targetId,
			targetName,
			autoRespond: tr.autoRespond !== false,
			requireConfirmation: tr.requireConfirmation !== false,
			...(tr.replyMessage?.trim() ? { hasReplyMessage: true } : {}),
			...(tr.inputFields && tr.inputFields.length > 0 ? { inputFields: tr.inputFields } : {}),
			...(enabledActions.length > 0 ? { actions: enabledActions } : {})
		});
	}

	return results;
}
