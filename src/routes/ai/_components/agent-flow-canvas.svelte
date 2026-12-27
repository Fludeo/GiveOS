<script lang="ts">
	import {
		SvelteFlow,
		Background,
		Controls,
		MarkerType,
		type Connection,
		type Edge,
		type Node,
		type NodeTypes
	} from '@xyflow/svelte';
	import '@xyflow/svelte/dist/style.css';
	import {
		isTransitionEnabled,
		type AgentFlowState,
		type AgentFlowToolId,
		type AgentFlowTransition
	} from '#lib/features/ai/domain/agent-flow.entity';
	import {
		validateFlowGraph,
		type FlowGraphIssue
	} from '#lib/features/ai/domain/agent-flow-validation';
	import {
		canToggleBlockActivation,
		canToggleStateActivation,
		cascadeDisableUnreachable,
		toggleBlockWithCascade,
		toggleStateWithCascade
	} from '#lib/features/ai/domain/agent-flow-activation';
	import {
		FLOW_RECIPES,
		buildFlowRecipe,
		type FlowRecipeId
	} from '#lib/features/ai/domain/agent-flow-recipes';
	import { Button } from '#lib/components/ui/button';
	import Plus from '@lucide/svelte/icons/plus';
	import LayoutGrid from '@lucide/svelte/icons/layout-grid';
	import GitBranch from '@lucide/svelte/icons/git-branch';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import X from '@lucide/svelte/icons/x';
	import Info from '@lucide/svelte/icons/info';
	import FlowStateNode from './flow-state-node.svelte';
	import FlowExternalNode from './flow-external-node.svelte';
	import FlowTransitionNode from './flow-transition-node.svelte';
	import FlowStartNode from './flow-start-node.svelte';
	import FlowCoherencePopover from './flow-coherence-popover.svelte';
	import FlowTransitionInspector from './flow-transition-inspector.svelte';
	import FlowStateInspector from './flow-state-inspector.svelte';
	import type { SelectedWire, TransitionBlock } from './flow-canvas.types';
	import type {
		NotificationTopic,
		NotificationTopicColor
	} from '#lib/features/notifications/domain/notification-topic.entity';

	interface Props {
		flowId: string;
		businessId?: string;
		states: AgentFlowState[];
		initialStateId: string;
		otherFlows: Array<{ id: string; name: string }>;
		salesProducts: Array<{ id: string; name: string; isActive?: boolean }>;
		notificationTopics?: NotificationTopic[];
		initialSelectedStateId?: string | null;
		onTopicCreated?: (topic: NotificationTopic) => void;
		onAddState: () => string | void;
		onRemoveState: (stateId: string) => void;
	}

	let {
		flowId,
		businessId = '',
		states = $bindable(),
		initialStateId = $bindable(),
		otherFlows,
		salesProducts,
		notificationTopics = [],
		initialSelectedStateId = null,
		onTopicCreated,
		onAddState,
		onRemoveState
	}: Props = $props();

	// Solo productos activos (los archivados/pausados no se ofrecen al bot).
	const activeProducts = $derived(salesProducts.filter((p) => p.isActive !== false));

	const nodeTypes: NodeTypes = {
		startNode: FlowStartNode,
		stateNode: FlowStateNode,
		transitionNode: FlowTransitionNode,
		externalFlowNode: FlowExternalNode
	};

	const EXT_PREFIX = 'ext_flow:';
	const TR_PREFIX = 'tr_block:';
	const START_NODE_ID = '__flow_start__';
	const START_EDGE_ID = '__flow_start_edge__';

	type LayoutDirection = 'TB' | 'LR' | 'BT' | 'RL';
	type LayoutPreset = LayoutDirection | 'GRID' | 'COMPACT';

	let selectedStateId = $state<string | null>(null);
	let selectedBlockId = $state<string | null>(null);
	let selectedWire = $state<SelectedWire | null>(null);
	let transitionBlocks = $state<TransitionBlock[]>([]);
	let layoutPreset = $state<LayoutPreset>('TB');
	let showCanvasInfo = $state(false);
	let showCoherencePanel = $state(false);
	let showRecipesMenu = $state(false);

	const definedVariableKeys = $derived.by(() => {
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
	});

	// Validación en vivo de coherencia del grafo ante cada modificación
	const graphValidation = $derived.by(() => {
		return validateFlowGraph(states, initialStateId, {
			activeProductIds: new Set(activeProducts.map((p) => p.id)),
			otherFlowIds: new Set(otherFlows.map((f) => f.id)),
			notificationTopics
		});
	});

	const unconnectedActiveBlocks = $derived(
		transitionBlocks.filter(
			(b) =>
				b.enabled &&
				(b.sourceStateIds.filter((sid) => states.some((s) => s.id === sid)).length === 0 ||
					!b.targetType ||
					!b.targetId)
		)
	);

	const allLiveIssues = $derived.by<FlowGraphIssue[]>(() => {
		const extra: FlowGraphIssue[] = unconnectedActiveBlocks.map((b) => ({
			severity: 'warning',
			code: 'dead_end_state',
			message: `Bloque de transición "${b.when?.trim() || 'sin condición'}" está activo pero incompleto (sin origen o destino).`,
			groupId: b.id
		}));
		return [...graphValidation.issues, ...extra];
	});

	const liveErrorCount = $derived(allLiveIssues.filter((i) => i.severity === 'error').length);
	const liveWarningCount = $derived(allLiveIssues.filter((i) => i.severity === 'warning').length);

	const stateIssueMap = $derived.by(() => {
		const map = new Map<string, { severity: 'error' | 'warning'; count: number }>();
		for (const issue of allLiveIssues) {
			if (!issue.stateId) continue;
			const cur = map.get(issue.stateId);
			if (!cur) {
				map.set(issue.stateId, { severity: issue.severity, count: 1 });
			} else {
				map.set(issue.stateId, {
					severity: cur.severity === 'error' || issue.severity === 'error' ? 'error' : 'warning',
					count: cur.count + 1
				});
			}
		}
		return map;
	});

	const blockIssueMap = $derived.by(() => {
		const map = new Map<string, 'error' | 'warning'>();
		for (const issue of allLiveIssues) {
			if (!issue.groupId) continue;
			const cur = map.get(issue.groupId);
			if (!cur || issue.severity === 'error') {
				map.set(issue.groupId, issue.severity);
			}
		}
		return map;
	});

	function applyActivationResult(nextStates: AgentFlowState[], nextBlocks: TransitionBlock[]) {
		for (let i = 0; i < states.length; i++) {
			const updated = nextStates.find((s) => s.id === states[i].id);
			if (updated && states[i].enabled !== updated.enabled) {
				states[i].enabled = updated.enabled;
			}
		}
		transitionBlocks = nextBlocks;
		syncBlocksToStates(nextBlocks);
	}

	function toggleStateEnabled(stateId: string) {
		const res = toggleStateWithCascade(stateId, states, transitionBlocks, initialStateId);
		if (!res.changed) return;
		applyActivationResult(res.states, res.blocks);
	}

	function toggleStateMedia(stateId: string, field: 'allowImages' | 'allowAudio' | 'allowVideo') {
		const target = states.find((s) => s.id === stateId);
		if (!target) return;
		target[field] = target[field] === false ? true : false;
	}

	function toggleBlockEnabled(blockId: string) {
		const res = toggleBlockWithCascade(blockId, states, transitionBlocks, initialStateId);
		if (!res.changed) return;
		applyActivationResult(res.states, res.blocks);
	}

	function focusIssue(issue: FlowGraphIssue) {
		selectedWire = null;
		if (issue.groupId && transitionBlocks.some((b) => b.id === issue.groupId)) {
			selectedStateId = null;
			selectedBlockId = issue.groupId;
			return;
		}
		if (issue.stateId && states.some((s) => s.id === issue.stateId)) {
			selectedBlockId = null;
			selectedStateId = issue.stateId;
		}
	}

	const layoutDirection = $derived<LayoutDirection>(
		layoutPreset === 'GRID' ? 'TB' : layoutPreset === 'COMPACT' ? 'LR' : layoutPreset
	);

	let isClient = $state(false);
	$effect(() => {
		isClient = true;
		try {
			const saved = localStorage.getItem('giveos-agent-flow-layout');
			if (saved === 'TB' || saved === 'LR' || saved === 'GRID') {
				layoutPreset = saved;
			}
		} catch {}
	});

	function computeStatePositions(
		stateList: AgentFlowState[],
		initId: string,
		preset: LayoutPreset = 'TB'
	): Map<string, { x: number; y: number }> {
		const positions = new Map<string, { x: number; y: number }>();
		if (stateList.length === 0) return positions;

		if (preset === 'GRID') {
			const cols = Math.max(2, Math.ceil(Math.sqrt(stateList.length)));
			stateList.forEach((st, idx) => {
				const col = idx % cols;
				const row = Math.floor(idx / cols);
				positions.set(st.id, {
					x: col * 380 + 80,
					y: row * 380 + 140
				});
			});
			return positions;
		}

		const stateById = new Map(stateList.map((s) => [s.id, s]));
		const depthMap = new Map<string, number>();
		const queue: string[] = [];

		const startId = stateById.has(initId) ? initId : stateList[0].id;
		depthMap.set(startId, 0);
		queue.push(startId);

		while (queue.length > 0) {
			const currentId = queue.shift()!;
			const currentDepth = depthMap.get(currentId) ?? 0;
			const currentState = stateById.get(currentId);
			if (!currentState) continue;

			for (const tr of currentState.transitions) {
				if (tr.targetType === 'state' && stateById.has(tr.targetId) && !depthMap.has(tr.targetId)) {
					depthMap.set(tr.targetId, currentDepth + 1);
					queue.push(tr.targetId);
				}
			}
		}

		let maxDepth = 0;
		for (const d of depthMap.values()) {
			if (d > maxDepth) maxDepth = d;
		}
		for (const st of stateList) {
			if (!depthMap.has(st.id)) {
				maxDepth += 1;
				depthMap.set(st.id, maxDepth);
			}
		}

		const byDepth = new Map<number, AgentFlowState[]>();
		for (const st of stateList) {
			const d = depthMap.get(st.id) ?? 0;
			const bucket = byDepth.get(d) ?? [];
			bucket.push(st);
			byDepth.set(d, bucket);
		}

		const totalDepth = Math.max(maxDepth, 0);

		for (const [depth, bucket] of byDepth.entries()) {
			bucket.forEach((st, colIdx) => {
				if (preset === 'LR') {
					positions.set(st.id, {
						x: depth * 560 + 220,
						y: colIdx * 300 + 80
					});
				} else if (preset === 'COMPACT') {
					positions.set(st.id, {
						x: depth * 390 + 140,
						y: colIdx * 230 + 60
					});
				} else if (preset === 'RL') {
					positions.set(st.id, {
						x: (totalDepth - depth) * 560 + 80,
						y: colIdx * 300 + 80
					});
				} else if (preset === 'BT') {
					positions.set(st.id, {
						x: colIdx * 360 + 80,
						y: (totalDepth - depth) * 380 + 80
					});
				} else {
					// TB (default)
					positions.set(st.id, {
						x: colIdx * 360 + 80,
						y: depth * 380 + 140
					});
				}
			});
		}

		return positions;
	}

	function computeBlockPosition(
		sourceIds: string[],
		targetType: 'state' | 'flow' | null,
		targetId: string,
		statePosMap: Map<string, { x: number; y: number }>,
		fallbackIndex: number,
		dir: LayoutDirection = 'TB'
	): { x: number; y: number } {
		const validSources = sourceIds
			.map((id) => statePosMap.get(id))
			.filter((p): p is { x: number; y: number } => Boolean(p));

		if (validSources.length === 0) {
			return dir === 'LR' || dir === 'RL'
				? { x: 220 + fallbackIndex * 260, y: 420 }
				: { x: 460, y: 140 + fallbackIndex * 130 };
		}

		const avgSrcX = validSources.reduce((acc, p) => acc + p.x, 0) / validSources.length;
		const avgSrcY = validSources.reduce((acc, p) => acc + p.y, 0) / validSources.length;
		const targetPos = targetType === 'state' && targetId ? statePosMap.get(targetId) : undefined;

		if (dir === 'LR' || dir === 'RL') {
			const sign = dir === 'LR' ? 1 : -1;
			if (targetType === 'flow' || !targetPos) {
				return { x: Math.round(avgSrcX + sign * 290), y: Math.round(avgSrcY + 50) };
			}
			const isBackward = dir === 'LR' ? targetPos.x <= avgSrcX : targetPos.x >= avgSrcX;
			if (isBackward) {
				return {
					x: Math.round((avgSrcX + targetPos.x) / 2 + 15),
					y: Math.round(Math.max(avgSrcY, targetPos.y) + 240)
				};
			}
			return {
				x: Math.round((avgSrcX + targetPos.x) / 2 + 15),
				y: Math.round((avgSrcY + targetPos.y) / 2 + 50)
			};
		}

		if (targetType === 'flow') {
			return { x: Math.round(avgSrcX + 320), y: Math.round(avgSrcY + 120) };
		}

		if (!targetPos) {
			return {
				x: Math.round(avgSrcX + 15),
				y: Math.round(avgSrcY + (dir === 'BT' ? -135 : 215))
			};
		}

		const isBackward = dir === 'BT' ? targetPos.y >= avgSrcY : targetPos.y <= avgSrcY;
		if (isBackward) {
			const rightX = Math.max(avgSrcX, targetPos.x) + 330;
			const midY = (avgSrcY + targetPos.y) / 2 + 55;
			return { x: Math.round(rightX), y: Math.round(midY) };
		}

		return {
			x: Math.round((avgSrcX + targetPos.x) / 2 + 15),
			y: Math.round((avgSrcY + targetPos.y) / 2 + 55)
		};
	}

	function clonePlain<T>(value: T): T {
		return structuredClone($state.snapshot(value)) as T;
	}

	function hydrateBlocksFromStates(stateList: AgentFlowState[], initId: string): TransitionBlock[] {
		const fallbackPos = computeStatePositions(stateList, initId);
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
						computeBlockPosition([st.id], tr.targetType, tr.targetId, posMap, idx);
					const {
						id: _trId,
						groupId: _groupId,
						position: _pos,
						enabled: _enabled,
						...rest
					} = clonePlain(tr);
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
										autoRespond: rest.autoRespond !== false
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

	// Sincroniza los bloques conectados hacia states[i].transitions (manteniendo compatibilidad 100% con el bot)
	function syncBlocksToStates(blocks: TransitionBlock[]) {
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
			} = clonePlain(block);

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

		for (let i = 0; i < states.length; i++) {
			states[i].transitions = nextByState.get(states[i].id) ?? [];
		}
	}

	// Hidratar al cambiar de flujo (y asegurar hidratación si states llega después del primer render)
	let lastFlowId = $state<string | null>(null);
	let hasHydratedCurrentFlow = $state(false);
	let appliedInitialStateKey = $state<string | null>(null);
	$effect(() => {
		if (flowId !== lastFlowId) {
			lastFlowId = flowId;
			hasHydratedCurrentFlow = false;
			selectedStateId = null;
			selectedBlockId = null;
			selectedWire = null;
		}
		if (!hasHydratedCurrentFlow) {
			if (states.length > 0) {
				hasHydratedCurrentFlow = true;
				transitionBlocks = hydrateBlocksFromStates(states, initialStateId);
				if (initialSelectedStateId) {
					const targetKey = `${flowId}:${initialSelectedStateId}`;
					if (
						appliedInitialStateKey !== targetKey &&
						states.some((s) => s.id === initialSelectedStateId)
					) {
						appliedInitialStateKey = targetKey;
						selectedStateId = initialSelectedStateId;
					}
				}
			} else {
				transitionBlocks = [];
			}
		}
	});

	function applyAutoLayout(presetOverride?: LayoutPreset) {
		const activePreset = presetOverride ?? layoutPreset;
		layoutPreset = activePreset;
		try {
			localStorage.setItem('giveos-agent-flow-layout', activePreset);
		} catch {}

		const activeDir: LayoutDirection =
			activePreset === 'GRID' ? 'TB' : activePreset === 'COMPACT' ? 'LR' : activePreset;
		const statePosMap = computeStatePositions(states, initialStateId, activePreset);
		states = states.map((s) => ({
			...s,
			position: statePosMap.get(s.id) ?? s.position ?? { x: 80, y: 140 }
		}));

		transitionBlocks = transitionBlocks.map((block, idx) => ({
			...block,
			position: computeBlockPosition(
				block.sourceStateIds,
				block.targetType,
				block.targetId,
				statePosMap,
				idx,
				activeDir
			)
		}));
		syncBlocksToStates(transitionBlocks);
	}

	const fallbackLayout = $derived(computeStatePositions(states, initialStateId, layoutPreset));

	let nodes = $state.raw<Node[]>([]);
	let edges = $state.raw<Edge[]>([]);

	$effect(() => {
		const nextNodes: Node[] = [];
		const nextEdges: Edge[] = [];
		const externalFlowsUsed = new Map<string, { x: number; y: number }>();

		const isHorizontalLayout = layoutDirection === 'LR' || layoutDirection === 'RL';

		// Mapa de handles de salida por estado ordenados según eje perpendicular para evitar cruces
		const outgoingHandlesByState = new Map<string, string[]>();
		for (const st of states) {
			const outBlocks = transitionBlocks
				.filter((b) => b.sourceStateIds.includes(st.id))
				.sort((a, b) => (isHorizontalLayout ? a.position.y - b.position.y : a.position.x - b.position.x));
			outgoingHandlesByState.set(
				st.id,
				outBlocks.map((b) => `out_${b.id}`)
			);
		}

		// 1. Nodos de Estado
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
						? salesProducts
								.filter((p) => st.allowedProductIds.includes(p.id))
								.map((p) => p.name)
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
					onToggleEnabled: () => toggleStateEnabled(stateIdRef),
					onToggleAllowImages: () => toggleStateMedia(stateIdRef, 'allowImages'),
					onToggleAllowAudio: () => toggleStateMedia(stateIdRef, 'allowAudio'),
					onToggleAllowVideo: () => toggleStateMedia(stateIdRef, 'allowVideo'),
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
									label: 'Confirmar borrador',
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

		// 2. Nodo de Inicio -> Estado inicial
		const initState = states.find((s) => s.id === initialStateId) ?? states[0];
		if (initState) {
			const initPos = initState.position ?? fallbackLayout.get(initState.id) ?? { x: 80, y: 140 };
			const startPos =
				layoutDirection === 'LR'
					? { x: initPos.x - 165, y: initPos.y + 65 }
					: layoutDirection === 'RL'
						? { x: initPos.x + 315, y: initPos.y + 65 }
						: layoutDirection === 'BT'
							? { x: initPos.x + 80, y: initPos.y + 225 }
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

		// 3. Bloques de Transición (arrastrables, reutilizables y pueden estar sin conectar)
		for (const block of transitionBlocks) {
			const trNodeId = `${TR_PREFIX}${block.id}`;
			const isSelectedBlock = selectedBlockId === block.id;
			const isHighlightedFromState =
				Boolean(selectedStateId) &&
				!selectedBlockId &&
				block.sourceStateIds.includes(selectedStateId!);
			const isExternal = block.targetType === 'flow' && Boolean(block.targetId);
			const hasTarget =
				(block.targetType === 'state' && states.some((s) => s.id === block.targetId)) ||
				isExternal;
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
					onToggleEnabled: () => toggleBlockEnabled(blockIdRef),
					direction: layoutDirection
				}
			});

			// Aristas: Estados origen -> Bloque de Transición (cada salida usa su propio handle separado)
			for (const srcId of block.sourceStateIds) {
				const srcState = stateById.get(srcId);
				if (!srcState) continue;
				const edgeId = `in__${srcId}__${block.id}`;
				const isThisWireSelected = selectedWire?.edgeId === edgeId;
				const edgeInactive = blockDisabled || !srcState.enabled;
				const activeWire =
					!edgeInactive &&
					(isThisWireSelected ||
						isSelectedBlock ||
						(isHighlightedFromState && selectedStateId === srcId));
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

			// Arista: Bloque de Transición -> Destino (Estado o Flujo externo)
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

		// 4. Nodos de Flujo Externo
		for (const [extFlowId, extPos] of externalFlowsUsed.entries()) {
			const matchedFlow = otherFlows.find((f) => f.id === extFlowId);
			nextNodes.push({
				id: `${EXT_PREFIX}${extFlowId}`,
				type: 'externalFlowNode',
				position: extPos,
				draggable: true,
				data: {
					flowName: matchedFlow?.name ?? 'Flujo externo',
					direction: layoutDirection
				}
			});
		}

		nodes = nextNodes;
		edges = nextEdges;
	});

	const selectedStateIndex = $derived(
		selectedStateId ? states.findIndex((s) => s.id === selectedStateId) : -1
	);
	const selectedState = $derived(selectedStateIndex >= 0 ? states[selectedStateIndex] : null);

	const selectedBlockIndex = $derived(
		selectedBlockId ? transitionBlocks.findIndex((b) => b.id === selectedBlockId) : -1
	);
	const selectedBlock = $derived(selectedBlockIndex >= 0 ? transitionBlocks[selectedBlockIndex] : null);

	const isInspectorOpen = $derived(
		Boolean(selectedState) || Boolean(selectedBlock) || Boolean(selectedWire)
	);

	function closeInspector() {
		selectedStateId = null;
		selectedBlockId = null;
		selectedWire = null;
	}

	function disconnectSelectedWire() {
		if (!selectedWire) return;
		const { kind, blockId, sourceStateId } = selectedWire;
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
		applyActivationResult(cascaded.states, cascaded.blocks);
		selectedWire = null;
	}

	function handleCreateStateClick() {
		const newId = onAddState();
		const createdId =
			typeof newId === 'string' && newId ? newId : (states[states.length - 1]?.id ?? null);
		// Un estado recién creado sin conectar nace desactivado (gris, sin error rojo) hasta conectarlo
		if (createdId && createdId !== initialStateId) {
			const idx = states.findIndex((s) => s.id === createdId);
			if (idx >= 0) {
				states[idx].enabled = false;
			}
		}
		selectedBlockId = null;
		selectedStateId = createdId;
	}

	function handleCreateUnconnectedTransition(preferredSourceId?: string) {
		const id = `tr_${Date.now().toString(36)}_${transitionBlocks.length}`;
		const baseState = preferredSourceId
			? states.find((s) => s.id === preferredSourceId)
			: selectedStateId
				? states.find((s) => s.id === selectedStateId)
				: states[states.length - 1];
		const basePos = baseState?.position ?? { x: 80, y: 140 };
		const offsetIdx = transitionBlocks.filter((b) => b.sourceStateIds.length === 0 || !b.targetId).length;

		const newBlock: TransitionBlock = {
			id,
			when: '',
			// Una transición sin origen/destino nace desactivada hasta completarse
			enabled: false,
			sourceStateIds: preferredSourceId ? [preferredSourceId] : [],
			targetType: null,
			targetId: '',
			position: {
				x: Math.round(basePos.x + 320),
				y: Math.round(basePos.y + 40 + offsetIdx * 110)
			}
		};

		transitionBlocks = [...transitionBlocks, newBlock];
		selectedStateId = null;
		selectedBlockId = id;
	}

	function handleInsertRecipe(recipeId: FlowRecipeId) {
		showRecipesMenu = false;
		const anchorState =
			(selectedStateId ? states.find((s) => s.id === selectedStateId) : null) ??
			states.find((s) => s.id === initialStateId) ??
			states[states.length - 1] ??
			null;
		const firstEnabledTopic =
			notificationTopics.find((t) => t.enabled)?.id ?? notificationTopics[0]?.id ?? 'human_attention';
		const basePos = anchorState?.position ?? { x: 80, y: 140 };
		const built = buildFlowRecipe(recipeId, {
			existingStateIds: states.map((s) => s.id),
			existingBlockIds: transitionBlocks.map((b) => b.id),
			sourceStateId: anchorState?.id ?? null,
			sourceEnabled: anchorState?.enabled === true,
			returnTargetStateId: initialStateId || anchorState?.id || null,
			topicId: firstEnabledTopic,
			basePosition: basePos
		});
		states = [...states, ...built.states];
		transitionBlocks = [...transitionBlocks, ...built.blocks];
		syncBlocksToStates(transitionBlocks);
		selectedBlockId = null;
		selectedStateId = built.states[0]?.id ?? null;
	}

	function deleteTransitionBlock(blockId: string) {
		const remaining = transitionBlocks.filter((b) => b.id !== blockId);
		const cascaded = cascadeDisableUnreachable(states, remaining, initialStateId);
		applyActivationResult(cascaded.states, cascaded.blocks);
		if (selectedBlockId === blockId) {
			selectedBlockId = null;
		}
	}

	function updateBlockField(blockId: string, updater: (b: TransitionBlock) => TransitionBlock) {
		transitionBlocks = transitionBlocks.map((b) => (b.id === blockId ? updater(b) : b));
		syncBlocksToStates(transitionBlocks);
	}

	function toggleBlockSource(blockId: string, stateId: string) {
		updateBlockField(blockId, (b) => {
			const exists = b.sourceStateIds.includes(stateId);
			return {
				...b,
				sourceStateIds: exists
					? b.sourceStateIds.filter((s) => s !== stateId)
					: [...b.sourceStateIds, stateId]
			};
		});
	}

	function setBlockTargetEncoded(blockId: string, encoded: string) {
		if (!encoded) {
			updateBlockField(blockId, (b) => ({ ...b, targetType: null, targetId: '' }));
			return;
		}
		const sep = encoded.indexOf(':');
		if (sep <= 0) return;
		const targetType: 'state' | 'flow' = encoded.slice(0, sep) === 'flow' ? 'flow' : 'state';
		const targetId = encoded.slice(sep + 1);
		updateBlockField(blockId, (b) => ({ ...b, targetType, targetId }));
	}

	function encodeTarget(targetType: 'state' | 'flow' | null, targetId: string): string {
		if (!targetType || !targetId) return '';
		return `${targetType}:${targetId}`;
	}

	function handleNodeDragStop({ targetNode }: { targetNode: Node | null }) {
		if (!targetNode || targetNode.id === START_NODE_ID || targetNode.id.startsWith(EXT_PREFIX)) {
			return;
		}
		const pos = {
			x: Math.round(targetNode.position.x),
			y: Math.round(targetNode.position.y)
		};

		if (targetNode.id.startsWith(TR_PREFIX)) {
			const blockId = targetNode.id.slice(TR_PREFIX.length);
			updateBlockField(blockId, (b) => ({ ...b, position: pos }));
			return;
		}

		const idx = states.findIndex((s) => s.id === targetNode.id);
		if (idx >= 0) {
			states[idx].position = pos;
		}
	}

	function handleNodeClick({ node }: { node: Node }) {
		selectedWire = null;
		if (node.id === START_NODE_ID) {
			const initState = states.find((s) => s.id === initialStateId) ?? states[0];
			if (initState) {
				selectedBlockId = null;
				selectedStateId = initState.id;
			}
			return;
		}
		if (node.id.startsWith(TR_PREFIX)) {
			selectedStateId = null;
			selectedBlockId = node.id.slice(TR_PREFIX.length);
			return;
		}
		if (node.id.startsWith(EXT_PREFIX)) {
			const extFlowId = node.id.slice(EXT_PREFIX.length);
			const matched = transitionBlocks.find(
				(b) => b.targetType === 'flow' && b.targetId === extFlowId
			);
			if (matched) {
				selectedStateId = null;
				selectedBlockId = matched.id;
			}
			return;
		}
		selectedBlockId = null;
		selectedStateId = node.id;
	}

	function handleEdgeClick({ edge }: { edge: Edge }) {
		const blockId = typeof edge.data?.blockId === 'string' ? edge.data.blockId : null;
		const kind = edge.data?.kind === 'in' || edge.data?.kind === 'out' ? edge.data.kind : null;
		if (!blockId || !kind) return;
		selectedStateId = null;
		selectedBlockId = null;
		selectedWire = {
			edgeId: edge.id,
			kind,
			blockId,
			sourceStateId: typeof edge.data?.sourceStateId === 'string' ? edge.data.sourceStateId : undefined
		};
	}

	function handleConnect(connection: Connection) {
		if (!connection.source || !connection.target) return;
		if (connection.source === START_NODE_ID || connection.source.startsWith(EXT_PREFIX)) return;

		const sourceIsTr = connection.source.startsWith(TR_PREFIX);
		const targetIsTr = connection.target.startsWith(TR_PREFIX);
		const targetIsExt = connection.target.startsWith(EXT_PREFIX);

		// Caso 1: Estado -> Bloque de Transición (soporta compartir 1 transición entre varios estados)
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
				applyActivationResult(res.states, res.blocks);
			} else {
				transitionBlocks = updated;
				syncBlocksToStates(updated);
			}
			selectedStateId = null;
			selectedBlockId = blockId;
			return;
		}

		// Caso 2: Bloque de Transición -> Estado destino (o Flujo externo)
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
				applyActivationResult(res.states, res.blocks);
			} else if (hasActiveSrc && blockAfter?.enabled && targetType === 'state') {
				const targetIdx = states.findIndex((s) => s.id === targetId);
				if (targetIdx >= 0 && !states[targetIdx].enabled) {
					states[targetIdx].enabled = true;
				}
				transitionBlocks = updated;
				syncBlocksToStates(updated);
			} else {
				transitionBlocks = updated;
				syncBlocksToStates(updated);
			}
			selectedStateId = null;
			selectedBlockId = blockId;
			return;
		}

		// Caso 3: Estado A -> Estado B directo: crea automáticamente un bloque de Transición en el medio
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
				transitionBlocks.length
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
			const nextBlocks = [...transitionBlocks, newBlock];
			if (srcEnabled && targetType === 'state') {
				const targetIdx = states.findIndex((s) => s.id === targetId);
				if (targetIdx >= 0 && !states[targetIdx].enabled) {
					states[targetIdx].enabled = true;
				}
			}
			transitionBlocks = nextBlocks;
			syncBlocksToStates(nextBlocks);
			selectedStateId = null;
			selectedBlockId = newId;
		}
	}

	function handleRemoveStateAndCleanup(stateId: string) {
		onRemoveState(stateId);
		transitionBlocks = transitionBlocks.map((b) => ({
			...b,
			sourceStateIds: b.sourceStateIds.filter((sid) => sid !== stateId),
			...(b.targetType === 'state' && b.targetId === stateId
				? { targetType: null, targetId: '' }
				: {})
		}));
		syncBlocksToStates(transitionBlocks);
		closeInspector();
	}

	function toggleStateTool(stateIdx: number, toolId: AgentFlowToolId) {
		const target = states[stateIdx];
		if (!target) return;
		const exists = target.allowedTools.includes(toolId);
		target.allowedTools = exists
			? target.allowedTools.filter((t) => t !== toolId)
			: [...target.allowedTools, toolId];
	}

	function toggleStateProduct(stateIdx: number, productId: string) {
		const target = states[stateIdx];
		if (!target) return;
		const exists = target.allowedProductIds.includes(productId);
		target.allowedProductIds = exists
			? target.allowedProductIds.filter((p) => p !== productId)
			: [...target.allowedProductIds, productId];
	}
