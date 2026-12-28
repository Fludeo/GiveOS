<script module lang="ts">
	import type { RecipeTreeNode } from '#lib/features/recipes/domain/recipe.entity';

	export interface RecipeSummaryData {
		directComponentsCount: number;
		estimatedTotalCost: number;
		estimatedUnitCost: number;
		ingredientTotalCost?: number;
		operationalTotalCost?: number;
		activeMinutes?: number;
		passiveMinutes?: number;
		nodes: RecipeTreeNode[];
	}
</script>

<script lang="ts">
	import {
		formatShelfLifeLabel,
		getShelfLifePolicy,
		getShelfLifeValue,
		type Item
	} from '#lib/features/items/domain/item.entity';
	import TablePagination from '#lib/components/ui/pagination/table-pagination.svelte';
	import { Badge } from '#lib/components/ui/badge';
	import { Button } from '#lib/components/ui/button';
	import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '#lib/components/ui/card';
	import { Input } from '#lib/components/ui/input';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import CirclePile from '@lucide/svelte/icons/circle-pile';
	import Clock from '@lucide/svelte/icons/clock';
	import GraphHub from '@lucide/svelte/icons/graph-hub';
	import Layers from '@lucide/svelte/icons/layers';
	import Plus from '@lucide/svelte/icons/plus';
	import Search from '@lucide/svelte/icons/search';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import Timer from '@lucide/svelte/icons/timer';
	import { formatCurrency } from '../utils';

	interface Props {
		visibleOnMobile: boolean;
		filteredItems: Item[];
		paginatedItems: Item[];
		recipeSummaries: Record<string, RecipeSummaryData>;
		selectedRootId: string | null;
		searchQuery: string;
		currentPage: number;
		pageSize: number;
		onSelectItem: (itemId: string) => void;
		onOpenNewPrepared?: () => void;
	}

	let {
		visibleOnMobile,
		filteredItems,
		paginatedItems,
		recipeSummaries,
		selectedRootId,
		searchQuery = $bindable(),
		currentPage = $bindable(),
		pageSize = $bindable(),
		onSelectItem,
		onOpenNewPrepared
	}: Props = $props();
</script>

<!-- COLUMNA IZQUIERDA: CATÁLOGO DE ELABORACIONES (Paso 1 en Mobile) -->
<div class="space-y-4 lg:col-span-3 {visibleOnMobile ? 'block' : 'hidden lg:block'}">
	<Card class="border-border shadow-xs">
		<CardHeader class="p-3.5 sm:p-4 pb-2.5">
			<div class="flex items-center justify-between gap-2">
				<div class="flex items-center gap-1.5 min-w-0">
					<GraphHub class="size-4 text-secondary shrink-0" />
					<CardTitle class="text-sm font-bold truncate">Elaboraciones</CardTitle>
					<Badge variant="secondary" class="px-1.5 py-0.2 text-[10px] font-semibold shrink-0">
						{filteredItems.length}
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
					bind:value={searchQuery}
					class="h-10 sm:h-9 pl-9 sm:pl-8 text-base sm:text-xs"
				/>
			</div>
		</CardHeader>

		<CardContent class="p-3.5 sm:p-4 pt-0 space-y-2">
			{#if filteredItems.length > 0}
				<div class="space-y-2">
					{#each paginatedItems as item (item.id)}
						{@const summary = recipeSummaries[item.id]}
						{@const isSelected = selectedRootId === item.id}
						{@const itemShelfPolicy = getShelfLifePolicy(item)}
						{@const itemShelfValue = getShelfLifeValue(item)}
						<button
							type="button"
							onclick={() => onSelectItem(item.id)}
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

				{#if filteredItems.length > pageSize}
					<div class="pt-1">
						<TablePagination
							bind:currentPage
							bind:pageSize
							totalItems={filteredItems.length}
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
