<script lang="ts">
	import { formatUnit, type UnitOfMeasure } from '#lib/features/items/domain/item.entity';
	import { Badge } from '#lib/components/ui/badge';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import { formatCurrency, formatQuantity } from '../../inventory/_components/utils';

	interface TheoreticalLine {
		itemId: string;
		code: string;
		name: string;
		baseUnit: UnitOfMeasure;
		theoreticalQty: number;
		availableStock: number;
		unitCost: number;
	}

	interface Props {
		theoreticalLines: TheoreticalLine[];
		editedConsumptions: Record<string, number>;
		hasEditedConsumptions: boolean;
		canViewCosts: boolean;
		estimatedRealUnitCost: number;
		orderBaseUnit?: string | null;
		onUpdateConsumption: (itemId: string, value: number) => void;
		onResetConsumptions: () => void;
	}

	let {
		theoreticalLines,
		editedConsumptions,
		hasEditedConsumptions,
		canViewCosts,
		estimatedRealUnitCost,
		orderBaseUnit,
		onUpdateConsumption,
		onResetConsumptions
	}: Props = $props();
</script>

<div class="space-y-2">
	<div class="flex flex-wrap items-center justify-between gap-2">
		<p class="text-xs font-bold uppercase tracking-wider text-muted-foreground">
			Consumos reales de componentes
		</p>
		<div class="flex items-center gap-2">
			{#if canViewCosts && estimatedRealUnitCost > 0}
				<Badge variant="outline" class="font-mono text-[11px]">
					Costo est.: {formatCurrency(estimatedRealUnitCost)} / {formatUnit(orderBaseUnit)}
				</Badge>
			{/if}
			{#if hasEditedConsumptions}
				<Button
					type="button"
					variant="ghost"
					size="sm"
					class="h-8 sm:h-7 gap-1 text-[11px] cursor-pointer"
					onclick={onResetConsumptions}
				>
					<RotateCcw class="size-3" />
					Recalcular teóricos
				</Button>
			{/if}
		</div>
	</div>
	<p class="text-[11px] text-muted-foreground">
		Ajustá lo realmente usado antes de cerrar (por ejemplo, si al fraccionar una tanda usaste una unidad entera).
	</p>

	<!-- Mobile cards de consumos -->
	<div class="space-y-2 sm:hidden">
		{#each theoreticalLines as line (line.itemId)}
			{@const val = editedConsumptions[line.itemId] ?? line.theoreticalQty}
			{@const delta = val - line.theoreticalQty}
			{@const unit = formatUnit(line.baseUnit)}
			<div class="rounded-xl border border-border bg-muted/10 p-3 space-y-2">
				<div class="flex items-start justify-between gap-2">
					<div class="min-w-0">
						<p class="text-sm font-semibold text-foreground truncate">{line.name}</p>
						<p class="text-[11px] font-mono text-muted-foreground">
							Teórico: {formatQuantity(line.theoreticalQty)} {unit} ·
							<span class={line.availableStock < val ? 'text-amber-600 font-semibold' : ''}>
								Stock: {formatQuantity(line.availableStock)} {unit}
							</span>
						</p>
					</div>
					{#if Math.abs(delta) > 0.001}
						<span class="shrink-0 font-mono text-[11px] font-semibold {delta > 0 ? 'text-amber-600' : 'text-emerald-600'}">
							{delta > 0 ? '+' : ''}{formatQuantity(delta)} {unit}
						</span>
					{/if}
				</div>
				<div class="flex items-center justify-between gap-2">
					<span class="text-xs text-muted-foreground">Consumo real ({unit}):</span>
					<Input
						type="number"
						step="any"
						min="0"
						value={val}
						oninput={(e) => onUpdateConsumption(line.itemId, Number((e.currentTarget as HTMLInputElement).value))}
						class="h-10 w-28 text-right font-mono text-base font-bold"
					/>
				</div>
			</div>
		{/each}
	</div>

	<!-- Desktop table de consumos -->
	<div class="hidden sm:block rounded-xl border border-border overflow-x-auto">
		<table class="w-full text-left text-xs">
			<thead class="bg-muted/50 border-b border-border">
				<tr>
					<th class="py-2 px-3">Componente</th>
					<th class="py-2 px-3">Teórico</th>
					<th class="py-2 px-3">Stock actual</th>
					<th class="py-2 px-3 text-right">Consumo real</th>
				</tr>
			</thead>
			<tbody class="divide-y divide-border/50">
				{#each theoreticalLines as line (line.itemId)}
					{@const val = editedConsumptions[line.itemId] ?? line.theoreticalQty}
					{@const delta = val - line.theoreticalQty}
					<tr>
						<td class="py-2 px-3 font-medium">
							{line.name}
							{#if Math.abs(delta) > 0.001}
								<span class="ml-1 font-mono text-[10px] {delta > 0 ? 'text-amber-600' : 'text-emerald-600'}">
									({delta > 0 ? '+' : ''}{formatQuantity(delta)} {formatUnit(line.baseUnit)})
								</span>
							{/if}
						</td>
						<td class="py-2 px-3 font-mono text-muted-foreground">
							{formatQuantity(line.theoreticalQty)} {formatUnit(line.baseUnit)}
						</td>
						<td class="py-2 px-3 font-mono {line.availableStock < val ? 'text-amber-600 font-semibold' : 'text-muted-foreground'}">
							{formatQuantity(line.availableStock)} {formatUnit(line.baseUnit)}
						</td>
						<td class="py-2 px-3 text-right">
							<Input
								type="number"
								step="any"
								min="0"
								value={val}
								oninput={(e) => onUpdateConsumption(line.itemId, Number((e.currentTarget as HTMLInputElement).value))}
								class="ml-auto h-8 w-28 text-right font-mono text-xs"
							/>
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
</div>
