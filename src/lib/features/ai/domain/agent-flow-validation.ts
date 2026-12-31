import {
	isTransitionEnabled,
	type AgentFlowEndResetMode,
	type AgentFlowManualInputField,
	type AgentFlowState,
	type AgentFlowToolId,
	type StateLifecycleAction
} from './agent-flow.entity';
import { AGENT_FLOW_TOOLS } from './bot-tool-registry';
import type { NotificationTopic } from '#lib/features/notifications/domain/notification-topic.entity';
import { isValidChatEventColor } from '#lib/features/messaging/domain/chat-event.entity';

function normalizeLifecycleActions(
	rawActions: unknown,
	prefix: string,
	scope: 'state' | 'transition' = 'transition'
): StateLifecycleAction[] | undefined {
	if (!Array.isArray(rawActions) || rawActions.length === 0) return undefined;
	const result: StateLifecycleAction[] = [];
	rawActions.forEach((raw: any, idx: number) => {
		if (!raw || typeof raw !== 'object') return;
		if (
			scope === 'state' &&
			(raw.type === 'commit_draft' || raw.type === 'discard_draft' || raw.type === 'reset_flow')
		) {
			return;
		}
		const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `${prefix}_${idx + 1}`;
		const enabled = raw.enabled === false ? false : undefined;
		switch (raw.type) {
			case 'notify': {
				const topicId = typeof raw.topicId === 'string' ? raw.topicId.trim() : '';
				if (!topicId) return;
				const messageTemplate =
					typeof raw.messageTemplate === 'string' && raw.messageTemplate.trim()
						? raw.messageTemplate.trim()
						: undefined;
				result.push({
					id,
					type: 'notify',
					topicId,
					...(messageTemplate ? { messageTemplate } : {}),
					...(enabled === false ? { enabled: false } : {})
				});
				break;
			}
			case 'pause_bot': {
				const mode = raw.mode === 'minutes' ? 'minutes' : 'end_of_day';
				const rawMins = Number(raw.durationMinutes);
				const durationMinutes =
					mode === 'minutes'
						? Number.isFinite(rawMins) && rawMins >= 1
							? Math.round(rawMins)
							: 30
						: undefined;
				result.push({
					id,
					type: 'pause_bot',
					mode,
					...(durationMinutes !== undefined ? { durationMinutes } : {}),
					...(enabled === false ? { enabled: false } : {})
				});
				break;
			}
			case 'resume_bot':
				result.push({
					id,
					type: 'resume_bot',
					...(enabled === false ? { enabled: false } : {})
				});
				break;
			case 'set_variables': {
				const values: Record<string, string> = {};
				if (raw.values && typeof raw.values === 'object') {
					for (const [k, v] of Object.entries(raw.values)) {
						const cleanKey = k.trim();
						if (cleanKey && v !== undefined && v !== null) {
							values[cleanKey] = String(v);
						}
					}
				}
				result.push({
					id,
					type: 'set_variables',
					values,
					...(enabled === false ? { enabled: false } : {})
				});
				break;
			}
			case 'discard_draft':
				result.push({
					id,
					type: 'discard_draft',
					...(enabled === false ? { enabled: false } : {})
				});
				break;
			case 'commit_draft': {
				const orderStatus =
					raw.orderStatus === 'unconfirmed'
						? ('unconfirmed' as const)
						: raw.orderStatus === 'pending'
							? ('pending' as const)
							: undefined;
				const paidAmountVar =
					typeof raw.paidAmountVar === 'string' && raw.paidAmountVar.trim()
						? raw.paidAmountVar.trim()
						: undefined;
				result.push({
					id,
					type: 'commit_draft',
					...(orderStatus ? { orderStatus } : {}),
					...(paidAmountVar ? { paidAmountVar } : {}),
					...(enabled === false ? { enabled: false } : {})
				});
				break;
			}
			case 'reset_flow':
				result.push({
					id,
					type: 'reset_flow',
					...(enabled === false ? { enabled: false } : {})
				});
				break;
			case 'log_event': {
				const title = typeof raw.title === 'string' ? raw.title.trim() : '';
				const description =
					typeof raw.description === 'string' && raw.description.trim()
						? raw.description.trim()
						: undefined;
				const eventKey =
					typeof raw.eventKey === 'string' && raw.eventKey.trim()
						? raw.eventKey.trim()
						: undefined;
				const color = isValidChatEventColor(raw.color) ? raw.color : undefined;
				result.push({
					id,
					type: 'log_event',
					title,
					...(description ? { description } : {}),
					...(eventKey ? { eventKey } : {}),
					...(color ? { color } : {}),
					...(enabled === false ? { enabled: false } : {})
				});
				break;
			}
		}
	});
	return result.length > 0 ? result : undefined;
}

