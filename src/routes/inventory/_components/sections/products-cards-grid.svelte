<script lang="ts">
	import {
		getProductAvailableStock,
		hasDirectStockTracking,
		type SalesProductWithItems
	} from '#lib/features/orders/domain/order.entity';
	import { hasVariantDirectStockTracking } from '#lib/features/orders/domain/product-options.entity';
	import { ActionMenu, type ActionMenuItem } from '#lib/components/ui/action-menu';
	import { Badge } from '#lib/components/ui/badge';
	import Star from '@lucide/svelte/icons/star';
	import { formatCurrency, formatQuantity } from '../utils';

	let {
		products,
		hiddenOnDesktop,
		buildProductActions,
		onOpenEditProduct,
		onSelectCatalogItem
	}: {
		products: SalesProductWithItems[];
		hiddenOnDesktop: boolean;
		buildProductActions: (sp: SalesProductWithItems) => ActionMenuItem[];
		onOpenEditProduct: (sp: SalesProductWithItems) => void;
		onSelectCatalogItem: (itemId: string) => void;
	} = $props();
</script>

<!-- VISTA DE TARJETAS (Siempre activa en mobile < sm, o en desktop si salesViewMode === 'cards') -->
<div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 {hiddenOnDesktop ? 'sm:hidden' : ''}">
	{#each products as sp (sp.id)}
		{@const margin = sp.salePrice - sp.estimatedRecipeCost}
		{@const marginPct =
			sp.salePrice > 0 ? Math.round((margin / sp.salePrice) * 100) : 0}
		<!-- svelte-ignore a11y_click_events_have_key_events -->
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div
			onclick={() => onOpenEditProduct(sp)}
			class="flex flex-col justify-between rounded-2xl border border-border bg-card p-4 transition-all shadow-2xs hover:border-primary/40 cursor-pointer"
		>
			<div>
				<div class="flex items-center justify-between gap-2">
					<span class="rounded-md bg-primary/10 px-2 py-0.5 font-mono text-xs font-semibold text-primary">
						{sp.code}
					</span>
					<div
						class="flex items-center gap-1.5"
						onclick={(e) => e.stopPropagation()}
					>
						{#if sp.isShortcut}
							<Badge variant="outline" class="gap-1 border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[10px]">
								<Star class="size-2.5 fill-amber-500 text-amber-500" />
								Atajo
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
						<ActionMenu items={buildProductActions(sp)} size="sm" triggerVariant="outline" />
					</div>
				</div>

				<div class="mt-2.5">
					<h3 class="font-bold text-base text-foreground line-clamp-1">{sp.name}</h3>
					{#if sp.description}
						<p class="mt-0.5 text-xs text-muted-foreground line-clamp-1">{sp.description}</p>
					{/if}
				</div>

				<!-- Componentes que descuenta o Stock directo -->
				{#if sp.components.length > 0}
					<div class="mt-3 flex flex-wrap gap-1.5">
						{#each sp.components as comp (comp.id)}
							{#if comp.item}
								<button
									type="button"
									onclick={(e) => {
										e.stopPropagation();
										onSelectCatalogItem(comp.item!.id);
									}}
									class="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-1 text-[11px] font-medium text-foreground hover:bg-primary/10 hover:text-primary transition-colors cursor-pointer"
								>
									<span class="font-mono text-muted-foreground">[{comp.item.code}]</span>
									<span class="truncate max-w-[120px]">{comp.item.name}</span>
									<span class="font-bold text-primary">×{comp.quantity}</span>
								</button>
							{/if}
						{/each}
						<span class="inline-flex items-center rounded-md bg-emerald-500/10 px-2 py-1 font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
							Stock Inv: {formatQuantity(getProductAvailableStock(sp))} u
						</span>
					</div>
				{:else if hasDirectStockTracking(sp)}
					{@const directQty = getProductAvailableStock(sp)}
					<div class="mt-3 flex flex-wrap gap-1.5">
						<span
							class="inline-flex items-center rounded-md px-2 py-1 font-mono text-[11px] font-semibold {directQty > 0
								? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
								: 'bg-amber-500/15 text-amber-700 dark:text-amber-300'}"
						>
							{directQty > 0 ? `Stock: ${formatQuantity(directQty)} u` : 'Agotado (0 u)'}
						</span>
					</div>
				{:else if hasVariantDirectStockTracking(sp)}
					{@const directQty = getProductAvailableStock(sp)}
					<div class="mt-3 flex flex-wrap gap-1.5">
						<span
							class="inline-flex items-center rounded-md px-2 py-1 font-mono text-[11px] font-semibold {directQty > 0
								? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
								: 'bg-amber-500/15 text-amber-700 dark:text-amber-300'}"
						>
							{directQty > 0 ? `Stock variantes: ${formatQuantity(directQty)} u` : 'Agotado (0 u)'}
						</span>
					</div>
				{:else}
					<div class="mt-3 flex flex-wrap gap-1.5">
						<span class="inline-flex items-center rounded-md bg-muted px-2 py-1 text-[11px] font-medium text-muted-foreground">
							Por encargo
						</span>
					</div>
				{/if}

				<!-- Tarjeta de Precio y Margen -->
				<div class="mt-3.5 grid grid-cols-2 gap-2 rounded-xl border border-border/60 bg-muted/20 p-2.5">
					<div>
						<span class="text-[11px] font-medium text-muted-foreground">Precio Venta</span>
						<p class="font-mono text-lg font-bold text-foreground">
							{formatCurrency(sp.salePrice)}
						</p>
						{#if sp.pricingTiers && sp.pricingTiers.length > 0}
							<div class="mt-1 flex flex-wrap gap-1">
								{#each sp.pricingTiers as tier}
									<span class="rounded bg-sky-500/10 px-1 py-0.2 text-[9px] font-mono text-sky-700 dark:text-sky-300">
										≥{tier.minQuantity}u: {tier.type === 'percentage' ? `-${tier.value}%` : formatCurrency(tier.value)}
									</span>
								{/each}
							</div>
						{/if}
					</div>
					<div>
						<span class="text-[11px] font-medium text-muted-foreground">Margen</span>
						<p class="font-mono text-base font-bold {margin >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-destructive'}">
							{formatCurrency(margin)}
							<span class="text-xs font-normal">({marginPct}%)</span>
						</p>
						<p class="text-[10px] text-muted-foreground">
							Costo: {formatCurrency(sp.estimatedRecipeCost)}
						</p>
					</div>
				</div>
			</div>
		</div>
	{/each}
</div>
