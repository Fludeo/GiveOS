import { MarkerType, type Edge, type Node } from '@xyflow/svelte';
import type {
	AgentFlowState,
	AgentFlowStateMode,
	AgentFlowTransitionMode
} from '#lib/features/ai/domain/agent-flow.entity';
import {
	canToggleBlockActivation,
	canToggleStateActivation
} from '#lib/features/ai/domain/agent-flow-activation';
import type {
	NotificationTopic,
	NotificationTopicColor
} from '#lib/features/notifications/domain/notification-topic.entity';
import type { LayoutDirection, SelectedWire, TransitionBlock } from './flow-canvas.types';

export const EXT_PREFIX = 'ext_flow:';
export const TR_PREFIX = 'tr_block:';
export const START_NODE_ID = '__flow_start__';
export const START_EDGE_ID = '__flow_start_edge__';

export interface BuildCanvasGraphParams {
	states: AgentFlowState[];
	initialStateId: string;
	transitionBlocks: TransitionBlock[];
	fallbackLayout: Map<string, { x: number; y: number }>;
	layoutDirection: LayoutDirection;
	activeProducts: Array<{ id: string; name: string }>;
	salesProducts: Array<{ id: string; name: string; isActive?: boolean }>;
	otherFlows: Array<{ id: string; name: string }>;
	notificationTopics: NotificationTopic[];
	selectedStateId: string | null;
	selectedBlockId: string | null;
	selectedWire: SelectedWire | null;
	stateIssueMap: Map<string, { severity: 'error' | 'warning'; count: number }>;
	blockIssueMap: Map<string, 'error' | 'warning'>;
	onToggleStateEnabled: (stateId: string) => void;
	onToggleStateMedia: (stateId: string, field: 'allowImages' | 'allowAudio' | 'allowVideo') => void;
	onQuickAddFromState: (stateId: string) => void;
	onCreateTransitionFromState: (stateId: string, mode: AgentFlowTransitionMode) => void;
	onCreateTargetStateFromBlock: (blockId: string, mode: AgentFlowStateMode) => void;
	onToggleBlockEnabled: (blockId: string) => void;
	onOpenExternalFlow?: (flowId: string) => void;
}

