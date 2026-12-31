<script lang="ts">
	import AppShell from '#lib/components/layout/app-shell.svelte';
	import { Badge } from '#lib/components/ui/badge';
	import { Button } from '#lib/components/ui/button';
	import { Card, CardContent, CardHeader, CardTitle } from '#lib/components/ui/card';
	import {
		hasOrderPendingBalance,
		isOrderReadyToDeliver
	} from '#lib/features/orders/domain/order.entity';
	import {
		canAccessSection,
		type AppSection
	} from '#lib/features/businesses/domain/permissions';
	import { formatCurrency as formatMoney } from '#lib/utils/format-currency';
	import { formatSmartDateTime, formatFullDateTime } from '#lib/utils/format-date';
	import ShoppingCart from '@lucide/svelte/icons/shopping-cart';
	import Repeat from '@lucide/svelte/icons/repeat';
	import Package from '@lucide/svelte/icons/package';
	import Factory from '@lucide/svelte/icons/factory';
	import MessageSquare from '@lucide/svelte/icons/message-square';
	import Calendar from '@lucide/svelte/icons/calendar';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import DollarSign from '@lucide/svelte/icons/dollar-sign';
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
	import Clock from '@lucide/svelte/icons/clock';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import PackageCheck from '@lucide/svelte/icons/package-check';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const activeMembership = $derived.by(() => {
		const found = data.businesses.find((b) => b.id === data.activeBusiness.id);
		return found
			? { role: found.role, permissions: found.permissions ?? [], isActive: true }
			: { role: 'owner' as const, permissions: [], isActive: true };
	});
	const can = (section: AppSection) => canAccessSection(activeMembership, section);

	const currencySymbol = $derived(data.activeBusiness.settings?.currencySymbol || '$');
	const formatCurrency = (val: number) => formatMoney(val, currencySymbol, { space: true });

	const now = $derived(new Date());
	const todayStart = $derived(new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime());
	const tomorrowStart = $derived(todayStart + 86_400_000);

	const activeOrders = $derived(
		data.orders.filter((o) => o.status === 'unconfirmed' || o.status === 'pending')
	);
	const unconfirmedOrders = $derived(data.orders.filter((o) => o.status === 'unconfirmed'));
	const readyOrders = $derived(data.orders.filter((o) => isOrderReadyToDeliver(o)));
	const unpaidOrders = $derived(data.orders.filter((o) => hasOrderPendingBalance(o)));
	const totalPendingBalance = $derived(
		unpaidOrders.reduce((sum, o) => sum + Math.max(0, o.totalAmount - o.paidAmount), 0)
	);

	const dueTodayOrders = $derived(
		activeOrders.filter((o) => {
			if (!o.deliveryDate) return true;
			const ts = new Date(o.deliveryDate).getTime();
			return ts < tomorrowStart;
		})
	);

	const upcomingOrders = $derived(
		[...activeOrders]
			.sort((a, b) => {
				const tA = a.deliveryDate ? new Date(a.deliveryDate).getTime() : Number.MAX_SAFE_INTEGER;
				const tB = b.deliveryDate ? new Date(b.deliveryDate).getTime() : Number.MAX_SAFE_INTEGER;
				if (tA !== tB) return tA - tB;
				return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
			})
			.slice(0, 6)
	);

	const lowStockItems = $derived(
		data.items
			.filter((i) => i.minStock > 0 && i.currentStock <= i.minStock)
			.sort((a, b) => a.currentStock - a.minStock - (b.currentStock - b.minStock))
	);

	const completedTodayRevenue = $derived(
		data.orders
			.filter((o) => {
				if (o.status === 'cancelled') return false;
				const ts = new Date(o.createdAt).getTime();
				return ts >= todayStart && ts < tomorrowStart;
			})
			.reduce((sum, o) => sum + o.totalAmount, 0)
	);
</script>

<svelte:head>
	<title>Resumen — {data.activeBusiness.name}</title>
</svelte:head>

<AppShell
	user={data.user}
	businesses={data.businesses}
	activeBusiness={data.activeBusiness}
	currentSection="dashboard"
	title="Resumen de Hoy"
	description="Estado operativo rápido de {data.activeBusiness.name}"
