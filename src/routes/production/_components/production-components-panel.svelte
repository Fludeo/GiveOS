<script lang="ts">
	import {
		canItemBeBought,
		canItemBeMade,
		formatUnit,
		isPhantomItem,
		type Item
	} from '#lib/features/items/domain/item.entity';
	import type { OperationalCapabilities } from '#lib/features/businesses/domain/permissions';
	import type { ConsolidatedComponentRequirement } from '#lib/features/production/domain/mrp-engine';
	import QuickStockList, {
		type QuickStockFilter
	} from '#lib/features/production/ui/quick-stock-list.svelte';
	import { Button } from '#lib/components/ui/button';
	import { toast } from '#lib/components/ui/toast';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import Boxes from '@lucide/svelte/icons/boxes';
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
	import Copy from '@lucide/svelte/icons/copy';
	import PackagePlus from '@lucide/svelte/icons/package-plus';
	import Plus from '@lucide/svelte/icons/plus';
	import { formatQuantity } from '../../inventory/_components/utils';

	interface Props {
		visibleOnMobile: boolean;
		consolidatedComponents: ConsolidatedComponentRequirement[];
		uncoveredShortageCount: number;
		inQueueComponentsCount: number;
		batchFilter: string | null;
		items: Item[];
		capabilities: OperationalCapabilities;
		panelMode: 'required' | 'quick_stock';
		quickStockQuery: string;
		quickStockFilter: QuickStockFilter;
		onOpenManualModal: (itemId?: string, qty?: number) => void;
		onOpenAddStock?: (item: Item, suggestedQty: number) => void;
	}

	let {
		visibleOnMobile,
		consolidatedComponents,
		uncoveredShortageCount,
		inQueueComponentsCount,
		batchFilter,
		items,
		capabilities,
		panelMode = $bindable(),
		quickStockQuery = $bindable(),
		quickStockFilter = $bindable(),
		onOpenManualModal,
		onOpenAddStock
	}: Props = $props();

	async function copyMissingComponents() {
		const missing = consolidatedComponents.filter((r) => r.status === 'shortage');
		if (missing.length === 0) return;
		const header = batchFilter
			? `Faltantes para Lote ${batchFilter.slice(-6).toUpperCase()}:`
			: 'Faltantes para producción abierta:';
		const lines = missing.map(
			(m) => `- ${m.item.name}: faltan ${formatQuantity(m.uncoveredShortage)} ${formatUnit(m.item.baseUnit)}`
		);
		const text = [header, ...lines].join('\n');
		try {
			await navigator.clipboard.writeText(text);
			toast.success('Lista de faltantes copiada');
		} catch {
			toast.error('No se pudo copiar', 'Copiá manualmente los faltantes desde la lista.');
		}
	}
</script>

<aside
	class="xl:col-span-4 xl:sticky xl:top-4 space-y-3 xl:rounded-2xl xl:border xl:border-border xl:bg-card xl:p-4 xl:shadow-xs {visibleOnMobile
		? 'block'
		: 'hidden xl:block'}"