</script>

<!-- Canvas Full-Width + Controles e Inspector Flotantes -->
<div class="agent-flow-canvas-wrap relative flex-1 min-h-[380px] h-full w-full overflow-hidden rounded-2xl border border-border bg-muted/30 shadow-xs">
	<!-- Toolbar flotante sobre el canvas -->
	<div class="absolute top-3 left-3 z-20 flex flex-wrap items-center gap-1.5 rounded-xl border border-border bg-card/95 backdrop-blur-md px-2 py-1.5 shadow-md">
		<div class="inline-flex items-center rounded-lg border border-border bg-background p-0.5 gap-0.5">
			<select
				aria-label="Tipo de ordenamiento"
				value={layoutPreset}
				onchange={(e) => applyAutoLayout(e.currentTarget.value as LayoutPreset)}
				class="h-6 rounded-md bg-transparent px-1.5 text-[11px] font-medium text-foreground focus:outline-none cursor-pointer"
			>
				<option value="TB">Vertical (↓)</option>
				<option value="LR">Horizontal (→)</option>
				<option value="COMPACT">Compacto (→)</option>
				<option value="RL">Invertido (←)</option>
				<option value="BT">Ascendente (↑)</option>
				<option value="GRID">Grilla</option>
			</select>
			<Button
				type="button"
				size="sm"
				variant="ghost"
				class="h-6 gap-1 px-2 text-[11px] cursor-pointer"
				onclick={() => applyAutoLayout()}
				title="Aplicar auto-ordenamiento"
			>
				<LayoutGrid class="size-3" />
				<span>Ordenar</span>
			</Button>
		</div>
		<Button
			type="button"
			size="sm"
			variant="outline"
			class="h-7 gap-1 px-2.5 text-[11px] bg-background cursor-pointer"
			onclick={() => handleCreateUnconnectedTransition()}
		>
			<GitBranch class="size-3" />
			<span>Transición</span>
		</Button>
		<Button
			type="button"
			size="sm"
			variant="secondary"
			class="h-7 gap-1 px-2.5 text-[11px] cursor-pointer"
			onclick={handleCreateStateClick}
		>
			<Plus class="size-3" />
			<span>Estado</span>
		</Button>

		<div class="relative">
			<Button
				type="button"
				size="sm"
				variant="outline"
				class="h-7 gap-1 px-2.5 text-[11px] bg-background cursor-pointer"
				onclick={() => (showRecipesMenu = !showRecipesMenu)}
				aria-expanded={showRecipesMenu}
			>
				<Sparkles class="size-3 text-primary" />
				<span>Recetas</span>
			</Button>
			{#if showRecipesMenu}
				<div class="absolute left-0 mt-1.5 w-72 max-w-[calc(100vw-2.5rem)] rounded-xl border border-border bg-card/98 p-1.5 shadow-xl backdrop-blur-md z-30 space-y-1">
					<p class="px-2 pt-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
						Insertar bloque prearmado
					</p>
					{#each FLOW_RECIPES as recipe (recipe.id)}
						<button
							type="button"
							onclick={() => handleInsertRecipe(recipe.id)}
							class="w-full rounded-lg px-2.5 py-2 text-left hover:bg-muted transition-colors cursor-pointer space-y-0.5"
						>
							<div class="text-[11px] font-semibold text-foreground">{recipe.label}</div>
							<div class="text-[10px] text-muted-foreground leading-snug">{recipe.description}</div>
						</button>
					{/each}
				</div>
			{/if}
		</div>

		<FlowCoherencePopover
			bind:open={showCoherencePanel}
			summary={graphValidation.summary}
			issues={allLiveIssues}
			errorCount={liveErrorCount}
			warningCount={liveWarningCount}
			onFocusIssue={focusIssue}
		/>
	</div>
		<div class="absolute top-3 right-3 z-10">
			<button
				type="button"
				onclick={() => (showCanvasInfo = !showCanvasInfo)}
				class="flex size-7 items-center justify-center rounded-lg border border-border bg-card/90 text-muted-foreground shadow-sm backdrop-blur-md transition-colors hover:bg-muted hover:text-foreground cursor-pointer"
				title="Información del canvas"
				aria-label="Información del canvas"
				aria-expanded={showCanvasInfo}
			>
				<Info class="size-3.5" />
			</button>
			{#if showCanvasInfo}
				<div
					class="absolute right-0 mt-1.5 w-60 rounded-xl border border-border bg-card/95 p-3 text-xs text-foreground shadow-lg backdrop-blur-md"
				>
					<div class="flex items-start justify-between gap-2">
						<p class="leading-relaxed text-muted-foreground">
							Este canvas visual está hecho con
							<a
								href="https://svelteflow.dev"
								target="_blank"
								rel="noopener noreferrer"
								class="font-semibold text-foreground underline underline-offset-2 hover:text-primary"
							>
								Svelte Flow
							</a>.
						</p>
						<button
							type="button"
							onclick={() => (showCanvasInfo = false)}
							class="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
							aria-label="Cerrar"
						>
							<X class="size-3.5" />
						</button>
					</div>
				</div>
			{/if}
		</div>
		{#if isClient}
			<SvelteFlow
				bind:nodes
				bind:edges
				{nodeTypes}
				proOptions={{ hideAttribution: true }}
				fitView
				fitViewOptions={{ padding: 0.2 }}
				onnodeclick={handleNodeClick}
				onedgeclick={handleEdgeClick}
				onpaneclick={() => {
					showCanvasInfo = false;
					showRecipesMenu = false;
					closeInspector();
				}}
				onnodedragstop={handleNodeDragStop}
				onconnect={handleConnect}
				deleteKey={null}
			>
				<Background />
				<Controls />
			</SvelteFlow>
		{:else}
			<div class="flex h-full items-center justify-center text-xs text-muted-foreground">
				Cargando mapa visual...
			</div>
		{/if}

		{#if isInspectorOpen}
			<aside
				class="absolute top-3 right-3 bottom-3 z-20 w-[360px] max-w-[calc(100%-1.5rem)] flex flex-col overflow-hidden rounded-xl border border-border bg-card/98 backdrop-blur-md shadow-xl"
			>
				{#if selectedWire || selectedBlock}
					{@const wireBlock = selectedWire
						? (transitionBlocks.find((b) => b.id === selectedWire!.blockId) ?? null)
						: null}
					{@const blockToggleCheck = selectedBlock
						? canToggleBlockActivation(selectedBlock.id, states, transitionBlocks, initialStateId)
						: { allowed: true, reason: undefined }}
					<FlowTransitionInspector
						{selectedWire}
						{selectedBlock}
						canToggleBlockEnabled={blockToggleCheck.allowed}
						toggleBlockDisabledReason={blockToggleCheck.reason}
						{wireBlock}
						{states}
						{otherFlows}
						{businessId}
						{notificationTopics}
						{onTopicCreated}
						{definedVariableKeys}
						onClose={closeInspector}
						onDisconnectWire={disconnectSelectedWire}
						onSelectBlockFromWire={(blockId) => {
							selectedBlockId = blockId;
							selectedWire = null;
						}}
						onDeleteBlock={deleteTransitionBlock}
						onToggleBlockEnabled={toggleBlockEnabled}
						onUpdateBlock={updateBlockField}
						onToggleBlockSource={toggleBlockSource}
						onSetBlockTargetEncoded={setBlockTargetEncoded}
					/>
				{:else if selectedState && selectedStateIndex >= 0}
					{@const outgoingBlocks = transitionBlocks.filter((b) =>
						b.sourceStateIds.includes(selectedState.id)
					)}
					{@const stateToggleCheck = canToggleStateActivation(
						selectedState.id,
						states,
						transitionBlocks,
						initialStateId
					)}
					<FlowStateInspector
						{businessId}
						state={selectedState}
						stateIdx={selectedStateIndex}
						{states}
						{initialStateId}
						canToggleEnabled={stateToggleCheck.allowed}
						toggleDisabledReason={stateToggleCheck.reason}
						{outgoingBlocks}
						{otherFlows}
						{salesProducts}
						{notificationTopics}
						{onTopicCreated}
						onSetInitialState={(id) => (initialStateId = id)}
						onRemoveState={handleRemoveStateAndCleanup}
						onClose={closeInspector}
						onToggleEnabled={toggleStateEnabled}
						onToggleTool={toggleStateTool}
						onToggleProduct={toggleStateProduct}
						onCreateTransition={handleCreateUnconnectedTransition}
						onSelectTransitionBlock={(blockId) => {
							selectedStateId = null;
							selectedBlockId = blockId;
						}}
					/>
				{/if}
			</aside>
		{/if}
</div>

<style>
	.agent-flow-canvas-wrap :global(.svelte-flow) {
		--xy-background-color: var(--muted);
		--xy-background-pattern-dots-color: color-mix(in oklab, var(--muted-foreground) 35%, transparent);
		--xy-edge-stroke: color-mix(in oklab, var(--muted-foreground) 65%, transparent);
		--xy-edge-stroke-selected: var(--primary);
		--xy-controls-button-background-color: var(--card);
		--xy-controls-button-background-color-hover: var(--muted);
		--xy-controls-button-color: var(--foreground);
		--xy-controls-button-color-hover: var(--foreground);
		--xy-controls-button-border-color: var(--border);
		--xy-attribution-background-color: transparent;
		background-color: var(--muted);
	}
</style>
