<script lang="ts">
	import {
		formatShelfLifeLabel,
		getDirectUnitCost,
		type Item
	} from '#lib/features/items/domain/item.entity';
	import ReplenishmentModeBadge from '#lib/features/items/ui/replenishment-mode-badge.svelte';
	import { ActionMenu, type ActionMenuItem } from '#lib/components/ui/action-menu';
	import { Badge } from '#lib/components/ui/badge';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import Clock from '@lucide/svelte/icons/clock';
	import History from '@lucide/svelte/icons/history';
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
		recipeSummaries: Record<string, StockRecipeSummary>;
		rawMaterialAtpMap: Record<string, RawMaterialAtpInfo>;
		buildStockActions: (item: Item, isImmediate: boolean) => ActionMenuItem[];
		onOpenAdjust: (item: Item) => void;
		onSelectCatalogItem: (itemId: string) => void;
	}

	let {
		items,
		recipeSummaries,
		rawMaterialAtpMap,
		buildStockActions,
		onOpenAdjust,
		onSelectCatalogItem
	}: Props = $props();
</script>

<!-- VISTA DE TABLA (Solo sm+ para no atrapar a usuarios mobile) -->
<div class="hidden sm:block overflow-x-auto rounded-xl border border-border">
	<table class="w-full text-left text-sm">
		<thead class="border-b border-border bg-muted/50 text-xs uppercase tracking-wider text-muted-foreground">
			<tr>
				<th class="py-3.5 pr-4 pl-5 font-semibold whitespace-nowrap">Artículo</th>
				<th class="px-4 py-3.5 font-semibold whitespace-nowrap">Obtención</th>
				<th class="px-4 py-3.5 font-semibold whitespace-nowrap">Stock / Alerta</th>
				<th class="px-4 py-3.5 font-semibold whitespace-nowrap">Últ. Carga</th>
				<th class="px-4 py-3.5 font-semibold whitespace-nowrap">Costo Unit.</th>
				<th class="py-3.5 pr-5 pl-4 text-right font-semibold whitespace-nowrap">Acciones</th>
			</tr>
		</thead>
		<tbody class="divide-y divide-border/60">
			{#each items as item (item.id)}
				{@const vm = buildStockItemViewModel(item, recipeSummaries, rawMaterialAtpMap)}
				<tr class="transition-colors hover:bg-muted/20">
					<td class="py-4 pr-4 pl-5 align-middle">
						<div class="flex flex-wrap items-center gap-2">
							<span class="shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-tight bg-muted text-muted-foreground">
								{item.code}
							</span>
							<button
								type="button"
								onclick={() => (item.replenishmentMode !== 'buy' ? onSelectCatalogItem(item.id) : onOpenAdjust(item))}
								class="text-left font-medium text-foreground hover:text-primary hover:underline cursor-pointer"
							>
								{item.name}
							</button>
							{#if vm.isLow}
								<Badge variant="destructive" class="shrink-0 text-[10px]">Reponer</Badge>
							{/if}
							{#if vm.nextExpiring && vm.expirationCountdown}
								{#if vm.isPastExpiry}
									<span
										class="inline-flex shrink-0 items-center gap-1 rounded-full border border-destructive/40 bg-destructive/10 px-2 py-0.5 text-[10px] font-bold text-destructive"
										title={`Lote vencido: ${formatDate(vm.nextExpiring.batch.expiresAt ?? '')}`}
									>
										<AlertTriangle class="size-2.5 shrink-0" />
										<span>{vm.expirationCountdown}</span>
									</span>
								{:else if vm.isExpiringSoon}
									<span
										class="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-500/45 bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300"
										title={`Próximo lote vence: ${formatDate(vm.nextExpiring.batch.expiresAt ?? '')}`}
									>
										<Clock class="size-2.5 shrink-0" />
										<span>{vm.expirationCountdown}</span>
									</span>
								{:else}
									<span
										class="inline-flex shrink-0 items-center gap-1 rounded-full border border-border/70 bg-muted/40 px-2 py-0.5 text-[10px] font-medium text-muted-foreground"
										title={`Próximo lote vence: ${formatDate(vm.nextExpiring.batch.expiresAt ?? '')}`}
									>
										<Clock class="size-2.5 shrink-0 opacity-75" />
										<span>{vm.expirationCountdown}</span>
									</span>
								{/if}
							{/if}
							{#if vm.isPhantom}
								<span class="inline-flex shrink-0 items-center gap-1 rounded-full border border-secondary/40 bg-secondary/15 px-2 py-0.5 text-[10px] font-bold text-secondary">
									<Sparkles class="size-2.5" />
									<span>Al vuelo</span>
								</span>
							{:else if vm.shelfPolicy === 'immediate'}
								<span class="inline-flex shrink-0 items-center gap-1 rounded-full border border-secondary/40 bg-secondary/15 px-2 py-0.5 text-[10px] font-bold text-secondary">
									<Sparkles class="size-2.5" />
									<span>{formatShelfLifeLabel(vm.shelfPolicy, vm.shelfValue)}</span>
								</span>
							{:else if vm.shelfPolicy !== 'none'}
								<span class="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-400">
									<Timer class="size-2.5" />
									<span>{formatShelfLifeLabel(vm.shelfPolicy, vm.shelfValue)}</span>
								</span>
							{/if}
						</div>
						{#if item.notes}
							<p class="mt-1 text-xs text-muted-foreground">{item.notes}</p>
						{/if}
					</td>

					<td class="px-4 py-4 align-middle whitespace-nowrap">
						<ReplenishmentModeBadge mode={item.replenishmentMode} short={true} />
					</td>

					<td class="px-4 py-4 align-middle whitespace-nowrap">
						{#if vm.isPhantom}
							<div class="space-y-0.5">
								<p class="text-xs font-semibold text-secondary">Sub-receta al vuelo</p>
								<p class="text-[10px] text-muted-foreground">Sin stock físico</p>
							</div>
						{:else if vm.isImmediate}
							<div class="space-y-0.5">
								<p class="text-xs font-semibold text-secondary">Se produce al momento</p>
								<p class="text-[10px] text-muted-foreground">Sin stock físico</p>
							</div>
						{:else}
							<div class="space-y-0.5">
								<p class="font-mono text-xs font-semibold {vm.isLow ? 'text-destructive' : 'text-foreground'}">
									{formatQuantity(item.currentStock)} {item.baseUnit === 'unit' ? 'un' : item.baseUnit}
								</p>
								<div class="flex items-center gap-1 font-mono text-[11px] text-muted-foreground">
									<AlertTriangle class="size-3 text-muted-foreground/70" />
									<span>{formatQuantity(item.minStock)} {item.baseUnit === 'unit' ? 'un' : item.baseUnit}</span>
								</div>
								{#if vm.hasCommittedAtp && vm.rawAtp}
									<span
										class="mt-0.5 inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] {vm.isAtpLow
											? 'border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-300 font-semibold'
											: 'border-border/60 bg-muted/40 text-muted-foreground'}"
										title="Cantidad reservada por pedidos confirmados y saldo libre disponible"
									>
										Comprometido: {formatQuantity(vm.rawAtp.committedQty)} · Libre: {formatQuantity(vm.rawAtp.availableToPromise)}
									</span>
								{/if}
							</div>
						{/if}
					</td>

					<td class="px-4 py-4 align-middle whitespace-nowrap">
						<div class="space-y-0.5 text-xs">
							{#if vm.isImmediate || vm.isPhantom}
								<span class="text-muted-foreground/70 italic text-[11px]">No aplica</span>
							{:else if vm.latestBatch}
								<div class="flex items-center gap-1.5 text-foreground font-medium">
									<History class="size-3 text-muted-foreground shrink-0" />
									<span>{getDaysAgo(vm.latestBatch.createdAt)}</span>
								</div>
								<p class="font-mono text-[11px] {item.replenishmentMode === 'make' ? 'text-secondary' : 'text-primary'} font-bold">
									+{formatQuantity(vm.latestBatch.initialQuantity)} {item.baseUnit === 'unit' ? 'un' : item.baseUnit}
								</p>
							{:else}
								<div class="flex items-center gap-1.5 text-muted-foreground">
									<History class="size-3 shrink-0" />
									<span>Sin cargas</span>
								</div>
							{/if}
						</div>
					</td>

					<td class="px-4 py-4 align-middle whitespace-nowrap">
						{#if item.replenishmentMode !== 'make'}
							<div class="space-y-0.5">
								<p class="font-mono text-xs font-semibold text-foreground">
									{formatCurrency(getDirectUnitCost(item))}
									<span class="font-sans font-normal text-muted-foreground">
										/ {item.baseUnit === 'unit' ? 'un' : item.baseUnit}
									</span>
								</p>
							</div>
						{:else if vm.recipeSummary && vm.recipeSummary.directComponentsCount > 0}
							<div class="space-y-0.5">
								<p class="font-mono text-xs font-semibold text-foreground">
									{formatCurrency(vm.recipeSummary.estimatedUnitCost)} / {item.baseUnit === 'unit' ? 'un' : item.baseUnit}
								</p>
							</div>
						{:else}
							<button
								type="button"
								onclick={() => onSelectCatalogItem(item.id)}
								class="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
							>
								<span>Armar Receta →</span>
							</button>
						{/if}
					</td>

					<td class="py-4 pr-5 pl-4 text-right align-middle whitespace-nowrap">
						<div class="inline-flex justify-end">
							<ActionMenu items={buildStockActions(item, vm.isImmediate)} />
						</div>
					</td>
				</tr>
			{/each}
		</tbody>
	</table>
</div>
