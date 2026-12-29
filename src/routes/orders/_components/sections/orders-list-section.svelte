<script lang="ts">
	import type { OrderWithItems } from '#lib/features/orders/domain/order.entity';
	import {
		hasOrderPendingBalance,
		isOrderReadyToDeliver
	} from '#lib/features/orders/domain/order.entity';
	import TablePagination from '#lib/components/ui/pagination/table-pagination.svelte';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Card, CardContent, CardHeader } from '#lib/components/ui/card';
	import Search from '@lucide/svelte/icons/search';
	import ShoppingBag from '@lucide/svelte/icons/shopping-bag';
	import PackageCheck from '@lucide/svelte/icons/package-check';
	import DollarSign from '@lucide/svelte/icons/dollar-sign';
	import Layers from '@lucide/svelte/icons/layers';
	import { readUrlParam, syncUrlParams } from '#lib/utils/url-params';
	import {
		VALID_FILTERS,
		buildOrderActions,
		filterAndSortOrders,
		isActiveOrder,
		isInProduction,
		type SimpleFilter
	} from './orders-list-helpers';
	import OrdersListTable from './orders-list-table.svelte';
	import OrdersListCards from './orders-list-cards.svelte';

	interface Props {
		orders: OrderWithItems[];
		onViewOrder: (order: OrderWithItems) => void;
		onPayOrder: (order: OrderWithItems) => void;
		onDeliverOrder: (order: OrderWithItems) => void;
		onCancelOrder: (order: OrderWithItems) => void;
		onConfirmOrder: (order: OrderWithItems) => void;
		onProduceOrders?: (orders: OrderWithItems[], periodLabel: string) => void;
	}

	let {
		orders,
		onViewOrder,
		onPayOrder,
		onDeliverOrder,
		onCancelOrder,
		onConfirmOrder,
		onProduceOrders
	}: Props = $props();

	function parseInitialFilter(): SimpleFilter {
		const raw = readUrlParam('filter');
		return raw && (VALID_FILTERS as readonly string[]).includes(raw)
			? (raw as SimpleFilter)
			: 'active';
	}

	let searchQuery = $state(readUrlParam('q') ?? '');
	let activeFilter = $state<SimpleFilter>(parseInitialFilter());
	let includeCancelledInHistory = $state(readUrlParam('cancelled') === '1');
	let currentPage = $state(Math.max(1, Number(readUrlParam('page') ?? '1') || 1));
	let pageSize = $state(15);
	let initializedFilterKey = $state(false);

	function getActions(order: OrderWithItems) {
		return buildOrderActions(order, {
			onViewOrder,
			onPayOrder,
			onDeliverOrder,
			onCancelOrder,
			onConfirmOrder,
			onProduceOrders
		});
	}

	const activeOrdersCount = $derived(orders.filter(isActiveOrder).length);
	const unconfirmedCount = $derived(orders.filter((o) => o.status === 'unconfirmed').length);
	const productionOrders = $derived(orders.filter(isInProduction));
	const readyCount = $derived(orders.filter((o) => isOrderReadyToDeliver(o)).length);
	const unpaidCount = $derived(orders.filter((o) => hasOrderPendingBalance(o)).length);
	const historyCount = $derived(
		orders.filter((o) => o.status === 'completed' || o.status === 'cancelled').length
	);

	// Si el filtro estaba en "unconfirmed" y ya se confirmaron todas, volver a "active"
	$effect(() => {
		if (activeFilter === 'unconfirmed' && unconfirmedCount === 0) {
			activeFilter = 'active';
		}
	});

	const filteredOrders = $derived(
		filterAndSortOrders({
			orders,
			activeFilter,
			searchQuery,
			includeCancelledInHistory
		})
	);

	$effect(() => {
		void searchQuery;
		void activeFilter;
		void includeCancelledInHistory;
		if (initializedFilterKey) {
			currentPage = 1;
		} else {
			initializedFilterKey = true;
		}
	});

	$effect(() => {
		syncUrlParams(
			{
				filter: activeFilter,
				q: searchQuery.trim() || null,
				cancelled: activeFilter === 'history' && includeCancelledInHistory ? '1' : null,
				page: currentPage > 1 ? currentPage : null
			},
			{ filter: 'active', page: '1' }
		);
	});

	const paginatedOrders = $derived(
		filteredOrders.slice((currentPage - 1) * pageSize, currentPage * pageSize)
	);
</script>

