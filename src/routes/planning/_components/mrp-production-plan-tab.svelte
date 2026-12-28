<script lang="ts">
	import { formatUnit } from '#lib/features/items/domain/item.entity';
	import type {
		MrpPhantomRow,
		MrpProductionRow
	} from '#lib/features/production/domain/mrp-engine';
	import { ActionMenu, type ActionMenuItem } from '#lib/components/ui/action-menu';
	import { Badge } from '#lib/components/ui/badge';
	import { Button } from '#lib/components/ui/button';
	import { Card, CardContent } from '#lib/components/ui/card';
	import { Input } from '#lib/components/ui/input';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import ChevronUp from '@lucide/svelte/icons/chevron-up';
	import Factory from '@lucide/svelte/icons/factory';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import ShoppingCart from '@lucide/svelte/icons/shopping-cart';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import { formatNum } from './mrp-format';

	interface Props {
		productionRows: MrpProductionRow[];
		phantomRows: MrpPhantomRow[];
		onSetQtyOverride: (itemId: string, qty: number | null) => void;
		onToggleModeOverride: (itemId: string, nextMode: 'buy' | 'make') => void;
		onClearOverride: (itemId: string) => void;
	}

	let {
		productionRows,
		phantomRows,
		onSetQtyOverride,
		onToggleModeOverride,
		onClearOverride
	}: Props = $props();

	let phantomsExpanded = $state(false);
</script>

