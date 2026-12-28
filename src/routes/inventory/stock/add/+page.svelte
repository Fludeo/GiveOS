<script lang="ts">
	import { goto } from '$app/navigation';
	import type { PageData } from './$types';
	import {
		formatShelfLifeLabel,
		getShelfLifePolicy,
		getShelfLifeValue,
		isImmediateShelfLife,
		isPhantomItem,
		isRecipeDivisible,
		type Item,
		type UnitOfMeasure
	} from '#lib/features/items/domain/item.entity';
	import { calculateMaxProducibleQuantity } from '#lib/features/recipes/domain/recipe.entity';
	import { Button } from '#lib/components/ui/button';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import History from '@lucide/svelte/icons/history';
	import Package from '@lucide/svelte/icons/package';
	import PackagePlus from '@lucide/svelte/icons/package-plus';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import Timer from '@lucide/svelte/icons/timer';
	import { formatQuantity } from '../../_components/utils';
	import { buildAddStockUrl } from '../../_components/stock-add-url';
	import StockIntakeForm from './_components/stock-intake-form.svelte';
	import StockBatchesPanel from './_components/stock-batches-panel.svelte';

	let { data }: { data: PageData } = $props();

	let selectedItemId = $state<string>('');
	let mobileTab = $state<'intake' | 'batches'>('intake');
	let lastSyncedItemId = $state<string | null>(null);

	const buyItems = $derived(data.items.filter((i) => i.replenishmentMode !== 'make'));
	const makeItems = $derived(data.items.filter((i) => i.replenishmentMode === 'make'));

	$effect(() => {
		if (data.initialItemId && data.initialItemId !== lastSyncedItemId) {
			const exists = data.items.some((i) => i.id === data.initialItemId);
			if (exists) {
				selectedItemId = data.initialItemId;
				lastSyncedItemId = data.initialItemId;
				const target = data.items.find((i) => i.id === data.initialItemId);
				if (target && (isImmediateShelfLife(target) || isPhantomItem(target))) {
					mobileTab = 'batches';
				} else {
					mobileTab = data.initialTab;
				}
				return;
			}
		}
		if (!selectedItemId && data.items.length > 0) {
			const preferred =
				data.items.find((i) => !isImmediateShelfLife(i) && !isPhantomItem(i)) ?? data.items[0];
			selectedItemId = preferred.id;
			mobileTab =
				isImmediateShelfLife(preferred) || isPhantomItem(preferred) ? 'batches' : data.initialTab;
		}
	});

	const selectedItem = $derived(
		data.items.find((i) => i.id === selectedItemId) ?? null
	);
	const recipeSummary = $derived(
		selectedItem ? data.recipeSummaries[selectedItem.id] : undefined
	);
	const estimatedUnitCost = $derived(recipeSummary?.estimatedUnitCost ?? 0);
	const yieldQuantity = $derived(
		selectedItem?.yieldQuantity && selectedItem.yieldQuantity > 0
			? selectedItem.yieldQuantity
			: 1
	);
	const isDivisible = $derived(selectedItem ? isRecipeDivisible(selectedItem) : false);
	const isImmediate = $derived(selectedItem ? isImmediateShelfLife(selectedItem) : false);
	const isPhantom = $derived(selectedItem ? isPhantomItem(selectedItem) : false);
	const isNoStockItem = $derived(isImmediate || isPhantom);
	const shelfLifePolicy = $derived(
		selectedItem?.replenishmentMode === 'make' ? getShelfLifePolicy(selectedItem) : 'none'
	);
	const shelfLifeValue = $derived(
		selectedItem?.replenishmentMode === 'make' ? getShelfLifeValue(selectedItem) : null
	);

	const batches = $derived(selectedItem?.batches ?? []);
	const activeBatches = $derived(batches.filter((b) => b.remainingQuantity > 0));

	const itemsMap = $derived.by(() => {
		const map = new Map<string, Item>();
		for (const i of data.items) {
			map.set(i.id, i);
		}
		return map;
	});

	const linesByParentMap = $derived.by(() => {
		const map = new Map<
			string,
			Array<{ componentItemId: string; quantity: number; unit: UnitOfMeasure }>
		>();
		for (const [parentId, summary] of Object.entries(data.recipeSummaries ?? {})) {
			map.set(
				parentId,
				(summary?.nodes ?? []).map((n) => ({
					componentItemId: n.component.id,
					quantity: n.quantity,
					unit: n.unit
				}))
			);
		}
		return map;
	});

	const hasRecipe = $derived(
		selectedItem?.replenishmentMode === 'make' && (recipeSummary?.nodes?.length ?? 0) > 0
	);

	const maxCapacityInfo = $derived.by(() => {
		if (!selectedItem || selectedItem.replenishmentMode !== 'make' || !hasRecipe) return null;
		return calculateMaxProducibleQuantity({
			rootItemId: selectedItem.id,
			itemsById: itemsMap,
			linesByParent: linesByParentMap
		});
	});

	const maxProducible = $derived(maxCapacityInfo ? maxCapacityInfo.maxQuantity : null);
	const bottleneckNames = $derived(maxCapacityInfo ? maxCapacityInfo.bottleneckNames : []);

	function handleItemChange(nextId: string) {
		selectedItemId = nextId;
		const nextItem = data.items.find((i) => i.id === nextId);
		if (nextItem && (isImmediateShelfLife(nextItem) || isPhantomItem(nextItem))) {
			mobileTab = 'batches';
		} else {
			mobileTab = 'intake';
		}
		const url = buildAddStockUrl({
			itemId: nextId,
			returnTo: data.returnTo,
			businessId: data.activeBusiness.id
		});
		void goto(url, { replace: true, reset: false });
	}
