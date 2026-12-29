<script lang="ts">
	import type { AgentFlowState } from '#lib/features/ai/domain/agent-flow.entity';
	import { Button } from '#lib/components/ui/button';
	import { HoldConfirmButton } from '#lib/components/ui/hold-confirm-button';
	import { Input } from '#lib/components/ui/input';
	import { Badge } from '#lib/components/ui/badge';
	import Copy from '@lucide/svelte/icons/copy';
	import Play from '@lucide/svelte/icons/play';
	import Power from '@lucide/svelte/icons/power';
	import Star from '@lucide/svelte/icons/star';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import X from '@lucide/svelte/icons/x';

	interface Props {
		flowState: AgentFlowState;
		initialStateId: string;
		canDelete: boolean;
		canToggleEnabled: boolean;
		toggleDisabledReason?: string;
		onTestFromState?: (stateId: string) => void;
		onDuplicateState?: (stateId: string) => void;
		onSetInitialState: (stateId: string) => void;
		onRemoveState: (stateId: string) => void;
		onClose: () => void;
		onToggleEnabled: (stateId: string) => void;
	}

	let {
		flowState,
		initialStateId,
		canDelete,
		canToggleEnabled,
		toggleDisabledReason,
		onTestFromState,
		onDuplicateState,
		onSetInitialState,
		onRemoveState,
		onClose,
		onToggleEnabled
	}: Props = $props();
</script>

<div class="border-b border-border px-4 py-2.5 space-y-2">
	<div class="flex items-center justify-between gap-2">
		<div class="flex items-center gap-1.5 min-w-0 flex-1">
			<Input
				bind:value={flowState.name}
				aria-label="Nombre del estado"
				placeholder="Nombre del estado"
				class="h-7 flex-1 min-w-0 border-transparent bg-transparent px-1.5 -mx-1.5 text-sm font-bold text-foreground shadow-none hover:border-border focus-visible:border-input focus-visible:bg-background"
			/>
			{#if initialStateId === flowState.id}
				<Badge variant="outline" class="text-[10px] border-primary/40 bg-primary/10 text-primary shrink-0">
					Inicio
				</Badge>
			{/if}
		</div>
		<div class="flex items-center gap-1 shrink-0">
			{#if onTestFromState}
				<Button
					type="button"
					size="icon"
					variant="ghost"
					class="size-7 text-primary hover:bg-primary/10 cursor-pointer"
					onclick={() => onTestFromState?.(flowState.id)}
					title="Probar desde este estado"
					aria-label="Probar desde este estado"
				>
					<Play class="size-3.5" />
				</Button>
			{/if}
			{#if onDuplicateState}
				<Button
					type="button"
					size="icon"
					variant="ghost"
					class="size-7 text-muted-foreground hover:text-foreground cursor-pointer"
					onclick={() => onDuplicateState?.(flowState.id)}
					title="Duplicar estado"
					aria-label="Duplicar estado"
				>
					<Copy class="size-3.5" />
				</Button>
			{/if}
			{#if initialStateId !== flowState.id}
				<Button
					type="button"
					size="icon"
					variant="ghost"
					class="size-7 text-muted-foreground hover:text-amber-600 cursor-pointer"
					onclick={() => onSetInitialState(flowState.id)}
					title="Marcar como estado inicial"
					aria-label="Marcar como estado inicial"
				>
					<Star class="size-3.5" />
				</Button>
			{/if}
			{#if canDelete}
				<HoldConfirmButton
					size="icon"
					variant="subtle"
					durationMs={1000}
					class="size-7"
					title="Mantené presionado para eliminar estado"
					aria-label="Eliminar estado"
					onConfirm={() => onRemoveState(flowState.id)}
				>
					<Trash2 class="size-3.5" />
				</HoldConfirmButton>
			{/if}
			<Button
				type="button"
				size="icon"
				variant="ghost"
				class="size-7 text-muted-foreground hover:text-foreground cursor-pointer"
				onclick={onClose}
				aria-label="Cerrar inspector"
			>
				<X class="size-4" />
			</Button>
		</div>
	</div>

	<div class="flex items-center gap-2">
		<div class="inline-flex flex-1 rounded-lg border border-border bg-muted/30 p-0.5 gap-0.5">
			<button
				type="button"
				onclick={() => (flowState.mode = 'ai')}
				class="flex-1 rounded-md py-1 text-[11px] font-semibold transition-colors cursor-pointer {flowState.mode !== 'static'
					? 'bg-primary text-primary-foreground shadow-2xs'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				IA
			</button>
			<button
				type="button"
				onclick={() => (flowState.mode = 'static')}
				class="flex-1 rounded-md py-1 text-[11px] font-semibold transition-colors cursor-pointer {flowState.mode === 'static'
					? 'bg-emerald-600 text-white shadow-2xs'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				Estático
			</button>
		</div>

		<button
			type="button"
			disabled={!canToggleEnabled}
			onclick={() => {
				if (canToggleEnabled) onToggleEnabled(flowState.id);
			}}
			title={!canToggleEnabled
				? toggleDisabledReason
				: flowState.enabled
					? 'Estado activo: clic para deshabilitar'
					: 'Estado deshabilitado: clic para activar'}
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
</div>
