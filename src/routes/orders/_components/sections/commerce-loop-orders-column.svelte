<script lang="ts">
	import type { OrderWithItems } from '#lib/features/orders/domain/order.entity';
	import { Button } from '#lib/components/ui/button';
	import { ActionMenu, type ActionMenuItem } from '#lib/components/ui/action-menu';
	import { formatSmartDateTime } from '#lib/utils/format-date';
	import Check from '@lucide/svelte/icons/check';
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
	import ClipboardList from '@lucide/svelte/icons/clipboard-list';
	import Clock from '@lucide/svelte/icons/clock';
	import DollarSign from '@lucide/svelte/icons/dollar-sign';
	import Eye from '@lucide/svelte/icons/eye';
	import PackageCheck from '@lucide/svelte/icons/package-check';
	import Truck from '@lucide/svelte/icons/truck';

	type OrderCardVariant = 'unconfirmed' | 'pending' | 'ready';

	interface Props {
		visibleOnMobile: boolean;
		activeHorizonLabel: string;
		ordersInHorizon: OrderWithItems[];
		unconfirmedOrders: OrderWithItems[];
		pendingAssemblyOrders: OrderWithItems[];
		readyOrders: OrderWithItems[];
		producibleOrders: OrderWithItems[];
		onViewOrder: (order: OrderWithItems) => void;
		onConfirmOrder: (order: OrderWithItems) => void;
		onProduceOrders: (orders: OrderWithItems[], periodLabel: string) => void;
		onDeliverOrder: (order: OrderWithItems) => void;
		onPayOrder: (order: OrderWithItems) => void;
	}

	let {
		visibleOnMobile,
		activeHorizonLabel,
		ordersInHorizon,
		unconfirmedOrders,
		pendingAssemblyOrders,
		readyOrders,
		producibleOrders,
		onViewOrder,
		onConfirmOrder,
		onProduceOrders,
		onDeliverOrder,
		onPayOrder
	}: Props = $props();

	function formatDeliveryShort(dateVal: Date | string | null): string {
		if (!dateVal) return 'Inmediata';
		return formatSmartDateTime(dateVal, { fallback: 'Inmediata' });
	}
</script>

