<script lang="ts">
	import {
		getProductAvailableStock,
		hasDirectStockTracking,
		type SalesProductWithItems
	} from '#lib/features/orders/domain/order.entity';
	import { hasVariantDirectStockTracking } from '#lib/features/orders/domain/product-options.entity';
	import ReplenishmentModeBadge from '#lib/features/items/ui/replenishment-mode-badge.svelte';
	import { ActionMenu, type ActionMenuItem } from '#lib/components/ui/action-menu';
	import { Badge } from '#lib/components/ui/badge';
	import Star from '@lucide/svelte/icons/star';
	import Link2 from '@lucide/svelte/icons/link-2';
	import { formatCurrency, formatQuantity } from '../utils';

	let {
		products,
		buildProductActions,
		onOpenEditProduct,
		onSelectCatalogItem
	}: {
		products: SalesProductWithItems[];
		buildProductActions: (sp: SalesProductWithItems) => ActionMenuItem[];
		onOpenEditProduct: (sp: SalesProductWithItems) => void;
		onSelectCatalogItem: (itemId: string) => void;
	} = $props();
</script>

<!-- VISTA DE TABLA (Solo sm+) -->
<div class="hidden sm:block overflow-x-auto rounded-xl border border-border">
	<table class="w-full text-left text-sm">
		<thead class="border-b border-border bg-muted/50 text-xs uppercase tracking-wider text-muted-foreground">
			<tr>
				<th class="py-3.5 pr-4 pl-5 font-semibold">Producto</th>
				<th class="px-4 py-3.5 font-semibold">Composición</th>
				<th class="px-4 py-3.5 text-right font-semibold">Costo Est.</th>
				<th class="px-4 py-3.5 text-right font-semibold">Precio</th>
				<th class="px-4 py-3.5 text-right font-semibold">Margen</th>
				<th class="py-3.5 pr-5 pl-4 text-right font-semibold">Acciones</th>
			</tr>
		</thead>
		<tbody class="divide-y divide-border/60">
			{#each products as sp (sp.id)}
				{@const margin = sp.salePrice - sp.estimatedRecipeCost}
				{@const marginPct =
					sp.salePrice > 0 ? Math.round((margin / sp.salePrice) * 100) : 0}
				<tr class="transition-colors hover:bg-muted/20">
					<td class="py-4 pr-4 pl-5 align-middle">
						<div class="flex flex-wrap items-center gap-2">
							<span class="rounded-md bg-primary/10 px-2 py-0.5 font-mono text-xs font-semibold text-primary">
								{sp.code}
							</span>
							<button
								type="button"
								onclick={() => onOpenEditProduct(sp)}
								class="font-semibold text-foreground hover:text-primary hover:underline text-left cursor-pointer"
							>
								{sp.name}
							</button>
							{#if sp.isShortcut}
								<Badge variant="outline" class="gap-1 border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[10px]">
									<Star class="size-2.5 fill-amber-500 text-amber-500" />
									Atajo Rápido
								</Badge>
							{/if}
							{#if sp.isCombo}
								<Badge variant="secondary" class="text-[10px]">
									Combo ({sp.components.length})
								</Badge>
							{/if}
							{#if !sp.isActive}
								<Badge variant="outline" class="text-[10px]">Archivado</Badge>
							{/if}
						</div>
						{#if sp.description}
							<p class="mt-1 text-xs text-muted-foreground">{sp.description}</p>
						{/if}
					</td>

					<td class="px-4 py-4 align-middle">
						{#if sp.components.length > 0}
							<div class="flex flex-col gap-1.5">
								{#each sp.components as comp (comp.id)}
									{#if comp.item}
										<div class="flex flex-wrap items-center gap-2">
											<span class="inline-flex items-center gap-1 rounded bg-muted px-2 py-0.5 font-mono text-xs font-medium">
												<Link2 class="size-3 text-muted-foreground" />
												{comp.item.code}
											</span>
											<button
												type="button"
												onclick={() => onSelectCatalogItem(comp.item!.id)}
												class="text-xs font-medium text-foreground hover:text-primary hover:underline"
											>
												{comp.item.name}
											</button>
											<ReplenishmentModeBadge mode={comp.item.replenishmentMode} short={true} />
											<span class="font-mono text-xs text-muted-foreground">
												× {comp.quantity} {comp.item.baseUnit} (Stock: {formatQuantity(comp.item.currentStock)} {comp.item.baseUnit === 'unit' ? 'un' : comp.item.baseUnit})
											</span>
										</div>
									{:else}
										<span class="text-xs text-destructive">Ítem eliminado</span>
									{/if}
								{/each}
							</div>
						{:else if hasDirectStockTracking(sp)}
							{@const directQty = getProductAvailableStock(sp)}
							<span
								class="inline-flex items-center rounded-md px-2 py-0.5 font-mono text-xs font-semibold {directQty > 0
									? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
									: 'bg-amber-500/15 text-amber-700 dark:text-amber-300'}"
							>
								{directQty > 0 ? `Stock directo: ${formatQuantity(directQty)} u` : 'Agotado (0 u)'}
							</span>
						{:else if hasVariantDirectStockTracking(sp)}
							{@const directQty = getProductAvailableStock(sp)}
							<span
								class="inline-flex items-center rounded-md px-2 py-0.5 font-mono text-xs font-semibold {directQty > 0
									? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
									: 'bg-amber-500/15 text-amber-700 dark:text-amber-300'}"
							>
								{directQty > 0 ? `Stock variantes: ${formatQuantity(directQty)} u` : 'Agotado (0 u)'}
							</span>
						{:else}
							<span class="inline-flex items-center rounded-md bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
								Por encargo
							</span>
						{/if}
					</td>

					<td class="px-4 py-4 text-right align-middle font-mono text-xs text-muted-foreground">
						{formatCurrency(sp.estimatedRecipeCost)}
					</td>

					<td class="px-4 py-4 text-right align-middle">
						<span class="font-mono text-sm font-bold text-foreground block">
							{formatCurrency(sp.salePrice)}
						</span>
						{#if sp.pricingTiers && sp.pricingTiers.length > 0}
							<div class="mt-1 flex flex-wrap justify-end gap-1">
								{#each sp.pricingTiers as tier}
									<span class="rounded bg-sky-500/10 px-1.5 py-0.2 text-[10px] font-mono font-medium text-sky-700 dark:text-sky-300" title="Escala por cantidad">
										≥{tier.minQuantity}u: {tier.type === 'percentage' ? `-${tier.value}%` : formatCurrency(tier.value)}
									</span>
								{/each}
							</div>
						{/if}
					</td>

					<td class="px-4 py-4 text-right align-middle font-mono text-xs">
						<span class={margin >= 0 ? 'font-semibold text-emerald-600 dark:text-emerald-400' : 'font-semibold text-destructive'}>
							{formatCurrency(margin)} ({marginPct}%)
						</span>
					</td>

					<td class="py-4 pr-5 pl-4 text-right align-middle whitespace-nowrap">
						<div class="inline-flex justify-end">
							<ActionMenu items={buildProductActions(sp)} />
						</div>
					</td>
				</tr>
			{/each}
		</tbody>
	</table>
</div>
