<script lang="ts">
	import { formatShelfLifeLabel } from '#lib/features/items/domain/item.entity';
	import { Badge } from '#lib/components/ui/badge';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import Layers from '@lucide/svelte/icons/layers';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import {
		formatQty,
		formatUnit,
		getCompMinKitchenQty,
		getCompProducedQty,
		getCompTakenFromDisplay,
		getMinKitchenQty,
		getProducedQty,
		getSuggestedBatchQty,
		getTakenFromDisplay,
		type ConsolidatedProduct
	} from './produce-orders-helpers';

	let {
		prod,
		useDisplayStock,
		customProducedByProduct,
		customProducedByComponent,
		isComboExpanded,
		onToggleComboExpanded,
		onSetProducedQty,
		onSetCompProducedQty
	}: {
		prod: ConsolidatedProduct;
		useDisplayStock: boolean;
		customProducedByProduct: Record<string, number>;
		customProducedByComponent: Record<string, number>;
		isComboExpanded: boolean;
		onToggleComboExpanded: () => void;
		onSetProducedQty: (salesProductId: string, minQty: number, val: number) => void;
		onSetCompProducedQty: (salesProductId: string, itemId: string, minQty: number, val: number) => void;
	} = $props();

	const takenFromDisplay = $derived(getTakenFromDisplay(prod, useDisplayStock));
	const minKitchenQty = $derived(getMinKitchenQty(prod, useDisplayStock));
	const actualQty = $derived(getProducedQty(prod, useDisplayStock, customProducedByProduct));
	const extraQty = $derived(Number((actualQty - minKitchenQty).toFixed(2)));
	const suggestedBatchQty = $derived(getSuggestedBatchQty(minKitchenQty, prod.recipeStep));
	const batchesCount = $derived(
		prod.recipeStep > 1 ? Math.round((suggestedBatchQty / prod.recipeStep) * 10) / 10 : 1
	);
</script>

