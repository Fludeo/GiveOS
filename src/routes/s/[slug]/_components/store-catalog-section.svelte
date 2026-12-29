<script lang="ts">
	import {
		calculateEffectiveUnitPrice,
		type PriceTier
	} from '#lib/features/orders/domain/order.entity';
	import Store from '@lucide/svelte/icons/store';
	import MessageCircle from '@lucide/svelte/icons/message-circle';
	import Search from '@lucide/svelte/icons/search';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import Package from '@lucide/svelte/icons/package';
	import X from '@lucide/svelte/icons/x';
	import Plus from '@lucide/svelte/icons/plus';
	import Minus from '@lucide/svelte/icons/minus';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Badge } from '#lib/components/ui/badge';
	import { Card, CardContent } from '#lib/components/ui/card';
	import type { StoreProduct } from './store-types';

	let {
		storeName,
		totalProductsCount,
		filteredProducts,
		hasCombos,
		whatsappDigits,
		cartQuantities,
		searchQuery = $bindable(''),
		filterCombos = $bindable<'all' | 'combos'>('all'),
		formatPrice,
		buildWhatsAppLink,
		onSetCartQty
	}: {
		storeName: string;
		totalProductsCount: number;
		filteredProducts: StoreProduct[];
		hasCombos: boolean;
		whatsappDigits: string;
		cartQuantities: Record<string, number>;
		searchQuery?: string;
		filterCombos?: 'all' | 'combos';
		formatPrice: (amount: number) => string;
		buildWhatsAppLink: (message: string) => string;
		onSetCartQty: (productId: string, nextQty: number) => void;
	} = $props();

	function formatTierLabel(tier: PriceTier): string {
		if (tier.type === 'percentage') {
			return `${tier.minQuantity}+ u: ${tier.value}% OFF`;
		}
		return `${tier.minQuantity}+ u: ${formatPrice(tier.value)} c/u`;
	}
</script>