/**
 * Normaliza estados provenientes de fuentes no confiables (formularios, MCP, IA).
 * Descarta herramientas desconocidas y completa valores por defecto.
 */
export function normalizeStates(rawStates: unknown): AgentFlowState[] {
	if (!Array.isArray(rawStates)) return [];
	const validToolSet = new Set<string>(AGENT_FLOW_TOOLS);
	const normalized: AgentFlowState[] = rawStates
		.filter((s) => s && typeof s === 'object')
		.map((s: any, idx: number) => {
			const id = String(s.id || `state_${idx + 1}`).trim();
			const name = String(s.name || `Paso ${idx + 1}`).trim();
			const mode = s.mode === 'static' ? ('static' as const) : ('ai' as const);
			const objective = String(s.objective || '').trim();
			const staticMessage =
				typeof s.staticMessage === 'string' && s.staticMessage.trim()
					? s.staticMessage.trim()
					: undefined;
			const fallbackMessage =
				typeof s.fallbackMessage === 'string' && s.fallbackMessage.trim()
					? s.fallbackMessage.trim()
					: undefined;
			const enabled = s.enabled !== false;
			const endResetMode: AgentFlowEndResetMode | undefined =
				s.endResetMode === 'timeout'
					? 'timeout'
					: s.endResetMode === 'next_day'
						? 'next_day'
						: s.endResetMode === 'manual'
							? 'manual'
							: undefined;
			const rawResetMinutes = Number(s.endResetMinutes);
			const endResetMinutes =
				endResetMode === 'timeout'
					? Number.isFinite(rawResetMinutes) && rawResetMinutes > 0
						? Math.round(rawResetMinutes)
						: 60
					: undefined;
			const catalogMode =
				mode === 'static'
					? 'none'
					: s.catalogMode === 'selected' || s.catalogMode === 'none'
						? s.catalogMode
						: 'all';
			const allowedProductIds =
				mode === 'static'
					? []
					: Array.isArray(s.allowedProductIds)
						? s.allowedProductIds.map((p: any) => String(p))
						: [];
			const allowedTools =
				mode === 'static'
					? []
					: Array.isArray(s.allowedTools)
						? (s.allowedTools.filter((t: any) => validToolSet.has(String(t))) as AgentFlowToolId[])
						: [];
			const allowedNotificationTopicIds: string[] =
				mode !== 'static' &&
				allowedTools.includes('send_custom_notification') &&
				Array.isArray(s.allowedNotificationTopicIds)
					? Array.from(
							new Set<string>(
								s.allowedNotificationTopicIds
									.map((id: any) => String(id).trim())
									.filter(Boolean)
							)
						)
					: [];
			const allowImages = s.allowImages === false ? false : true;
			const allowAudio = s.allowAudio === false ? false : true;
			const allowVideo = s.allowVideo === false ? false : true;
			const onEnter = normalizeLifecycleActions(s.onEnter, `enter_${idx}`, 'state');
			const transitions = Array.isArray(s.transitions)
				? s.transitions
						.filter((t: any) => t && typeof t === 'object' && t.targetId)
						.map((t: any, tIdx: number) => {
							const tPos = t.position;
							const trPosition =
								tPos &&
								typeof tPos === 'object' &&
								Number.isFinite(Number(tPos.x)) &&
								Number.isFinite(Number(tPos.y))
									? { x: Math.round(Number(tPos.x)), y: Math.round(Number(tPos.y)) }
									: undefined;
							const groupId =
								typeof t.groupId === 'string' && t.groupId.trim() ? t.groupId.trim() : undefined;
							const trEnabled = t.enabled !== false;
							const trMode =
								t.mode === 'deterministic'
									? ('deterministic' as const)
									: t.mode === 'manual'
										? ('manual' as const)
										: ('ai' as const);
							const matchType =
								t.matchType === 'contains' ||
								t.matchType === 'regex' ||
								t.matchType === 'media_any' ||
								t.matchType === 'media_image' ||
								t.matchType === 'media_audio' ||
								t.matchType === 'media_video'
									? t.matchType
									: ('exact' as const);
							const patterns = Array.isArray(t.patterns)
								? t.patterns.map((p: any) => String(p).trim()).filter(Boolean)
								: undefined;
							const buttonLabel =
								typeof t.buttonLabel === 'string' && t.buttonLabel.trim()
									? t.buttonLabel.trim()
									: undefined;
							const replyMessage =
								typeof t.replyMessage === 'string' && t.replyMessage.trim()
									? t.replyMessage.trim()
									: undefined;
							const autoRespond = t.autoRespond === false ? false : undefined;
							const requireConfirmation =
								t.requireConfirmation === false ? false : undefined;
							let inputFields: AgentFlowManualInputField[] | undefined = undefined;
							if (trMode === 'manual' && Array.isArray(t.inputFields)) {
								const seenKeys = new Set<string>();
								const cleaned: AgentFlowManualInputField[] = [];
								for (const rawField of t.inputFields) {
									if (!rawField || typeof rawField !== 'object') continue;
									const key = String(rawField.key || '').trim();
									if (!key || seenKeys.has(key)) continue;
									seenKeys.add(key);
									const fieldLabel = String(rawField.label || '').trim() || key;
									const placeholder =
										typeof rawField.placeholder === 'string' && rawField.placeholder.trim()
											? rawField.placeholder.trim()
											: undefined;
									cleaned.push({
										key,
										label: fieldLabel,
										...(placeholder ? { placeholder } : {}),
										...(rawField.required === true ? { required: true } : {}),
										...(rawField.applyToDraftUnitPrice === true
											? { applyToDraftUnitPrice: true }
											: {})
									});
								}
								if (cleaned.length > 0) inputFields = cleaned;
							}
							const actions = normalizeLifecycleActions(t.actions, `tr_${idx}_${tIdx}_act`);
							return {
								id: String(t.id || `tr_${idx}_${tIdx}`),
								when: String(t.when || '').trim(),
								targetType: (t.targetType === 'flow' ? 'flow' : 'state') as 'state' | 'flow',
								targetId: String(t.targetId).trim(),
								...(trEnabled ? {} : { enabled: false }),
								...(trMode === 'deterministic'
									? { mode: trMode, matchType, patterns: patterns ?? [] }
									: trMode === 'manual'
										? {
												mode: trMode,
												...(buttonLabel ? { buttonLabel } : {}),
												...(replyMessage ? { replyMessage } : {}),
												...(autoRespond === false ? { autoRespond: false } : {}),
												...(requireConfirmation === false ? { requireConfirmation: false } : {}),
												...(inputFields ? { inputFields } : {})
											}
										: {}),
								...(actions ? { actions } : {}),
								...(groupId ? { groupId } : {}),
								...(trPosition ? { position: trPosition } : {})
							};
						})
				: [];
			const rawPos = s.position;
			const position =
				rawPos &&
				typeof rawPos === 'object' &&
				Number.isFinite(Number(rawPos.x)) &&
				Number.isFinite(Number(rawPos.y))
					? { x: Math.round(Number(rawPos.x)), y: Math.round(Number(rawPos.y)) }
					: undefined;
			return {
				id,
				name,
				...(mode === 'static' ? { mode } : {}),
				objective,
				...(staticMessage ? { staticMessage } : {}),
				...(fallbackMessage ? { fallbackMessage } : {}),
				enabled,
				...(endResetMode
					? {
							endResetMode,
							...(endResetMinutes !== undefined ? { endResetMinutes } : {})
						}
					: {}),
				catalogMode,
				allowedProductIds,
				allowedTools,
				...(allowedNotificationTopicIds.length > 0 ? { allowedNotificationTopicIds } : {}),
				...(allowImages ? {} : { allowImages: false }),
				...(allowAudio ? {} : { allowAudio: false }),
				...(allowVideo ? {} : { allowVideo: false }),
				...(onEnter ? { onEnter } : {}),
				transitions,
				...(position ? { position } : {})
			};
		});
	return autoGroupSharedTransitions(normalized);
}

