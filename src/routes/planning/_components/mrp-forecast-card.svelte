<script lang="ts">
	import type { SalesProductWithItems } from '#lib/features/orders/domain/order.entity';
	import { Badge } from '#lib/components/ui/badge';
	import { Card, CardContent } from '#lib/components/ui/card';
	import { Input } from '#lib/components/ui/input';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import ChevronUp from '@lucide/svelte/icons/chevron-up';
	import Minus from '@lucide/svelte/icons/minus';
	import Plus from '@lucide/svelte/icons/plus';
	import Search from '@lucide/svelte/icons/search';
	import { formatNum } from './mrp-format';

	interface Props {
		trackableProducts: SalesProductWithItems[];
		pendingQtyByProduct: Map<string, number>;
		open: boolean;
		search: string;
		ephemeralForecast: Record<string, number>;
	}

	let {
		trackableProducts,
		pendingQtyByProduct,
		open = $bindable(),
		search = $bindable(),
		ephemeralForecast = $bindable()
	}: Props = $props();

	const filteredTrackableProducts = $derived.by(() => {
		const q = search.trim().toLowerCase();
		if (!q) return trackableProducts;
		return trackableProducts.filter(
			(p) => p.name.toLowerCase().includes(q) || p.code.toLowerCase().includes(q)
		);
	});

	const activeForecastCount = $derived(
		Object.values(ephemeralForecast).filter((v) => Number(v) > 0).length
	);

	function stepForecast(productId: string, delta: number) {
		const current = ephemeralForecast[productId] ?? 0;
		const next = Math.max(0, current + delta);
		ephemeralForecast = { ...ephemeralForecast, [productId]: next };
	}
</script>

{#if trackableProducts.length > 0}
	<Card>
		<button
			type="button"
			onclick={() => (open = !open)}
			class="flex w-full items-center justify-between gap-3 px-4 sm:px-6 py-3.5 sm:py-4 text-left cursor-pointer"
		>
			<div class="min-w-0">
				<div class="flex items-center gap-2">
					<h3 class="text-sm font-bold text-foreground">
						Forecast por Producto (efímero)
					</h3>
					{#if activeForecastCount > 0}
						<Badge variant="secondary" class="font-mono text-[10px]">
							{activeForecastCount} cargados
						</Badge>
					{/if}
				</div>
				<p class="text-xs text-muted-foreground">
					Suma demanda estimada adicional sobre los encargos confirmados.
				</p>
			</div>
			{#if open}
				<ChevronUp class="size-4 text-muted-foreground shrink-0" />
			{:else}
				<ChevronDown class="size-4 text-muted-foreground shrink-0" />
			{/if}
		</button>

		{#if open}
			<CardContent class="pt-0 space-y-3">
				<div class="relative max-w-xs">
					<Search class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
					<Input
						bind:value={search}
						placeholder="Filtrar productos..."
						class="h-10 sm:h-8 pl-8 text-base sm:text-xs"
					/>
				</div>

				<div class="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
					{#each filteredTrackableProducts as prod (prod.id)}
						{@const pendingQty = pendingQtyByProduct.get(prod.id) ?? 0}
						{@const qty = ephemeralForecast[prod.id] ?? 0}
						<div class="flex items-center justify-between gap-2 rounded-xl border border-border bg-muted/20 px-3 py-2">
							<div class="min-w-0">
								<p class="truncate text-xs font-semibold text-foreground" title={prod.name}>
									{prod.name}
								</p>
								{#if pendingQty > 0}
									<p class="text-[10px] text-amber-700 dark:text-amber-400 font-medium">
										+{formatNum(pendingQty)} en encargos
									</p>
								{:else}
									<p class="text-[10px] text-muted-foreground font-mono">{prod.code}</p>
								{/if}
							</div>
							<div class="inline-flex items-center gap-1 shrink-0">
								<button
									type="button"
									onclick={() => stepForecast(prod.id, -1)}
									class="flex size-9 sm:size-7 items-center justify-center rounded-md border border-border bg-background text-muted-foreground hover:text-foreground cursor-pointer"
									aria-label="Restar 1"
								>
									<Minus class="size-3.5 sm:size-3" />
								</button>
								<Input
									type="number"
									min="0"
									step="1"
									value={qty}
									oninput={(e) => {
										const val = Number((e.currentTarget as HTMLInputElement).value);
										ephemeralForecast = {
											...ephemeralForecast,
											[prod.id]: Number.isFinite(val) && val > 0 ? val : 0
										};
									}}
									class="h-9 sm:h-7 w-14 text-center font-mono text-base sm:text-xs px-1"
								/>
								<button
									type="button"
									onclick={() => stepForecast(prod.id, 1)}
									class="flex size-9 sm:size-7 items-center justify-center rounded-md border border-border bg-background text-muted-foreground hover:text-foreground cursor-pointer"
									aria-label="Sumar 1"
								>
									<Plus class="size-3.5 sm:size-3" />
								</button>
							</div>
						</div>
					{/each}
				</div>
			</CardContent>
		{/if}
	</Card>
{/if}
