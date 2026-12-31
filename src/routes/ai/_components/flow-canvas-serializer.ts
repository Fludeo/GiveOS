import {
	isTransitionEnabled,
	type AgentFlowState,
	type AgentFlowTransition
} from '#lib/features/ai/domain/agent-flow.entity';
import type { LayoutPreset, StatePresetId, TransitionBlock } from './flow-canvas.types';
import { computeBlockPosition, computeStatePositions, resolveLayoutDirection } from './flow-canvas-layout';

function clonePlainValue<T>(value: T): T {
	return structuredClone(value);
}

export function hydrateBlocksFromStates(
	stateList: AgentFlowState[],
	initId: string,
	preset: LayoutPreset = 'TB'
): TransitionBlock[] {
	const dir = resolveLayoutDirection(preset);
	const fallbackPos = computeStatePositions(stateList, initId, preset);
	const posMap = new Map<string, { x: number; y: number }>();
	for (const st of stateList) {
		posMap.set(st.id, st.position ?? fallbackPos.get(st.id) ?? { x: 80, y: 140 });
	}

	const grouped = new Map<string, TransitionBlock>();
	let idx = 0;

	for (const st of stateList) {
		for (const tr of st.transitions) {
			const key = tr.groupId || `${st.id}__${tr.id}`;
			const existing = grouped.get(key);
			if (existing) {
				if (!existing.sourceStateIds.includes(st.id)) {
					existing.sourceStateIds.push(st.id);
				}
			} else {
				const pos =
					tr.position ??
					computeBlockPosition([st.id], tr.targetType, tr.targetId, posMap, idx, dir);
				const {
					id: _trId,
					groupId: _groupId,
					position: _pos,
					enabled: _enabled,
					...rest
				} = clonePlainValue(tr);
				grouped.set(key, {
					...rest,
					id: key,
					enabled: isTransitionEnabled(tr),
					sourceStateIds: [st.id],
					...(tr.mode === 'deterministic'
						? {
								mode: tr.mode,
								matchType: tr.matchType ?? 'exact',
								patterns: rest.patterns ?? []
							}
						: tr.mode === 'manual'
							? {
									mode: tr.mode,
									buttonLabel: rest.buttonLabel ?? '',
									autoRespond: rest.autoRespond !== false,
									requireConfirmation: rest.requireConfirmation !== false
								}
							: {}),
					position: { x: pos.x, y: pos.y }
				});
				idx++;
			}
		}
	}

	return Array.from(grouped.values());
}

/**
 * Computes updated state transitions from canvas TransitionBlocks while preserving
 * `actions` on all transition modes (`ai`, `deterministic`, `manual`).
 */
export function serializeBlocksToStates(
	states: AgentFlowState[],
	blocks: TransitionBlock[]
): AgentFlowState[] {
	const validStateIds = new Set(states.map((s) => s.id));
	const nextByState = new Map<string, AgentFlowTransition[]>();
	for (const st of states) {
		nextByState.set(st.id, []);
	}

	for (const block of blocks) {
		if (!block.targetType || !block.targetId) continue;
		if (block.targetType === 'state' && !validStateIds.has(block.targetId)) continue;

		const {
			id: blockId,
			enabled: blockEnabled,
			sourceStateIds,
			targetType,
			targetId,
			position,
			...extraFields
		} = clonePlainValue(block);

		if (!targetType || !targetId) continue;
		if (targetType === 'state' && !validStateIds.has(targetId)) continue;

		const uniqueSources = Array.from(new Set(sourceStateIds)).filter((sid) =>
			validStateIds.has(sid)
		);
		for (const srcId of uniqueSources) {
			const list = nextByState.get(srcId);
			if (!list) continue;
			const normalizedExtra: Partial<AgentFlowTransition> =
				extraFields.mode === 'deterministic'
					? {
							mode: 'deterministic',
							matchType: extraFields.matchType ?? 'exact',
							patterns: extraFields.patterns ?? []
						}
					: extraFields.mode === 'manual'
						? {
								mode: 'manual',
								...(extraFields.buttonLabel?.trim()
									? { buttonLabel: extraFields.buttonLabel.trim() }
									: {}),
								...(extraFields.replyMessage?.trim()
									? { replyMessage: extraFields.replyMessage.trim() }
									: {}),
								...(extraFields.autoRespond === false ? { autoRespond: false } : {}),
								...(extraFields.requireConfirmation === false
									? { requireConfirmation: false }
									: {}),
								...(extraFields.inputFields && extraFields.inputFields.length > 0
									? { inputFields: extraFields.inputFields }
									: {})
							}
						: {};
			list.push({
				id: `${blockId}_${srcId}`,
				when: extraFields.when,
				targetType,
				targetId,
				...(blockEnabled ? {} : { enabled: false }),
				...normalizedExtra,
				...(extraFields.actions && extraFields.actions.length > 0
					? { actions: extraFields.actions }
					: {}),
				groupId: blockId,
				position: { x: Math.round(position.x), y: Math.round(position.y) }
			});
		}
	}

	return states.map((st) => ({
		...st,
		transitions: nextByState.get(st.id) ?? []
	}));
}

export function buildPresetState(
	preset: StatePresetId,
	nextIndex: number,
	position: { x: number; y: number },
	enabled: boolean
): AgentFlowState {
	const id = `state_${Date.now().toString(36)}_${nextIndex}`;
	const pos = { x: Math.round(position.x), y: Math.round(position.y) };

	if (preset === 'ai_order') {
		return {
			id,
			name: `${nextIndex}. Tomar pedido`,
			mode: 'ai',
			objective:
				'Ayudar al cliente a elegir productos, confirmar cantidades/entrega y guardar el borrador con upsert_order_draft junto con sus datos.',
			enabled,
			catalogMode: 'all',
			allowedProductIds: [],
			allowedTools: [
				'get_catalog',
				'get_business_info',
				'upsert_order_draft',
				'upsert_customer'
			],
			transitions: [],
			position: pos
		};
	}

	if (preset === 'static_message') {
		return {
			id,
			name: `${nextIndex}. Mensaje fijo`,
			mode: 'static',
			objective: '',
			staticMessage: '',
			enabled,
			catalogMode: 'none',
			allowedProductIds: [],
			allowedTools: [],
			transitions: [],
			position: pos
		};
	}

	return {
		id,
		name: `${nextIndex}. Nuevo Paso`,
		mode: 'ai',
		objective: 'Define el objetivo que debe cumplir el agente en este estado.',
		enabled,
		catalogMode: 'all',
		allowedProductIds: [],
		allowedTools: ['get_catalog', 'get_business_info'],
		transitions: [],
		position: pos
	};
}

export function duplicateFlowState(
	source: AgentFlowState,
	existingStates: AgentFlowState[]
): AgentFlowState {
	const usedIds = new Set(existingStates.map((s) => s.id));
	let candidateId = `${source.id}_copia`;
	let suffix = 2;
	while (usedIds.has(candidateId)) {
		candidateId = `${source.id}_copia_${suffix}`;
		suffix++;
	}

	const cloned = clonePlainValue(source);
	const basePos = cloned.position ?? { x: 80, y: 140 };
	return {
		...cloned,
		id: candidateId,
		name: `${cloned.name} (copia)`,
		enabled: false,
		transitions: [],
		position: { x: Math.round(basePos.x + 60), y: Math.round(basePos.y + 80) }
	};
}
