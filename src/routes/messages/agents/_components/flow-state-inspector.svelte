<script lang="ts">
	import {
		AGENT_FLOW_TOOLS,
		AGENT_FLOW_TOOL_LABELS,
		type AgentFlowState,
		type AgentFlowToolId
	} from '#lib/features/ai/domain/agent-flow.entity';
	import { Button } from '#lib/components/ui/button';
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
	import type { TransitionBlock } from './flow-canvas.types';

	interface Props {
		state: AgentFlowState;
		stateIdx: number;
		states: AgentFlowState[];
		initialStateId: string;
		canToggleEnabled?: boolean;
		toggleDisabledReason?: string;
		outgoingBlocks: TransitionBlock[];
		otherFlows: Array<{ id: string; name: string }>;
		salesProducts: Array<{ id: string; name: string; isActive?: boolean }>;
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
		state: flowState,
		stateIdx,
		states,
		initialStateId,
		canToggleEnabled = true,
		toggleDisabledReason,
		outgoingBlocks,
		otherFlows,
		salesProducts,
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

<div class="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
	<div class="flex items-center gap-2 min-w-0">
		<h4 class="text-sm font-bold text-foreground truncate">{flowState.name || 'Estado'}</h4>
		{#if initialStateId === flowState.id}
			<Badge variant="outline" class="text-[10px] border-primary/40 bg-primary/10 text-primary shrink-0">
				Inicio
			</Badge>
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
			<Button
				type="button"
				size="icon"
				variant="ghost"
				class="size-7 text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer"
				onclick={() => onRemoveState(flowState.id)}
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
			onclick={onClose}
		>
			<X class="size-4" />
		</Button>
	</div>
</div>

<div class="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
	<div class="flex items-center justify-between gap-2 rounded-xl border p-2.5 {flowState.enabled
		? 'border-emerald-500/30 bg-emerald-500/5'
		: 'border-dashed border-muted-foreground/50 bg-muted/30'}">
		<div class="min-w-0">
			<span class="block text-xs font-semibold text-foreground">
				{flowState.enabled ? 'Estado activo' : 'Estado deshabilitado'}
			</span>
			<span class="block text-[10px] text-muted-foreground">
				{flowState.enabled
					? 'Visible para el bot y validado en el grafo.'
					: 'Nunca se envía como prompt ni se ejecuta en runtime.'}
			</span>
		</div>
		<button
			type="button"
			disabled={!canToggleEnabled}
			onclick={() => {
				if (canToggleEnabled) onToggleEnabled(flowState.id);
			}}
			title={!canToggleEnabled ? toggleDisabledReason : undefined}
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

	{#if !canToggleEnabled && toggleDisabledReason}
		<p class="text-[11px] text-muted-foreground px-1">
			{toggleDisabledReason}
		</p>
	{/if}

	<div class="space-y-1">
		<Label class="text-xs font-semibold">Nombre del estado</Label>
		<Input bind:value={flowState.name} class="h-8 text-xs font-semibold" />
	</div>

	<!-- Reinicio al principio por inactividad -->
	<div class="space-y-2.5 rounded-xl border border-border bg-muted/15 p-3">
		<div class="flex items-center gap-1.5">
			<RefreshCw class="size-3.5 text-primary" />
			<span class="font-semibold text-foreground">Reinicio al principio</span>
		</div>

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

	<!-- Adjuntos permitidos en este estado -->
	<div class="space-y-2 rounded-xl border border-border bg-muted/15 p-3">
		<span class="block text-xs font-semibold text-foreground">Adjuntos permitidos</span>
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

	<div class="space-y-1.5">
		<Label class="text-xs font-semibold">Tipo de estado</Label>
		<div class="inline-flex w-full rounded-lg border border-border bg-background p-0.5 gap-0.5">
			<button
				type="button"
				onclick={() => (flowState.mode = 'ai')}
				class="flex-1 rounded-md py-1 text-[11px] font-semibold transition-colors cursor-pointer {flowState.mode !== 'static'
					? 'bg-primary text-primary-foreground'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				IA
			</button>
			<button
				type="button"
				onclick={() => (flowState.mode = 'static')}
				class="flex-1 rounded-md py-1 text-[11px] font-semibold transition-colors cursor-pointer {flowState.mode === 'static'
					? 'bg-emerald-600 text-white'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				Estático
			</button>
		</div>
	</div>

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
							onclick={() => (flowState.catalogMode = modeOpt.id as any)}
							class="rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors cursor-pointer {flowState.catalogMode === modeOpt.id
								? 'bg-primary text-primary-foreground'
								: 'text-muted-foreground hover:text-foreground'}"
						>
							{modeOpt.label}
						</button>
					{/each}
				</div>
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

		<div class="space-y-2">
			<span class="font-semibold text-foreground block">Herramientas (Tools)</span>
			<div class="flex flex-wrap gap-1.5">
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
</div>
