<script module lang="ts">
	export type QuickStockFilter = 'all' | 'low' | 'buy' | 'make';
</script>

<script lang="ts">
	import {
		canItemBeBought,
		canItemBeMade,
		formatUnit,
		getActiveUsableStock,
		isImmediateShelfLife,
		isPhantomItem,
		type Item
	} from '#lib/features/items/domain/item.entity';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import Factory from '@lucide/svelte/icons/factory';
	import Package from '@lucide/svelte/icons/package';
	import PackagePlus from '@lucide/svelte/icons/package-plus';
	import Search from '@lucide/svelte/icons/search';

	interface Props {
		items: Item[];
		canCreateManualProductionOrder: boolean;
		query: string;
		filter: QuickStockFilter;
		maxHeightClass?: string;
		compact?: boolean;
		onOpenManualModal: (itemId: string) => void;
		onOpenAddStock: (item: Item) => void;
	}

	let {
		items,
		canCreateManualProductionOrder,
		query = $bindable(''),
		filter = $bindable<QuickStockFilter>('all'),
		maxHeightClass = 'lg:max-h-[480px] lg:overflow-y-auto',
		compact = false,
		onOpenManualModal,
		onOpenAddStock
	}: Props = $props();

	function formatQuantity(val: number): string {
		if (!Number.isFinite(val)) return '0';
		return new Intl.NumberFormat('es-AR', {
			minimumFractionDigits: 0,
			maximumFractionDigits: 2
		}).format(val);
	}

	const FILTER_OPTIONS: Array<{ id: QuickStockFilter; label: string }> = [
		{ id: 'all', label: 'Todos' },
		{ id: 'low', label: 'Bajo stock' },
		{ id: 'buy', label: 'Compra' },
		{ id: 'make', label: 'Producción' }
	];

	const quickStockItems = $derived.by(() => {
		const q = query.trim().toLowerCase();
		return items
			.filter((i) => !isPhantomItem(i) && !isImmediateShelfLife(i))
			.filter((i) => {
				if (filter === 'buy' && !canItemBeBought(i)) return false;
				if (filter === 'make' && !canItemBeMade(i)) return false;
				if (filter === 'low') {
					const usable = getActiveUsableStock(i);
					if (!(i.minStock > 0 && usable <= i.minStock)) return false;
				}
				if (q) {
					return i.name.toLowerCase().includes(q) || i.code.toLowerCase().includes(q);
				}
				return true;
			})
			.sort((a, b) => {
				const aLow = a.minStock > 0 && getActiveUsableStock(a) <= a.minStock ? 0 : 1;
				const bLow = b.minStock > 0 && getActiveUsableStock(b) <= b.minStock ? 0 : 1;
				if (aLow !== bLow) return aLow - bLow;
				return a.name.localeCompare(b.name, 'es');
			});
	});
</script>

<div class="space-y-2.5">
	<div class="relative">
		<Search class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
		<Input
			bind:value={query}
			placeholder="Buscar artículo o código..."
			class={compact ? 'h-8 pl-8 text-xs' : 'h-10 sm:h-8 pl-8 text-base sm:text-xs'}
		/>
	</div>
	<div class={compact ? 'flex flex-wrap gap-1' : 'flex flex-wrap gap-1.5'}>
		{#each FILTER_OPTIONS as f (f.id)}
			<button
				type="button"
				onclick={() => (filter = f.id)}
				class="{compact
					? 'rounded-full border px-2 py-0.5 text-[10px]'
					: 'h-8 sm:h-6 rounded-full border px-2.5 sm:px-2 text-[11px] sm:text-[10px]'} font-semibold transition-colors cursor-pointer {filter ===
				f.id
					? 'border-primary bg-primary text-primary-foreground'
					: 'border-border bg-background text-muted-foreground hover:text-foreground'}"
			>
				{f.label}
			</button>
		{/each}
	</div>

	{#if quickStockItems.length === 0}
		<div class="flex flex-col items-center justify-center rounded-xl border border-dashed border-border py-8 px-3 text-center">
			<Package class="size-6 text-muted-foreground/60" />
			<p class="mt-2 text-xs font-semibold text-foreground">Sin artículos coincidentes</p>
		</div>
	{:else}
		<div class="space-y-1.5 {maxHeightClass} pr-0.5">
			{#each quickStockItems as stockItem (stockItem.id)}
				{@const usable = getActiveUsableStock(stockItem)}
				{@const unit = formatUnit(stockItem.baseUnit)}
				{@const isBelowMin = stockItem.minStock > 0 && usable <= stockItem.minStock}
				<div class="flex items-center justify-between gap-2 rounded-xl border border-border bg-background px-2.5 py-2 text-xs">
					<div class="min-w-0 flex-1">
						<p class="font-semibold text-foreground truncate" title={stockItem.name}>
							{stockItem.name}
						</p>
						<div class="flex items-center gap-1.5 mt-0.5">
							<span class="font-mono text-[10px] text-muted-foreground">{stockItem.code}</span>
							<span
								class="rounded px-1.5 py-0.2 font-mono text-[10px] font-semibold {isBelowMin
									? 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
									: 'bg-muted text-foreground'}"
							>
								{formatQuantity(usable)} {unit}
							</span>
						</div>
					</div>
					<div class="flex items-center gap-1 shrink-0">
						{#if canItemBeMade(stockItem) && canCreateManualProductionOrder}
							<Button
								type="button"
								size="sm"
								variant="ghost"
								class={compact
									? 'h-7 px-1.5 cursor-pointer'
									: 'h-8 sm:h-7 px-2 sm:px-1.5 text-[10px] gap-0.5 cursor-pointer'}
								onclick={() => onOpenManualModal(stockItem.id)}
								title="Crear orden de producción"
							>
								<Factory class={compact ? 'size-3.5 text-secondary' : 'size-3.5 sm:size-3 text-secondary'} />
							</Button>
						{/if}
						{#if canItemBeBought(stockItem)}
							<Button
								type="button"
								size="sm"
								variant={isBelowMin ? 'default' : 'outline'}
								class={compact
									? 'h-7 px-2 gap-1 text-[11px] font-semibold cursor-pointer'
									: 'h-8 sm:h-7 px-2 gap-1 text-[11px] font-semibold cursor-pointer'}
								onclick={() => onOpenAddStock(stockItem)}
							>
								<PackagePlus class="size-3" />
								<span>Cargar</span>
							</Button>
						{/if}
					</div>
				</div>
			{/each}
		</div>
	{/if}
</div>
