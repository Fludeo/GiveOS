<script lang="ts">
	import { enhance } from '$app/forms';
	import { roundStockQty } from '#lib/features/items/domain/item.entity';
	import type {
		ForecastHorizon,
		SalesProductWithItems
	} from '#lib/features/orders/domain/order.entity';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { toast } from '#lib/components/ui/toast';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import ChevronUp from '@lucide/svelte/icons/chevron-up';
	import History from '@lucide/svelte/icons/history';
	import Minus from '@lucide/svelte/icons/minus';
	import Plus from '@lucide/svelte/icons/plus';
	import Repeat from '@lucide/svelte/icons/repeat';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import Search from '@lucide/svelte/icons/search';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import { HORIZON_OPTIONS } from './commerce-loop-types';

	interface Props {
		businessId: string;
		forecastHorizon: ForecastHorizon;
		activeHorizonLabel: string;
		horizonCounts: Record<string, number>;
		targetDateStr: string;
		canConfirmMrpPlan: boolean;
		trackableProducts: SalesProductWithItems[];
		includeZeroDemandMinStock: boolean;
		ephemeralForecast: Record<string, number>;
		onSelectHorizon: (horizon: ForecastHorizon) => void;
		onSwitchToDetailedTabs: () => void;
	}

	let {
		businessId,
		forecastHorizon,
		activeHorizonLabel,
		horizonCounts,
		targetDateStr,
		canConfirmMrpPlan,
		trackableProducts,
		includeZeroDemandMinStock = $bindable(),
		ephemeralForecast = $bindable(),
		onSelectHorizon,
		onSwitchToDetailedTabs
	}: Props = $props();

	let forecastOpen = $state(false);
	let forecastSearch = $state('');

	const filteredTrackableProducts = $derived.by(() => {
		const q = forecastSearch.trim().toLowerCase();
		if (!q) return trackableProducts;
		return trackableProducts.filter(
			(p) => p.name.toLowerCase().includes(q) || p.code.toLowerCase().includes(q)
		);
	});

	const activeForecastCount = $derived(
		Object.values(ephemeralForecast).filter((v) => Number(v) > 0).length
	);

	function setForecastQty(productId: string, raw: number) {
		const next = Number.isFinite(raw) ? Math.max(0, roundStockQty(raw)) : 0;
		if (next <= 0) {
			const copy = { ...ephemeralForecast };
			delete copy[productId];
			ephemeralForecast = copy;
		} else {
			ephemeralForecast = { ...ephemeralForecast, [productId]: next };
		}
	}
</script>

