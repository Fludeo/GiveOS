import type { Connection } from '@xyflow/svelte';
import type {
	AgentFlowState,
	AgentFlowStateMode,
	AgentFlowTransitionMode
} from '#lib/features/ai/domain/agent-flow.entity';
import type { FlowGraphIssue } from '#lib/features/ai/domain/agent-flow-validation';
import {
	cascadeDisableUnreachable,
	toggleBlockWithCascade
} from '#lib/features/ai/domain/agent-flow-activation';
import {
	computeBlockPosition,
	computeNextStepPositions
} from './flow-canvas-layout';
import { buildPresetState } from './flow-canvas-serializer';
import {
	EXT_PREFIX,
	START_NODE_ID,
	TR_PREFIX
} from './flow-canvas-graph-builder';
import type {
	SelectedWire,
	StatePresetId,
	TransitionBlock
} from './flow-canvas.types';

export function extractDefinedVariableKeys(states: AgentFlowState[]): string[] {
	const keys = new Set<string>();
	for (const st of states) {
		for (const act of [...(st.onEnter ?? []), ...(st.onExit ?? []), ...(st.onMessage ?? [])]) {
			if (act.type !== 'set_variables' || !act.values) continue;
			for (const k of Object.keys(act.values)) {
				const clean = k.trim();
				if (clean) keys.add(clean);
			}
		}
		for (const tr of st.transitions) {
			for (const act of tr.actions ?? []) {
				if (act.type !== 'set_variables' || !act.values) continue;
				for (const k of Object.keys(act.values)) {
					const clean = k.trim();
					if (clean) keys.add(clean);
				}
			}
		}
	}
	return Array.from(keys);
}

export function buildLiveCanvasIssues(
	validationIssues: FlowGraphIssue[],
	transitionBlocks: TransitionBlock[],
	states: AgentFlowState[]
): {
	allLiveIssues: FlowGraphIssue[];
	errorCount: number;
	warningCount: number;
	stateIssueMap: Map<string, { severity: 'error' | 'warning'; count: number }>;
	blockIssueMap: Map<string, 'error' | 'warning'>;
} {
	const unconnectedActiveBlocks = transitionBlocks.filter(
		(b) =>
			b.enabled &&
			(b.sourceStateIds.filter((sid) => states.some((s) => s.id === sid)).length === 0 ||
				!b.targetType ||
				!b.targetId)
	);

	const extra: FlowGraphIssue[] = unconnectedActiveBlocks.map((b) => ({
		severity: 'warning',
		code: 'dead_end_state',
		message: `Bloque de transición "${b.when?.trim() || 'sin condición'}" está activo pero incompleto (sin origen o destino).`,
		groupId: b.id
	}));

	const allLiveIssues = [...validationIssues, ...extra];
	const errorCount = allLiveIssues.filter((i) => i.severity === 'error').length;
	const warningCount = allLiveIssues.filter((i) => i.severity === 'warning').length;

	const stateIssueMap = new Map<string, { severity: 'error' | 'warning'; count: number }>();
	for (const issue of allLiveIssues) {
		if (!issue.stateId) continue;
		const cur = stateIssueMap.get(issue.stateId);
		if (!cur) {
			stateIssueMap.set(issue.stateId, { severity: issue.severity, count: 1 });
		} else {
			stateIssueMap.set(issue.stateId, {
				severity: cur.severity === 'error' || issue.severity === 'error' ? 'error' : 'warning',
				count: cur.count + 1
			});
		}
	}

	const blockIssueMap = new Map<string, 'error' | 'warning'>();
	for (const issue of allLiveIssues) {
		if (!issue.groupId) continue;
		const cur = blockIssueMap.get(issue.groupId);
		if (!cur || issue.severity === 'error') {
			blockIssueMap.set(issue.groupId, issue.severity);
		}
	}

	return {
		allLiveIssues,
		errorCount,
		warningCount,
		stateIssueMap,
		blockIssueMap
	};
}

export function disconnectWireFromBlocks(
	wire: SelectedWire,
	states: AgentFlowState[],
	transitionBlocks: TransitionBlock[],
	initialStateId: string
): { states: AgentFlowState[]; blocks: TransitionBlock[] } {
	const { kind, blockId, sourceStateId } = wire;
	let updatedBlocks = transitionBlocks;
	if (kind === 'in' && sourceStateId) {
		updatedBlocks = transitionBlocks.map((b) =>
			b.id === blockId
				? { ...b, sourceStateIds: b.sourceStateIds.filter((sid) => sid !== sourceStateId) }
				: b
		);
	} else if (kind === 'out') {
		updatedBlocks = transitionBlocks.map((b) =>
			b.id === blockId ? { ...b, targetType: null, targetId: '' } : b
		);
	}
	const cascaded = cascadeDisableUnreachable(states, updatedBlocks, initialStateId);
	return { states: cascaded.states, blocks: cascaded.blocks };
}

