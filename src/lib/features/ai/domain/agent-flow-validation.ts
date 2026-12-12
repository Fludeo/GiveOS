import {
	type AgentFlowState,
	type AgentFlowToolId
} from './agent-flow.entity';
import { AGENT_FLOW_TOOLS } from './bot-tool-registry';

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
							const trMode = t.mode === 'deterministic' ? ('deterministic' as const) : ('ai' as const);
							const matchType =
								t.matchType === 'contains' || t.matchType === 'regex'
									? (t.matchType as 'contains' | 'regex')
									: ('exact' as const);
							const patterns = Array.isArray(t.patterns)
								? t.patterns.map((p: any) => String(p).trim()).filter(Boolean)
								: undefined;
							return {
								id: String(t.id || `tr_${idx}_${tIdx}`),
								when: String(t.when || '').trim(),
								targetType: (t.targetType === 'flow' ? 'flow' : 'state') as 'state' | 'flow',
								targetId: String(t.targetId).trim(),
								...(trMode === 'deterministic'
									? { mode: trMode, matchType, patterns: patterns ?? [] }
									: {}),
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
				catalogMode,
				allowedProductIds,
				allowedTools,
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
}

export interface FlowValidationResult {
	errors: string[];
	warnings: string[];
}

/**
 * Valida la estructura completa del grafo: estado inicial, transiciones conectadas,
 * estados alcanzables, productos y coherencia entre catálogo y herramientas.
 */
export function validateFlowGraph(
	states: AgentFlowState[],
	initialStateId: string,
	ctx: FlowValidationContext
): FlowValidationResult {
	const errors: string[] = [];
	const warnings: string[] = [];

	if (states.length === 0) {
		return { errors: ['El flujo no tiene estados.'], warnings };
	}

	const ids = new Set<string>();
	for (const s of states) {
		if (ids.has(s.id)) errors.push(`Id de estado duplicado: "${s.id}".`);
		ids.add(s.id);
	}

	const byId = new Map(states.map((s) => [s.id, s]));
	const initial = byId.get(initialStateId);
	if (!initial) {
		errors.push(`El estado inicial "${initialStateId}" no existe.`);
	} else if (!initial.enabled) {
		errors.push(`El estado inicial "${initialStateId}" está deshabilitado.`);
	}

	for (const s of states) {
		const label = `Estado "${s.id}"`;
		if (s.mode === 'static') {
			if (!s.staticMessage?.trim()) {
				errors.push(`${label}: el estado estático (sin IA) requiere staticMessage.`);
			}
		} else if (!s.objective.trim()) {
			errors.push(`${label}: el objetivo (instrucción) está vacío.`);
		}

		if (s.catalogMode === 'selected') {
			if (s.allowedProductIds.length === 0) {
				errors.push(`${label}: catalogMode "selected" sin productos en allowedProductIds.`);
			}
			for (const pid of s.allowedProductIds) {
				if (!ctx.activeProductIds.has(pid)) {
					errors.push(`${label}: el producto "${pid}" no existe o no está activo.`);
				}
			}
		}
		if (s.catalogMode === 'none' && s.allowedTools.includes('get_catalog')) {
			warnings.push(`${label}: tiene get_catalog pero catalogMode "none" (devolverá lista vacía).`);
		}
		if (s.allowedTools.includes('finalize_order_draft') && !s.allowedTools.includes('get_business_info')) {
			warnings.push(
				`${label}: finaliza pedidos sin get_business_info; el bot no podrá leer los datos de pago.`
			);
		}

		for (const t of s.transitions) {
			if (!t.when.trim()) {
				errors.push(`${label}: transición "${t.id}" sin condición (when).`);
			}
			if (t.mode === 'deterministic') {
				if (!t.patterns || t.patterns.length === 0) {
					errors.push(`${label}: transición determinista "${t.id}" requiere al menos un patrón en patterns.`);
				} else if (t.matchType === 'regex') {
					for (const p of t.patterns) {
						try {
							new RegExp(p, 'i');
						} catch {
							errors.push(`${label}: patrón regex inválido "${p}" en transición "${t.id}".`);
						}
					}
				}
			}
			if (t.targetType === 'state') {
				const target = byId.get(t.targetId);
				if (!target) {
					errors.push(`${label}: transición hacia el estado inexistente "${t.targetId}".`);
				} else if (!target.enabled) {
					errors.push(`${label}: transición hacia el estado deshabilitado "${t.targetId}".`);
				}
			} else if (!ctx.otherFlowIds.has(t.targetId)) {
				errors.push(`${label}: transición hacia el flujo inexistente "${t.targetId}".`);
			}
		}
	}

	// Alcanzabilidad desde el estado inicial.
	if (initial) {
		const visited = new Set<string>([initial.id]);
		const queue = [initial.id];
		while (queue.length > 0) {
			const current = byId.get(queue.shift()!)!;
			for (const t of current.transitions) {
				if (t.targetType === 'state' && byId.has(t.targetId) && !visited.has(t.targetId)) {
					visited.add(t.targetId);
					queue.push(t.targetId);
				}
			}
		}
		for (const s of states) {
			if (s.enabled && !visited.has(s.id)) {
				errors.push(`El estado "${s.id}" es inalcanzable desde el estado inicial.`);
			}
		}
	}

	const terminals = states.filter((s) => s.enabled && s.transitions.length === 0);
	if (terminals.length === 0) {
		warnings.push('Ningún estado es terminal (todos tienen salidas); el flujo nunca "termina".');
	}

	return { errors, warnings };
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

/**
 * Evalúa las transiciones deterministas de un estado contra el mensaje entrante del cliente.
 * Devuelve la primera transición que coincida, o `null` si ninguna coincide.
 */
export function matchDeterministicTransition(
	transitions: AgentFlowState['transitions'],
	messageText: string
): AgentFlowState['transitions'][number] | null {
	const raw = messageText.trim();
	const normalized = normalizeForMatch(raw);
	if (!normalized) return null;

	for (const tr of transitions) {
		if (tr.mode !== 'deterministic' || !tr.patterns || tr.patterns.length === 0) continue;
		const matchType = tr.matchType ?? 'exact';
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
