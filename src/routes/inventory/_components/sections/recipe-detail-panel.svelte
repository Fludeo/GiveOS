<script lang="ts">
	import {
		LOT_SIZING_MODE_LABELS,
		formatShelfLifeLabel,
		getLotSizingMode,
		getShelfLifePolicy,
		getShelfLifeValue,
		isPhantomItem,
		type Item
	} from '#lib/features/items/domain/item.entity';
	import type { RecipeTreeNode } from '#lib/features/recipes/domain/recipe.entity';
	import { Badge } from '#lib/components/ui/badge';
	import { Button } from '#lib/components/ui/button';
	import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '#lib/components/ui/card';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import Clock from '@lucide/svelte/icons/clock';
	import GraphHub from '@lucide/svelte/icons/graph-hub';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Plus from '@lucide/svelte/icons/plus';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import Timer from '@lucide/svelte/icons/timer';
	import RecipeDetailKpis from './recipe-detail-kpis.svelte';
	import RecipeDetailIngredients from './recipe-detail-ingredients.svelte';

	interface SelectedRecipeTree {
		rootItem: Item;
		nodes: RecipeTreeNode[];
		estimatedTotalCost: number;
		estimatedUnitCost: number;
		ingredientTotalCost?: number;
		operationalTotalCost: number;
		activeMinutes: number;
		passiveMinutes: number;
	}

	interface Props {
		visibleOnMobile: boolean;
		businessId: string;
		catalogCount: number;
		selectedRoot: Item | null;
		selectedTree: SelectedRecipeTree | null;
		canAddIngredient: boolean;
		recipeTablePage: number;
		recipeTablePageSize: number;
		onBackToCatalog: () => void;
		onSelectCatalogItem: (itemId: string) => void;
		onEditItem: () => void;
		onEditCosts?: () => void;
		onAddLine: () => void;
	}

	let {
		visibleOnMobile,
		businessId,
		catalogCount,
		selectedRoot,
		selectedTree,
		canAddIngredient,
		recipeTablePage = $bindable(),
		recipeTablePageSize = $bindable(),
		onBackToCatalog,
		onSelectCatalogItem,
		onEditItem,
		onEditCosts,
		onAddLine
	}: Props = $props();
</script>

