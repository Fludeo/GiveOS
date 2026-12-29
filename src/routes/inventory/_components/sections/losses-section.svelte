<script lang="ts">
	import {
		STOCK_LOSS_REASONS,
		STOCK_LOSS_REASON_LABELS,
		type StockLoss,
		type StockLossReason,
		type StockLossSource
	} from '#lib/features/items/domain/stock-loss.entity';
	import TablePagination from '#lib/components/ui/pagination/table-pagination.svelte';
	import { Card, CardHeader, CardContent } from '#lib/components/ui/card';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import Search from '@lucide/svelte/icons/search';
	import FilterX from '@lucide/svelte/icons/filter-x';
	import PackageCheck from '@lucide/svelte/icons/package-check';
	import { readUrlParam, syncUrlParams } from '#lib/utils/url-params';
	import { SOURCE_LABELS, SOURCE_OPTIONS } from './losses-helpers';
	import LossesSummaryKpis from './losses-summary-kpis.svelte';
	import LossesListViews from './losses-list-views.svelte';

	interface Props {
		stockLosses: StockLoss[];
		monthlyLossSummary?: { totalLossCost: number; count: number; periodKey: string };
	}

	let {
		stockLosses,
		monthlyLossSummary = { totalLossCost: 0, count: 0, periodKey: '' }
	}: Props = $props();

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
	let currentPage = $state(Math.max(1, Number(readUrlParam('page') ?? '1') || 1));
	let pageSize = $state(12);
	let initializedLossFilters = $state(false);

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

<LossesSummaryKpis
	{filteredTotalLossCost}
	filteredCount={filteredLosses.length}
	totalCount={stockLosses.length}
	{hasActiveFilters}
	{monthlyLossSummary}
	{topReason}
	{topReasonPct}
/>

<!-- Tabla / Listado Filtrable de Mermas -->
<Card class="border-0 bg-transparent shadow-none sm:border sm:bg-card sm:shadow-xs">
	<CardHeader class="space-y-3 px-0 pt-0 pb-3 sm:p-6 sm:pb-4">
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

	<CardContent class="p-0 sm:p-6 sm:pt-4">
		{#if filteredLosses.length > 0}
			<div class="space-y-4">
				<LossesListViews losses={paginatedLosses} />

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
