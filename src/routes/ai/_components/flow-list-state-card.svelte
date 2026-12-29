<script lang="ts">
	import type { AgentFlowState } from '#lib/features/ai/domain/agent-flow.entity';
	import { Card, CardContent } from '#lib/components/ui/card';
	import { Button } from '#lib/components/ui/button';
	import { Badge } from '#lib/components/ui/badge';
	import type { StatePresetId, TransitionBlock } from './flow-canvas.types';
	import Bot from '@lucide/svelte/icons/bot';
	import MessageSquareText from '@lucide/svelte/icons/message-square-text';
	import ShoppingCart from '@lucide/svelte/icons/shopping-cart';
	import Hand from '@lucide/svelte/icons/hand';
	import Plus from '@lucide/svelte/icons/plus';
	import Copy from '@lucide/svelte/icons/copy';
	import Pencil from '@lucide/svelte/icons/pencil';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import Wrench from '@lucide/svelte/icons/wrench';
	import Zap from '@lucide/svelte/icons/zap';
	import X from '@lucide/svelte/icons/x';

	let {
		state: st,
		isStart,
		outgoing,
		allStates,
		otherFlows,
		isQuickAdding,
		onSelectState,
		onDuplicateState,
		onSelectBlock,
		onOpenQuickAdd,
		onCloseQuickAdd,
		onQuickAddPreset,
		onCreateManualTransition
	}: {
		state: AgentFlowState;
		isStart: boolean;
		outgoing: TransitionBlock[];
		allStates: AgentFlowState[];
		otherFlows: Array<{ id: string; name: string }>;
		isQuickAdding: boolean;
		onSelectState: (stateId: string) => void;
		onDuplicateState: (stateId: string) => void;
		onSelectBlock: (blockId: string) => void;
		onOpenQuickAdd: (stateId: string) => void;
		onCloseQuickAdd: () => void;
		onQuickAddPreset: (stateId: string, preset: StatePresetId) => void;
		onCreateManualTransition: (stateId: string) => void;
	} = $props();

	const isStatic = $derived(st.mode === 'static');
	const hooksCount = $derived(
		(st.onEnter?.length ?? 0) + (st.onExit?.length ?? 0) + (st.onMessage?.length ?? 0)
	);
</script>

