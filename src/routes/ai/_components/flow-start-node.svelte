<script lang="ts">
	import { Handle, Position, type NodeProps } from '@xyflow/svelte';
	import Play from '@lucide/svelte/icons/play';

	export interface FlowStartNodeData extends Record<string, unknown> {
		direction?: 'TB' | 'LR' | 'BT' | 'RL';
	}

	let { data }: NodeProps & { data?: FlowStartNodeData } = $props();

	const sourcePos = $derived(
		data?.direction === 'LR'
			? Position.Right
			: data?.direction === 'RL'
				? Position.Left
				: data?.direction === 'BT'
					? Position.Top
					: Position.Bottom
	);
</script>

<div
	class="inline-flex items-center gap-2 rounded-full border-2 border-primary bg-primary px-4 py-2 text-xs font-bold text-primary-foreground shadow-md select-none"
>
	<Play class="size-3.5 fill-current" />
	<span>Inicio</span>

	<Handle
		type="source"
		position={sourcePos}
		class="!size-3 !border-2 !border-background !bg-primary"
	/>
</div>