{#snippet orderCard(order: OrderWithItems, variant: OrderCardVariant)}
	{@const isUnpaid = order.paymentStatus !== 'paid'}
	{@const canProduceSingle =
		variant === 'pending' &&
		order.status === 'pending' &&
		order.items.some((i) => i.status === 'pending_delivery')}
	{@const menuItems: ActionMenuItem[] = [
		{ label: 'Ver detalle', icon: Eye, onclick: () => onViewOrder(order) },
		...(variant !== 'unconfirmed' && isUnpaid
			? [{ label: 'Registrar cobro', icon: DollarSign, onclick: () => onPayOrder(order) }]
			: [])
	]}
	{@const cardClass =
		variant === 'unconfirmed'
			? 'border-violet-500/35 bg-violet-500/5'
			: variant === 'ready'
				? 'border-emerald-500/35 bg-emerald-500/5'
				: 'border-border bg-card lg:bg-background'}
	{@const dividerClass =
		variant === 'unconfirmed'
			? 'border-violet-500/20'
			: variant === 'ready'
				? 'border-emerald-500/20'
				: 'border-border/50'}

	<div class="rounded-2xl lg:rounded-xl border {cardClass} p-4 lg:p-3 space-y-2.5 lg:space-y-2 text-sm lg:text-xs shadow-2xs lg:shadow-none">
		<div class="flex items-center justify-between gap-2">
			<div class="flex items-center gap-1.5 min-w-0">
				{#if variant === 'pending'}
					<span class="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400">
						<Clock class="size-3" />
					</span>
				{:else if variant === 'ready'}
					<span class="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-600 dark:text-emerald-400">
						<PackageCheck class="size-3.5" />
					</span>
				{/if}
				<button
					type="button"
					onclick={() => onViewOrder(order)}
					class="font-mono font-bold text-foreground hover:underline shrink-0 cursor-pointer"
				>
					{order.orderNumber}
				</button>
				<span class="text-base lg:text-xs font-bold text-foreground truncate">{order.customerName}</span>
			</div>
			<span class="text-xs lg:text-[11px] text-muted-foreground shrink-0">
				{formatDeliveryShort(order.deliveryDate)}
			</span>
		</div>
		<p class="text-xs lg:text-[11px] text-muted-foreground truncate">
			{order.items.map((i) => `${i.quantity}x ${i.productName}`).join(', ')}
		</p>
		<div class="flex items-center justify-end gap-1.5 pt-2 lg:pt-1.5 border-t {dividerClass}">
			{#if variant === 'unconfirmed'}
				<Button
					type="button"
					size="sm"
					variant="secondary"
					class="h-9 lg:h-7 flex-1 lg:flex-none px-3 lg:px-2.5 text-xs lg:text-[11px] font-semibold gap-1.5 lg:gap-1 cursor-pointer"
					onclick={() => onConfirmOrder(order)}
				>
					<Check class="size-4 lg:size-3.5" />
					<span>Confirmar</span>
				</Button>
			{:else if variant === 'pending' && canProduceSingle}
				<Button
					type="button"
					size="sm"
					class="h-9 lg:h-7 flex-1 lg:flex-none px-3 lg:px-2.5 text-xs lg:text-[11px] font-semibold gap-1.5 lg:gap-1 cursor-pointer"
					onclick={() => onProduceOrders([order], order.orderNumber)}
				>
					<CheckCircle2 class="size-4 lg:size-3.5" />
					<span>Marcar listo</span>
				</Button>
			{:else if variant === 'ready'}
				<Button
					type="button"
					size="sm"
					variant="default"
					class="h-9 lg:h-7 flex-1 lg:flex-none px-3 lg:px-2.5 text-xs lg:text-[11px] font-semibold gap-1.5 lg:gap-1 cursor-pointer"
					onclick={() => onDeliverOrder(order)}
				>
					<Truck class="size-4 lg:size-3.5" />
					<span>Entregar</span>
				</Button>
			{/if}
			<ActionMenu items={menuItems} />
		</div>
	</div>
{/snippet}

<div
	class="space-y-3 lg:rounded-2xl lg:border lg:border-border lg:bg-card lg:p-4 lg:shadow-xs lg:overflow-hidden {visibleOnMobile
		? 'block'
		: 'hidden lg:block'}"
>
	<div class="flex items-center justify-between gap-2 border-b border-border/60 pb-2.5">
		<div class="flex items-center gap-2">
			<span class="flex size-6 items-center justify-center rounded-lg bg-emerald-500/15 font-mono text-xs font-bold text-emerald-600 dark:text-emerald-400">
				3
			</span>
			<PackageCheck class="size-4 text-emerald-600 dark:text-emerald-400" />
			<h3 class="text-sm font-bold text-foreground">Pedidos y Entregas</h3>
		</div>

		<span class="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
			{readyOrders.length}/{ordersInHorizon.length} listos
		</span>
	</div>

	{#if producibleOrders.length > 0}
		<Button
			type="button"
			variant="secondary"
			size="sm"
			class="w-full h-10 lg:h-9 justify-between px-3.5 lg:px-3 font-semibold shadow-2xs cursor-pointer"
			onclick={() => onProduceOrders(producibleOrders, activeHorizonLabel)}
		>
			<span class="inline-flex items-center gap-1.5">
				<ClipboardList class="size-4" />
				<span>Hoja de Producción</span>
			</span>
			<span class="rounded-md bg-secondary-foreground/20 px-2 py-0.5 font-mono text-xs font-bold">
				{producibleOrders.length}
			</span>
		</Button>
	{/if}

	{#if ordersInHorizon.length === 0}
		<div class="flex flex-col items-center justify-center gap-1 rounded-2xl lg:rounded-xl border border-dashed border-border bg-card lg:bg-transparent py-8 px-3 text-center text-muted-foreground">
			<CheckCircle2 class="size-5 text-emerald-500 shrink-0" />
			<span class="text-xs font-bold text-foreground">Sin pedidos pendientes</span>
		</div>
	{:else}
		<div class="space-y-3 lg:max-h-[540px] lg:overflow-y-auto pr-0.5">
			{#if unconfirmedOrders.length > 0}
				<div class="space-y-2.5 lg:space-y-2">
					<span class="text-[11px] lg:text-[10px] font-bold uppercase tracking-wider text-violet-700 dark:text-violet-400 block px-0.5">
						Sin confirmar ({unconfirmedOrders.length})
					</span>
					{#each unconfirmedOrders as order (order.id)}
						{@render orderCard(order, 'unconfirmed')}
					{/each}
				</div>
			{/if}

			{#if pendingAssemblyOrders.length > 0}
				<div class="space-y-2.5 lg:space-y-2">
					<span class="text-[11px] lg:text-[10px] font-bold uppercase tracking-wider text-muted-foreground block px-0.5">
						Por preparar ({pendingAssemblyOrders.length})
					</span>
					{#each pendingAssemblyOrders as order (order.id)}
						{@render orderCard(order, 'pending')}
					{/each}
				</div>
			{/if}

			{#if readyOrders.length > 0}
				<div class="space-y-2.5 lg:space-y-2 {pendingAssemblyOrders.length > 0 || unconfirmedOrders.length > 0 ? 'pt-2 border-t border-border/60' : ''}">
					<span class="text-[11px] lg:text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 block px-0.5">
						Listos para entregar ({readyOrders.length})
					</span>
					{#each readyOrders as order (order.id)}
						{@render orderCard(order, 'ready')}
					{/each}
				</div>
			{/if}
		</div>
	{/if}
</div>
