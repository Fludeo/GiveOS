<script lang="ts">
	import { BaseEdge, EdgeLabel, getSmoothStepPath, type EdgeProps } from '@xyflow/svelte';
	import GitBranch from '@lucide/svelte/icons/git-branch';
	import ExternalLink from '@lucide/svelte/icons/external-link';

	export interface FlowTransitionEdgeData extends Record<string, unknown> {
		stateId: string;
		transitionId: string;
		when: string;
		isExternal?: boolean;
		highlighted?: boolean;
		labelOffsetX?: number;
		onSelect?: () => void;
	}

	let {
		id,
		sourceX,
		sourceY,
		sourcePosition,
		targetX,
		targetY,
		targetPosition,
		markerEnd,
		selected,
		data
	}: EdgeProps & { data?: FlowTransitionEdgeData } = $props();

	const pathResult = $derived(
		getSmoothStepPath({
			sourceX,
			sourceY,
			sourcePosition,
			targetX,
			targetY,
			targetPosition,
			borderRadius: 12
		})
	);

	const edgePath = $derived(pathResult[0]);
	const labelX = $derived(pathResult[1] + (data?.labelOffsetX ?? 0));
	const labelY = $derived(pathResult[2]);

	const isExternal = $derived(Boolean(data?.isExternal));
	const isHighlighted = $derived(Boolean(data?.highlighted));
	const labelText = $derived(data?.when?.trim() || 'Sin condición definida');

	const edgeStyle = $derived(
		selected
			? 'stroke: var(--primary); stroke-width: 2.4px;'
			: isHighlighted
				? isExternal
					? 'stroke: #f59e0b; stroke-width: 2.25px;'
					: 'stroke: var(--primary); stroke-width: 2.25px;'
				: isExternal
					? 'stroke: #f59e0b; stroke-width: 1.75px;'
					: 'stroke-width: 1.6px;'
	);
</script>

<BaseEdge {id} path={edgePath} {markerEnd} style={edgeStyle} />

<EdgeLabel x={labelX} y={labelY} transparent selectEdgeOnClick>
	<button
		type="button"
		onclick={(e) => {
			e.stopPropagation();
			data?.onSelect?.();
		}}
		class="nodrag nopan pointer-events-auto max-w-[220px] rounded-lg border px-2.5 py-1.5 text-left shadow-sm transition-all cursor-pointer {selected
			? 'border-primary bg-card text-card-foreground ring-2 ring-primary/35 shadow-md'
			: isHighlighted
				? isExternal
					? 'border-amber-500 bg-card text-card-foreground ring-2 ring-amber-500/30 shadow-md'
					: 'border-primary/80 bg-card text-card-foreground ring-2 ring-primary/25 shadow-md'
				: isExternal
					? 'border-amber-500/60 bg-card/95 text-card-foreground hover:border-amber-500 hover:shadow-md'
					: 'border-border bg-card/95 text-card-foreground hover:border-primary/70 hover:shadow-md'}"
		title={labelText}
	>
		<div
			class="flex items-center gap-1 text-[9px] font-semibold uppercase tracking-wider {isExternal
				? 'text-amber-600 dark:text-amber-400'
				: selected || isHighlighted
					? 'text-primary'
					: 'text-muted-foreground'}"
		>
			{#if isExternal}
				<ExternalLink class="size-2.5 shrink-0" />
				<span>Salto a flujo</span>
			{:else}
				<GitBranch class="size-2.5 shrink-0" />
				<span>Transición</span>
			{/if}
		</div>
		<p class="mt-0.5 line-clamp-2 text-[11px] font-medium leading-snug text-foreground">
			{labelText}
		</p>
	</button>
</EdgeLabel>
