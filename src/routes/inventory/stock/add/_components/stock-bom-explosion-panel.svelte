<script lang="ts">
	import { isImmediateShelfLife } from '#lib/features/items/domain/item.entity';
	import type { simulateMultiLevelProduction } from '#lib/features/recipes/domain/recipe.entity';
	import Layers from '@lucide/svelte/icons/layers';
	import Package from '@lucide/svelte/icons/package';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import { formatQuantity } from '../../../_components/utils';

	let {
		simulation,
		inputQtyNum,
		hasAnyDeficit,
		deficitCount
	}: {
		simulation: ReturnType<typeof simulateMultiLevelProduction>;
		inputQtyNum: number;
		hasAnyDeficit: boolean;
		deficitCount: number;
	} = $props();
</script>

<div class="space-y-3 rounded-xl border border-border bg-card p-3.5 shadow-2xs">
	<div class="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2">
		<div class="flex items-center gap-2">
			<Layers class="size-4 text-secondary" />
			<h3 class="text-xs font-bold uppercase tracking-wider text-muted-foreground">
				Consumo de Componentes
			</h3>
		</div>
		{#if inputQtyNum > 0 && hasAnyDeficit}
			<span class="inline-flex items-center gap-1 font-mono text-xs font-bold text-destructive">
				<TriangleAlert class="size-3.5" />
				<span>{deficitCount} {deficitCount === 1 ? 'faltante bloqueante' : 'faltantes bloqueantes'}</span>
			</span>
		{/if}
	</div>

	<div class="space-y-3 sm:max-h-72 sm:overflow-y-auto sm:pr-1">
		<!-- 1. Sub-elaborados intermedios -->
		{#if simulation.subAssemblies.length > 0}
			<div class="space-y-1.5">
				<span class="text-[10px] font-bold uppercase tracking-wider text-secondary block">
					Sub-elaborados intermedios ({simulation.subAssemblies.length})
				</span>
				{#each simulation.subAssemblies as sub (sub.item.id)}
					<div
						class="rounded-lg border px-3 py-2 transition-colors {sub.missingRecipeError
							? 'border-destructive/40 bg-destructive/5'
							: sub.autoProducedQty > 0
								? 'border-secondary/30 bg-secondary/5'
								: 'border-border/50 bg-muted/10'}"
					>
						<div class="flex flex-wrap items-center justify-between gap-2 text-xs">
							<div class="flex items-center gap-2 min-w-0">
								<span
									class="size-2 shrink-0 rounded-full {sub.missingRecipeError
										? 'bg-destructive animate-pulse'
										: sub.autoProducedQty > 0
											? 'bg-secondary'
											: 'bg-emerald-500'}"
								></span>
								<span class="font-mono text-[10px] font-bold text-muted-foreground">
									{sub.item.code}
								</span>
								<span class="font-semibold text-foreground truncate max-w-[140px] sm:max-w-[200px]" title={sub.item.name}>
									{sub.item.name}
								</span>
								<span class="rounded border border-secondary/30 bg-secondary/15 px-1.5 py-0.2 font-mono text-[9px] font-semibold text-secondary">
									{sub.isDivisible ? 'ELB · Divisible' : `ELB · Tanda ${sub.item.yieldQuantity} ${sub.item.baseUnit === 'unit' ? 'un' : sub.item.baseUnit}`}
								</span>
							</div>

							<div class="flex flex-wrap items-center gap-2 font-mono text-xs shrink-0">
								<span class="text-muted-foreground">
									Req: <strong class="text-foreground">{formatQuantity(sub.requiredQty)} {sub.item.baseUnit}</strong>
								</span>

								{#if sub.usedFromStockQty > 0}
									<span class="rounded bg-muted px-1.5 py-0.5 text-[10px] text-foreground">
										Usa stock: -{formatQuantity(sub.usedFromStockQty)}
									</span>
								{/if}

								{#if sub.autoProducedQty > 0}
									<span class="inline-flex items-center gap-1 rounded bg-secondary/15 px-1.5 py-0.5 text-[10px] font-bold text-secondary">
										<Sparkles class="size-3" />
										Auto-fabrica +{formatQuantity(sub.autoProducedQty)} {sub.item.baseUnit}
										{#if !sub.isDivisible && sub.item.yieldQuantity > 1}
											({sub.batchesAutoProduced}x)
										{/if}
									</span>
								{/if}

								{#if sub.surplusToStockQty > 0}
									<span class="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-400">
										+{formatQuantity(sub.surplusToStockQty)} {sub.item.baseUnit} sobrante a stock
									</span>
								{/if}

								{#if isImmediateShelfLife(sub.item)}
									<span class="inline-flex items-center gap-1 rounded border border-secondary/35 bg-secondary/10 px-1.5 py-0.5 text-[10px] font-semibold text-secondary">
										<Sparkles class="size-2.5" />
										Uso inmediato
									</span>
								{:else}
									<span class="text-muted-foreground">
										| Stock: {formatQuantity(sub.item.currentStock)} → <strong class="text-foreground">{formatQuantity(sub.projectedFinalStock)}</strong> {sub.item.baseUnit}
									</span>
								{/if}
							</div>
						</div>
					</div>
				{/each}
			</div>
		{/if}

		<!-- 2. Materias Primas / Insumos Base consolidados -->
		{#if simulation.rawMaterials.length > 0}
			<div class="space-y-1.5">
				<span class="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
					Insumos / Materias Primas a descontar ({simulation.rawMaterials.length})
				</span>
				{#each simulation.rawMaterials as raw (raw.item.id)}
					{@const remainingPct = raw.availableStock > 0
						? Math.max(0, Math.min(100, Math.round((raw.projectedFinalStock / raw.availableStock) * 100)))
						: 0}
					<div
						class="rounded-lg border px-3 py-2 transition-colors {raw.isShortage
							? 'border-destructive/40 bg-destructive/5'
							: raw.isLowStock
								? 'border-amber-500/30 bg-amber-500/5'
								: 'border-border/50 bg-muted/10'}"
					>
						<div class="flex flex-wrap items-center justify-between gap-2 text-xs">
							<div class="flex items-center gap-2 min-w-0">
								<span
									class="size-2 shrink-0 rounded-full {raw.isShortage
										? 'bg-destructive animate-pulse'
										: raw.isLowStock
											? 'bg-amber-500'
											: 'bg-emerald-500'}"
								></span>
								<span class="font-mono text-[10px] font-bold text-muted-foreground">
									{raw.item.code}
								</span>
								<span class="font-semibold text-foreground truncate max-w-[140px] sm:max-w-[200px]" title={raw.item.name}>
									{raw.item.name}
								</span>
								<span class="rounded border border-tertiary/40 bg-tertiary/20 px-1.5 py-0.2 font-mono text-[9px] font-semibold text-yellow-900 dark:text-yellow-300">
									INS
								</span>
							</div>

							<div class="flex items-center gap-3 font-mono text-xs shrink-0">
								<span class="font-bold text-destructive dark:text-red-400">
									-{formatQuantity(raw.requiredQty)} {raw.item.baseUnit}
								</span>
								<span class="text-muted-foreground/30">|</span>
								<div class="flex items-center gap-1.5">
									<Package class="size-3.5 text-muted-foreground shrink-0" />
									{#if raw.isShortage}
										<span class="font-bold text-destructive">
											Disp: {formatQuantity(raw.availableStock)} · Faltan {formatQuantity(raw.shortageQty)} {raw.item.baseUnit}
										</span>
									{:else}
										<span class="text-foreground">
											{formatQuantity(raw.availableStock)} → <strong class="font-bold">{formatQuantity(raw.projectedFinalStock)}</strong> {raw.item.baseUnit}
										</span>
									{/if}
								</div>
							</div>
						</div>

						<div class="mt-1.5 flex items-center gap-2">
							<div class="h-1.5 w-full overflow-hidden rounded-full bg-muted/50">
								<div
									class="h-full rounded-full transition-all duration-300 {raw.isShortage
										? 'bg-destructive'
										: raw.isLowStock
											? 'bg-amber-500'
											: 'bg-emerald-500'}"
									style="width: {inputQtyNum > 0 ? remainingPct : 100}%"
								></div>
							</div>
							<span class="w-7 text-right font-mono text-[9px] text-muted-foreground shrink-0">
								{inputQtyNum > 0 ? `${remainingPct}%` : '100%'}
							</span>
						</div>
					</div>
				{/each}
			</div>
		{/if}
	</div>

	<!-- Bloqueo si faltan insumos o sub-recetas -->
	{#if hasAnyDeficit && simulation.blockingErrors.length > 0}
		<div class="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
			<TriangleAlert class="size-4 shrink-0 mt-0.5" />
			<div class="space-y-1">
				<p class="font-bold">Producción bloqueada por falta de stock de insumos:</p>
				<ul class="list-disc pl-4 space-y-0.5">
					{#each simulation.blockingErrors as err}
						<li>{err}</li>
					{/each}
				</ul>
			</div>
		</div>
	{/if}
</div>
