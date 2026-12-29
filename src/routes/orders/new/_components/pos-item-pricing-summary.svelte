<script lang="ts">
	import { Label } from '#lib/components/ui/label';
	import Percent from '@lucide/svelte/icons/percent';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import type { PriceTier } from '#lib/features/orders/domain/order.entity';
	import { formatCurrency } from '../../_components/utils';

	let {
		salePrice,
		pricingTiers,
		quantity,
		appliedTier,
		discountPct,
		effectiveUnitPrice
	}: {
		salePrice: number;
		pricingTiers: PriceTier[];
		quantity: number;
		appliedTier: PriceTier | null;
		discountPct: number;
		effectiveUnitPrice: number;
	} = $props();
</script>

<!-- PASO 2: ASIGNACIÓN AUTOMÁTICA DE PRECIO SEGÚN ESCALA POR CANTIDAD -->
<div class="space-y-3 border-t border-border pt-4">
	<div class="flex flex-wrap items-center justify-between gap-2">
		<div class="flex items-center gap-1.5">
			<Percent class="size-4 text-primary shrink-0" />
			<Label class="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
				2. Precio por Cantidad
			</Label>
		</div>
		<div class="text-right">
			<span class="text-[11px] text-muted-foreground">Unitario:</span>
			<span class="ml-1 font-mono text-sm font-bold {appliedTier ? 'text-emerald-600 dark:text-emerald-400' : 'text-foreground'}">
				{formatCurrency(effectiveUnitPrice)}
			</span>
		</div>
	</div>

	{#if appliedTier}
		<div class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-900 dark:text-emerald-200 shadow-2xs">
			<div class="flex items-start gap-2 min-w-0 flex-1">
				<Sparkles class="size-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
				<div class="min-w-0">
					<p class="font-bold">
						¡Escala aplicada! ({discountPct}% OFF)
					</p>
					<p class="text-[11px] text-emerald-700 dark:text-emerald-300">
						Por llevar {quantity} u. (desde {appliedTier.minQuantity} u.).
					</p>
				</div>
			</div>
			<div class="text-right font-mono font-bold shrink-0">
				<span class="text-xs text-emerald-700 dark:text-emerald-300">Ahorro:</span>
				<span class="text-emerald-800 dark:text-emerald-200">
					{formatCurrency((salePrice - effectiveUnitPrice) * quantity)}
				</span>
			</div>
		</div>
	{:else if pricingTiers.length > 0}
		<div class="rounded-xl border border-border bg-muted/20 p-3 space-y-2">
			<div class="flex flex-wrap items-center justify-between gap-1 text-xs">
				<span class="text-muted-foreground">Escalas por cantidad:</span>
				<span class="font-mono text-[11px] text-muted-foreground">Base: {formatCurrency(salePrice)}</span>
			</div>
			<div class="flex flex-wrap gap-1.5">
				{#each pricingTiers as tier}
					{@const targetUnitPrice = tier.type === 'percentage' ? salePrice * (1 - tier.value / 100) : tier.value}
					<div class="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1 text-xs">
						<span class="font-bold text-foreground">≥ {tier.minQuantity} u:</span>
						<span class="font-mono font-bold text-emerald-600 dark:text-emerald-400">
							{tier.type === 'percentage' ? `-${tier.value}% (${formatCurrency(targetUnitPrice)})` : formatCurrency(targetUnitPrice)}
						</span>
					</div>
				{/each}
			</div>
		</div>
	{/if}

	<div class="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted/30 p-3">
		<span class="text-xs text-muted-foreground">
			Subtotal ({quantity} {quantity === 1 ? 'u.' : 'u.'}):
		</span>
		<span class="font-mono text-base font-bold text-foreground">
			{formatCurrency(quantity * effectiveUnitPrice)}
		</span>
	</div>
</div>
