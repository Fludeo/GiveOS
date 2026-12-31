<script lang="ts">
	import { Button } from '#lib/components/ui/button';
	import { HoldConfirmButton } from '#lib/components/ui/hold-confirm-button';
	import {
		DRAFT_SCOPE_LABELS,
		type DraftScope,
		type DraftSummaryStatus
	} from '#lib/features/drafts/domain/draft.entity';
	import DraftEntryCard from '#lib/features/drafts/ui/draft-entry-card.svelte';
	import AssistantDraftScopeTabs from '#lib/features/mcp/ui/assistant-draft-scope-tabs.svelte';
	import Bot from '@lucide/svelte/icons/bot';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
	import FileJson from '@lucide/svelte/icons/file-json';
	import Layers from '@lucide/svelte/icons/layers';
	import MessageSquare from '@lucide/svelte/icons/message-square';

	let {
		draftSummary,
		activeDrafts = [],
		mobileActive,
		isDev,
		isMutatingDraft,
		currencySymbol,
		onSelectScope,
		onClearDraft,
		onRemoveEntry,
		onCommitDraft,
		onSwitchToChat
	}: {
		draftSummary: DraftSummaryStatus;
		activeDrafts?: DraftSummaryStatus[];
		mobileActive: boolean;
		isDev: boolean;
		isMutatingDraft: boolean;
		currencySymbol: string;
		onSelectScope?: (scope: DraftScope) => void;
		onClearDraft: () => void;
		onRemoveEntry: (entryId: string) => void;
		onCommitDraft: () => void;
		onSwitchToChat: () => void;
	} = $props();

	let showRawJson = $state(false);
	const scope = $derived(draftSummary.draft.scope ?? 'general');
	const scopeLabel = $derived(DRAFT_SCOPE_LABELS[scope]);
	const headerTitle = $derived(
		scope === 'general'
			? `Borrador Activo (${draftSummary.totalEntries})`
			: `Borrador · ${scopeLabel} (${draftSummary.totalEntries})`
	);
	const confirmLabel = $derived(
		draftSummary.readyToCommit
			? scope === 'general'
				? `Confirmar y Guardar (${draftSummary.totalEntries})`
				: `Confirmar ${scopeLabel} (${draftSummary.totalEntries})`
			: draftSummary.totalEntries === 0
				? 'Agrega datos al borrador para confirmar'
				: `Completa los ${draftSummary.invalidEntriesCount} pendiente(s) para confirmar`
	);
</script>

<!-- Columna Derecha: Vista en Vivo del Borrador (JSONB) -->
<div
	class="{mobileActive
		? 'flex'
		: 'hidden lg:flex'} flex-1 min-h-0 flex-col lg:col-span-5 overflow-hidden bg-card lg:rounded-2xl lg:border lg:border-border lg:shadow-xs"
>
	<div class="shrink-0 flex items-center justify-between gap-2 border-b border-border bg-muted/30 px-4 py-3">
		<div class="flex items-center gap-2 min-w-0">
			<Layers class="size-4 text-primary shrink-0" />
			<div class="min-w-0">
				<h2 class="text-sm font-semibold text-foreground truncate tabular-nums">
					{headerTitle}
				</h2>
				<p class="text-xs text-muted-foreground truncate">
					{draftSummary.validEntriesCount} completas · {draftSummary.invalidEntriesCount} con pendientes
				</p>
			</div>
		</div>

		<div class="flex items-center gap-1 shrink-0">
			{#if isDev}
				<Button
					variant="ghost"
					size="sm"
					onclick={() => (showRawJson = !showRawJson)}
					class="h-8 gap-1 px-2 text-xs cursor-pointer"
				>
					<FileJson class="size-3.5" />
					<span>{showRawJson ? 'Tarjetas' : 'JSON'}</span>
				</Button>
			{/if}
			{#if draftSummary.totalEntries > 0}
				<HoldConfirmButton
					variant="ghost"
					size="icon"
					durationMs={1000}
					onConfirm={onClearDraft}
					disabled={isMutatingDraft}
					class="size-9 sm:size-8"
					title="Mantené presionado para vaciar este borrador"
					aria-label="Vaciar borrador"
					hintToastMessage="Mantené presionado el ícono hasta llenar la barra para vaciar el borrador."
				>
					<Trash2 class="size-4" />
				</HoldConfirmButton>
			{/if}
		</div>
	</div>

	{#if activeDrafts.length > 1 && onSelectScope}
		<div class="shrink-0 border-b border-border/60 bg-background/60 px-3.5 py-2">
			<AssistantDraftScopeTabs
				{activeDrafts}
				selectedScope={scope}
				{onSelectScope}
			/>
		</div>
	{/if}

	<!-- Contenido del Borrador -->
	<div class="flex-1 min-h-0 space-y-3 overflow-y-auto p-3.5 sm:p-4">
		{#if draftSummary.totalEntries === 0}
			<div
				class="flex h-full flex-col items-center justify-center rounded-xl border border-dashed border-border p-6 text-center text-muted-foreground"
			>
				<Bot class="mb-2 size-8 opacity-40" />
				<p class="text-sm font-medium text-foreground">El borrador está vacío</p>
				<p class="mt-1 text-xs max-w-xs">
					Pídele al asistente por chat que agregue insumos, recetas, productos o pedidos.
				</p>
				<Button
					type="button"
					variant="outline"
					size="sm"
					class="mt-4 lg:hidden gap-1.5 cursor-pointer"
					onclick={onSwitchToChat}
				>
					<MessageSquare class="size-3.5" />
					<span>Ir al Chat</span>
				</Button>
			</div>
		{:else if showRawJson && isDev}
			<pre
				class="overflow-auto rounded-xl border border-border bg-muted/50 p-3 font-mono text-xs text-foreground">{JSON.stringify(
					draftSummary.draft.payload,
					null,
					2
				)}</pre>
		{:else}
			{#each draftSummary.draft.payload.entries as entry (entry.entryId)}
				<DraftEntryCard
					{entry}
					draftEntries={draftSummary.draft.payload.entries}
					{currencySymbol}
					onRemove={onRemoveEntry}
				/>
			{/each}
		{/if}
	</div>

	<!-- Pie del Borrador: Botón de Confirmación -->
	<div class="shrink-0 border-t border-border bg-background p-3">
		<Button
			onclick={onCommitDraft}
			disabled={!draftSummary.readyToCommit || isMutatingDraft}
			class="h-11 sm:h-10 w-full gap-2 font-semibold cursor-pointer"
		>
			<CheckCircle2 class="size-4" />
			<span>{confirmLabel}</span>
		</Button>
	</div>
</div>
