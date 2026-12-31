<script lang="ts">
	import {
		DRAFT_ACTION_LABELS,
		DRAFT_ENTITY_LABELS,
		type DraftEntry
	} from '#lib/features/drafts/domain/draft.entity';
	import {
		getDraftEntryShortSummary,
		getDraftEntrySubject
	} from '#lib/features/drafts/domain/draft-display';
	import { ENTITY_SHORT_LABELS, ICON_BOX_CLASSES } from './draft-entry-helpers';
	import Package from '@lucide/svelte/icons/package';
	import Layers from '@lucide/svelte/icons/layers';
	import ShoppingBag from '@lucide/svelte/icons/shopping-bag';
	import ReceiptText from '@lucide/svelte/icons/receipt-text';
	import User from '@lucide/svelte/icons/user';
	import GitBranch from '@lucide/svelte/icons/git-branch';
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import ArrowUp from '@lucide/svelte/icons/arrow-up';

	let {
		entry,
		scopeLabel,
		currencySymbol = '$',
		onClick
	}: {
		entry: DraftEntry;
		scopeLabel: string;
		currencySymbol?: string;
		onClick: () => void;
	} = $props();

	const subject = $derived(getDraftEntrySubject(entry));
	const actionLabel = $derived(DRAFT_ACTION_LABELS[entry.action] || entry.action);
	const entityLabel = $derived(
		ENTITY_SHORT_LABELS[entry.entityType] || DRAFT_ENTITY_LABELS[entry.entityType]
	);
	const shortSummary = $derived(getDraftEntryShortSummary(entry, currencySymbol));
</script>

<button
	type="button"
	onclick={onClick}
	class="group flex w-full items-center justify-between gap-2 rounded-xl border border-border/80 bg-card/95 px-2.5 py-2 text-left shadow-xs backdrop-blur-md transition-colors hover:border-primary/45 hover:bg-card cursor-pointer"
	title="Ir a la respuesta con el detalle de {subject}"
	aria-label="Ir al detalle de {subject} ({scopeLabel})"
>
	<div class="flex min-w-0 flex-1 items-center gap-2">
		<div
			class="flex size-6 shrink-0 items-center justify-center rounded-lg {ICON_BOX_CLASSES[entry.action] ?? 'bg-primary/15 text-primary'}"
		>
			{#if entry.entityType === 'item'}
				<Package class="size-3.5" />
			{:else if entry.entityType === 'recipe_line'}
				<Layers class="size-3.5" />
			{:else if entry.entityType === 'sales_product'}
				<ShoppingBag class="size-3.5" />
			{:else if entry.entityType === 'order'}
				<ReceiptText class="size-3.5" />
			{:else if entry.entityType === 'customer'}
				<User class="size-3.5" />
			{:else}
				<GitBranch class="size-3.5" />
			{/if}
		</div>

		<div class="flex min-w-0 flex-1 items-baseline gap-1.5">
			<span class="truncate text-xs font-semibold text-foreground">{subject}</span>
			<span class="hidden sm:inline shrink-0 text-[11px] text-muted-foreground truncate">
				{actionLabel} · {entityLabel}{#if shortSummary} · {shortSummary}{/if}
			</span>
		</div>
	</div>

	<div class="flex shrink-0 items-center gap-1.5">
		{#if entry.isValid}
			<span
				class="inline-flex items-center gap-0.5 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300"
			>
				<CircleCheck class="size-2.5" />
				<span>Listo</span>
			</span>
		{:else}
			<span
				class="inline-flex items-center gap-0.5 rounded-full border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300"
			>
				<CircleAlert class="size-2.5" />
				<span>Pendiente</span>
			</span>
		{/if}
		<ArrowUp
			class="size-3.5 shrink-0 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:text-primary"
			aria-hidden="true"
		/>
	</div>
</button>
