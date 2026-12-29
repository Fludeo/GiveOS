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
		AgentFlowStateMode,
		AgentFlowToolId,
		AgentFlowTransitionMode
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
		buildFlowRecipe,
		type FlowRecipeId
	} from '#lib/features/ai/domain/agent-flow-recipes';
	import type { NotificationTopic } from '#lib/features/notifications/domain/notification-topic.entity';
	import FlowStateNode from './flow-state-node.svelte';
	import FlowExternalNode from './flow-external-node.svelte';
	import FlowTransitionNode from './flow-transition-node.svelte';
	import FlowStartNode from './flow-start-node.svelte';
	import FlowCanvasToolbar from './flow-canvas-toolbar.svelte';
	import FlowQuickAddMenu from './flow-quick-add-menu.svelte';
	import FlowTransitionInspector from './flow-transition-inspector.svelte';
	import FlowStateInspector from './flow-state-inspector.svelte';
	import {
		computeBlockPosition,
		computeStatePositions,
		normalizeLayoutPreset,
		resolveLayoutDirection
	} from './flow-canvas-layout';
	import {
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
	import {
		buildLiveCanvasIssues,
		buildQuickAddPresetStep,
		buildTargetStateForTransition,
		buildUnconnectedTransitionBlock,
		disconnectWireFromBlocks,
		extractDefinedVariableKeys,
		resolveCanvasConnection
	} from './flow-canvas-operations';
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

	const definedVariableKeys = $derived(extractDefinedVariableKeys(states));

	const graphValidation = $derived(
		validateFlowGraph(states, initialStateId, {
			activeProductIds: new Set(activeProducts.map((p) => p.id)),
			otherFlowIds: new Set(otherFlows.map((f) => f.id)),
			notificationTopics
		})
	);

	const liveIssues = $derived(
		buildLiveCanvasIssues(graphValidation.issues, transitionBlocks, states)
	);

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
			stateIssueMap: liveIssues.stateIssueMap,
			blockIssueMap: liveIssues.blockIssueMap,
			onToggleStateEnabled: toggleStateEnabled,
			onToggleStateMedia: toggleStateMedia,
			onQuickAddFromState: (stateId) => {
				showRecipesMenu = false;
				quickAddSourceStateId = quickAddSourceStateId === stateId ? null : stateId;
			},
			onCreateTransitionFromState: (stateId, mode) => handleCreateUnconnectedTransition(stateId, mode),
			onCreateTargetStateFromBlock: handleCreateTargetStateFromBlock,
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
		const res = disconnectWireFromBlocks(selectedWire, states, transitionBlocks, initialStateId);
		applyActivationResult(res.states, res.blocks);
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
		const { newState, newBlock } = buildQuickAddPresetStep({
			preset,
			source,
			statesCount: states.length,
			transitionBlocks,
			fallbackLayout,
			layoutDirection
		});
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

	function handleCreateUnconnectedTransition(preferredSourceId?: string, mode?: AgentFlowTransitionMode) {
		pushHistory();
		const newBlock = buildUnconnectedTransitionBlock({
			states,
			transitionBlocks,
			preferredSourceId,
			selectedStateId,
			mode,
			layoutDirection
		});
		transitionBlocks = [...transitionBlocks, newBlock];
		selectedStateId = null;
		selectedWire = null;
		selectedBlockId = newBlock.id;
	}

	function handleCreateTargetStateFromBlock(blockId: string, mode: AgentFlowStateMode) {
		const block = transitionBlocks.find((b) => b.id === blockId);
		if (!block) return;
		pushHistory();
		const { newState, updatedBlock } = buildTargetStateForTransition({
			block,
			mode,
			states,
			layoutDirection
		});
		states = [...states, newState];
		const nextBlocks = transitionBlocks.map((b) => (b.id === blockId ? updatedBlock : b));
		transitionBlocks = nextBlocks;
		syncBlocksToStates(nextBlocks);
		selectedBlockId = null;
		selectedWire = null;
		selectedStateId = newState.id;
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
		const res = resolveCanvasConnection({
			connection,
			states: $state.snapshot(states),
			transitionBlocks: $state.snapshot(transitionBlocks),
			initialStateId,
			fallbackLayout,
			layoutDirection
		});
		if (!res.changed) return;
		pushHistory();
		applyActivationResult(res.states, res.blocks);
		selectedStateId = null;
		selectedBlockId = res.selectedBlockId;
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
		issues={liveIssues.allLiveIssues}
		errorCount={liveIssues.errorCount}
		warningCount={liveIssues.warningCount}
		onApplyLayout={applyAutoLayout}
		onCreateState={handleCreateStateClick}
		onInsertRecipe={(recipeId) => handleInsertRecipe(recipeId)}
		onUndo={undo}
		onRedo={redo}
		onFocusIssue={focusIssue}
	/>

	{#if quickAddSourceState}
		<FlowQuickAddMenu
			sourceStateName={quickAddSourceState.name}
			onSelectPreset={handleQuickAddPreset}
			onSelectManualTransition={handleQuickAddManualTransition}
			onInsertRecipe={(recipeId) => handleInsertRecipe(recipeId, quickAddSourceStateId)}
			onClose={() => (quickAddSourceStateId = null)}
		/>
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
			class="absolute top-3 right-3 bottom-20 z-20 w-[360px] max-w-[calc(100%-1.5rem)] flex flex-col overflow-hidden rounded-xl border border-border bg-card/98 backdrop-blur-md shadow-xl"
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