<div class="rounded-2xl border border-border bg-card shadow-xs overflow-hidden">
	<div class="flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-3 sm:px-4">
		<div class="flex items-center gap-2">
			<Button
				type="button"
				variant="outline"
				size="sm"
				onclick={onSwitchToDetailedTabs}
				class="h-8 gap-1.5 px-2.5 text-xs font-semibold cursor-pointer"
				title="Salir de Flujo Operativo y volver a Órdenes"
			>
				<ArrowLeft class="size-3.5" />
				<span>Órdenes</span>
			</Button>
			<div class="flex size-8 shrink-0 items-center justify-center rounded-xl bg-tertiary text-tertiary-foreground shadow-2xs">
				<Repeat class="size-4" />
			</div>
			<h2 class="text-sm sm:text-base font-bold text-foreground">Flujo Operativo</h2>
		</div>

		<div class="flex items-center gap-1.5 flex-wrap">
			<!-- Horizonte -->
			<div class="inline-flex items-center rounded-xl border border-border bg-muted/40 p-0.5">
				{#each HORIZON_OPTIONS as h (h.id)}
					<button
						type="button"
						onclick={() => onSelectHorizon(h.id)}
						class="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition-all cursor-pointer whitespace-nowrap {forecastHorizon === h.id
							? 'bg-background text-foreground shadow-2xs'
							: 'text-muted-foreground hover:text-foreground'}"
					>
						<span>{h.label}</span>
						{#if horizonCounts[h.id] > 0}
							<span class="font-mono text-[10px] opacity-70">{horizonCounts[h.id]}</span>
						{/if}
					</button>
				{/each}
			</div>

			<!-- Toggle Mínimos / Vidriera -->
			<button
				type="button"
				onclick={() => (includeZeroDemandMinStock = !includeZeroDemandMinStock)}
				class="inline-flex h-8 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition-colors cursor-pointer {includeZeroDemandMinStock
					? 'border-primary/40 bg-primary/10 text-primary'
					: 'border-border bg-background text-muted-foreground hover:text-foreground'}"
				title="Incluir reposición de artículos con stock mínimo aunque no tengan pedidos en este horizonte"
			>
				<span>Mínimos</span>
			</button>

			<!-- Toggle Proyección efímera -->
			<button
				type="button"
				onclick={() => (forecastOpen = !forecastOpen)}
				class="inline-flex h-8 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition-colors cursor-pointer {forecastOpen || activeForecastCount > 0
					? 'border-secondary/40 bg-secondary/10 text-secondary'
					: 'border-border bg-background text-muted-foreground hover:text-foreground'}"
			>
				<Sparkles class="size-3.5" />
				<span>Proyección</span>
				{#if activeForecastCount > 0}
					<span class="rounded-full bg-secondary px-1.5 py-0.2 font-mono text-[10px] font-bold text-secondary-foreground">
						{activeForecastCount}
					</span>
				{/if}
				{#if forecastOpen}
					<ChevronUp class="size-3.5" />
				{:else}
					<ChevronDown class="size-3.5" />
				{/if}
			</button>
		</div>
	</div>

	<!-- Panel colapsable de Proyección / Forecast efímero -->
	{#if forecastOpen}
		<div class="border-t border-border bg-muted/20 px-3.5 py-3 sm:px-4 space-y-2.5">
			<div class="flex flex-wrap items-center justify-between gap-2">
				<p class="text-[11px] text-muted-foreground">
					Proyección rápida para sumar producción extra / vidriera a los pedidos de <strong>{activeHorizonLabel}</strong>. No se guarda en base de datos.
				</p>
				<div class="flex items-center gap-1.5">
					<div class="relative w-44">
						<Search class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3 text-muted-foreground" />
						<Input
							bind:value={forecastSearch}
							placeholder="Filtrar producto..."
							class="h-7 pl-7 text-xs bg-background"
						/>
					</div>
					{#if canConfirmMrpPlan}
						<form
							method="POST"
							action="?/prefillHistoricalForecast"
							use:enhance={() => {
								return async ({ result }) => {
									if (result.type === 'success') {
										const data = (result.data as any)?.prefillForecast;
										if (data && typeof data === 'object') {
											ephemeralForecast = { ...data };
										}
										toast.success(
											String((result.data as any)?.message ?? 'Proyección cargada')
										);
									} else if (result.type === 'failure') {
										toast.error(
											'Error',
											String((result.data as any)?.error ?? 'No se pudo consultar historial')
										);
									}
								};
							}}
						>
							<input type="hidden" name="businessId" value={businessId} />
							<input type="hidden" name="targetDate" value={targetDateStr} />
							<Button type="submit" size="sm" variant="outline" class="h-8 sm:h-7 gap-1 text-xs sm:text-[11px] cursor-pointer">
								<History class="size-3" />
								<span>Pre-llenar historial</span>
							</Button>
						</form>
					{/if}
					{#if activeForecastCount > 0}
						<Button
							type="button"
							size="sm"
							variant="ghost"
							class="h-7 gap-1 text-[11px] cursor-pointer"
							onclick={() => (ephemeralForecast = {})}
						>
							<RotateCcw class="size-3" />
							<span>Limpiar</span>
						</Button>
					{/if}
				</div>
			</div>

			{#if filteredTrackableProducts.length === 0}
				<p class="text-xs text-muted-foreground py-2">
					No hay productos activos con receta/artículos vinculados.
				</p>
			{:else}
				<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 max-h-48 overflow-y-auto pr-0.5">
					{#each filteredTrackableProducts as prod (prod.id)}
						{@const val = ephemeralForecast[prod.id] ?? 0}
						<div
							class="flex items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-xs bg-background {val > 0
								? 'border-secondary/50 ring-1 ring-secondary/15'
								: 'border-border'}"
						>
							<span class="truncate font-medium text-foreground" title={prod.name}>
								{prod.name}
							</span>
							<div class="inline-flex items-center gap-0.5 shrink-0">
								<button
									type="button"
									onclick={() => setForecastQty(prod.id, val - 1)}
									disabled={val <= 0}
									class="flex size-6 items-center justify-center rounded-md border border-border text-muted-foreground hover:text-foreground disabled:opacity-35 cursor-pointer"
								>
									<Minus class="size-3" />
								</button>
								<input
									type="number"
									min="0"
									step="1"
									value={val}
									oninput={(e) => setForecastQty(prod.id, Number((e.currentTarget as HTMLInputElement).value))}
									class="h-6 w-10 rounded-md border border-input bg-background text-center font-mono text-xs font-bold focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
								/>
								<button
									type="button"
									onclick={() => setForecastQty(prod.id, val + 1)}
									class="flex size-6 items-center justify-center rounded-md border border-border text-muted-foreground hover:text-foreground cursor-pointer"
								>
									<Plus class="size-3" />
								</button>
							</div>
						</div>
					{/each}
				</div>
			{/if}
		</div>
	{/if}
</div>
