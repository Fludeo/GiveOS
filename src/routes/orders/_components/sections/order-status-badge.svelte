<script lang="ts">
	import type { OrderWithItems } from '#lib/features/orders/domain/order.entity';
	import {
		isOrderReadyToDeliver,
		ORDER_STATUS_LABELS
	} from '#lib/features/orders/domain/order.entity';
	import { Badge } from '#lib/components/ui/badge';
	import PackageCheck from '@lucide/svelte/icons/package-check';
	import { isInProduction } from './orders-list-helpers';

	let {
		order,
		showReadyIcon = false,
		align = 'start'
	}: {
		order: OrderWithItems;
		showReadyIcon?: boolean;
		align?: 'start' | 'end';
	} = $props();

	const ready = $derived(isOrderReadyToDeliver(order));
	const inProd = $derived(isInProduction(order));
	const doneLinesCount = $derived(
		order.items.filter((i) => i.status === 'ready' || i.status === 'delivered').length
	);
	const hasPartialProgress = $derived(
		inProd && doneLinesCount > 0 && doneLinesCount < order.items.length
	);
</script>

{#if order.status === 'unconfirmed'}
	<Badge variant="outline" class="shrink-0 border-secondary/40 bg-secondary/10 text-secondary text-[11px]">
		{ORDER_STATUS_LABELS.unconfirmed}
	</Badge>
{:else if ready}
	<Badge
		variant="outline"
		class="shrink-0 border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[11px] {showReadyIcon ? 'gap-1' : ''}"
	>
		{#if showReadyIcon}
			<PackageCheck class="size-3" />
		{/if}
		Lista
	</Badge>
{:else if order.status === 'pending'}
	<div class="flex flex-col {align === 'end' ? 'items-end shrink-0' : 'items-start'} gap-1">
		<Badge variant="outline" class="shrink-0 border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300 text-[11px]">
			{ORDER_STATUS_LABELS.pending}
		</Badge>
		{#if hasPartialProgress}
			<span class="text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
				{doneLinesCount}/{order.items.length} avanzados
			</span>
		{/if}
	</div>
{:else if order.status === 'completed'}
	<Badge variant="outline" class="shrink-0 border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[11px]">
		{ORDER_STATUS_LABELS.completed}
	</Badge>
{:else}
	<Badge variant="outline" class="shrink-0 border-destructive/40 bg-destructive/10 text-destructive text-[11px]">
		{ORDER_STATUS_LABELS.cancelled}
	</Badge>
{/if}
