<script lang="ts">
	import {
		STOCK_LOSS_REASON_LABELS,
		type StockLossReason
	} from '#lib/features/items/domain/stock-loss.entity';
	import Flame from '@lucide/svelte/icons/flame';
	import TrendingDown from '@lucide/svelte/icons/trending-down';
	import ClipboardList from '@lucide/svelte/icons/clipboard-list';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import { formatCurrency } from '../utils';

	let {
		filteredTotalLossCost,
		filteredCount,
		totalCount,
		hasActiveFilters,
		monthlyLossSummary,
		topReason,
		topReasonPct
	}: {
		filteredTotalLossCost: number;
		filteredCount: number;
		totalCount: number;
		hasActiveFilters: boolean;
		monthlyLossSummary: { totalLossCost: number; count: number; periodKey: string };
		topReason: { reason: StockLossReason; cost: number; count: number } | null;
		topReasonPct: number;
	} = $props();

	let showMobileSummary = $state(false);
</script>

<!-- Barra resumen compacta en mobile (< sm) -->
<div class="sm:hidden">
	<div class="flex items-center justify-between gap-2 rounded-2xl border border-border bg-card px-3.5 py-2.5 shadow-xs">
		<div class="flex items-center gap-2 min-w-0 flex-wrap text-xs">
			<span class="font-mono font-bold {filteredTotalLossCost > 0 ? 'text-destructive' : 'text-foreground'}">
				{filteredTotalLossCost > 0 ? '-' : ''}{formatCurrency(filteredTotalLossCost)}
			</span>
			<span class="text-muted-foreground/50">·</span>
			<span class="font-mono text-muted-foreground">
				{filteredCount} {filteredCount === 1 ? 'evento' : 'eventos'}
			</span>
			{#if topReason}
				<span class="text-muted-foreground/50">·</span>
				<span class="truncate text-[11px] font-medium text-muted-foreground">
					{STOCK_LOSS_REASON_LABELS[topReason.reason]}
				</span>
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

<!-- Franja de Resumen de Mermas -->
<div class="{showMobileSummary ? 'grid' : 'hidden sm:grid'} grid-cols-1 gap-2.5 sm:grid-cols-3 sm:gap-4">
	<!-- KPI 1: Total Pérdida Filtrada -->
	<div
		class="rounded-2xl border p-4 sm:p-5 shadow-xs space-y-1.5 sm:space-y-2 {filteredTotalLossCost > 0
			? 'border-destructive/30 bg-destructive/5'
			: 'border-border bg-card'}"
	>
		<span class="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-muted-foreground block truncate">
			{hasActiveFilters ? 'Pérdida Filtrada' : 'Total Pérdidas Registradas'}
		</span>
		<div class="flex items-center gap-2.5 sm:gap-3 pt-0.5">
			<div
				class="flex size-9 sm:size-11 shrink-0 items-center justify-center rounded-xl sm:rounded-2xl {filteredTotalLossCost > 0
					? 'bg-destructive/15 text-destructive'
					: 'bg-muted text-muted-foreground'}"
			>
				<TrendingDown class="size-4 sm:size-6" />
			</div>
			<div
				class="font-mono text-xl sm:text-3xl font-bold tracking-tight truncate {filteredTotalLossCost > 0
					? 'text-destructive'
					: 'text-foreground'}"
			>
				{filteredTotalLossCost > 0 ? '-' : ''}{formatCurrency(filteredTotalLossCost)}
			</div>
		</div>
		<p class="text-[11px] sm:text-xs text-muted-foreground truncate">
			{#if monthlyLossSummary.count > 0}
				Este mes: -{formatCurrency(monthlyLossSummary.totalLossCost)} ({monthlyLossSummary.count})
			{:else}
				Sin pérdidas en el mes actual
			{/if}
		</p>
	</div>

	<!-- KPI 2: Cantidad de Registros -->
	<div class="rounded-2xl border border-border bg-card p-4 sm:p-5 shadow-xs space-y-1.5 sm:space-y-2">
		<span class="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-muted-foreground block truncate">
			Registros de Merma
		</span>
		<div class="flex items-center gap-2.5 sm:gap-3 pt-0.5">
			<div class="flex size-9 sm:size-11 shrink-0 items-center justify-center rounded-xl sm:rounded-2xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
				<ClipboardList class="size-4 sm:size-6" />
			</div>
			<div class="font-mono text-xl sm:text-3xl font-bold tracking-tight text-foreground">
				{filteredCount}
				{#if hasActiveFilters && totalCount !== filteredCount}
					<span class="text-xs sm:text-sm font-normal text-muted-foreground">/ {totalCount}</span>
				{/if}
			</div>
		</div>
		<p class="text-[11px] sm:text-xs text-muted-foreground truncate">
			{hasActiveFilters ? 'Coinciden con los filtros activos' : 'Eventos contabilizados en historial'}
		</p>
	</div>

	<!-- KPI 3: Motivo Principal -->
	<div class="rounded-2xl border border-border bg-card p-4 sm:p-5 shadow-xs space-y-1.5 sm:space-y-2">
		<span class="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-muted-foreground block truncate">
			Motivo Principal
		</span>
		<div class="flex items-center gap-2.5 sm:gap-3 pt-0.5">
			<div
				class="flex size-9 sm:size-11 shrink-0 items-center justify-center rounded-xl sm:rounded-2xl {topReason
					? 'bg-orange-500/15 text-orange-600 dark:text-orange-400'
					: 'bg-muted text-muted-foreground'}"
			>
				<Flame class="size-4 sm:size-6" />
			</div>
			<div class="min-w-0">
				{#if topReason}
					<p class="text-sm sm:text-base font-bold text-foreground truncate">
						{STOCK_LOSS_REASON_LABELS[topReason.reason]}
					</p>
					<p class="font-mono text-xs font-semibold text-destructive">
						-{formatCurrency(topReason.cost)} ({topReasonPct}%)
					</p>
				{:else}
					<p class="text-sm font-semibold text-muted-foreground">Sin registros</p>
				{/if}
			</div>
		</div>
		<p class="text-[11px] sm:text-xs text-muted-foreground truncate">
			{#if topReason}
				{topReason.count} {topReason.count === 1 ? 'evento' : 'eventos'} por este motivo
			{:else}
				Ningún descarte contabilizado
			{/if}
		</p>
	</div>
</div>
