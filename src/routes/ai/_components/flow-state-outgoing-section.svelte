<script lang="ts">
	import type { AgentFlowState } from '#lib/features/ai/domain/agent-flow.entity';
	import { Button } from '#lib/components/ui/button';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Plus from '@lucide/svelte/icons/plus';
	import type { TransitionBlock } from './flow-canvas.types';

	interface Props {
		flowStateId: string;
		outgoingBlocks: TransitionBlock[];
		states: AgentFlowState[];
		otherFlows: Array<{ id: string; name: string }>;
		onQuickAddNextStep?: (stateId: string) => void;
		onCreateTransition: (stateId: string) => void;
		onSelectTransitionBlock: (blockId: string) => void;
	}

	let {
		flowStateId,
		outgoingBlocks,
		states,
		otherFlows,
		onQuickAddNextStep,
		onCreateTransition,
		onSelectTransitionBlock
	}: Props = $props();
</script>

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
					onclick={() => onQuickAddNextStep?.(flowStateId)}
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
				onclick={() => onCreateTransition(flowStateId)}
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
