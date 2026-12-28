<script lang="ts">
	import {
		canItemBeBought,
		canItemBeMade,
		formatUnit,
		isPhantomItem,
		type Item
	} from '#lib/features/items/domain/item.entity';
	import type { OperationalCapabilities } from '#lib/features/businesses/domain/permissions';
	import QuickStockList from '#lib/features/production/ui/quick-stock-list.svelte';
	import { Button } from '#lib/components/ui/button';
	import { Badge } from '#lib/components/ui/badge';
	import { toast } from '#lib/components/ui/toast';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import Boxes from '@lucide/svelte/icons/boxes';
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
	import Copy from '@lucide/svelte/icons/copy';
	import PackagePlus from '@lucide/svelte/icons/package-plus';
	import Plus from '@lucide/svelte/icons/plus';
	import { formatQuantity } from '../../../inventory/_components/utils';
	import type {
		CombinedRequirementRow,
		QuickStockFilter,
		StockPanelMode
	} from './commerce-loop-types';

	interface Props {
		visibleOnMobile: boolean;
		combinedRequirements: CombinedRequirementRow[];
		missingCount: number;
		inQueueComponentsCount: number;
		activeHorizonLabel: string;
		items: Item[];
		capabilities: OperationalCapabilities;
		stockPanelMode: StockPanelMode;
		quickStockQuery: string;
		quickStockFilter: QuickStockFilter;
		onOpenManualModal: (preselectItemId?: string, preselectQty?: number) => void;
		onOpenAddStockModal: (item: Item, suggestedQty?: number) => void;
	}

	let {
		visibleOnMobile,
		combinedRequirements,
		missingCount,
		inQueueComponentsCount,
		activeHorizonLabel,
		items,
		capabilities,
		stockPanelMode = $bindable(),
		quickStockQuery = $bindable(),
		quickStockFilter = $bindable(),
		onOpenManualModal,
		onOpenAddStockModal
	}: Props = $props();

	async function copyMissingComponents() {
		const missing = combinedRequirements.filter((r) => r.status === 'shortage');
		if (missing.length === 0) return;
		const lines = missing.map(
			(m) =>
				`- ${m.item.name}: faltan ${formatQuantity(m.purchaseSuggested || m.uncoveredShortage)} ${formatUnit(m.item.baseUnit)}`
		);
		const text = [`Faltantes (${activeHorizonLabel}):`, ...lines].join('\n');
		try {
			await navigator.clipboard.writeText(text);
			toast.success('Lista de faltantes copiada');
		} catch {
			toast.error('No se pudo copiar', 'Copiá manualmente los faltantes desde la lista.');
		}
	}
</script>

<div
	class="space-y-3 lg:rounded-2xl lg:border lg:border-border lg:bg-card lg:p-4 lg:shadow-xs lg:overflow-hidden {visibleOnMobile
		? 'block'
		: 'hidden lg:block'}"
