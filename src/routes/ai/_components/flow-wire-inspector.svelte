<script lang="ts">
	import type { AgentFlowState } from '#lib/features/ai/domain/agent-flow.entity';
	import { Button } from '#lib/components/ui/button';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import GitBranch from '@lucide/svelte/icons/git-branch';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import X from '@lucide/svelte/icons/x';
	import type { SelectedWire, TransitionBlock } from './flow-canvas.types';

	interface Props {
		wire: SelectedWire;
		wireBlock: TransitionBlock | null;
		states: AgentFlowState[];
		otherFlows: Array<{ id: string; name: string }>;
		onClose: () => void;
		onDisconnectWire: () => void;
		onSelectBlockFromWire: (blockId: string) => void;
	}

	let {
		wire,
		wireBlock,
		states,
		otherFlows,
		onClose,
		onDisconnectWire,
		onSelectBlockFromWire
	}: Props = $props();
</script>

<div class="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
	<div class="flex items-center gap-2">
		<GitBranch class="size-4 text-destructive" />
		<h4 class="text-sm font-bold text-foreground">Conexión seleccionada</h4>
	</div>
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

<div class="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
	<div class="rounded-lg border border-border bg-muted/25 p-3 space-y-2">
		<p class="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
			{wire.kind === 'in' ? 'Entrada a Transición' : 'Salida de Transición'}
		</p>
		<div class="flex items-center gap-2 text-xs font-semibold text-foreground">
			{#if wire.kind === 'in'}
				<span class="truncate">
					{states.find((s) => s.id === wire.sourceStateId)?.name ?? 'Estado'}
				</span>
				<ArrowRight class="size-3.5 shrink-0 text-muted-foreground" />
				<span class="truncate text-primary">Transición</span>
			{:else}
				<span class="truncate text-primary">Transición</span>
				<ArrowRight class="size-3.5 shrink-0 text-muted-foreground" />
				<span class="truncate">
					{#if wireBlock?.targetType === 'flow'}
						Flujo: {otherFlows.find((f) => f.id === wireBlock.targetId)?.name ?? 'Externo'}
					{:else}
						{states.find((s) => s.id === wireBlock?.targetId)?.name ?? 'Destino'}
					{/if}
				</span>
			{/if}
		</div>
		{#if wireBlock?.when}
			<p class="text-[11px] text-muted-foreground italic line-clamp-2">
				"{wireBlock.when}"
			</p>
		{/if}
	</div>

	<p class="text-[11px] text-muted-foreground">
		Desconectar esta línea <strong>no elimina</strong> el bloque de transición; queda suelto en el mapa para reconectarlo cuando quieras.
	</p>
</div>

<div class="flex items-center justify-between gap-2 border-t border-border bg-muted/20 px-4 py-3">
	<Button
		type="button"
		size="sm"
		variant="destructive"
		class="h-8 text-xs gap-1.5 cursor-pointer"
		onclick={onDisconnectWire}
	>
		<Trash2 class="size-3.5" />
		<span>Desconectar línea</span>
	</Button>
	{#if wireBlock}
		<Button
			type="button"
			size="sm"
			variant="outline"
			class="h-8 text-xs cursor-pointer"
			onclick={() => onSelectBlockFromWire(wireBlock.id)}
		>
			Editar bloque
		</Button>
	{/if}
</div>
