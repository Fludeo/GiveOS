<script lang="ts">
	import { Badge } from '#lib/components/ui/badge';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import { DatePicker } from '#lib/components/ui/date-picker';
	import Plus from '@lucide/svelte/icons/plus';
	import Minus from '@lucide/svelte/icons/minus';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import X from '@lucide/svelte/icons/x';
	import Zap from '@lucide/svelte/icons/zap';
	import Clock from '@lucide/svelte/icons/clock';
	import Check from '@lucide/svelte/icons/check';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import Percent from '@lucide/svelte/icons/percent';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import {
		calculateEffectiveUnitPrice,
		getProductAvailableStock,
		hasProductStockTracking,
		type OrderItemFulfillmentType,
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
		toTimeString,
		time15Slots
	} from '../../_components/utils';

	interface ProductAvailabilityInfo {
		shelfStock: number;
		maxProducibleNow: number;
		hasImmediateComponent: boolean;
		atpWarningMaterials: string[];
	}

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

	function toggleMultiOption(groupId: string, optionId: string, maxSelections?: number) {
		const current = selectedMulti[groupId] ?? [];
		if (current.includes(optionId)) {
			selectedMulti = { ...selectedMulti, [groupId]: current.filter((id) => id !== optionId) };
			return;
		}
		if (maxSelections && current.length >= maxSelections) return;
		selectedMulti = { ...selectedMulti, [groupId]: [...current, optionId] };
	}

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

	{#if enabledOptionGroups.length > 0}
		<div class="space-y-4 border-t border-border pt-4">
			<Label class="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
				Opciones y Personalización
			</Label>

			<div class="space-y-3">
				{#each enabledOptionGroups as group (group.id)}
					<div class="rounded-xl border border-border bg-muted/20 p-3 space-y-2">
						<div class="flex items-center justify-between gap-2">
							<span class="text-xs font-semibold text-foreground">{group.name}</span>
							{#if group.required}
								<Badge variant="default" class="text-[10px]">Obligatorio</Badge>
							{:else}
								<Badge variant="outline" class="text-[10px]">Opcional</Badge>
							{/if}
						</div>

						{#if group.type === 'single_select'}
							<div class="flex flex-wrap gap-1.5">
								{#each group.options.filter((o) => o.isActive !== false) as opt (opt.id)}
									{@const active = selectedSingle[group.id] === opt.id}
									<button
										type="button"
										onclick={() => {
											selectedSingle = {
												...selectedSingle,
												[group.id]: active && !group.required ? '' : opt.id
											};
										}}
										class="min-h-9 sm:min-h-8 rounded-lg border px-3 py-1.5 text-xs font-medium transition-all active:scale-95 cursor-pointer {active
											? 'border-primary bg-primary text-primary-foreground shadow-2xs'
											: 'border-border bg-background text-foreground hover:border-primary/50'}"
									>
										<span>{opt.label}</span>
										{#if group.priceMode === 'override'}
											<span class="ml-1 font-mono opacity-85">({formatCurrency(opt.price)})</span>
										{:else if opt.price !== 0}
											<span class="ml-1 font-mono opacity-85">
												({opt.price > 0 ? '+' : ''}{formatCurrency(opt.price)})
											</span>
										{/if}
										{#if !(opt.stockComponents?.length) && typeof opt.directStock === 'number'}
											<span class="ml-1 font-mono text-[10px] opacity-80">
												· {opt.directStock > 0 ? `${opt.directStock} u` : 'Agotado'}
											</span>
										{/if}
									</button>
								{/each}
							</div>
						{:else if group.type === 'multi_select'}
							<div class="flex flex-wrap gap-1.5">
								{#each group.options.filter((o) => o.isActive !== false) as opt (opt.id)}
									{@const active = (selectedMulti[group.id] ?? []).includes(opt.id)}
									<button
										type="button"
										onclick={() => toggleMultiOption(group.id, opt.id, group.maxSelections)}
										class="min-h-9 sm:min-h-8 rounded-lg border px-3 py-1.5 text-xs font-medium transition-all active:scale-95 cursor-pointer {active
											? 'border-primary bg-primary text-primary-foreground shadow-2xs'
											: 'border-border bg-background text-foreground hover:border-primary/50'}"
									>
										<span>{opt.label}</span>
										{#if opt.price !== 0}
											<span class="ml-1 font-mono opacity-85">
												({opt.price > 0 ? '+' : ''}{formatCurrency(opt.price)})
											</span>
										{/if}
										{#if !(opt.stockComponents?.length) && typeof opt.directStock === 'number'}
											<span class="ml-1 font-mono text-[10px] opacity-80">
												· {opt.directStock > 0 ? `${opt.directStock} u` : 'Agotado'}
											</span>
										{/if}
									</button>
								{/each}
							</div>
						{:else if group.inputType === 'textarea'}
							<textarea
								rows={2}
								value={textInputs[group.id] ?? ''}
								placeholder={group.placeholder ?? ''}
								maxlength={group.maxLength}
								oninput={(e) => {
									textInputs = { ...textInputs, [group.id]: e.currentTarget.value };
								}}
								class="w-full rounded-md border border-input bg-background px-3 py-2 text-base sm:text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
							></textarea>
						{:else}
							<Input
								type={group.inputType === 'number' ? 'number' : 'text'}
								value={textInputs[group.id] ?? ''}
								placeholder={group.placeholder ?? ''}
								maxlength={group.maxLength}
								oninput={(e) => {
									textInputs = { ...textInputs, [group.id]: e.currentTarget.value };
								}}
								class="h-10 sm:h-9 text-base sm:text-sm"
							/>
						{/if}
					</div>
				{/each}
			</div>

			{#if hasMissingRequiredOptions}
				<div class="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
					{#if resolvedOptions.missingRequiredGroups.length > 0}
						Falta completar: <strong>{resolvedOptions.missingRequiredGroups.join(', ')}</strong>.
					{:else}
						{resolvedOptions.validationErrors.join(' · ')}
					{/if}
				</div>
			{/if}
		</div>
	{/if}

	<!-- PASO 2: ASIGNACIÓN AUTOMÁTICA DE PRECIO SEGÚN ESCALA POR CANTIDAD -->
	<div class="space-y-3 border-t border-border pt-4">
		<div class="flex flex-wrap items-center justify-between gap-2">
			<div class="flex items-center gap-1.5">
				<Percent class="size-4 text-primary shrink-0" />
				<Label class="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
					2. Precio por Cantidad
				</Label>
			</div>
			<div class="text-right">
				<span class="text-[11px] text-muted-foreground">Unitario:</span>
				<span class="ml-1 font-mono text-sm font-bold {autoPriceCalculation.appliedTier ? 'text-emerald-600 dark:text-emerald-400' : 'text-foreground'}">
					{formatCurrency(effectiveConfigUnitPrice)}
				</span>
			</div>
		</div>

		{#if autoPriceCalculation.appliedTier}
			<div class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-900 dark:text-emerald-200 shadow-2xs">
				<div class="flex items-start gap-2 min-w-0 flex-1">
					<Sparkles class="size-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
					<div class="min-w-0">
						<p class="font-bold">
							¡Escala aplicada! ({autoPriceCalculation.discountPct}% OFF)
						</p>
						<p class="text-[11px] text-emerald-700 dark:text-emerald-300">
							Por llevar {itemConfigQuantity} u. (desde {autoPriceCalculation.appliedTier.minQuantity} u.).
						</p>
					</div>
				</div>
				<div class="text-right font-mono font-bold shrink-0">
					<span class="text-xs text-emerald-700 dark:text-emerald-300">Ahorro:</span>
					<span class="text-emerald-800 dark:text-emerald-200">
						{formatCurrency((product.salePrice - effectiveConfigUnitPrice) * itemConfigQuantity)}
					</span>
				</div>
			</div>
		{:else if product.pricingTiers && product.pricingTiers.length > 0}
			<div class="rounded-xl border border-border bg-muted/20 p-3 space-y-2">
				<div class="flex flex-wrap items-center justify-between gap-1 text-xs">
					<span class="text-muted-foreground">Escalas por cantidad:</span>
					<span class="font-mono text-[11px] text-muted-foreground">Base: {formatCurrency(product.salePrice)}</span>
				</div>
				<div class="flex flex-wrap gap-1.5">
					{#each product.pricingTiers as tier}
						{@const targetUnitPrice = tier.type === 'percentage' ? product.salePrice * (1 - tier.value / 100) : tier.value}
						<div class="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1 text-xs">
							<span class="font-bold text-foreground">≥ {tier.minQuantity} u:</span>
							<span class="font-mono font-bold text-emerald-600 dark:text-emerald-400">
								{tier.type === 'percentage' ? `-${tier.value}% (${formatCurrency(targetUnitPrice)})` : formatCurrency(targetUnitPrice)}
							</span>
						</div>
					{/each}
				</div>
			</div>
		{/if}

		<div class="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted/30 p-3">
			<span class="text-xs text-muted-foreground">
				Subtotal ({itemConfigQuantity} {itemConfigQuantity === 1 ? 'u.' : 'u.'}):
			</span>
			<span class="font-mono text-base font-bold text-foreground">
				{formatCurrency(itemConfigQuantity * effectiveConfigUnitPrice)}
			</span>
		</div>
	</div>

	<!-- PASO 3: MODALIDAD DE LA ORDEN Y ENTREGA -->
	<div class="space-y-4 border-t border-border pt-4">
		<Label class="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
			3. Modalidad de Entrega
		</Label>

		{#if itemConfigStep === 'config'}
			{#if atpWarningMaterials.length > 0 && !hasInsufficientStockForSale}
				<div
					class="flex items-start gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200"
					role="status"
				>
					<AlertTriangle class="size-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
					<p class="leading-snug">
						<strong>Atención:</strong> usa insumos comprometidos para pedidos confirmados ({atpMaterialsPreview}).
					</p>
				</div>
			{/if}

			<div class="grid grid-cols-1 gap-3 sm:gap-4 sm:grid-cols-2">
				<!-- Venta -->
				<button
					type="button"
					onclick={handleAddImmediate}
					disabled={hasInsufficientStockForSale || hasMissingRequiredOptions}
					class="group flex flex-col justify-between rounded-2xl border-2 p-4 sm:p-5 text-left transition-all active:scale-[0.98] {hasInsufficientStockForSale || hasMissingRequiredOptions
						? 'border-border bg-muted/30 opacity-60 cursor-not-allowed'
						: isCounterJitOnly
							? 'border-teal-500/45 bg-teal-500/5 hover:border-teal-500 hover:bg-teal-500/10 hover:shadow-md cursor-pointer'
							: 'border-emerald-500/40 bg-emerald-500/5 hover:border-emerald-500 hover:bg-emerald-500/10 hover:shadow-md cursor-pointer'}"
				>
					<div class="space-y-1.5">
						<div
							class="flex size-9 items-center justify-center rounded-lg {hasInsufficientStockForSale
								? 'bg-muted text-muted-foreground'
								: isCounterJitOnly
									? 'bg-teal-500/20 text-teal-700 dark:text-teal-300'
									: 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'}"
						>
							{#if isCounterJitOnly}
								<Sparkles class="size-5" />
							{:else}
								<Zap class="size-5" />
							{/if}
						</div>
						<div class="flex flex-wrap items-center justify-between gap-2">
							<h4
								class="text-base font-bold text-foreground {hasInsufficientStockForSale
									? ''
									: isCounterJitOnly
										? 'group-hover:text-teal-700 dark:group-hover:text-teal-300'
										: 'group-hover:text-emerald-700 dark:group-hover:text-emerald-300'}"
							>
								{isCounterJitOnly ? 'Venta al momento' : 'Venta'}
							</h4>
							{#if hasInsufficientStockForSale}
								<Badge variant="destructive" class="text-[10px]">Sin stock</Badge>
							{:else if isCounterJitOnly}
								<Badge variant="outline" class="border-teal-500/40 bg-teal-500/15 text-[10px] text-teal-700 dark:text-teal-300">
									Al momento (hasta {maxProducibleNow} u)
								</Badge>
							{/if}
						</div>
						<p class="text-xs text-muted-foreground leading-relaxed">
							{#if willUseJitForQuantity && !hasInsufficientStockForSale}
								Se prepara al momento descontando insumos de la receta.
							{:else}
								Descuenta stock disponible inmediatamente.
							{/if}
						</p>
						{#if hasInsufficientStockForSale}
							<p class="text-[11px] font-semibold text-destructive mt-1">
								{maxImmediateQty === 0
									? 'No hay stock ni insumos disponibles para venta inmediata.'
									: `Disponible inmediato: máximo ${maxImmediateQty} u.`}
							</p>
						{/if}
					</div>
					<div
						class="mt-4 flex flex-wrap items-center justify-between gap-2 border-t {hasInsufficientStockForSale
							? 'border-border/60'
							: isCounterJitOnly
								? 'border-teal-500/20'
								: 'border-emerald-500/20'} pt-3"
					>
						<span
							class="text-xs font-medium {hasInsufficientStockForSale
								? 'text-muted-foreground'
								: isCounterJitOnly
									? 'text-teal-700 dark:text-teal-300'
									: 'text-emerald-700 dark:text-emerald-300'}"
						>
							{hasInsufficientStockForSale
								? 'Stock insuficiente'
								: isCounterJitOnly
									? 'Prepara y entrega ahora'
									: 'Entrega ahora'}
						</span>
						<span
							class="rounded-lg px-3 py-1 text-xs font-bold shadow-xs {hasInsufficientStockForSale
								? 'bg-muted text-muted-foreground'
								: isCounterJitOnly
									? 'bg-teal-600 text-white'
									: 'bg-emerald-600 text-white'}"
						>
							{hasInsufficientStockForSale ? 'No disponible' : '+ Cargar Venta'}
						</span>
					</div>
				</button>

				<!-- Orden por Encargo -->
				<button
					type="button"
					disabled={hasMissingRequiredOptions}
					onclick={() => (itemConfigStep = 'preorder_details')}
					class="group flex flex-col justify-between rounded-2xl border-2 border-amber-500/40 bg-amber-500/5 p-4 sm:p-5 text-left transition-all hover:border-amber-500 hover:bg-amber-500/10 hover:shadow-md cursor-pointer active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed"
				>
					<div class="space-y-1.5">
						<div class="flex size-9 items-center justify-center rounded-lg bg-amber-500/20 text-amber-700 dark:text-amber-300">
							<Clock class="size-5" />
						</div>
						<h4 class="text-base font-bold text-foreground group-hover:text-amber-700 dark:group-hover:text-amber-300">
							Orden por Encargo
						</h4>
						<p class="text-xs text-muted-foreground leading-relaxed">
							Para entregar en fecha y hora pactada, con dedicatoria y producción a pedido.
						</p>
					</div>
					<div class="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-amber-500/20 pt-3">
						<span class="text-xs font-medium text-amber-700 dark:text-amber-300">Pactar entrega</span>
						<span class="rounded-lg bg-amber-600 px-3 py-1 text-xs font-bold text-white shadow-xs">
							Elegir Horario →
						</span>
					</div>
				</button>
			</div>
		{:else}
			<!-- Detalles de Orden por Encargo -->
			<div class="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4 space-y-4">
				<div>
					<h4 class="text-sm font-semibold text-amber-900 dark:text-amber-200">
						Detalles del Encargo para {product.name}
					</h4>
					<p class="text-xs text-muted-foreground mt-0.5">
						Ingresa la fecha y hora pactada de entrega y cualquier indicación para elaboración.
					</p>
				</div>

				<div class="space-y-3">
					<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
						<div class="space-y-1.5">
							<Label for="pos-item-delivery-date" class="text-xs font-semibold">
								Fecha de Entrega
							</Label>
							<DatePicker
								bind:value={configDeliveryDateOnly}
								min={minDeliveryDateOnly}
								onchange={syncDeliveryDateTime}
							/>
						</div>

						<div class="space-y-1.5">
							<div class="flex items-center justify-between">
								<Label for="pos-item-delivery-time" class="text-xs font-semibold">
									Hora Pactada
								</Label>
								<span class="text-[10px] text-muted-foreground font-mono">Paso: 15 min</span>
							</div>
							<select
								id="pos-item-delivery-time"
								bind:value={configDeliveryTimeOnly}
								onchange={syncDeliveryDateTime}
								class="flex h-11 sm:h-10 w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-base sm:text-sm shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring cursor-pointer"
							>
								{#each time15Slots as slot}
									<option value={slot}>{slot} hs</option>
								{/each}
							</select>
						</div>
					</div>

					<div class="flex flex-wrap items-center gap-1.5 pt-0.5">
						<span class="text-[11px] text-muted-foreground">Atajos:</span>
						<button
							type="button"
							onclick={() => setQuickDeliveryOffset(2)}
							class="rounded-md bg-muted px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
						>
							Hoy (+2h)
						</button>
						<button
							type="button"
							onclick={() => setQuickDeliveryOffset(24)}
							class="rounded-md bg-muted px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
						>
							Mañana (+24h)
						</button>
						<button
							type="button"
							onclick={() => setQuickDeliveryOffset(48)}
							class="rounded-md bg-muted px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
						>
							En 48 horas
						</button>
					</div>
				</div>

				<div class="space-y-2">
					<Label class="text-xs font-semibold">
						Nota Especial / Dedicatoria / Sabores
					</Label>
					<Input
						bind:value={itemConfigNotes}
						placeholder="Ej. Dedicatoria: Feliz Cumple Juan, decoración con fresas..."
						class="h-11 sm:h-10 text-base sm:text-sm"
					/>
				</div>

				<div class="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:items-center sm:justify-between">
					<Button
						type="button"
						variant="outline"
						class="gap-1.5"
						onclick={() => (itemConfigStep = 'config')}
					>
						<ArrowLeft class="size-4" />
						<span>Volver</span>
					</Button>

					<Button
						type="button"
						disabled={hasMissingRequiredOptions}
						class="bg-amber-600 hover:bg-amber-700 text-white gap-2 font-bold shadow-sm"
						onclick={handleAddPreorder}
					>
						<Check class="size-4" />
						<span>Agregar Encargo a la Orden</span>
					</Button>
				</div>
			</div>
		{/if}
	</div>
</div>
