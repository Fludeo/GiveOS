<script lang="ts">
	import { Button } from '#lib/components/ui/button';
	import { HoldConfirmButton } from '#lib/components/ui/hold-confirm-button';
	import { Badge } from '#lib/components/ui/badge';
	import type { DraftSummaryStatus } from '#lib/features/drafts/domain/draft.entity';
	import DraftEntryCard from '#lib/features/drafts/ui/draft-entry-card.svelte';
	import Layers from '@lucide/svelte/icons/layers';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import X from '@lucide/svelte/icons/x';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';

	interface Props {
		draftSummary: DraftSummaryStatus;
		loadingDraft: boolean;
		committingDraft: boolean;
		currencySymbol?: string;
		onRefresh: () => void;
		onAction: (action: 'commit' | 'clear' | 'remove_entry', entryId?: string) => void;
		onClose: () => void;
	}

	let {
		draftSummary,
		loadingDraft,
		committingDraft,
		currencySymbol = '$',
		onRefresh,
		onAction,
		onClose
	}: Props = $props();

	const draftEntries = $derived(draftSummary?.draft?.payload?.entries ?? []);
	const draftCount = $derived(draftSummary?.totalEntries ?? 0);
	const validCount = $derived(draftEntries.filter((e) => e.isValid).length);
	const pendingCount = $derived(draftEntries.length - validCount);
</script>

<div class="flex h-full flex-col bg-muted/15" role="region" aria-label="Borrador de cambios">
	<div class="flex min-h-12 shrink-0 items-center justify-between border-b border-border/60 px-4 py-2">
		<div class="flex items-center gap-2 min-w-0">
			<Layers class="size-4 text-primary shrink-0" />
			<div class="min-w-0">
				<div class="flex items-center gap-1.5">
					<span class="text-xs font-semibold text-foreground">Borrador</span>
					<Badge variant="outline" class="text-[10px]">{draftCount}</Badge>
				</div>
				{#if draftCount > 0}
					<p class="text-[10px] text-muted-foreground truncate">
						{#if pendingCount > 0}
							{validCount} {validCount === 1 ? 'listo' : 'listos'} · {pendingCount} {pendingCount === 1 ? 'pendiente' : 'pendientes'}
						{:else}
							{validCount} {validCount === 1 ? 'cambio listo' : 'cambios listos'}
						{/if}
					</p>
				{/if}
			</div>
		</div>
		<div class="flex items-center gap-1 shrink-0">
			<Button
				type="button"
				variant="ghost"
				size="icon"
				class="size-7 cursor-pointer"
				onclick={onRefresh}
				disabled={loadingDraft}
				title="Actualizar borrador"
				aria-label="Actualizar borrador"
			>
				<RefreshCw class="size-3.5 {loadingDraft ? 'animate-spin' : ''}" />
			</Button>
			<Button
				type="button"
				variant="ghost"
				size="icon"
				class="size-7 cursor-pointer"
				onclick={onClose}
				title="Ocultar borrador"
				aria-label="Ocultar borrador"
			>
				<X class="size-3.5" />
			</Button>
		</div>
	</div>

	<div class="flex-1 overflow-y-auto p-3 space-y-2.5 text-xs">
		{#each draftEntries as entry (entry.entryId)}
			<DraftEntryCard
				{entry}
				{currencySymbol}
				compact={true}
				onRemove={(id) => onAction('remove_entry', id)}
			/>
		{/each}
	</div>

	<div class="flex shrink-0 items-center gap-2 border-t border-border/60 bg-background/80 px-3.5 pt-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))]">
		<HoldConfirmButton
			variant="outline"
			size="sm"
			durationMs={1000}
			hintLabel="Mantené..."
			class="h-9 text-xs gap-1"
			title="Mantené presionado para vaciar el borrador"
			onConfirm={() => onAction('clear')}
			disabled={committingDraft}
		>
			<Trash2 class="size-3.5" />
			<span>Vaciar</span>
		</HoldConfirmButton>
		<Button
			type="button"
			size="sm"
			class="h-9 flex-1 text-xs cursor-pointer"
			onclick={() => onAction('commit')}
			disabled={committingDraft || !draftSummary.readyToCommit}
		>
			<CheckCircle2 class="size-3.5 mr-1" />
			{committingDraft ? 'Guardando...' : 'Confirmar todo'}
		</Button>
	</div>
</div>
