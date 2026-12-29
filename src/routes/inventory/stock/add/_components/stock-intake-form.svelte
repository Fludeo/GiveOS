<script lang="ts">
	import { goto } from '$app/navigation';
	import { superForm } from 'sveltekit-superforms';
	import type { SuperValidated, Infer } from 'sveltekit-superforms';
	import type { AddStockBatchSchema } from '#lib/schemas/stock-batch.schema';
	import {
		getDirectUnitCost,
		isRecipeDivisible,
		type Item
	} from '#lib/features/items/domain/item.entity';
	import {
		simulateMultiLevelProduction,
		type RecipeTreeNode
	} from '#lib/features/recipes/domain/recipe.entity';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import { toast } from '#lib/components/ui/toast';
	import ArrowUpRight from '@lucide/svelte/icons/arrow-up-right';
	import Calendar from '@lucide/svelte/icons/calendar';
	import Info from '@lucide/svelte/icons/info';
	import PackagePlus from '@lucide/svelte/icons/package-plus';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import StockBomExplosionPanel from './stock-bom-explosion-panel.svelte';
	import StockIntakeQuantitySection from './stock-intake-quantity-section.svelte';
	import {
		buildIntakeItemsMap,
		buildIntakeLinesByParentMap,
		computeEstimatedPrepMinutes,
		resolveInitialIntakeQty,
		resolveIntakeStepperStep
	} from './stock-intake-helpers';
	import { formatCurrency, formatQuantity } from '../../../_components/utils';

	let {
		formData,
		item,
		businessId,
		allItems = [],
		recipeSummary,
		recipeSummaries = {},
		estimatedUnitCost = 0,
		initialQty = '',
		returnTo,
		activeBatchesCount,
		maxProducible = null,
		bottleneckNames = [],
		onOpenBatchesTab,
		onOpenRecipeStructure
	}: {
		formData: SuperValidated<Infer<AddStockBatchSchema>>;
		item: Item;
		businessId: string;
		allItems?: Item[];
		recipeSummary?: {
			nodes: RecipeTreeNode[];
			estimatedTotalCost?: number;
			estimatedUnitCost?: number;
		};
		recipeSummaries?: Record<
			string,
			{
				directComponentsCount: number;
				estimatedTotalCost: number;
				estimatedUnitCost: number;
				nodes: RecipeTreeNode[];
			}
		>;
		estimatedUnitCost?: number;
		initialQty?: number | '';
		returnTo: string;
		activeBatchesCount: number;
		maxProducible?: number | null;
		bottleneckNames?: string[];
		onOpenBatchesTab?: () => void;
		onOpenRecipeStructure?: (itemId: string) => void;
	} = $props();

	let stockIntakeQty = $state<number | ''>('');
	let stockIntakeTotalCost = $state<number | ''>('');
	let stockIntakeSupplier = $state('');
	let stockIntakeExpiresAt = $state('');
	let stockIntakeNotes = $state('');
	let lastInitializedKey = $state('');

	// svelte-ignore state_referenced_locally
	const { message, enhance, submitting, reset } = superForm(formData, {
		onResult({ result }) {
			if (result.type === 'success') {
				toast.success(
					item.replenishmentMode !== 'make' ? 'Compra registrada' : 'Producción registrada',
					`Se actualizó el stock de "${item.name}".`
				);
				void goto(returnTo);
			}
		}
	});

	const recipeNodes = $derived(item.replenishmentMode === 'make' ? (recipeSummary?.nodes ?? []) : []);
	const hasRecipe = $derived(recipeNodes.length > 0);
	const yieldQuantity = $derived(
		item.yieldQuantity && item.yieldQuantity > 0 ? item.yieldQuantity : 1
	);
	const isDivisible = $derived(isRecipeDivisible(item));

	$effect(() => {
		const key = `${item.id}:${initialQty}`;
		if (lastInitializedKey === key) return;
		lastInitializedKey = key;
		reset();

		stockIntakeQty = resolveInitialIntakeQty(item, initialQty);
		stockIntakeTotalCost = '';
		stockIntakeSupplier = '';
		stockIntakeExpiresAt = '';
		stockIntakeNotes = '';
	});

	const calculatedIntakeUnitCost = $derived.by(() => {
		const qty = Number(stockIntakeQty);
		const cost = Number(stockIntakeTotalCost);
		if (qty > 0 && cost >= 0) {
			return cost / qty;
		}
		return 0;
	});

	const stepperStep = $derived(resolveIntakeStepperStep(item, isDivisible, yieldQuantity));
	const itemsMap = $derived(buildIntakeItemsMap(allItems, item));
	const linesByParentMap = $derived(
		buildIntakeLinesByParentMap(recipeSummaries, recipeSummary, item.id)
	);

	const inputQtyNum = $derived(
		typeof stockIntakeQty === 'number' && !isNaN(stockIntakeQty) && stockIntakeQty > 0
			? stockIntakeQty
			: 0
	);

	const simulation = $derived.by(() => {
		if (item.replenishmentMode !== 'make') return null;
		const previewQty = inputQtyNum > 0 ? inputQtyNum : isDivisible ? 1 : yieldQuantity;
		return simulateMultiLevelProduction({
			rootItemId: item.id,
			producedQty: previewQty,
			itemsById: itemsMap,
			linesByParent: linesByParentMap
		});
	});

	const hasAnyDeficit = $derived(
		Boolean(
			item.replenishmentMode === 'make' &&
				hasRecipe &&
				inputQtyNum > 0 &&
				simulation &&
				!simulation.canProduce
		)
	);

	const deficitCount = $derived(
		simulation
			? simulation.rawMaterials.filter((r) => r.isShortage).length +
					simulation.subAssemblies.filter((s) => s.missingRecipeError).length
			: 0
	);

	const estimatedTimeMinutes = $derived(
		computeEstimatedPrepMinutes(item, inputQtyNum, isDivisible, yieldQuantity)
	);
