<script lang="ts">
	import { Handle, Position, type NodeProps } from '@xyflow/svelte';
	import ExternalLink from '@lucide/svelte/icons/external-link';

	export interface FlowExternalNodeData extends Record<string, unknown> {
		flowName: string;
		targetFlowId?: string;
		onOpenExternalFlow?: (flowId: string) => void;
		direction?: 'TB' | 'LR' | 'BT' | 'RL';
	}

	let { data, selected }: NodeProps & { data: FlowExternalNodeData } = $props();

	const targetPos = $derived(
		data.direction === 'LR'
			? Position.Left
			: data.direction === 'RL'
				? Position.Right
				: data.direction === 'BT'
					? Position.Bottom
					: Position.Top
	);
</script>

<div
	class="w-[220px] rounded-xl border-2 border-dashed bg-amber-500/10 px-3 py-2.5 text-card-foreground shadow-xs transition-all {selected
		? 'border-amber-500 ring-2 ring-amber-500/30'
		: 'border-amber-500/60'}"
>
	<Handle
		type="target"
		position={targetPos}
		class="!size-3 !border-2 !border-background !bg-amber-500"
	/>

	<div class="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-300">
		<ExternalLink class="size-3 shrink-0" />
		<span>Salto a otro flujo</span>
	</div>
	<p class="mt-1 truncate text-xs font-bold text-foreground">
		{data.flowName}
	</p>
	{#if data.targetFlowId && data.onOpenExternalFlow}
		<button
			type="button"
			onclick={(e) => {
				e.stopPropagation();
				if (data.targetFlowId) data.onOpenExternalFlow?.(data.targetFlowId);
			}}
			class="nodrag nopan mt-2 inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-background/80 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-500/20 transition-colors cursor-pointer"
		>
			<span>Abrir →</span>
		</button>
	{/if}
</div>
