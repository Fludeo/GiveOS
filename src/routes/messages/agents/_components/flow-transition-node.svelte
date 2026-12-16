<script lang="ts">
	import { Handle, Position, type NodeProps } from '@xyflow/svelte';
	import GitBranch from '@lucide/svelte/icons/git-branch';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import Zap from '@lucide/svelte/icons/zap';
	import Power from '@lucide/svelte/icons/power';
	import AlertCircle from '@lucide/svelte/icons/alert-circle';
	import type { AgentFlowTransitionMode } from '#lib/features/ai/domain/agent-flow.entity';

	export interface FlowTransitionNodeData extends Record<string, unknown> {
		when: string;
		enabled?: boolean;
		mode?: AgentFlowTransitionMode;
		patterns?: string[];
		isExternal: boolean;
		highlighted: boolean;
		sourceCount: number;
		hasTarget: boolean;
		issueSeverity?: 'error' | 'warning' | null;
		onToggleEnabled?: () => void;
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
	const isDisabled = $derived(data.enabled === false);
	const isUnconnected = $derived(data.sourceCount === 0 || !data.hasTarget);
	const labelText = $derived(data.when?.trim() || 'Define la condición de esta transición...');
</script>

<div
	class="w-[235px] rounded-xl border bg-card text-card-foreground shadow-sm transition-all {isDisabled
		? selected
			? 'border-dashed border-muted-foreground ring-2 ring-muted-foreground/30 opacity-70'
			: 'border-dashed border-muted-foreground/60 bg-muted/40 opacity-55'
		: selected
			? data.issueSeverity === 'error'
				? 'border-destructive ring-2 ring-destructive/35 shadow-md'
				: isDeterministic
					? 'border-emerald-500 ring-2 ring-emerald-500/35 shadow-md'
					: 'border-primary ring-2 ring-primary/35 shadow-md'
			: data.issueSeverity === 'error'
				? 'border-destructive/80 ring-1 ring-destructive/25'
				: data.highlighted
					? data.isExternal
						? 'border-amber-500 ring-2 ring-amber-500/30 shadow-md'
						: isDeterministic
							? 'border-emerald-500/80 ring-2 ring-emerald-500/25 shadow-md'
							: 'border-primary/80 ring-2 ring-primary/25 shadow-md'
					: isUnconnected
						? 'border-dashed border-muted-foreground/60 bg-card/90'
						: data.isExternal
							? 'border-amber-500/60'
							: isDeterministic
								? 'border-emerald-500/50'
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
							: selected || data.highlighted
								? 'text-primary'
								: 'text-muted-foreground'}"
			>
				{#if data.isExternal}
					<ExternalLink class="size-2.5 shrink-0" />
					<span>Salto a flujo</span>
				{:else if isDeterministic}
					<Zap class="size-2.5 shrink-0" />
					<span>Determinista</span>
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
						onclick={(e) => {
							e.stopPropagation();
							data.onToggleEnabled?.();
						}}
						title={isDisabled ? 'Activar transición' : 'Desactivar transición (no se evalúa)'}
						aria-label={isDisabled ? 'Activar transición' : 'Desactivar transición'}
						class="nodrag nopan inline-flex size-5 items-center justify-center rounded-md border transition-colors cursor-pointer {isDisabled
							? 'border-muted-foreground/40 bg-background text-muted-foreground hover:border-emerald-500 hover:text-emerald-600'
							: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 hover:border-destructive/50 hover:bg-destructive/10 hover:text-destructive dark:text-emerald-400'}"
					>
						<Power class="size-2.5" />
					</button>
				{/if}
			</div>
		</div>

		<p class="line-clamp-2 text-[11px] font-medium leading-snug {isDisabled ? 'text-muted-foreground line-through' : 'text-foreground'}">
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
</div>
