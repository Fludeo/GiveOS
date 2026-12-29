<script lang="ts">
	import Info from '@lucide/svelte/icons/info';
	import { formatCurrency, formatQuantity } from '../utils';

	let {
		skipCostImpact,
		qtyNum,
		maxAvailableQty,
		unitLabel,
		estimatedLossPreview,
		isNonBuyItem
	}: {
		skipCostImpact: boolean;
		qtyNum: number;
		maxAvailableQty: number;
		unitLabel: string;
		estimatedLossPreview: { totalCost: number; effectiveUnitCost: number };
		isNonBuyItem: boolean;
	} = $props();
</script>

<!-- Banner en vivo: Pérdida Estimada / Ajuste Sin Costo -->
<div
	class="rounded-xl border p-3.5 space-y-2 {skipCostImpact
		? 'border-border bg-muted/30'
		: qtyNum > 0
			? 'border-destructive/35 bg-destructive/5'
			: 'border-border bg-muted/20'}"
>
	<div class="flex items-center justify-between gap-3">
		<div class="space-y-0.5">
			<span class="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block">
				{skipCostImpact ? 'Ajuste de Inventario (Sin Costo)' : 'Pérdida Económica Estimada'}
			</span>
			<p class="text-[11px] text-muted-foreground">
				{#if skipCostImpact}
					{#if qtyNum > 0}
						Se descontarán {formatQuantity(Math.min(qtyNum, maxAvailableQty))} {unitLabel} sin imputar costos
					{:else}
						Ingresa una cantidad para ajustar el stock
					{/if}
				{:else if qtyNum > 0}
					{formatQuantity(Math.min(qtyNum, maxAvailableQty))} {unitLabel} × {formatCurrency(estimatedLossPreview.effectiveUnitCost)}/{unitLabel}
				{:else}
					Ingresa una cantidad para calcular el impacto
				{/if}
			</p>
		</div>
		<div
			class="font-mono text-lg sm:text-xl font-black tracking-tight {skipCostImpact
				? 'text-foreground'
				: qtyNum > 0
					? 'text-destructive'
					: 'text-muted-foreground'}"
		>
			{skipCostImpact ? formatCurrency(0) : `- ${formatCurrency(estimatedLossPreview.totalCost)}`}
		</div>
	</div>

	{#if isNonBuyItem && !skipCostImpact}
		<div
			class="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-800 dark:text-amber-300"
		>
			<Info class="size-3.5 shrink-0 mt-0.5" />
			<span class="leading-snug">
				No devuelve materias primas al stock; registra el costo ya invertido como pérdida.
			</span>
		</div>
	{/if}
</div>
