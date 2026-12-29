<script lang="ts">
	import type { Item } from '#lib/features/items/domain/item.entity';
	import { Button } from '#lib/components/ui/button';
	import Calculator from '@lucide/svelte/icons/calculator';
	import ChefHat from '@lucide/svelte/icons/chef-hat';
	import CirclePile from '@lucide/svelte/icons/circle-pile';
	import Clock from '@lucide/svelte/icons/clock';
	import Flame from '@lucide/svelte/icons/flame';
	import Pencil from '@lucide/svelte/icons/pencil';
	import { formatCurrency } from '../utils';

	interface Props {
		selectedRoot: Item;
		activeMinutes: number;
		passiveMinutes: number;
		estimatedUnitCost: number;
		estimatedTotalCost: number;
		ingredientTotalCost?: number;
		operationalTotalCost: number;
		onEditCosts?: () => void;
	}

	let {
		selectedRoot,
		activeMinutes,
		passiveMinutes,
		estimatedUnitCost,
		estimatedTotalCost,
		ingredientTotalCost,
		operationalTotalCost,
		onEditCosts
	}: Props = $props();
</script>

<!-- TARJETAS RENDIMIENTO, TIEMPO Y COSTO (Compactas 2x2 en mobile) -->
<div class="mt-4 grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3.5">
	<!-- Tarjeta 1: Rendimiento (Secondary) -->
	<div class="rounded-2xl border border-border bg-card p-3 sm:p-5 shadow-xs space-y-1.5 sm:space-y-2">
		<span class="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-muted-foreground block truncate">
			Rendimiento
		</span>
		<div class="flex items-center gap-2 sm:gap-3 pt-0.5">
			<div class="flex size-8 sm:size-11 shrink-0 items-center justify-center rounded-xl sm:rounded-2xl bg-secondary/15 text-secondary">
				<CirclePile class="size-4 sm:size-6" />
			</div>
			<div class="flex items-baseline gap-1 font-mono">
				<span class="text-lg sm:text-3xl font-bold tracking-tight text-foreground">
					{selectedRoot.yieldQuantity}
				</span>
				<span class="text-xs sm:text-sm font-semibold text-muted-foreground uppercase">
					{selectedRoot.baseUnit === 'unit' ? 'un' : selectedRoot.baseUnit}
				</span>
			</div>
		</div>
		<p class="text-[11px] sm:text-xs text-muted-foreground truncate">
			{selectedRoot.isPrepTimeScalable ? 'Divisible (se puede armar de a 1)' : 'Tanda fija (lote indivisible)'}
		</p>
	</div>

	<!-- Tarjeta 2: Tiempo de Elaboración (Activo + Pasivo) -->
	<div class="rounded-2xl border border-border bg-card p-3 sm:p-5 shadow-xs space-y-1.5 sm:space-y-2">
		<div class="flex items-center justify-between">
			<span class="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-muted-foreground block truncate">
				Tiempo Est.
			</span>
			{#if onEditCosts}
				<Button
					variant="ghost"
					size="icon"
					class="size-8 sm:size-7 rounded-lg text-muted-foreground hover:bg-amber-500/15 hover:text-amber-600 dark:hover:text-amber-400 cursor-pointer"
					onclick={onEditCosts}
					title="Configurar tiempos y costos operativos"
				>
					<Pencil class="size-3.5 sm:size-3" />
				</Button>
			{/if}
		</div>
		<div class="flex items-center gap-2 sm:gap-3 pt-0.5">
			<div class="flex size-8 sm:size-11 shrink-0 items-center justify-center rounded-xl sm:rounded-2xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
				<Clock class="size-4 sm:size-6" />
			</div>
			<div class="flex items-baseline gap-1 font-mono">
				<span class="text-lg sm:text-3xl font-bold tracking-tight text-foreground">
					{(activeMinutes || 0) + (passiveMinutes || 0)}
				</span>
				<span class="text-xs sm:text-sm font-semibold text-muted-foreground">
					min
				</span>
			</div>
		</div>
		<div class="flex items-center gap-1.5 pt-0.5 text-[10px] sm:text-[11px] font-mono text-muted-foreground truncate">
			<span class="inline-flex items-center gap-0.5 text-secondary font-medium">
				<ChefHat class="size-3" />
				{activeMinutes || 0}m
			</span>
			<span>•</span>
			<span class="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-400 font-medium">
				<Flame class="size-3" />
				{passiveMinutes || 0}m
			</span>
		</div>
	</div>

	<!-- Tarjeta 3: Costo Estimado (Primary) -->
	<div class="col-span-2 sm:col-span-1 rounded-2xl border border-border bg-card p-3 sm:p-5 shadow-xs space-y-1.5 sm:space-y-2">
		<span class="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-muted-foreground block truncate">
			Costo Estimado
		</span>
		<div class="flex items-center gap-2 sm:gap-3 pt-0.5">
			<div class="flex size-8 sm:size-11 shrink-0 items-center justify-center rounded-xl sm:rounded-2xl bg-primary/10 text-primary">
				<Calculator class="size-4 sm:size-6" />
			</div>
			<div class="flex items-baseline gap-1.5 font-mono">
				<span class="text-lg sm:text-3xl font-bold tracking-tight text-foreground">
					{formatCurrency(estimatedUnitCost)}
				</span>
				<span class="text-xs font-semibold text-muted-foreground">
					/ {selectedRoot.baseUnit === 'unit' ? 'un' : selectedRoot.baseUnit}
				</span>
			</div>
		</div>
		<div class="text-[11px] font-mono text-muted-foreground space-y-0.5">
			<div class="flex items-center justify-between">
				<span>Tanda ({selectedRoot.yieldQuantity} {selectedRoot.baseUnit === 'unit' ? 'un' : selectedRoot.baseUnit}):</span>
				<span class="font-bold text-foreground">{formatCurrency(estimatedTotalCost)}</span>
			</div>
			{#if operationalTotalCost && operationalTotalCost > 0}
				<div class="flex items-center justify-between text-[10px] text-muted-foreground/80">
					<span>Insumos: {formatCurrency(ingredientTotalCost ?? 0)}</span>
					<span>Operativo: {formatCurrency(operationalTotalCost)}</span>
				</div>
			{/if}
		</div>
	</div>
</div>
