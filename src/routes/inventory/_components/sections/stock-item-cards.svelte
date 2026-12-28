<script lang="ts">
	import {
		formatShelfLifeLabel,
		getDirectUnitCost,
		type Item
	} from '#lib/features/items/domain/item.entity';
	import ReplenishmentModeBadge from '#lib/features/items/ui/replenishment-mode-badge.svelte';
	import { ActionMenu, type ActionMenuItem } from '#lib/components/ui/action-menu';
	import { Badge } from '#lib/components/ui/badge';
	import { Button } from '#lib/components/ui/button';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import BookOpen from '@lucide/svelte/icons/book-open';
	import Clock from '@lucide/svelte/icons/clock';
	import History from '@lucide/svelte/icons/history';
	import PackagePlus from '@lucide/svelte/icons/package-plus';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import Timer from '@lucide/svelte/icons/timer';
	import { formatCurrency, formatDate, formatQuantity, getDaysAgo } from '../utils';
	import {
		buildStockItemViewModel,
		type RawMaterialAtpInfo,
		type StockRecipeSummary
	} from './stock-item-helpers';

	interface Props {
		items: Item[];
		stockViewMode: 'cards' | 'table';
		recipeSummaries: Record<string, StockRecipeSummary>;
		rawMaterialAtpMap: Record<string, RawMaterialAtpInfo>;
		buildStockActions: (item: Item, isImmediate: boolean) => ActionMenuItem[];
		onOpenAddStock: (item: Item) => void;
		onOpenAdjust: (item: Item) => void;
		onSelectCatalogItem: (itemId: string) => void;
		onViewRecipe: (itemId: string) => void;
	}

	let {
		items,
		stockViewMode,
		recipeSummaries,
		rawMaterialAtpMap,
		buildStockActions,
		onOpenAddStock,
		onOpenAdjust,
		onSelectCatalogItem,
		onViewRecipe
	}: Props = $props();
</script>