>
	{#snippet headerActions()}
		{#if can('orders')}
			<Button href="/orders/new" size="sm" class="h-9 gap-1.5 font-semibold">
				<ShoppingCart class="size-4" />
				<span>Nueva Orden</span>
			</Button>
		{/if}
	{/snippet}

	<div class="space-y-5">
		<!-- Accesos rápidos operativos (1 toque en mobile y desktop) -->
		<div class="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
			{#if can('orders')}
				<a
					href="/orders/new"
					class="flex items-center gap-3 rounded-2xl border border-primary/30 bg-primary/8 p-3.5 transition-all hover:border-primary hover:bg-primary/12 active:scale-[0.98]"
				>
					<div class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-xs">
						<ShoppingCart class="size-5" />
					</div>
					<div class="min-w-0">
						<p class="truncate text-sm font-bold text-foreground">Vender</p>
						<p class="truncate text-[11px] text-muted-foreground">Nueva orden POS</p>
					</div>
				</a>

				<a
					href="/orders/loop"
					class="flex items-center gap-3 rounded-2xl border border-border bg-card p-3.5 transition-all hover:border-primary/40 hover:bg-muted/30 active:scale-[0.98]"
				>
					<div class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary/15 text-secondary">
						<Repeat class="size-5" />
					</div>
					<div class="min-w-0">
						<p class="truncate text-sm font-bold text-foreground">Flujo del día</p>
						<p class="truncate text-[11px] text-muted-foreground">Pedir · Producir · Entregar</p>
					</div>
				</a>
			{/if}

			{#if can('messages')}
				<a
					href={data.unattendedAlertsCount > 0 ? '/messages?filter=alerts' : '/messages'}
					class="flex items-center gap-3 rounded-2xl border p-3.5 transition-all active:scale-[0.98] {data.unattendedAlertsCount > 0
						? 'border-violet-500/40 bg-violet-500/5 hover:border-violet-500/60'
						: 'border-border bg-card hover:border-primary/40 hover:bg-muted/30'}"
				>
					<div class="relative flex size-10 shrink-0 items-center justify-center rounded-xl bg-violet-500/15 text-violet-700 dark:text-violet-300">
						<MessageSquare class="size-5" />
						{#if data.unattendedAlertsCount > 0}
							<span class="absolute -top-1.5 -right-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-violet-600 px-1 text-[10px] font-bold text-white ring-2 ring-background tabular-nums">
								{data.unattendedAlertsCount > 9 ? '9+' : data.unattendedAlertsCount}
							</span>
						{/if}
					</div>
					<div class="min-w-0">
						<p class="truncate text-sm font-bold text-foreground">Mensajes</p>
						<p class="truncate text-[11px] {data.unattendedAlertsCount > 0 ? 'font-semibold text-violet-700 dark:text-violet-300' : 'text-muted-foreground'}">
							{data.unattendedAlertsCount > 0
								? `${data.unattendedAlertsCount} alerta${data.unattendedAlertsCount === 1 ? '' : 's'} sin atender`
								: 'Chats y bot WhatsApp'}
						</p>
					</div>
				</a>
			{/if}

			{#if can('production')}
				<a
					href="/production"
					class="flex items-center gap-3 rounded-2xl border border-border bg-card p-3.5 transition-all hover:border-primary/40 hover:bg-muted/30 active:scale-[0.98]"
				>
					<div class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-300">
						<Factory class="size-5" />
					</div>
					<div class="min-w-0">
						<p class="truncate text-sm font-bold text-foreground">Producción</p>
						<p class="truncate text-[11px] text-muted-foreground">Órdenes de cocina</p>
					</div>
				</a>
			{/if}

			{#if can('inventory')}
				<a
					href="/inventory/stock"
					class="flex items-center gap-3 rounded-2xl border border-border bg-card p-3.5 transition-all hover:border-primary/40 hover:bg-muted/30 active:scale-[0.98]"
				>
					<div class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
						<Package class="size-5" />
					</div>
					<div class="min-w-0">
						<p class="truncate text-sm font-bold text-foreground">Inventario</p>
						<p class="truncate text-[11px] text-muted-foreground">Stock y recetas</p>
					</div>
				</a>
			{/if}
		</div>

		<!-- Indicadores accionables (cada tarjeta abre directamente la vista filtrada) -->
		<div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
			{#if can('orders')}
				<a
					href={unconfirmedOrders.length > 0 ? '/orders?filter=unconfirmed' : '/orders?filter=active'}
					class="rounded-2xl border p-4 transition-colors hover:border-primary/40 {unconfirmedOrders.length > 0
						? 'border-secondary/40 bg-secondary/5'
						: 'border-border bg-card'}"
				>
					<div class="flex items-center justify-between gap-2">
						<span class="text-xs font-medium text-muted-foreground">Por confirmar</span>
						<Clock class="size-4 {unconfirmedOrders.length > 0 ? 'text-secondary' : 'text-muted-foreground'}" />
					</div>
					<p class="mt-2 tabular-nums text-2xl font-bold text-foreground">{unconfirmedOrders.length}</p>
					<p class="mt-1 text-[11px] text-muted-foreground">
						{dueTodayOrders.length} entrega{dueTodayOrders.length === 1 ? '' : 's'} para hoy
					</p>
				</a>

				<a
					href="/orders?filter=ready"
					class="rounded-2xl border p-4 transition-colors hover:border-primary/40 {readyOrders.length > 0
						? 'border-emerald-500/40 bg-emerald-500/5'
						: 'border-border bg-card'}"
				>
					<div class="flex items-center justify-between gap-2">
						<span class="text-xs font-medium text-muted-foreground">Listos p/ retirar</span>
						<PackageCheck class="size-4 text-emerald-600 dark:text-emerald-400" />
					</div>
					<p class="mt-2 tabular-nums text-2xl font-bold text-foreground">{readyOrders.length}</p>
					<p class="mt-1 text-[11px] text-muted-foreground">
						Ventas hoy: <strong class="tabular-nums text-foreground">{formatCurrency(completedTodayRevenue)}</strong>
					</p>
				</a>

				<a
					href="/orders?filter=unpaid"
					class="rounded-2xl border p-4 transition-colors hover:border-primary/40 {unpaidOrders.length > 0
						? 'border-amber-500/40 bg-amber-500/5'
						: 'border-border bg-card'}"
				>
					<div class="flex items-center justify-between gap-2">
						<span class="text-xs font-medium text-muted-foreground">Saldo pendiente</span>
						<DollarSign class="size-4 text-amber-600 dark:text-amber-400" />
					</div>
					<p class="mt-2 tabular-nums text-2xl font-bold text-foreground">
						{formatCurrency(totalPendingBalance)}
					</p>
					<p class="mt-1 text-[11px] text-muted-foreground">
						{unpaidOrders.length} orden{unpaidOrders.length === 1 ? '' : 'es'} por cobrar
					</p>
				</a>
			{/if}

			{#if can('inventory')}
				<a
					href="/inventory/stock?low=1"
					class="rounded-2xl border p-4 transition-colors hover:border-primary/40 {lowStockItems.length > 0
						? 'border-destructive/40 bg-destructive/5'
						: 'border-border bg-card'}"
				>
					<div class="flex items-center justify-between gap-2">
						<span class="text-xs font-medium text-muted-foreground">Stock bajo mínimo</span>
						<AlertTriangle class="size-4 {lowStockItems.length > 0 ? 'text-destructive' : 'text-muted-foreground'}" />
					</div>
					<p class="mt-2 tabular-nums text-2xl font-bold text-foreground">{lowStockItems.length}</p>
					<p class="mt-1 text-[11px] text-muted-foreground">
						de {data.items.length} ítems activos
					</p>
				</a>
			{/if}
		</div>

		<!-- Dos columnas operativas: Próximas entregas + Alertas de stock -->
		<div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
			{#if can('orders')}
				<Card class="border-0 bg-transparent shadow-none sm:border sm:bg-card sm:shadow-xs">
					<CardHeader class="flex flex-row items-center justify-between gap-2 px-0 pt-0 pb-2.5 sm:p-6 sm:pb-3">
						<CardTitle class="text-base font-bold">Próximas entregas</CardTitle>
						<a
							href="/orders"
							class="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
						>
							<span>Ver todas ({activeOrders.length})</span>
							<ArrowRight class="size-3.5" />
						</a>
					</CardHeader>
					<CardContent class="p-0 sm:p-6 sm:pt-0 space-y-2.5 sm:space-y-2">
						{#if upcomingOrders.length === 0}
							<div class="flex flex-col items-center justify-center rounded-2xl sm:rounded-xl border border-dashed border-border bg-card sm:bg-transparent py-8 text-center">
								<CheckCircle2 class="size-7 text-emerald-500/60" />
								<p class="mt-2 text-sm font-medium text-foreground">Todo al día</p>
								<p class="mt-0.5 text-xs text-muted-foreground">No hay órdenes pendientes ahora.</p>
							</div>
						{:else}
							{#each upcomingOrders as order (order.id)}
								{@const balance = Math.max(0, order.totalAmount - order.paidAmount)}
								<a
									href={`/orders?q=${encodeURIComponent(order.orderNumber)}`}
									class="flex items-center justify-between gap-3 rounded-2xl sm:rounded-xl border border-border sm:border-border/70 bg-card sm:bg-muted/15 p-4 sm:px-3.5 sm:py-2.5 shadow-2xs sm:shadow-none transition-colors hover:border-primary/40 hover:bg-muted/35"
								>
									<div class="min-w-0 space-y-0.5">
										<div class="flex items-center gap-2">
											<span class="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] font-semibold text-muted-foreground">
												{order.orderNumber}
											</span>
											<span class="truncate text-base sm:text-sm font-bold sm:font-semibold text-foreground">
												{order.customerName}
											</span>
										</div>
										<div class="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
											<span
												class="inline-flex items-center gap-1"
												title={order.deliveryDate ? formatFullDateTime(order.deliveryDate) : undefined}
											>
												<Calendar class="size-3 text-primary" />
												{order.deliveryDate ? formatSmartDateTime(order.deliveryDate) : 'Inmediata'}
											</span>
											<span>·</span>
											<span>{order.items.length} ítem{order.items.length === 1 ? '' : 's'}</span>
										</div>
									</div>

									<div class="flex flex-col items-end gap-1 shrink-0">
										<span class="font-mono text-sm font-bold text-foreground">
											{formatCurrency(order.totalAmount)}
										</span>
										{#if order.status === 'unconfirmed'}
											<Badge variant="outline" class="border-secondary/40 bg-secondary/10 text-secondary text-[10px]">
												Por confirmar
											</Badge>
										{:else if isOrderReadyToDeliver(order)}
											<Badge variant="outline" class="border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px]">
												Lista
											</Badge>
										{:else if balance > 0}
											<span class="text-[11px] font-semibold text-amber-700 dark:text-amber-400">
												Debe {formatCurrency(balance)}
											</span>
										{/if}
									</div>
								</a>
							{/each}
						{/if}
					</CardContent>
				</Card>
			{/if}

			{#if can('inventory')}
				<Card class="border-0 bg-transparent shadow-none sm:border sm:bg-card sm:shadow-xs">
					<CardHeader class="flex flex-row items-center justify-between gap-2 px-0 pt-0 pb-2.5 sm:p-6 sm:pb-3">
						<CardTitle class="text-base font-bold">Stock para reponer</CardTitle>
						<a
							href="/inventory/stock?low=1"
							class="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
						>
							<span>Ver inventario</span>
							<ArrowRight class="size-3.5" />
						</a>
					</CardHeader>
					<CardContent class="p-0 sm:p-6 sm:pt-0 space-y-2.5 sm:space-y-2">
						{#if lowStockItems.length === 0}
							<div class="flex flex-col items-center justify-center rounded-2xl sm:rounded-xl border border-dashed border-border bg-card sm:bg-transparent py-8 text-center">
								<CheckCircle2 class="size-7 text-emerald-500/60" />
								<p class="mt-2 text-sm font-medium text-foreground">Stock saludable</p>
								<p class="mt-0.5 text-xs text-muted-foreground">
									Ningún ítem está por debajo de su mínimo.
								</p>
							</div>
						{:else}
							{#each lowStockItems.slice(0, 6) as item (item.id)}
								<a
									href={`/inventory/stock?q=${encodeURIComponent(item.name)}`}
									class="flex items-center justify-between gap-3 rounded-2xl sm:rounded-xl border border-border sm:border-border/70 bg-card sm:bg-muted/15 p-4 sm:px-3.5 sm:py-2.5 shadow-2xs sm:shadow-none transition-colors hover:border-primary/40 hover:bg-muted/35"
								>
									<div class="min-w-0">
										<p class="truncate text-base sm:text-sm font-bold sm:font-semibold text-foreground">{item.name}</p>
										<p class="text-xs text-muted-foreground">
											Mínimo: <span class="font-mono">{item.minStock} {item.baseUnit}</span>
										</p>
									</div>
									<Badge
										variant="outline"
										class="shrink-0 font-mono text-xs {item.currentStock <= 0
											? 'border-destructive/40 bg-destructive/10 text-destructive'
											: 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300'}"
									>
										{item.currentStock} {item.baseUnit}
									</Badge>
								</a>
							{/each}
						{/if}
					</CardContent>
				</Card>
			{/if}
		</div>
	</div>
</AppShell>