<Card class="border-0 bg-transparent shadow-none sm:border sm:bg-card sm:shadow-xs">
	<CardHeader class="space-y-3 px-0 pt-0 pb-3 sm:p-6 sm:pb-4">
		<!-- Fila única de filtros esenciales + buscador -->
		<div class="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
			<div class="flex items-center gap-1.5 overflow-x-auto pb-1 lg:flex-wrap lg:pb-0">
				<Button
					size="sm"
					class="h-9 sm:h-8 shrink-0 whitespace-nowrap"
					variant={activeFilter === 'active' ? 'default' : 'outline'}
					onclick={() => (activeFilter = 'active')}
				>
					Activos ({activeOrdersCount})
				</Button>

				{#if unconfirmedCount > 0}
					<Button
						size="sm"
						variant={activeFilter === 'unconfirmed' ? 'default' : 'outline'}
						class="h-9 sm:h-8 shrink-0 whitespace-nowrap {activeFilter !== 'unconfirmed'
							? 'border-secondary/40 bg-secondary/10 text-secondary'
							: ''}"
						onclick={() => (activeFilter = 'unconfirmed')}
					>
						Por confirmar ({unconfirmedCount})
					</Button>
				{/if}

				<Button
					size="sm"
					class="h-9 sm:h-8 shrink-0 whitespace-nowrap"
					variant={activeFilter === 'production' ? 'default' : 'outline'}
					onclick={() => (activeFilter = 'production')}
				>
					En producción ({productionOrders.length})
				</Button>

				<Button
					size="sm"
					class="h-9 sm:h-8 shrink-0 whitespace-nowrap {activeFilter !== 'ready' && readyCount > 0
						? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
						: ''}"
					variant={activeFilter === 'ready' ? 'default' : 'outline'}
					onclick={() => (activeFilter = 'ready')}
				>
					<PackageCheck class="mr-1 size-3.5" />
					Listos ({readyCount})
				</Button>

				<Button
					size="sm"
					class="h-9 sm:h-8 shrink-0 whitespace-nowrap {activeFilter !== 'unpaid' && unpaidCount > 0
						? 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300'
						: ''}"
					variant={activeFilter === 'unpaid' ? 'default' : 'outline'}
					onclick={() => (activeFilter = 'unpaid')}
				>
					<DollarSign class="mr-0.5 size-3.5" />
					Con saldo ({unpaidCount})
				</Button>

				<Button
					size="sm"
					class="h-9 sm:h-8 shrink-0 whitespace-nowrap"
					variant={activeFilter === 'history' ? 'default' : 'outline'}
					onclick={() => (activeFilter = 'history')}
				>
					Historial ({historyCount})
				</Button>
			</div>

			<div class="flex items-center gap-2">
				<div class="relative flex-1 lg:w-64">
					<Search class="pointer-events-none absolute top-3 sm:top-2.5 left-3 size-4 text-muted-foreground" />
					<Input
						type="search"
						inputmode="search"
						placeholder="Buscar orden, cliente, teléfono o producto..."
						bind:value={searchQuery}
						class="h-10 sm:h-9 pl-9 text-base sm:text-sm"
					/>
				</div>

				{#if activeFilter === 'production' && productionOrders.length > 1 && onProduceOrders}
					<Button
						type="button"
						size="sm"
						variant="secondary"
						class="h-10 sm:h-9 shrink-0 gap-1.5 cursor-pointer"
						onclick={() => onProduceOrders(productionOrders, 'En producción')}
					>
						<Layers class="size-3.5" />
						<span class="sm:hidden">Todos listos</span>
						<span class="hidden sm:inline">Marcar todos listos</span>
					</Button>
				{/if}
			</div>
		</div>

		{#if activeFilter === 'history'}
			<label class="inline-flex w-fit cursor-pointer items-center gap-2 text-xs text-muted-foreground">
				<input
					type="checkbox"
					bind:checked={includeCancelledInHistory}
					class="size-3.5 rounded border-border accent-primary"
				/>
				<span>Mostrar canceladas</span>
			</label>
		{/if}
	</CardHeader>

	<CardContent class="p-0 sm:p-6 sm:pt-3">
		{#if filteredOrders.length > 0}
			<div class="space-y-4">
				<OrdersListTable
					orders={paginatedOrders}
					{onViewOrder}
					{onPayOrder}
					{getActions}
				/>

				<OrdersListCards
					orders={paginatedOrders}
					{onViewOrder}
					{onPayOrder}
					{onDeliverOrder}
					{onConfirmOrder}
					{onProduceOrders}
					{getActions}
				/>

				<TablePagination
					totalItems={filteredOrders.length}
					bind:currentPage
					bind:pageSize
					itemLabel="órdenes"
				/>
			</div>
		{:else}
			<div class="flex flex-col items-center justify-center rounded-xl border border-dashed border-border py-12 text-center">
				<ShoppingBag class="mb-2 size-8 text-muted-foreground/40" />
				<p class="text-sm font-medium text-foreground">No hay órdenes en esta vista</p>
				<p class="mt-1 text-xs text-muted-foreground">
					{#if searchQuery.trim()}
						Prueba cambiando la búsqueda o seleccionando otro filtro.
					{:else if activeFilter === 'active'}
						No tienes pedidos pendientes en este momento.
					{:else}
						Cuando haya órdenes en este estado aparecerán aquí.
					{/if}
				</p>
			</div>
		{/if}
	</CardContent>
</Card>
