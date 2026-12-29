<script lang="ts">
	import { Badge } from '#lib/components/ui/badge';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import Plus from '@lucide/svelte/icons/plus';
	import Minus from '@lucide/svelte/icons/minus';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import X from '@lucide/svelte/icons/x';
	import {
		calculateEffectiveUnitPrice,
		getProductAvailableStock,
		hasProductStockTracking,
		type SalesProductWithItems
	} from '#lib/features/orders/domain/order.entity';
	import {
		getSelectedOptionDirectStockTargets,
		resolveProductConfiguration,
		type OrderItemConfiguration,
		type RawOptionSelectionInput
	} from '#lib/features/orders/domain/product-options.entity';
	import {
		formatCurrency,
		roundToNext15Minutes,
		toDateString,
		toTimeString
	} from '../../_components/utils';
	import type { ProductAvailabilityInfo } from './pos-availability';
	import PosItemOptionsSection from './pos-item-options-section.svelte';
	import PosItemPricingSummary from './pos-item-pricing-summary.svelte';
	import PosItemDeliveryStep from './pos-item-delivery-step.svelte';

	let {
		product,
		availability = null,
		defaultDeliveryDate,
		onAddImmediate,
		onAddPreorder,
		onCancel
	}: {
		product: SalesProductWithItems;
		availability?: ProductAvailabilityInfo | null;
		defaultDeliveryDate: string;
		onAddImmediate: (item: {
			salesProductId: string;
			productName: string;
			productCode: string;
			isCombo: boolean;
			quantity: number;
			listPrice: number;
			unitPrice: number;
			discountLabel: string | null;
			fulfillmentType: 'immediate';
			deliveryDate: string;
			notes: string;
			configuration?: OrderItemConfiguration | null;
		}) => void;
		onAddPreorder: (item: {
			salesProductId: string;
			productName: string;
			productCode: string;
			isCombo: boolean;
			quantity: number;
			listPrice: number;
			unitPrice: number;
			discountLabel: string | null;
			fulfillmentType: 'preorder';
			deliveryDate: string;
			notes: string;
			configuration?: OrderItemConfiguration | null;
		}) => void;
		onCancel: () => void;
	} = $props();

	let itemConfigStep = $state<'config' | 'preorder_details'>('config');
	let itemConfigQuantity = $state(1);
	let itemConfigNotes = $state('');

	const initialSlot = roundToNext15Minutes(new Date(Date.now() + 2 * 3600_000));
	let configDeliveryDateOnly = $state(toDateString(initialSlot));
	let configDeliveryTimeOnly = $state(toTimeString(initialSlot));
	let itemConfigDeliveryDate = $state('');

	$effect(() => {
		if (defaultDeliveryDate && defaultDeliveryDate.includes('T')) {
			const [d, t] = defaultDeliveryDate.split('T');
			configDeliveryDateOnly = d;
			if (t) configDeliveryTimeOnly = t.slice(0, 5);
		}
	});

	$effect(() => {
		itemConfigDeliveryDate = `${configDeliveryDateOnly}T${configDeliveryTimeOnly}`;
	});

	const minDeliveryDateOnly = $derived(toDateString(new Date()));

	const enabledOptionGroups = $derived(
		(product.optionGroups ?? []).filter((g) => g.enabled !== false)
	);

	let selectedSingle = $state<Record<string, string>>({});
	let selectedMulti = $state<Record<string, string[]>>({});
	let textInputs = $state<Record<string, string>>({});

	$effect(() => {
		const groups = (product.optionGroups ?? []).filter((g) => g.enabled !== false);
		const nextSingle: Record<string, string> = {};
		const nextMulti: Record<string, string[]> = {};
		const nextText: Record<string, string> = {};
		for (const group of groups) {
			if (group.type === 'single_select') {
				const def = group.options.find((o) => o.isActive !== false && o.isDefault);
				if (def) nextSingle[group.id] = def.id;
			} else if (group.type === 'multi_select') {
				const defs = group.options
					.filter((o) => o.isActive !== false && o.isDefault)
					.map((o) => o.id);
				if (defs.length > 0) nextMulti[group.id] = defs;
			} else {
				nextText[group.id] = '';
			}
		}
		selectedSingle = nextSingle;
		selectedMulti = nextMulti;
		textInputs = nextText;
	});

	const rawOptionSelections = $derived.by<RawOptionSelectionInput[]>(() => {
		const list: RawOptionSelectionInput[] = [];
		for (const group of enabledOptionGroups) {
			if (group.type === 'single_select') {
				const optId = selectedSingle[group.id];
				if (optId) list.push({ groupId: group.id, optionIds: [optId] });
			} else if (group.type === 'multi_select') {
				const optIds = selectedMulti[group.id] ?? [];
				if (optIds.length > 0) list.push({ groupId: group.id, optionIds: optIds });
			} else {
				const val = textInputs[group.id] ?? '';
				if (val.trim()) list.push({ groupId: group.id, textValue: val });
			}
		}
		return list;
	});

	const resolvedOptions = $derived.by(() =>
		resolveProductConfiguration(product, rawOptionSelections)
	);

	const hasMissingRequiredOptions = $derived(
		resolvedOptions.missingRequiredGroups.length > 0 ||
			resolvedOptions.validationErrors.length > 0
	);

	const autoPriceCalculation = $derived.by(() => {
		return calculateEffectiveUnitPrice(
			resolvedOptions.effectiveUnitPrice,
			itemConfigQuantity,
			product.pricingTiers ?? []
		);
	});

	const effectiveConfigUnitPrice = $derived(autoPriceCalculation.unitPrice);

	const tracksStock = $derived(hasProductStockTracking(product));
	const selectedVariantDirectTargets = $derived(
		getSelectedOptionDirectStockTargets(product.optionGroups, resolvedOptions.configuration)
	);
	const baseShelfStock = $derived(availability?.shelfStock ?? getProductAvailableStock(product));
	const baseMaxProducibleNow = $derived(availability?.maxProducibleNow ?? 0);
	const shelfStock = $derived.by(() => {
		if (selectedVariantDirectTargets.length === 0) return baseShelfStock;
		const variantMinStock = Math.min(
			...selectedVariantDirectTargets.map((t) => Math.max(0, t.directStock))
		);
		return product.components.length === 0
			? variantMinStock
			: Math.min(baseShelfStock, variantMinStock);
	});
	const maxProducibleNow = $derived(
		selectedVariantDirectTargets.length > 0 && product.components.length === 0
			? 0
			: baseMaxProducibleNow
	);
	const hasImmediateComponent = $derived(availability?.hasImmediateComponent ?? false);
	const atpWarningMaterials = $derived(availability?.atpWarningMaterials ?? []);
	const maxImmediateQty = $derived(
		hasImmediateComponent ? maxProducibleNow : shelfStock + maxProducibleNow
	);
	const isCounterJitOnly = $derived(shelfStock === 0 && maxProducibleNow > 0);
	const willUseJitForQuantity = $derived(
		tracksStock && maxProducibleNow > 0 && (shelfStock === 0 || itemConfigQuantity > shelfStock)
	);
	const hasInsufficientStockForSale = $derived(
		tracksStock && (maxImmediateQty <= 0 || itemConfigQuantity > maxImmediateQty)
	);
	const atpMaterialsPreview = $derived(
		atpWarningMaterials.length > 3
			? `${atpWarningMaterials.slice(0, 3).join(', ')}…`
			: atpWarningMaterials.join(', ')
	);

	function changeConfigQuantity(delta: number) {
		const next = Math.max(1, Number((itemConfigQuantity + delta).toFixed(2)));
		itemConfigQuantity = next;
	}

	function syncDeliveryDateTime() {
		if (!configDeliveryDateOnly) {
			itemConfigDeliveryDate = '';
			return;
		}
		itemConfigDeliveryDate = `${configDeliveryDateOnly}T${configDeliveryTimeOnly || '12:00'}`;
	}

	function setQuickDeliveryOffset(hoursFromNow: number) {
		const base = new Date(Date.now() + hoursFromNow * 3600_000);
		const rounded = roundToNext15Minutes(base);
		configDeliveryDateOnly = toDateString(rounded);
		configDeliveryTimeOnly = toTimeString(rounded);
		itemConfigDeliveryDate = `${configDeliveryDateOnly}T${configDeliveryTimeOnly}`;
	}

	function handleAddImmediate() {
		if (hasInsufficientStockForSale || hasMissingRequiredOptions) return;
		const discountText = autoPriceCalculation.appliedTier
			? `${autoPriceCalculation.discountPct}% OFF`
			: null;
		onAddImmediate({
			salesProductId: product.id,
			productName: product.name,
			productCode: product.code,
			isCombo: product.isCombo,
			quantity: itemConfigQuantity > 0 ? itemConfigQuantity : 1,
			listPrice: resolvedOptions.effectiveUnitPrice,
			unitPrice: effectiveConfigUnitPrice,
			discountLabel: discountText,
			fulfillmentType: 'immediate',
			deliveryDate: '',
			notes: '',
			configuration: enabledOptionGroups.length > 0 ? resolvedOptions.configuration : null
		});
	}

	function handleAddPreorder() {
		if (hasMissingRequiredOptions) return;
		const discountText = autoPriceCalculation.appliedTier
			? `${autoPriceCalculation.discountPct}% OFF`
			: null;
		onAddPreorder({
			salesProductId: product.id,
			productName: product.name,
			productCode: product.code,
			isCombo: product.isCombo,
			quantity: itemConfigQuantity > 0 ? itemConfigQuantity : 1,
			listPrice: resolvedOptions.effectiveUnitPrice,
			unitPrice: effectiveConfigUnitPrice,
			discountLabel: discountText,
			fulfillmentType: 'preorder',
			deliveryDate: itemConfigDeliveryDate,
			notes: itemConfigNotes.trim(),
			configuration: enabledOptionGroups.length > 0 ? resolvedOptions.configuration : null
		});
	}
