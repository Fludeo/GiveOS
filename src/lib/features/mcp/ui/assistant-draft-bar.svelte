<script lang="ts">
	import { Button } from '#lib/components/ui/button';
	import { getDraftEntryTitle } from '#lib/features/drafts/domain/draft-display';
	import {
		DRAFT_SCOPE_LABELS,
		type DraftScope,
		type DraftSummaryStatus
	} from '#lib/features/drafts/domain/draft.entity';
	import AssistantDraftScopeTabs from './assistant-draft-scope-tabs.svelte';
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
	import AlertCircle from '@lucide/svelte/icons/alert-circle';
	import Loader2 from '@lucide/svelte/icons/loader-2';
	import Eye from '@lucide/svelte/icons/eye';

	let {
		activeDrafts,
		focusedDraft,
		selectedScope,
		committingDraft = false,
		onSelectScope,
		onReview,
		onCommit
	}: {
		activeDrafts: DraftSummaryStatus[];
		focusedDraft: DraftSummaryStatus | null;
		selectedScope: DraftScope | null;
		committingDraft?: boolean;
		onSelectScope: (scope: DraftScope) => void;
		onReview: () => void;
		onCommit: () => void;
	} = $props();

	const scopeLabel = $derived(
		focusedDraft ? DRAFT_SCOPE_LABELS[focusedDraft.draft.scope] : 'Borrador'
	);
	const singleEntryTitle = $derived.by(() => {
		const entries = focusedDraft?.draft.payload.entries ?? [];
		if (entries.length === 1) return getDraftEntryTitle(entries[0]);
		return null;
	});
	const titleText = $derived.by(() => {
		if (!focusedDraft) return '';
		if (focusedDraft.readyToCommit) {
			if (singleEntryTitle) return `${singleEntryTitle} — listo`;
			return `${scopeLabel} listo · ${focusedDraft.totalEntries} ${focusedDraft.totalEntries === 1 ? 'cambio' : 'cambios'}`;
		}
		return `${scopeLabel} · ${focusedDraft.invalidEntriesCount} ${focusedDraft.invalidEntriesCount === 1 ? 'pendiente' : 'pendientes'}`;
	});
	const subtitleText = $derived.by(() => {
		if (!focusedDraft) return '';
		if (focusedDraft.readyToCommit) {
			return 'Confirmación directa (sin consumo de créditos IA)';
		}
		const firstPending = focusedDraft.pendingQuestionsSummary[0];
		return firstPending
			? `Falta completar: ${firstPending.label}`
			: 'Revisá los campos faltantes antes de confirmar';
	});
</script>

{#if activeDrafts.length > 0 && focusedDraft}
	<div class="space-y-1.5" role="region" aria-label="Borrador pendiente">
		{#if activeDrafts.length > 1}
			<AssistantDraftScopeTabs
				{activeDrafts}
				selectedScope={selectedScope ?? focusedDraft.draft.scope}
				{onSelectScope}
				compact={true}
			/>
		{/if}

		<div
			class="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between rounded-2xl border px-3.5 py-2.5 shadow-2xs transition-colors {focusedDraft.readyToCommit
				? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200'
				: 'border-amber-500/35 bg-amber-500/10 text-amber-900 dark:text-amber-200'}"
		>
			<div class="flex items-start sm:items-center gap-2.5 min-w-0">
				{#if focusedDraft.readyToCommit}
					<CheckCircle2
						class="size-4 shrink-0 mt-0.5 sm:mt-0 text-emerald-600 dark:text-emerald-400"
					/>
				{:else}
					<AlertCircle
						class="size-4 shrink-0 mt-0.5 sm:mt-0 text-amber-600 dark:text-amber-400"
					/>
				{/if}
				<div class="min-w-0">
					<p class="truncate text-xs font-semibold leading-snug">{titleText}</p>
					<p class="truncate text-[11px] opacity-80 leading-snug">{subtitleText}</p>
				</div>
			</div>

			<div class="flex items-center gap-1.5 shrink-0 sm:pl-2">
				<Button
					type="button"
					variant="outline"
					size="sm"
					onclick={onReview}
					class="h-9 sm:h-8 flex-1 sm:flex-none gap-1.5 rounded-xl bg-background/80 px-3 text-xs font-medium text-foreground hover:bg-background cursor-pointer"
				>
					<Eye class="size-3.5" />
					<span>Revisar</span>
				</Button>
				{#if focusedDraft.readyToCommit}
					<Button
						type="button"
						variant="default"
						size="sm"
						onclick={onCommit}
						disabled={committingDraft}
						class="h-9 sm:h-8 flex-1 sm:flex-none gap-1.5 rounded-xl px-3 text-xs font-semibold cursor-pointer"
					>
						{#if committingDraft}
							<Loader2 class="size-3.5 animate-spin" />
							<span>Confirmando...</span>
						{:else}
							<CheckCircle2 class="size-3.5" />
							<span>Confirmar</span>
						{/if}
					</Button>
				{/if}
			</div>
		</div>
	</div>
{/if}