/**
 * Agrupa automáticamente transiciones repetidas entre distintos estados que comparten
 * el mismo destino (targetType + targetId) y la misma condición (when normalizado),
 * asignándoles un `groupId` común si no traían uno.
 */
export function autoGroupSharedTransitions(states: AgentFlowState[]): AgentFlowState[] {
	const normalizeWhen = (text: string) =>
		text
			.toLowerCase()
			.normalize('NFD')
			.replace(/[\u0300-\u036f]/g, '')
			.replace(/\s+/g, ' ')
			.trim();

	const keyToEntries = new Map<string, Array<{ stateIdx: number; trIdx: number; groupId?: string }>>();

	states.forEach((st, stateIdx) => {
		st.transitions.forEach((tr, trIdx) => {
			const normWhen = normalizeWhen(tr.when || '');
			if (!normWhen || !tr.targetId) return;
			const key = `${tr.targetType}::${tr.targetId}::${normWhen}`;
			const list = keyToEntries.get(key) ?? [];
			list.push({ stateIdx, trIdx, groupId: tr.groupId });
			keyToEntries.set(key, list);
		});
	});

	let groupCounter = 1;
	const assignments = new Map<string, string>();
	for (const [key, list] of keyToEntries.entries()) {
		if (list.length < 2) continue;
		const existingGroupId = list.find((item) => item.groupId)?.groupId;
		const groupId = existingGroupId ?? `grp_shared_${groupCounter++}`;
		assignments.set(key, groupId);
	}

	if (assignments.size === 0) return states;

	return states.map((st) => ({
		...st,
		transitions: st.transitions.map((tr) => {
			if (tr.groupId) return tr;
			const normWhen = normalizeWhen(tr.when || '');
			if (!normWhen || !tr.targetId) return tr;
			const key = `${tr.targetType}::${tr.targetId}::${normWhen}`;
			const assigned = assignments.get(key);
			return assigned ? { ...tr, groupId: assigned } : tr;
		})
	}));
}

