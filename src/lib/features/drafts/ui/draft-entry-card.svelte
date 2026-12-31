<script lang="ts">
	import { Badge } from '#lib/components/ui/badge';
	import {
		DRAFT_ACTION_LABELS,
		DRAFT_ENTITY_LABELS,
		type DraftEntry
	} from '#lib/features/drafts/domain/draft.entity';
	import {
		formatDraftScalarValue,
		getDraftEntrySubject,
		getDraftFieldLabel,
		getOptionalDraftHints,
		resolveDraftRefLabel
	} from '#lib/features/drafts/domain/draft-display';
	import OrderDraftCard from './order-draft-card.svelte';
	import DraftScalarRows from './draft-scalar-rows.svelte';
	import DraftSalesProductBody from './draft-sales-product-body.svelte';
	import DraftItemBody from './draft-item-body.svelte';
	import DraftAgentFlowBody from './draft-agent-flow-body.svelte';
	import {
		ACTION_BADGE_CLASSES,
		ENTITY_SHORT_LABELS,
		ICON_BOX_CLASSES,
		buildDeletePreviewRows,
		buildDraftScalarRows,
		buildFallbackScalarRows,
		hasDraftScalarDiff
	} from './draft-entry-helpers';
	import Package from '@lucide/svelte/icons/package';
	import Layers from '@lucide/svelte/icons/layers';
	import ShoppingBag from '@lucide/svelte/icons/shopping-bag';
	import ReceiptText from '@lucide/svelte/icons/receipt-text';
	import User from '@lucide/svelte/icons/user';
	import GitBranch from '@lucide/svelte/icons/git-branch';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import X from '@lucide/svelte/icons/x';

	interface Props {
		entry: DraftEntry;
		currencySymbol?: string;
		onRemove?: (entryId: string) => void;
		compact?: boolean;
		draftEntries?: DraftEntry[];
	}

	let {
		entry,
		currencySymbol = '$',
		onRemove,
		compact = false,
		draftEntries = []
	}: Props = $props();

	const subject = $derived(getDraftEntrySubject(entry));
	const actionLabel = $derived(DRAFT_ACTION_LABELS[entry.action] || entry.action);
	const entityLabel = $derived(
		ENTITY_SHORT_LABELS[entry.entityType] || DRAFT_ENTITY_LABELS[entry.entityType]
	);
	const currentValues = $derived<Record<string, any> | null>(
		entry.targetPreview?.currentValues ?? null
	);
	const data = $derived<Record<string, any>>(entry.data ?? {});
	const optionalHints = $derived(getOptionalDraftHints(entry));

	const containerBorderClass = $derived(
		entry.action === 'delete'
			? 'border-destructive/35'
			: !entry.isValid
				? 'border-amber-500/45'
				: 'border-border/80'
	);

	const deletePreviewRows = $derived(
		buildDeletePreviewRows(entry, currentValues, currencySymbol)
	);

	const productScalarRows = $derived(
		entry.entityType === 'sales_product'
			? buildDraftScalarRows(
					entry,
					data,
					currentValues,
					currencySymbol,
					['name', 'salePrice', 'directCost', 'directStock', 'isActive', 'isShortcut'],
					entry.action === 'update'
				)
			: []
	);

	const itemScalarRows = $derived(
		entry.entityType === 'item'
			? buildDraftScalarRows(entry, data, currentValues, currencySymbol, [
					...(entry.action === 'update' ? ['name'] : []),
					'referenceCost',
					'purchaseQuantity',
					'yieldQuantity',
					'currentStock',
					'minStock',
					'prepTimeMinutes',
					'passiveTimeMinutes',
					'lotSizingMode',
					'batchStep',
					'minBatchQuantity'
				])
			: []
	);

	const customerScalarRows = $derived(
		entry.entityType === 'customer'
			? buildDraftScalarRows(
					entry,
					data,
					currentValues,
					currencySymbol,
					entry.action === 'update'
						? ['name', 'phone', 'email', 'notes']
						: ['phone', 'email', 'notes']
				)
			: []
	);

	const orderUpdateRows = $derived(
		entry.entityType === 'order' && entry.action === 'update'
			? buildDraftScalarRows(entry, data, currentValues, currencySymbol, [
					'customerName',
					'customerRef',
					'customerPhone',
					'deliveryDate',
					'paymentStatus',
					'paidAmount',
					'status',
					'notes'
				])
			: []
	);

	const fallbackScalarRows = $derived(
		buildFallbackScalarRows(entry, data, currentValues, currencySymbol)
	);
</script>

