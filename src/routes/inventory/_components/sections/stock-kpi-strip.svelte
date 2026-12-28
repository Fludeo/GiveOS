<script lang="ts">
	import type { Item } from '#lib/features/items/domain/item.entity';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import Boxes from '@lucide/svelte/icons/boxes';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Clock from '@lucide/svelte/icons/clock';
	import Flame from '@lucide/svelte/icons/flame';
	import Package from '@lucide/svelte/icons/package';
	import { formatCurrency } from '../utils';

	interface Props {
		items: Item[];
		lowStockCount: number;
		expiringSoonCount: number;
		totalInventoryValue: number;
		monthlyLossSummary: { totalLossCost: number; count: number; periodKey: string };
		onlyLowStock: boolean;
		onlyExpiringSoon: boolean;
		onOpenLosses?: () => void;
	}

	let {
		items,
		lowStockCount,
		expiringSoonCount,
		totalInventoryValue,
		monthlyLossSummary,
		onlyLowStock = $bindable(),
		onlyExpiringSoon = $bindable(),
		onOpenLosses
	}: Props = $props();

	let showMobileSummary = $state(false);
</script>

<!-- Barra resumen compacta en mobile (< md): KPIs colapsables con filtro rápido de stock bajo -->
<div class="md:hidden">
	<div class="flex items-center justify-between gap-2 rounded-2xl border border-border bg-card px-3.5 py-2.5 shadow-xs">
		<div class="flex items-center gap-2 min-w-0 flex-wrap text-xs">
			<span class="font-mono font-bold text-foreground">{items.length} ítems</span>
			<span class="text-muted-foreground/50">·</span>
			{#if lowStockCount > 0}
				<button
					type="button"
					onclick={() => (onlyLowStock = !onlyLowStock)}
					class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold transition-colors cursor-pointer {onlyLowStock
						? 'bg-destructive text-destructive-foreground'
						: 'bg-destructive/15 text-destructive'}"
					title="Filtrar ítems con stock bajo"
				>
					<AlertTriangle class="size-3 shrink-0" />
					<span>{lowStockCount} {lowStockCount === 1 ? 'bajo' : 'bajos'}</span>
				</button>
			{:else}
				<span class="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">Stock OK</span>
			{/if}
			{#if expiringSoonCount > 0}
				<span class="text-muted-foreground/50">·</span>
				<button
					type="button"
					onclick={() => (onlyExpiringSoon = !onlyExpiringSoon)}
					class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold transition-colors cursor-pointer {onlyExpiringSoon
						? 'bg-amber-600 text-white'
						: 'bg-amber-500/15 text-amber-700 dark:text-amber-400'}"
					title="Filtrar ítems próximos a vencer"
				>
					<Clock class="size-3 shrink-0" />
					<span>{expiringSoonCount} por vencer</span>
				</button>
			{/if}
			<span class="text-muted-foreground/50">·</span>
			<span class="font-mono font-semibold text-muted-foreground truncate">
				{formatCurrency(totalInventoryValue)}
			</span>
			{#if monthlyLossSummary.count > 0}
				<span class="text-muted-foreground/50">·</span>
				<button
					type="button"
					onclick={() => onOpenLosses?.()}
					class="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 font-mono text-[11px] font-bold text-amber-700 dark:text-amber-400 cursor-pointer"
					title="Ver historial de mermas del mes"
				>
					<Flame class="size-3 shrink-0" />
					<span>-{formatCurrency(monthlyLossSummary.totalLossCost)}</span>
				</button>
			{/if}
		</div>

		<button
			type="button"
			onclick={() => (showMobileSummary = !showMobileSummary)}
			class="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
			aria-expanded={showMobileSummary}
		>
			<span>Resumen</span>
			<ChevronDown class="size-3.5 transition-transform {showMobileSummary ? 'rotate-180' : ''}" />
		</button>
	</div>
</div>

<div class="{showMobileSummary ? 'grid' : 'hidden md:grid'} grid-cols-2 gap-2.5 sm:gap-4 lg:grid-cols-4">
	<!-- KPI 1: Catálogo (Primary / Blue) -->
	<div class="rounded-2xl border border-border bg-card p-3 sm:p-5 shadow-xs space-y-1.5 sm:space-y-2">
		<span class="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-muted-foreground block truncate">
			Catálogo
		</span>
		<div class="flex items-center gap-2 sm:gap-3 pt-0.5">
			<div class="flex size-8 sm:size-11 shrink-0 items-center justify-center rounded-xl sm:rounded-2xl bg-primary/10 text-primary">
				<Package class="size-4 sm:size-6" />
			</div>
			<div class="font-mono text-lg sm:text-3xl font-bold tracking-tight text-foreground truncate">
				{items.length} <span class="text-xs sm:text-sm font-semibold text-muted-foreground font-sans">ítems</span>
			</div>
		</div>
		<p class="text-[11px] sm:text-xs text-muted-foreground truncate">
			{items.filter((i) => i.replenishmentMode === 'buy').length} compra ·
			{items.filter((i) => i.replenishmentMode === 'make').length} prod. ·
			{items.filter((i) => i.replenishmentMode === 'both').length} ambos
		</p>
	</div>

	<!-- KPI 2: Stock Bajo (Destructive / Warning) -->
	<div class="rounded-2xl border {lowStockCount > 0 ? 'border-destructive/30 bg-destructive/5' : 'border-border bg-card'} p-3 sm:p-5 shadow-xs space-y-1.5 sm:space-y-2">
		<span class="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-muted-foreground block truncate">
			Stock Bajo
		</span>
		<div class="flex items-center gap-2 sm:gap-3 pt-0.5">
			<div
				class="flex size-8 sm:size-11 shrink-0 items-center justify-center rounded-xl sm:rounded-2xl {lowStockCount > 0
					? 'bg-destructive/15 text-destructive'
					: 'bg-muted text-muted-foreground'}"
			>
				<AlertTriangle class="size-4 sm:size-6" />
			</div>
			<div class="font-mono text-lg sm:text-3xl font-bold tracking-tight {lowStockCount > 0 ? 'text-destructive' : 'text-foreground'}">
				{lowStockCount}
			</div>
		</div>
		<p class="text-[11px] sm:text-xs text-muted-foreground truncate">
			{lowStockCount > 0 ? 'Bajo mínimo de alerta' : 'Sobre el mínimo'}
		</p>
	</div>

	<!-- KPI 3: Valor en Stock (Secondary / Indigo) -->
	<div class="rounded-2xl border border-border bg-card p-3 sm:p-5 shadow-xs space-y-1.5 sm:space-y-2">
		<span class="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-muted-foreground block truncate">
			Valor en Stock
		</span>
		<div class="flex items-center gap-2 sm:gap-3 pt-0.5">
			<div class="flex size-8 sm:size-11 shrink-0 items-center justify-center rounded-xl sm:rounded-2xl bg-secondary/15 text-secondary">
				<Boxes class="size-4 sm:size-6" />
			</div>
			<div class="font-mono text-base sm:text-2xl xl:text-3xl font-bold tracking-tight text-foreground truncate">
				{formatCurrency(totalInventoryValue)}
			</div>
		</div>
		<p class="text-[11px] sm:text-xs text-muted-foreground truncate">
			Costo valorizado total
		</p>
	</div>

	<!-- KPI 4: Mermas del Mes (Clickable → Pestaña Mermas) -->
	<button
		type="button"
		onclick={() => onOpenLosses?.()}
		class="text-left rounded-2xl border transition-all p-3 sm:p-5 shadow-xs space-y-1.5 sm:space-y-2 cursor-pointer {monthlyLossSummary.totalLossCost > 0
			? 'border-amber-500/35 bg-amber-500/5 hover:border-amber-500/60 hover:bg-amber-500/10'
			: 'border-border bg-card hover:border-primary/40 hover:bg-muted/20'}"
		title="Ver detalle e historial de mermas"
	>
		<span class="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-muted-foreground block truncate">
			Mermas del Mes
		</span>
		<div class="flex items-center gap-2 sm:gap-3 pt-0.5">
			<div
				class="flex size-8 sm:size-11 shrink-0 items-center justify-center rounded-xl sm:rounded-2xl {monthlyLossSummary.totalLossCost > 0
					? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
					: 'bg-muted text-muted-foreground'}"
			>
				<Flame class="size-4 sm:size-6" />
			</div>
			<div
				class="font-mono text-base sm:text-2xl xl:text-3xl font-bold tracking-tight truncate {monthlyLossSummary.totalLossCost > 0
					? 'text-destructive'
					: 'text-foreground'}"
			>
				{monthlyLossSummary.totalLossCost > 0 ? '-' : ''}{formatCurrency(monthlyLossSummary.totalLossCost)}
			</div>
		</div>
		<p class="text-[11px] sm:text-xs text-muted-foreground truncate">
			{#if monthlyLossSummary.count > 0}
				{monthlyLossSummary.count} {monthlyLossSummary.count === 1 ? 'evento' : 'eventos'} · Ver mermas →
			{:else}
				Sin mermas · Ver historial →
			{/if}
		</p>
	</button>
</div>