export function buildQuickAddPresetStep(params: {
	preset: StatePresetId;
	source: AgentFlowState;
	statesCount: number;
	transitionBlocks: TransitionBlock[];
	fallbackLayout: Map<string, { x: number; y: number }>;
	layoutDirection: 'TB' | 'LR';
}): { newState: AgentFlowState; newBlock: TransitionBlock } {
	const { preset, source, statesCount, transitionBlocks, fallbackLayout, layoutDirection } = params;
	const srcPos = source.position ?? fallbackLayout.get(source.id) ?? { x: 80, y: 140 };
	const siblingIndex = transitionBlocks.filter((b) => b.sourceStateIds.includes(source.id)).length;
	const { blockPos, statePos } = computeNextStepPositions(srcPos, layoutDirection, siblingIndex);
	const newState = buildPresetState(preset, statesCount + 1, statePos, source.enabled === true);
	const newBlock: TransitionBlock = {
		id: `tr_${Date.now().toString(36)}_${transitionBlocks.length}`,
		when:
			preset === 'ai_order'
				? 'Cuando el cliente quiere hacer un pedido'
				: preset === 'static_message'
					? 'Cuando corresponde enviar este mensaje fijo'
					: 'Cuando se cumpla el objetivo de este paso.',
		enabled: source.enabled === true,
		mode: 'ai',
		sourceStateIds: [source.id],
		targetType: 'state',
		targetId: newState.id,
		position: blockPos
	};
	return { newState, newBlock };
}

export function buildUnconnectedTransitionBlock(params: {
	states: AgentFlowState[];
	transitionBlocks: TransitionBlock[];
	preferredSourceId?: string;
	selectedStateId: string | null;
	mode?: AgentFlowTransitionMode;
	layoutDirection?: 'TB' | 'LR';
}): TransitionBlock {
	const {
		states,
		transitionBlocks,
		preferredSourceId,
		selectedStateId,
		mode = 'ai',
		layoutDirection = 'TB'
	} = params;
	const id = `tr_${Date.now().toString(36)}_${transitionBlocks.length}`;
	const baseState = preferredSourceId
		? states.find((s) => s.id === preferredSourceId)
		: selectedStateId
			? states.find((s) => s.id === selectedStateId)
			: states[states.length - 1];
	const basePos = baseState?.position ?? { x: 80, y: 140 };
	const siblingOffset = preferredSourceId
		? transitionBlocks.filter((b) => b.sourceStateIds.includes(preferredSourceId)).length
		: transitionBlocks.filter((b) => b.sourceStateIds.length === 0 || !b.targetId).length;

	const position =
		layoutDirection === 'LR'
			? {
					x: Math.round(basePos.x + 300),
					y: Math.round(basePos.y + siblingOffset * 130)
				}
			: {
					x: Math.round(basePos.x + siblingOffset * 260),
					y: Math.round(basePos.y + 185)
				};

	return {
		id,
		when: mode === 'manual' ? 'Acción manual del operador' : '',
		enabled: false,
		mode,
		...(mode === 'manual' ? { buttonLabel: 'Continuar', autoRespond: false } : {}),
		...(mode === 'deterministic' ? { matchType: 'contains' as const, patterns: [] } : {}),
		sourceStateIds: preferredSourceId ? [preferredSourceId] : [],
		targetType: null,
		targetId: '',
		position
	};
}

export function buildTargetStateForTransition(params: {
	block: TransitionBlock;
	mode: AgentFlowStateMode;
	states: AgentFlowState[];
	layoutDirection: 'TB' | 'LR';
}): { newState: AgentFlowState; updatedBlock: TransitionBlock } {
	const { block, mode, states, layoutDirection } = params;
	const id = `state_${Date.now().toString(36)}_${states.length}`;
	const position =
		layoutDirection === 'LR'
			? { x: Math.round(block.position.x + 300), y: Math.round(block.position.y) }
			: { x: Math.round(block.position.x), y: Math.round(block.position.y + 175) };
	const hasActiveSource = block.sourceStateIds.some(
		(sid) => states.find((s) => s.id === sid)?.enabled === true
	);

	const newState: AgentFlowState =
		mode === 'static'
			? {
					id,
					name: `${states.length + 1}. Mensaje fijo`,
					mode: 'static',
					objective: '',
					staticMessage: 'Hola, recibimos tu mensaje. En breve te respondemos.',
					enabled: hasActiveSource,
					catalogMode: 'none',
					allowedProductIds: [],
					allowedTools: [],
					transitions: [],
					position
				}
			: {
					id,
					name: `${states.length + 1}. Nuevo estado IA`,
					mode: 'ai',
					objective: 'Describe qué debe responder o hacer el bot en este paso.',
					enabled: hasActiveSource,
					catalogMode: 'all',
					allowedProductIds: [],
					allowedTools: ['get_catalog', 'get_business_info'],
					allowImages: true,
					allowAudio: true,
					allowVideo: false,
					transitions: [],
					position
				};

	const updatedBlock: TransitionBlock = {
		...block,
		enabled: hasActiveSource ? true : block.enabled,
		targetType: 'state',
		targetId: newState.id
	};

	return { newState, updatedBlock };
}