<!-- COLUMNA DERECHA: RECETA Y DETALLES DE LA ELABORACIÓN SELECCIONADA (Paso 2 en Mobile) -->
<div class="lg:col-span-9 space-y-4 {visibleOnMobile ? 'block' : 'hidden lg:block'}">
	<!-- Barra de retorno al catálogo en mobile (< lg) -->
	<div class="flex items-center justify-between gap-2 lg:hidden">
		<Button
			type="button"
			variant="outline"
			size="sm"
			class="gap-1.5 shadow-2xs"
			onclick={onBackToCatalog}
		>
			<ArrowLeft class="size-4" />
			<span>Cambiar receta ({catalogCount})</span>
		</Button>
		{#if selectedRoot}
			<span class="text-xs font-mono font-semibold text-muted-foreground truncate">
				{selectedRoot.code}
			</span>
		{/if}
	</div>

	{#if selectedTree && selectedRoot}
		{@const tree = selectedTree}
		{@const selectedShelfPolicy = getShelfLifePolicy(selectedRoot)}
		{@const selectedShelfValue = getShelfLifeValue(selectedRoot)}
		{@const paginatedRecipeNodes = tree.nodes.slice(
			(recipeTablePage - 1) * recipeTablePageSize,
			recipeTablePage * recipeTablePageSize
		)}

		<Card class="border-border shadow-xs">
			<CardHeader class="border-b border-border/60 p-4 sm:p-6 pb-4">
				<div class="flex items-start justify-between gap-3">
					<div class="space-y-1 min-w-0 flex-1">
						<div class="flex flex-wrap items-center gap-2">
							<CardTitle class="text-xl sm:text-2xl leading-tight font-bold">{selectedRoot.name}</CardTitle>
							<span class="rounded-md bg-muted px-2 py-0.5 font-mono text-xs font-bold text-muted-foreground">
								{selectedRoot.code}
							</span>
							{#if selectedShelfPolicy === 'immediate'}
								<span class="inline-flex items-center gap-1 rounded-full border border-secondary/40 bg-secondary/15 px-2.5 py-0.5 text-[11px] font-bold text-secondary dark:text-secondary-foreground">
									<Sparkles class="size-3" />
									<span>{formatShelfLifeLabel(selectedShelfPolicy, selectedShelfValue)} (Sin stock)</span>
								</span>
							{:else if selectedShelfPolicy !== 'none'}
								<span class="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-bold text-amber-700 dark:text-amber-300">
									<Timer class="size-3" />
									<span>Vida útil: {formatShelfLifeLabel(selectedShelfPolicy, selectedShelfValue)}</span>
								</span>
							{/if}
						</div>
						{#if selectedRoot.notes}
							<CardDescription class="text-xs">{selectedRoot.notes}</CardDescription>
						{/if}
					</div>
					<Button
						variant="ghost"
						size="icon"
						class="size-8 shrink-0 rounded-lg text-muted-foreground hover:bg-secondary/15 hover:text-secondary cursor-pointer"
						onclick={onEditItem}
						title="Editar elaboración (ficha técnica, rendimiento y tiempo)"
					>
						<Pencil class="size-3.5" />
					</Button>
				</div>

				<RecipeDetailKpis
					{selectedRoot}
					activeMinutes={tree.activeMinutes}
					passiveMinutes={tree.passiveMinutes}
					estimatedUnitCost={tree.estimatedUnitCost}
					estimatedTotalCost={tree.estimatedTotalCost}
					ingredientTotalCost={tree.ingredientTotalCost}
					operationalTotalCost={tree.operationalTotalCost}
					{onEditCosts}
				/>
			</CardHeader>

			<CardContent class="space-y-6 p-4 sm:p-6">
				<div class="flex flex-wrap items-center justify-between gap-3">
					<div>
						<h4 class="text-base font-semibold text-foreground">
							Ingredientes y Sub-recetas
						</h4>
						<p class="text-xs text-muted-foreground flex flex-wrap items-center gap-1.5">
							<span>Fórmula para producir {selectedRoot.yieldQuantity} {selectedRoot.baseUnit} de "{selectedRoot.name}"</span>
							<Badge variant="outline" class="text-[10px] py-0 px-1.5">
								{LOT_SIZING_MODE_LABELS[getLotSizingMode(selectedRoot)]}
							</Badge>
							{#if isPhantomItem(selectedRoot)}
								<Badge variant="secondary" class="text-[10px] py-0 px-1.5">
									Al vuelo (Sin stock)
								</Badge>
							{/if}
						</p>
					</div>

					<div class="flex flex-wrap items-center gap-2">
						{#if onEditCosts}
							<Button
								type="button"
								size="sm"
								variant="outline"
								class="gap-1.5 font-semibold shadow-xs border-dashed text-xs"
								onclick={onEditCosts}
							>
								<Clock class="size-3.5 text-amber-500" />
								<span>Costos Operativos / Horno</span>
							</Button>
						{/if}

						<Button
							type="button"
							size="sm"
							variant="secondary"
							class="gap-1.5 font-semibold shadow-xs"
							disabled={!canAddIngredient}
							onclick={onAddLine}
						>
							<Plus class="size-4" />
							<span>Agregar Ingrediente</span>
						</Button>
					</div>
				</div>

				<RecipeDetailIngredients
					{businessId}
					{selectedRoot}
					nodes={tree.nodes}
					estimatedTotalCost={tree.estimatedTotalCost}
					ingredientTotalCost={tree.ingredientTotalCost}
					operationalTotalCost={tree.operationalTotalCost}
					{canAddIngredient}
					bind:recipeTablePage
					bind:recipeTablePageSize
					{onSelectCatalogItem}
					{onAddLine}
				/>
			</CardContent>
		</Card>
	{:else}
		<Card class="border-border shadow-xs">
			<CardContent class="p-12 text-center">
				<GraphHub class="mx-auto size-12 text-muted-foreground/40" />
				<h3 class="mt-4 text-lg font-bold text-foreground">Selecciona una Elaboración</h3>
				<p class="mt-1 text-sm text-muted-foreground max-w-md mx-auto">
					Elige una elaboración de la lista para ver su receta, modificar sus rendimientos o agregar ingredientes.
				</p>
			</CardContent>
		</Card>
	{/if}
</div>