<Card class="border-0 bg-transparent shadow-none lg:border lg:bg-card lg:shadow-xs">
	<CardContent class="p-0 lg:p-6 lg:pt-5 space-y-4">
		{#if productionRows.length === 0}
			<div class="rounded-2xl lg:rounded-xl border border-dashed border-border bg-card lg:bg-transparent p-10 text-center">
				<Factory class="mx-auto size-9 text-muted-foreground/50" />
				<p class="mt-2.5 text-sm font-semibold text-foreground">
					Sin necesidades de producción
				</p>
				<p class="mt-1 text-xs text-muted-foreground">
					Cargá cantidades en el forecast o ampliá la fecha objetivo para ver sugerencias.
				</p>
			</div>
		{:else}
			<!-- Mobile cards -->
			<div class="space-y-3 lg:hidden">
				{#each productionRows as row (row.itemId)}
					{@const unit = formatUnit(row.baseUnit)}
					{@const hasBatchToggle = Math.abs(row.suggestedQuantity - row.rawShortage) > 0.001}
					{@const isExactMode = Math.abs(row.plannedQuantity - row.rawShortage) < 0.001}
					{@const rowMenuItems: ActionMenuItem[] = [
						...(hasBatchToggle
							? [
									{
										label: isExactMode ? 'Usar tanda sugerida' : 'Usar faltante exacto',
										onclick: () =>
											onSetQtyOverride(
												row.itemId,
												isExactMode ? row.suggestedQuantity : row.rawShortage
											)
									}
								]
							: []),
						...(row.canToggleMode
							? [
									{
										label: 'Cambiar a comprar',
										icon: ShoppingCart,
										onclick: () => onToggleModeOverride(row.itemId, 'buy')
									}
								]
							: []),
						...(row.hasOverride || row.isOverriddenMode
							? [
									{
										label: 'Restablecer sugerido',
										icon: RotateCcw,
										separatorBefore: true,
										onclick: () => onClearOverride(row.itemId)
									}
								]
							: [])
					]}
					<div class="rounded-2xl border border-border bg-card p-4 shadow-2xs space-y-3">
						<div class="flex items-start justify-between gap-2">
							<div class="min-w-0">
								<p class="font-bold text-base truncate">{row.name}</p>
								{#if row.onlyJitDemand || row.missingRecipeWarning}
									<p class="text-xs font-mono text-muted-foreground">
										{#if row.onlyJitDemand}
											<span class="text-primary font-semibold">JIT</span>
										{/if}
										{#if row.missingRecipeWarning}
											<span class="text-amber-600 font-semibold">{row.onlyJitDemand ? ' · ' : ''}Sin receta</span>
										{/if}
									</p>
								{/if}
							</div>
							<Badge variant="outline" class="font-mono text-xs shrink-0">
								Faltan {formatNum(row.rawShortage)} {unit}
							</Badge>
						</div>
						<div class="grid grid-cols-3 gap-2 text-xs text-muted-foreground font-mono">
							<span>Dem: {formatNum(row.grossDemand)}</span>
							<span>Stock: {formatNum(row.usableStock)}</span>
							<span>Curso: {formatNum(row.inProgress)}</span>
						</div>
						<div class="flex items-center justify-between gap-2 pt-2.5 border-t border-border/60">
							<div class="flex items-center gap-2">
								<span class="text-xs font-medium text-muted-foreground">Plan:</span>
								<Input
									type="number"
									step="any"
									min="0"
									value={row.plannedQuantity}
									oninput={(e) => {
										const v = Number((e.currentTarget as HTMLInputElement).value);
										onSetQtyOverride(row.itemId, Number.isFinite(v) && v >= 0 ? v : 0);
									}}
									class="h-10 w-24 text-right font-mono text-base font-bold {row.hasOverride ? 'border-primary ring-1 ring-primary/30' : ''}"
								/>
								<span class="font-mono text-xs text-muted-foreground">{unit}</span>
							</div>
							{#if rowMenuItems.length > 0}
								<ActionMenu items={rowMenuItems} />
							{/if}
						</div>
					</div>
				{/each}
			</div>

			<!-- Desktop table -->
			<div class="hidden lg:block overflow-x-auto rounded-xl border border-border">
				<table class="w-full text-left text-xs">
					<thead class="border-b border-border bg-muted/50 uppercase tracking-wider text-muted-foreground">
						<tr>
							<th class="py-2.5 px-3">Artículo</th>
							<th class="py-2.5 px-3 text-right" title="Demanda total (forecast + encargos + sub-recetas)">Demanda</th>
							<th class="py-2.5 px-3 text-right" title="Stock mínimo aplicado; es 0 si toda la demanda viene de productos JIT">Mín. ef.</th>
							<th class="py-2.5 px-3 text-right" title="Stock disponible descontando reservas de órdenes de producción abiertas">Stock útil</th>
							<th class="py-2.5 px-3 text-right" title="Cantidad ya planificada o en curso en órdenes abiertas">En curso</th>
							<th class="py-2.5 px-3 text-right" title="Faltante matemático exacto antes de redondear a tandas">Faltante exacto</th>
							<th class="py-2.5 px-3 text-right" title="Cantidad sugerida aplicando la regla de loteo del artículo">Sugerido</th>
							<th class="py-2.5 px-3 text-right" title="Cantidad final que se enviará a producir al confirmar">A planificar</th>
							<th class="py-2.5 px-3 text-right">Atajos</th>
						</tr>
					</thead>
					<tbody class="divide-y divide-border/60">
						{#each productionRows as row (row.itemId)}
							{@const unit = formatUnit(row.baseUnit)}
							<tr>
								<td class="py-2.5 px-3">
									<p class="font-semibold text-foreground">{row.name}</p>
									<p class="text-[10px] text-muted-foreground font-mono">
										{row.code} · N{row.bomDepth}
										{#if row.missingRecipeWarning}
											<span class="text-amber-600 font-semibold">· Sin receta</span>
										{/if}
									</p>
								</td>
								<td class="py-2.5 px-3 text-right font-mono">{formatNum(row.grossDemand)} {unit}</td>
								<td class="py-2.5 px-3 text-right font-mono">
									{#if row.onlyJitDemand}
										<Badge variant="outline" class="text-[10px] py-0 px-1.5">JIT</Badge>
									{:else}
										{formatNum(row.effectiveMinStock)} {unit}
									{/if}
								</td>
								<td class="py-2.5 px-3 text-right font-mono">
									<p>{formatNum(row.usableStock)} {unit}</p>
									{#if row.reservedForOpenOrders > 0}
										<p class="text-[10px] text-amber-600 dark:text-amber-400">
											Res: {formatNum(row.reservedForOpenOrders)}
										</p>
									{/if}
								</td>
								<td class="py-2.5 px-3 text-right font-mono">{formatNum(row.inProgress)} {unit}</td>
								<td class="py-2.5 px-3 text-right font-mono font-semibold text-amber-700 dark:text-amber-400">
									{formatNum(row.rawShortage)} {unit}
								</td>
								<td class="py-2.5 px-3 text-right font-mono">{formatNum(row.suggestedQuantity)} {unit}</td>
								<td class="py-2.5 px-3 text-right">
									<Input
										type="number"
										step="any"
										min="0"
										value={row.plannedQuantity}
										oninput={(e) => {
											const v = Number((e.currentTarget as HTMLInputElement).value);
											onSetQtyOverride(row.itemId, Number.isFinite(v) && v >= 0 ? v : 0);
										}}
										class="ml-auto h-8 w-24 text-right font-mono text-xs font-bold {row.hasOverride ? 'border-primary ring-1 ring-primary/30' : ''}"
									/>
								</td>
								<td class="py-2.5 px-3 text-right whitespace-nowrap space-x-1">
									{#if Math.abs(row.suggestedQuantity - row.rawShortage) > 0.001}
										<Button
											type="button"
											variant="outline"
											size="sm"
											class="h-7 px-2 text-[10px] cursor-pointer"
											onclick={() =>
												onSetQtyOverride(
													row.itemId,
													Math.abs(row.plannedQuantity - row.rawShortage) < 0.001
														? row.suggestedQuantity
														: row.rawShortage
												)}
										>
											{Math.abs(row.plannedQuantity - row.rawShortage) < 0.001 ? 'Tanda' : 'Exacto'}
										</Button>
									{/if}
									{#if row.canToggleMode}
										<Button
											type="button"
											variant="secondary"
											size="sm"
											class="h-7 px-2 text-[10px] cursor-pointer"
											onclick={() => onToggleModeOverride(row.itemId, 'buy')}
										>
											→ Comprar
										</Button>
									{/if}
									{#if row.hasOverride || row.isOverriddenMode}
										<Button
											type="button"
											variant="ghost"
											size="sm"
											class="h-7 px-1.5 text-[10px] cursor-pointer"
											onclick={() => onClearOverride(row.itemId)}
										>
											↺
										</Button>
									{/if}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
			<p class="text-[11px] text-muted-foreground">
				<strong>Faltante exacto</strong> es lo que falta antes de redondear; <strong>Sugerido</strong> aplica la regla de loteo del artículo. Usá <strong>Exacto ↔ Tanda</strong> para alternar rápido en cada fila.
			</p>
		{/if}

		{#if phantomRows.length > 0}
			<div class="rounded-xl border border-dashed border-border bg-muted/20 p-3">
				<button
					type="button"
					onclick={() => (phantomsExpanded = !phantomsExpanded)}
					class="flex w-full items-center justify-between text-xs font-semibold text-muted-foreground cursor-pointer"
				>
					<span class="inline-flex items-center gap-1.5">
						<Sparkles class="size-3.5" />
						Sub-recetas al vuelo propagadas ({phantomRows.length})
					</span>
					{#if phantomsExpanded}
						<ChevronUp class="size-3.5" />
					{:else}
						<ChevronDown class="size-3.5" />
					{/if}
				</button>
				<p class="mt-1 text-[10px] text-muted-foreground">
					No generan orden propia: sus ingredientes ya se sumaron arriba.
				</p>
				{#if phantomsExpanded}
					<ul class="mt-2 space-y-1 text-[11px] font-mono text-muted-foreground">
						{#each phantomRows as p (p.itemId)}
							<li class="flex justify-between">
								<span>{p.name} ({p.code})</span>
								<span>{formatNum(p.propagatedQuantity)} {formatUnit(p.baseUnit)}</span>
							</li>
						{/each}
					</ul>
				{/if}
			</div>
		{/if}
	</CardContent>
</Card>
