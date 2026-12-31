<script lang="ts">
	import type {
		AgentFlowState,
		AgentFlowToolId
	} from '#lib/features/ai/domain/agent-flow.entity';
	import {
		canToggleBlockActivation,
		canToggleStateActivation,
		cascadeDisableUnreachable,
		toggleBlockWithCascade,
		toggleStateWithCascade
	} from '#lib/features/ai/domain/agent-flow-activation';
	import type { NotificationTopic } from '#lib/features/notifications/domain/notification-topic.entity';
	import { Button } from '#lib/components/ui/button';
	import FlowStateInspector from './flow-state-inspector.svelte';
	import FlowTransitionInspector from './flow-transition-inspector.svelte';
	import FlowListStateCard from './flow-list-state-card.svelte';
	import {
		buildQuickAddPresetStep,
		extractDefinedVariableKeys
	} from './flow-canvas-operations';
	import {
		duplicateFlowState,
		hydrateBlocksFromStates,
		serializeBlocksToStates
	} from './flow-canvas-serializer';
	import type { StatePresetId, TransitionBlock } from './flow-canvas.types';
	import Plus from '@lucide/svelte/icons/plus';

	interface Props {
		flowId: string;
		businessId: string;
		states: AgentFlowState[];
		initialStateId: string;
		otherFlows: Array<{ id: string; name: string }>;
		salesProducts: Array<{ id: string; name: string; isActive?: boolean }>;
		notificationTopics: NotificationTopic[];
		onTopicCreated?: (topic: NotificationTopic) => void;
		onAddState: () => string | void;
		onRemoveState: (stateId: string) => void;
		onTestFromState?: (stateId: string) => void;
	}

	let {
		flowId,
		businessId,
		states = $bindable(),
		initialStateId = $bindable(),
		otherFlows,
		salesProducts,
		notificationTopics,
		onTopicCreated,
		onAddState,
		onRemoveState,
		onTestFromState
	}: Props = $props();

	let transitionBlocks = $state<TransitionBlock[]>([]);
	let selectedStateId = $state<string | null>(null);
	let selectedBlockId = $state<string | null>(null);
	let quickAddStateId = $state<string | null>(null);
	let lastHydratedFlowId = $state<string | null>(null);

	$effect(() => {
		if (flowId !== lastHydratedFlowId) {
			lastHydratedFlowId = flowId;
			selectedStateId = null;
			selectedBlockId = null;
			quickAddStateId = null;
			transitionBlocks = hydrateBlocksFromStates(
				structuredClone($state.snapshot(states)),
				initialStateId,
				'TB'
			);
		}
	});

	const definedVariableKeys = $derived(extractDefinedVariableKeys(states));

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

	function handleCreateState() {
		const newId = onAddState();
		const createdId =
			typeof newId === 'string' && newId ? newId : (states[states.length - 1]?.id ?? null);
		if (createdId && createdId !== initialStateId) {
			const idx = states.findIndex((s) => s.id === createdId);
			if (idx >= 0) states[idx].enabled = false;
		}
		selectedBlockId = null;
		selectedStateId = createdId;
	}

	function handleDuplicateState(stateId: string) {
		const source = states.find((s) => s.id === stateId);
		if (!source) return;
		const dup = duplicateFlowState(structuredClone($state.snapshot(source)), states);
		states = [...states, dup];
		selectedBlockId = null;
		selectedStateId = dup.id;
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
		selectedStateId = null;
	}

	function handleQuickAddPreset(sourceId: string, preset: StatePresetId) {
		const source = states.find((s) => s.id === sourceId);
		if (!source) return;
		const { newState, newBlock } = buildQuickAddPresetStep({
			preset,
			source,
			statesCount: states.length,
			transitionBlocks,
			fallbackLayout: new Map(),
			layoutDirection: 'TB'
		});
		states = [...states, newState];
		const nextBlocks = [...transitionBlocks, newBlock];
		transitionBlocks = nextBlocks;
		syncBlocksToStates(nextBlocks);
		quickAddStateId = null;
		selectedBlockId = null;
		selectedStateId = newState.id;
	}

	function handleCreateTransition(sourceId: string, mode?: 'manual') {
		const id = `tr_${Date.now().toString(36)}_${transitionBlocks.length}`;
		const baseState = states.find((s) => s.id === sourceId);
		const basePos = baseState?.position ?? { x: 80, y: 140 };
		const newBlock: TransitionBlock = {
			id,
			when: mode === 'manual' ? 'Acción manual del operador' : '',
			enabled: false,
			...(mode === 'manual'
				? {
						mode: 'manual',
						buttonLabel: 'Continuar',
						autoRespond: false,
						requireConfirmation: true
					}
				: {}),
			sourceStateIds: [sourceId],
			targetType: null,
			targetId: '',
			position: { x: Math.round(basePos.x + 15), y: Math.round(basePos.y + 180) }
		};
		transitionBlocks = [...transitionBlocks, newBlock];
		quickAddStateId = null;
		selectedStateId = null;
		selectedBlockId = id;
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

	function toggleStateEnabled(stateId: string) {
		const res = toggleStateWithCascade(stateId, states, transitionBlocks, initialStateId);
		if (res.changed) applyActivationResult(res.states, res.blocks);
	}

	function toggleBlockEnabled(blockId: string) {
		const res = toggleBlockWithCascade(blockId, states, transitionBlocks, initialStateId);
		if (res.changed) applyActivationResult(res.states, res.blocks);
	}

	function deleteTransitionBlock(blockId: string) {
		const remaining = transitionBlocks.filter((b) => b.id !== blockId);
		const cascaded = cascadeDisableUnreachable(states, remaining, initialStateId);
		applyActivationResult(cascaded.states, cascaded.blocks);
		if (selectedBlockId === blockId) selectedBlockId = null;
	}

	const selectedStateIndex = $derived(
		selectedStateId ? states.findIndex((s) => s.id === selectedStateId) : -1
	);
	const selectedState = $derived(selectedStateIndex >= 0 ? states[selectedStateIndex] : null);
	const selectedBlock = $derived(
		selectedBlockId ? (transitionBlocks.find((b) => b.id === selectedBlockId) ?? null) : null
	);
	const isDrawerOpen = $derived(Boolean(selectedState) || Boolean(selectedBlock));

	function closeDrawer() {
		selectedStateId = null;
		selectedBlockId = null;
	}
</script>

<div class="space-y-3 pb-8">
	<div class="flex flex-wrap items-center justify-between gap-2">
		<p class="text-xs text-muted-foreground">
			Tocá cualquier estado o salto para editarlo con todas las opciones del mapa.
		</p>
		<Button
			type="button"
			size="sm"
			variant="outline"
			class="h-9 sm:h-8 gap-1.5 text-xs font-semibold cursor-pointer"
			onclick={handleCreateState}
		>
			<Plus class="size-3.5" />
			<span>Agregar estado</span>
		</Button>
	</div>

	<div class="grid grid-cols-1 gap-3 md:grid-cols-2">
		{#each states as st (st.id)}
			<FlowListStateCard
				state={st}
				isStart={st.id === initialStateId}
				outgoing={transitionBlocks.filter((b) => b.sourceStateIds.includes(st.id))}
				allStates={states}
				{otherFlows}
				isQuickAdding={quickAddStateId === st.id}
				onSelectState={(id) => {
					selectedBlockId = null;
					selectedStateId = id;
				}}
				onDuplicateState={handleDuplicateState}
				onSelectBlock={(blockId) => {
					selectedStateId = null;
					selectedBlockId = blockId;
				}}
				onOpenQuickAdd={(id) => (quickAddStateId = id)}
				onCloseQuickAdd={() => (quickAddStateId = null)}
				onQuickAddPreset={handleQuickAddPreset}
				onCreateManualTransition={(id) => handleCreateTransition(id, 'manual')}
			/>
		{/each}
	</div>
</div>

{#if isDrawerOpen}
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class="fixed inset-0 z-50 flex justify-end bg-foreground/40 backdrop-blur-[1px]"
		role="dialog"
		aria-modal="true"
		tabindex="-1"
		onclick={(e) => {
			if (e.target === e.currentTarget) closeDrawer();
		}}
	>
		<aside class="flex h-full w-full max-w-[420px] flex-col border-l border-border bg-card shadow-2xl pt-[env(safe-area-inset-top)] sm:pt-0">
			{#if selectedBlock}
				{@const blockToggleCheck = canToggleBlockActivation(
					selectedBlock.id,
					states,
					transitionBlocks,
					initialStateId
				)}
				<FlowTransitionInspector
					selectedWire={null}
					{selectedBlock}
					canToggleBlockEnabled={blockToggleCheck.allowed}
					toggleBlockDisabledReason={blockToggleCheck.reason}
					wireBlock={null}
					{states}
					{otherFlows}
					{businessId}
					{notificationTopics}
					{onTopicCreated}
					{definedVariableKeys}
					onClose={closeDrawer}
					onDisconnectWire={() => {}}
					onSelectBlockFromWire={() => {}}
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
					onDuplicateState={handleDuplicateState}
					onTestFromState={onTestFromState}
					onQuickAddNextStep={(id) => {
						closeDrawer();
						quickAddStateId = id;
					}}
					onClose={closeDrawer}
					onToggleEnabled={toggleStateEnabled}
					onToggleTool={toggleStateTool}
					onToggleProduct={toggleStateProduct}
					onCreateTransition={(id) => handleCreateTransition(id)}
					onSelectTransitionBlock={(blockId) => {
						selectedStateId = null;
						selectedBlockId = blockId;
					}}
				/>
			{/if}
		</aside>
	</div>
{/if}
