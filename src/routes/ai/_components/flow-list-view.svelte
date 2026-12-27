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
	import { Card, CardContent } from '#lib/components/ui/card';
	import { Button } from '#lib/components/ui/button';
	import { Badge } from '#lib/components/ui/badge';
	import FlowStateInspector from './flow-state-inspector.svelte';
	import FlowTransitionInspector from './flow-transition-inspector.svelte';
	import { computeNextStepPositions } from './flow-canvas-layout';
	import {
		buildPresetState,
		duplicateFlowState,
		hydrateBlocksFromStates,
		serializeBlocksToStates
	} from './flow-canvas-serializer';
	import type { StatePresetId, TransitionBlock } from './flow-canvas.types';
	import Bot from '@lucide/svelte/icons/bot';
	import MessageSquareText from '@lucide/svelte/icons/message-square-text';
	import ShoppingCart from '@lucide/svelte/icons/shopping-cart';
	import Hand from '@lucide/svelte/icons/hand';
	import Plus from '@lucide/svelte/icons/plus';
	import Copy from '@lucide/svelte/icons/copy';
	import Pencil from '@lucide/svelte/icons/pencil';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import Wrench from '@lucide/svelte/icons/wrench';
	import Zap from '@lucide/svelte/icons/zap';
	import X from '@lucide/svelte/icons/x';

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
		const srcPos = source.position ?? { x: 80, y: 140 };
		const siblingIndex = transitionBlocks.filter((b) => b.sourceStateIds.includes(source.id)).length;
		const { blockPos, statePos } = computeNextStepPositions(srcPos, 'TB', siblingIndex);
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
			...(mode === 'manual' ? { mode: 'manual', buttonLabel: 'Continuar', autoRespond: false } : {}),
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
			{@const isStart = st.id === initialStateId}
			{@const isStatic = st.mode === 'static'}
			{@const outgoing = transitionBlocks.filter((b) => b.sourceStateIds.includes(st.id))}
			{@const hooksCount = (st.onEnter?.length ?? 0) + (st.onExit?.length ?? 0) + (st.onMessage?.length ?? 0)}
			<Card class="border-border shadow-2xs transition-colors hover:border-primary/40 {st.enabled === false ? 'opacity-65 border-dashed' : ''}">
				<CardContent class="p-4 space-y-3 text-xs">
					<div class="flex items-start justify-between gap-2">
						<div class="min-w-0 space-y-1">
							<div class="flex flex-wrap items-center gap-1.5">
								{#if isStatic}
									<MessageSquareText class="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
								{:else}
									<Bot class="size-3.5 shrink-0 text-primary" />
								{/if}
								<button
									type="button"
									onclick={() => {
										selectedBlockId = null;
										selectedStateId = st.id;
									}}
									class="truncate text-left text-sm font-bold text-foreground hover:text-primary cursor-pointer"
								>
									{st.name || 'Sin nombre'}
								</button>
								{#if isStart}
									<Badge variant="default" class="text-[10px]">Inicio</Badge>
								{/if}
								<Badge
									variant="outline"
									class="text-[10px] {isStatic
										? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
										: 'border-primary/35 bg-primary/10 text-primary'}"
								>
									{isStatic ? 'Estático' : 'IA'}
								</Badge>
								{#if st.enabled === false}
									<Badge variant="secondary" class="text-[10px]">Inactivo</Badge>
								{/if}
							</div>
							<p class="line-clamp-2 text-[11px] leading-relaxed text-muted-foreground {isStatic ? 'italic' : ''}">
								{isStatic
									? st.staticMessage || 'Sin mensaje fijo definido.'
									: st.objective || 'Sin objetivo definido.'}
							</p>
						</div>

						<div class="flex items-center gap-1 shrink-0">
							<Button
								type="button"
								size="icon"
								variant="ghost"
								class="size-8 cursor-pointer"
								onclick={() => handleDuplicateState(st.id)}
								title="Duplicar estado"
								aria-label="Duplicar estado {st.name}"
							>
								<Copy class="size-3.5" />
							</Button>
							<Button
								type="button"
								size="sm"
								variant="secondary"
								class="h-8 gap-1 px-2.5 text-xs font-semibold cursor-pointer"
								onclick={() => {
									selectedBlockId = null;
									selectedStateId = st.id;
								}}
							>
								<Pencil class="size-3" />
								<span>Editar</span>
							</Button>
						</div>
					</div>

					<div class="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
						{#if !isStatic}
							<span class="inline-flex items-center gap-1 rounded-md border border-border bg-muted/30 px-2 py-0.5">
								<Wrench class="size-3" />
								{st.allowedTools.length} tools
							</span>
						{/if}
						<span class="inline-flex items-center gap-1 rounded-md border border-border bg-muted/30 px-2 py-0.5">
							<Zap class="size-3" />
							{hooksCount} acciones
						</span>
						<span class="inline-flex items-center gap-1 rounded-md border border-border bg-muted/30 px-2 py-0.5">
							<ArrowRight class="size-3" />
							{outgoing.length} {outgoing.length === 1 ? 'salto' : 'saltos'}
						</span>
					</div>

					{#if outgoing.length > 0}
						<div class="flex flex-wrap gap-1.5 border-t border-border/60 pt-2.5">
							{#each outgoing as ob (ob.id)}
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
									class="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer {ob.mode === 'manual'
										? 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300'
										: ob.mode === 'deterministic'
											? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
											: 'border-border bg-background text-foreground hover:border-primary'}"
									title={ob.when}
								>
									<ArrowRight class="size-3 shrink-0" />
									<span class="truncate max-w-[200px]">{ob.buttonLabel || destName}</span>
								</button>
							{/each}
						</div>
					{/if}

					<div class="border-t border-border/60 pt-2">
						{#if quickAddStateId === st.id}
							<div class="space-y-1.5">
								<div class="flex items-center justify-between">
									<span class="text-[10px] font-semibold uppercase tracking-wider text-primary">
										Agregar siguiente paso
									</span>
									<button
										type="button"
										onclick={() => (quickAddStateId = null)}
										class="text-muted-foreground hover:text-foreground cursor-pointer"
										aria-label="Cerrar"
									>
										<X class="size-3.5" />
									</button>
								</div>
								<div class="grid grid-cols-2 gap-1.5">
									<button
										type="button"
										onclick={() => handleQuickAddPreset(st.id, 'ai_chat')}
										class="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2 py-1.5 text-[11px] font-medium hover:border-primary cursor-pointer"
									>
										<Bot class="size-3.5 text-primary" />
										<span>Estado IA</span>
									</button>
									<button
										type="button"
										onclick={() => handleQuickAddPreset(st.id, 'ai_order')}
										class="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2 py-1.5 text-[11px] font-medium hover:border-primary cursor-pointer"
									>
										<ShoppingCart class="size-3.5 text-primary" />
										<span>Tomar pedido</span>
									</button>
									<button
										type="button"
										onclick={() => handleQuickAddPreset(st.id, 'static_message')}
										class="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2 py-1.5 text-[11px] font-medium hover:border-primary cursor-pointer"
									>
										<MessageSquareText class="size-3.5 text-emerald-600" />
										<span>Mensaje fijo</span>
									</button>
									<button
										type="button"
										onclick={() => handleCreateTransition(st.id, 'manual')}
										class="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2 py-1.5 text-[11px] font-medium hover:border-primary cursor-pointer"
									>
										<Hand class="size-3.5 text-amber-600" />
										<span>Botón manual</span>
									</button>
								</div>
							</div>
						{:else}
							<Button
								type="button"
								size="sm"
								variant="ghost"
								class="h-7 gap-1 px-2 text-[11px] text-primary hover:bg-primary/10 cursor-pointer"
								onclick={() => (quickAddStateId = st.id)}
							>
								<Plus class="size-3" />
								<span>Siguiente paso</span>
							</Button>
						{/if}
					</div>
				</CardContent>
			</Card>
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
