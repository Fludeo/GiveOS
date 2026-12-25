<script lang="ts">
	import {
		STOCK_LOSS_REASONS,
		STOCK_LOSS_REASON_LABELS,
		type StockLoss,
		type StockLossReason,
		type StockLossSource
	} from '#lib/features/items/domain/stock-loss.entity';
	import { formatUnit } from '#lib/features/items/domain/item.entity';
	import ReplenishmentModeBadge from '#lib/features/items/ui/replenishment-mode-badge.svelte';
	import TablePagination from '#lib/components/ui/pagination/table-pagination.svelte';
	import { Card, CardHeader, CardContent } from '#lib/components/ui/card';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import Flame from '@lucide/svelte/icons/flame';
	import TrendingDown from '@lucide/svelte/icons/trending-down';
	import ClipboardList from '@lucide/svelte/icons/clipboard-list';
	import Search from '@lucide/svelte/icons/search';
	import FilterX from '@lucide/svelte/icons/filter-x';
	import PackageCheck from '@lucide/svelte/icons/package-check';
	import Calendar from '@lucide/svelte/icons/calendar';
	import Clock from '@lucide/svelte/icons/clock';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import { formatCurrency, formatDate, formatQuantity, getDaysAgo } from '../utils';
	import { formatSmartDateTime } from '#lib/utils/format-date';
	import { readUrlParam, syncUrlParams } from '#lib/utils/url-params';

	interface Props {
		stockLosses: StockLoss[];
		monthlyLossSummary?: { totalLossCost: number; count: number; periodKey: string };
	}

	let {
		stockLosses,
		monthlyLossSummary = { totalLossCost: 0, count: 0, periodKey: '' }
	}: Props = $props();

	const SOURCE_OPTIONS: Array<{ value: 'all' | StockLossSource; label: string }> = [
		{ value: 'all', label: 'Todos' },
		{ value: 'manual', label: 'Manual' },
		{ value: 'auto_expiry', label: 'Vencimiento automático' },
		{ value: 'production_surplus', label: 'Sobrante producción' },
		{ value: 'order_cancellation', label: 'Cancelación' }
	];

	const SOURCE_LABELS: Record<StockLossSource, string> = {
		manual: 'Manual',
		auto_expiry: 'Vencimiento automático',
		production_surplus: 'Sobrante producción',
		order_cancellation: 'Cancelación'
	};

	const SOURCE_BADGE_CLASSES: Record<StockLossSource, string> = {
		manual: 'border-border bg-muted/60 text-foreground',
		auto_expiry:
			'border-rose-500/40 bg-gradient-to-r from-amber-500/15 to-rose-500/15 text-rose-700 dark:text-rose-300 font-semibold',
		production_surplus: 'border-secondary/35 bg-secondary/10 text-secondary',
		order_cancellation: 'border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-400'
	};

	const REASON_BADGE_CLASSES: Record<StockLossReason, string> = {
		expired: 'border-destructive/30 bg-destructive/10 text-destructive',
		damaged: 'border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-400',
		production_error: 'border-orange-500/35 bg-orange-500/10 text-orange-700 dark:text-orange-400',
		production_surplus: 'border-secondary/35 bg-secondary/10 text-secondary',
		leftover: 'border-sky-500/35 bg-sky-500/10 text-sky-700 dark:text-sky-400',
		quality: 'border-purple-500/35 bg-purple-500/10 text-purple-700 dark:text-purple-400',
		other: 'border-border bg-muted text-muted-foreground'
	};

	function parseInitialReason(): 'all' | StockLossReason {
		const raw = readUrlParam('reason');
		return raw && (STOCK_LOSS_REASONS as readonly string[]).includes(raw)
			? (raw as StockLossReason)
			: 'all';
	}

	function parseInitialSource(): 'all' | StockLossSource {
		const raw = readUrlParam('source');
		return raw && SOURCE_OPTIONS.some((s) => s.value === raw)
			? (raw as StockLossSource)
			: 'all';
	}

	let searchQuery = $state(readUrlParam('q') ?? '');
	let selectedReason = $state<'all' | StockLossReason>(parseInitialReason());
	let selectedSource = $state<'all' | StockLossSource>(parseInitialSource());
	let showMobileSummary = $state(false);
	let currentPage = $state(Math.max(1, Number(readUrlParam('page') ?? '1') || 1));
	let pageSize = $state(12);
	let initializedLossFilters = $state(false);

	function toIsoDate(value: Date | string): string {
		if (value instanceof Date) {
			return Number.isNaN(value.getTime()) ? '' : value.toISOString();
		}
		return typeof value === 'string' ? value : '';
	}

	function formatDateTimeAR(value: Date | string): string {
		return formatSmartDateTime(value, { fallback: '' });
	}

	function hasBackdatedExpiry(loss: StockLoss): boolean {
		if (loss.source !== 'auto_expiry') return false;
		const occurredMs = new Date(loss.occurredAt).getTime();
		const createdMs = new Date(loss.createdAt).getTime();
		if (!Number.isFinite(occurredMs) || !Number.isFinite(createdMs)) return false;
		return Math.abs(createdMs - occurredMs) >= 60_000;
	}

	const filteredLosses = $derived.by(() => {
		const q = searchQuery.toLowerCase().trim();
		return stockLosses.filter((loss) => {
			if (selectedReason !== 'all' && loss.reason !== selectedReason) return false;
			if (selectedSource !== 'all' && loss.source !== selectedSource) return false;
			if (q) {
				const reasonLabel = (STOCK_LOSS_REASON_LABELS[loss.reason] ?? '').toLowerCase();
				const sourceLabel = (SOURCE_LABELS[loss.source] ?? '').toLowerCase();
				const matches =
					loss.itemNameSnapshot.toLowerCase().includes(q) ||
					loss.itemCodeSnapshot.toLowerCase().includes(q) ||
					(loss.notes ?? '').toLowerCase().includes(q) ||
					reasonLabel.includes(q) ||
					sourceLabel.includes(q);
				if (!matches) return false;
			}
			return true;
		});
	});

	$effect(() => {
		void searchQuery;
		void selectedReason;
		void selectedSource;
		if (initializedLossFilters) {
			currentPage = 1;
		} else {
			initializedLossFilters = true;
		}
	});

	$effect(() => {
		syncUrlParams(
			{
				q: searchQuery.trim() || null,
				reason: selectedReason,
				source: selectedSource,
				page: currentPage > 1 ? currentPage : null
			},
			{ reason: 'all', source: 'all', page: '1' }
		);
	});

	const hasActiveFilters = $derived(
		searchQuery.trim() !== '' || selectedReason !== 'all' || selectedSource !== 'all'
	);

	const filteredTotalLossCost = $derived(
		filteredLosses.reduce((acc, loss) => acc + (Number(loss.totalLossCost) || 0), 0)
	);

	const reasonBreakdown = $derived.by(() => {
		const totals = new Map<StockLossReason, { reason: StockLossReason; cost: number; count: number }>();
		for (const loss of filteredLosses) {
			const existing = totals.get(loss.reason) ?? { reason: loss.reason, cost: 0, count: 0 };
			existing.cost += Number(loss.totalLossCost) || 0;
			existing.count += 1;
			totals.set(loss.reason, existing);
		}
		return Array.from(totals.values()).sort((a, b) => b.cost - a.cost || b.count - a.count);
	});

	const topReason = $derived(reasonBreakdown.length > 0 ? reasonBreakdown[0] : null);
	const topReasonPct = $derived(
		topReason && filteredTotalLossCost > 0
			? Math.round((topReason.cost / filteredTotalLossCost) * 100)
			: 0
	);

	const paginatedLosses = $derived(
		filteredLosses.slice((currentPage - 1) * pageSize, currentPage * pageSize)
	);

	function resetFilters() {
		searchQuery = '';
		selectedReason = 'all';
		selectedSource = 'all';
	}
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
				{filteredLosses.length} {filteredLosses.length === 1 ? 'evento' : 'eventos'}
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
				{filteredLosses.length}
				{#if hasActiveFilters && stockLosses.length !== filteredLosses.length}
					<span class="text-xs sm:text-sm font-normal text-muted-foreground">/ {stockLosses.length}</span>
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

<!-- Tabla / Listado Filtrable de Mermas -->
<Card>
	<CardHeader class="space-y-3 p-4 sm:p-6 sm:pb-4">
		<!-- Buscador + Limpiar filtros -->
		<div class="flex flex-wrap items-center gap-2 sm:gap-3">
			<div class="relative flex-1 min-w-[200px] sm:max-w-sm">
				<Search class="pointer-events-none absolute top-3 left-3 size-4 text-muted-foreground" />
				<Input
					type="search"
					placeholder="Buscar por ítem, SKU, motivo o nota..."
					bind:value={searchQuery}
					class="h-10 pl-9 text-base sm:text-sm"
				/>
			</div>

			{#if hasActiveFilters}
				<Button
					type="button"
					variant="outline"
					size="sm"
					class="h-10 sm:h-9 gap-1.5 text-xs cursor-pointer"
					onclick={resetFilters}
				>
					<FilterX class="size-3.5" />
					<span>Limpiar filtros</span>
				</Button>
			{/if}
		</div>

		<!-- Filtro por Origen -->
		<div class="space-y-2">
			<div class="flex items-center gap-1.5 overflow-x-auto pb-0.5 sm:flex-wrap sm:overflow-visible sm:pb-0 scrollbar-none">
				<span class="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mr-1 shrink-0">
					Origen:
				</span>
				{#each SOURCE_OPTIONS as src (src.value)}
					<Button
						type="button"
						size="sm"
						variant={selectedSource === src.value ? 'default' : 'outline'}
						class="h-9 sm:h-8 shrink-0 whitespace-nowrap text-xs cursor-pointer"
						onclick={() => (selectedSource = src.value)}
					>
						{src.label}
					</Button>
				{/each}
			</div>

			<!-- Filtro por Motivo -->
			<div class="flex items-center gap-1.5 overflow-x-auto pb-0.5 sm:flex-wrap sm:overflow-visible sm:pb-0 scrollbar-none">
				<span class="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mr-1 shrink-0">
					Motivo:
				</span>
				<Button
					type="button"
					size="sm"
					variant={selectedReason === 'all' ? 'secondary' : 'outline'}
					class="h-9 sm:h-7 shrink-0 whitespace-nowrap text-xs sm:text-[11px] cursor-pointer"
					onclick={() => (selectedReason = 'all')}
				>
					Todos
				</Button>
				{#each STOCK_LOSS_REASONS as reason (reason)}
					<Button
						type="button"
						size="sm"
						variant={selectedReason === reason ? 'secondary' : 'outline'}
						class="h-9 sm:h-7 shrink-0 whitespace-nowrap text-xs sm:text-[11px] cursor-pointer"
						onclick={() => (selectedReason = reason)}
					>
						{STOCK_LOSS_REASON_LABELS[reason]}
					</Button>
				{/each}
			</div>
		</div>
	</CardHeader>

	<CardContent class="p-4 pt-2 sm:p-6 sm:pt-4">
		{#if filteredLosses.length > 0}
			<div class="space-y-4">
				<!-- Vista Mobile (< sm): Tarjetas compactas -->
				<div class="space-y-2.5 sm:hidden">
					{#each paginatedLosses as loss (loss.id)}
						{@const isoDate = toIsoDate(loss.occurredAt)}
						{@const unitLabel = formatUnit(loss.baseUnitSnapshot)}
						{@const isAutoExpiry = loss.source === 'auto_expiry'}
						{@const isBackdatedExpiry = hasBackdatedExpiry(loss)}
						{@const expiredAtLabel = isBackdatedExpiry ? formatDateTimeAR(loss.occurredAt) : ''}
						{@const recordedAtLabel = isBackdatedExpiry ? formatDateTimeAR(loss.createdAt) : ''}
						<div class="rounded-2xl border border-border bg-card p-3.5 shadow-2xs space-y-2.5">
							<div class="flex items-start justify-between gap-2">
								<div class="min-w-0 space-y-1">
									<div class="flex flex-wrap items-center gap-1.5">
										<span class="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] font-semibold text-muted-foreground">
											{loss.itemCodeSnapshot}
										</span>
										<ReplenishmentModeBadge mode={loss.itemReplenishmentModeSnapshot} short={true} />
									</div>
									<p class="font-bold text-sm text-foreground leading-snug">
										{loss.itemNameSnapshot}
									</p>
								</div>
								<div class="text-right shrink-0">
									<p class="font-mono text-sm font-black text-destructive">
										-{formatCurrency(loss.totalLossCost)}
									</p>
									<p class="font-mono text-[11px] font-semibold text-muted-foreground">
										-{formatQuantity(loss.quantity)} {unitLabel}
									</p>
								</div>
							</div>

							<div class="flex flex-wrap items-center gap-1.5">
								<span
									class="inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold {REASON_BADGE_CLASSES[loss.reason]}"
								>
									{STOCK_LOSS_REASON_LABELS[loss.reason]}
								</span>
								<span
									class="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium {SOURCE_BADGE_CLASSES[loss.source]}"
									title={isBackdatedExpiry
										? `Venció el ${expiredAtLabel} · Registrado el ${recordedAtLabel}`
										: isAutoExpiry
											? 'Descarte automático al vencimiento del lote'
											: undefined}
								>
									{#if isAutoExpiry}
										<Clock class="size-2.5 shrink-0" />
									{/if}
									<span>{SOURCE_LABELS[loss.source]}</span>
								</span>
							</div>

							{#if loss.notes}
								<p class="text-xs text-muted-foreground leading-relaxed border-t border-border/50 pt-2">
									{loss.notes}
								</p>
							{/if}

							<div class="space-y-1 border-t border-border/40 pt-2">
								<div class="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
									<span class="inline-flex items-center gap-1 font-mono">
										<Calendar class="size-3 shrink-0" />
										{formatDate(isoDate)}
									</span>
									<span>{getDaysAgo(isoDate)}</span>
								</div>
								{#if isBackdatedExpiry}
									<p
										class="inline-flex items-center gap-1 text-[10px] font-medium text-amber-700 dark:text-amber-400"
										title={`Registrado automáticamente el ${recordedAtLabel}`}
									>
										<Clock class="size-2.5 shrink-0" />
										<span>Venció el {expiredAtLabel}</span>
									</p>
								{/if}
							</div>
						</div>
					{/each}
				</div>

				<!-- Vista Desktop (sm+): Tabla -->
				<div class="hidden sm:block overflow-x-auto rounded-xl border border-border">
					<table class="w-full text-left text-sm">
						<thead class="border-b border-border bg-muted/50 text-xs uppercase tracking-wider text-muted-foreground">
							<tr>
								<th class="py-3.5 pr-4 pl-5 font-semibold whitespace-nowrap">Fecha</th>
								<th class="px-4 py-3.5 font-semibold whitespace-nowrap">Ítem</th>
								<th class="px-4 py-3.5 font-semibold whitespace-nowrap">Cantidad</th>
								<th class="px-4 py-3.5 font-semibold whitespace-nowrap">Motivo</th>
								<th class="px-4 py-3.5 font-semibold whitespace-nowrap">Origen</th>
								<th class="px-4 py-3.5 font-semibold">Notas</th>
								<th class="py-3.5 pr-5 pl-4 text-right font-semibold whitespace-nowrap">Pérdida ($)</th>
							</tr>
						</thead>
						<tbody class="divide-y divide-border/60">
							{#each paginatedLosses as loss (loss.id)}
								{@const isoDate = toIsoDate(loss.occurredAt)}
								{@const unitLabel = formatUnit(loss.baseUnitSnapshot)}
								{@const isAutoExpiry = loss.source === 'auto_expiry'}
								{@const isBackdatedExpiry = hasBackdatedExpiry(loss)}
								{@const expiredAtLabel = isBackdatedExpiry ? formatDateTimeAR(loss.occurredAt) : ''}
								{@const recordedAtLabel = isBackdatedExpiry ? formatDateTimeAR(loss.createdAt) : ''}
								<tr class="transition-colors hover:bg-muted/20">
									<td class="py-3.5 pr-4 pl-5 align-middle whitespace-nowrap">
										<p class="font-mono text-xs font-medium text-foreground">
											{formatDate(isoDate)}
										</p>
										<p class="text-[11px] text-muted-foreground">
											{getDaysAgo(isoDate)}
										</p>
										{#if isBackdatedExpiry}
											<p
												class="mt-0.5 inline-flex items-center gap-1 text-[10px] font-medium text-amber-700 dark:text-amber-400"
												title={`Detectado y registrado el ${recordedAtLabel}`}
											>
												<Clock class="size-2.5 shrink-0" />
												<span>Venció el {expiredAtLabel}</span>
											</p>
										{/if}
									</td>

									<td class="px-4 py-3.5 align-middle">
										<div class="flex flex-wrap items-center gap-2">
											<span class="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] font-semibold text-muted-foreground">
												{loss.itemCodeSnapshot}
											</span>
											<span class="font-medium text-foreground">
												{loss.itemNameSnapshot}
											</span>
											<ReplenishmentModeBadge mode={loss.itemReplenishmentModeSnapshot} short={true} />
										</div>
									</td>

									<td class="px-4 py-3.5 align-middle whitespace-nowrap">
										<span class="font-mono text-xs font-bold text-foreground">
											-{formatQuantity(loss.quantity)} {unitLabel}
										</span>
									</td>

									<td class="px-4 py-3.5 align-middle whitespace-nowrap">
										<span
											class="inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold {REASON_BADGE_CLASSES[loss.reason]}"
										>
											{STOCK_LOSS_REASON_LABELS[loss.reason]}
										</span>
									</td>

									<td class="px-4 py-3.5 align-middle whitespace-nowrap">
										<span
											class="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium {SOURCE_BADGE_CLASSES[loss.source]}"
											title={isBackdatedExpiry
												? `Venció el ${expiredAtLabel} · Registrado el ${recordedAtLabel}`
												: isAutoExpiry
													? 'Descarte automático al vencimiento del lote'
													: undefined}
										>
											{#if isAutoExpiry}
												<Clock class="size-3 shrink-0" />
											{/if}
											<span>{SOURCE_LABELS[loss.source]}</span>
										</span>
									</td>

									<td class="px-4 py-3.5 align-middle max-w-xs">
										{#if loss.notes}
											<p class="text-xs text-muted-foreground line-clamp-2" title={loss.notes}>
												{loss.notes}
											</p>
										{:else}
											<span class="text-xs text-muted-foreground/50">—</span>
										{/if}
									</td>

									<td class="py-3.5 pr-5 pl-4 text-right align-middle whitespace-nowrap">
										<p class="font-mono text-sm font-bold text-destructive">
											-{formatCurrency(loss.totalLossCost)}
										</p>
										{#if loss.unitCost > 0}
											<p class="font-mono text-[10px] text-muted-foreground">
												{formatCurrency(loss.unitCost)}/{unitLabel}
											</p>
										{/if}
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>

				<TablePagination
					bind:currentPage
					bind:pageSize
					totalItems={filteredLosses.length}
					itemLabel="mermas"
				/>
			</div>
		{:else}
			<div class="rounded-xl border border-dashed border-border p-10 sm:p-12 text-center">
				{#if hasActiveFilters}
					<FilterX class="mx-auto size-10 text-muted-foreground/60" />
					<p class="mt-3 text-base font-semibold text-foreground">
						No se encontraron mermas con los filtros aplicados
					</p>
					<p class="mt-1 text-sm text-muted-foreground">
						Prueba cambiar el motivo, origen o término de búsqueda.
					</p>
					<Button
						type="button"
						variant="outline"
						class="mt-4 gap-1.5 cursor-pointer"
						onclick={resetFilters}
					>
						<FilterX class="size-4" />
						<span>Quitar Filtros</span>
					</Button>
				{:else}
					<PackageCheck class="mx-auto size-10 text-emerald-500/70" />
					<p class="mt-3 text-base font-semibold text-foreground">
						No hay mermas registradas
					</p>
					<p class="mt-1 text-sm text-muted-foreground max-w-md mx-auto">
						Cuando descartes stock vencido, dañado o sobrante desde el inventario o los lotes, quedará documentado aquí junto con su impacto económico.
					</p>
				{/if}
			</div>
		{/if}
	</CardContent>
</Card>