export interface FlowValidationContext {
	/** Ids de productos de venta activos del negocio. */
	activeProductIds: Set<string>;
	/** Ids de otros flujos a los que se puede transicionar. */
	otherFlowIds: Set<string>;
	/** Categorías de notificación del negocio (opcional). */
	notificationTopics?: NotificationTopic[];
}

export type FlowGraphIssueCode =
	| 'empty_flow'
	| 'no_enabled_states'
	| 'duplicate_state_id'
	| 'invalid_initial_state'
	| 'disabled_initial_state'
	| 'empty_objective'
	| 'empty_static_message'
	| 'invalid_products'
	| 'catalog_tool_mismatch'
	| 'missing_business_info'
	| 'empty_transition_when'
	| 'invalid_deterministic_pattern'
	| 'missing_target_state'
	| 'target_state_disabled'
	| 'missing_target_flow'
	| 'unreachable_state'
	| 'dead_end_state'
	| 'no_end_or_exit'
	| 'cannot_reach_end'
	| 'end_state_with_outgoing'
	| 'invalid_end_reset_minutes'
	| 'human_state_auto_reset'
	| 'invalid_lifecycle_topic'
	| 'conflicting_lifecycle_pause'
	| 'conflicting_transition_actions'
	| 'empty_log_event_title';

export interface FlowGraphIssue {
	severity: 'error' | 'warning';
	code: FlowGraphIssueCode;
	message: string;
	stateId?: string;
	transitionId?: string;
	groupId?: string;
}

export interface FlowValidationSummary {
	isCoherent: boolean;
	enabledStatesCount: number;
	disabledStatesCount: number;
	endStatesCount: number;
	externalExitsCount: number;
	reachableStateIds: string[];
	canCloseStateIds: string[];
}

export interface FlowValidationResult {
	errors: string[];
	warnings: string[];
	issues: FlowGraphIssue[];
	summary: FlowValidationSummary;
}

/**
 * Valida la coherencia completa del grafo en tiempo real considerando únicamente
 * estados y transiciones habilitados:
 * - Estado inicial existente y habilitado
 * - Transiciones activas conectadas a estados habilitados o flujos válidos
 * - Alcanzabilidad (BFS directo desde el estado inicial)
 * - Cierre del flujo (estados Fin/End, salidas a otros flujos, callejones sin salida y ciclos sin salida vía BFS inverso)
 * - Coherencia de productos, herramientas y configuración de reinicio en Fin
 */
