<script lang="ts">
	import { Handle, Position, type NodeProps } from '@xyflow/svelte';
	import GitBranch from '@lucide/svelte/icons/git-branch';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import Zap from '@lucide/svelte/icons/zap';
	import Hand from '@lucide/svelte/icons/hand';
	import Power from '@lucide/svelte/icons/power';
	import AlertCircle from '@lucide/svelte/icons/alert-circle';
	import Bot from '@lucide/svelte/icons/bot';
	import MessageSquareText from '@lucide/svelte/icons/message-square-text';
	import Plus from '@lucide/svelte/icons/plus';
	import type {
		AgentFlowStateMode,
		AgentFlowTransitionMode
	} from '#lib/features/ai/domain/agent-flow.entity';

	export interface FlowTransitionNodeData extends Record<string, unknown> {
		when: string;
		enabled?: boolean;
		canToggleEnabled?: boolean;
		toggleDisabledReason?: string;
		mode?: AgentFlowTransitionMode;
		patterns?: string[];
		buttonLabel?: string;
		isExternal: boolean;
		highlighted: boolean;
		sourceCount: number;
		hasTarget: boolean;
		issueSeverity?: 'error' | 'warning' | null;
		onToggleEnabled?: () => void;
		onCreateTargetState?: (mode: AgentFlowStateMode) => void;
		direction?: 'TB' | 'LR' | 'BT' | 'RL';
	}

	let { data, selected }: NodeProps & { data: FlowTransitionNodeData } = $props();

	const targetPos = $derived(
		data.direction === 'LR'
			? Position.Left
			: data.direction === 'RL'
				? Position.Right
				: data.direction === 'BT'
					? Position.Bottom
					: Position.Top
	);
	const sourcePos = $derived(
		data.direction === 'LR'
			? Position.Right
			: data.direction === 'RL'
				? Position.Left
				: data.direction === 'BT'
					? Position.Top
					: Position.Bottom
	);

	const isDeterministic = $derived(data.mode === 'deterministic');
	const isManual = $derived(data.mode === 'manual');
	const isDisabled = $derived(data.enabled === false);
	const canToggle = $derived(data.canToggleEnabled !== false);
	const isUnconnected = $derived(data.sourceCount === 0 || !data.hasTarget);
	const labelText = $derived(
		isManual
			? data.buttonLabel?.trim() || data.when?.trim() || 'Etiqueta del botón manual...'
			: data.when?.trim() || 'Define la condición de esta transición...'
	);

	let menuOpen = $state(false);
	let containerEl = $state<HTMLDivElement | null>(null);

	$effect(() => {
		if (data.hasTarget && menuOpen) {
			menuOpen = false;
		}
	});

	$effect(() => {
		if (!menuOpen) return;

		function handlePointerDown(event: PointerEvent) {
			if (containerEl && event.target instanceof Node && !containerEl.contains(event.target)) {
				menuOpen = false;
			}
		}

		function handleKeyDown(event: KeyboardEvent) {
			if (event.key === 'Escape') {
				menuOpen = false;
			}
		}

		window.addEventListener('pointerdown', handlePointerDown, true);
		window.addEventListener('keydown', handleKeyDown);
		return () => {
			window.removeEventListener('pointerdown', handlePointerDown, true);
			window.removeEventListener('keydown', handleKeyDown);
		};
	});
</script>

