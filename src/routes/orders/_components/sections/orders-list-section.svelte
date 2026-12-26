<script lang="ts">
	import type { OrderWithItems } from '#lib/features/orders/domain/order.entity';
	import {
		hasOrderPendingBalance,
		isOrderReadyToDeliver,
		ORDER_STATUS_LABELS
	} from '#lib/features/orders/domain/order.entity';
	import TablePagination from '#lib/components/ui/pagination/table-pagination.svelte';
	import { ActionMenu, type ActionMenuItem } from '#lib/components/ui/action-menu';
	import { Button } from '#lib/components/ui/button';
	import { Badge } from '#lib/components/ui/badge';
	import { Input } from '#lib/components/ui/input';
	import { Card, CardContent, CardHeader } from '#lib/components/ui/card';
	import Search from '@lucide/svelte/icons/search';
	import ShoppingBag from '@lucide/svelte/icons/shopping-bag';
	import Calendar from '@lucide/svelte/icons/calendar';
	import Check from '@lucide/svelte/icons/check';
	import MessageSquare from '@lucide/svelte/icons/message-square';
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
	import PackageCheck from '@lucide/svelte/icons/package-check';
	import Eye from '@lucide/svelte/icons/eye';
	import X from '@lucide/svelte/icons/x';
	import Zap from '@lucide/svelte/icons/zap';
	import DollarSign from '@lucide/svelte/icons/dollar-sign';
	import Layers from '@lucide/svelte/icons/layers';
	import { formatCurrency, formatDateTime } from '../utils';
	import { formatFullDateTime } from '#lib/utils/format-date';
	import { extractDraftLineDisplay } from '#lib/features/drafts/domain/draft-display';
	import { readUrlParam, syncUrlParams } from '#lib/utils/url-params';
	import {
		normalizeCustomerPhone,
		phonesMatchCustomer
	} from '#lib/features/customers/domain/customer.entity';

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

	type SimpleFilter = 'active' | 'unconfirmed' | 'production' | 'ready' | 'unpaid' | 'history';
	const VALID_FILTERS: readonly SimpleFilter[] = [
		'active',
		'unconfirmed',
		'production',
		'ready',
		'unpaid',
		'history'
	];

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

	function isInProduction(order: OrderWithItems): boolean {
		return order.status === 'pending' && !isOrderReadyToDeliver(order);
	}

	function isActiveOrder(order: OrderWithItems): boolean {
		return order.status === 'unconfirmed' || order.status === 'pending';
	}

	function buildOrderActions(order: OrderWithItems): ActionMenuItem[] {
		const ready = isOrderReadyToDeliver(order);
		const inProd = isInProduction(order);
		const balance = getRemainingBalance(order);
		const hasBalance = hasOrderPendingBalance(order);
		const items: ActionMenuItem[] = [];

		if (order.status === 'unconfirmed') {
			items.push({
				label: 'Confirmar pedido',
				icon: Check,
				variant: 'primary',
				onclick: () => onConfirmOrder(order)
			});
		} else if (inProd && onProduceOrders) {
			items.push({
				label: 'Marcar listo',
				icon: CheckCircle2,
				variant: 'primary',
				onclick: () => onProduceOrders([order], order.orderNumber)
			});
		} else if (ready || inProd) {
			items.push({
				label: hasBalance ? 'Cobrar y entregar' : 'Entregar',
				icon: PackageCheck,
				variant: 'primary',
				onclick: () => onDeliverOrder(order)
			});
		} else if (order.status === 'completed' && hasBalance) {
			items.push({
				label: `Cobrar saldo (${formatCurrency(balance)})`,
				icon: DollarSign,
				variant: 'warning',
				onclick: () => onPayOrder(order)
			});
		}

		if (inProd && onProduceOrders) {
			items.push({
				label: 'Entregar directo',
				icon: PackageCheck,
				title: 'Entregar sin paso intermedio',
				onclick: () => onDeliverOrder(order)
			});
		}

		if (hasBalance && order.status !== 'completed' && order.status !== 'cancelled') {
			items.push({
				label: `Registrar cobro (${formatCurrency(balance)})`,
				icon: DollarSign,
				variant: 'warning',
				onclick: () => onPayOrder(order)
			});
		}

		items.push({
			label: 'Ver detalle',
			icon: Eye,
			separatorBefore: items.length > 0,
			onclick: () => onViewOrder(order)
		});

		if (order.transactionId) {
			items.push({
				label: 'Ver chat',
				icon: MessageSquare,
				href: `/messages?chat=${encodeURIComponent(order.transactionId)}`
			});
		}

		if (order.status === 'unconfirmed' || order.status === 'pending') {
			items.push({
				label: 'Cancelar orden',
				icon: X,
				variant: 'destructive',
				separatorBefore: true,
				onclick: () => onCancelOrder(order)
			});
		}

		return items;
	}

	function getRemainingBalance(order: OrderWithItems): number {
		return Math.max(0, Number((order.totalAmount - order.paidAmount).toFixed(2)));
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

	function normalizeSearchText(text: string): string {
		return text
			.toLowerCase()
			.normalize('NFD')
			.replace(/[\u0300-\u036f]/g, '')
			.trim();
	}

	const filteredOrders = $derived.by(() => {
		const list = orders.filter((order) => {
			switch (activeFilter) {
				case 'active':
					if (!isActiveOrder(order)) return false;
					break;
				case 'unconfirmed':
					if (order.status !== 'unconfirmed') return false;
					break;
				case 'production':
					if (!isInProduction(order)) return false;
					break;
				case 'ready':
					if (!isOrderReadyToDeliver(order)) return false;
					break;
				case 'unpaid':
					if (!hasOrderPendingBalance(order)) return false;
					break;
				case 'history':
					if (order.status !== 'completed' && order.status !== 'cancelled') return false;
					if (!includeCancelledInHistory && order.status === 'cancelled') return false;
					break;
			}

			if (searchQuery.trim()) {
				const q = normalizeSearchText(searchQuery);
				const qDigits = normalizeCustomerPhone(searchQuery);
				const qLetters = q.replace(/[^a-z\s]+/g, ' ').replace(/\s+/g, ' ').trim();

				const matchHeader =
					normalizeSearchText(order.orderNumber).includes(q) ||
					normalizeSearchText(order.customerName).includes(q) ||
					normalizeSearchText(order.notes ?? '').includes(q);
				const matchItems = order.items.some((i) => normalizeSearchText(i.productName).includes(q));

				const phoneNorm = normalizeCustomerPhone(order.customerPhone);
				const txNorm = normalizeCustomerPhone(order.transactionId);
				const matchPhone =
					qDigits.length >= 2 &&
					(phoneNorm.includes(qDigits) ||
						txNorm.includes(qDigits) ||
						(qDigits.length >= 7 &&
							(phonesMatchCustomer(order.customerPhone, qDigits) ||
								phonesMatchCustomer(order.transactionId, qDigits))));

				if (qLetters && qDigits.length >= 2) {
					return (
						matchHeader ||
						matchItems ||
						(normalizeSearchText(order.customerName).includes(qLetters) && matchPhone)
					);
				}

				return matchHeader || matchItems || matchPhone;
			}
			return true;
		});

		// En vistas activas, ordenar por fecha de entrega más próxima primero; en historial, más recientes primero.
		return [...list].sort((a, b) => {
			if (activeFilter === 'history') {
				return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
			}
			const tA = a.deliveryDate ? new Date(a.deliveryDate).getTime() : Number.MAX_SAFE_INTEGER;
			const tB = b.deliveryDate ? new Date(b.deliveryDate).getTime() : Number.MAX_SAFE_INTEGER;
			if (tA !== tB) return tA - tB;
			return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
		});
	});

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
							{#each paginatedOrders as order (order.id)}
								{@const ready = isOrderReadyToDeliver(order)}
								{@const inProd = isInProduction(order)}
								{@const balance = getRemainingBalance(order)}
								{@const hasBalance = hasOrderPendingBalance(order)}
								{@const doneLinesCount = order.items.filter((i) => i.status === 'ready' || i.status === 'delivered').length}
								{@const hasPartialProgress = inProd && doneLinesCount > 0 && doneLinesCount < order.items.length}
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
										{#if order.status === 'unconfirmed'}
											<Badge variant="outline" class="border-secondary/40 bg-secondary/10 text-secondary text-[11px]">
												{ORDER_STATUS_LABELS.unconfirmed}
											</Badge>
										{:else if ready}
											<Badge variant="outline" class="border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[11px] gap-1">
												<PackageCheck class="size-3" />
												Lista
											</Badge>
										{:else if order.status === 'pending'}
											<div class="flex flex-col items-start gap-1">
												<Badge variant="outline" class="border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300 text-[11px]">
													{ORDER_STATUS_LABELS.pending}
												</Badge>
												{#if hasPartialProgress}
													<span class="text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
														{doneLinesCount}/{order.items.length} avanzados
													</span>
												{/if}
											</div>
										{:else if order.status === 'completed'}
											<Badge variant="outline" class="border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[11px]">
												{ORDER_STATUS_LABELS.completed}
											</Badge>
										{:else}
											<Badge variant="outline" class="border-destructive/40 bg-destructive/10 text-destructive text-[11px]">
												{ORDER_STATUS_LABELS.cancelled}
											</Badge>
										{/if}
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
											<ActionMenu items={buildOrderActions(order)} />
										</div>
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>

				<!-- MOBILE: Tarjetas compactas accionables en 1 toque -->
				<div class="grid grid-cols-1 gap-3 md:hidden">
					{#each paginatedOrders as order (order.id)}
						{@const ready = isOrderReadyToDeliver(order)}
						{@const inProd = isInProduction(order)}
						{@const balance = getRemainingBalance(order)}
						{@const hasBalance = hasOrderPendingBalance(order)}
						{@const doneLinesCount = order.items.filter((i) => i.status === 'ready' || i.status === 'delivered').length}
						{@const hasPartialProgress = inProd && doneLinesCount > 0 && doneLinesCount < order.items.length}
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

									{#if order.status === 'unconfirmed'}
										<Badge variant="outline" class="shrink-0 border-secondary/40 bg-secondary/10 text-secondary text-[11px]">
											{ORDER_STATUS_LABELS.unconfirmed}
										</Badge>
									{:else if ready}
										<Badge variant="outline" class="shrink-0 border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[11px]">
											Lista
										</Badge>
									{:else if order.status === 'pending'}
										<div class="flex flex-col items-end gap-1 shrink-0">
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

									<ActionMenu items={buildOrderActions(order)} triggerVariant="outline" />
								</div>
							</div>
						</div>
					{/each}
				</div>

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