export function validateFlowGraph(
	states: AgentFlowState[],
	initialStateId: string,
	ctx: FlowValidationContext
): FlowValidationResult {
	const issues: FlowGraphIssue[] = [];
	const pushIssue = (issue: FlowGraphIssue) => {
		issues.push(issue);
	};

	const buildResult = (
		reachableStateIds: string[] = [],
		canCloseStateIds: string[] = [],
		endStatesCount = 0,
		externalExitsCount = 0
	): FlowValidationResult => {
		const errors = issues.filter((i) => i.severity === 'error').map((i) => i.message);
		const warnings = issues.filter((i) => i.severity === 'warning').map((i) => i.message);
		const enabledStatesCount = states.filter((s) => s.enabled).length;
		return {
			errors,
			warnings,
			issues,
			summary: {
				isCoherent: errors.length === 0,
				enabledStatesCount,
				disabledStatesCount: states.length - enabledStatesCount,
				endStatesCount,
				externalExitsCount,
				reachableStateIds,
				canCloseStateIds
			}
		};
	};

	if (states.length === 0) {
		pushIssue({
			severity: 'error',
			code: 'empty_flow',
			message: 'El flujo no tiene estados.'
		});
		return buildResult();
	}

	const ids = new Set<string>();
	for (const s of states) {
		if (ids.has(s.id)) {
			pushIssue({
				severity: 'error',
				code: 'duplicate_state_id',
				message: `Id de estado duplicado: "${s.id}".`,
				stateId: s.id
			});
		}
		ids.add(s.id);
	}

	const enabledStates = states.filter((s) => s.enabled);
	if (enabledStates.length === 0) {
		pushIssue({
			severity: 'error',
			code: 'no_enabled_states',
			message: 'Todos los estados del flujo están deshabilitados. Activá al menos uno.'
		});
	}

	const byId = new Map(states.map((s) => [s.id, s]));
	const initial = byId.get(initialStateId);
	if (!initial) {
		pushIssue({
			severity: 'error',
			code: 'invalid_initial_state',
			message: `El estado inicial "${initialStateId}" no existe.`
		});
	} else if (!initial.enabled) {
		pushIssue({
			severity: 'error',
			code: 'disabled_initial_state',
			message: `El estado inicial "${initial.name || initialStateId}" está deshabilitado.`,
			stateId: initial.id
		});
	}

	let externalExitsCount = 0;

	for (const s of states) {
		// Los estados deshabilitados nunca se envían al bot ni bloquean el grafo por sí mismos.
		if (!s.enabled) continue;

		const label = `Estado "${s.name || s.id}"`;
		if (s.mode === 'static') {
			if (!s.staticMessage?.trim()) {
				pushIssue({
					severity: 'error',
					code: 'empty_static_message',
					message: `${label}: el estado estático requiere un mensaje fijo.`,
					stateId: s.id
				});
			}
		} else if (!s.objective.trim()) {
			pushIssue({
				severity: 'error',
				code: 'empty_objective',
				message: `${label}: el objetivo (instrucción) está vacío.`,
				stateId: s.id
			});
		}

		if (s.endResetMode === 'timeout') {
			const mins = Number(s.endResetMinutes);
			if (!Number.isFinite(mins) || mins < 1) {
				pushIssue({
					severity: 'error',
					code: 'invalid_end_reset_minutes',
					message: `${label}: el tiempo de reinicio automático debe ser de al menos 1 minuto.`,
					stateId: s.id
				});
			}
		}

		if (s.catalogMode === 'selected') {
			if (s.allowedProductIds.length === 0) {
				pushIssue({
					severity: 'error',
					code: 'invalid_products',
					message: `${label}: catalogMode "selected" sin productos en allowedProductIds.`,
					stateId: s.id
				});
			}
			for (const pid of s.allowedProductIds) {
				if (!ctx.activeProductIds.has(pid)) {
					pushIssue({
						severity: 'error',
						code: 'invalid_products',
						message: `${label}: el producto "${pid}" no existe o no está activo.`,
						stateId: s.id
					});
				}
			}
		}
		if (s.catalogMode === 'none' && s.allowedTools.includes('get_catalog')) {
			pushIssue({
				severity: 'warning',
				code: 'catalog_tool_mismatch',
				message: `${label}: tiene get_catalog pero catalogMode "none" (devolverá lista vacía).`,
				stateId: s.id
			});
		}

		const validateHookList = (actions: StateLifecycleAction[] | undefined, hookName: string) => {
			if (!actions || actions.length === 0) return;
			const enabledActions = actions.filter((a) => a.enabled !== false);
			const hasPause = enabledActions.some((a) => a.type === 'pause_bot');
			const hasResume = enabledActions.some((a) => a.type === 'resume_bot');
			const hasCommit = enabledActions.some((a) => a.type === 'commit_draft');
			const hasDiscard = enabledActions.some((a) => a.type === 'discard_draft');
			if (hasPause && hasResume) {
				pushIssue({
					severity: 'warning',
					code: 'conflicting_lifecycle_pause',
					message: `${label} (${hookName}): mezcla "Pausar bot" y "Reanudar bot" en el mismo evento.`,
					stateId: s.id
				});
			}
			if (hasCommit && hasDiscard) {
				pushIssue({
					severity: 'warning',
					code: 'conflicting_transition_actions',
					message: `${label} (${hookName}): mezcla "Crear pedido desde borrador" y "Descartar borrador" en el mismo evento.`,
					stateId: s.id
				});
			}
			for (const act of enabledActions) {
				if (act.type === 'log_event' && !act.title.trim()) {
					pushIssue({
						severity: 'warning',
						code: 'empty_log_event_title',
						message: `${label} (${hookName}): la acción "Registrar evento" no tiene título.`,
						stateId: s.id
					});
				}
				if (ctx.notificationTopics && act.type === 'notify') {
					const topic = ctx.notificationTopics.find((t) => t.id === act.topicId);
					if (!topic || !topic.enabled) {
						pushIssue({
							severity: 'warning',
							code: 'invalid_lifecycle_topic',
							message: `${label} (${hookName}): referencia una notificación inexistente o deshabilitada ("${act.topicId}").`,
							stateId: s.id
						});
					}
				}
			}
		};
		validateHookList(s.onEnter, 'Al entrar');

		if (
			ctx.notificationTopics &&
			s.allowedTools.includes('send_custom_notification') &&
			s.allowedNotificationTopicIds?.length
		) {
			for (const topicId of s.allowedNotificationTopicIds) {
				const topic = ctx.notificationTopics.find((t) => t.id === topicId);
				if (!topic || !topic.enabled || !topic.allowAiTrigger) {
					pushIssue({
						severity: 'warning',
						code: 'invalid_lifecycle_topic',
						message: `${label}: la notificación permitida para IA "${topicId}" no existe, está deshabilitada o no tiene activado el disparo por IA.`,
						stateId: s.id
					});
				}
			}
		}

		const activeTransitions = s.transitions.filter((t) => isTransitionEnabled(t));

		const hasManualTransitions = activeTransitions.some((t) => t.mode === 'manual');
		const hasOnEnterNotify = (s.onEnter ?? []).some((a) => a.enabled !== false && a.type === 'notify');
		if ((hasManualTransitions || hasOnEnterNotify) && s.endResetMode !== 'manual') {
			const resetMins = Number(s.endResetMinutes);
			const resetDesc =
				s.endResetMode === 'next_day'
					? 'al cambiar de día'
					: s.endResetMode === 'timeout' && Number.isFinite(resetMins) && resetMins >= 1
						? `tras ${Math.round(resetMins)} min`
						: s.endResetMode === 'timeout'
							? 'por inactividad'
							: 'tras 24 h por defecto';
			const detail =
				hasManualTransitions && hasOnEnterNotify
					? `dispara una notificación y tiene transiciones manuales, pero usa reinicio automático (${resetDesc}). Si querés que no se reinicie solo antes de que el equipo intervenga, cambialo a "Manual".`
					: hasManualTransitions
						? `tiene transiciones manuales, pero usa reinicio automático (${resetDesc}). Si querés que los botones no desaparezcan solos por inactividad, cambialo a "Manual".`
						: `dispara una notificación al entrar, pero usa reinicio automático (${resetDesc}). Si espera atención humana, conviene cambiar el reinicio a "Manual" para que no vuelva al inicio solo.`;
			pushIssue({
				severity: 'warning',
				code: 'human_state_auto_reset',
				message: `${label}: ${detail}`,
				stateId: s.id
			});
		}

		for (const t of activeTransitions) {
			if (t.mode === 'manual' ? !t.buttonLabel?.trim() && !t.when.trim() : !t.when.trim()) {
				pushIssue({
					severity: 'error',
					code: 'empty_transition_when',
					message:
						t.mode === 'manual'
							? `${label}: transición manual "${t.id}" sin etiqueta ni descripción.`
							: `${label}: transición "${t.id}" sin condición (when).`,
					stateId: s.id,
					transitionId: t.id,
					groupId: t.groupId
				});
			}
			if (t.mode === 'deterministic') {
				const isMediaMatch =
					t.matchType === 'media_any' ||
					t.matchType === 'media_image' ||
					t.matchType === 'media_audio' ||
					t.matchType === 'media_video';
				if (!isMediaMatch) {
					if (!t.patterns || t.patterns.length === 0) {
						pushIssue({
							severity: 'error',
							code: 'invalid_deterministic_pattern',
							message: `${label}: transición determinista "${t.id}" requiere al menos un patrón en patterns.`,
							stateId: s.id,
							transitionId: t.id,
							groupId: t.groupId
						});
					} else if (t.matchType === 'regex') {
						for (const p of t.patterns) {
							try {
								new RegExp(p, 'i');
							} catch {
								pushIssue({
									severity: 'error',
									code: 'invalid_deterministic_pattern',
									message: `${label}: patrón regex inválido "${p}" en transición "${t.id}".`,
									stateId: s.id,
									transitionId: t.id,
									groupId: t.groupId
								});
							}
						}
					}
				}
			}
			if (t.actions && t.actions.length > 0) {
				const enabledTrActions = t.actions.filter((a) => a.enabled !== false);
				const trHasPause = enabledTrActions.some((a) => a.type === 'pause_bot');
				const trHasResume = enabledTrActions.some((a) => a.type === 'resume_bot');
				const trHasCommit = enabledTrActions.some((a) => a.type === 'commit_draft');
				const trHasDiscard = enabledTrActions.some((a) => a.type === 'discard_draft');
				const trHasReset = enabledTrActions.some((a) => a.type === 'reset_flow');
				const trLabel = t.buttonLabel?.trim() || t.when?.trim() || t.id;

				if (trHasPause && trHasResume) {
					pushIssue({
						severity: 'warning',
						code: 'conflicting_transition_actions',
						message: `${label}: la transición "${trLabel}" mezcla "Pausar bot" y "Reanudar bot".`,
						stateId: s.id,
						transitionId: t.id,
						groupId: t.groupId
					});
				}
				if (trHasCommit && trHasDiscard) {
					pushIssue({
						severity: 'warning',
						code: 'conflicting_transition_actions',
						message: `${label}: la transición "${trLabel}" mezcla "Crear pedido desde borrador" y "Descartar borrador".`,
						stateId: s.id,
						transitionId: t.id,
						groupId: t.groupId
					});
				}
				for (const act of enabledTrActions) {
					if (act.type === 'log_event' && !act.title.trim()) {
						pushIssue({
							severity: 'warning',
							code: 'empty_log_event_title',
							message: `${label}: la transición "${trLabel}" tiene una acción "Registrar evento" sin título.`,
							stateId: s.id,
							transitionId: t.id,
							groupId: t.groupId
						});
					}
					if (ctx.notificationTopics && act.type === 'notify') {
						const topic = ctx.notificationTopics.find((top) => top.id === act.topicId);
						if (!topic || !topic.enabled) {
							pushIssue({
								severity: 'warning',
								code: 'invalid_lifecycle_topic',
								message: `${label}: la transición "${trLabel}" referencia una notificación inexistente o deshabilitada ("${act.topicId}").`,
								stateId: s.id,
								transitionId: t.id,
								groupId: t.groupId
							});
						}
					}
				}
				if (t.targetType === 'state') {
					const targetState = byId.get(t.targetId);
					if (targetState) {
						const targetOnEnter = (targetState.onEnter ?? []).filter((a) => a.enabled !== false);
						const targetHasPause = targetOnEnter.some((a) => a.type === 'pause_bot');
						const targetHasResume = targetOnEnter.some((a) => a.type === 'resume_bot');
						if (trHasResume && targetHasPause) {
							pushIssue({
								severity: 'warning',
								code: 'conflicting_transition_actions',
								message: `${label}: "${trLabel}" reanuda el bot, pero el estado destino "${targetState.name || targetState.id}" lo pausa al entrar.`,
								stateId: s.id,
								transitionId: t.id,
								groupId: t.groupId
							});
						}
						if (trHasPause && targetHasResume) {
							pushIssue({
								severity: 'warning',
								code: 'conflicting_transition_actions',
								message: `${label}: "${trLabel}" pausa el bot, pero el estado destino "${targetState.name || targetState.id}" lo reanuda al entrar.`,
								stateId: s.id,
								transitionId: t.id,
								groupId: t.groupId
							});
						}
						if (
							trHasReset &&
							(targetOnEnter.length > 0 ||
								(targetState.mode === 'static' && Boolean(targetState.staticMessage?.trim())))
						) {
							pushIssue({
								severity: 'warning',
								code: 'conflicting_transition_actions',
								message: `${label}: "${trLabel}" reinicia el flujo al inicio, por lo que no permanecerá en "${targetState.name || targetState.id}" (usa "Mensaje de respuesta al tocar el botón" si querés enviar un mensaje fijo).`,
								stateId: s.id,
								transitionId: t.id,
								groupId: t.groupId
							});
						}
					}
				}
			}
			if (t.targetType === 'state') {
				const target = byId.get(t.targetId);
				if (!target) {
					pushIssue({
						severity: 'error',
						code: 'missing_target_state',
						message: `${label}: transición hacia el estado inexistente "${t.targetId}".`,
						stateId: s.id,
						transitionId: t.id,
						groupId: t.groupId
					});
				} else if (!target.enabled) {
					pushIssue({
						severity: 'error',
						code: 'target_state_disabled',
						message: `${label}: transición activa apunta al estado deshabilitado "${target.name || t.targetId}". Desactivá la transición o reactivá el destino.`,
						stateId: s.id,
						transitionId: t.id,
						groupId: t.groupId
					});
				}
			} else if (!ctx.otherFlowIds.has(t.targetId)) {
				pushIssue({
					severity: 'error',
					code: 'missing_target_flow',
					message: `${label}: transición hacia el flujo inexistente "${t.targetId}".`,
					stateId: s.id,
					transitionId: t.id,
					groupId: t.groupId
				});
			} else {
				externalExitsCount++;
			}
		}
	}

	// 1. Alcanzabilidad (BFS directo desde el estado inicial siguiendo solo estados y transiciones activas).
	const visited = new Set<string>();
	if (initial && initial.enabled) {
		visited.add(initial.id);
		const queue = [initial.id];
		while (queue.length > 0) {
			const current = byId.get(queue.shift()!)!;
			for (const t of current.transitions) {
				if (!isTransitionEnabled(t)) continue;
				if (t.targetType === 'state') {
					const target = byId.get(t.targetId);
					if (target && target.enabled && !visited.has(target.id)) {
						visited.add(target.id);
						queue.push(target.id);
					}
				}
			}
		}
		for (const s of enabledStates) {
			if (!visited.has(s.id)) {
				pushIssue({
					severity: 'error',
					code: 'unreachable_state',
					message: `El estado "${s.name || s.id}" está activo pero es inalcanzable desde el estado inicial.`,
					stateId: s.id
				});
			}
		}
	}

	// 2. Conteo de estados alcanzables (sin exigir un nodo "Fin" único; cada estado define su propio reinicio por inactividad).
	return buildResult(Array.from(visited), Array.from(visited), 0, externalExitsCount);
}

