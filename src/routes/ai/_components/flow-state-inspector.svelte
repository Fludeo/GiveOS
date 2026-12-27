<script lang="ts">
	import {
		AGENT_FLOW_TOOLS,
		AGENT_FLOW_TOOL_LABELS,
		type AgentFlowState,
		type AgentFlowToolId,
		type StateLifecycleAction
	} from '#lib/features/ai/domain/agent-flow.entity';
	import type { NotificationTopic } from '#lib/features/notifications/domain/notification-topic.entity';
	import { Button } from '#lib/components/ui/button';
	import { HoldConfirmButton } from '#lib/components/ui/hold-confirm-button';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import { Badge } from '#lib/components/ui/badge';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import Bell from '@lucide/svelte/icons/bell';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Copy from '@lucide/svelte/icons/copy';
	import ImageIcon from '@lucide/svelte/icons/image';
	import Mic from '@lucide/svelte/icons/mic';
	import Play from '@lucide/svelte/icons/play';
	import Plus from '@lucide/svelte/icons/plus';
	import Power from '@lucide/svelte/icons/power';
	import Star from '@lucide/svelte/icons/star';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Video from '@lucide/svelte/icons/video';
	import X from '@lucide/svelte/icons/x';
	import FlowActionListEditor from './flow-action-list-editor.svelte';
	import FlowProductPicker from './flow-product-picker.svelte';
	import FlowResetPolicyEditor from './flow-reset-policy-editor.svelte';
	import type { TransitionBlock } from './flow-canvas.types';

	interface Props {
		businessId?: string;
		state: AgentFlowState;
		stateIdx: number;
		states: AgentFlowState[];
		initialStateId: string;
		canToggleEnabled?: boolean;
		toggleDisabledReason?: string;
		outgoingBlocks: TransitionBlock[];
		otherFlows: Array<{ id: string; name: string }>;
		salesProducts: Array<{ id: string; name: string; isActive?: boolean }>;
		notificationTopics?: NotificationTopic[];
		onTopicCreated?: (topic: NotificationTopic) => void;
		onSetInitialState: (stateId: string) => void;
		onRemoveState: (stateId: string) => void;
		onDuplicateState?: (stateId: string) => void;
		onTestFromState?: (stateId: string) => void;
		onQuickAddNextStep?: (stateId: string) => void;
		onClose: () => void;
		onToggleEnabled: (stateId: string) => void;
		onToggleTool: (stateIdx: number, toolId: AgentFlowToolId) => void;
		onToggleProduct: (stateIdx: number, productId: string) => void;
		onCreateTransition: (stateId: string) => void;
		onSelectTransitionBlock: (blockId: string) => void;
	}

	let {
		businessId = '',
		state: flowState,
		stateIdx,
		states,
		initialStateId,
		canToggleEnabled = true,
		toggleDisabledReason,
		outgoingBlocks,
		otherFlows,
		salesProducts,
		notificationTopics = [],
		onTopicCreated,
		onSetInitialState,
		onRemoveState,
		onDuplicateState,
		onTestFromState,
		onQuickAddNextStep,
		onClose,
		onToggleEnabled,
		onToggleTool,
		onToggleProduct,
		onCreateTransition,
		onSelectTransitionBlock
	}: Props = $props();

	let lifecycleTab = $state<'onEnter' | 'onExit' | 'onMessage'>('onEnter');

	const activeHookActions = $derived(
		lifecycleTab === 'onEnter'
			? (flowState.onEnter ?? [])
			: lifecycleTab === 'onExit'
				? (flowState.onExit ?? [])
				: (flowState.onMessage ?? [])
	);

	const definedFlowVariableKeys = $derived.by(() => {
		const keys = new Set<string>();
		for (const st of states) {
			for (const act of [...(st.onEnter ?? []), ...(st.onExit ?? []), ...(st.onMessage ?? [])]) {
				if (act.type !== 'set_variables' || !act.values) continue;
				for (const k of Object.keys(act.values)) {
					const clean = k.trim();
					if (clean) keys.add(clean);
				}
			}
		}
		return Array.from(keys);
	});

	function setHookActions(next: StateLifecycleAction[]) {
		if (lifecycleTab === 'onEnter') {
			flowState.onEnter = next;
		} else if (lifecycleTab === 'onExit') {
			flowState.onExit = next;
		} else {
			flowState.onMessage = next;
		}
	}
</script>

