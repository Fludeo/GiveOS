<script lang="ts">
	import { goto } from '$app/navigation';
	import { superForm } from 'sveltekit-superforms';
	import type { SuperValidated, Infer } from 'sveltekit-superforms';
	import type { AddStockBatchSchema } from '#lib/schemas/stock-batch.schema';
	import {
		getDirectUnitCost,
		isRecipeDivisible,
		type Item,
		type UnitOfMeasure
	} from '#lib/features/items/domain/item.entity';
	import {
		simulateMultiLevelProduction,
		type RecipeTreeNode
	} from '#lib/features/recipes/domain/recipe.entity';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import NumberStepper from '#lib/components/ui/number-stepper.svelte';
	import { toast } from '#lib/components/ui/toast';
	import ArrowUpRight from '@lucide/svelte/icons/arrow-up-right';
	import Calendar from '@lucide/svelte/icons/calendar';
	import Clock from '@lucide/svelte/icons/clock';
	import ClockFading from '@lucide/svelte/icons/clock-fading';
	import Info from '@lucide/svelte/icons/info';
	import Package from '@lucide/svelte/icons/package';
	import PackagePlus from '@lucide/svelte/icons/package-plus';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import StockBomExplosionPanel from './stock-bom-explosion-panel.svelte';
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

		if (initialQty !== '' && Number(initialQty) > 0) {
			if (item.replenishmentMode === 'make') {
				const y = item.yieldQuantity && item.yieldQuantity > 0 ? item.yieldQuantity : 1;
				const div = isRecipeDivisible(item);
				stockIntakeQty = div
					? Number(Number(initialQty).toFixed(2))
					: Number((Math.max(y, Math.ceil(Number(initialQty) / y) * y)).toFixed(2));
			} else {
				stockIntakeQty = Number(Number(initialQty).toFixed(2));
			}
		} else if (item.replenishmentMode === 'make') {
			const y = item.yieldQuantity && item.yieldQuantity > 0 ? item.yieldQuantity : 1;
			stockIntakeQty = isRecipeDivisible(item) ? 1 : y;
		} else {
			stockIntakeQty = '';
		}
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

	const stepperStep = $derived.by(() => {
		if (item.replenishmentMode === 'make') {
			return isDivisible ? 1 : yieldQuantity;
		}
		if (item.baseUnit === 'g' || item.baseUnit === 'ml') return 50;
		if (item.baseUnit === 'kg' || item.baseUnit === 'l') return 1;
		return 1;
	});

	const itemsMap = $derived.by(() => {
		const map = new Map<string, Item>();
		for (const i of allItems) {
			map.set(i.id, i);
		}
		if (!map.has(item.id)) {
			map.set(item.id, item);
		}
		return map;
	});

	const linesByParentMap = $derived.by(() => {
		const map = new Map<
			string,
			Array<{ componentItemId: string; quantity: number; unit: UnitOfMeasure }>
		>();
		for (const [parentId, summary] of Object.entries(recipeSummaries ?? {})) {
			map.set(
				parentId,
				(summary?.nodes ?? []).map((n) => ({
					componentItemId: n.component.id,
					quantity: n.quantity,
					unit: n.unit
				}))
			);
		}
		if (recipeSummary && !map.has(item.id)) {
			map.set(
				item.id,
				(recipeSummary.nodes ?? []).map((n) => ({
					componentItemId: n.component.id,
					quantity: n.quantity,
					unit: n.unit
				}))
			);
		}
		return map;
	});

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

	const estimatedTimeMinutes = $derived.by(() => {
		if (item.replenishmentMode !== 'make' || !item.prepTimeMinutes || item.prepTimeMinutes <= 0) {
			return 0;
		}
		if (isDivisible) {
			if (inputQtyNum <= 0) return 0;
			return Math.round((item.prepTimeMinutes / yieldQuantity) * inputQtyNum);
		}
		if (inputQtyNum <= 0) {
			return item.prepTimeMinutes;
		}
		const tandas = Math.ceil(inputQtyNum / yieldQuantity);
		return tandas * item.prepTimeMinutes;
	});

	function formatDuration(mins: number): string {
		if (mins < 60) return `${mins} min`;
		const h = Math.floor(mins / 60);
		const m = mins % 60;
		return m > 0 ? `${h}h ${m}m` : `${h}h`;
	}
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
								<span>{formatDuration(estimatedTimeMinutes)}</span>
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