>
	<div class="flex items-center justify-between gap-2 border-b border-border/60 pb-2.5">
		<div class="flex items-center gap-2 min-w-0">
			<div class="flex size-7 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400">
				<Boxes class="size-4" />
			</div>
			<h3 class="text-sm font-bold text-foreground truncate">Componentes y Stock</h3>
		</div>

		<div class="flex items-center gap-1.5 shrink-0">
			{#if uncoveredShortageCount > 0}
				<span class="inline-flex items-center gap-1 rounded-full bg-red-500/15 px-2 py-0.5 font-mono text-[11px] font-bold text-red-600 dark:text-red-400">
					<AlertTriangle class="size-3" />
					{uncoveredShortageCount}
				</span>
				<Button
					type="button"
					variant="outline"
					size="sm"
					class="h-8 sm:h-7 px-2 gap-1 text-[11px] cursor-pointer"
					onclick={copyMissingComponents}
					title="Copiar lista de componentes faltantes"
				>
					<Copy class="size-3" />
					<span>Copiar</span>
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

	{#if capabilities.canManageStock && onOpenAddStock}
		<div class="grid grid-cols-2 rounded-xl border border-border bg-muted/40 p-0.5">
			<button
				type="button"
				onclick={() => (panelMode = 'required')}
				class="h-8 sm:h-7 rounded-lg px-2 text-[11px] font-semibold transition-colors cursor-pointer {panelMode === 'required'
					? 'bg-background text-foreground shadow-2xs'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				Requeridos ({consolidatedComponents.length})
			</button>
			<button
				type="button"
				onclick={() => (panelMode = 'quick_stock')}
				class="h-8 sm:h-7 rounded-lg px-2 text-[11px] font-semibold transition-colors cursor-pointer {panelMode === 'quick_stock'
					? 'bg-background text-foreground shadow-2xs'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				Stock rápido
			</button>
		</div>
	{/if}

	{#if panelMode === 'required' || !(capabilities.canManageStock && onOpenAddStock)}
		<p class="text-[11px] text-muted-foreground leading-relaxed">
			Consolidado de las órdenes abiertas. Cargá compras o creá sub-órdenes directo sin salir de esta vista.
		</p>

		{#if consolidatedComponents.length === 0}
			<div class="flex flex-col items-center justify-center rounded-xl border border-dashed border-border py-8 px-3 text-center">
				<CheckCircle2 class="size-6 text-emerald-500/80" />
				<p class="mt-2 text-xs font-semibold text-foreground">Sin requerimientos abiertos</p>
				<p class="text-[11px] text-muted-foreground mt-0.5">
					Cuando haya órdenes activas verás acá el total de componentes necesarios.
				</p>
			</div>
		{:else}
			<div class="space-y-2 xl:max-h-[560px] xl:overflow-y-auto pr-0.5">
				{#each consolidatedComponents as row (row.itemId)}
					{@const unit = formatUnit(row.item.baseUnit)}
					{@const isShort = row.status === 'shortage'}
					{@const isQueued = row.status === 'in_queue'}
					{@const isLow = row.status === 'low_stock'}
					{@const canLoad = canItemBeBought(row.item) && capabilities.canManageStock && Boolean(onOpenAddStock)}
					{@const canCreateSub =
						canItemBeMade(row.item) &&
						!isPhantomItem(row.item) &&
						capabilities.canCreateManualProductionOrder &&
						isShort}
					<div
						class="rounded-xl border px-3 py-2.5 text-xs space-y-2 transition-colors {isShort
							? 'border-red-500/35 bg-red-500/5'
							: isQueued
								? 'border-sky-500/35 bg-sky-500/5'
								: isLow
									? 'border-amber-500/35 bg-amber-500/5'
									: 'border-border bg-background'}"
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
								<p class="text-[10px] text-muted-foreground truncate" title={row.usedByItemNames.join(', ')}>
									Usado en {row.usedByOrderCount} {row.usedByOrderCount === 1 ? 'orden' : 'órdenes'}
								</p>
							</div>

							<div class="flex items-center gap-1 shrink-0">
								{#if canCreateSub}
									<Button
										type="button"
										size="sm"
										variant="outline"
										class="h-8 sm:h-7 px-2 gap-1 text-[11px] font-semibold cursor-pointer"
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
										class="h-8 sm:h-7 px-2 gap-1 text-[11px] font-semibold cursor-pointer"
										onclick={() =>
											onOpenAddStock?.(
												row.item,
												row.uncoveredShortage > 0 ? row.uncoveredShortage : row.requiredQuantity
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
									Faltan {formatQuantity(row.uncoveredShortage)} {unit}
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
								(usa {formatQuantity(row.requiredQuantity)} {unit})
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
			maxHeightClass="xl:max-h-[500px] xl:overflow-y-auto"
			onOpenManualModal={(itemId) => onOpenManualModal(itemId)}
			onOpenAddStock={(stockItem) => onOpenAddStock?.(stockItem, 0)}
		/>
	{/if}
</aside>