export function buildCanvasGraph(params: BuildCanvasGraphParams): {
	nodes: Node[];
	edges: Edge[];
} {
	const {
		states,
		initialStateId,
		transitionBlocks,
		fallbackLayout,
		layoutDirection,
		activeProducts,
		salesProducts,
		otherFlows,
		notificationTopics,
		selectedStateId,
		selectedBlockId,
		selectedWire,
		stateIssueMap,
		blockIssueMap,
		onToggleStateEnabled,
		onToggleStateMedia,
		onQuickAddFromState,
		onCreateTransitionFromState,
		onCreateTargetStateFromBlock,
		onToggleBlockEnabled,
		onOpenExternalFlow
	} = params;

	const nextNodes: Node[] = [];
	const nextEdges: Edge[] = [];
	const externalFlowsUsed = new Map<string, { x: number; y: number }>();

	const isHorizontalLayout = layoutDirection === 'LR';

	const outgoingHandlesByState = new Map<string, string[]>();
	for (const st of states) {
		const outBlocks = transitionBlocks
			.filter((b) => b.sourceStateIds.includes(st.id))
			.sort((a, b) =>
				isHorizontalLayout ? a.position.y - b.position.y : a.position.x - b.position.x
			);
		outgoingHandlesByState.set(
			st.id,
			outBlocks.map((b) => `out_${b.id}`)
		);
	}

	const stateById = new Map(states.map((s) => [s.id, s]));
	for (const st of states) {
		const pos = st.position ?? fallbackLayout.get(st.id) ?? { x: 80, y: 140 };
		const outHandleIds = outgoingHandlesByState.get(st.id) ?? [];
		const stIssue = stateIssueMap.get(st.id);
		const stateIdRef = st.id;
		const stateToggleCheck = canToggleStateActivation(
			st.id,
			states,
			transitionBlocks,
			initialStateId
		);
		const availableProductNames =
			st.catalogMode === 'all'
				? activeProducts.map((p) => p.name)
				: st.catalogMode === 'selected'
					? salesProducts.filter((p) => st.allowedProductIds.includes(p.id)).map((p) => p.name)
					: [];

		nextNodes.push({
			id: st.id,
			type: 'stateNode',
			position: { x: pos.x, y: pos.y },
			selected: selectedStateId === st.id && !selectedBlockId && !selectedWire,
			data: {
				name: st.name,
				mode: st.mode,
				objective: st.objective,
				staticMessage: st.staticMessage,
				enabled: st.enabled,
				canToggleEnabled: stateToggleCheck.allowed,
				toggleDisabledReason: stateToggleCheck.reason,
				isInitial: initialStateId === st.id,
				endResetMode: st.endResetMode,
				endResetMinutes: st.endResetMinutes,
				issueSeverity: st.enabled ? (stIssue?.severity ?? null) : null,
				issueCount: st.enabled ? (stIssue?.count ?? 0) : 0,
				onToggleEnabled: () => onToggleStateEnabled(stateIdRef),
				onToggleAllowImages: () => onToggleStateMedia(stateIdRef, 'allowImages'),
				onToggleAllowAudio: () => onToggleStateMedia(stateIdRef, 'allowAudio'),
				onToggleAllowVideo: () => onToggleStateMedia(stateIdRef, 'allowVideo'),
				onQuickAdd: () => onQuickAddFromState(stateIdRef),
				onCreateTransition: (mode: AgentFlowTransitionMode) =>
					onCreateTransitionFromState(stateIdRef, mode),
				catalogMode: st.catalogMode,
				allowedProductCount: availableProductNames.length,
				availableProductNames,
				allowedTools: st.allowedTools,
				allowImages: st.allowImages,
				allowAudio: st.allowAudio,
				allowVideo: st.allowVideo,
				lifecycleBadges: [
					...(st.onEnter ?? []).map((a) => ({ action: a, phase: 'Al entrar' as const })),
					...(st.onExit ?? []).map((a) => ({ action: a, phase: 'Al salir' as const })),
					...(st.onMessage ?? []).map((a) => ({
						action: a,
						phase: 'Al recibir mensaje' as const
					}))
				]
					.filter(({ action }) => action.enabled !== false)
					.map(({ action: a, phase }) => {
						if (a.type === 'notify') {
							const t = notificationTopics.find((top) => top.id === a.topicId);
							return {
								label: `Notificar: ${t?.name ?? a.topicId}`,
								color: (t?.color ?? 'indigo') as NotificationTopicColor,
								icon: 'bell' as const,
								phase
							};
						}
						if (a.type === 'log_event') {
							return {
								label: a.title ? `Evento: ${a.title}` : 'Registrar evento',
								color: (a.color ?? 'sky') as NotificationTopicColor,
								icon: 'activity' as const,
								phase
							};
						}
						if (a.type === 'pause_bot') {
							return {
								label:
									a.mode === 'minutes'
										? `Pausar (${a.durationMinutes ?? 30}m)`
										: 'Pausar (Fin del día)',
								color: 'indigo' as const,
								icon: 'pause' as const,
								phase
							};
						}
						if (a.type === 'resume_bot') {
							return {
								label: 'Reanudar bot',
								color: 'emerald' as const,
								icon: 'play' as const,
								phase
							};
						}
						if (a.type === 'set_variables') {
							return {
								label: 'Definir variables',
								color: 'sky' as const,
								icon: 'var' as const,
								phase
							};
						}
						if (a.type === 'commit_draft') {
							return {
								label: 'Crear pedido desde borrador',
								color: 'emerald' as const,
								icon: 'check' as const,
								phase
							};
						}
						if (a.type === 'reset_flow') {
							return {
								label: 'Reiniciar flujo',
								color: 'amber' as const,
								icon: 'reset' as const,
								phase
							};
						}
						return {
							label: 'Descartar borrador',
							color: 'rose' as const,
							icon: 'trash' as const,
							phase
						};
					}),
				outgoingHandleIds: outHandleIds,
				direction: layoutDirection
			}
		});
	}

	const initState = states.find((s) => s.id === initialStateId) ?? states[0];
	if (initState) {
		const initPos = initState.position ?? fallbackLayout.get(initState.id) ?? { x: 80, y: 140 };
		const startPos =
			layoutDirection === 'LR'
				? { x: initPos.x - 165, y: initPos.y + 65 }
				: { x: initPos.x + 80, y: initPos.y - 105 };
		nextNodes.push({
			id: START_NODE_ID,
			type: 'startNode',
			position: startPos,
			draggable: false,
			selectable: false,
			data: { direction: layoutDirection }
		});
		nextEdges.push({
			id: START_EDGE_ID,
			source: START_NODE_ID,
			target: initState.id,
			type: 'smoothstep',
			animated: true,
			selectable: false,
			markerEnd: { type: MarkerType.ArrowClosed },
			style: 'stroke: var(--primary); stroke-width: 2px;'
		});
	}

	for (const block of transitionBlocks) {
		const trNodeId = `${TR_PREFIX}${block.id}`;
		const isSelectedBlock = selectedBlockId === block.id;
		const isHighlightedFromState =
			Boolean(selectedStateId) &&
			!selectedBlockId &&
			block.sourceStateIds.includes(selectedStateId!);
		const isExternal = block.targetType === 'flow' && Boolean(block.targetId);
		const hasTarget =
			(block.targetType === 'state' && states.some((s) => s.id === block.targetId)) || isExternal;
		const blockIdRef = block.id;
		const blockDisabled = !block.enabled;
		const blockIssue = block.enabled ? (blockIssueMap.get(block.id) ?? null) : null;
		const blockToggleCheck = canToggleBlockActivation(
			block.id,
			states,
			transitionBlocks,
			initialStateId
		);

		nextNodes.push({
			id: trNodeId,
			type: 'transitionNode',
			position: { x: block.position.x, y: block.position.y },
			selected: isSelectedBlock,
			data: {
				when: block.when,
				enabled: block.enabled,
				canToggleEnabled: blockToggleCheck.allowed,
				toggleDisabledReason: blockToggleCheck.reason,
				mode: block.mode,
				patterns: block.patterns,
				buttonLabel: block.buttonLabel,
				isExternal,
				highlighted: isHighlightedFromState,
				sourceCount: block.sourceStateIds.filter((sid) => states.some((s) => s.id === sid)).length,
				hasTarget,
				issueSeverity: blockIssue,
				onToggleEnabled: () => onToggleBlockEnabled(blockIdRef),
				onCreateTargetState: (mode: AgentFlowStateMode) =>
					onCreateTargetStateFromBlock(blockIdRef, mode),
				direction: layoutDirection
			}
		});

		for (const srcId of block.sourceStateIds) {
			const srcState = stateById.get(srcId);
			if (!srcState) continue;
			const edgeId = `in__${srcId}__${block.id}`;
			const isThisWireSelected = selectedWire?.edgeId === edgeId;
			const edgeInactive = blockDisabled || !srcState.enabled;
			const activeWire =
				!edgeInactive &&
				(isThisWireSelected || isSelectedBlock || (isHighlightedFromState && selectedStateId === srcId));
			nextEdges.push({
				id: edgeId,
				source: srcId,
				sourceHandle: `out_${block.id}`,
				target: trNodeId,
				type: 'smoothstep',
				animated: activeWire,
				selected: isThisWireSelected,
				markerEnd: { type: MarkerType.ArrowClosed },
				style: isThisWireSelected
					? 'stroke: var(--destructive); stroke-width: 2.5px;'
					: edgeInactive
						? 'stroke-dasharray: 5 5; opacity: 0.4; stroke-width: 1.5px;'
						: activeWire
							? isExternal
								? 'stroke: #f59e0b; stroke-width: 2.25px;'
								: 'stroke: var(--primary); stroke-width: 2.25px;'
							: 'stroke-width: 1.6px;',
				data: { kind: 'in', blockId: block.id, sourceStateId: srcId }
			});
		}

		if (isExternal) {
			const extNodeId = `${EXT_PREFIX}${block.targetId}`;
			const edgeId = `out__${block.id}__${extNodeId}`;
			const isThisWireSelected = selectedWire?.edgeId === edgeId;
			if (!externalFlowsUsed.has(block.targetId)) {
				externalFlowsUsed.set(block.targetId, {
					x: block.position.x + 280,
					y: block.position.y + 40
				});
			}
			nextEdges.push({
				id: edgeId,
				source: trNodeId,
				target: extNodeId,
				type: 'smoothstep',
				animated: !blockDisabled,
				selected: isThisWireSelected,
				markerEnd: { type: MarkerType.ArrowClosed },
				style: isThisWireSelected
					? 'stroke: var(--destructive); stroke-width: 2.5px;'
					: blockDisabled
						? 'stroke-dasharray: 5 5; opacity: 0.4; stroke-width: 1.5px;'
						: 'stroke: #f59e0b; stroke-width: 2px;',
				data: { kind: 'out', blockId: block.id }
			});
		} else if (block.targetType === 'state' && stateById.has(block.targetId)) {
			const targetState = stateById.get(block.targetId)!;
			const edgeId = `out__${block.id}__${block.targetId}`;
			const isThisWireSelected = selectedWire?.edgeId === edgeId;
			const edgeInactive = blockDisabled || !targetState.enabled;
			const isBrokenTarget = !blockDisabled && !targetState.enabled;
			const activeOut =
				!edgeInactive && (isThisWireSelected || isSelectedBlock || isHighlightedFromState);
			nextEdges.push({
				id: edgeId,
				source: trNodeId,
				target: block.targetId,
				type: 'smoothstep',
				animated: activeOut,
				selected: isThisWireSelected,
				markerEnd: { type: MarkerType.ArrowClosed },
				style: isThisWireSelected
					? 'stroke: var(--destructive); stroke-width: 2.5px;'
					: isBrokenTarget
						? 'stroke: var(--destructive); stroke-dasharray: 4 4; stroke-width: 2px;'
						: edgeInactive
							? 'stroke-dasharray: 5 5; opacity: 0.4; stroke-width: 1.5px;'
							: activeOut
								? 'stroke: var(--primary); stroke-width: 2.25px;'
								: 'stroke-width: 1.6px;',
				data: { kind: 'out', blockId: block.id }
			});
		}
	}

	for (const [extFlowId, extPos] of externalFlowsUsed.entries()) {
		const matchedFlow = otherFlows.find((f) => f.id === extFlowId);
		nextNodes.push({
			id: `${EXT_PREFIX}${extFlowId}`,
			type: 'externalFlowNode',
			position: extPos,
			draggable: true,
			data: {
				flowName: matchedFlow?.name ?? 'Flujo externo',
				targetFlowId: matchedFlow ? extFlowId : undefined,
				onOpenExternalFlow,
				direction: layoutDirection
			}
		});
	}

	return { nodes: nextNodes, edges: nextEdges };
}
