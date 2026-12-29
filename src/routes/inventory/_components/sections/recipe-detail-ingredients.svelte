<script lang="ts">
	import type { Item } from '#lib/features/items/domain/item.entity';
	import type { RecipeTreeNode } from '#lib/features/recipes/domain/recipe.entity';
	import ReplenishmentModeBadge from '#lib/features/items/ui/replenishment-mode-badge.svelte';
	import RecipeTreeRow from '#lib/features/recipes/ui/recipe-tree-row.svelte';
	import TablePagination from '#lib/components/ui/pagination/table-pagination.svelte';
	import { ActionMenu } from '#lib/components/ui/action-menu';
	import { Button } from '#lib/components/ui/button';
	import ChefHat from '@lucide/svelte/icons/chef-hat';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import CornerDownRight from '@lucide/svelte/icons/corner-down-right';
	import Flame from '@lucide/svelte/icons/flame';
	import Layers from '@lucide/svelte/icons/layers';
	import Plus from '@lucide/svelte/icons/plus';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import { formatCurrency } from '../utils';

	interface Props {
		businessId: string;
		selectedRoot: Item;
		nodes: RecipeTreeNode[];
		estimatedTotalCost: number;
		ingredientTotalCost?: number;
		operationalTotalCost: number;
		canAddIngredient: boolean;
		recipeTablePage: number;
		recipeTablePageSize: number;
		onSelectCatalogItem: (itemId: string) => void;
		onAddLine: () => void;
	}

	let {
		businessId,
		selectedRoot,
		nodes,
		estimatedTotalCost,
		ingredientTotalCost,
		operationalTotalCost,
		canAddIngredient,
		recipeTablePage = $bindable(),
		recipeTablePageSize = $bindable(),
		onSelectCatalogItem,
		onAddLine
	}: Props = $props();

	let expandedMobileNodes = $state<Record<string, boolean>>({});

	function toggleMobileNode(key: string) {
		expandedMobileNodes = {
			...expandedMobileNodes,
			[key]: !expandedMobileNodes[key]
		};
	}

	const paginatedRecipeNodes = $derived(
		nodes.slice((recipeTablePage - 1) * recipeTablePageSize, recipeTablePage * recipeTablePageSize)
	);
</script>