</script>

<div class="rounded-2xl border-2 border-primary/40 bg-card p-4 sm:p-6 shadow-md space-y-5 sm:space-y-6 overflow-hidden">
	<div class="flex items-start justify-between gap-2.5 sm:gap-4 border-b border-border pb-3.5 sm:pb-4">
		<div class="space-y-1 min-w-0 flex-1">
			<div class="flex flex-wrap items-center gap-1.5 sm:gap-2">
				<span class="rounded bg-primary/10 px-2 py-0.5 font-mono text-xs font-bold text-primary shrink-0">
					{product.code}
				</span>
				{#if product.isCombo}
					<Badge variant="secondary" class="gap-1 shrink-0">
						<Sparkles class="size-3 text-primary" />
						Combo
					</Badge>
				{/if}
			</div>
			<h2 class="text-lg sm:text-xl font-bold text-foreground leading-snug break-words">
				{product.name}
			</h2>
			<p class="text-xs text-muted-foreground">
				Precio lista: <strong class="text-foreground">{formatCurrency(product.salePrice)}</strong>
			</p>
		</div>

		<Button
			type="button"
			variant="ghost"
			size="sm"
			onclick={onCancel}
			class="h-8 px-2 text-xs text-muted-foreground hover:text-foreground shrink-0 cursor-pointer"
		>
			<X class="size-4 sm:mr-1" />
			<span class="hidden sm:inline">Cancelar</span>
		</Button>
	</div>

	<!-- PASO 1: CANTIDAD -->
	<div class="space-y-3">
		<div class="flex flex-wrap items-center justify-between gap-2">
			<Label class="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
				1. Cantidad
			</Label>
			<div class="flex flex-wrap items-center gap-1.5">
				{#if shelfStock > 0}
					<span
						class="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-xs font-bold text-emerald-700 dark:text-emerald-300"
					>
						Stock: {shelfStock} u
					</span>
					{#if maxProducibleNow > 0}
						<span
							class="inline-flex items-center gap-1 rounded-full border border-teal-500/35 bg-teal-500/15 px-2 py-0.5 text-xs font-bold text-teal-700 dark:text-teal-300"
						>
							<Sparkles class="size-3" />
							+{maxProducibleNow} al momento
						</span>
					{/if}
				{:else if maxProducibleNow > 0}
					<span
						class="inline-flex items-center gap-1 rounded-full border border-teal-500/35 bg-teal-500/15 px-2 py-0.5 text-xs font-bold text-teal-700 dark:text-teal-300"
					>
						<Sparkles class="size-3" />
						Al momento (hasta {maxProducibleNow} u)
					</span>
				{:else}
					<span
						class="inline-flex items-center gap-1 rounded-full bg-destructive/15 px-2 py-0.5 text-xs font-bold text-destructive"
					>
						Sin stock
					</span>
				{/if}
				<span class="font-mono text-xs font-bold text-foreground">
					{itemConfigQuantity} {itemConfigQuantity === 1 ? 'un.' : 'un.'}
				</span>
			</div>
		</div>

		<div class="flex flex-wrap items-center gap-2">
			<div class="flex items-center">
				<Button
					type="button"
					variant="outline"
					size="icon"
					onclick={() => changeConfigQuantity(-1)}
					class="size-11 rounded-r-none border-r-0 hover:bg-accent active:scale-95 transition-all cursor-pointer"
				>
					<Minus class="size-4" />
				</Button>
				<Input
					type="number"
					step="any"
					min="0"
					bind:value={itemConfigQuantity}
					class="h-11 w-24 rounded-none text-center font-mono text-base font-bold shadow-none"
				/>
				<Button
					type="button"
					variant="outline"
					size="icon"
					onclick={() => changeConfigQuantity(1)}
					class="size-11 rounded-l-none border-l-0 hover:bg-accent active:scale-95 transition-all cursor-pointer"
				>
					<Plus class="size-4" />
				</Button>
			</div>

			<div class="flex flex-wrap items-center gap-1.5">
				{#each Array.from(new Set([1, 2, 6, 12, ...(product.pricingTiers ?? []).map((t) => t.minQuantity)])).sort((a, b) => a - b).slice(0, 5) as presetQty (presetQty)}
					<button
						type="button"
						onclick={() => (itemConfigQuantity = presetQty)}
						class="h-9 sm:h-8 rounded-lg border px-2.5 font-mono text-xs font-bold transition-colors active:scale-95 cursor-pointer {itemConfigQuantity === presetQty
							? 'border-primary bg-primary text-primary-foreground'
							: 'border-border bg-muted/40 text-foreground hover:border-primary/50'}"
					>
						×{presetQty}
					</button>
				{/each}
			</div>
		</div>
	</div>

	<PosItemOptionsSection
		{enabledOptionGroups}
		bind:selectedSingle
		bind:selectedMulti
		bind:textInputs
		{hasMissingRequiredOptions}
		missingRequiredGroups={resolvedOptions.missingRequiredGroups}
		validationErrors={resolvedOptions.validationErrors}
	/>

	<PosItemPricingSummary
		salePrice={product.salePrice}
		pricingTiers={product.pricingTiers ?? []}
		quantity={itemConfigQuantity}
		appliedTier={autoPriceCalculation.appliedTier ?? null}
		discountPct={autoPriceCalculation.discountPct}
		effectiveUnitPrice={effectiveConfigUnitPrice}
	/>

	<PosItemDeliveryStep
		productName={product.name}
		bind:step={itemConfigStep}
		bind:configDeliveryDateOnly
		bind:configDeliveryTimeOnly
		bind:notes={itemConfigNotes}
		{minDeliveryDateOnly}
		{atpWarningMaterials}
		{atpMaterialsPreview}
		{hasInsufficientStockForSale}
		{hasMissingRequiredOptions}
		{isCounterJitOnly}
		{willUseJitForQuantity}
		{maxProducibleNow}
		{maxImmediateQty}
		onSyncDeliveryDateTime={syncDeliveryDateTime}
		onSetQuickDeliveryOffset={setQuickDeliveryOffset}
		onAddImmediate={handleAddImmediate}
		onAddPreorder={handleAddPreorder}
	/>
</div>