>
	<div class="flex items-center justify-between gap-2 border-b border-border/60 pb-2.5">
		<div class="flex items-center gap-2 min-w-0">
			<span class="flex size-6 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 font-mono text-xs font-bold text-amber-600 dark:text-amber-400">
				1
			</span>
			<Boxes class="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
			<h3 class="text-sm font-bold text-foreground truncate">Insumos y Stock</h3>
		</div>

		<div class="flex items-center gap-1.5 shrink-0">
			{#if missingCount > 0}
				<span class="inline-flex items-center gap-1 rounded-full bg-red-500/15 px-2 py-0.5 font-mono text-[11px] font-bold text-red-600 dark:text-red-400">
					<AlertTriangle class="size-3" />
					{missingCount}
				</span>
				<Button
					type="button"
					variant="outline"
					size="sm"
					class="h-7 px-2 gap-1 text-[11px] cursor-pointer"
					onclick={copyMissingComponents}
					title="Copiar faltantes"
				>
					<Copy class="size-3" />
				</Button>
			{:else if inQueueComponentsCount > 0}
				<span class="inline-flex items-center gap-1 rounded-full bg-sky-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-sky-700 dark:text-sky-300">
					{inQueueComponentsCount} en cola
				</span>
			{:else}
				<span class="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
					<CheckCircle2 class="size-3" />
					OK
				</span>
			{/if}
		</div>
	</div>

	{#if capabilities.canManageStock}
		<div class="grid grid-cols-2 rounded-xl border border-border bg-muted/40 p-0.5">
			<button
				type="button"
				onclick={() => (stockPanelMode = 'required')}
				class="rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors cursor-pointer {stockPanelMode === 'required'
					? 'bg-background text-foreground shadow-2xs'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				Requeridos ({combinedRequirements.length})
			</button>
			<button
				type="button"
				onclick={() => (stockPanelMode = 'quick_stock')}
				class="rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors cursor-pointer {stockPanelMode === 'quick_stock'
					? 'bg-background text-foreground shadow-2xs'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				Stock rápido
			</button>
		</div>
	{/if}

	{#if stockPanelMode === 'required' || !capabilities.canManageStock}
		{#if combinedRequirements.length === 0}
			<div class="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-border py-8 px-3 text-center text-muted-foreground">
				<CheckCircle2 class="size-5 text-emerald-500 shrink-0" />
				<span class="text-xs font-bold text-foreground">Stock cubierto</span>
				<span class="text-[11px]">No hay insumos faltantes para este horizonte.</span>
			</div>
		{:else}
			<div class="space-y-2 lg:max-h-[540px] lg:overflow-y-auto pr-0.5">
				{#each combinedRequirements as row (row.itemId)}
					{@const unit = formatUnit(row.item.baseUnit)}
					{@const isShort = row.status === 'shortage'}
					{@const isQueued = row.status === 'in_queue'}
					{@const isLow = row.status === 'low_stock'}
					{@const canLoad = canItemBeBought(row.item) && capabilities.canManageStock}
					{@const canCreateSub =
						canItemBeMade(row.item) &&
						!isPhantomItem(row.item) &&
						capabilities.canCreateManualProductionOrder &&
						isShort}
					<div
						class="rounded-2xl lg:rounded-xl border p-4 lg:px-3 lg:py-2.5 text-sm lg:text-xs space-y-2.5 lg:space-y-2 shadow-2xs lg:shadow-none transition-colors {isShort
							? 'border-red-500/35 bg-red-500/5'
							: isQueued
								? 'border-sky-500/35 bg-sky-500/5'
								: isLow
									? 'border-amber-500/35 bg-amber-500/5'
									: 'border-border bg-card lg:bg-background'}"
					>
						<div class="flex items-start justify-between gap-2">
							<div class="min-w-0 flex-1 space-y-0.5">
								<div class="flex items-center gap-1.5 min-w-0">
									<span
										class="size-2 shrink-0 rounded-full {isShort
											? 'bg-red-500 animate-pulse'
											: isQueued
												? 'bg-sky-500'
												: isLow
													? 'bg-amber-500'
													: 'bg-emerald-500'}"
									></span>
									<span class="font-bold text-foreground truncate" title={row.item.name}>
										{row.item.name}
									</span>
								</div>
								<div class="flex items-center gap-1.5">
									<Badge variant="outline" class="text-[9px] py-0 px-1 font-semibold">
										{row.source === 'both'
											? 'Cola + Plan'
											: row.source === 'queue'
												? 'En cola'
												: 'Plan'}
									</Badge>
									{#if row.usedByOrderCount > 0}
										<span class="text-[10px] text-muted-foreground">
											{row.usedByOrderCount} {row.usedByOrderCount === 1 ? 'orden' : 'órdenes'}
										</span>
									{/if}
								</div>
							</div>

							<div class="flex items-center gap-1 shrink-0">
								{#if canCreateSub}
									<Button
										type="button"
										size="sm"
										variant="outline"
										class="h-7 px-2 gap-1 text-[11px] font-semibold cursor-pointer"
										onclick={() => onOpenManualModal(row.item.id, row.uncoveredShortage)}
										title="Crear sub-orden de producción"
									>
										<Plus class="size-3" />
										<span>Orden</span>
									</Button>
								{/if}
								{#if canLoad}
									<Button
										type="button"
										size="sm"
										variant={isShort ? 'default' : 'outline'}
										class="h-7 px-2 gap-1 text-[11px] font-semibold cursor-pointer"
										onclick={() =>
											onOpenAddStockModal(
												row.item,
												row.purchaseSuggested > 0 ? row.purchaseSuggested : row.totalRequired
											)}
										title="Cargar compra / stock"
									>
										<PackagePlus class="size-3" />
										<span>Cargar</span>
									</Button>
								{/if}
							</div>
						</div>

						<div class="flex flex-wrap items-center gap-1.5 text-[11px]">
							<span class="rounded bg-muted/70 px-1.5 py-0.5 font-mono text-foreground">
								{formatQuantity(row.usableStock)} {unit}
							</span>
							{#if row.inProgressQuantity > 0}
								<span class="rounded bg-sky-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-sky-700 dark:text-sky-300">
									+{formatQuantity(row.inProgressQuantity)} en cola
								</span>
							{/if}
							<ArrowRight class="size-3 text-muted-foreground shrink-0" />
							{#if isShort}
								<span class="rounded bg-red-500/15 px-1.5 py-0.5 font-mono font-bold text-red-700 dark:text-red-400">
									Faltan {formatQuantity(row.purchaseSuggested || row.uncoveredShortage)} {unit}
								</span>
							{:else if isQueued}
								<span class="rounded bg-sky-500/15 px-1.5 py-0.5 font-mono font-semibold text-sky-700 dark:text-sky-300">
									Cubierto en cola
								</span>
							{:else}
								<span
									class="rounded px-1.5 py-0.5 font-mono font-semibold {isLow
										? 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
										: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'}"
								>
									{formatQuantity(row.afterStock)} {unit}
								</span>
							{/if}
							<span class="text-[10px] text-muted-foreground">
								(usa {formatQuantity(row.totalRequired)} {unit})
							</span>
						</div>
					</div>
				{/each}
			</div>
		{/if}
	{:else}
		<QuickStockList
			{items}
			canCreateManualProductionOrder={capabilities.canCreateManualProductionOrder}
			bind:query={quickStockQuery}
			bind:filter={quickStockFilter}
			compact={true}
			onOpenManualModal={(itemId) => onOpenManualModal(itemId)}
			onOpenAddStock={(stockItem) => onOpenAddStockModal(stockItem)}
		/>
	{/if}
</div>