<div
	bind:this={containerEl}
	class="group relative w-[235px] rounded-xl border bg-card text-card-foreground shadow-sm transition-all {isDisabled
		? selected
			? 'border-dashed border-muted-foreground ring-2 ring-muted-foreground/30 opacity-70'
			: 'border-dashed border-muted-foreground/60 bg-muted/40 opacity-55'
		: selected
			? data.issueSeverity === 'error'
				? 'border-destructive ring-2 ring-destructive/35 shadow-md'
				: isDeterministic
					? 'border-emerald-500 ring-2 ring-emerald-500/35 shadow-md'
					: isManual
						? 'border-violet-500 ring-2 ring-violet-500/35 shadow-md'
						: 'border-primary ring-2 ring-primary/35 shadow-md'
			: data.issueSeverity === 'error'
				? 'border-destructive/80 ring-1 ring-destructive/25'
				: data.highlighted
					? data.isExternal
						? 'border-amber-500 ring-2 ring-amber-500/30 shadow-md'
						: isDeterministic
							? 'border-emerald-500/80 ring-2 ring-emerald-500/25 shadow-md'
							: isManual
								? 'border-violet-500/80 ring-2 ring-violet-500/25 shadow-md'
								: 'border-primary/80 ring-2 ring-primary/25 shadow-md'
					: isUnconnected
						? 'border-dashed border-muted-foreground/60 bg-card/90'
						: data.isExternal
							? 'border-amber-500/60'
							: isDeterministic
								? 'border-emerald-500/50'
								: isManual
									? 'border-violet-500/50'
									: 'border-border'}"
