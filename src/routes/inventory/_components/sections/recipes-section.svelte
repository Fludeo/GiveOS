<script lang="ts">
	import {
		getLotSizingMode,
		getShelfLifePolicy,
		getShelfLifeValue,
		isPhantomItem,
		LOT_SIZING_MODE_LABELS,
		formatShelfLifeLabel,
		type Item
	} from '#lib/features/items/domain/item.entity';
	import type { RecipeTreeNode } from '#lib/features/recipes/domain/recipe.entity';
	import ReplenishmentModeBadge from '#lib/features/items/ui/replenishment-mode-badge.svelte';
	import RecipeTreeRow from '#lib/features/recipes/ui/recipe-tree-row.svelte';
	import TablePagination from '#lib/components/ui/pagination/table-pagination.svelte';
	import { ActionMenu } from '#lib/components/ui/action-menu';
	import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '#lib/components/ui/card';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Badge } from '#lib/components/ui/badge';
	import GraphHub from '@lucide/svelte/icons/graph-hub';
	import Search from '@lucide/svelte/icons/search';
	import Clock from '@lucide/svelte/icons/clock';
	import ChefHat from '@lucide/svelte/icons/chef-hat';
	import Flame from '@lucide/svelte/icons/flame';
	import CirclePile from '@lucide/svelte/icons/circle-pile';
	import Layers from '@lucide/svelte/icons/layers';
	import Calculator from '@lucide/svelte/icons/calculator';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Plus from '@lucide/svelte/icons/plus';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import Timer from '@lucide/svelte/icons/timer';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import CornerDownRight from '@lucide/svelte/icons/corner-down-right';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import { formatCurrency } from '../utils';
	import { readUrlParam, syncUrlParams } from '#lib/utils/url-params';

	interface Props {
		items: Item[];
		recipeSummaries: Record<
			string,
			{
				directComponentsCount: number;
				estimatedTotalCost: number;
				estimatedUnitCost: number;
				ingredientTotalCost?: number;
				operationalTotalCost?: number;
				activeMinutes?: number;
				passiveMinutes?: number;
				nodes: RecipeTreeNode[];
			}
		>;
		businessId: string;
		selectedItemId?: string | null;
		onOpenNewPrepared?: () => void;
		onEditItem: () => void;
		onEditCosts?: () => void;
		onAddLine: () => void;
	}

	let {
		items,
		recipeSummaries,
		businessId,
		selectedItemId = $bindable(null),
		onOpenNewPrepared,
		onEditItem,
		onEditCosts,
		onAddLine
	}: Props = $props();

	let recipeSearchQuery = $state(readUrlParam('q') ?? '');
	let catalogPage = $state(1);
	let catalogPageSize = $state(8);
	let recipeTablePage = $state(1);
	let recipeTablePageSize = $state(8);
	let expandedMobileNodes = $state<Record<string, boolean>>({});

	function toggleMobileNode(key: string) {
		expandedMobileNodes = {
			...expandedMobileNodes,
			[key]: !expandedMobileNodes[key]
		};
	}

	// Navegación en 2 pasos en mobile (< lg): false = Catálogo de elaboraciones, true = Detalle de receta
	let mobileShowDetail = $state(Boolean(selectedItemId));

	$effect(() => {
		if (selectedItemId) {
			mobileShowDetail = true;
		}
	});

	$effect(() => {
		syncUrlParams({
			item: selectedItemId || null,
			q: recipeSearchQuery.trim() || null
		});
	});

	const filteredRecipeCatalog = $derived(
		items
			.filter((item) => item.replenishmentMode === 'make' || item.replenishmentMode === 'both')
			.filter((item) => {
				if (recipeSearchQuery.trim()) {
					const q = recipeSearchQuery.toLowerCase().trim();
					return item.name.toLowerCase().includes(q) || item.code.toLowerCase().includes(q);
				}
				return true;
			})
	);

	$effect(() => {
		void recipeSearchQuery;
		catalogPage = 1;
	});

	const paginatedCatalogItems = $derived(
		filteredRecipeCatalog.slice(
			(catalogPage - 1) * catalogPageSize,
			catalogPage * catalogPageSize
		)
	);

	const selectedRoot = $derived(
		(selectedItemId
			? items.find(
					(i) =>
						i.id === selectedItemId &&
						(i.replenishmentMode === 'make' || i.replenishmentMode === 'both')
				)
			: null) ??
			filteredRecipeCatalog[0] ??
			null
	);

	const selectedTree = $derived.by(() => {
		if (!selectedRoot) return null;
		const summary = recipeSummaries[selectedRoot.id];
		return {
			rootItem: selectedRoot,
			nodes: summary?.nodes ?? [],
			estimatedTotalCost: summary?.estimatedTotalCost ?? selectedRoot.referenceCost,
			estimatedUnitCost: summary?.estimatedUnitCost ?? 0,
			ingredientTotalCost: summary?.ingredientTotalCost,
			operationalTotalCost: summary?.operationalTotalCost ?? 0,
			activeMinutes: summary?.activeMinutes ?? selectedRoot.prepTimeMinutes ?? 0,
			passiveMinutes: summary?.passiveMinutes ?? selectedRoot.passiveTimeMinutes ?? 0
		};
	});

	$effect(() => {
		void selectedRoot?.id;
		recipeTablePage = 1;
	});

	const availableComponentsForSelected = $derived(
		items.filter((item) => item.id !== selectedRoot?.id)
	);

	function selectCatalogItem(itemId: string) {
		selectedItemId = itemId;
		mobileShowDetail = true;
		const idx = filteredRecipeCatalog.findIndex((i) => i.id === itemId);
		if (idx !== -1) {
			catalogPage = Math.floor(idx / catalogPageSize) + 1;
		}
	}