</script>

<svelte:head>
	<title>
		{selectedItem
			? `${selectedItem.replenishmentMode !== 'make' ? 'Cargar compra' : 'Registrar producción'}: ${selectedItem.name}`
			: 'Cargar Stock / Producción'} — {data.activeBusiness.name}
	</title>
</svelte:head>

<div class="mx-auto w-full max-w-6xl space-y-5">
	<!-- Header estilo Onboarding con Volver y selector de artículo -->
	<div class="rounded-2xl border border-border bg-card p-4 sm:p-5 shadow-2xs space-y-4">
		<div class="flex flex-wrap items-center justify-between gap-2">
			<div class="flex flex-wrap items-center gap-1.5 min-w-0">
				{#if selectedItem}
					<span class="rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-tight bg-muted text-muted-foreground">
						{selectedItem.code}
					</span>
					<span class="rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground">
						{selectedItem.replenishmentMode !== 'make' ? 'Compra' : 'Producción'}
					</span>
					{#if selectedItem.replenishmentMode === 'make'}
						<span class="rounded-full border border-secondary/30 bg-secondary/10 px-2 py-0.5 font-mono text-[10px] font-bold text-secondary">
							{isDivisible
								? `Divisible · base ${yieldQuantity} ${selectedItem.baseUnit === 'unit' ? 'un' : selectedItem.baseUnit}`
								: `Tanda ${yieldQuantity} ${selectedItem.baseUnit === 'unit' ? 'un' : selectedItem.baseUnit}/lote`}
						</span>
						{#if shelfLifePolicy !== 'none'}
							<span class="inline-flex items-center gap-1 rounded-full border {isImmediate ? 'border-secondary/40 bg-secondary/15 text-secondary' : 'border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-400'} px-2 py-0.5 text-[10px] font-bold">
								{#if isImmediate}
									<Sparkles class="size-3" />
								{:else}
									<Timer class="size-3" />
								{/if}
								<span>{formatShelfLifeLabel(shelfLifePolicy, shelfLifeValue)}</span>
							</span>
						{/if}
					{/if}
				{/if}
			</div>

			<Button
				type="button"
				variant="ghost"
				size="sm"
				href={data.returnTo}
				class="h-8 gap-1.5 text-xs text-muted-foreground hover:text-foreground"
			>
				<ArrowLeft class="size-3.5" />
				<span>Volver</span>
			</Button>
		</div>

		<div class="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
			<div class="min-w-0">
				<h1 class="text-lg sm:text-xl font-bold text-foreground truncate">
					{#if selectedItem}
						{selectedItem.replenishmentMode !== 'make' ? 'Cargar compra' : 'Registrar producción'}: {selectedItem.name}
					{:else}
						Cargar stock / producción
					{/if}
				</h1>
				<p class="text-xs text-muted-foreground mt-0.5">
					Registra ingresos de insumos o lotes elaborados y consulta el historial FIFO/FEFO en vivo.
				</p>
			</div>

			{#if data.items.length > 0}
				<div class="w-full sm:w-72 shrink-0 space-y-1">
					<label for="add-stock-item-select" class="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
						Artículo
					</label>
					<select
						id="add-stock-item-select"
						value={selectedItemId}
						onchange={(e) => handleItemChange(e.currentTarget.value)}
						class="flex h-10 sm:h-9 w-full rounded-md border border-input bg-background px-2.5 py-1 text-base sm:text-xs shadow-2xs"
					>
						{#if buyItems.length > 0}
							<optgroup label="Insumos / Compras">
								{#each buyItems as cand (cand.id)}
									<option value={cand.id}>
										[{cand.code}] {cand.name} ({formatQuantity(cand.currentStock)} {cand.baseUnit === 'unit' ? 'un' : cand.baseUnit})
									</option>
								{/each}
							</optgroup>
						{/if}
						{#if makeItems.length > 0}
							<optgroup label="Elaboraciones">
								{#each makeItems as cand (cand.id)}
									<option value={cand.id}>
										[{cand.code}] {cand.name} ({formatQuantity(cand.currentStock)} {cand.baseUnit === 'unit' ? 'un' : cand.baseUnit})
									</option>
								{/each}
							</optgroup>
						{/if}
					</select>
				</div>
			{/if}
		</div>

		<!-- Selector de vista en mobile (< lg) -->
		{#if selectedItem && !isNoStockItem}
			<div class="grid grid-cols-2 gap-1 rounded-xl border border-border bg-muted/30 p-0.5 lg:hidden">
				<Button
					type="button"
					variant={mobileTab === 'intake' ? 'default' : 'ghost'}
					size="sm"
					class="h-9 gap-1.5 text-xs font-semibold"
					onclick={() => (mobileTab = 'intake')}
				>
					<PackagePlus class="size-3.5" />
					<span>{selectedItem.replenishmentMode !== 'make' ? 'Nueva compra' : 'Elaborar'}</span>
				</Button>
				<Button
					type="button"
					variant={mobileTab === 'batches' ? 'default' : 'ghost'}
					size="sm"
					class="h-9 gap-1.5 text-xs font-semibold"
					onclick={() => (mobileTab = 'batches')}
				>
					<History class="size-3.5" />
					<span>Lotes ({activeBatches.length}/{batches.length})</span>
				</Button>
			</div>
		{/if}
	</div>

	{#if !selectedItem}
		<div class="rounded-2xl border border-dashed border-border bg-card p-10 text-center space-y-3">
			<Package class="mx-auto size-10 text-muted-foreground/50" />
			<div class="space-y-1">
				<p class="text-sm font-semibold text-foreground">No hay artículos en el inventario</p>
				<p class="text-xs text-muted-foreground">
					Primero crea un insumo o elaboración desde la vista de stock.
				</p>
			</div>
			<Button href={data.returnTo} variant="outline" size="sm">
				Volver al inventario
			</Button>
		</div>
	{:else}
		<!-- Layout 2 columnas en escritorio -->
		<div class="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
			<div class="lg:col-span-7 space-y-4 {mobileTab === 'intake' || isNoStockItem ? 'block' : 'hidden lg:block'}">
				{#if isPhantom}
					<div class="flex items-start gap-3 rounded-2xl border border-secondary/40 bg-secondary/10 p-5 text-sm text-foreground">
						<Sparkles class="size-5 shrink-0 mt-0.5 text-secondary" />
						<div class="space-y-1">
							<p class="font-bold">Sub-receta al vuelo (sin stock físico)</p>
							<p class="text-xs text-muted-foreground leading-relaxed">
								No guarda stock ni genera orden de producción propia; sus ingredientes pasan directo a la orden del producto que la usa.
							</p>
						</div>
					</div>
				{:else if isImmediate}
					<div class="flex items-start gap-3 rounded-2xl border border-secondary/40 bg-secondary/10 p-5 text-sm text-foreground">
						<Sparkles class="size-5 shrink-0 mt-0.5 text-secondary" />
						<div class="space-y-1">
							<p class="font-bold">Elaboración de uso inmediato (se produce al momento)</p>
							<p class="text-xs text-muted-foreground leading-relaxed">
								Este artículo está configurado sin stock físico. No admite carga manual de stock y sus ingredientes se descuentan automáticamente al producir o entregar pedidos.
							</p>
						</div>
					</div>
				{:else}
					<StockIntakeForm
						formData={data.addStockBatchForm}
						item={selectedItem}
						businessId={data.activeBusiness.id}
						allItems={data.items}
						{recipeSummary}
						recipeSummaries={data.recipeSummaries}
						{estimatedUnitCost}
						initialQty={data.initialItemId === selectedItem.id ? data.initialQty : ''}
						returnTo={data.returnTo}
						activeBatchesCount={activeBatches.length}
						{maxProducible}
						{bottleneckNames}
						onOpenBatchesTab={() => (mobileTab = 'batches')}
						onOpenRecipeStructure={(itemId) =>
							void goto(`/inventory/recipes?item=${encodeURIComponent(itemId)}`)}
					/>
				{/if}
			</div>

			<div class="lg:col-span-5 lg:sticky lg:top-6 {mobileTab === 'batches' || isNoStockItem ? 'block' : 'hidden lg:block'}">
				<StockBatchesPanel
					item={selectedItem}
					businessId={data.activeBusiness.id}
					{estimatedUnitCost}
					{maxProducible}
				/>
			</div>
		</div>
	{/if}
</div>