>
	<Handle
		type="target"
		position={targetPos}
		class="!size-3 !border-2 !border-background !bg-muted-foreground"
	/>

	<div class="space-y-1.5 p-2.5">
		<div class="flex items-center justify-between gap-1.5">
			<div
				class="flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider {isDisabled
					? 'text-muted-foreground'
					: data.isExternal
						? 'text-amber-600 dark:text-amber-400'
						: isDeterministic
							? 'text-emerald-600 dark:text-emerald-400'
							: isManual
								? 'text-violet-600 dark:text-violet-400'
								: selected || data.highlighted
									? 'text-primary'
									: 'text-muted-foreground'}"
			>
				{#if data.isExternal}
					<ExternalLink class="size-2.5 shrink-0" />
					<span>Salto a flujo</span>
				{:else if isDeterministic}
					<Zap class="size-2.5 shrink-0" />
					<span>Regla</span>
				{:else if isManual}
					<Hand class="size-2.5 shrink-0" />
					<span>Manual</span>
				{:else}
					<GitBranch class="size-2.5 shrink-0" />
					<span>Transición IA</span>
				{/if}
			</div>

			<div class="flex items-center gap-1 shrink-0">
				{#if !isDisabled && data.issueSeverity === 'error'}
					<span
						class="inline-flex items-center rounded bg-destructive/15 px-1 py-0.5 text-[9px] font-semibold text-destructive"
						title="Error de coherencia en esta transición"
					>
						<AlertCircle class="size-2.5" />
					</span>
				{/if}
				{#if isDisabled}
					<span class="rounded bg-muted px-1.5 py-0.5 text-[9px] font-semibold text-muted-foreground">
						Inactiva
					</span>
				{:else if isUnconnected}
					<span class="rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-amber-700 dark:text-amber-300">
						Sin conectar
					</span>
				{:else if data.sourceCount > 1}
					<span class="rounded bg-primary/10 px-1.5 py-0.5 text-[9px] font-semibold text-primary">
						Compartida ({data.sourceCount})
					</span>
				{/if}
				{#if data.onToggleEnabled}
					<button
						type="button"
						disabled={!canToggle}
						onclick={(e) => {
							e.stopPropagation();
							if (canToggle) data.onToggleEnabled?.();
						}}
						title={!canToggle
							? (data.toggleDisabledReason || 'Conecta origen activo y destino para activar')
							: isDisabled
								? 'Activar transición'
								: 'Desactivar transición y su rama'}
						aria-label={isDisabled ? 'Activar transición' : 'Desactivar transición'}
						aria-pressed={!isDisabled}
						class="nodrag nopan relative inline-flex h-4 w-7 shrink-0 items-center rounded-full border transition-colors {!canToggle
							? 'border-border bg-muted/60 opacity-45 cursor-not-allowed'
							: !isDisabled
								? 'border-emerald-600/40 bg-emerald-500 cursor-pointer'
								: 'border-muted-foreground/30 bg-muted-foreground/25 hover:bg-muted-foreground/35 cursor-pointer'}"
					>
						<span
							class="pointer-events-none inline-block size-3 rounded-full bg-white shadow-xs transition-transform {!isDisabled
								? 'translate-x-3.5'
								: 'translate-x-0.5'}"
						></span>
					</button>
				{/if}
			</div>
		</div>

		<p class="line-clamp-2 text-[11px] font-medium leading-snug {isDisabled ? 'text-muted-foreground' : 'text-foreground'}">
			{labelText}
		</p>

		{#if isDeterministic && data.patterns && data.patterns.length > 0}
			<div class="flex flex-wrap gap-1 pt-0.5">
				{#each data.patterns.slice(0, 4) as pat (pat)}
					<span class="rounded bg-emerald-500/15 px-1.5 py-0 text-[9px] leading-4 font-mono text-emerald-700 dark:text-emerald-300">
						{pat}
					</span>
				{/each}
				{#if data.patterns.length > 4}
					<span class="text-[9px] text-muted-foreground">+{data.patterns.length - 4}</span>
				{/if}
			</div>
		{/if}
	</div>

	<Handle
		type="source"
		position={sourcePos}
		class="!size-3 !border-2 !border-background {isDisabled ? '!bg-muted-foreground' : data.isExternal ? '!bg-amber-500' : '!bg-primary'}"
	/>

	{#if !data.isExternal && !data.hasTarget && data.onCreateTargetState}
		{@const menuPosClass =
			data.direction === 'LR'
				? 'top-1/2 -translate-y-1/2 left-full pl-3.5'
				: data.direction === 'RL'
					? 'top-1/2 -translate-y-1/2 right-full pr-3.5'
					: data.direction === 'BT'
						? 'left-1/2 -translate-x-1/2 bottom-full pb-3.5'
						: 'left-1/2 -translate-x-1/2 top-full pt-3.5'}
		{@const popoverPosClass =
			data.direction === 'LR'
				? 'top-1/2 -translate-y-1/2 left-full ml-2'
				: data.direction === 'RL'
					? 'top-1/2 -translate-y-1/2 right-full mr-2'
					: data.direction === 'BT'
						? 'left-1/2 -translate-x-1/2 bottom-full mb-2'
						: 'left-1/2 -translate-x-1/2 top-full mt-2'}
		<div
			class="nodrag nopan absolute z-30 transition-opacity {menuPosClass} {menuOpen || selected
				? 'opacity-100 pointer-events-auto'
				: 'opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto'}"
		>
			<div class="relative">
				<button
					type="button"
					title="Agregar estado destino"
					aria-label="Agregar estado destino"
					aria-expanded={menuOpen}
					onclick={(e) => {
						e.stopPropagation();
						menuOpen = !menuOpen;
					}}
					class="inline-flex size-6 items-center justify-center rounded-full border border-primary/40 bg-card text-primary shadow-sm transition-colors hover:bg-primary hover:text-primary-foreground cursor-pointer {menuOpen
						? 'bg-primary text-primary-foreground'
						: ''}"
				>
					<Plus class="size-3.5" />
				</button>

				{#if menuOpen}
					<div
						class="absolute z-40 flex min-w-[145px] flex-col gap-0.5 rounded-xl border border-border bg-card/95 backdrop-blur-md p-1 shadow-lg whitespace-nowrap {popoverPosClass}"
					>
						<button
							type="button"
							onclick={(e) => {
								e.stopPropagation();
								menuOpen = false;
								data.onCreateTargetState?.('ai');
							}}
							class="inline-flex items-center gap-2 rounded-lg px-2 py-1.5 text-[11px] font-semibold text-primary hover:bg-primary/10 transition-colors cursor-pointer"
						>
							<Bot class="size-3.5 shrink-0" />
							<span>Estado IA</span>
						</button>
						<button
							type="button"
							onclick={(e) => {
								e.stopPropagation();
								menuOpen = false;
								data.onCreateTargetState?.('static');
							}}
							class="inline-flex items-center gap-2 rounded-lg px-2 py-1.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 transition-colors cursor-pointer"
						>
							<MessageSquareText class="size-3.5 shrink-0" />
							<span>Mensaje fijo</span>
						</button>
					</div>
				{/if}
			</div>
		</div>
	{/if}
</div>