/**
 * Asigna posiciones del canvas a los estados que no tengan, ordenando por distancia
 * (BFS) desde el estado inicial: una fila por nivel.
 */
export function autoLayoutStates(states: AgentFlowState[], initialStateId: string): AgentFlowState[] {
	const byId = new Map(states.map((s) => [s.id, s]));
	const depth = new Map<string, number>();
	if (byId.has(initialStateId)) {
		depth.set(initialStateId, 0);
		const queue = [initialStateId];
		while (queue.length > 0) {
			const id = queue.shift()!;
			for (const t of byId.get(id)!.transitions) {
				if (t.targetType === 'state' && byId.has(t.targetId) && !depth.has(t.targetId)) {
					depth.set(t.targetId, depth.get(id)! + 1);
					queue.push(t.targetId);
				}
			}
		}
	}
	const maxDepth = Math.max(0, ...depth.values());
	const perRow = new Map<number, number>();
	return states.map((s) => {
		if (s.position) return s;
		const row = depth.get(s.id) ?? maxDepth + 1;
		const col = perRow.get(row) ?? 0;
		perRow.set(row, col + 1);
		return { ...s, position: { x: 80 + col * 420, y: 40 + row * 360 } };
	});
}

function normalizeForMatch(text: string): string {
	return text
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/\s+/g, ' ')
		.trim();
}