<Card class="border-border shadow-2xs transition-colors hover:border-primary/40 {st.enabled === false ? 'opacity-65 border-dashed' : ''}">
	<CardContent class="p-4 space-y-3 text-xs">
		<div class="flex items-start justify-between gap-2">
			<div class="min-w-0 space-y-1">
				<div class="flex flex-wrap items-center gap-1.5">
					{#if isStatic}
						<MessageSquareText class="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
					{:else}
						<Bot class="size-3.5 shrink-0 text-primary" />
					{/if}
					<button
						type="button"
						onclick={() => onSelectState(st.id)}
						class="truncate text-left text-sm font-bold text-foreground hover:text-primary cursor-pointer"
					>
						{st.name || 'Sin nombre'}
					</button>
					{#if isStart}
						<Badge variant="default" class="text-[10px]">Inicio</Badge>
					{/if}
					<Badge
						variant="outline"
						class="text-[10px] {isStatic
							? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
							: 'border-primary/35 bg-primary/10 text-primary'}"
					>
						{isStatic ? 'Estático' : 'IA'}
					</Badge>
					{#if st.enabled === false}
						<Badge variant="secondary" class="text-[10px]">Inactivo</Badge>
					{/if}
				</div>
				<p class="line-clamp-2 text-[11px] leading-relaxed text-muted-foreground {isStatic ? 'italic' : ''}">
					{isStatic
						? st.staticMessage || 'Sin mensaje fijo definido.'
						: st.objective || 'Sin objetivo definido.'}
				</p>
			</div>

			<div class="flex items-center gap-1 shrink-0">
				<Button
					type="button"
					size="icon"
					variant="ghost"
					class="size-8 cursor-pointer"
					onclick={() => onDuplicateState(st.id)}
					title="Duplicar estado"
					aria-label="Duplicar estado {st.name}"
				>
					<Copy class="size-3.5" />
				</Button>
				<Button
					type="button"
					size="sm"
					variant="secondary"
					class="h-8 gap-1 px-2.5 text-xs font-semibold cursor-pointer"
					onclick={() => onSelectState(st.id)}
				>
					<Pencil class="size-3" />
					<span>Editar</span>
				</Button>
			</div>
		</div>

		<div class="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
			{#if !isStatic}
				<span class="inline-flex items-center gap-1 rounded-md border border-border bg-muted/30 px-2 py-0.5">
					<Wrench class="size-3" />
					{st.allowedTools.length} tools
				</span>
			{/if}
			<span class="inline-flex items-center gap-1 rounded-md border border-border bg-muted/30 px-2 py-0.5">
				<Zap class="size-3" />
				{hooksCount} acciones
			</span>
			<span class="inline-flex items-center gap-1 rounded-md border border-border bg-muted/30 px-2 py-0.5">
				<ArrowRight class="size-3" />
				{outgoing.length} {outgoing.length === 1 ? 'salto' : 'saltos'}
			</span>
		</div>

		{#if outgoing.length > 0}
			<div class="flex flex-wrap gap-1.5 border-t border-border/60 pt-2.5">
				{#each outgoing as ob (ob.id)}
					{@const destName =
						ob.targetType === 'flow'
							? `Flujo: ${otherFlows.find((f) => f.id === ob.targetId)?.name ?? 'Externo'}`
							: ob.targetType === 'state'
								? (allStates.find((s) => s.id === ob.targetId)?.name ?? 'Estado')
								: 'Sin destino'}
					<button
						type="button"
						onclick={() => onSelectBlock(ob.id)}
						class="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer {ob.mode === 'manual'
							? 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300'
							: ob.mode === 'deterministic'
								? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
								: 'border-border bg-background text-foreground hover:border-primary'}"
						title={ob.when}
					>
						<ArrowRight class="size-3 shrink-0" />
						<span class="truncate max-w-[200px]">{ob.buttonLabel || destName}</span>
					</button>
				{/each}
			</div>
		{/if}

		<div class="border-t border-border/60 pt-2">
			{#if isQuickAdding}
				<div class="space-y-1.5">
					<div class="flex items-center justify-between">
						<span class="text-[10px] font-semibold uppercase tracking-wider text-primary">
							Agregar siguiente paso
						</span>
						<button
							type="button"
							onclick={onCloseQuickAdd}
							class="text-muted-foreground hover:text-foreground cursor-pointer"
							aria-label="Cerrar"
						>
							<X class="size-3.5" />
						</button>
					</div>
					<div class="grid grid-cols-2 gap-1.5">
						<button
							type="button"
							onclick={() => onQuickAddPreset(st.id, 'ai_chat')}
							class="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2 py-1.5 text-[11px] font-medium hover:border-primary cursor-pointer"
						>
							<Bot class="size-3.5 text-primary" />
							<span>Estado IA</span>
						</button>
						<button
							type="button"
							onclick={() => onQuickAddPreset(st.id, 'ai_order')}
							class="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2 py-1.5 text-[11px] font-medium hover:border-primary cursor-pointer"
						>
							<ShoppingCart class="size-3.5 text-primary" />
							<span>Tomar pedido</span>
						</button>
						<button
							type="button"
							onclick={() => onQuickAddPreset(st.id, 'static_message')}
							class="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2 py-1.5 text-[11px] font-medium hover:border-primary cursor-pointer"
						>
							<MessageSquareText class="size-3.5 text-emerald-600" />
							<span>Mensaje fijo</span>
						</button>
						<button
							type="button"
							onclick={() => onCreateManualTransition(st.id)}
							class="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2 py-1.5 text-[11px] font-medium hover:border-primary cursor-pointer"
						>
							<Hand class="size-3.5 text-amber-600" />
							<span>Botón manual</span>
						</button>
					</div>
				</div>
			{:else}
				<Button
					type="button"
					size="sm"
					variant="ghost"
					class="h-7 gap-1 px-2 text-[11px] text-primary hover:bg-primary/10 cursor-pointer"
					onclick={() => onOpenQuickAdd(st.id)}
				>
					<Plus class="size-3" />
					<span>Siguiente paso</span>
				</Button>
			{/if}
		</div>
	</CardContent>
</Card>