</script>

<div class="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start">
	<!-- COLUMNA IZQUIERDA: CATÁLOGO DE ELABORACIONES (Paso 1 en Mobile) -->
	<div class="space-y-4 lg:col-span-3 {mobileShowDetail ? 'hidden lg:block' : 'block'}">
		<Card class="border-border shadow-xs">
			<CardHeader class="p-3.5 sm:p-4 pb-2.5">
				<div class="flex items-center justify-between gap-2">
					<div class="flex items-center gap-1.5 min-w-0">
						<GraphHub class="size-4 text-secondary shrink-0" />
						<CardTitle class="text-sm font-bold truncate">Elaboraciones</CardTitle>
						<Badge variant="secondary" class="px-1.5 py-0.2 text-[10px] font-semibold shrink-0">
							{filteredRecipeCatalog.length}
						</Badge>
					</div>
					{#if onOpenNewPrepared}
						<Button
							type="button"
							size="sm"
							variant="secondary"
							class="h-8 px-2.5 gap-1 text-xs font-semibold shrink-0 cursor-pointer"
							onclick={onOpenNewPrepared}
						>
							<Plus class="size-3.5" />
							<span>Nueva</span>
						</Button>
					{/if}
				</div>
				<CardDescription class="text-[11px] mt-0.5 leading-snug">
					Selecciona una elaboración para abrir su receta y costos
				</CardDescription>

				<!-- Buscador -->
				<div class="relative mt-2.5">
					<Search class="pointer-events-none absolute top-3 sm:top-2.5 left-3 sm:left-2.5 size-4 sm:size-3.5 text-muted-foreground" />
					<Input
						type="search"
						placeholder="Buscar por nombre o código..."
						bind:value={recipeSearchQuery}
						class="h-10 sm:h-9 pl-9 sm:pl-8 text-base sm:text-xs"
					/>
				</div>
			</CardHeader>

			<CardContent class="p-3.5 sm:p-4 pt-0 space-y-2">
				{#if filteredRecipeCatalog.length > 0}
					<div class="space-y-2">
						{#each paginatedCatalogItems as item (item.id)}
							{@const summary = recipeSummaries[item.id]}
							{@const isSelected = selectedRoot?.id === item.id}
							{@const itemShelfPolicy = getShelfLifePolicy(item)}
							{@const itemShelfValue = getShelfLifeValue(item)}
							<button
								type="button"
								onclick={() => selectCatalogItem(item.id)}
								class="w-full text-left rounded-xl border p-3 transition-all cursor-pointer shadow-2xs {isSelected
									? 'border-secondary bg-secondary/10 lg:ring-2 lg:ring-secondary/30'
									: 'border-border bg-card hover:border-secondary/40 hover:bg-muted/30'}"
							>
								<div class="flex items-center justify-between gap-1">
									<div class="flex items-center gap-1 min-w-0">
										<span class="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[11px] font-bold text-muted-foreground shrink-0">
											{item.code}
										</span>
										{#if itemShelfPolicy === 'immediate'}
											<span class="inline-flex items-center gap-0.5 rounded-full border border-secondary/40 bg-secondary/15 px-1.5 py-0.2 text-[9px] font-bold text-secondary truncate">
												<Sparkles class="size-2.5 shrink-0" />
												<span>{formatShelfLifeLabel(itemShelfPolicy, itemShelfValue)}</span>
											</span>
										{:else if itemShelfPolicy !== 'none'}
											<span class="inline-flex items-center gap-0.5 rounded-full border border-amber-500/35 bg-amber-500/10 px-1.5 py-0.2 text-[9px] font-bold text-amber-700 dark:text-amber-400 truncate">
												<Timer class="size-2.5 shrink-0" />
												<span>{formatShelfLifeLabel(itemShelfPolicy, itemShelfValue)}</span>
											</span>
										{/if}
									</div>
									<div class="flex items-center gap-2">
										<span class="inline-flex items-center gap-1 font-semibold text-[11px] text-secondary">
											<Layers class="size-3" />
											{summary?.directComponentsCount ?? 0}
										</span>
										{#if summary?.activeMinutes && summary.activeMinutes > 0}
											<span class="inline-flex items-center gap-1 font-semibold text-[11px] text-secondary" title="Tiempo activo">
												<Clock class="size-3" />
												{summary.activeMinutes} min
											</span>
										{/if}
										<ChevronRight class="size-4 text-muted-foreground lg:hidden" />
									</div>
								</div>

								<h4 class="mt-1.5 text-sm font-bold text-foreground line-clamp-1">
									{item.name}
								</h4>

								<div class="mt-2 pt-1.5 border-t border-border/50 flex items-center justify-between text-[11px]">
									<span class="text-muted-foreground truncate mr-1 inline-flex items-center gap-1" title="Rendimiento del lote">
										<CirclePile class="size-3 text-secondary shrink-0" />
										<strong class="font-mono text-foreground font-semibold">{item.yieldQuantity} {item.baseUnit === 'unit' ? 'un' : item.baseUnit}</strong>
									</span>
									<div class="flex items-center gap-1.5 shrink-0">
										<span class="font-mono font-bold text-foreground">
											{formatCurrency(summary?.estimatedTotalCost ?? 0)}
										</span>
									</div>
								</div>
							</button>
						{/each}
					</div>

					{#if filteredRecipeCatalog.length > catalogPageSize}
						<div class="pt-1">
							<TablePagination
								bind:currentPage={catalogPage}
								bind:pageSize={catalogPageSize}
								totalItems={filteredRecipeCatalog.length}
								itemLabel="elaboraciones"
								compact={true}
							/>
						</div>
					{/if}
				{:else}
					<div class="py-6 text-center rounded-xl border border-dashed border-border p-4">
						<GraphHub class="mx-auto size-7 text-muted-foreground/50" />
						<p class="mt-1.5 text-xs font-semibold text-foreground">
							No hay elaboraciones
						</p>
						<p class="mt-0.5 text-[11px] text-muted-foreground">
							Crea tu primera elaboración para definir su receta y costeo.
						</p>
						{#if onOpenNewPrepared}
							<Button
								type="button"
								size="sm"
								variant="secondary"
								class="mt-3 h-9 gap-1.5 text-xs font-semibold cursor-pointer"
								onclick={onOpenNewPrepared}
							>
								<Plus class="size-3.5" />
								<span>Nueva Elaboración</span>
							</Button>
						{/if}
					</div>
				{/if}
			</CardContent>
		</Card>
	</div>

	<!-- COLUMNA DERECHA: RECETA Y DETALLES DE LA ELABORACIÓN SELECCIONADA (Paso 2 en Mobile) -->
	<div class="lg:col-span-9 space-y-4 {mobileShowDetail ? 'block' : 'hidden lg:block'}">
		<!-- Barra de retorno al catálogo en mobile (< lg) -->
		<div class="flex items-center justify-between gap-2 lg:hidden">
			<Button
				type="button"
				variant="outline"
				size="sm"
				class="gap-1.5 shadow-2xs"
				onclick={() => (mobileShowDetail = false)}
			>
				<ArrowLeft class="size-4" />
				<span>Cambiar receta ({filteredRecipeCatalog.length})</span>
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
										{(tree.activeMinutes || 0) + (tree.passiveMinutes || 0)}
									</span>
									<span class="text-xs sm:text-sm font-semibold text-muted-foreground">
										min
									</span>
								</div>
							</div>
							<div class="flex items-center gap-1.5 pt-0.5 text-[10px] sm:text-[11px] font-mono text-muted-foreground truncate">
								<span class="inline-flex items-center gap-0.5 text-secondary font-medium">
									<ChefHat class="size-3" />
									{tree.activeMinutes || 0}m
								</span>
								<span>•</span>
								<span class="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-400 font-medium">
									<Flame class="size-3" />
									{tree.passiveMinutes || 0}m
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
										{formatCurrency(tree.estimatedUnitCost)}
									</span>
									<span class="text-xs font-semibold text-muted-foreground">
										/ {selectedRoot.baseUnit === 'unit' ? 'un' : selectedRoot.baseUnit}
									</span>
								</div>
							</div>
							<div class="text-[11px] font-mono text-muted-foreground space-y-0.5">
								<div class="flex items-center justify-between">
									<span>Tanda ({selectedRoot.yieldQuantity} {selectedRoot.baseUnit === 'unit' ? 'un' : selectedRoot.baseUnit}):</span>
									<span class="font-bold text-foreground">{formatCurrency(tree.estimatedTotalCost)}</span>
								</div>
								{#if tree.operationalTotalCost && tree.operationalTotalCost > 0}
									<div class="flex items-center justify-between text-[10px] text-muted-foreground/80">
										<span>Insumos: {formatCurrency(tree.ingredientTotalCost ?? 0)}</span>
										<span>Operativo: {formatCurrency(tree.operationalTotalCost)}</span>
									</div>
								{/if}
							</div>
						</div>
					</div>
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
								disabled={availableComponentsForSelected.length === 0}
								onclick={onAddLine}
							>
								<Plus class="size-4" />
								<span>Agregar Ingrediente</span>
							</Button>
						</div>
					</div>

					{#if tree.nodes.length > 0}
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
									{#if tree.operationalTotalCost && tree.operationalTotalCost > 0}
										<div class="flex items-center justify-between text-muted-foreground">
											<span>Insumos directos</span>
											<span class="font-mono font-semibold">{formatCurrency(tree.ingredientTotalCost ?? 0)}</span>
										</div>
										<div class="flex items-center justify-between text-muted-foreground">
											<span>Costos operativos (MO y horno)</span>
											<span class="font-mono font-semibold text-primary">+ {formatCurrency(tree.operationalTotalCost)}</span>
										</div>
									{/if}
									<div class="flex items-center justify-between pt-1.5 border-t border-border/60 text-sm font-bold text-foreground">
										<span>Total tanda ({selectedRoot.yieldQuantity} {selectedRoot.baseUnit === 'unit' ? 'un' : selectedRoot.baseUnit})</span>
										<span class="font-mono text-base">{formatCurrency(tree.estimatedTotalCost)}</span>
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
												onSelectItem={selectCatalogItem}
											/>
										{/each}
									</tbody>
									<tfoot class="border-t-2 border-border bg-muted/30 font-medium">
										{#if tree.operationalTotalCost && tree.operationalTotalCost > 0}
											<tr class="text-xs text-muted-foreground border-b border-border/50">
												<td colspan="4" class="py-2.5 pr-4 pl-5 text-right">
													Subtotal Insumos Directos:
												</td>
												<td class="px-4 py-2.5 text-right font-mono font-semibold">
													{formatCurrency(tree.ingredientTotalCost ?? 0)}
												</td>
												<td colspan="2"></td>
											</tr>
											<tr class="text-xs text-muted-foreground border-b border-border/50">
												<td colspan="4" class="py-2.5 pr-4 pl-5 text-right">
													Subtotal Costos Operativos (Mano de Obra y Horno):
												</td>
												<td class="px-4 py-2.5 text-right font-mono font-semibold text-primary">
													+ {formatCurrency(tree.operationalTotalCost)}
												</td>
												<td colspan="2"></td>
											</tr>
										{/if}
										<tr>
											<td colspan="4" class="py-4 pr-4 pl-5 text-right text-sm">
												Costo Total Estimado de la Receta (para {selectedRoot.yieldQuantity} {selectedRoot.baseUnit}):
											</td>
											<td class="px-4 py-4 text-right font-mono text-base font-bold text-foreground">
												{formatCurrency(tree.estimatedTotalCost)}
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
								totalItems={tree.nodes.length}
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
							{#if availableComponentsForSelected.length > 0}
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
</div>
