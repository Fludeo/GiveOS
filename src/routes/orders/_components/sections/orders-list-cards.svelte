<script lang="ts">
	import type { OrderWithItems } from '#lib/features/orders/domain/order.entity';
	import {
		hasOrderPendingBalance,
		isOrderReadyToDeliver
	} from '#lib/features/orders/domain/order.entity';
	import { ActionMenu, type ActionMenuItem } from '#lib/components/ui/action-menu';
	import { Button } from '#lib/components/ui/button';
	import Calendar from '@lucide/svelte/icons/calendar';
	import Check from '@lucide/svelte/icons/check';
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
	import PackageCheck from '@lucide/svelte/icons/package-check';
	import Zap from '@lucide/svelte/icons/zap';
	import DollarSign from '@lucide/svelte/icons/dollar-sign';
	import { extractDraftLineDisplay } from '#lib/features/drafts/domain/draft-display';
	import { formatCurrency, formatDateTime } from '../utils';
	import { getRemainingBalance, isInProduction } from './orders-list-helpers';
	import OrderStatusBadge from './order-status-badge.svelte';

	let {
		orders,
		onViewOrder,
		onPayOrder,
		onDeliverOrder,
		onConfirmOrder,
		onProduceOrders,
		getActions
	}: {
		orders: OrderWithItems[];
		onViewOrder: (order: OrderWithItems) => void;
		onPayOrder: (order: OrderWithItems) => void;
		onDeliverOrder: (order: OrderWithItems) => void;
		onConfirmOrder: (order: OrderWithItems) => void;
		onProduceOrders?: (orders: OrderWithItems[], periodLabel: string) => void;
		getActions: (order: OrderWithItems) => ActionMenuItem[];
	} = $props();
</script>

<!-- MOBILE: Tarjetas compactas accionables en 1 toque -->
<div class="grid grid-cols-1 gap-3 md:hidden">
	{#each orders as order (order.id)}
		{@const ready = isOrderReadyToDeliver(order)}
		{@const inProd = isInProduction(order)}
		{@const balance = getRemainingBalance(order)}
		{@const hasBalance = hasOrderPendingBalance(order)}
		<div class="rounded-2xl border border-border bg-card p-4 space-y-3 shadow-2xs">
			<button
				type="button"
				onclick={() => onViewOrder(order)}
				class="block w-full text-left space-y-2.5 cursor-pointer active:opacity-80"
			>
				<div class="flex items-start justify-between gap-2">
					<div class="min-w-0">
						<div class="flex items-center gap-2">
							<span class="rounded bg-muted px-1.5 py-0.5 font-mono text-xs font-semibold text-muted-foreground">
								{order.orderNumber}
							</span>
							<h3 class="truncate text-base font-bold text-foreground">
								{order.customerName}
							</h3>
						</div>
						<p class="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
							{#if order.deliveryDate}
								<Calendar class="size-3.5 text-primary shrink-0" />
								<span>{formatDateTime(order.deliveryDate)}</span>
							{:else}
								<Zap class="size-3.5 shrink-0" />
								<span>Entrega inmediata</span>
							{/if}
						</p>
					</div>

					<OrderStatusBadge {order} align="end" />
				</div>

				<div class="space-y-1.5 border-t border-border/60 pt-2 text-xs">
					{#each order.items as line (line.id)}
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
					{#if order.notes}
						<p class="pt-0.5 text-[11px] italic text-muted-foreground">"{order.notes}"</p>
					{/if}
				</div>
			</button>

			<div class="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2.5">
				<div class="min-w-0">
					<span class="font-mono text-sm font-bold text-foreground">
						{formatCurrency(order.totalAmount)}
					</span>
					{#if order.status !== 'cancelled'}
						{#if !hasBalance}
							<span class="ml-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
								Pagado
							</span>
						{:else}
							<button
								type="button"
								onclick={() => onPayOrder(order)}
								class="ml-1.5 text-xs font-semibold text-amber-700 underline dark:text-amber-400 cursor-pointer"
							>
								Debe {formatCurrency(balance)}
							</button>
						{/if}
					{/if}
				</div>

				<div class="flex items-center gap-1.5 shrink-0">
					{#if order.status === 'unconfirmed'}
						<Button
							type="button"
							size="sm"
							class="h-9 gap-1 px-3 text-xs font-semibold cursor-pointer"
							onclick={() => onConfirmOrder(order)}
						>
							<Check class="size-3.5" />
							<span>Confirmar</span>
						</Button>
					{:else if inProd && onProduceOrders}
						<Button
							type="button"
							size="sm"
							variant="secondary"
							class="h-9 gap-1 px-3 text-xs font-semibold cursor-pointer"
							onclick={() => onProduceOrders([order], order.orderNumber)}
						>
							<CheckCircle2 class="size-3.5" />
							<span>Listo</span>
						</Button>
					{:else if ready || inProd}
						<Button
							type="button"
							size="sm"
							class="h-9 gap-1 px-3 text-xs font-semibold cursor-pointer"
							onclick={() => onDeliverOrder(order)}
						>
							<PackageCheck class="size-3.5" />
							<span>{hasBalance ? 'Cobrar y entregar' : 'Entregar'}</span>
						</Button>
					{:else if order.status === 'completed' && hasBalance}
						<Button
							type="button"
							size="sm"
							variant="outline"
							class="h-9 gap-1 px-3 text-xs font-semibold border-amber-500/40 text-amber-800 dark:text-amber-300 cursor-pointer"
							onclick={() => onPayOrder(order)}
						>
							<DollarSign class="size-3.5" />
							<span>Cobrar</span>
						</Button>
					{/if}

					<ActionMenu items={getActions(order)} triggerVariant="outline" />
				</div>
			</div>
		</div>
	{/each}
</div>
