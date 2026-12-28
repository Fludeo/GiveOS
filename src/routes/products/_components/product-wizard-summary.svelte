<script lang="ts">
	import { Badge } from '#lib/components/ui/badge';
	import Package from '@lucide/svelte/icons/package';
	import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
	import Star from '@lucide/svelte/icons/star';
	import Tag from '@lucide/svelte/icons/tag';
	import { formatCurrency } from '../../inventory/_components/utils';

	interface Props {
		mode: 'create' | 'edit';
		productCode: string;
		name: string;
		description: string;
		isActive: boolean;
		isShortcut: boolean;
		salePrice: number;
		estimatedCost: number;
		projectedMargin: number;
		projectedMarginPct: number;
		componentsCount: number;
		tracksDirectStock: boolean;
		directStock: number | null;
		pricingTiersCount: number;
		optionGroupsCount: number;
	}

	let {
		mode,
		productCode,
		name,
		description,
		isActive,
		isShortcut,
		salePrice,
		estimatedCost,
		projectedMargin,
		projectedMarginPct,
		componentsCount,
		tracksDirectStock,
		directStock,
		pricingTiersCount,
		optionGroupsCount
	}: Props = $props();
</script>

<!-- Panel derecho: Resumen en vivo estilo Onboarding -->
<aside class="lg:col-span-4 rounded-2xl border border-border bg-card p-5 shadow-2xs space-y-4 lg:sticky lg:top-6">
	<div class="flex items-center justify-between gap-2">
		<span class="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
			Resumen en vivo
		</span>
		{#if mode === 'edit'}
			<Badge variant={isActive ? 'default' : 'secondary'} class="text-[10px]">
				{isActive ? 'Activo' : 'Pausado'}
			</Badge>
		{/if}
	</div>

	<div class="rounded-xl border border-border/80 bg-muted/20 p-4 space-y-2">
		<div class="flex items-start justify-between gap-2">
			<div class="min-w-0">
				<p class="font-mono text-[11px] text-muted-foreground">{productCode}</p>
				<h3 class="text-base font-bold text-foreground truncate">
					{name.trim() || 'Sin nombre todavía'}
				</h3>
			</div>
			{#if isShortcut}
				<Star class="size-4 fill-amber-500 text-amber-500 shrink-0 mt-1" />
			{/if}
		</div>

		{#if description.trim()}
			<p class="text-xs text-muted-foreground line-clamp-2">{description}</p>
		{/if}

		<div class="pt-2 border-t border-border/60 flex items-baseline justify-between">
			<span class="text-xs text-muted-foreground">Precio de venta</span>
			<span class="font-mono text-xl font-bold text-foreground">
				{formatCurrency(Number(salePrice) || 0)}
			</span>
		</div>
	</div>

	<div class="space-y-2 rounded-xl border border-border/70 bg-background p-3.5 text-xs">
		<div class="flex items-center justify-between">
			<span class="text-muted-foreground">Costo estimado</span>
			<span class="font-mono font-semibold text-foreground">
				{formatCurrency(estimatedCost)}
			</span>
		</div>
		<div class="flex items-center justify-between">
			<span class="text-muted-foreground">Margen proyectado</span>
			<span
				class="font-mono font-semibold {projectedMargin >= 0
					? 'text-emerald-600 dark:text-emerald-400'
					: 'text-destructive'}"
			>
				{formatCurrency(projectedMargin)}
				{#if (Number(salePrice) || 0) > 0}
					({projectedMarginPct}%)
				{/if}
			</span>
		</div>
	</div>

	<div class="grid grid-cols-3 gap-2 text-center">
		<div class="rounded-xl border border-border/70 bg-muted/15 p-2.5">
			<Package class="size-3.5 mx-auto text-muted-foreground mb-1" />
			<p class="text-sm font-bold text-foreground">
				{componentsCount > 0
					? componentsCount
					: tracksDirectStock
						? directStock ?? 0
						: '∞'}
			</p>
			<p class="text-[10px] text-muted-foreground">
				{componentsCount > 0
					? 'Ítems'
					: tracksDirectStock
						? 'Stock'
						: 'A pedido'}
			</p>
		</div>
		<div class="rounded-xl border border-border/70 bg-muted/15 p-2.5">
			<Tag class="size-3.5 mx-auto text-muted-foreground mb-1" />
			<p class="text-sm font-bold text-foreground">{pricingTiersCount}</p>
			<p class="text-[10px] text-muted-foreground">Escalas</p>
		</div>
		<div class="rounded-xl border border-border/70 bg-muted/15 p-2.5">
			<SlidersHorizontal class="size-3.5 mx-auto text-muted-foreground mb-1" />
			<p class="text-sm font-bold text-foreground">{optionGroupsCount}</p>
			<p class="text-[10px] text-muted-foreground">Opciones</p>
		</div>
	</div>
</aside>