<div class="p-3.5 space-y-3 text-xs">
	<div class="flex items-start justify-between gap-3">
		<div class="space-y-1 min-w-0">
			<div class="flex flex-wrap items-center gap-1.5">
				<p class="font-bold text-sm text-foreground truncate">
					{prod.productName}
				</p>
				{#if prod.isCombo}
					<Badge variant="secondary" class="gap-1 text-[10px] shrink-0">
						<Layers class="size-2.5" />
						Combo ({prod.components.length})
					</Badge>
				{/if}
				{#if prod.isImmediate}
					<span class="inline-flex shrink-0 items-center gap-1 rounded-full border border-secondary/35 bg-secondary/15 px-2 py-0.5 text-[10px] font-bold text-secondary">
						<Sparkles class="size-2.5" />
						{formatShelfLifeLabel(prod.shelfLifePolicy, prod.shelfLifeValue)}
					</span>
				{/if}
			</div>
			<div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
				<span>
					Pedido: <strong class="font-mono text-foreground">{formatQty(prod.totalQty)} u.</strong>
				</span>
				{#if prod.availableDisplayStock !== null && prod.availableDisplayStock > 0}
					<span>
						En stock: <strong class="font-mono text-foreground">{formatQty(prod.availableDisplayStock)} u.</strong>
					</span>
				{/if}
				{#if !prod.isCombo && !prod.isImmediate && prod.recipeStep > 1}
					<span>
						1 tanda = <strong class="font-mono text-foreground">{formatQty(prod.recipeStep)} u.</strong>
					</span>
				{/if}
			</div>
		</div>

		<!-- Control de cantidad a producir (solo producto simple; en combos va por componente) -->
		{#if prod.isCombo}
			<span class="font-mono text-sm font-bold text-foreground shrink-0">
				{formatQty(prod.totalQty)} u.
			</span>
		{:else if prod.itemId && !prod.isImmediate}
			<div class="flex flex-col items-end gap-1 shrink-0">
				<span class="text-[10px] font-medium text-muted-foreground">
					A producir:
				</span>
				<div class="inline-flex items-center rounded-lg border border-border bg-background">
					<button
						type="button"
						onclick={() => onSetProducedQty(prod.salesProductId, minKitchenQty, actualQty - 1)}
						disabled={actualQty <= minKitchenQty}
						class="h-9 sm:h-7 px-3 sm:px-2.5 text-sm sm:text-xs font-bold text-muted-foreground hover:text-foreground disabled:opacity-40 cursor-pointer"
						title="Restar 1 unidad"
					>
						-
					</button>
					<input
						type="number"
						min={minKitchenQty}
						step="1"
						value={actualQty}
						oninput={(e) =>
							onSetProducedQty(
								prod.salesProductId,
								minKitchenQty,
								Number((e.currentTarget as HTMLInputElement).value)
							)}
						class="h-9 sm:h-7 w-14 sm:w-12 border-x border-border bg-transparent text-center font-mono text-base sm:text-xs font-bold text-foreground focus:outline-none"
					/>
					<button
						type="button"
						onclick={() => onSetProducedQty(prod.salesProductId, minKitchenQty, actualQty + 1)}
						class="h-9 sm:h-7 px-3 sm:px-2.5 text-sm sm:text-xs font-bold text-muted-foreground hover:text-foreground cursor-pointer"
						title="Sumar 1 unidad (el excedente va a stock)"
					>
						+
					</button>
				</div>
			</div>
		{:else if prod.isImmediate}
			<div class="flex flex-col items-end gap-0.5 shrink-0">
				<span class="font-mono text-sm font-bold text-foreground">{formatQty(prod.totalQty)} u.</span>
				<span class="text-[10px] text-secondary font-medium">Exacto (sin stock)</span>
			</div>
		{:else}
			<span class="font-mono font-bold text-foreground">{formatQty(prod.totalQty)} u.</span>
		{/if}
	</div>

	{#if prod.isCombo}
		<!-- Desglose compacto colapsable por componente para combos -->
		<div class="rounded-lg border border-border/70 bg-muted/20">
			<button
				type="button"
				onclick={onToggleComboExpanded}
				class="flex w-full items-center justify-between gap-2 px-3 py-2 text-[11px] font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
			>
				<span>Ver/ajustar {prod.components.length} componentes del combo</span>
				<ChevronDown class="size-3.5 transition-transform {isComboExpanded ? 'rotate-180' : ''}" />
			</button>

			{#if isComboExpanded}
				<div class="border-t border-border/50 px-2.5 pb-2 divide-y divide-border/50">
					{#each prod.components as comp (comp.itemId)}
						{@const compTaken = getCompTakenFromDisplay(comp, useDisplayStock)}
						{@const compMinKitchen = getCompMinKitchenQty(comp, useDisplayStock)}
						{@const compActual = getCompProducedQty(
							prod.salesProductId,
							comp,
							useDisplayStock,
							customProducedByComponent
						)}
						{@const compExtra = Number((compActual - compMinKitchen).toFixed(2))}
						{@const unitLbl = formatUnit(comp.baseUnit)}
						<div class="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-1 last:pb-0.5">
							<div class="min-w-0 flex-1 space-y-0.5">
								<div class="flex flex-wrap items-center gap-1.5">
									<span class="font-semibold text-xs text-foreground truncate">
										{comp.itemName}
									</span>
									{#if comp.isImmediate}
										<span class="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-secondary/35 bg-secondary/15 px-1.5 py-0.2 text-[9px] font-bold text-secondary">
											<Sparkles class="size-2.5" />
											Al momento
										</span>
									{/if}
								</div>
								<div class="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-muted-foreground">
									<span>
										Req: <strong class="font-mono text-foreground">{formatQty(comp.requiredTotalQty)} {unitLbl}</strong>
									</span>
									{#if comp.isImmediate}
										<span class="text-secondary font-medium">Se prepara exacto</span>
									{:else if compTaken > 0}
										<span class="text-emerald-700 dark:text-emerald-400">
											Stock: <strong class="font-mono">{formatQty(compTaken)}/{formatQty(comp.requiredTotalQty)} {unitLbl}</strong>
										</span>
									{:else if comp.usableStock > 0}
										<span>
											Stock libre: <strong class="font-mono text-foreground">{formatQty(comp.usableStock)} {unitLbl}</strong>
										</span>
									{:else}
										<span>Sin stock disponible</span>
									{/if}
									{#if !comp.isImmediate && compExtra > 0}
										<span class="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
											+{formatQty(compExtra)} {unitLbl} a stock
										</span>
									{/if}
								</div>
							</div>

							{#if comp.replenishmentMode !== 'buy' && !comp.isImmediate}
								<div class="flex items-center gap-1.5 shrink-0">
									<span class="text-[10px] text-muted-foreground hidden sm:inline">Producir:</span>
									<div class="inline-flex items-center rounded-lg border border-border bg-background">
										<button
											type="button"
											onclick={() =>
												onSetCompProducedQty(
													prod.salesProductId,
													comp.itemId,
													compMinKitchen,
													compActual - 1
												)}
											disabled={compActual <= compMinKitchen}
											class="h-7 px-2 text-xs font-bold text-muted-foreground hover:text-foreground disabled:opacity-40 cursor-pointer"
											title="Restar 1"
										>
											-
										</button>
										<input
											type="number"
											min={compMinKitchen}
											step="any"
											value={compActual}
											oninput={(e) =>
												onSetCompProducedQty(
													prod.salesProductId,
													comp.itemId,
													compMinKitchen,
													Number((e.currentTarget as HTMLInputElement).value)
												)}
											class="h-7 w-12 border-x border-border bg-transparent text-center font-mono text-xs font-bold text-foreground focus:outline-none"
										/>
										<button
											type="button"
											onclick={() =>
												onSetCompProducedQty(
													prod.salesProductId,
													comp.itemId,
													compMinKitchen,
													compActual + 1
												)}
											class="h-7 px-2 text-xs font-bold text-muted-foreground hover:text-foreground cursor-pointer"
											title="Sumar 1 (el excedente va a stock)"
										>
											+
										</button>
									</div>
								</div>
							{:else if comp.isImmediate}
								<span class="font-mono text-[11px] font-semibold text-secondary shrink-0">
									{formatQty(comp.requiredTotalQty)} {unitLbl}
								</span>
							{:else}
								<span class="font-mono text-[11px] font-medium text-muted-foreground shrink-0">
									{compMinKitchen === 0 ? 'Cubierto' : `${formatQty(compMinKitchen)} ${unitLbl}`}
								</span>
							{/if}
						</div>
					{/each}
				</div>
			{/if}
		</div>
	{:else}
		<!-- Resumen compacto de qué ocurre con este producto simple -->
		<div class="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/25 px-3 py-2 text-[11px]">
			<p class="text-foreground">
				{#if takenFromDisplay >= prod.totalQty && actualQty === 0}
					<span class="text-emerald-700 dark:text-emerald-400 font-medium">✓ Cubierto 100% con stock ({formatQty(takenFromDisplay)} u.)</span>
				{:else}
					{#if takenFromDisplay > 0}
						<span>Stock: <strong class="font-mono">{formatQty(takenFromDisplay)} u.</strong> · </span>
					{/if}
					{#if prod.isImmediate}
						<span>Producir al momento: <strong class="font-mono">{formatQty(actualQty)} u.</strong> (sin stock)</span>
					{:else if actualQty > 0}
						<span>Producir: <strong class="font-mono">{formatQty(actualQty)} u.</strong>{#if extraQty > 0} (<strong class="font-mono text-emerald-600 dark:text-emerald-400">+{formatQty(extraQty)} a stock</strong>){/if}</span>
					{/if}
				{/if}
			</p>

			<!-- Botón opcional para redondear a tandas completas de receta -->
			{#if prod.itemId && !prod.isImmediate && prod.recipeStep > 1 && suggestedBatchQty > minKitchenQty}
				{#if actualQty !== suggestedBatchQty}
					<button
						type="button"
						onclick={() => onSetProducedQty(prod.salesProductId, minKitchenQty, suggestedBatchQty)}
						class="rounded-md border border-primary/30 bg-primary/10 px-2 py-1 font-medium text-[11px] text-primary hover:bg-primary/15 transition-colors cursor-pointer shrink-0"
					>
						Redondear a {batchesCount} {batchesCount === 1 ? 'tanda' : 'tandas'} ({formatQty(suggestedBatchQty)} u.)
					</button>
				{:else}
					<button
						type="button"
						onclick={() => onSetProducedQty(prod.salesProductId, minKitchenQty, minKitchenQty)}
						class="rounded-md border border-border bg-background px-2 py-1 font-medium text-[11px] text-muted-foreground hover:text-foreground transition-colors cursor-pointer shrink-0"
					>
						Producir solo lo justo ({formatQty(minKitchenQty)} u.)
					</button>
				{/if}
			{/if}
		</div>
	{/if}
</div>