export function resolveCanvasConnection(params: {
	connection: Connection;
	states: AgentFlowState[];
	transitionBlocks: TransitionBlock[];
	initialStateId: string;
	fallbackLayout: Map<string, { x: number; y: number }>;
	layoutDirection: 'TB' | 'LR';
}): {
	changed: boolean;
	states: AgentFlowState[];
	blocks: TransitionBlock[];
	selectedBlockId: string | null;
} {
	const { connection, states, transitionBlocks, initialStateId, fallbackLayout, layoutDirection } =
		params;
	if (!connection.source || !connection.target) {
		return { changed: false, states, blocks: transitionBlocks, selectedBlockId: null };
	}
	if (connection.source === START_NODE_ID || connection.source.startsWith(EXT_PREFIX)) {
		return { changed: false, states, blocks: transitionBlocks, selectedBlockId: null };
	}

	const sourceIsTr = connection.source.startsWith(TR_PREFIX);
	const targetIsTr = connection.target.startsWith(TR_PREFIX);
	const targetIsExt = connection.target.startsWith(EXT_PREFIX);

	if (!sourceIsTr && targetIsTr) {
		const blockId = connection.target.slice(TR_PREFIX.length);
		const srcEnabled = states.find((s) => s.id === connection.source)?.enabled === true;
		const updated = transitionBlocks.map((b) =>
			b.id === blockId
				? {
						...b,
						sourceStateIds: b.sourceStateIds.includes(connection.source!)
							? b.sourceStateIds
							: [...b.sourceStateIds, connection.source!]
					}
				: b
		);
		const blockAfter = updated.find((b) => b.id === blockId);
		if (srcEnabled && blockAfter && !blockAfter.enabled && blockAfter.targetType && blockAfter.targetId) {
			const res = toggleBlockWithCascade(blockId, states, updated, initialStateId);
			return { changed: true, states: res.states, blocks: res.blocks, selectedBlockId: blockId };
		}
		return { changed: true, states, blocks: updated, selectedBlockId: blockId };
	}

	if (sourceIsTr && !targetIsTr) {
		const blockId = connection.source.slice(TR_PREFIX.length);
		const targetType: 'state' | 'flow' = targetIsExt ? 'flow' : 'state';
		const targetId = targetIsExt ? connection.target.slice(EXT_PREFIX.length) : connection.target;
		const updated = transitionBlocks.map((b) =>
			b.id === blockId ? { ...b, targetType, targetId } : b
		);
		const blockAfter = updated.find((b) => b.id === blockId);
		const hasActiveSrc =
			blockAfter?.sourceStateIds.some((sid) => states.find((s) => s.id === sid)?.enabled) ?? false;
		if (hasActiveSrc && blockAfter && !blockAfter.enabled) {
			const res = toggleBlockWithCascade(blockId, states, updated, initialStateId);
			return { changed: true, states: res.states, blocks: res.blocks, selectedBlockId: blockId };
		}
		const nextStates =
			hasActiveSrc && blockAfter?.enabled && targetType === 'state'
				? states.map((s) => (s.id === targetId && !s.enabled ? { ...s, enabled: true } : s))
				: states;
		return { changed: true, states: nextStates, blocks: updated, selectedBlockId: blockId };
	}

	if (!sourceIsTr && !targetIsTr) {
		const targetType: 'state' | 'flow' = targetIsExt ? 'flow' : 'state';
		const targetId = targetIsExt ? connection.target.slice(EXT_PREFIX.length) : connection.target;
		const srcEnabled = states.find((s) => s.id === connection.source)?.enabled === true;

		const statePosMap = new Map<string, { x: number; y: number }>();
		for (const st of states) {
			statePosMap.set(st.id, st.position ?? fallbackLayout.get(st.id) ?? { x: 80, y: 140 });
		}
		const newId = `tr_${Date.now().toString(36)}_${transitionBlocks.length}`;
		const pos = computeBlockPosition(
			[connection.source],
			targetType,
			targetId,
			statePosMap,
			transitionBlocks.length,
			layoutDirection
		);

		const newBlock: TransitionBlock = {
			id: newId,
			when: 'Cuando se cumpla el objetivo de este paso.',
			enabled: srcEnabled,
			sourceStateIds: [connection.source],
			targetType,
			targetId,
			position: pos
		};
		const nextStates =
			srcEnabled && targetType === 'state'
				? states.map((s) => (s.id === targetId && !s.enabled ? { ...s, enabled: true } : s))
				: states;
		return {
			changed: true,
			states: nextStates,
			blocks: [...transitionBlocks, newBlock],
			selectedBlockId: newId
		};
	}

	return { changed: false, states, blocks: transitionBlocks, selectedBlockId: null };
}
