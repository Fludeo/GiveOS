<script lang="ts">
	import { tick } from 'svelte';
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
	import CalendarClock from '@lucide/svelte/icons/calendar-clock';
	import Clock from '@lucide/svelte/icons/clock';
	import Hand from '@lucide/svelte/icons/hand';
	import ImageIcon from '@lucide/svelte/icons/image';
	import Mic from '@lucide/svelte/icons/mic';
	import Plus from '@lucide/svelte/icons/plus';
	import Power from '@lucide/svelte/icons/power';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import Star from '@lucide/svelte/icons/star';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Video from '@lucide/svelte/icons/video';
	import X from '@lucide/svelte/icons/x';
	import Bell from '@lucide/svelte/icons/bell';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Check from '@lucide/svelte/icons/check';
	import FlowActionListEditor from './flow-action-list-editor.svelte';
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
		onClose,
		onToggleEnabled,
		onToggleTool,
		onToggleProduct,
		onCreateTransition,
		onSelectTransitionBlock
	}: Props = $props();

	let productSearch = $state('');
	let lifecycleTab = $state<'onEnter' | 'onExit' | 'onMessage'>('onEnter');
	let isEditingName = $state(false);
	let nameInputRef = $state<HTMLInputElement | null>(null);

	$effect(() => {
		void flowState.id;
		isEditingName = false;
	});

	async function startEditingName() {
		isEditingName = true;
		await tick();
		nameInputRef?.focus();
		nameInputRef?.select();
	}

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
</script>

