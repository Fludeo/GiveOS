<script lang="ts">
	import { fade, fly } from 'svelte/transition';
	import { flip } from 'svelte/animate';
	import { cubicOut } from 'svelte/easing';
	import { Button } from '#lib/components/ui/button';
	import { HoldConfirmButton } from '#lib/components/ui/hold-confirm-button';
	import {
		DRAFT_SCOPE_LABELS,
		type DraftSummaryStatus
	} from '#lib/features/drafts/domain/draft.entity';
	import DraftEntryCard from '#lib/features/drafts/ui/draft-entry-card.svelte';
	import {
		makeDraftCardKey,
		type AnchoredDraftScopeGroup
	} from '../domain/assistant-draft-anchors';
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
	import AlertCircle from '@lucide/svelte/icons/alert-circle';
	import Loader2 from '@lucide/svelte/icons/loader-2';
	import Eye from '@lucide/svelte/icons/eye';
	import Trash2 from '@lucide/svelte/icons/trash-2';

	let {
		group,
		currencySymbol = '$',
		highlightedCardKey = null,
		committingDraft = false,
		reviewOpen = false,
		hideReviewOnDesktop = false,
		animateEntrance = false,
		onRemoveEntry,
		onReview,
		onCommit,
		onClear
	}: {
		group: AnchoredDraftScopeGroup;
		currencySymbol?: string;
		highlightedCardKey?: string | null;
		committingDraft?: boolean;
		reviewOpen?: boolean;
		hideReviewOnDesktop?: boolean;
		animateEntrance?: boolean;
		onRemoveEntry?: (draft: DraftSummaryStatus, entryId: string) => void;
		onReview?: (draft: DraftSummaryStatus) => void;
		onCommit?: (draft: DraftSummaryStatus) => void;
		onClear?: (draft: DraftSummaryStatus) => void;
	} = $props();

	const scope = $derived(group.draft.draft.scope);
	const scopeLabel = $derived(DRAFT_SCOPE_LABELS[scope]);
	const allDraftEntries = $derived(group.draft.draft.payload.entries ?? []);
	const confirmLabel = $derived(
		scope === 'general' ? 'Confirmar todo' : `Confirmar ${scopeLabel}`
	);
	const reviewLabel = $derived(reviewOpen ? 'Ocultar panel' : 'Ver en panel');
</script>

<div class="self-start w-full max-w-xl space-y-2" role="region" aria-label="Borrador {scopeLabel}">
	{#each group.entries as entry (entry.entryId)}
		{@const cardKey = makeDraftCardKey(group.draft, entry.entryId)}
		<div
			data-draft-card-key={cardKey}
			animate:flip={{ duration: 200, easing: cubicOut }}
			in:fly={{
				y: animateEntrance ? 8 : 0,
				delay: animateEntrance ? 140 : 0,
				duration: animateEntrance ? 220 : 0,
				easing: cubicOut
			}}
			out:fade={{ duration: 140, easing: cubicOut }}
			class="rounded-xl transition-all duration-300 {highlightedCardKey === cardKey
				? 'ring-2 ring-primary ring-offset-2 ring-offset-background animate-draft-highlight'
				: ''}"
		>
			<DraftEntryCard
				{entry}
				draftEntries={allDraftEntries}
				{currencySymbol}
				compact={false}
				onRemove={onRemoveEntry ? (id) => onRemoveEntry(group.draft, id) : undefined}
			/>
		</div>
	{/each}

	{#if group.isLatestGroupForDraft && (onCommit || onReview || onClear)}
		<div
			in:fly={{
				y: animateEntrance ? 6 : 0,
				delay: animateEntrance ? 200 : 0,
				duration: animateEntrance ? 200 : 0,
				easing: cubicOut
			}}
			out:fade={{ duration: 140, easing: cubicOut }}
			class="flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 shadow-2xs {group.draft.readyToCommit
				? 'border-emerald-500/30 bg-emerald-500/8'
				: 'border-amber-500/30 bg-amber-500/8'}"
		>
			{#if group.draft.readyToCommit && onCommit}
				<Button
					type="button"
					variant="default"
					size="sm"
					onclick={() => onCommit(group.draft)}
					disabled={committingDraft}
					class="h-10 sm:h-9 gap-1.5 rounded-xl px-3.5 text-xs font-semibold cursor-pointer"
				>
					{#if committingDraft}
						<Loader2 class="size-3.5 animate-spin" />
						<span>Confirmando...</span>
					{:else}
						<CheckCircle2 class="size-3.5" />
						<span>{confirmLabel}</span>
					{/if}
				</Button>
				<span class="text-[11px] text-emerald-800 dark:text-emerald-300">
					0 créditos IA
				</span>
			{:else}
				<div class="flex items-center gap-1.5 text-xs font-medium text-amber-800 dark:text-amber-300">
					<AlertCircle class="size-3.5 shrink-0" />
					<span>Completá los campos pendientes para confirmar</span>
				</div>
			{/if}

			<div class="ml-auto flex items-center gap-1.5">
				{#if onReview}
					<Button
						type="button"
						variant="outline"
						size="sm"
						onclick={() => onReview(group.draft)}
						class="h-10 sm:h-9 gap-1.5 rounded-xl bg-background/80 px-3 text-xs font-medium cursor-pointer {hideReviewOnDesktop
							? 'lg:hidden'
							: ''}"
					>
						<Eye class="size-3.5" />
						<span>{reviewLabel}</span>
					</Button>
				{/if}
				{#if onClear}
					<HoldConfirmButton
						variant="ghost"
						size="icon"
						durationMs={1000}
						onConfirm={() => onClear(group.draft)}
						disabled={committingDraft}
						class="size-10 sm:size-9 rounded-xl"
						title="Mantené presionado para vaciar este borrador"
						aria-label="Vaciar borrador"
						hintToastMessage="Mantené presionado el ícono hasta llenar la barra para vaciar el borrador."
					>
						<Trash2 class="size-4" />
					</HoldConfirmButton>
				{/if}
			</div>
		</div>
	{/if}
</div>
