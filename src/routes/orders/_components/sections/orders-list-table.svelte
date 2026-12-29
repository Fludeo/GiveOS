<script lang="ts">
	import type { OrderWithItems } from '#lib/features/orders/domain/order.entity';
	import { hasOrderPendingBalance } from '#lib/features/orders/domain/order.entity';
	import { ActionMenu, type ActionMenuItem } from '#lib/components/ui/action-menu';
	import Calendar from '@lucide/svelte/icons/calendar';
	import Zap from '@lucide/svelte/icons/zap';
	import { formatFullDateTime } from '#lib/utils/format-date';
	import { extractDraftLineDisplay } from '#lib/features/drafts/domain/draft-display';
	import { formatCurrency, formatDateTime } from '../utils';
	import { getRemainingBalance } from './orders-list-helpers';
	import OrderStatusBadge from './order-status-badge.svelte';

	let {
		orders,
		onViewOrder,
		onPayOrder,
		getActions
	}: {
		orders: OrderWithItems[];
		onViewOrder: (order: OrderWithItems) => void;
		onPayOrder: (order: OrderWithItems) => void;
		getActions: (order: OrderWithItems) => ActionMenuItem[];
	} = $props();
</script>

<!-- DESKTOP: Tabla limpia y escaneable -->
<div class="hidden md:block overflow-x-auto rounded-xl border border-border">
	<table class="w-full text-left text-sm">
		<thead class="border-b border-border bg-muted/40 text-xs font-semibold text-muted-foreground">
			<tr>
				<th class="px-4 py-3">Orden / Cliente</th>
				<th class="px-4 py-3">Productos</th>
				<th class="px-4 py-3">Entrega</th>
				<th class="px-4 py-3">Estado</th>
				<th class="px-4 py-3 text-right">Cobro</th>
				<th class="px-4 py-3 text-right">Acción</th>
			</tr>
		</thead>
		<tbody class="divide-y divide-border/70">
			{#each orders as order (order.id)}
				{@const balance = getRemainingBalance(order)}
				{@const hasBalance = hasOrderPendingBalance(order)}
				<tr class="transition-colors hover:bg-muted/20">
					<td class="px-4 py-3 align-middle">
						<button
							type="button"
							onclick={() => onViewOrder(order)}
							class="group text-left cursor-pointer"
						>
							<div class="flex items-center gap-2">
								<span class="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] font-semibold text-muted-foreground group-hover:bg-primary/10 group-hover:text-primary transition-colors">
									{order.orderNumber}
								</span>
								<span class="font-semibold text-foreground group-hover:text-primary transition-colors">{order.customerName}</span>
								{#if order.customerPhone}
									<span class="font-mono text-[11px] text-muted-foreground">
										· {order.customerPhone}
									</span>
								{/if}
							</div>
							{#if order.notes}
								<p class="mt-0.5 max-w-xs truncate text-xs text-muted-foreground">
									{order.notes}
								</p>
							{/if}
						</button>
					</td>

					<td class="px-4 py-3 align-middle">
						<div class="space-y-1 text-xs">
							{#each order.items.slice(0, 3) as line (line.id)}
								{@const lineDisplay = extractDraftLineDisplay(line)}
								<div class="space-y-0.5">
									<div class="flex items-baseline gap-1.5">
										<span class="font-mono font-bold text-foreground">{line.quantity}×</span>
										<span class="text-foreground">{line.productName}</span>
									</div>
									{#if lineDisplay.optionsSummary}
										<p class="pl-5 text-[11px] text-primary/90 leading-snug">{lineDisplay.optionsSummary}</p>
									{/if}
									{#if lineDisplay.notes}
										<p class="pl-5 text-[11px] text-muted-foreground italic leading-snug">Nota: {lineDisplay.notes}</p>
									{/if}
								</div>
							{/each}
							{#if order.items.length > 3}
								<span class="text-[11px] text-muted-foreground">
									+{order.items.length - 3} más
								</span>
							{/if}
						</div>
					</td>

					<td class="px-4 py-3 align-middle whitespace-nowrap text-xs">
						{#if order.deliveryDate}
							<span
								class="inline-flex items-center gap-1.5 font-medium text-foreground"
								title={formatFullDateTime(order.deliveryDate)}
							>
								<Calendar class="size-3.5 text-primary" />
								{formatDateTime(order.deliveryDate)}
							</span>
						{:else}
							<span class="inline-flex items-center gap-1 text-muted-foreground">
								<Zap class="size-3.5" />
								Inmediata
							</span>
						{/if}
					</td>

					<td class="px-4 py-3 align-middle whitespace-nowrap">
						<OrderStatusBadge {order} showReadyIcon={true} align="start" />
					</td>

					<td class="px-4 py-3 align-middle text-right whitespace-nowrap">
						<div class="font-mono text-sm font-bold text-foreground">
							{formatCurrency(order.totalAmount)}
						</div>
						{#if order.status === 'cancelled'}
							<span class="text-[11px] text-muted-foreground">—</span>
						{:else if !hasBalance}
							<span class="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
								Pagado
							</span>
						{:else}
							<button
								type="button"
								onclick={() => onPayOrder(order)}
								class="text-[11px] font-semibold text-amber-700 hover:underline dark:text-amber-400 cursor-pointer"
							>
								Debe {formatCurrency(balance)}
							</button>
						{/if}
					</td>

					<td class="px-4 py-3 align-middle text-right whitespace-nowrap">
						<div class="inline-flex justify-end">
							<ActionMenu items={getActions(order)} />
						</div>
					</td>
				</tr>
			{/each}
		</tbody>
	</table>
</div>
