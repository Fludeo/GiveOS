<script lang="ts">
	import {
		DRAFT_SCOPE_LABELS,
		type DraftScope,
		type DraftSummaryStatus
	} from '#lib/features/drafts/domain/draft.entity';

	let {
		activeDrafts,
		selectedScope,
		onSelectScope,
		compact = false
	}: {
		activeDrafts: DraftSummaryStatus[];
		selectedScope: DraftScope | null;
		onSelectScope: (scope: DraftScope) => void;
		compact?: boolean;
	} = $props();
</script>

{#if activeDrafts.length > 1}
	<div
		role="tablist"
		aria-label="Borradores activos por actividad"
		class="flex items-center gap-1.5 overflow-x-auto scrollbar-none {compact ? 'py-0.5' : 'py-1'}"
	>
		{#each activeDrafts as item (item.draft.id || item.draft.scope)}
			{@const isSelected = selectedScope === item.draft.scope}
			<button
				type="button"
				role="tab"
				aria-selected={isSelected}
				onclick={() => onSelectScope(item.draft.scope)}
				class="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 text-xs font-medium transition-colors cursor-pointer {compact
					? 'h-8 sm:h-7'
					: 'h-9 sm:h-7'} {isSelected
					? 'border-primary bg-primary text-primary-foreground shadow-2xs'
					: 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground'}"
			>
				<span
					aria-hidden="true"
					class="size-1.5 shrink-0 rounded-full {item.readyToCommit
						? isSelected
							? 'bg-emerald-300'
							: 'bg-emerald-500'
						: isSelected
							? 'bg-amber-300'
							: 'bg-amber-500'}"
				></span>
				<span>{DRAFT_SCOPE_LABELS[item.draft.scope]}</span>
				<span
					class="rounded-full px-1.5 py-0.2 text-[10px] font-bold tabular-nums {isSelected
						? 'bg-primary-foreground/20 text-primary-foreground'
						: 'bg-muted text-foreground'}"
				>
					{item.totalEntries}
				</span>
			</button>
		{/each}
	</div>
{/if}
