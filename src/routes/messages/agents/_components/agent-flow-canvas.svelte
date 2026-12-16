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
		AGENT_FLOW_TOOLS,
		AGENT_FLOW_TOOL_LABELS,
		type AgentFlowState,
		type AgentFlowToolId,
		type AgentFlowTransition
	} from '#lib/features/ai/domain/agent-flow.entity';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import { Badge } from '#lib/components/ui/badge';
	import Plus from '@lucide/svelte/icons/plus';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import LayoutGrid from '@lucide/svelte/icons/layout-grid';
	import Star from '@lucide/svelte/icons/star';
	import GitBranch from '@lucide/svelte/icons/git-branch';
	import X from '@lucide/svelte/icons/x';
	import Info from '@lucide/svelte/icons/info';
	import FlowStateNode from './flow-state-node.svelte';
	import FlowExternalNode from './flow-external-node.svelte';
	import FlowTransitionNode from './flow-transition-node.svelte';
	import FlowStartNode from './flow-start-node.svelte';

	interface TransitionBlock {
		id: string;
		when: string;
		mode?: 'ai' | 'deterministic';
		matchType?: 'exact' | 'contains' | 'regex';
		patterns?: string[];
		sourceStateIds: string[];
		targetType: 'state' | 'flow' | null;
		targetId: string;
		position: { x: number; y: number };
	}

	interface Props {
		flowId: string;
		states: AgentFlowState[];
		initialStateId: string;
		otherFlows: Array<{ id: string; name: string }>;
		salesProducts: Array<{ id: string; name: string; isActive?: boolean }>;
		onAddState: () => string | void;
		onRemoveState: (stateId: string) => void;
	}

	let {
		flowId,
		states = $bindable(),
		initialStateId = $bindable(),
		otherFlows,
		salesProducts,
		onAddState,
		onRemoveState
	}: Props = $props();

	let productSearch = $state('');
	// Solo productos activos (los archivados/pausados no se ofrecen al bot).
	const activeProducts = $derived(salesProducts.filter((p) => p.isActive !== false));
	const normalizedSearch = $derived(
		productSearch
			.normalize('NFD')
			.replace(/[\u0300-\u036f]/g, '')
			.toLowerCase()
			.trim()
	);
	const filteredProducts = $derived(
		normalizedSearch
			? activeProducts.filter((p) =>
					p.name
						.normalize('NFD')
						.replace(/[\u0300-\u036f]/g, '')
						.toLowerCase()
						.includes(normalizedSearch)
				)
			: activeProducts
	);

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
	let selectedWire = $state<{
		edgeId: string;
		kind: 'in' | 'out';
		blockId: string;
		sourceStateId?: string;
	} | null>(null);
	let transitionBlocks = $state<TransitionBlock[]>([]);
	let layoutPreset = $state<LayoutPreset>('TB');
	let showCanvasInfo = $state(false);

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
					grouped.set(key, {
						id: key,
						when: tr.when,
						sourceStateIds: [st.id],
						targetType: tr.targetType,
						targetId: tr.targetId,
						...(tr.mode === 'deterministic'
							? {
									mode: tr.mode,
									matchType: tr.matchType ?? 'exact',
									patterns: tr.patterns ?? []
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

			const uniqueSources = Array.from(new Set(block.sourceStateIds)).filter((sid) =>
				validStateIds.has(sid)
			);
			for (const srcId of uniqueSources) {
				const list = nextByState.get(srcId);
				if (!list) continue;
				list.push({
					id: `${block.id}_${srcId}`,
					when: block.when,
					targetType: block.targetType,
					targetId: block.targetId,
					...(block.mode === 'deterministic'
						? {
								mode: block.mode,
								matchType: block.matchType ?? 'exact',
								patterns: block.patterns ?? []
							}
						: {}),
					groupId: block.id,
					position: { x: Math.round(block.position.x), y: Math.round(block.position.y) }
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
		for (const st of states) {
			const pos = st.position ?? fallbackLayout.get(st.id) ?? { x: 80, y: 140 };
			const outHandleIds = outgoingHandlesByState.get(st.id) ?? [];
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
					isInitial: initialStateId === st.id,
					catalogMode: st.catalogMode,
					allowedProductCount: st.allowedProductIds.length,
					allowedTools: st.allowedTools,
					transitionsCount: outHandleIds.length,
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

			nextNodes.push({
				id: trNodeId,
				type: 'transitionNode',
				position: { x: block.position.x, y: block.position.y },
				selected: isSelectedBlock,
				data: {
					when: block.when,
					mode: block.mode,
					patterns: block.patterns,
					isExternal,
					highlighted: isHighlightedFromState,
					sourceCount: block.sourceStateIds.filter((sid) => states.some((s) => s.id === sid)).length,
					hasTarget,
					direction: layoutDirection
				}
			});

			// Aristas: Estados origen -> Bloque de Transición (cada salida usa su propio handle separado)
			for (const srcId of block.sourceStateIds) {
				if (!states.some((s) => s.id === srcId)) continue;
				const edgeId = `in__${srcId}__${block.id}`;
				const isThisWireSelected = selectedWire?.edgeId === edgeId;
				const activeWire =
					isThisWireSelected ||
					isSelectedBlock ||
					(isHighlightedFromState && selectedStateId === srcId);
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
					animated: true,
					selected: isThisWireSelected,
					markerEnd: { type: MarkerType.ArrowClosed },
					style: isThisWireSelected
						? 'stroke: var(--destructive); stroke-width: 2.5px;'
						: 'stroke: #f59e0b; stroke-width: 2px;',
					data: { kind: 'out', blockId: block.id }
				});
			} else if (block.targetType === 'state' && states.some((s) => s.id === block.targetId)) {
				const edgeId = `out__${block.id}__${block.targetId}`;
				const isThisWireSelected = selectedWire?.edgeId === edgeId;
				const activeOut = isThisWireSelected || isSelectedBlock || isHighlightedFromState;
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
		if (kind === 'in' && sourceStateId) {
			updateBlockField(blockId, (b) => ({
				...b,
				sourceStateIds: b.sourceStateIds.filter((sid) => sid !== sourceStateId)
			}));
		} else if (kind === 'out') {
			updateBlockField(blockId, (b) => ({
				...b,
				targetType: null,
				targetId: ''
			}));
		}
		selectedWire = null;
	}

	function handleCreateStateClick() {
		const newId = onAddState();
		selectedBlockId = null;
		selectedStateId =
			typeof newId === 'string' && newId ? newId : (states[states.length - 1]?.id ?? null);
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

	function deleteTransitionBlock(blockId: string) {
		transitionBlocks = transitionBlocks.filter((b) => b.id !== blockId);
		syncBlocksToStates(transitionBlocks);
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
			updateBlockField(blockId, (b) => ({
				...b,
				sourceStateIds: b.sourceStateIds.includes(connection.source!)
					? b.sourceStateIds
					: [...b.sourceStateIds, connection.source!]
			}));
			selectedStateId = null;
			selectedBlockId = blockId;
			return;
		}

		// Caso 2: Bloque de Transición -> Estado destino (o Flujo externo)
		if (sourceIsTr && !targetIsTr) {
			const blockId = connection.source.slice(TR_PREFIX.length);
			const targetType: 'state' | 'flow' = targetIsExt ? 'flow' : 'state';
			const targetId = targetIsExt ? connection.target.slice(EXT_PREFIX.length) : connection.target;
			updateBlockField(blockId, (b) => ({ ...b, targetType, targetId }));
			selectedStateId = null;
			selectedBlockId = blockId;
			return;
		}

		// Caso 3: Estado A -> Estado B directo: crea automáticamente un bloque de Transición en el medio
		if (!sourceIsTr && !targetIsTr) {
			const targetType: 'state' | 'flow' = targetIsExt ? 'flow' : 'state';
			const targetId = targetIsExt ? connection.target.slice(EXT_PREFIX.length) : connection.target;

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
				sourceStateIds: [connection.source],
				targetType,
				targetId,
				position: pos
			};
			transitionBlocks = [...transitionBlocks, newBlock];
			syncBlocksToStates(transitionBlocks);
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
				{#if selectedWire}
					{@const wire = selectedWire}
					{@const wireBlock = transitionBlocks.find((b) => b.id === wire.blockId)}
					<div class="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
						<div class="flex items-center gap-2">
							<GitBranch class="size-4 text-destructive" />
							<h4 class="text-sm font-bold text-foreground">Conexión seleccionada</h4>
						</div>
						<Button
							type="button"
							size="icon"
							variant="ghost"
							class="size-7 text-muted-foreground hover:text-foreground cursor-pointer"
							onclick={closeInspector}
						>
							<X class="size-4" />
						</Button>
					</div>

					<div class="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
						<div class="rounded-lg border border-border bg-muted/25 p-3 space-y-2">
							<p class="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
								{wire.kind === 'in' ? 'Entrada a Transición' : 'Salida de Transición'}
							</p>
							<div class="flex items-center gap-2 text-xs font-semibold text-foreground">
								{#if wire.kind === 'in'}
									<span class="truncate">
										{states.find((s) => s.id === wire.sourceStateId)?.name ?? 'Estado'}
									</span>
									<ArrowRight class="size-3.5 shrink-0 text-muted-foreground" />
									<span class="truncate text-primary">Transición</span>
								{:else}
									<span class="truncate text-primary">Transición</span>
									<ArrowRight class="size-3.5 shrink-0 text-muted-foreground" />
									<span class="truncate">
										{#if wireBlock?.targetType === 'flow'}
											Flujo: {otherFlows.find((f) => f.id === wireBlock.targetId)?.name ?? 'Externo'}
										{:else}
											{states.find((s) => s.id === wireBlock?.targetId)?.name ?? 'Destino'}
										{/if}
									</span>
								{/if}
							</div>
							{#if wireBlock?.when}
								<p class="text-[11px] text-muted-foreground italic line-clamp-2">
									"{wireBlock.when}"
								</p>
							{/if}
						</div>

						<p class="text-[11px] text-muted-foreground">
							Desconectar esta línea <strong>no elimina</strong> el bloque de transición; queda suelto en el mapa para reconectarlo cuando quieras.
						</p>
					</div>

					<div class="flex items-center justify-between gap-2 border-t border-border bg-muted/20 px-4 py-3">
						<Button
							type="button"
							size="sm"
							variant="destructive"
							class="h-8 text-xs gap-1.5 cursor-pointer"
							onclick={disconnectSelectedWire}
						>
							<Trash2 class="size-3.5" />
							<span>Desconectar línea</span>
						</Button>
						{#if wireBlock}
							<Button
								type="button"
								size="sm"
								variant="outline"
								class="h-8 text-xs cursor-pointer"
								onclick={() => {
									selectedBlockId = wireBlock.id;
									selectedWire = null;
								}}
							>
								Editar bloque
							</Button>
						{/if}
					</div>
				{:else if selectedBlock}
					{@const block = selectedBlock}
					<div class="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
						<div class="flex items-center gap-2">
							<GitBranch class="size-4 text-primary" />
							<h4 class="text-sm font-bold text-foreground">Bloque de Transición</h4>
						</div>
						<div class="flex items-center gap-1">
							<Button
								type="button"
								size="icon"
								variant="ghost"
								class="size-7 text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer"
								title="Eliminar transición"
								onclick={() => deleteTransitionBlock(block.id)}
							>
								<Trash2 class="size-3.5" />
							</Button>
							<Button
								type="button"
								size="icon"
								variant="ghost"
								class="size-7 text-muted-foreground hover:text-foreground cursor-pointer"
								onclick={closeInspector}
							>
								<X class="size-4" />
							</Button>
						</div>
					</div>

					<div class="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
						<div class="space-y-1.5">
							<Label class="text-xs font-semibold">Tipo de transición</Label>
							<div class="inline-flex w-full rounded-lg border border-border bg-background p-0.5 gap-0.5">
								<button
									type="button"
									onclick={() =>
										updateBlockField(block.id, (b) => ({
											...b,
											mode: 'ai',
											matchType: undefined,
											patterns: undefined
										}))}
									class="flex-1 rounded-md py-1 text-[11px] font-semibold transition-colors cursor-pointer {block.mode !== 'deterministic'
										? 'bg-primary text-primary-foreground'
										: 'text-muted-foreground hover:text-foreground'}"
								>
									IA (lenguaje natural)
								</button>
								<button
									type="button"
									onclick={() =>
										updateBlockField(block.id, (b) => ({
											...b,
											mode: 'deterministic',
											matchType: b.matchType ?? 'exact',
											patterns: b.patterns ?? []
										}))}
									class="flex-1 rounded-md py-1 text-[11px] font-semibold transition-colors cursor-pointer {block.mode === 'deterministic'
										? 'bg-emerald-600 text-white'
										: 'text-muted-foreground hover:text-foreground'}"
								>
									Determinista (regla)
								</button>
							</div>
						</div>

						{#if block.mode === 'deterministic'}
							<div class="space-y-2 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3">
								<div class="space-y-1">
									<Label for="inspector-block-matchtype" class="text-xs font-semibold">Coincidencia</Label>
									<select
										id="inspector-block-matchtype"
										value={block.matchType ?? 'exact'}
										onchange={(e) => {
											const mt = e.currentTarget.value as 'exact' | 'contains' | 'regex';
											updateBlockField(block.id, (b) => ({ ...b, matchType: mt }));
										}}
										class="flex h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
									>
										<option value="exact">Exacta (ej. "1", "menu")</option>
										<option value="contains">Contiene texto</option>
										<option value="regex">Expresión regular (RegEx)</option>
									</select>
								</div>
								<div class="space-y-1">
									<Label for="inspector-block-patterns" class="text-xs font-semibold">
										Patrones (separados por coma o línea)
									</Label>
									<textarea
										id="inspector-block-patterns"
										value={(block.patterns ?? []).join('\n')}
										oninput={(e) => {
											const list = e.currentTarget.value
												.split(/[\n,]/)
												.map((p) => p.trim())
												.filter(Boolean);
											updateBlockField(block.id, (b) => ({ ...b, patterns: list }));
										}}
										rows="3"
										class="flex w-full rounded-md border border-input bg-background px-2.5 py-1.5 font-mono text-[11px]"
										placeholder={'1\ncatalogo\nver productos'}
									></textarea>
								</div>
							</div>
						{/if}

						<div class="space-y-1.5">
							<Label for="inspector-block-when" class="text-xs font-semibold">
								{block.mode === 'deterministic'
									? 'Etiqueta / descripción de la regla'
									: 'Condición para disparar la transición'}
							</Label>
							<textarea
								id="inspector-block-when"
								value={block.when}
								oninput={(e) => {
									const val = e.currentTarget.value;
									updateBlockField(block.id, (b) => ({ ...b, when: val }));
								}}
								rows="3"
								class="flex w-full rounded-md border border-input bg-background px-3 py-2 text-xs shadow-2xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
								placeholder="Ej. Cuando el cliente confirma productos y quiere pasar al pago."
							></textarea>
						</div>

						<div class="space-y-2 rounded-xl border border-border bg-muted/20 p-3">
							<span class="font-semibold text-foreground block">
								Estados de origen ({block.sourceStateIds.length})
							</span>
							<p class="text-[11px] text-muted-foreground">
								Puedes conectar 1 o varios estados a esta transición (también arrastrando en el mapa).
							</p>
							<div class="flex flex-wrap gap-1.5 pt-1">
								{#each states as st (st.id)}
									{@const connected = block.sourceStateIds.includes(st.id)}
									<button
										type="button"
										onclick={() => toggleBlockSource(block.id, st.id)}
										class="rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer {connected
											? 'border-primary bg-primary/10 text-primary font-semibold'
											: 'border-border bg-card text-muted-foreground hover:text-foreground'}"
									>
										{st.name}
									</button>
								{/each}
							</div>
						</div>

						<div class="space-y-1.5">
							<Label for="inspector-block-target" class="text-xs font-semibold">Destino</Label>
							<select
								id="inspector-block-target"
								value={encodeTarget(block.targetType, block.targetId)}
								onchange={(e) => setBlockTargetEncoded(block.id, e.currentTarget.value)}
								class="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-xs shadow-2xs"
							>
								<option value="">Sin destino (sin conectar)</option>
								<optgroup label="Estados de este flujo">
									{#each states as destState (destState.id)}
										<option value={encodeTarget('state', destState.id)}>
											Ir a: {destState.name}
										</option>
									{/each}
								</optgroup>
								{#if otherFlows.length > 0}
									<optgroup label="Saltar a otro flujo">
										{#each otherFlows as otherFlow (otherFlow.id)}
											<option value={encodeTarget('flow', otherFlow.id)}>
												Flujo: {otherFlow.name}
											</option>
										{/each}
									</optgroup>
								{/if}
							</select>
						</div>
					</div>

					<div class="flex items-center justify-between gap-2 border-t border-border bg-muted/20 px-4 py-3">
						<Button
							type="button"
							size="sm"
							variant="ghost"
							class="h-8 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive gap-1 cursor-pointer"
							onclick={() => deleteTransitionBlock(block.id)}
						>
							<Trash2 class="size-3.5" />
							<span>Eliminar bloque</span>
						</Button>
						<Button type="button" size="sm" variant="outline" class="h-8 text-xs cursor-pointer" onclick={closeInspector}>
							Listo
						</Button>
					</div>
				{:else if selectedState && selectedStateIndex >= 0}
					{@const state = selectedState}
					{@const stateIdx = selectedStateIndex}
					{@const outgoingBlocks = transitionBlocks.filter((b) =>
						b.sourceStateIds.includes(state.id)
					)}
					<div class="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
						<div class="flex items-center gap-2 min-w-0">
							<h4 class="text-sm font-bold text-foreground truncate">{state.name || 'Estado'}</h4>
							{#if initialStateId === state.id}
								<Badge variant="outline" class="text-[10px] border-primary/40 bg-primary/10 text-primary shrink-0">
									Inicio
								</Badge>
							{/if}
						</div>
						<div class="flex items-center gap-1 shrink-0">
							{#if initialStateId !== state.id}
								<Button
									type="button"
									size="sm"
									variant="outline"
									class="h-7 px-2 text-[11px] gap-1 cursor-pointer"
									onclick={() => (initialStateId = state.id)}
									title="Marcar como estado inicial"
								>
									<Star class="size-3" />
									<span>Inicio</span>
								</Button>
							{/if}
							{#if states.length > 1}
								<Button
									type="button"
									size="icon"
									variant="ghost"
									class="size-7 text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer"
									onclick={() => handleRemoveStateAndCleanup(state.id)}
									title="Eliminar estado"
								>
									<Trash2 class="size-3.5" />
								</Button>
							{/if}
							<Button
								type="button"
								size="icon"
								variant="ghost"
								class="size-7 text-muted-foreground hover:text-foreground cursor-pointer"
								onclick={closeInspector}
							>
								<X class="size-4" />
							</Button>
						</div>
					</div>

					<div class="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
						<div class="space-y-1">
							<Label class="text-xs font-semibold">Nombre del estado</Label>
							<Input bind:value={state.name} class="h-8 text-xs font-semibold" />
						</div>

						<div class="space-y-1.5">
							<Label class="text-xs font-semibold">Tipo de estado</Label>
							<div class="inline-flex w-full rounded-lg border border-border bg-background p-0.5 gap-0.5">
								<button
									type="button"
									onclick={() => (state.mode = 'ai')}
									class="flex-1 rounded-md py-1 text-[11px] font-semibold transition-colors cursor-pointer {state.mode !== 'static'
										? 'bg-primary text-primary-foreground'
										: 'text-muted-foreground hover:text-foreground'}"
								>
									IA (generativo)
								</button>
								<button
									type="button"
									onclick={() => (state.mode = 'static')}
									class="flex-1 rounded-md py-1 text-[11px] font-semibold transition-colors cursor-pointer {state.mode === 'static'
										? 'bg-emerald-600 text-white'
										: 'text-muted-foreground hover:text-foreground'}"
								>
									Estático (0 tokens)
								</button>
							</div>
						</div>

						{#if state.mode === 'static'}
							<div class="space-y-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3">
								<div class="space-y-1">
									<Label class="text-xs font-semibold">Mensaje fijo</Label>
									<textarea
										bind:value={state.staticMessage}
										rows="4"
										class="flex w-full rounded-md border border-input bg-background px-3 py-2 text-xs shadow-2xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
										placeholder="Ej. ¡Hola! Elegí una opción:\n1. Ver catálogo\n2. Hacer un pedido\n3. Hablar con un humano"
									></textarea>
								</div>
								<div class="space-y-1">
									<Label class="text-xs font-semibold">Mensaje si no coincide ninguna regla (opcional)</Label>
									<textarea
										bind:value={state.fallbackMessage}
										rows="2"
										class="flex w-full rounded-md border border-input bg-background px-3 py-2 text-xs shadow-2xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
										placeholder="Ej. Por favor respondé 1, 2 o 3."
									></textarea>
								</div>
							</div>
						{:else}
						<div class="space-y-1.5">
							<Label class="text-xs font-semibold">Objetivo del estado (instrucción)</Label>
							<textarea
								bind:value={state.objective}
								rows="3"
								class="flex w-full rounded-md border border-input bg-background px-3 py-2 text-xs shadow-2xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
								placeholder="Describe qué debe lograr o preguntar el bot en este paso..."
							></textarea>
						</div>

						<div class="space-y-2 rounded-xl border border-border bg-muted/20 p-3">
							<div class="flex flex-wrap items-center justify-between gap-2">
								<span class="font-semibold text-foreground">Productos disponibles</span>
								<div class="inline-flex rounded-lg border border-border bg-background p-0.5 gap-0.5">
									{#each [
										{ id: 'all', label: 'Todos' },
										{ id: 'selected', label: 'Seleccionados' },
										{ id: 'none', label: 'Ninguno' }
									] as modeOpt (modeOpt.id)}
										<button
											type="button"
											onclick={() => (state.catalogMode = modeOpt.id as any)}
											class="rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors cursor-pointer {state.catalogMode === modeOpt.id
												? 'bg-primary text-primary-foreground'
												: 'text-muted-foreground hover:text-foreground'}"
										>
											{modeOpt.label}
										</button>
									{/each}
								</div>
							</div>

							{#if state.catalogMode === 'selected'}
								{#if activeProducts.length === 0}
									<p class="text-[11px] text-muted-foreground">No hay productos activos.</p>
								{:else}
									<Input
										bind:value={productSearch}
										placeholder="Buscar producto..."
										class="h-7 text-[11px]"
									/>
									{#if normalizedSearch}
										{@const results = filteredProducts.filter(
											(p) => !state.allowedProductIds.includes(p.id)
										)}
										{#if results.length === 0}
											<p class="text-[11px] text-muted-foreground">Sin resultados.</p>
										{:else}
											<div class="max-h-40 overflow-y-auto rounded-md border border-border bg-card p-1 space-y-0.5">
												{#each results.slice(0, 20) as prod (prod.id)}
													<button
														type="button"
														onclick={() => {
															toggleStateProduct(stateIdx, prod.id);
															productSearch = '';
														}}
														class="flex w-full items-center gap-1 rounded px-2 py-1 text-left text-[11px] hover:bg-muted cursor-pointer"
													>
														<Plus class="size-3" />
														{prod.name}
													</button>
												{/each}
											</div>
										{/if}
									{/if}
									{#if state.allowedProductIds.length > 0}
										<div class="flex flex-wrap gap-1 pt-1">
											{#each salesProducts.filter( (p) => state.allowedProductIds.includes(p.id) ) as prod (prod.id)}
												<button
													type="button"
													onclick={() => toggleStateProduct(stateIdx, prod.id)}
													title="Quitar"
													class="inline-flex items-center gap-1 rounded-md border border-primary bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary cursor-pointer {prod.isActive === false
														? 'opacity-60 line-through'
														: ''}"
												>
													{prod.name}
													<X class="size-3" />
												</button>
											{/each}
										</div>
									{:else if !normalizedSearch}
										<p class="text-[11px] text-muted-foreground">
											Buscá un producto para agregarlo.
										</p>
									{/if}
								{/if}
							{/if}
						</div>

						<div class="space-y-2">
							<span class="font-semibold text-foreground block">Herramientas (Tools)</span>
							<div class="flex flex-wrap gap-1.5">
								{#each AGENT_FLOW_TOOLS as toolId (toolId)}
									{@const checked = state.allowedTools.includes(toolId)}
									<button
										type="button"
										onclick={() => toggleStateTool(stateIdx, toolId)}
										class="rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer {checked
											? 'border-secondary bg-secondary/15 text-secondary font-semibold'
											: 'border-border bg-card text-muted-foreground hover:text-foreground'}"
									>
										{AGENT_FLOW_TOOL_LABELS[toolId]}
									</button>
								{/each}
							</div>
						</div>
						{/if}

						<!-- Salidas rápidas -->
						<div class="space-y-2 rounded-xl border border-border bg-muted/15 p-3">
							<div class="flex items-center justify-between gap-2">
								<span class="font-semibold text-foreground">
									Transiciones salientes ({outgoingBlocks.length})
								</span>
								<Button
									type="button"
									size="sm"
									variant="ghost"
									class="h-7 px-2 text-[11px] gap-1 cursor-pointer"
									onclick={() => handleCreateUnconnectedTransition(state.id)}
								>
									<Plus class="size-3" />
									<span>Transición</span>
								</Button>
							</div>

							{#if outgoingBlocks.length === 0}
								<p class="text-[11px] text-muted-foreground">
									Sin salidas. Arrastra desde el punto inferior de este estado hacia un bloque de transición o hacia otro estado.
								</p>
							{:else}
								<div class="flex flex-wrap gap-1.5">
									{#each outgoingBlocks as ob (ob.id)}
										{@const destName =
											ob.targetType === 'flow'
												? `Flujo: ${otherFlows.find((f) => f.id === ob.targetId)?.name ?? 'Externo'}`
												: ob.targetType === 'state'
													? (states.find((s) => s.id === ob.targetId)?.name ?? 'Estado')
													: 'Sin destino'}
										<button
											type="button"
											onclick={() => {
												selectedStateId = null;
												selectedBlockId = ob.id;
											}}
											class="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1 text-[11px] font-medium text-foreground hover:border-primary hover:text-primary transition-colors cursor-pointer"
											title={ob.when}
										>
											<ArrowRight class="size-3 text-muted-foreground shrink-0" />
											<span class="truncate max-w-[230px]">{destName}</span>
										</button>
									{/each}
								</div>
							{/if}
						</div>
					</div>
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