<div class="overflow-hidden rounded-xl border bg-card shadow-2xs transition-colors {containerBorderClass}">
	<!-- Header -->
	<div class="flex items-start justify-between gap-2 border-b border-border/60 bg-muted/20 px-3 py-2.5">
		<div class="flex items-start gap-2 min-w-0 flex-1">
			<div
				class="flex size-7 shrink-0 items-center justify-center rounded-lg {ICON_BOX_CLASSES[entry.action] ?? 'bg-primary/15 text-primary'}"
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

			<div class="min-w-0 flex-1 space-y-1">
				<div class="flex flex-wrap items-center gap-1.5">
					<p class="font-bold text-foreground leading-snug break-words {compact ? 'text-xs' : 'text-sm'}">
						{subject}
					</p>
					{#if entry.targetPreview?.code}
						<span class="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] font-semibold text-muted-foreground">
							{entry.targetPreview.code}
						</span>
					{/if}
				</div>
				<div class="flex flex-wrap items-center gap-1">
					<Badge
						variant="outline"
						class="h-4 px-1.5 text-[9px] font-semibold {ACTION_BADGE_CLASSES[entry.action] ?? ''}"
					>
						{actionLabel}
					</Badge>
					<span class="text-[10px] text-muted-foreground">
						{entityLabel}
					</span>
				</div>
			</div>
		</div>

		<div class="flex items-center gap-1 shrink-0">
			{#if entry.isValid}
				<span
					class="inline-flex items-center gap-0.5 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-700 dark:text-emerald-300"
				>
					<CircleCheck class="size-2.5" />
					Listo
				</span>
			{:else}
				<span
					class="inline-flex items-center gap-0.5 rounded-full border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-semibold text-amber-800 dark:text-amber-300"
				>
					<CircleAlert class="size-2.5" />
					Pendiente
				</span>
			{/if}
			{#if onRemove}
				<button
					type="button"
					onclick={() => onRemove(entry.entryId)}
					class="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive cursor-pointer"
					title="Quitar del borrador"
					aria-label="Quitar del borrador"
				>
					<X class="size-3.5" />
				</button>
			{/if}
		</div>
	</div>

	<!-- Body -->
	<div class="p-3 space-y-2.5 {compact ? 'text-[11px]' : 'text-xs'}">
		{#if entry.action === 'delete'}
			<div class="rounded-lg border border-destructive/30 bg-destructive/10 p-2.5 space-y-1">
				<div class="flex items-center gap-1.5 font-semibold text-destructive">
					<Trash2 class="size-3.5 shrink-0" />
					<span>Se eliminará permanentemente</span>
				</div>
				<p class="text-[11px] text-foreground/90">
					<strong>{subject}</strong>{#if entry.targetPreview?.code} <span class="font-mono text-muted-foreground">({entry.targetPreview.code})</span>{/if}
				</p>
			</div>

			<DraftScalarRows rows={deletePreviewRows} />

			{#if data.reason}
				<div class="rounded-lg border border-border/60 bg-muted/20 px-2.5 py-1.5 text-[11px]">
					<span class="font-semibold text-muted-foreground">Motivo:</span>
					<span class="ml-1 text-foreground">{data.reason}</span>
				</div>
			{/if}
		{:else if entry.entityType === 'order'}
			{#if entry.action === 'update'}
				<DraftScalarRows rows={orderUpdateRows} />
			{/if}
			{#if entry.action === 'create' || Array.isArray(data.lines)}
				<OrderDraftCard
					customerName={data.customerName ?? null}
					customerPhone={data.customerPhone ?? null}
					deliveryDate={data.deliveryDate ?? null}
					fulfillmentType={data.fulfillmentType ?? null}
					paymentStatus={data.paymentStatus ?? null}
					notes={data.notes ?? null}
					items={Array.isArray(data.lines) ? data.lines : []}
					estimatedTotal={typeof data.totalAmount === 'number' ? data.totalAmount : null}
					{currencySymbol}
					{compact}
				/>
			{/if}
		{:else if entry.entityType === 'sales_product'}
			<DraftSalesProductBody
				{entry}
				{data}
				{currentValues}
				scalarRows={productScalarRows}
				{currencySymbol}
				{draftEntries}
			/>
		{:else if entry.entityType === 'item'}
			<DraftItemBody {data} scalarRows={itemScalarRows} {currencySymbol} {draftEntries} />
		{:else if entry.entityType === 'recipe_line'}
			<div class="space-y-1.5 rounded-lg border border-border/60 bg-muted/20 px-2.5 py-2">
				<div class="flex flex-wrap items-center gap-1.5 text-foreground font-medium">
					<span>
						{currentValues?.parentName ||
							resolveDraftRefLabel(data.parentRef, draftEntries, 'Elaboración')}
					</span>
					<ArrowRight class="size-3 text-muted-foreground shrink-0" />
					<span class="text-primary">
						{currentValues?.componentName ||
							resolveDraftRefLabel(data.componentRef, draftEntries, 'Ingrediente')}
					</span>
				</div>
				{#if data.quantity !== undefined && data.quantity !== null}
					<div class="flex items-center justify-between gap-2">
						<span class="text-muted-foreground">Cantidad:</span>
						<span class="font-mono font-semibold text-foreground">
							{#if hasDraftScalarDiff(entry, currentValues, 'quantity', data.quantity)}
								<span class="line-through font-normal text-muted-foreground mr-1">{currentValues?.quantity}</span>
								<span class="text-muted-foreground font-normal mr-1">→</span>
							{/if}
							{data.quantity} {data.unit ? formatDraftScalarValue('unit', data.unit, currencySymbol) : ''}
						</span>
					</div>
				{/if}
				{#if data.notes}
					<p class="text-[10px] text-muted-foreground italic">{data.notes}</p>
				{/if}
			</div>
		{:else if entry.entityType === 'customer'}
			<DraftScalarRows rows={customerScalarRows} />
		{:else if entry.entityType === 'agent_flow' && Array.isArray(data.states)}
			<DraftAgentFlowBody {data} />
		{/if}

		<DraftScalarRows rows={fallbackScalarRows} />

		{#if !entry.isValid && entry.missingOrInvalidFields.length > 0}
			<div class="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2 space-y-1">
				<span class="text-[10px] font-semibold uppercase tracking-wider text-amber-800 dark:text-amber-300 block">
					Falta completar
				</span>
				<ul class="space-y-0.5 text-[10px] text-amber-900 dark:text-amber-200 list-disc list-inside">
					{#each entry.missingOrInvalidFields as issue (issue.field)}
						<li>
							<strong class="font-semibold">{getDraftFieldLabel(issue.field)}:</strong>
							{issue.message}
						</li>
					{/each}
				</ul>
			</div>
		{/if}

		{#if optionalHints.length > 0}
			<p class="text-[10px] text-muted-foreground">
				<span class="font-medium">Opcionales:</span>
				{optionalHints.join(' · ')}
			</p>
		{/if}
	</div>
</div>