</script>

<div class="rounded-2xl border border-border bg-card shadow-2xs overflow-hidden">
	<div class="border-b border-border px-5 py-4 sm:px-6">
		<h2 class="text-base sm:text-lg font-bold text-foreground">
			{item.replenishmentMode !== 'make' ? 'Nueva compra / ingreso' : 'Registrar nueva elaboración'}
		</h2>
		<p class="text-xs text-muted-foreground mt-0.5">
			{item.replenishmentMode !== 'make'
				? 'Ingresa la cantidad comprada, el costo total del lote y opcionalmente vencimiento o proveedor.'
				: 'Define la cantidad producida y revisa el consumo multinivel de insumos antes de confirmar.'}
		</p>
	</div>

	<div class="p-5 sm:p-6 space-y-4">
		{#if $message}
			<div class="flex items-start gap-2.5 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
				<TriangleAlert class="size-4 shrink-0 mt-0.5" />
				<span class="font-medium leading-relaxed">{$message}</span>
			</div>
		{/if}

		<!-- Barra compacta de stock actual y costo -->
		<div class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/20 px-3.5 py-2.5 text-xs">
			<div class="flex items-center gap-3 flex-wrap">
				<span class="text-muted-foreground">
					Stock actual:
					<strong class="font-mono text-foreground">
						{formatQuantity(item.currentStock)} {item.baseUnit === 'unit' ? 'un' : item.baseUnit}
					</strong>
				</span>
				<span class="text-border">|</span>
				<span class="text-muted-foreground">
					Costo unit.:
					<strong class="font-mono text-foreground">
						{formatCurrency(item.replenishmentMode !== 'make' ? getDirectUnitCost(item) : estimatedUnitCost)}
					</strong>
				</span>
			</div>
			{#if onOpenBatchesTab}
				<button
					type="button"
					onclick={onOpenBatchesTab}
					class="lg:hidden text-[11px] font-semibold text-primary hover:underline cursor-pointer"
				>
					Ver {activeBatchesCount} {activeBatchesCount === 1 ? 'lote activo' : 'lotes activos'} →
				</button>
			{/if}
		</div>

		<!-- Aviso sólo si la elaboración no tiene receta -->
		{#if item.replenishmentMode === 'make' && !hasRecipe}
			<div class="flex items-center justify-between gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive">
				<div class="flex items-center gap-2">
					<Info class="size-4 shrink-0" />
					<span>Esta elaboración aún no tiene ingredientes en su receta. Configúrala para poder registrar producción.</span>
				</div>
				{#if onOpenRecipeStructure}
					<button
						type="button"
						class="inline-flex items-center gap-1 font-bold text-destructive hover:underline cursor-pointer shrink-0"
						onclick={() => onOpenRecipeStructure(item.id)}
					>
						<span>Configurar</span>
						<ArrowUpRight class="size-3" />
					</button>
				{/if}
			</div>
		{/if}

		<form
			id="add-stock-form"
			method="POST"
			action="?/addStockBatch"
			class="space-y-4"
			use:enhance
		>
			<input type="hidden" name="businessId" value={businessId} />
			<input type="hidden" name="id" value={item.id} />

			<StockIntakeQuantitySection
				{item}
				bind:stockIntakeQty
				bind:stockIntakeTotalCost
				{stepperStep}
				{isDivisible}
				{yieldQuantity}
				{maxProducible}
				{bottleneckNames}
				{estimatedTimeMinutes}
				{calculatedIntakeUnitCost}
			/>

			{#if item.replenishmentMode === 'make' && hasRecipe && simulation}
				<StockBomExplosionPanel
					{simulation}
					{inputQtyNum}
					{hasAnyDeficit}
					{deficitCount}
				/>
			{/if}

			{#if item.replenishmentMode !== 'make'}
				<div class="space-y-1.5 rounded-xl border border-border/70 bg-muted/15 p-3">
					<div class="flex flex-wrap items-center justify-between gap-2">
						<Label
							for="stock-intake-expires-at"
							class="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground"
						>
							<Calendar class="size-3.5 text-muted-foreground" />
							<span>Fecha de vencimiento (opcional)</span>
						</Label>
						{#if stockIntakeExpiresAt}
							<button
								type="button"
								onclick={() => (stockIntakeExpiresAt = '')}
								class="text-[11px] font-medium text-muted-foreground hover:text-foreground cursor-pointer"
							>
								Quitar fecha
							</button>
						{/if}
					</div>
					<Input
						id="stock-intake-expires-at"
						name="expiresAt"
						type="date"
						bind:value={stockIntakeExpiresAt}
						class="h-10 sm:h-9 sm:max-w-xs font-mono text-base sm:text-xs"
					/>
					<p class="text-[11px] text-muted-foreground leading-relaxed">
						Los insumos perecederos alertan cuando están por vencer y se descartan automáticamente como merma al expirar.
					</p>
				</div>
			{/if}

			<div class="grid grid-cols-1 gap-4 {item.replenishmentMode !== 'make' ? 'sm:grid-cols-2' : ''}">
				{#if item.replenishmentMode !== 'make'}
					<div class="space-y-1.5">
						<Label for="stock-intake-supplier" class="font-medium text-foreground">
							Proveedor (opcional)
						</Label>
						<Input
							id="stock-intake-supplier"
							name="supplier"
							type="text"
							bind:value={stockIntakeSupplier}
							placeholder="Ej. Molinos Río de la Plata"
							class="h-10 sm:h-9 text-base sm:text-xs"
						/>
					</div>
				{/if}

				<div class="space-y-1.5">
					<Label for="stock-intake-notes" class="font-medium text-foreground">
						{item.replenishmentMode !== 'make'
							? 'Comprobante / Lote / Notas (opcional)'
							: 'Lote / Notas de producción (opcional)'}
					</Label>
					<Input
						id="stock-intake-notes"
						name="notes"
						type="text"
						bind:value={stockIntakeNotes}
						placeholder={item.replenishmentMode !== 'make'
							? 'Ej. Factura A-1234, lote #8'
							: 'Ej. Tanda mañana, lote #4'}
						class="h-10 sm:h-9 text-base sm:text-xs"
					/>
				</div>
			</div>
		</form>
	</div>

	<div class="flex items-center justify-between gap-2 border-t border-border bg-muted/20 px-5 sm:px-6 py-4">
		<Button type="button" variant="outline" href={returnTo} disabled={$submitting}>
			Cancelar
		</Button>
		<Button
			type="submit"
			form="add-stock-form"
			disabled={$submitting ||
				!stockIntakeQty ||
				Number(stockIntakeQty) <= 0 ||
				(item.replenishmentMode === 'make' && (!hasRecipe || hasAnyDeficit)) ||
				(item.replenishmentMode !== 'make' &&
					(stockIntakeTotalCost === '' || Number(stockIntakeTotalCost) < 0))}
		>
			<PackagePlus class="mr-1.5 size-4" />
			<span>{$submitting
				? 'Registrando...'
				: item.replenishmentMode !== 'make'
					? 'Registrar Compra'
					: 'Registrar Producción'}</span>
		</Button>
	</div>
</div>