<div class="border-b border-border px-4 py-2.5 space-y-2">
	<div class="flex items-center justify-between gap-2">
		<div class="flex items-center gap-1.5 min-w-0 flex-1">
			<Input
				bind:value={flowState.name}
				aria-label="Nombre del estado"
				placeholder="Nombre del estado"
				class="h-7 flex-1 min-w-0 border-transparent bg-transparent px-1.5 -mx-1.5 text-sm font-bold text-foreground shadow-none hover:border-border focus-visible:border-input focus-visible:bg-background"
			/>
			{#if initialStateId === flowState.id}
				<Badge variant="outline" class="text-[10px] border-primary/40 bg-primary/10 text-primary shrink-0">
					Inicio
				</Badge>
			{/if}
		</div>
		<div class="flex items-center gap-1 shrink-0">
			{#if onTestFromState}
				<Button
					type="button"
					size="icon"
					variant="ghost"
					class="size-7 text-primary hover:bg-primary/10 cursor-pointer"
					onclick={() => onTestFromState?.(flowState.id)}
					title="Probar desde este estado"
					aria-label="Probar desde este estado"
				>
					<Play class="size-3.5" />
				</Button>
			{/if}
			{#if onDuplicateState}
				<Button
					type="button"
					size="icon"
					variant="ghost"
					class="size-7 text-muted-foreground hover:text-foreground cursor-pointer"
					onclick={() => onDuplicateState?.(flowState.id)}
					title="Duplicar estado"
					aria-label="Duplicar estado"
				>
					<Copy class="size-3.5" />
				</Button>
			{/if}
			{#if initialStateId !== flowState.id}
				<Button
					type="button"
					size="icon"
					variant="ghost"
					class="size-7 text-muted-foreground hover:text-amber-600 cursor-pointer"
					onclick={() => onSetInitialState(flowState.id)}
					title="Marcar como estado inicial"
					aria-label="Marcar como estado inicial"
				>
					<Star class="size-3.5" />
				</Button>
			{/if}
			{#if states.length > 1}
				<HoldConfirmButton
					size="icon"
					variant="subtle"
					durationMs={1000}
					class="size-7"
					title="Mantené presionado para eliminar estado"
					aria-label="Eliminar estado"
					onConfirm={() => onRemoveState(flowState.id)}
				>
					<Trash2 class="size-3.5" />
				</HoldConfirmButton>
			{/if}
			<Button
				type="button"
				size="icon"
				variant="ghost"
				class="size-7 text-muted-foreground hover:text-foreground cursor-pointer"
				onclick={onClose}
				aria-label="Cerrar inspector"
			>
				<X class="size-4" />
			</Button>
		</div>
	</div>

	<div class="flex items-center gap-2">
		<div class="inline-flex flex-1 rounded-lg border border-border bg-muted/30 p-0.5 gap-0.5">
			<button
				type="button"
				onclick={() => (flowState.mode = 'ai')}
				class="flex-1 rounded-md py-1 text-[11px] font-semibold transition-colors cursor-pointer {flowState.mode !== 'static'
					? 'bg-primary text-primary-foreground shadow-2xs'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				IA
			</button>
			<button
				type="button"
				onclick={() => (flowState.mode = 'static')}
				class="flex-1 rounded-md py-1 text-[11px] font-semibold transition-colors cursor-pointer {flowState.mode === 'static'
					? 'bg-emerald-600 text-white shadow-2xs'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				Estático
			</button>
		</div>

		<button
			type="button"
			disabled={!canToggleEnabled}
			onclick={() => {
				if (canToggleEnabled) onToggleEnabled(flowState.id);
			}}
			title={!canToggleEnabled
				? toggleDisabledReason
				: flowState.enabled
					? 'Estado activo: clic para deshabilitar'
					: 'Estado deshabilitado: clic para activar'}
			class="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-semibold transition-colors {!canToggleEnabled
				? 'border-border bg-muted text-muted-foreground opacity-50 cursor-not-allowed'
				: flowState.enabled
					? 'border-emerald-500/50 bg-emerald-600 text-white hover:opacity-90 cursor-pointer'
					: 'border-border bg-background text-muted-foreground hover:text-foreground cursor-pointer'}"
		>
			<Power class="size-3" />
			<span>{flowState.enabled ? 'Activo' : 'Inactivo'}</span>
		</button>
	</div>
</div>

<div class="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
	{#if !canToggleEnabled && toggleDisabledReason}
		<p class="text-[11px] text-muted-foreground px-1">
			{toggleDisabledReason}
		</p>
	{/if}

	<FlowResetPolicyEditor {flowState} />

	<!-- Adjuntos permitidos en este estado -->
	<details class="group rounded-xl border border-border bg-muted/15 p-3">
		<summary class="flex items-center justify-between gap-2 cursor-pointer list-none select-none [&::-webkit-details-marker]:hidden">
			<span class="text-xs font-semibold text-foreground">Adjuntos permitidos</span>
			<ChevronDown class="size-3.5 text-muted-foreground transition-transform group-open:rotate-180" />
		</summary>
		<div class="pt-2 space-y-2">
			<div class="grid grid-cols-3 gap-1.5">
				<button
					type="button"
					onclick={() => (flowState.allowImages = flowState.allowImages === false ? true : false)}
					aria-label="Permitir imágenes en este estado"
					aria-pressed={flowState.allowImages !== false}
					class="flex items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors cursor-pointer {flowState.allowImages !== false
						? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
						: 'border-border bg-background text-muted-foreground opacity-60 hover:opacity-100'}"
				>
					<ImageIcon class="size-3.5 shrink-0" />
					<span>Imágenes</span>
				</button>
				<button
					type="button"
					onclick={() => (flowState.allowAudio = flowState.allowAudio === false ? true : false)}
					aria-label="Permitir audios en este estado"
					aria-pressed={flowState.allowAudio !== false}
					class="flex items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors cursor-pointer {flowState.allowAudio !== false
						? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
						: 'border-border bg-background text-muted-foreground opacity-60 hover:opacity-100'}"
				>
					<Mic class="size-3.5 shrink-0" />
					<span>Audio</span>
				</button>
				<button
					type="button"
					onclick={() => (flowState.allowVideo = flowState.allowVideo === false ? true : false)}
					aria-label="Permitir videos en este estado"
					aria-pressed={flowState.allowVideo !== false}
					class="flex items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors cursor-pointer {flowState.allowVideo !== false
						? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
						: 'border-border bg-background text-muted-foreground opacity-60 hover:opacity-100'}"
				>
					<Video class="size-3.5 shrink-0" />
					<span>Video</span>
				</button>
			</div>
		</div>
	</details>

	{#if flowState.mode === 'static'}
		<div class="space-y-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3">
			<div class="space-y-1">
				<Label class="text-xs font-semibold">Mensaje fijo</Label>
				<textarea
					bind:value={flowState.staticMessage}
					rows="4"
					class="flex w-full rounded-md border border-input bg-background px-3 py-2 text-xs shadow-2xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
					placeholder="Ej. ¡Hola! Elegí una opción: 1. Ver catálogo, 2. Hacer un pedido, 3. Hablar con un humano"
				></textarea>
			</div>
			<div class="space-y-1">
				<Label class="text-xs font-semibold">Mensaje si no coincide ninguna regla (opcional)</Label>
				<textarea
					bind:value={flowState.fallbackMessage}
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
				bind:value={flowState.objective}
				rows="3"
				class="flex w-full rounded-md border border-input bg-background px-3 py-2 text-xs shadow-2xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
				placeholder="Describe qué debe lograr o preguntar el bot en este paso..."
			></textarea>
		</div>

		<FlowProductPicker {flowState} {stateIdx} {salesProducts} {onToggleProduct} />

		<details class="group rounded-xl border border-border bg-muted/15 p-3">
			<summary class="flex items-center justify-between gap-2 cursor-pointer list-none select-none [&::-webkit-details-marker]:hidden">
				<span class="font-semibold text-foreground">Herramientas ({flowState.allowedTools.length})</span>
				<ChevronDown class="size-3.5 text-muted-foreground transition-transform group-open:rotate-180" />
			</summary>
			<div class="pt-2 flex flex-wrap gap-1.5">
				{#each AGENT_FLOW_TOOLS as toolId (toolId)}
					{@const checked = flowState.allowedTools.includes(toolId)}
					<button
						type="button"
						onclick={() => onToggleTool(stateIdx, toolId)}
						class="rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer {checked
							? 'border-secondary bg-secondary/15 text-secondary font-semibold'
							: 'border-border bg-card text-muted-foreground hover:text-foreground'}"
					>
						{AGENT_FLOW_TOOL_LABELS[toolId]}
					</button>
				{/each}
			</div>
		</details>
	{/if}

	<!-- Acciones automáticas (onEnter / onExit / onMessage) -->
	<details class="group rounded-xl border border-border bg-muted/15 p-3">
		<summary class="flex items-center justify-between gap-2 cursor-pointer list-none select-none [&::-webkit-details-marker]:hidden">
			<div class="flex items-center gap-1.5">
				<Bell class="size-3.5 text-primary" />
				<span class="font-semibold text-foreground">
					Acciones automáticas ({(flowState.onEnter?.length ?? 0) + (flowState.onExit?.length ?? 0) + (flowState.onMessage?.length ?? 0)})
				</span>
			</div>
			<ChevronDown class="size-3.5 text-muted-foreground transition-transform group-open:rotate-180" />
		</summary>
		<div class="pt-2.5 space-y-2.5">
			<div class="flex flex-wrap items-center justify-between gap-2">
				<div class="inline-flex flex-wrap rounded-lg border border-border bg-background p-0.5 text-[11px]">
					<button
						type="button"
						onclick={() => (lifecycleTab = 'onEnter')}
						class="rounded-md px-2 py-0.5 font-medium cursor-pointer {lifecycleTab === 'onEnter'
							? 'bg-primary text-primary-foreground'
							: 'text-muted-foreground hover:text-foreground'}"
					>
						Al entrar ({flowState.onEnter?.length ?? 0})
					</button>
					<button
						type="button"
						onclick={() => (lifecycleTab = 'onExit')}
						class="rounded-md px-2 py-0.5 font-medium cursor-pointer {lifecycleTab === 'onExit'
							? 'bg-primary text-primary-foreground'
							: 'text-muted-foreground hover:text-foreground'}"
					>
						Al salir ({flowState.onExit?.length ?? 0})
					</button>
					<button
						type="button"
						onclick={() => (lifecycleTab = 'onMessage')}
						class="rounded-md px-2 py-0.5 font-medium cursor-pointer {lifecycleTab === 'onMessage'
							? 'bg-primary text-primary-foreground'
							: 'text-muted-foreground hover:text-foreground'}"
					>
						Al recibir mensaje ({flowState.onMessage?.length ?? 0})
					</button>
				</div>
			</div>

			{#if lifecycleTab === 'onMessage'}
				<p class="text-[11px] text-muted-foreground">
					Se ejecuta cada vez que el cliente escribe mientras está en este estado, incluso si el bot está pausado.
				</p>
			{/if}

			<FlowActionListEditor
				actions={activeHookActions}
				allowedTypes={[
					'notify',
					'log_event',
					'pause_bot',
					'resume_bot',
					'set_variables',
					'commit_draft',
					'discard_draft'
				]}
				onChange={setHookActions}
				emptyText={`Sin acciones ${
					lifecycleTab === 'onEnter'
						? 'al entrar a'
						: lifecycleTab === 'onExit'
							? 'al salir de'
							: 'al recibir mensaje en'
				} este estado.`}
				{businessId}
				{notificationTopics}
				{onTopicCreated}
				definedVariableKeys={definedFlowVariableKeys}
				includeMessageVariable={lifecycleTab === 'onMessage'}
			/>
		</div>
	</details>

	<!-- Salidas rápidas -->
	<details class="group rounded-xl border border-border bg-muted/15 p-3">
		<summary class="flex items-center justify-between gap-2 cursor-pointer list-none select-none [&::-webkit-details-marker]:hidden">
			<span class="font-semibold text-foreground">
				Transiciones salientes ({outgoingBlocks.length})
			</span>
			<ChevronDown class="size-3.5 text-muted-foreground transition-transform group-open:rotate-180" />
		</summary>
		<div class="pt-2 space-y-2">
			<div class="flex flex-wrap justify-end gap-1.5">
				{#if onQuickAddNextStep}
					<Button
						type="button"
						size="sm"
						variant="secondary"
						class="h-7 px-2 text-[11px] gap-1 cursor-pointer"
						onclick={() => onQuickAddNextStep?.(flowState.id)}
					>
						<Plus class="size-3" />
						<span>Siguiente paso</span>
					</Button>
				{/if}
				<Button
					type="button"
					size="sm"
					variant="ghost"
					class="h-7 px-2 text-[11px] gap-1 cursor-pointer"
					onclick={() => onCreateTransition(flowState.id)}
				>
					<Plus class="size-3" />
					<span>Transición</span>
				</Button>
			</div>

			{#if outgoingBlocks.length === 0}
				<p class="text-[11px] text-muted-foreground">
					Sin salidas. Usá "+ Siguiente paso" o arrastrá desde el punto de salida hacia otro estado.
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
							onclick={() => onSelectTransitionBlock(ob.id)}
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
	</details>
</div>