<!-- VISTA DE TARJETAS (Siempre activa en mobile < sm, o en desktop si stockViewMode === 'cards') -->
<div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 {stockViewMode === 'table' ? 'sm:hidden' : ''}">
	{#each items as item (item.id)}
		{@const vm = buildStockItemViewModel(item, recipeSummaries, rawMaterialAtpMap)}
		<div
			class="flex flex-col justify-between rounded-2xl border p-4 transition-all shadow-2xs {vm.isLow
				? 'border-destructive/40 bg-card hover:border-destructive/60'
				: vm.isExpiringSoon || vm.isPastExpiry
					? 'border-amber-500/45 bg-card hover:border-amber-500/70'
					: 'border-border bg-card hover:border-border/80'}"
		>
			<div>
				<div class="flex items-center justify-between gap-2">
					<span class="rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-tight bg-muted text-muted-foreground">
						{item.code}
					</span>
					<div class="flex flex-wrap items-center justify-end gap-1.5">
						{#if vm.isLow}
							<Badge variant="destructive" class="text-[10px] px-1.5 py-0">Reponer</Badge>
						{/if}
						{#if vm.isPhantom}
							<span class="inline-flex items-center gap-1 rounded-full border border-secondary/40 bg-secondary/15 px-2 py-0.5 text-[10px] font-bold text-secondary">
								<Sparkles class="size-2.5" />
								<span>Al vuelo</span>
							</span>
						{:else if vm.shelfPolicy === 'immediate'}
							<span class="inline-flex items-center gap-1 rounded-full border border-secondary/40 bg-secondary/15 px-2 py-0.5 text-[10px] font-bold text-secondary">
								<Sparkles class="size-2.5" />
								<span>{formatShelfLifeLabel(vm.shelfPolicy, vm.shelfValue)}</span>
							</span>
						{:else if vm.shelfPolicy !== 'none'}
							<span class="inline-flex items-center gap-1 rounded-full border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-400">
								<Timer class="size-2.5" />
								<span>{formatShelfLifeLabel(vm.shelfPolicy, vm.shelfValue)}</span>
							</span>
						{/if}
						<ReplenishmentModeBadge mode={item.replenishmentMode} short={true} />
						<ActionMenu
							items={buildStockActions(item, vm.isImmediate)}
							size="sm"
							triggerVariant="outline"
						/>
					</div>
				</div>

				<div class="mt-2.5">
					<button
						type="button"
						onclick={() => (item.replenishmentMode !== 'buy' ? onSelectCatalogItem(item.id) : onOpenAdjust(item))}
						class="text-left font-bold text-base text-foreground hover:text-primary transition-colors line-clamp-1 cursor-pointer"
						title={item.replenishmentMode !== 'buy' ? 'Abrir receta' : 'Ajustar artículo'}
					>
						{item.name}
					</button>
					{#if item.notes}
						<p class="mt-0.5 text-xs text-muted-foreground line-clamp-1">{item.notes}</p>
					{/if}
					{#if vm.nextExpiring && vm.expirationCountdown}
						<div class="mt-1.5 flex flex-wrap items-center gap-1.5">
							{#if vm.isPastExpiry}
								<span
									class="inline-flex items-center gap-1 rounded-full border border-destructive/40 bg-destructive/10 px-2 py-0.5 text-[10px] font-bold text-destructive"
									title={`Lote vencido: ${formatDate(vm.nextExpiring.batch.expiresAt ?? '')}`}
								>
									<AlertTriangle class="size-2.5 shrink-0" />
									<span>{vm.expirationCountdown}</span>
								</span>
							{:else if vm.isExpiringSoon}
								<span
									class="inline-flex items-center gap-1 rounded-full border border-amber-500/45 bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300"
									title={`Próximo lote vence: ${formatDate(vm.nextExpiring.batch.expiresAt ?? '')}`}
								>
									<Clock class="size-2.5 shrink-0" />
									<span>{vm.expirationCountdown}</span>
								</span>
							{:else}
								<span
									class="inline-flex items-center gap-1 rounded-full border border-border/70 bg-muted/40 px-2 py-0.5 text-[10px] font-medium text-muted-foreground"
									title={`Próximo lote vence: ${formatDate(vm.nextExpiring.batch.expiresAt ?? '')}`}
								>
									<Clock class="size-2.5 shrink-0 opacity-75" />
									<span>{vm.expirationCountdown}</span>
								</span>
							{/if}
						</div>
					{/if}
				</div>

				<!-- HERO: Stock Actual Protagonista Grande -->
				{#if vm.isPhantom}
					<div class="mt-3.5 flex items-center justify-between gap-2 rounded-xl border border-secondary/30 bg-secondary/5 p-3">
						<div>
							<span class="text-[10px] font-semibold uppercase tracking-wider text-secondary block">
								Sub-receta al vuelo
							</span>
							<p class="mt-0.5 text-xs font-semibold text-foreground">
								Sus ingredientes pasan directo al producto padre
							</p>
						</div>
						<div class="text-right shrink-0">
							<span class="inline-flex items-center gap-1 rounded-md border border-secondary/30 bg-secondary/10 px-2 py-1 text-[10px] font-semibold text-secondary">
								<Sparkles class="size-3" />
								Sin stock físico
							</span>
						</div>
					</div>
				{:else if vm.isImmediate}
					<div class="mt-3.5 flex items-center justify-between rounded-xl border border-secondary/30 bg-secondary/5 p-3">
						<div>
							<span class="text-[10px] font-semibold uppercase tracking-wider text-secondary block">
								Producción al Momento
							</span>
							<p class="mt-0.5 text-sm font-bold text-foreground">
								Se produce al momento
							</p>
						</div>
						<div class="text-right">
							<span class="inline-flex items-center gap-1 rounded-md border border-secondary/30 bg-secondary/10 px-2 py-1 text-[10px] font-semibold text-secondary">
								<Sparkles class="size-3" />
								Sin stock físico
							</span>
						</div>
					</div>
				{:else}
					<div class="mt-3.5 rounded-xl border border-border/70 bg-muted/20 p-3 space-y-2">
						<div class="flex items-center justify-between">
							<div>
								<span class="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground block">
									Stock Disponible
								</span>
								<div class="flex items-baseline gap-1.5 font-mono">
									<span class="text-2xl sm:text-3xl font-black tracking-tight {vm.isLow ? 'text-destructive' : 'text-foreground'}">
										{formatQuantity(item.currentStock)}
									</span>
									<span class="text-xs font-semibold text-muted-foreground uppercase font-sans">
										{item.baseUnit === 'unit' ? 'un' : item.baseUnit}
									</span>
								</div>
							</div>

							<div class="text-right">
								<div class="flex items-center justify-end gap-1 font-mono text-[11px] {vm.isLow ? 'text-destructive font-bold' : 'text-muted-foreground'}">
									<AlertTriangle class="size-3.5 {vm.isLow ? 'text-destructive' : 'text-muted-foreground/70'}" />
									<span>Mín: {formatQuantity(item.minStock)} {item.baseUnit === 'unit' ? 'un' : item.baseUnit}</span>
								</div>
								{#if vm.isLow}
									<span class="text-[10px] text-destructive font-semibold">Stock Crítico</span>
								{:else}
									<span class="text-[10px] text-muted-foreground/70">Al día</span>
								{/if}
							</div>
						</div>
						{#if vm.hasCommittedAtp && vm.rawAtp}
							<div
								class="flex flex-wrap items-center justify-between gap-1 rounded-lg border px-2 py-1 font-mono text-[11px] {vm.isAtpLow
									? 'border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-300 font-semibold'
									: 'border-border/60 bg-background/70 text-muted-foreground'}"
								title="Cantidad reservada por pedidos confirmados y saldo libre disponible"
							>
								<span>
									Comprometido: <strong>{formatQuantity(vm.rawAtp.committedQty)}</strong> {item.baseUnit === 'unit' ? 'un' : item.baseUnit}
								</span>
								<span>·</span>
								<span>
									Libre: <strong>{formatQuantity(vm.rawAtp.availableToPromise)}</strong> {item.baseUnit === 'unit' ? 'un' : item.baseUnit}
								</span>
							</div>
						{/if}
					</div>
				{/if}

				<!-- Metadata Secundaria: Costo Unitario y Última Carga -->
				<div class="mt-2.5 flex items-center justify-between gap-2 px-1 text-xs">
					<div class="flex items-center gap-1.5 text-muted-foreground text-[11px] truncate">
						<History class="size-3.5 shrink-0 text-muted-foreground/70" />
						{#if vm.latestBatch}
							<span class="truncate">Últ: <strong class="text-foreground/90 font-medium">{getDaysAgo(vm.latestBatch.createdAt)}</strong> <span class="{item.replenishmentMode === 'make' ? 'text-secondary' : 'text-primary'} font-bold">(+{formatQuantity(vm.latestBatch.initialQuantity)} {item.baseUnit === 'unit' ? 'un' : item.baseUnit})</span></span>
						{:else}
							<span class="text-muted-foreground/60">Sin cargas</span>
						{/if}
					</div>

					<div class="shrink-0 text-right">
						{#if item.replenishmentMode !== 'make'}
							<span class="font-mono text-xs font-bold text-foreground">
								{formatCurrency(getDirectUnitCost(item))}
							</span>
							<span class="text-[10px] text-muted-foreground">/{item.baseUnit === 'unit' ? 'un' : item.baseUnit}</span>
						{:else if vm.recipeSummary && vm.recipeSummary.directComponentsCount > 0}
							<span class="font-mono text-xs font-bold text-foreground">
								{formatCurrency(vm.recipeSummary.estimatedUnitCost)}
							</span>
							<span class="text-[10px] text-muted-foreground">/{item.baseUnit === 'unit' ? 'un' : item.baseUnit}</span>
						{:else}
							<button
								type="button"
								onclick={() => onSelectCatalogItem(item.id)}
								class="text-[11px] font-semibold text-primary hover:underline cursor-pointer"
							>
								+ Armar Receta
							</button>
						{/if}
					</div>
				</div>
			</div>

			{#if !vm.isPhantom && !vm.isImmediate}
				<div class="mt-3 pt-2.5 border-t border-border/60 flex items-center gap-2">
					<Button
						type="button"
						size="sm"
						variant={vm.isLow ? 'default' : 'outline'}
						class="h-9 sm:h-8 flex-1 gap-1.5 text-xs font-semibold cursor-pointer"
						onclick={() => onOpenAddStock(item)}
					>
						<PackagePlus class="size-3.5" />
						<span>{item.replenishmentMode === 'make' ? 'Elaborar' : 'Cargar compra'}</span>
					</Button>
					{#if item.replenishmentMode !== 'buy'}
						<Button
							type="button"
							size="sm"
							variant="ghost"
							class="h-9 sm:h-8 px-2.5 gap-1 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
							onclick={() => onViewRecipe(item.id)}
							title="Ver receta"
						>
							<BookOpen class="size-3.5" />
							<span>Receta</span>
						</Button>
					{/if}
				</div>
			{/if}
		</div>
	{/each}
</div>
