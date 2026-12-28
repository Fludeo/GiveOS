<script lang="ts">
	import { formatUnit } from '#lib/features/items/domain/item.entity';
	import {
		PRODUCTION_ORDER_STATUS_LABELS,
		type ProductionOrderWithDetails
	} from '#lib/features/production/domain/production-order.entity';
	import { Badge } from '#lib/components/ui/badge';
	import { Card, CardContent, CardHeader, CardTitle } from '#lib/components/ui/card';
	import { Input } from '#lib/components/ui/input';
	import Search from '@lucide/svelte/icons/search';
	import { formatCurrency, formatDate, formatQuantity } from '../../inventory/_components/utils';

	interface Props {
		orders: ProductionOrderWithDetails[];
		canViewCosts: boolean;
		searchQuery: string;
	}

	let {
		orders,
		canViewCosts,
		searchQuery = $bindable()
	}: Props = $props();
</script>

<div class="relative max-w-xs">
	<Search class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
	<Input
		bind:value={searchQuery}
		placeholder="Buscar en el historial..."
		class="h-10 sm:h-9 pl-8 text-base sm:text-xs"
	/>
</div>
<Card class="border-0 bg-transparent shadow-none md:border md:bg-card md:shadow-xs">
	<CardHeader class="px-0 pt-0 pb-3 md:p-6 md:pb-3">
		<CardTitle class="text-base">Historial ({orders.length})</CardTitle>
	</CardHeader>
	<CardContent class="p-0 md:p-6 md:pt-0">
		{#if orders.length === 0}
			<p class="py-8 text-center text-xs text-muted-foreground">
				Sin órdenes completadas o canceladas para los filtros actuales.
			</p>
		{:else}
			<!-- Mobile cards -->
			<div class="space-y-3 md:hidden">
				{#each orders.slice(0, 50) as order (order.id)}
					{@const unit = formatUnit(order.item?.baseUnit)}
					<div class="rounded-2xl border border-border bg-card p-4 shadow-2xs space-y-2.5">
						<div class="flex items-start justify-between gap-2">
							<div class="min-w-0">
								<p class="text-base font-bold text-foreground truncate">
									{order.item?.name ?? 'Artículo'}
								</p>
								<p class="text-xs font-mono text-muted-foreground">
									{formatDate(new Date(order.completedAt ?? order.updatedAt).toISOString())}
								</p>
							</div>
							<Badge variant={order.status === 'completed' ? 'default' : 'outline'} class="shrink-0 text-[11px]">
								{PRODUCTION_ORDER_STATUS_LABELS[order.status]}
							</Badge>
						</div>
						<div class="flex items-center justify-between text-xs border-t border-border/60 pt-2">
							<span class="text-muted-foreground">Plan / Real</span>
							<span class="font-mono font-semibold text-foreground">
								{formatQuantity(order.plannedQuantity)} / <strong>{formatQuantity(order.producedQuantity)}</strong> {unit}
							</span>
						</div>
					</div>
				{/each}
			</div>

			<!-- Desktop table -->
			<div class="hidden md:block overflow-x-auto rounded-xl border border-border">
				<table class="w-full text-left text-xs">
					<thead class="border-b border-border bg-muted/50 uppercase tracking-wider text-muted-foreground">
						<tr>
							<th class="py-2.5 px-4 font-semibold">Fecha</th>
							<th class="py-2.5 px-4 font-semibold">Artículo</th>
							<th class="py-2.5 px-4 font-semibold">Plan / Real</th>
							<th class="py-2.5 px-4 font-semibold">Consumos reales</th>
							<th class="py-2.5 px-4 font-semibold">Estado</th>
						</tr>
					</thead>
					<tbody class="divide-y divide-border/60">
						{#each orders.slice(0, 50) as order (order.id)}
							{@const unit = formatUnit(order.item?.baseUnit)}
							<tr>
								<td class="py-2.5 px-4 font-mono text-muted-foreground whitespace-nowrap">
									{formatDate(new Date(order.completedAt ?? order.updatedAt).toISOString())}
								</td>
								<td class="py-2.5 px-4 font-semibold">{order.item?.name ?? 'Artículo'}</td>
								<td class="py-2.5 px-4 font-mono">
									{formatQuantity(order.plannedQuantity)} / <strong>{formatQuantity(order.producedQuantity)}</strong> {unit}
								</td>
								<td class="py-2.5 px-4 text-muted-foreground">
									{#if order.consumedSnapshot && order.consumedSnapshot.length > 0}
										{order.consumedSnapshot
											.map((c) => {
												const base = `${c.itemName}: ${formatQuantity(c.actualQuantity)} ${formatUnit(c.baseUnit)}`;
												return canViewCosts ? `${base} (${formatCurrency(c.totalCost)})` : base;
											})
											.join(' · ')}
									{:else}
										—
									{/if}
								</td>
								<td class="py-2.5 px-4">
									<Badge variant={order.status === 'completed' ? 'default' : 'outline'}>
										{PRODUCTION_ORDER_STATUS_LABELS[order.status]}
									</Badge>
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	</CardContent>
</Card>