{#if nodes.length > 0}
	<div class="space-y-4">
		<!-- VISTA MOBILE (< md): Tarjetas de ingredientes apiladas sin scroll horizontal -->
		{#snippet renderMobileNode(current: RecipeTreeNode, direct: boolean)}
			{@const nodeKey = `${current.lineId}-${current.depth}`}
			{@const isExpanded = Boolean(expandedMobileNodes[nodeKey])}
			{@const hasSub = current.children.length > 0 || current.component.replenishmentMode === 'make'}
			<div
				class="rounded-xl border p-3 space-y-2 transition-colors {current.depth > 0
					? 'ml-3 border-border/60 bg-muted/20'
					: 'border-border bg-card shadow-2xs'}"
			>
				<div class="flex items-start justify-between gap-2">
					<div class="min-w-0 flex-1 space-y-1">
						<div class="flex flex-wrap items-center gap-1.5">
							{#if current.depth > 0}
								<CornerDownRight class="size-3.5 shrink-0 text-muted-foreground" />
							{/if}
							<span class="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] font-semibold text-muted-foreground">
								{current.component.code}
							</span>
							<ReplenishmentModeBadge mode={current.component.replenishmentMode} short={true} />
						</div>
						<p class="font-bold text-sm text-foreground leading-snug">
							{current.component.name}
						</p>
						{#if current.notes}
							<p class="text-[11px] text-muted-foreground">Nota: {current.notes}</p>
						{/if}
					</div>

					<div class="text-right shrink-0">
						<p class="font-mono text-sm font-bold text-foreground">
							{current.quantity}
							<span class="text-xs font-normal text-muted-foreground">
								{current.unit === 'unit' ? 'un' : current.unit}
							</span>
						</p>
						<p class="font-mono text-xs font-semibold {current.depth > 0 ? 'text-muted-foreground' : 'text-primary'}">
							{formatCurrency(current.estimatedLineCost)}
						</p>
					</div>
				</div>

				<div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border/50 text-[11px]">
					<div class="flex flex-wrap items-center gap-1.5 text-muted-foreground font-mono">
						<span>
							Ref: {formatCurrency(current.componentUnitCost)}/{current.component.baseUnit === 'unit' ? 'un' : current.component.baseUnit}
						</span>
						{#if current.component.replenishmentMode !== 'buy' && (current.component.prepTimeMinutes ?? 0) > 0}
							<span class="inline-flex items-center gap-0.5 rounded-full bg-secondary/10 px-1.5 py-0.5 text-[10px] font-semibold text-secondary">
								<ChefHat class="size-2.5" />
								{current.component.prepTimeMinutes}m
							</span>
						{/if}
						{#if current.component.replenishmentMode !== 'buy' && (current.component.passiveTimeMinutes ?? 0) > 0}
							<span class="inline-flex items-center gap-0.5 rounded-full bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
								<Flame class="size-2.5" />
								{current.component.passiveTimeMinutes}m
							</span>
						{/if}
					</div>

					<div class="flex items-center gap-1 shrink-0">
						{#if hasSub}
							<Button
								type="button"
								variant="ghost"
								size="sm"
								class="h-8 gap-1 px-2 text-secondary hover:bg-secondary/10 font-mono text-xs cursor-pointer"
								onclick={() => toggleMobileNode(nodeKey)}
							>
								<Layers class="size-3.5" />
								<span>{current.children.length}</span>
								<ChevronDown class="size-3.5 transition-transform {isExpanded ? 'rotate-180' : ''}" />
							</Button>
						{/if}
						{#if direct}
							<ActionMenu
								items={[
									{
										label: 'Quitar ingrediente',
										icon: Trash2,
										variant: 'destructive',
										holdToConfirm: true,
										form: {
											action: '?/removeRecipeLine',
											fields: { businessId, lineId: current.lineId }
										}
									}
								]}
							/>
						{:else}
							<span class="text-[10px] text-muted-foreground">Nivel {current.depth + 1}</span>
						{/if}
					</div>
				</div>
			</div>

			{#if isExpanded}
				<div class="space-y-2">
					{#each current.children as childNode (childNode.lineId + '-' + childNode.depth)}
						{@render renderMobileNode(childNode, false)}
					{/each}
				</div>
			{/if}
		{/snippet}

		<div class="md:hidden space-y-2.5">
			{#each paginatedRecipeNodes as node (node.lineId)}
				{@render renderMobileNode(node, true)}
			{/each}

			<!-- Resumen de Totales en Mobile -->
			<div class="rounded-xl border border-border bg-muted/25 p-3.5 space-y-1.5 text-xs">
				{#if operationalTotalCost && operationalTotalCost > 0}
					<div class="flex items-center justify-between text-muted-foreground">
						<span>Insumos directos</span>
						<span class="font-mono font-semibold">{formatCurrency(ingredientTotalCost ?? 0)}</span>
					</div>
					<div class="flex items-center justify-between text-muted-foreground">
						<span>Costos operativos (MO y horno)</span>
						<span class="font-mono font-semibold text-primary">+ {formatCurrency(operationalTotalCost)}</span>
					</div>
				{/if}
				<div class="flex items-center justify-between pt-1.5 border-t border-border/60 text-sm font-bold text-foreground">
					<span>Total tanda ({selectedRoot.yieldQuantity} {selectedRoot.baseUnit === 'unit' ? 'un' : selectedRoot.baseUnit})</span>
					<span class="font-mono text-base">{formatCurrency(estimatedTotalCost)}</span>
				</div>
			</div>
		</div>

		<!-- VISTA DESKTOP (md+): Tabla jerárquica completa -->
		<div class="hidden md:block overflow-x-auto rounded-xl border border-border">
			<table class="w-full text-left text-sm">
				<thead class="border-b border-border bg-muted/50 text-xs uppercase tracking-wider text-muted-foreground">
					<tr>
						<th class="py-3.5 pr-4 pl-5 font-semibold">Ingrediente / Sub-receta</th>
						<th class="px-4 py-3.5 font-semibold">Tipo</th>
						<th class="px-4 py-3.5 text-right font-semibold">Cantidad</th>
						<th class="px-4 py-3.5 text-right font-semibold">Costo Unit. Ref.</th>
						<th class="px-4 py-3.5 text-right font-semibold">Subtotal Est.</th>
						<th class="px-4 py-3.5 text-center font-semibold">Tiempo</th>
						<th class="py-3.5 pr-5 pl-3 text-right font-semibold">Acción</th>
					</tr>
				</thead>
				<tbody>
					{#each paginatedRecipeNodes as node (node.lineId)}
						<RecipeTreeRow
							{node}
							{businessId}
							isDirectChild={true}
							onSelectItem={onSelectCatalogItem}
						/>
					{/each}
				</tbody>
				<tfoot class="border-t-2 border-border bg-muted/30 font-medium">
					{#if operationalTotalCost && operationalTotalCost > 0}
						<tr class="text-xs text-muted-foreground border-b border-border/50">
							<td colspan="4" class="py-2.5 pr-4 pl-5 text-right">
								Subtotal Insumos Directos:
							</td>
							<td class="px-4 py-2.5 text-right font-mono font-semibold">
								{formatCurrency(ingredientTotalCost ?? 0)}
							</td>
							<td colspan="2"></td>
						</tr>
						<tr class="text-xs text-muted-foreground border-b border-border/50">
							<td colspan="4" class="py-2.5 pr-4 pl-5 text-right">
								Subtotal Costos Operativos (Mano de Obra y Horno):
							</td>
							<td class="px-4 py-2.5 text-right font-mono font-semibold text-primary">
								+ {formatCurrency(operationalTotalCost)}
							</td>
							<td colspan="2"></td>
						</tr>
					{/if}
					<tr>
						<td colspan="4" class="py-4 pr-4 pl-5 text-right text-sm">
							Costo Total Estimado de la Receta (para {selectedRoot.yieldQuantity} {selectedRoot.baseUnit}):
						</td>
						<td class="px-4 py-4 text-right font-mono text-base font-bold text-foreground">
							{formatCurrency(estimatedTotalCost)}
						</td>
						<td colspan="2"></td>
					</tr>
				</tfoot>
			</table>
		</div>

		<TablePagination
			bind:currentPage={recipeTablePage}
			bind:pageSize={recipeTablePageSize}
			pageSizeOptions={[5, 8, 15, 30]}
			totalItems={nodes.length}
			itemLabel="ingredientes directos"
		/>
	</div>
{:else}
	<div class="rounded-xl border border-dashed border-border p-8 text-center">
		<Layers class="mx-auto size-8 text-muted-foreground/60" />
		<p class="mt-2.5 text-base font-semibold text-foreground">
			Sin ingredientes en la receta
		</p>
		<p class="mx-auto mt-1 max-w-sm text-xs text-muted-foreground">
			Agrega materias primas u otras elaboraciones para costear y descontar existencias automáticamente.
		</p>
		{#if canAddIngredient}
			<Button
				class="mt-4 gap-1.5"
				variant="secondary"
				size="sm"
				onclick={onAddLine}
			>
				<Plus class="size-4" />
				<span>Agregar Ingrediente</span>
			</Button>
		{/if}
	</div>
{/if}
