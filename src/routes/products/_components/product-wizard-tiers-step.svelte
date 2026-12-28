<script lang="ts">
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import Layers from '@lucide/svelte/icons/layers';
	import Plus from '@lucide/svelte/icons/plus';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import { formatCurrency } from '../../inventory/_components/utils';

	interface PricingTier {
		minQuantity: number;
		type: 'percentage' | 'fixed_price';
		value: number;
	}

	interface Props {
		salePrice: number;
		pricingTiers: PricingTier[];
	}

	let {
		salePrice,
		pricingTiers = $bindable()
	}: Props = $props();

	function addPricingTier(preset?: { minQuantity: number; value: number }) {
		const current = pricingTiers ?? [];
		if (preset) {
			if (current.some((t) => t.minQuantity === preset.minQuantity)) return;
			pricingTiers = [
				...current,
				{ minQuantity: preset.minQuantity, type: 'percentage', value: preset.value }
			];
			return;
		}
		const maxQty = current.reduce((acc, t) => Math.max(acc, t.minQuantity || 0), 0);
		const nextMinQty = maxQty >= 2 ? maxQty + 3 : 6;
		pricingTiers = [
			...current,
			{ minQuantity: nextMinQty, type: 'percentage', value: 10 }
		];
	}

	function removePricingTier(index: number) {
		pricingTiers = (pricingTiers ?? []).filter((_, i) => i !== index);
	}

	function getTierPreviewUnitPrice(tier: {
		type: 'percentage' | 'fixed_price';
		value: number;
	}): number {
		const base = Number(salePrice) || 0;
		const val = Number(tier.value) || 0;
		if (tier.type === 'fixed_price') return Math.max(0, val);
		return Math.max(0, base * (1 - Math.min(100, Math.max(0, val)) / 100));
	}
</script>

<!-- PASO 3: Escalas de Precios por Cantidad -->
<div class="flex items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 px-4 py-3 text-xs">
	<span class="text-muted-foreground">Precio unitario base:</span>
	<span class="font-mono font-bold text-foreground">
		{formatCurrency(salePrice)} c/u
	</span>
</div>

<div class="flex flex-wrap items-center justify-between gap-2">
	<div>
		<p class="text-xs font-semibold text-foreground">Precios por volumen / cantidad</p>
		<p class="text-[11px] text-muted-foreground">
			Define descuentos automáticos o precios fijos según las unidades vendidas.
		</p>
	</div>
	<Button
		type="button"
		variant="outline"
		size="sm"
		class="h-9 sm:h-8 shrink-0 gap-1 px-3 text-xs cursor-pointer"
		onclick={() => addPricingTier()}
	>
		<Plus class="size-3.5" />
		<span>Agregar escala</span>
	</Button>
</div>

<div class="flex flex-wrap items-center gap-1.5">
	<span class="text-[11px] text-muted-foreground">Atajos rápidos:</span>
	<button
		type="button"
		onclick={() => addPricingTier({ minQuantity: 6, value: 10 })}
		class="h-8 sm:h-7 rounded-lg border border-border bg-muted/30 px-2.5 text-xs font-medium text-foreground hover:border-primary/40 hover:bg-primary/5 transition-colors cursor-pointer"
	>
		+ 6u (-10%)
	</button>
	<button
		type="button"
		onclick={() => addPricingTier({ minQuantity: 12, value: 15 })}
		class="h-8 sm:h-7 rounded-lg border border-border bg-muted/30 px-2.5 text-xs font-medium text-foreground hover:border-primary/40 hover:bg-primary/5 transition-colors cursor-pointer"
	>
		+ 12u (-15%)
	</button>
</div>

{#if pricingTiers.length === 0}
	<div class="rounded-xl border border-dashed border-border p-8 text-center">
		<Layers class="mx-auto size-8 text-muted-foreground/50" />
		<p class="mt-2 text-xs font-semibold text-foreground">
			Sin escalas de precio configuradas
		</p>
		<p class="mt-1 text-[11px] text-muted-foreground">
			Ejemplo: desde 6 unidades → 10% de descuento, o desde 12 unidades → precio fijo mayorista.
		</p>
	</div>
{:else}
	<div class="space-y-2.5">
		{#each pricingTiers as tier, idx (idx)}
			{@const previewUnit = getTierPreviewUnitPrice(tier)}
			<div class="space-y-2 rounded-xl border border-border bg-muted/20 p-3.5">
				<div class="grid grid-cols-2 sm:grid-cols-12 items-end gap-2">
					<div class="sm:col-span-3 space-y-1">
						<Label class="text-[11px] text-muted-foreground">Desde (un.)</Label>
						<Input
							type="number"
							min="2"
							step="1"
							bind:value={tier.minQuantity}
							class="h-10 sm:h-9 font-mono text-base sm:text-xs text-right"
							required
						/>
					</div>
					<div class="sm:col-span-4 space-y-1">
						<Label class="text-[11px] text-muted-foreground">Tipo</Label>
						<select
							bind:value={tier.type}
							class="flex h-10 sm:h-9 w-full rounded-md border border-input bg-background px-2 py-1 text-base sm:text-xs shadow-2xs"
						>
							<option value="percentage">% Descuento</option>
							<option value="fixed_price">Precio fijo c/u</option>
						</select>
					</div>
					<div class="sm:col-span-3 space-y-1">
						<Label class="text-[11px] text-muted-foreground">
							{tier.type === 'percentage' ? 'Desc. (%)' : 'Precio ($)'}
						</Label>
						<Input
							type="number"
							min="0"
							max={tier.type === 'percentage' ? 100 : undefined}
							step="any"
							bind:value={tier.value}
							class="h-10 sm:h-9 font-mono text-base sm:text-xs text-right"
							required
						/>
					</div>
					<div class="sm:col-span-2 flex justify-end">
						<Button
							type="button"
							size="icon"
							variant="ghost"
							class="size-10 sm:size-9 text-destructive hover:bg-destructive/10 hover:text-destructive cursor-pointer"
							title="Eliminar escala"
							onclick={() => removePricingTier(idx)}
						>
							<Trash2 class="size-4 sm:size-3.5" />
						</Button>
					</div>
				</div>
				<div class="flex items-center justify-between text-[11px] text-muted-foreground border-t border-border/60 pt-1.5">
					<span>Llevando {tier.minQuantity || 2}+ unidades:</span>
					<span class="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
						{formatCurrency(previewUnit)} c/u
					</span>
				</div>
			</div>
		{/each}
	</div>
{/if}