export interface IncomingMediaInfo {
	imageCount: number;
	audioCount: number;
	videoCount?: number;
}

/**
 * Evalúa las transiciones deterministas de un estado contra el mensaje entrante del cliente
 * (texto y/o archivos multimedia adjuntos).
 * Devuelve la primera transición que coincida, o `null` si ninguna coincide.
 */
export function matchDeterministicTransition(
	transitions: AgentFlowState['transitions'],
	messageText: string,
	incomingMedia?: IncomingMediaInfo
): AgentFlowState['transitions'][number] | null {
	const raw = messageText.trim();
	const normalized = normalizeForMatch(raw);
	const imgCount = incomingMedia?.imageCount ?? 0;
	const audCount = incomingMedia?.audioCount ?? 0;
	const vidCount = incomingMedia?.videoCount ?? 0;
	const totalMedia = imgCount + audCount + vidCount;

	for (const tr of transitions) {
		if (!isTransitionEnabled(tr)) continue;
		if (tr.mode !== 'deterministic') continue;
		const matchType = tr.matchType ?? 'exact';

		if (matchType === 'media_any') {
			if (totalMedia > 0) return tr;
			continue;
		}
		if (matchType === 'media_image') {
			if (imgCount > 0) return tr;
			continue;
		}
		if (matchType === 'media_audio') {
			if (audCount > 0) return tr;
			continue;
		}
		if (matchType === 'media_video') {
			if (vidCount > 0) return tr;
			continue;
		}

		if (!normalized || !tr.patterns || tr.patterns.length === 0) continue;
		for (const pattern of tr.patterns) {
			const cleanPattern = pattern.trim();
			if (!cleanPattern) continue;
			if (matchType === 'regex') {
				try {
					if (new RegExp(cleanPattern, 'i').test(raw)) return tr;
				} catch {
					// regex inválido ignorado
				}
			} else if (matchType === 'contains') {
				if (normalized.includes(normalizeForMatch(cleanPattern))) return tr;
			} else {
				if (normalized === normalizeForMatch(cleanPattern)) return tr;
			}
		}
	}
	return null;
}
