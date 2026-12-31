<script lang="ts">
	import type {
		OrderWithItems,
		SalesProductWithItems
	} from '#lib/features/orders/domain/order.entity';
	import Clock from '@lucide/svelte/icons/clock';
	import Check from '@lucide/svelte/icons/check';
	import ShoppingBag from '@lucide/svelte/icons/shopping-bag';
	import TrendingUp from '@lucide/svelte/icons/trending-up';
	import TrendingDown from '@lucide/svelte/icons/trending-down';
	import Flame from '@lucide/svelte/icons/flame';
	import Calendar from '@lucide/svelte/icons/calendar';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import { formatCurrency, calculateOrderCost, calculateOrderProfit } from '../utils';

	interface Props {
		orders: OrderWithItems[];
		salesProducts?: SalesProductWithItems[];
		monthlyLossesByPeriod?: Record<string, number>;
		totalAllTimeLosses?: number;
	}

	let {
		orders,
		salesProducts = [],
		monthlyLossesByPeriod = {},
		totalAllTimeLosses = 0
	}: Props = $props();

	let selectedPeriod = $state<string>('current');
	let mobileExpanded = $state(false);

	const now = new Date();
	const currentYear = now.getFullYear();
	const currentMonth = now.getMonth();

	function formatMonthLabel(d: Date): string {
		const name = d.toLocaleDateString('es-AR', { month: 'long', year: 'numeric' });
		return name.charAt(0).toUpperCase() + name.slice(1);
	}

	const currentMonthLabel = $derived(formatMonthLabel(now));
	const currentMonthKey = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}`;

	const availableMonths = $derived.by(() => {
		const monthsMap = new Map<string, string>();
		monthsMap.set(currentMonthKey, currentMonthLabel);

		for (const o of orders) {
			const d = new Date(o.createdAt);
			if (!Number.isNaN(d.getTime())) {
				const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
				if (!monthsMap.has(key)) {
					monthsMap.set(key, formatMonthLabel(d));
				}
			}
		}

		for (const key of Object.keys(monthlyLossesByPeriod)) {
			if (!monthsMap.has(key)) {
				const [yStr, mStr] = key.split('-');
				const y = Number(yStr);
				const m = Number(mStr);
				if (Number.isFinite(y) && Number.isFinite(m) && m >= 1 && m <= 12) {
					monthsMap.set(key, formatMonthLabel(new Date(y, m - 1, 1)));
				}
			}
		}

		return Array.from(monthsMap.entries())
			.sort((a, b) => b[0].localeCompare(a[0]))
			.map(([key, label]) => ({ key, label }));
	});

	const activePeriodLabel = $derived.by(() => {
		if (selectedPeriod === 'all') return 'Histórico Total';
		if (selectedPeriod === 'current') return `Este Mes (${currentMonthLabel})`;
		const found = availableMonths.find((m) => m.key === selectedPeriod);
		return found ? found.label : selectedPeriod;
	});

	const periodOrders = $derived(
		orders.filter((o) => {
			if (selectedPeriod === 'all') return true;
			const targetKey = selectedPeriod === 'current' ? currentMonthKey : selectedPeriod;
			const d = new Date(o.createdAt);
			if (Number.isNaN(d.getTime())) return false;
			const orderKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
			return orderKey === targetKey;
		})
	);

	const costMap = $derived(
		new Map(salesProducts.map((sp) => [sp.id, sp.estimatedRecipeCost ?? 0]))
	);

	const pendingOrdersCount = $derived(orders.filter((o) => o.status === 'pending').length);
	const completedOrdersCount = $derived(periodOrders.filter((o) => o.status === 'completed').length);
	const activeOrders = $derived(
		periodOrders.filter((o) => o.status !== 'cancelled' && o.status !== 'unconfirmed')
	);
	const totalBilled = $derived(activeOrders.reduce((acc, o) => acc + o.totalAmount, 0));
	const totalCollected = $derived(
		activeOrders.reduce(
			(acc, o) => acc + (o.status === 'completed' ? o.totalAmount : o.paidAmount),
			0
		)
	);
	const totalPendingCollection = $derived(Math.max(0, totalBilled - totalCollected));

	const totalCost = $derived(
		activeOrders.reduce((acc, o) => acc + calculateOrderCost(o, costMap), 0)
	);
	const { profit: totalProfit, marginPct: overallMarginPct } = $derived(
		calculateOrderProfit(totalBilled, totalCost)
	);

	const effectivePeriodKey = $derived(
		selectedPeriod === 'current' ? currentMonthKey : selectedPeriod
	);
	const periodLosses = $derived(
		selectedPeriod === 'all'
			? totalAllTimeLosses
			: (monthlyLossesByPeriod[effectivePeriodKey] ?? 0)
	);
	const netOperatingProfit = $derived(totalProfit - periodLosses);
	const netMarginPct = $derived(
		totalBilled > 0 ? Math.round((netOperatingProfit / totalBilled) * 100) : 0
	);
</script>

<div class="space-y-3">
	<!-- Mobile (< md): Barra resumen compacta de 1 línea para ver pedidos sin scrollear -->
	<button
		type="button"
		onclick={() => (mobileExpanded = !mobileExpanded)}
		aria-expanded={mobileExpanded}
		class="flex w-full items-center justify-between gap-2 rounded-2xl border border-border bg-card px-3.5 py-2.5 text-left shadow-2xs transition-colors hover:bg-muted/30 cursor-pointer md:hidden"
	>
		<div class="flex min-w-0 items-center gap-2.5 text-xs">
			<div class="flex items-center gap-1.5 min-w-0">
				{#if netOperatingProfit < 0}
					<TrendingDown class="size-3.5 shrink-0 text-destructive" />
				{:else}
					<TrendingUp class="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
				{/if}
				<span
					class="font-mono font-bold truncate {netOperatingProfit < 0
						? 'text-destructive'
						: 'text-foreground'}"
				>
					{formatCurrency(netOperatingProfit)}
				</span>
			</div>
			{#if periodLosses > 0}
				<span class="text-border">·</span>
				<div class="flex items-center gap-1 min-w-0 text-amber-700 dark:text-amber-400">
					<Flame class="size-3 shrink-0" />
					<span class="font-mono font-bold truncate">-{formatCurrency(periodLosses)}</span>
				</div>
			{/if}
			<span class="text-border">·</span>
			<div class="flex items-center gap-1 min-w-0">
				<span class="text-muted-foreground">Cobrar:</span>
				<span
					class="font-mono font-bold truncate {totalPendingCollection > 0
						? 'text-amber-600 dark:text-amber-400'
						: 'text-foreground'}"
				>
					{formatCurrency(totalPendingCollection)}
				</span>
			</div>
		</div>

		<span class="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-primary">
			<span>{mobileExpanded ? 'Ocultar' : 'Métricas'}</span>
			<ChevronDown class="size-3.5 transition-transform duration-200 {mobileExpanded ? 'rotate-180' : ''}" />
		</span>
	</button>

	<!-- Contenido completo de KPIs (siempre visible en md+, colapsable en mobile) -->
	<div class="{mobileExpanded ? 'space-y-3' : 'hidden md:block md:space-y-3'}">
	<!-- Barra superior con selector de período / mes -->
	<div class="flex flex-wrap items-center justify-between gap-3 px-1">
		<div class="flex items-center gap-2">
			<span class="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
				Métricas Financieras
			</span>
			<span
				class="inline-flex items-center gap-1 rounded-md bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary"
			>
				<Calendar class="size-3" />
				<span>{activePeriodLabel}</span>
			</span>
		</div>

		<!-- Selector de Período -->
		<div class="flex items-center gap-2">
			<label for="period-select" class="text-xs text-muted-foreground hidden sm:inline">
				Período:
			</label>
			<select
				id="period-select"
				bind:value={selectedPeriod}
				class="h-8 rounded-lg border border-border bg-card px-2.5 py-1 text-base sm:text-xs font-medium text-foreground shadow-2xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring cursor-pointer"
			>
				<option value="current">Este Mes ({currentMonthLabel})</option>
				{#each availableMonths.filter((m) => m.key !== currentMonthKey) as m}
					<option value={m.key}>{m.label}</option>
				{/each}
				<option value="all">Todo el Historial</option>
			</select>
		</div>
	</div>

	<!-- Grid de 4 tarjetas (2x2 compacto en mobile, 4 columnas en desktop) -->
	<div class="grid grid-cols-2 gap-2.5 sm:gap-4 lg:grid-cols-4">
		<!-- KPI 1: Órdenes Pendientes -->
		<div
			class="rounded-2xl border {pendingOrdersCount > 0
				? 'border-amber-500/30 bg-amber-500/5'
				: 'border-border bg-card'} p-3 sm:p-5 shadow-xs space-y-1.5 sm:space-y-2"
		>
			<span class="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-muted-foreground block truncate">
				Órdenes Pendientes
			</span>
			<div class="flex items-center gap-2 sm:gap-3 pt-0.5">
				<div
					class="flex size-8 sm:size-11 shrink-0 items-center justify-center rounded-xl sm:rounded-2xl {pendingOrdersCount > 0
						? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
						: 'bg-muted text-muted-foreground'}"
				>
					<Clock class="size-4 sm:size-6" />
				</div>
				<div
					class="font-mono text-lg sm:text-3xl font-bold tracking-tight {pendingOrdersCount > 0
						? 'text-amber-600 dark:text-amber-400'
						: 'text-foreground'}"
				>
					{pendingOrdersCount}
				</div>
			</div>
			<p class="text-[11px] sm:text-xs text-muted-foreground truncate">
				{pendingOrdersCount > 0 ? 'Con encargos pendientes' : 'Sin entregas pendientes'}
			</p>
		</div>

		<!-- KPI 2: Órdenes Completadas -->
		<div class="rounded-2xl border border-border bg-card p-3 sm:p-5 shadow-xs space-y-1.5 sm:space-y-2">
			<span class="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-muted-foreground block truncate">
				Completadas ({selectedPeriod === 'all' ? 'Hist.' : 'Mes'})
			</span>
			<div class="flex items-center gap-2 sm:gap-3 pt-0.5">
				<div
					class="flex size-8 sm:size-11 shrink-0 items-center justify-center rounded-xl sm:rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-success/90"
				>
					<Check class="size-4 sm:size-6" />
				</div>
				<div
					class="font-mono text-lg sm:text-3xl font-bold tracking-tight text-emerald-600 dark:text-success/90"
				>
					{completedOrdersCount}
				</div>
			</div>
			<p class="text-[11px] sm:text-xs text-muted-foreground truncate">Totalmente entregadas</p>
		</div>

		<!-- KPI 3: Ganancia Neta Operativa (Bruta por Ventas - Mermas) -->
		<div
			class="rounded-2xl border {netOperatingProfit < 0
				? 'border-destructive/35 bg-destructive/5'
				: netOperatingProfit > 0
					? 'border-emerald-500/30 bg-emerald-500/5'
					: 'border-border bg-card'} p-3 sm:p-5 shadow-xs space-y-1.5 sm:space-y-2"
		>
			<div class="flex items-center justify-between gap-1.5">
				<span class="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-muted-foreground block truncate">
					Ganancia Neta ({selectedPeriod === 'all' ? 'Hist.' : 'Mes'})
				</span>
				{#if totalBilled > 0}
					<span
						class="shrink-0 rounded-full px-1.5 py-0.2 font-mono text-[10px] font-bold {netOperatingProfit < 0
							? 'bg-destructive/15 text-destructive'
							: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'}"
						title="Margen neto operativo sobre {formatCurrency(totalBilled)} facturados"
					>
						{netMarginPct}%
					</span>
				{/if}
			</div>
			<div class="flex items-center gap-2 sm:gap-3 pt-0.5">
				<div
					class="flex size-8 sm:size-11 shrink-0 items-center justify-center rounded-xl sm:rounded-2xl {netOperatingProfit < 0
						? 'bg-destructive/15 text-destructive'
						: netOperatingProfit > 0
							? 'bg-emerald-500/15 text-emerald-600 dark:text-success/90'
							: 'bg-muted text-muted-foreground'}"
				>
					{#if netOperatingProfit < 0}
						<TrendingDown class="size-4 sm:size-6" />
					{:else}
						<TrendingUp class="size-4 sm:size-6" />
					{/if}
				</div>
				<div
					class="font-mono text-base sm:text-2xl xl:text-3xl font-bold tracking-tight truncate {netOperatingProfit < 0
						? 'text-destructive'
						: netOperatingProfit > 0
							? 'text-emerald-600 dark:text-success/90'
							: 'text-foreground'}"
				>
					{formatCurrency(netOperatingProfit)}
				</div>
			</div>
			<div class="space-y-0.5 pt-0.5 border-t border-border/50 text-[10px] sm:text-[11px] font-mono">
				<div
					class="flex items-center justify-between gap-1 text-muted-foreground"
					title="Ganancia bruta por ventas sobre {formatCurrency(totalBilled)} facturados ({overallMarginPct}% margen bruto)"
				>
					<span class="font-sans truncate">Bruta ventas:</span>
					<span class="font-semibold text-foreground shrink-0">
						{formatCurrency(totalProfit)} <span class="text-muted-foreground">({overallMarginPct}%)</span>
					</span>
				</div>
				<div
					class="flex items-center justify-between gap-1 {periodLosses > 0
						? 'text-destructive font-semibold'
						: 'text-muted-foreground'}"
					title="Pérdidas registradas por mermas y vencimientos en el período"
				>
					<span class="font-sans inline-flex items-center gap-1 truncate">
						<Flame class="size-3 shrink-0 {periodLosses > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-muted-foreground/60'}" />
						<span>Mermas:</span>
					</span>
					<span class="shrink-0">-{formatCurrency(periodLosses)}</span>
				</div>
			</div>
		</div>

		<!-- KPI 4: Saldo por Cobrar -->
		<div
			class="rounded-2xl border {totalPendingCollection > 0
				? 'border-amber-500/30 bg-amber-500/5'
				: 'border-border bg-card'} p-3 sm:p-5 shadow-xs space-y-1.5 sm:space-y-2"
		>
			<span class="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-muted-foreground block truncate">
				Saldo por Cobrar
			</span>
			<div class="flex items-center gap-2 sm:gap-3 pt-0.5">
				<div
					class="flex size-8 sm:size-11 shrink-0 items-center justify-center rounded-xl sm:rounded-2xl {totalPendingCollection > 0
						? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
						: 'bg-muted text-muted-foreground'}"
				>
					<ShoppingBag class="size-4 sm:size-6" />
				</div>
				<div
					class="font-mono text-base sm:text-3xl font-bold tracking-tight truncate {totalPendingCollection > 0
						? 'text-amber-600 dark:text-amber-400'
						: 'text-foreground'}"
				>
					{formatCurrency(totalPendingCollection)}
				</div>
			</div>
			<p class="text-[11px] sm:text-xs text-muted-foreground truncate">
				{totalPendingCollection > 0 ? 'Pagos pendientes' : 'Cuentas al día'}
			</p>
		</div>
	</div>
	</div>
</div>