<!-- Catálogo de Productos -->
<section class="space-y-4">
	<div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
		<div class="flex flex-wrap items-center justify-between gap-2">
			<div class="flex items-center gap-2">
				<Store class="size-5 text-primary" />
				<h2 class="text-lg font-bold tracking-tight sm:text-xl">Productos</h2>
				{#if totalProductsCount > 0}
					<Badge variant="outline" class="font-mono text-xs">{totalProductsCount}</Badge>
				{/if}
			</div>

			{#if hasCombos}
				<div
					class="inline-flex rounded-xl border border-border bg-muted/40 p-0.5 text-xs"
					role="group"
					aria-label="Filtrar catálogo"
				>
					<button
						type="button"
						onclick={() => (filterCombos = 'all')}
						class="rounded-lg px-2.5 py-1 font-semibold transition-colors cursor-pointer {filterCombos ===
						'all'
							? 'bg-background text-foreground shadow-2xs'
							: 'text-muted-foreground hover:text-foreground'}"
					>
						Todos
					</button>
					<button
						type="button"
						onclick={() => (filterCombos = 'combos')}
						class="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-semibold transition-colors cursor-pointer {filterCombos ===
						'combos'
							? 'bg-background text-foreground shadow-2xs'
							: 'text-muted-foreground hover:text-foreground'}"
					>
						<Sparkles class="size-3 text-primary" />
						<span>Combos</span>
					</button>
				</div>
			{/if}
		</div>

		{#if totalProductsCount >= 6}
			<div class="relative w-full sm:w-64">
				<Search
					class="pointer-events-none absolute left-3 top-3 sm:top-2.5 size-4 text-muted-foreground"
				/>
				<Input
					type="search"
					inputmode="search"
					placeholder="Buscar productos..."
					bind:value={searchQuery}
					class="h-10 sm:h-9 pl-9 pr-9 text-base sm:text-sm"
				/>
				{#if searchQuery}
					<button
						type="button"
						onclick={() => (searchQuery = '')}
						aria-label="Limpiar búsqueda"
						class="absolute right-2.5 top-2.5 sm:top-2 text-muted-foreground hover:text-foreground cursor-pointer p-0.5"
					>
						<X class="size-4" />
					</button>
				{/if}
			</div>
		{/if}
	</div>

	{#if totalProductsCount === 0}
		<Card class="border-dashed">
			<CardContent class="flex flex-col items-center justify-center gap-3 py-10 text-center">
				<div
					class="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground"
				>
					<Package class="size-5" />
				</div>
				<div class="space-y-1">
					<p class="text-sm font-semibold text-foreground">
						Catálogo disponible por consulta
					</p>
					<p class="max-w-sm text-xs text-muted-foreground">
						Escríbenos por WhatsApp para conocer las opciones del día, precios y encargos personalizados.
					</p>
				</div>
			</CardContent>
		</Card>
	{:else if filteredProducts.length === 0}
		<Card class="border-dashed">
			<CardContent class="py-8 text-center text-sm text-muted-foreground space-y-2">
				<p>No encontramos productos que coincidan con tu búsqueda.</p>
				<Button
					type="button"
					variant="outline"
					size="sm"
					onclick={() => {
						searchQuery = '';
						filterCombos = 'all';
					}}
				>
					Ver todos los productos
				</Button>
			</CardContent>
		</Card>
	{:else}
		<div class="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
			{#each filteredProducts as product (product.id)}
				{@const qty = cartQuantities[product.id] ?? 0}
				{@const effectiveCalc =
					qty > 0
						? calculateEffectiveUnitPrice(
								product.salePrice,
								qty,
								product.pricingTiers ?? []
							)
						: null}
				{@const productWaUrl = buildWhatsAppLink(
					`¡Hola ${storeName}! Quisiera consultar por "${product.name}" (${formatPrice(product.salePrice)}) que vi en tu página.`
				)}
				<Card
					class="flex flex-col justify-between transition-colors {qty > 0
						? 'border-primary/50 bg-primary/[0.02] ring-1 ring-primary/15'
						: 'hover:border-primary/40'}"
				>
					<CardContent class="flex h-full flex-col justify-between gap-4 p-4 sm:p-5">
						<div class="space-y-2">
							<div class="flex items-start justify-between gap-3">
								<h3 class="text-base font-semibold leading-snug text-foreground">
									{product.name}
								</h3>
								<span class="shrink-0 font-mono text-base font-bold text-primary">
									{formatPrice(product.salePrice)}
								</span>
							</div>

							{#if product.isCombo}
								<div>
									<Badge variant="secondary" class="gap-1 text-[11px]">
										<Sparkles class="size-3" />
										<span>Combo</span>
									</Badge>
								</div>
							{/if}

							{#if product.description}
								<p class="text-xs leading-relaxed text-muted-foreground">
									{product.description}
								</p>
							{/if}

							{#if product.pricingTiers.length > 0}
								<div class="flex flex-wrap gap-1.5 pt-1">
									{#each product.pricingTiers as tier}
										<span
											class="rounded-md border border-border bg-muted/50 px-2 py-0.5 text-[11px] font-medium text-muted-foreground"
										>
											{formatTierLabel(tier)}
										</span>
									{/each}
								</div>
							{/if}
						</div>

						{#if whatsappDigits}
							<div class="pt-1">
								{#if qty === 0}
									<div class="flex items-center gap-2">
										<Button
											type="button"
											variant="secondary"
											size="sm"
											class="h-10 sm:h-9 flex-1 gap-1.5 font-semibold cursor-pointer"
											onclick={() => onSetCartQty(product.id, 1)}
										>
											<Plus class="size-4" />
											<span>Agregar al pedido</span>
										</Button>
										<Button
											href={productWaUrl}
											target="_blank"
											rel="noopener noreferrer"
											variant="outline"
											size="icon"
											class="size-10 sm:size-9 shrink-0 text-muted-foreground hover:text-emerald-600 dark:hover:text-emerald-400"
											title="Consultar solo este producto por WhatsApp"
											aria-label="Consultar por WhatsApp"
										>
											<MessageCircle class="size-4" />
										</Button>
									</div>
								{:else}
									<div
										class="flex items-center justify-between gap-2 rounded-xl border border-primary/30 bg-primary/5 px-2.5 py-1.5"
									>
										<div class="flex items-center gap-1">
											<button
												type="button"
												onclick={() => onSetCartQty(product.id, qty - 1)}
												class="inline-flex size-9 sm:size-8 items-center justify-center rounded-lg border border-border bg-background text-foreground hover:bg-muted cursor-pointer"
												aria-label="Restar 1 unidad"
											>
												<Minus class="size-3.5" />
											</button>
											<span class="w-8 text-center font-mono text-sm font-bold text-foreground">
												{qty}
											</span>
											<button
												type="button"
												onclick={() => onSetCartQty(product.id, qty + 1)}
												class="inline-flex size-9 sm:size-8 items-center justify-center rounded-lg border border-primary/30 bg-primary text-primary-foreground hover:bg-primary/90 cursor-pointer"
												aria-label="Sumar 1 unidad"
											>
												<Plus class="size-3.5" />
											</button>
										</div>

										<div class="text-right">
											{#if effectiveCalc && effectiveCalc.discountPct > 0}
												<span
													class="block text-[10px] font-bold text-emerald-700 dark:text-emerald-400"
												>
													-{effectiveCalc.discountPct}% aplicado
												</span>
											{/if}
											<span class="font-mono text-sm font-bold text-foreground">
												{formatPrice((effectiveCalc?.unitPrice ?? product.salePrice) * qty)}
											</span>
										</div>
									</div>
								{/if}
							</div>
						{/if}
					</CardContent>
				</Card>
			{/each}
		</div>
	{/if}
</section>
