<script lang="ts">
	import {
		SvelteFlow,
		Background,
		Controls,
		type Connection,
		type Edge,
		type Node,
		type NodeTypes
	} from '@xyflow/svelte';
	import '@xyflow/svelte/dist/style.css';
	import type {
		AgentFlowState,
		AgentFlowToolId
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
	import type { NotificationTopic } from '#lib/features/notifications/domain/notification-topic.entity';
	import { Button } from '#lib/components/ui/button';
	import Bot from '@lucide/svelte/icons/bot';
	import ShoppingCart from '@lucide/svelte/icons/shopping-cart';
	import MessageSquareText from '@lucide/svelte/icons/message-square-text';
	import Hand from '@lucide/svelte/icons/hand';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import X from '@lucide/svelte/icons/x';
	import FlowStateNode from './flow-state-node.svelte';
	import FlowExternalNode from './flow-external-node.svelte';
	import FlowTransitionNode from './flow-transition-node.svelte';
	import FlowStartNode from './flow-start-node.svelte';
	import FlowCanvasToolbar from './flow-canvas-toolbar.svelte';
	import FlowTransitionInspector from './flow-transition-inspector.svelte';
	import FlowStateInspector from './flow-state-inspector.svelte';
	import {
		computeBlockPosition,
		computeNextStepPositions,
		computeStatePositions,
		normalizeLayoutPreset,
		resolveLayoutDirection
	} from './flow-canvas-layout';
	import {
		buildPresetState,
		duplicateFlowState,
		hydrateBlocksFromStates,
		serializeBlocksToStates
	} from './flow-canvas-serializer';
	import {
		EXT_PREFIX,
		START_NODE_ID,
		TR_PREFIX,
		buildCanvasGraph
	} from './flow-canvas-graph-builder';
	import type {
		LayoutPreset,
		SelectedWire,
		StatePresetId,
		TransitionBlock
	} from './flow-canvas.types';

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
		onTestFromState?: (stateId: string) => void;
		onNavigateToFlow?: (flowId: string) => void;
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
		onRemoveState,
		onTestFromState,
		onNavigateToFlow
	}: Props = $props();

	interface CanvasSnapshot {
		states: AgentFlowState[];
		initialStateId: string;
		transitionBlocks: TransitionBlock[];
	}

	const MAX_HISTORY = 30;

	const activeProducts = $derived(salesProducts.filter((p) => p.isActive !== false));

	const nodeTypes: NodeTypes = {
		startNode: FlowStartNode,
		stateNode: FlowStateNode,
		transitionNode: FlowTransitionNode,
		externalFlowNode: FlowExternalNode
	};

	let selectedStateId = $state<string | null>(null);
	let selectedBlockId = $state<string | null>(null);
	let selectedWire = $state<SelectedWire | null>(null);
	let transitionBlocks = $state<TransitionBlock[]>([]);
	let layoutPreset = $state<LayoutPreset>('TB');
	let showCoherencePanel = $state(false);
	let showRecipesMenu = $state(false);
	let quickAddSourceStateId = $state<string | null>(null);

	let historyPast = $state<CanvasSnapshot[]>([]);
	let historyFuture = $state<CanvasSnapshot[]>([]);

	function captureSnapshot(): CanvasSnapshot {
		return {
			states: structuredClone($state.snapshot(states)),
			initialStateId,
			transitionBlocks: structuredClone($state.snapshot(transitionBlocks))
		};
	}

	function pushHistory() {
		historyPast = [...historyPast.slice(-(MAX_HISTORY - 1)), captureSnapshot()];
		historyFuture = [];
	}

	function restoreSnapshot(snap: CanvasSnapshot) {
		states = structuredClone(snap.states);
		initialStateId = snap.initialStateId;
		transitionBlocks = structuredClone(snap.transitionBlocks);
		if (selectedStateId && !states.some((s) => s.id === selectedStateId)) {
			selectedStateId = null;
		}
		if (selectedBlockId && !transitionBlocks.some((b) => b.id === selectedBlockId)) {
			selectedBlockId = null;
		}
		selectedWire = null;
		quickAddSourceStateId = null;
	}

	function undo() {
		if (historyPast.length === 0) return;
		const previous = historyPast[historyPast.length - 1];
		historyPast = historyPast.slice(0, -1);
		historyFuture = [...historyFuture.slice(-(MAX_HISTORY - 1)), captureSnapshot()];
		restoreSnapshot(previous);
	}

	function redo() {
		if (historyFuture.length === 0) return;
		const next = historyFuture[historyFuture.length - 1];
		historyFuture = historyFuture.slice(0, -1);
		historyPast = [...historyPast.slice(-(MAX_HISTORY - 1)), captureSnapshot()];
		restoreSnapshot(next);
	}

	function handleWindowKeydown(e: KeyboardEvent) {
		const target = e.target as HTMLElement | null;
		const isTyping =
			target &&
			(target.tagName === 'INPUT' ||
				target.tagName === 'TEXTAREA' ||
				target.tagName === 'SELECT' ||
				target.isContentEditable);

		if (e.key === 'Escape') {
			quickAddSourceStateId = null;
			showRecipesMenu = false;
			showCoherencePanel = false;
			if (!isTyping) closeInspector();
			return;
		}

		if (isTyping) return;

		if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
			e.preventDefault();
			if (e.shiftKey) redo();
			else undo();
		} else if (e.ctrlKey && e.key.toLowerCase() === 'y') {
			e.preventDefault();
			redo();
		}
	}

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

	const graphValidation = $derived(
		validateFlowGraph(states, initialStateId, {
			activeProductIds: new Set(activeProducts.map((p) => p.id)),
			otherFlowIds: new Set(otherFlows.map((f) => f.id)),
			notificationTopics
		})
	);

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

	const layoutDirection = $derived(resolveLayoutDirection(layoutPreset));
	const fallbackLayout = $derived(computeStatePositions(states, initialStateId, layoutPreset));

	let isClient = $state(false);
	$effect(() => {
		isClient = true;
		try {
			layoutPreset = normalizeLayoutPreset(localStorage.getItem('giveos-agent-flow-layout'));
		} catch {}
	});

	function syncBlocksToStates(blocks: TransitionBlock[]) {
		const plainStates = structuredClone($state.snapshot(states));
		const serialized = serializeBlocksToStates(plainStates, $state.snapshot(blocks));
		for (let i = 0; i < states.length; i++) {
			states[i].transitions = serialized[i]?.transitions ?? [];
		}
	}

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
		pushHistory();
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
		pushHistory();
		applyActivationResult(res.states, res.blocks);
	}

	function focusIssue(issue: FlowGraphIssue) {
		selectedWire = null;
		quickAddSourceStateId = null;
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
			quickAddSourceStateId = null;
			historyPast = [];
			historyFuture = [];
		}
		if (!hasHydratedCurrentFlow) {
			if (states.length > 0) {
				hasHydratedCurrentFlow = true;
				transitionBlocks = hydrateBlocksFromStates(
					structuredClone($state.snapshot(states)),
					initialStateId,
					layoutPreset
				);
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

	let nodes = $state.raw<Node[]>([]);
	let edges = $state.raw<Edge[]>([]);

	$effect(() => {
		const built = buildCanvasGraph({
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
			onToggleStateEnabled: toggleStateEnabled,
			onToggleStateMedia: toggleStateMedia,
			onQuickAddFromState: (stateId) => {
				showRecipesMenu = false;
				quickAddSourceStateId = quickAddSourceStateId === stateId ? null : stateId;
			},
			onToggleBlockEnabled: toggleBlockEnabled,
			onOpenExternalFlow: onNavigateToFlow
		});
		nodes = built.nodes;
		edges = built.edges;
	});

	function applyAutoLayout(presetOverride?: LayoutPreset) {
		pushHistory();
		const activePreset = presetOverride ?? layoutPreset;
		layoutPreset = activePreset;
		try {
			localStorage.setItem('giveos-agent-flow-layout', activePreset);
		} catch {}
		const activeDir = resolveLayoutDirection(activePreset);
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
	const quickAddSourceState = $derived(
		quickAddSourceStateId ? (states.find((s) => s.id === quickAddSourceStateId) ?? null) : null
	);

	function closeInspector() {
		selectedStateId = null;
		selectedBlockId = null;
		selectedWire = null;
	}

	function disconnectSelectedWire() {
		if (!selectedWire) return;
		pushHistory();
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
		pushHistory();
		const newId = onAddState();
		const createdId =
			typeof newId === 'string' && newId ? newId : (states[states.length - 1]?.id ?? null);
		if (createdId && createdId !== initialStateId) {
			const idx = states.findIndex((s) => s.id === createdId);
			if (idx >= 0) states[idx].enabled = false;
		}
		selectedBlockId = null;
		selectedWire = null;
		selectedStateId = createdId;
	}

	function handleQuickAddPreset(preset: StatePresetId) {
		const source = quickAddSourceState;
		if (!source) return;
		pushHistory();
		const srcPos = source.position ?? fallbackLayout.get(source.id) ?? { x: 80, y: 140 };
		const siblingIndex = transitionBlocks.filter((b) => b.sourceStateIds.includes(source.id)).length;
		const { blockPos, statePos } = computeNextStepPositions(srcPos, layoutDirection, siblingIndex);
		const newState = buildPresetState(preset, states.length + 1, statePos, source.enabled === true);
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
		states = [...states, newState];
		const nextBlocks = [...transitionBlocks, newBlock];
		transitionBlocks = nextBlocks;
		syncBlocksToStates(nextBlocks);
		quickAddSourceStateId = null;
		selectedBlockId = null;
		selectedWire = null;
		selectedStateId = newState.id;
	}

	function handleQuickAddManualTransition() {
		const source = quickAddSourceState;
		if (!source) return;
		quickAddSourceStateId = null;
		handleCreateUnconnectedTransition(source.id, 'manual');
	}

	function handleDuplicateState(stateId: string) {
		const source = states.find((s) => s.id === stateId);
		if (!source) return;
		pushHistory();
		const dup = duplicateFlowState(structuredClone($state.snapshot(source)), states);
		states = [...states, dup];
		selectedBlockId = null;
		selectedWire = null;
		selectedStateId = dup.id;
	}

	function handleCreateUnconnectedTransition(preferredSourceId?: string, mode?: 'manual') {
		pushHistory();
		const id = `tr_${Date.now().toString(36)}_${transitionBlocks.length}`;
		const baseState = preferredSourceId
			? states.find((s) => s.id === preferredSourceId)
			: selectedStateId
				? states.find((s) => s.id === selectedStateId)
				: states[states.length - 1];
		const basePos = baseState?.position ?? { x: 80, y: 140 };
		const offsetIdx = transitionBlocks.filter(
			(b) => b.sourceStateIds.length === 0 || !b.targetId
		).length;

		const newBlock: TransitionBlock = {
			id,
			when: mode === 'manual' ? 'Acción manual del operador' : '',
			enabled: false,
			...(mode === 'manual' ? { mode: 'manual', buttonLabel: 'Continuar', autoRespond: false } : {}),
			sourceStateIds: preferredSourceId ? [preferredSourceId] : [],
			targetType: null,
			targetId: '',
			position: {
				x: Math.round(basePos.x + 300),
				y: Math.round(basePos.y + 40 + offsetIdx * 110)
			}
		};

		transitionBlocks = [...transitionBlocks, newBlock];
		selectedStateId = null;
		selectedWire = null;
		selectedBlockId = id;
	}

	function handleInsertRecipe(recipeId: FlowRecipeId, explicitSourceId?: string | null) {
		pushHistory();
		showRecipesMenu = false;
		quickAddSourceStateId = null;
		const sourceId = explicitSourceId ?? selectedStateId;
		const anchorState =
			(sourceId ? states.find((s) => s.id === sourceId) : null) ??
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
		selectedWire = null;
		selectedStateId = built.states[0]?.id ?? null;
	}

	function deleteTransitionBlock(blockId: string) {
		pushHistory();
		const remaining = transitionBlocks.filter((b) => b.id !== blockId);
		const cascaded = cascadeDisableUnreachable(states, remaining, initialStateId);
		applyActivationResult(cascaded.states, cascaded.blocks);
		if (selectedBlockId === blockId) selectedBlockId = null;
	}

	function updateBlockField(blockId: string, updater: (b: TransitionBlock) => TransitionBlock) {
		transitionBlocks = transitionBlocks.map((b) => (b.id === blockId ? updater(b) : b));
		syncBlocksToStates(transitionBlocks);
	}

	function toggleBlockSource(blockId: string, stateId: string) {
		pushHistory();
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
		pushHistory();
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

	function handleNodeDragStop({ targetNode }: { targetNode: Node | null }) {
		if (!targetNode || targetNode.id === START_NODE_ID || targetNode.id.startsWith(EXT_PREFIX)) {
			return;
		}
		const pos = { x: Math.round(targetNode.position.x), y: Math.round(targetNode.position.y) };

		if (targetNode.id.startsWith(TR_PREFIX)) {
			const blockId = targetNode.id.slice(TR_PREFIX.length);
			const prev = transitionBlocks.find((b) => b.id === blockId)?.position;
			if (prev && prev.x === pos.x && prev.y === pos.y) return;
			pushHistory();
			updateBlockField(blockId, (b) => ({ ...b, position: pos }));
			return;
		}

		const idx = states.findIndex((s) => s.id === targetNode.id);
		if (idx >= 0) {
			const prev = states[idx].position;
			if (prev && prev.x === pos.x && prev.y === pos.y) return;
			pushHistory();
			states[idx].position = pos;
		}
	}

	function handleNodeClick({ node }: { node: Node }) {
		selectedWire = null;
		quickAddSourceStateId = null;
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
		quickAddSourceStateId = null;
		selectedStateId = null;
		selectedBlockId = null;
		selectedWire = {
			edgeId: edge.id,
			kind,
			blockId,
			sourceStateId:
				typeof edge.data?.sourceStateId === 'string' ? edge.data.sourceStateId : undefined
		};
	}

	function handleConnect(connection: Connection) {
		if (!connection.source || !connection.target) return;
		if (connection.source === START_NODE_ID || connection.source.startsWith(EXT_PREFIX)) return;

		pushHistory();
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
				applyActivationResult(res.states, res.blocks);
			} else {
				transitionBlocks = updated;
				syncBlocksToStates(updated);
			}
			selectedStateId = null;
			selectedBlockId = blockId;
			return;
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
				applyActivationResult(res.states, res.blocks);
			} else {
				if (hasActiveSrc && blockAfter?.enabled && targetType === 'state') {
					const targetIdx = states.findIndex((s) => s.id === targetId);
					if (targetIdx >= 0 && !states[targetIdx].enabled) states[targetIdx].enabled = true;
				}
				transitionBlocks = updated;
				syncBlocksToStates(updated);
			}
			selectedStateId = null;
			selectedBlockId = blockId;
			return;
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
			if (srcEnabled && targetType === 'state') {
				const targetIdx = states.findIndex((s) => s.id === targetId);
				if (targetIdx >= 0 && !states[targetIdx].enabled) states[targetIdx].enabled = true;
			}
			const nextBlocks = [...transitionBlocks, newBlock];
			transitionBlocks = nextBlocks;
			syncBlocksToStates(nextBlocks);
			selectedStateId = null;
			selectedBlockId = newId;
		}
	}

	function handleRemoveStateAndCleanup(stateId: string) {
		pushHistory();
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

<svelte:window onkeydown={handleWindowKeydown} />

<div class="agent-flow-canvas-wrap relative flex-1 min-h-[380px] h-full w-full overflow-hidden rounded-2xl border border-border bg-muted/30 shadow-xs">
	<FlowCanvasToolbar
		{layoutPreset}
		bind:showRecipesMenu
		bind:showCoherencePanel
		canUndo={historyPast.length > 0}
		canRedo={historyFuture.length > 0}
		summary={graphValidation.summary}
		issues={allLiveIssues}
		errorCount={liveErrorCount}
		warningCount={liveWarningCount}
		onApplyLayout={applyAutoLayout}
		onCreateState={handleCreateStateClick}
		onInsertRecipe={(recipeId) => handleInsertRecipe(recipeId)}
		onUndo={undo}
		onRedo={redo}
		onFocusIssue={focusIssue}
	/>

	{#if quickAddSourceState}
		<div class="absolute top-16 left-3 z-30 w-80 max-w-[calc(100%-1.5rem)] rounded-xl border border-border bg-card/98 p-2.5 shadow-2xl backdrop-blur-md space-y-2">
			<div class="flex items-center justify-between gap-2 px-1">
				<div class="min-w-0">
					<p class="text-[10px] font-semibold uppercase tracking-wider text-primary">
						Siguiente paso conectado
					</p>
					<p class="truncate text-xs font-bold text-foreground">
						Desde "{quickAddSourceState.name}"
					</p>
				</div>
				<Button
					type="button"
					size="icon"
					variant="ghost"
					class="size-6 shrink-0 cursor-pointer"
					onclick={() => (quickAddSourceStateId = null)}
					aria-label="Cerrar menú rápido"
				>
					<X class="size-3.5" />
				</Button>
			</div>

			<div class="space-y-1">
				<button
					type="button"
					onclick={() => handleQuickAddPreset('ai_chat')}
					class="flex w-full items-center gap-2.5 rounded-lg border border-transparent px-2 py-1.5 text-left hover:border-border hover:bg-muted transition-colors cursor-pointer"
				>
					<Bot class="size-4 shrink-0 text-primary" />
					<div class="min-w-0">
						<div class="text-xs font-semibold text-foreground">Estado IA (conversación)</div>
						<div class="text-[10px] text-muted-foreground">Paso libre con catálogo y preguntas</div>
					</div>
				</button>
				<button
					type="button"
					onclick={() => handleQuickAddPreset('ai_order')}
					class="flex w-full items-center gap-2.5 rounded-lg border border-transparent px-2 py-1.5 text-left hover:border-border hover:bg-muted transition-colors cursor-pointer"
				>
					<ShoppingCart class="size-4 shrink-0 text-primary" />
					<div class="min-w-0">
						<div class="text-xs font-semibold text-foreground">Tomar pedido IA</div>
						<div class="text-[10px] text-muted-foreground">Con borrador y datos de cliente activos</div>
					</div>
				</button>
				<button
					type="button"
					onclick={() => handleQuickAddPreset('static_message')}
					class="flex w-full items-center gap-2.5 rounded-lg border border-transparent px-2 py-1.5 text-left hover:border-border hover:bg-muted transition-colors cursor-pointer"
				>
					<MessageSquareText class="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
					<div class="min-w-0">
						<div class="text-xs font-semibold text-foreground">Mensaje fijo (0 tokens)</div>
						<div class="text-[10px] text-muted-foreground">Respuesta exacta sin gastar IA</div>
					</div>
				</button>
				<button
					type="button"
					onclick={handleQuickAddManualTransition}
					class="flex w-full items-center gap-2.5 rounded-lg border border-transparent px-2 py-1.5 text-left hover:border-border hover:bg-muted transition-colors cursor-pointer"
				>
					<Hand class="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
					<div class="min-w-0">
						<div class="text-xs font-semibold text-foreground">Transición manual (botón)</div>
						<div class="text-[10px] text-muted-foreground">Avance disparado por el operador</div>
					</div>
				</button>
			</div>

			<div class="border-t border-border/60 pt-2 space-y-1">
				<p class="flex items-center gap-1 px-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
					<Sparkles class="size-3 text-primary" />
					<span>Recetas rápidas</span>
				</p>
				<div class="max-h-44 overflow-y-auto space-y-0.5">
					{#each FLOW_RECIPES as recipe (recipe.id)}
						<button
							type="button"
							onclick={() => handleInsertRecipe(recipe.id, quickAddSourceStateId)}
							class="w-full rounded-lg px-2 py-1.5 text-left hover:bg-muted transition-colors cursor-pointer"
						>
							<div class="text-[11px] font-semibold text-foreground">{recipe.label}</div>
							<div class="text-[10px] text-muted-foreground line-clamp-1">{recipe.description}</div>
						</button>
					{/each}
				</div>
			</div>
		</div>
	{/if}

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
				showRecipesMenu = false;
				quickAddSourceStateId = null;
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
					onSetInitialState={(id) => {
						pushHistory();
						initialStateId = id;
					}}
					onRemoveState={handleRemoveStateAndCleanup}
					onDuplicateState={handleDuplicateState}
					onTestFromState={onTestFromState}
					onQuickAddNextStep={(id) => {
						showRecipesMenu = false;
						quickAddSourceStateId = id;
					}}
					onClose={closeInspector}
					onToggleEnabled={toggleStateEnabled}
					onToggleTool={toggleStateTool}
					onToggleProduct={toggleStateProduct}
					onCreateTransition={(id) => handleCreateUnconnectedTransition(id)}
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
