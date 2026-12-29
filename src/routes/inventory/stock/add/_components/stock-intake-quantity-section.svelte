<script lang="ts">
	import type { Item } from '#lib/features/items/domain/item.entity';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import NumberStepper from '#lib/components/ui/number-stepper.svelte';
	import Clock from '@lucide/svelte/icons/clock';
	import ClockFading from '@lucide/svelte/icons/clock-fading';
	import Package from '@lucide/svelte/icons/package';
	import { formatCurrency, formatQuantity } from '../../../_components/utils';
	import { formatPrepDuration } from './stock-intake-helpers';

	let {
		item,
		stockIntakeQty = $bindable(),
		stockIntakeTotalCost = $bindable(),
		stepperStep,
		isDivisible,
		yieldQuantity,
		maxProducible,
		bottleneckNames,
		estimatedTimeMinutes,
		calculatedIntakeUnitCost
	}: {
		item: Item;
		stockIntakeQty: number | '';
		stockIntakeTotalCost: number | '';
		stepperStep: number;
		isDivisible: boolean;
		yieldQuantity: number;
		maxProducible: number | null;
		bottleneckNames: string[];
		estimatedTimeMinutes: number;
		calculatedIntakeUnitCost: number;
	} = $props();
</script>

<div class="grid grid-cols-1 gap-4 {item.replenishmentMode !== 'make' ? 'sm:grid-cols-2' : ''}">
	<div class="space-y-1.5">
		<div class="flex items-center gap-2">
			<Label for="stock-intake-qty" class="text-xs font-semibold text-foreground">
				{item.replenishmentMode !== 'make' ? 'Cantidad Comprada' : 'Cantidad Producida'}
			</Label>
			<span class="font-mono text-xs font-bold {item.replenishmentMode !== 'make' ? 'text-yellow-700 dark:text-yellow-400' : 'text-secondary'}">
				{stockIntakeQty ? `${formatQuantity(Number(stockIntakeQty))} ${item.baseUnit}` : `0 ${item.baseUnit}`}
			</span>
		</div>

		<div class="flex flex-wrap items-center gap-2">
			<NumberStepper
				id="stock-intake-qty"
				name="quantity"
				bind:value={stockIntakeQty}
				step={stepperStep}
				min={0}
				placeholder="0"
				required
				inputClass="w-20"
			/>

			{#if item.replenishmentMode === 'make'}
				<div class="inline-flex flex-wrap items-center gap-1 rounded-lg border border-border bg-muted/30 p-0.5">
					{#if isDivisible && yieldQuantity > 1}
						<button
							type="button"
							onclick={() => (stockIntakeQty = 1)}
							class="h-8 sm:h-7 rounded-md px-2.5 sm:px-2 font-mono text-xs sm:text-[11px] font-bold transition-colors cursor-pointer {Number(stockIntakeQty) === 1
								? 'bg-secondary text-secondary-foreground shadow-2xs'
								: 'text-muted-foreground hover:text-foreground hover:bg-background'}"
							title="Producir 1 unidad suelta"
						>
							1 {item.baseUnit === 'unit' ? 'un' : item.baseUnit}
						</button>
					{/if}
					{#each [1, 2, 3, 4] as mult (mult)}
						{@const multQty = Number((yieldQuantity * mult).toFixed(2))}
						{@const isSelected = Number(stockIntakeQty) === multQty}
						<button
							type="button"
							onclick={() => (stockIntakeQty = multQty)}
							class="h-8 sm:h-7 rounded-md px-2.5 sm:px-2 font-mono text-xs sm:text-[11px] font-bold transition-colors cursor-pointer {isSelected
								? 'bg-primary text-primary-foreground shadow-2xs'
								: 'text-muted-foreground hover:text-foreground hover:bg-background'}"
							title="{mult} {mult === 1 ? 'tanda' : 'tandas'} de receta ({multQty} {item.baseUnit})"
						>
							{mult}x ({multQty})
						</button>
					{/each}
				</div>
			{/if}

			{#if item.replenishmentMode === 'make' && maxProducible !== null}
				{#if maxProducible > 0}
					<button
						type="button"
						onclick={() => {
							stockIntakeQty = maxProducible;
						}}
						class="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 font-mono text-xs font-bold text-foreground shadow-2xs hover:border-primary hover:bg-primary/5 hover:text-primary active:scale-95 transition-all cursor-pointer"
						title={bottleneckNames.length > 0 ? `Limitado por: ${bottleneckNames.join(', ')}` : 'Cargar capacidad máxima'}
					>
						<Package class="size-3.5 text-primary" />
						<span>Máx: {formatQuantity(maxProducible)} {item.baseUnit}</span>
					</button>
				{:else}
					<div
						class="inline-flex h-9 items-center gap-1.5 rounded-lg border border-destructive/30 bg-destructive/10 px-2.5 font-mono text-xs font-bold text-destructive"
						title={bottleneckNames.length > 0 ? `Falta stock en: ${bottleneckNames.join(', ')}` : 'Sin stock disponible de insumos'}
					>
						<Package class="size-3.5 text-destructive" />
						<span>Máx: 0 {item.baseUnit}</span>
					</div>
				{/if}
			{/if}

			{#if item.replenishmentMode === 'make' && estimatedTimeMinutes > 0}
				<div
					class="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-muted/30 px-2.5 font-mono text-xs font-semibold text-foreground/90 select-none"
					title={isDivisible ? 'Tiempo estimado proporcional por unidad' : 'Tiempo estimado por tanda completa (/ lote)'}
				>
					{#if isDivisible}
						<ClockFading class="size-3.5 text-secondary shrink-0" />
					{:else}
						<Clock class="size-3.5 text-secondary shrink-0" />
					{/if}
					<span>{formatPrepDuration(estimatedTimeMinutes)}</span>
				</div>
			{/if}
		</div>
	</div>

	{#if item.replenishmentMode !== 'make'}
		<div class="space-y-1.5">
			<div class="flex items-center justify-between">
				<Label for="stock-intake-cost" class="text-xs font-semibold text-foreground">
					Costo Total Abonado ($) *
				</Label>
				{#if calculatedIntakeUnitCost > 0}
					<span class="font-mono text-xs font-bold text-muted-foreground">
						{formatCurrency(calculatedIntakeUnitCost)} / {item.baseUnit}
					</span>
				{/if}
			</div>
			<div class="relative flex items-center">
				<span class="pointer-events-none absolute left-3 font-bold text-sm text-muted-foreground">$</span>
				<Input
					id="stock-intake-cost"
					name="totalCost"
					type="number"
					step="any"
					min="0"
					bind:value={stockIntakeTotalCost}
					placeholder="0.00"
					class="h-10 sm:h-9 pl-7 font-mono text-base sm:text-sm"
					required
				/>
			</div>
			<p class="text-[11px] text-muted-foreground">
				Total pagado por el lote completo de artículo.
			</p>
		</div>
	{/if}
</div>

{#if item.replenishmentMode !== 'make' && calculatedIntakeUnitCost > 0}
	<div class="flex items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary/5 p-3.5">
		<div class="space-y-0.5">
			<span class="text-xs font-semibold text-primary">Costo Unitario Calculado</span>
			<p class="font-mono text-lg font-extrabold text-foreground">
				{formatCurrency(calculatedIntakeUnitCost)} <span class="text-xs font-normal text-muted-foreground">/ {item.baseUnit}</span>
			</p>
		</div>
		{#if item.baseUnit === 'g'}
			<div class="text-right">
				<span class="text-[11px] font-medium text-muted-foreground">Equivalente por Kilo</span>
				<p class="font-mono text-sm font-bold text-foreground">
					{formatCurrency(calculatedIntakeUnitCost * 1000)} / kg
				</p>
			</div>
		{:else if item.baseUnit === 'ml'}
			<div class="text-right">
				<span class="text-[11px] font-medium text-muted-foreground">Equivalente por Litro</span>
				<p class="font-mono text-sm font-bold text-foreground">
					{formatCurrency(calculatedIntakeUnitCost * 1000)} / l
				</p>
			</div>
		{/if}
	</div>
{/if}