<div class="border-b border-border px-4 py-2.5 space-y-2">
	<div class="flex items-center justify-between gap-2">
		<div class="flex items-center gap-1.5 min-w-0 flex-1">
			{#if isEditingName}
				<div class="flex items-center gap-1 flex-1 min-w-0">
					<Input
						bind:ref={nameInputRef}
						bind:value={flowState.name}
						onkeydown={(e) => {
							if (e.key === 'Enter' || e.key === 'Escape') {
								e.preventDefault();
								isEditingName = false;
							}
						}}
						onblur={() => (isEditingName = false)}
						class="h-7 text-xs font-bold"
						placeholder="Nombre del estado"
					/>
					<Button
						type="button"
						size="icon"
						variant="ghost"
						class="size-7 shrink-0 text-emerald-600 hover:bg-emerald-500/10 cursor-pointer"
						onmousedown={(e) => {
							e.preventDefault();
							isEditingName = false;
						}}
						title="Listo"
					>
						<Check class="size-3.5" />
					</Button>
				</div>
			{:else}
				<button
					type="button"
					onclick={startEditingName}
					class="group inline-flex items-center gap-1.5 min-w-0 text-left rounded-md px-1 -mx-1 py-0.5 hover:bg-muted/60 transition-colors cursor-pointer"
					title="Editar nombre del estado"
				>
					<h4 class="text-sm font-bold text-foreground truncate">
						{flowState.name || 'Estado'}
					</h4>
					<Pencil class="size-3 shrink-0 text-muted-foreground group-hover:text-foreground transition-colors" />
				</button>
				{#if initialStateId === flowState.id}
					<Badge variant="outline" class="text-[10px] border-primary/40 bg-primary/10 text-primary shrink-0">
						Inicio
					</Badge>
				{/if}
			{/if}
		</div>
		<div class="flex items-center gap-1 shrink-0">
			{#if initialStateId !== flowState.id}
				<Button
					type="button"
					size="sm"
					variant="outline"
					class="h-7 px-2 text-[11px] gap-1 cursor-pointer"
					onclick={() => onSetInitialState(flowState.id)}
					title="Marcar como estado inicial"
				>
					<Star class="size-3" />
					<span>Inicio</span>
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

	<!-- Reinicio al principio por inactividad -->
	<details class="group rounded-xl border border-border bg-muted/15 p-3">
		<summary class="flex items-center justify-between gap-2 cursor-pointer list-none select-none [&::-webkit-details-marker]:hidden">
			<div class="flex items-center gap-1.5">
				<RefreshCw class="size-3.5 text-primary" />
				<span class="font-semibold text-foreground">Reinicio al principio</span>
			</div>
			<ChevronDown class="size-3.5 text-muted-foreground transition-transform group-open:rotate-180" />
		</summary>

		<div class="pt-2.5 space-y-2.5">
		<div class="inline-flex w-full rounded-lg border border-border bg-background p-0.5 gap-0.5">
			<button
				type="button"
				onclick={() => {
					flowState.endResetMode = 'timeout';
					if (!flowState.endResetMinutes || flowState.endResetMinutes < 1) {
						flowState.endResetMinutes = 60;
					}
				}}
				class="flex-1 inline-flex items-center justify-center gap-1 rounded-md py-1 text-[11px] font-semibold transition-colors cursor-pointer {flowState.endResetMode !== 'manual' && flowState.endResetMode !== 'next_day'
					? 'bg-primary text-primary-foreground'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				<Clock class="size-3" />
				<span>Inactividad</span>
			</button>
			<button
				type="button"
				onclick={() => {
					flowState.endResetMode = 'next_day';
					flowState.endResetMinutes = undefined;
				}}
				class="flex-1 inline-flex items-center justify-center gap-1 rounded-md py-1 text-[11px] font-semibold transition-colors cursor-pointer {flowState.endResetMode === 'next_day'
					? 'bg-primary text-primary-foreground'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				<CalendarClock class="size-3" />
				<span>Otro día</span>
			</button>
			<button
				type="button"
				onclick={() => {
					flowState.endResetMode = 'manual';
					flowState.endResetMinutes = undefined;
				}}
				class="flex-1 inline-flex items-center justify-center gap-1 rounded-md py-1 text-[11px] font-semibold transition-colors cursor-pointer {flowState.endResetMode === 'manual'
					? 'bg-primary text-primary-foreground'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				<Hand class="size-3" />
				<span>Manual</span>
			</button>
		</div>

		{#if flowState.endResetMode === 'next_day'}
			<p class="text-[10px] text-muted-foreground leading-snug">
				Se reinicia automáticamente al estado inicial cuando cambia el día (después de las 00:00).
			</p>
		{:else if flowState.endResetMode !== 'manual'}
			<div class="space-y-1.5">
				<Label for="inspector-end-reset-mins" class="text-[11px] text-muted-foreground">
					Minutos de inactividad para reiniciar al inicio:
				</Label>
				<div class="flex items-center gap-2">
					<Input
						id="inspector-end-reset-mins"
						type="number"
						min="1"
						step="1"
						value={String(flowState.endResetMode === 'timeout' ? (flowState.endResetMinutes ?? 60) : 1440)}
						oninput={(e) => {
							const v = Number(e.currentTarget.value);
							flowState.endResetMode = 'timeout';
							flowState.endResetMinutes = Number.isFinite(v) && v >= 1 ? Math.round(v) : 0;
						}}
						class="h-8 w-24 text-xs font-mono"
					/>
					<span class="text-[11px] text-muted-foreground">min</span>
				</div>
				<div class="flex flex-wrap gap-1">
					{#each [
						{ label: '15m', mins: 15 },
						{ label: '30m', mins: 30 },
						{ label: '1h', mins: 60 },
						{ label: '4h', mins: 240 },
						{ label: '24h', mins: 1440 }
					] as preset (preset.mins)}
						<button
							type="button"
							onclick={() => {
								flowState.endResetMode = 'timeout';
								flowState.endResetMinutes = preset.mins;
							}}
							class="rounded border px-1.5 py-0.5 text-[10px] font-medium transition-colors cursor-pointer {(flowState.endResetMode === 'timeout' ? flowState.endResetMinutes : 1440) === preset.mins
								? 'border-primary bg-primary/15 text-primary font-semibold'
								: 'border-border bg-background text-muted-foreground hover:text-foreground'}"
						>
							{preset.label}
						</button>
					{/each}
				</div>
			</div>
		{:else}
			<p class="text-[10px] text-muted-foreground leading-snug">
				Permanece en este estado hasta que reinicies la conversación manualmente desde el chat.
			</p>
		{/if}
		</div>
	</details>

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
					placeholder="Ej. ¡Hola! Elegí una opción:\n1. Ver catálogo\n2. Hacer un pedido\n3. Hablar con un humano"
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

		<details class="group rounded-xl border border-border bg-muted/20 p-3">
			<summary class="flex items-center justify-between gap-2 cursor-pointer list-none select-none [&::-webkit-details-marker]:hidden">
				<span class="font-semibold text-foreground">Productos disponibles</span>
				<ChevronDown class="size-3.5 text-muted-foreground transition-transform group-open:rotate-180" />
			</summary>
			<div class="pt-2 space-y-2">
				<div class="inline-flex rounded-lg border border-border bg-background p-0.5 gap-0.5">
					{#each [
						{ id: 'all', label: 'Todos' },
						{ id: 'selected', label: 'Seleccionados' },
						{ id: 'none', label: 'Ninguno' }
					] as modeOpt (modeOpt.id)}
						<button
							type="button"
							onclick={() => (flowState.catalogMode = modeOpt.id as any)}
							class="rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors cursor-pointer {flowState.catalogMode === modeOpt.id
								? 'bg-primary text-primary-foreground'
								: 'text-muted-foreground hover:text-foreground'}"
						>
							{modeOpt.label}
						</button>
					{/each}
				</div>

			{#if flowState.catalogMode === 'selected'}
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
							(p) => !flowState.allowedProductIds.includes(p.id)
						)}
						{#if results.length === 0}
							<p class="text-[11px] text-muted-foreground">Sin resultados.</p>
						{:else}
							<div class="max-h-40 overflow-y-auto rounded-md border border-border bg-card p-1 space-y-0.5">
								{#each results.slice(0, 20) as prod (prod.id)}
									<button
										type="button"
										onclick={() => {
											onToggleProduct(stateIdx, prod.id);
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
					{#if flowState.allowedProductIds.length > 0}
						<div class="flex flex-wrap gap-1 pt-1">
							{#each salesProducts.filter((p) => flowState.allowedProductIds.includes(p.id)) as prod (prod.id)}
								<button
									type="button"
									onclick={() => onToggleProduct(stateIdx, prod.id)}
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
		</details>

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
			<div class="flex justify-end">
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
