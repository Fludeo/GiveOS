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
	import Clock from '@lucide/svelte/icons/clock';
	import Flag from '@lucide/svelte/icons/flag';
	import Hand from '@lucide/svelte/icons/hand';
	import Plus from '@lucide/svelte/icons/plus';
	import Power from '@lucide/svelte/icons/power';
	import Star from '@lucide/svelte/icons/star';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import X from '@lucide/svelte/icons/x';
	import type { TransitionBlock } from './flow-canvas.types';

	interface Props {
		state: AgentFlowState;
		stateIdx: number;
		states: AgentFlowState[];
		initialStateId: string;
		outgoingBlocks: TransitionBlock[];
		activeIncomingToThis: TransitionBlock[];
		otherFlows: Array<{ id: string; name: string }>;
		salesProducts: Array<{ id: string; name: string; isActive?: boolean }>;
		onSetInitialState: (stateId: string) => void;
		onRemoveState: (stateId: string) => void;
		onClose: () => void;
		onToggleEnabled: (stateId: string) => void;
		onDisableIncomingBlocks: (stateId: string) => void;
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
		outgoingBlocks,
		activeIncomingToThis,
		otherFlows,
		salesProducts,
		onSetInitialState,
		onRemoveState,
		onClose,
		onToggleEnabled,
		onDisableIncomingBlocks,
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
			onclick={() => onToggleEnabled(flowState.id)}
			class="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-semibold transition-colors cursor-pointer {flowState.enabled
				? 'border-emerald-500/50 bg-emerald-600 text-white hover:opacity-90'
				: 'border-border bg-background text-muted-foreground hover:text-foreground'}"
		>
			<Power class="size-3" />
			<span>{flowState.enabled ? 'Activo' : 'Inactivo'}</span>
		</button>
	</div>

	{#if !flowState.enabled && activeIncomingToThis.length > 0}
		<div class="flex items-center justify-between gap-2 rounded-xl border border-destructive/40 bg-destructive/5 p-2.5 text-[11px]">
			<span class="text-destructive leading-snug">
				Hay {activeIncomingToThis.length} {activeIncomingToThis.length === 1 ? 'transición activa apuntando' : 'transiciones activas apuntando'} aquí.
			</span>
			<Button
				type="button"
				size="sm"
				variant="outline"
				class="h-7 shrink-0 px-2 text-[10px] border-destructive/40 text-destructive hover:bg-destructive/10 cursor-pointer"
				onclick={() => onDisableIncomingBlocks(flowState.id)}
			>
				Desactivarlas
			</Button>
		</div>
	{/if}

	<div class="space-y-1">
		<Label class="text-xs font-semibold">Nombre del estado</Label>
		<Input bind:value={flowState.name} class="h-8 text-xs font-semibold" />
	</div>

	<!-- Cierre del flujo (End) y política de reinicio -->
	<div class="space-y-2.5 rounded-xl border p-3 {flowState.isEnd
		? 'border-rose-500/40 bg-rose-500/5'
		: 'border-border bg-muted/15'}">
		<div class="flex items-center justify-between gap-2">
			<div class="flex items-center gap-1.5">
				<Flag class="size-3.5 {flowState.isEnd ? 'text-rose-600 dark:text-rose-400' : 'text-muted-foreground'}" />
				<span class="font-semibold text-foreground">Estado de cierre (Fin)</span>
			</div>
			<button
				type="button"
				onclick={() => {
					if (flowState.isEnd) {
						flowState.isEnd = false;
						flowState.endResetMode = undefined;
						flowState.endResetMinutes = undefined;
					} else {
						flowState.isEnd = true;
						flowState.endResetMode = flowState.endResetMode ?? 'manual';
						if (flowState.endResetMode === 'timeout' && !flowState.endResetMinutes) {
							flowState.endResetMinutes = 60;
						}
					}
				}}
				class="inline-flex h-6 items-center gap-1 rounded-md border px-2 text-[10px] font-semibold transition-colors cursor-pointer {flowState.isEnd
					? 'border-rose-500 bg-rose-600 text-white'
					: 'border-border bg-background text-muted-foreground hover:text-foreground'}"
			>
				<span>{flowState.isEnd ? 'Es Fin' : 'Marcar Fin'}</span>
			</button>
		</div>

		{#if flowState.isEnd}
			<div class="space-y-2 pt-1 border-t border-rose-500/20">
				<Label class="text-[11px] font-semibold">¿Cómo se reinicia la conversación?</Label>
				<div class="inline-flex w-full rounded-lg border border-border bg-background p-0.5 gap-0.5">
					<button
						type="button"
						onclick={() => {
							flowState.endResetMode = 'manual';
							flowState.endResetMinutes = undefined;
						}}
						class="flex-1 inline-flex items-center justify-center gap-1 rounded-md py-1 text-[11px] font-semibold transition-colors cursor-pointer {(flowState.endResetMode ?? 'manual') === 'manual'
							? 'bg-rose-600 text-white'
							: 'text-muted-foreground hover:text-foreground'}"
					>
						<Hand class="size-3" />
						<span>Manual</span>
					</button>
					<button
						type="button"
						onclick={() => {
							flowState.endResetMode = 'timeout';
							if (!flowState.endResetMinutes || flowState.endResetMinutes < 1) {
								flowState.endResetMinutes = 60;
							}
						}}
						class="flex-1 inline-flex items-center justify-center gap-1 rounded-md py-1 text-[11px] font-semibold transition-colors cursor-pointer {flowState.endResetMode === 'timeout'
							? 'bg-rose-600 text-white'
							: 'text-muted-foreground hover:text-foreground'}"
					>
						<Clock class="size-3" />
						<span>Por inactividad</span>
					</button>
				</div>

				{#if flowState.endResetMode === 'timeout'}
					<div class="space-y-1.5">
						<Label for="inspector-end-reset-mins" class="text-[11px] text-muted-foreground">
							Reiniciar al pasar (minutos desde último mensaje):
						</Label>
						<div class="flex items-center gap-2">
							<Input
								id="inspector-end-reset-mins"
								type="number"
								min="1"
								step="1"
								value={String(flowState.endResetMinutes ?? 60)}
								oninput={(e) => {
									const v = Number(e.currentTarget.value);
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
									onclick={() => (flowState.endResetMinutes = preset.mins)}
									class="rounded border px-1.5 py-0.5 text-[10px] font-medium transition-colors cursor-pointer {flowState.endResetMinutes === preset.mins
										? 'border-rose-500 bg-rose-500/15 text-rose-700 dark:text-rose-300 font-semibold'
										: 'border-border bg-background text-muted-foreground hover:text-foreground'}"
								>
									{preset.label}
								</button>
							{/each}
						</div>
					</div>
				{:else}
					<p class="text-[10px] text-muted-foreground leading-snug">
						La conversación quedará en este cierre hasta que la reinicies manualmente desde el chat.
					</p>
				{/if}
			</div>
		{:else}
			<p class="text-[10px] text-muted-foreground leading-snug">
				Márcalo como Fin para validar que el flujo cierra correctamente y definir cuándo reiniciar.
			</p>
		{/if}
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
				IA (generativo)
			</button>
			<button
				type="button"
				onclick={() => (flowState.mode = 'static')}
				class="flex-1 rounded-md py-1 text-[11px] font-semibold transition-colors cursor-pointer {flowState.mode === 'static'
					? 'bg-emerald-600 text-white'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				Estático (0 tokens)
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
