<script lang="ts">
	import { goto } from '$app/navigation';
	import { superForm } from 'sveltekit-superforms';
	import type { SuperValidated, Infer } from 'sveltekit-superforms';
	import type {
		CreateSalesProductSchema,
		UpdateSalesProductSchema
	} from '#lib/schemas/sales-product.schema';
	import type { Item } from '#lib/features/items/domain/item.entity';
	import type { SalesProductWithItems } from '#lib/features/orders/domain/order.entity';
	import { Badge } from '#lib/components/ui/badge';
	import { Button } from '#lib/components/ui/button';
	import { toast } from '#lib/components/ui/toast';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import Check from '@lucide/svelte/icons/check';
	import ProductOptionGroupsEditor from '../../inventory/_components/product-option-groups-editor.svelte';
	import { calculateComponentsRecipeCost } from '../../inventory/_components/utils';
	import ProductWizardIdentityStep from './product-wizard-identity-step.svelte';
	import ProductWizardPricingStep from './product-wizard-pricing-step.svelte';
	import ProductWizardTiersStep from './product-wizard-tiers-step.svelte';
	import ProductWizardSummary from './product-wizard-summary.svelte';

	type WizardStep = 1 | 2 | 3 | 4;

	interface Props {
		mode: 'create' | 'edit';
		formData:
			| SuperValidated<Infer<CreateSalesProductSchema>>
			| SuperValidated<Infer<UpdateSalesProductSchema>>;
		businessId: string;
		linkableItems: Item[];
		recipeSummaries: Record<string, { estimatedUnitCost: number }>;
		productCode: string;
		product?: SalesProductWithItems | null;
	}

	let {
		mode,
		formData,
		businessId,
		linkableItems,
		recipeSummaries,
		productCode,
		product = null
	}: Props = $props();

	let currentStep = $state<WizardStep>(1);

	const STEPS = $derived<
		Array<{
			step: WizardStep;
			shortLabel: string;
			title: string;
			subtitle: string;
		}>
	>([
		{
			step: 1,
			shortLabel: '1. Producto',
			title: mode === 'create' ? '¿Qué producto vas a vender?' : 'Identidad e inventario',
			subtitle: 'Define el nombre comercial y si descuenta stock directo o usa ítems/recetas.'
		},
		{
			step: 2,
			shortLabel: '2. Precio',
			title: 'Precio base y venta rápida',
			subtitle: 'Configura el precio unitario, costo estimado, descripción y atajos.'
		},
		{
			step: 3,
			shortLabel: '3. Escalas',
			title: 'Precios por cantidad (opcional)',
			subtitle: 'Ofrece descuentos automáticos o precios mayoristas según el volumen.'
		},
		{
			step: 4,
			shortLabel: '4. Opciones',
			title: 'Opciones y variantes (opcional)',
			subtitle: 'Agrega sabores, tamaños, toppings o personalizaciones elegibles al vender.'
		}
	]);

	// svelte-ignore state_referenced_locally
	const { form, errors, enhance, submitting } = superForm(formData as any, {
		dataType: 'json',
		onResult({ result }) {
			if (result.type === 'success') {
				toast.success(
					mode === 'create' ? 'Producto creado' : 'Cambios guardados',
					mode === 'create'
						? `"${$form.name}" ya está disponible en tu catálogo.`
						: `Se actualizó "${$form.name}" correctamente.`
				);
				void goto('/products');
			} else if (result.type === 'failure') {
				const errMsg =
					(result.data as any)?.error ||
					'Revisa los campos del producto y sus opciones (ningún nombre de grupo u opción puede estar vacío).';
				toast.error(
					mode === 'create' ? 'No se pudo crear el producto' : 'No se pudo guardar el producto',
					errMsg
				);
			}
		}
	});

	// Inicializar campos una vez según modo
	let initializedKey = $state('');
	$effect(() => {
		const key = mode === 'edit' ? `edit:${product?.id ?? ''}` : `create:${businessId}:${productCode}`;
		if (initializedKey === key) return;
		initializedKey = key;

		if (mode === 'edit' && product) {
			$form.id = product.id;
			$form.businessId = businessId;
			$form.name = product.name;
			$form.salePrice = product.salePrice;
			$form.description = product.description ?? '';
			$form.isActive = product.isActive;
			$form.isShortcut = product.isShortcut;
			$form.defaultFulfillmentMode =
				product.components.length > 0 && product.defaultFulfillmentMode === 'jit' ? 'jit' : 'stock';
			$form.directStock = product.components.length > 0 ? null : (product.directStock ?? null);
			$form.directCost = product.components.length > 0 ? null : (product.directCost ?? null);
			$form.components =
				product.components.length > 0
					? product.components.map((c) => ({ itemId: c.itemId, quantity: c.quantity }))
					: [];
			$form.pricingTiers = product.pricingTiers ?? [];
			$form.optionGroups = Array.isArray(product.optionGroups)
				? JSON.parse(JSON.stringify(product.optionGroups))
				: [];
		} else {
			$form.businessId = businessId;
			$form.code = productCode;
			$form.components = [];
			$form.name = '';
			$form.salePrice = 0;
			$form.description = '';
			$form.isShortcut = false;
			$form.defaultFulfillmentMode = 'stock';
			$form.directStock = null;
			$form.directCost = null;
			$form.pricingTiers = [];
			$form.optionGroups = [];
		}
	});

	function addComponentLine() {
		if (linkableItems.length === 0) return;
		const unused =
			linkableItems.find((cand) => !($form.components ?? []).some((c: any) => c.itemId === cand.id)) ??
			linkableItems[0];
		$form.components = [...($form.components ?? []), { itemId: unused.id, quantity: 1 }];
		$form.directStock = null;
		$form.directCost = null;
	}

	function removeComponentLine(index: number) {
		$form.components = ($form.components ?? []).filter((_: any, i: number) => i !== index);
		if ($form.components.length === 0) {
			$form.defaultFulfillmentMode = 'stock';
		}
	}

	const tracksDirectStock = $derived(
		($form.components?.length ?? 0) === 0 &&
			$form.directStock !== null &&
			$form.directStock !== undefined
	);

	function toggleDirectStock(enabled: boolean) {
		$form.directStock = enabled ? 0 : null;
	}

	const estimatedCost = $derived(
		($form.components?.length ?? 0) > 0
			? calculateComponentsRecipeCost($form.components, linkableItems, recipeSummaries)
			: typeof $form.directCost === 'number' &&
				  Number.isFinite($form.directCost) &&
				  $form.directCost > 0
				? $form.directCost
				: 0
	);

	const projectedMargin = $derived((Number($form.salePrice) || 0) - estimatedCost);
	const projectedMarginPct = $derived(
		(Number($form.salePrice) || 0) > 0
			? Math.round((projectedMargin / Number($form.salePrice)) * 100)
			: 0
	);

	function handleDirectCostInput(rawValue: string) {
		const trimmed = rawValue.trim();
		if (!trimmed) {
			$form.directCost = null;
			return;
		}
		const parsed = Number(trimmed);
		$form.directCost = Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
	}

	const activeStepMeta = $derived(STEPS[currentStep - 1]);
	const canNavigateStep = $derived(mode === 'edit' || Boolean(($form.name ?? '').trim()));
	const formAction = $derived(mode === 'create' ? '?/createSalesProduct' : '?/updateSalesProduct');
</script>

<div class="mx-auto w-full max-w-6xl space-y-5">
	<!-- Stepper superior estilo Onboarding -->
	<div class="rounded-2xl border border-border bg-card p-4 sm:p-5 shadow-2xs space-y-4">
		<div class="flex flex-wrap items-center justify-between gap-2">
			<div class="flex items-center gap-2 min-w-0">
				<span class="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-bold text-primary">
					Paso {currentStep} de 4
				</span>
				<Badge variant="secondary" class="font-mono text-xs">{productCode}</Badge>
				{#if ($form.components?.length ?? 0) > 1}
					<Badge variant="outline" class="text-xs">Combo</Badge>
				{/if}
			</div>

			<Button
				type="button"
				variant="ghost"
				size="sm"
				href="/products"
				class="h-8 gap-1.5 text-xs text-muted-foreground hover:text-foreground"
			>
				<ArrowLeft class="size-3.5" />
				<span>Volver al catálogo</span>
			</Button>
		</div>

		<div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
			{#each STEPS as s (s.step)}
				{@const disabled = s.step > 1 && !canNavigateStep}
				{@const countBadge =
					s.step === 3
						? ` (${($form.pricingTiers ?? []).length})`
						: s.step === 4
							? ` (${($form.optionGroups ?? []).length})`
							: ''}
				<button
					type="button"
					{disabled}
					onclick={() => (currentStep = s.step)}
					class="flex flex-col gap-1.5 rounded-xl border p-2.5 text-left transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed {currentStep ===
					s.step
						? 'border-primary/50 bg-primary/5'
						: 'border-border/70 bg-background hover:bg-muted/40'}"
				>
					<div
						class="h-1.5 w-full rounded-full transition-colors {currentStep >= s.step
							? 'bg-primary'
							: 'bg-muted'}"
					></div>
					<span
						class="text-xs truncate {currentStep === s.step
							? 'text-primary font-semibold'
							: 'text-muted-foreground font-medium'}"
					>
						{s.shortLabel}{countBadge}
					</span>
				</button>
			{/each}
		</div>
	</div>

	<!-- Layout principal: Formulario espacioso + Vista previa en vivo -->
	<form method="POST" action={formAction} use:enhance class="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
		<div class="lg:col-span-8 rounded-2xl border border-border bg-card shadow-2xs overflow-hidden">
			<div class="border-b border-border px-5 py-4 sm:px-6">
				<h2 class="text-lg font-bold text-foreground">{activeStepMeta.title}</h2>
				<p class="text-xs text-muted-foreground mt-0.5">{activeStepMeta.subtitle}</p>
			</div>

			<div class="p-5 sm:p-6 space-y-5">
				{#if currentStep === 1}
					<ProductWizardIdentityStep
						{mode}
						{linkableItems}
						bind:name={$form.name}
						bind:isActive={$form.isActive}
						bind:components={$form.components}
						bind:defaultFulfillmentMode={$form.defaultFulfillmentMode}
						bind:directStock={$form.directStock}
						{tracksDirectStock}
						nameError={$errors.name}
						componentsError={$errors.components}
						onAddComponent={addComponentLine}
						onRemoveComponent={removeComponentLine}
						onToggleDirectStock={toggleDirectStock}
					/>
				{:else if currentStep === 2}
					<ProductWizardPricingStep
						hasComponents={($form.components?.length ?? 0) > 0}
						bind:salePrice={$form.salePrice}
						directCost={$form.directCost}
						bind:isShortcut={$form.isShortcut}
						bind:description={$form.description}
						salePriceError={$errors.salePrice}
						directCostError={$errors.directCost}
						descriptionError={$errors.description}
						onDirectCostInput={handleDirectCostInput}
					/>
				{:else if currentStep === 3}
					<ProductWizardTiersStep
						salePrice={$form.salePrice}
						bind:pricingTiers={$form.pricingTiers}
					/>
				{:else}
					<ProductOptionGroupsEditor
						bind:optionGroups={$form.optionGroups}
						{linkableItems}
					/>
				{/if}
			</div>

			<!-- Footer de navegación entre pasos y guardado -->
			<div class="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-muted/20 px-5 sm:px-6 py-4">
				{#if currentStep === 1}
					<Button type="button" variant="outline" href="/products">
						Cancelar
					</Button>
				{:else}
					<Button
						type="button"
						variant="outline"
						class="gap-1.5 cursor-pointer"
						onclick={() => (currentStep = (currentStep - 1) as WizardStep)}
					>
						<ArrowLeft class="size-4" />
						<span>Anterior</span>
					</Button>
				{/if}

				<div class="flex items-center gap-2">
					{#if currentStep < 4}
						<Button
							type="button"
							variant={mode === 'create' && currentStep === 1 ? 'default' : 'outline'}
							disabled={!canNavigateStep}
							class="gap-1.5 cursor-pointer"
							onclick={() => (currentStep = (currentStep + 1) as WizardStep)}
						>
							<span>Siguiente</span>
							<ArrowRight class="size-4" />
						</Button>
					{/if}

					{#if mode === 'edit' || currentStep >= 2}
						<Button type="submit" disabled={$submitting || !($form.name ?? '').trim()} class="gap-1.5 cursor-pointer">
							<Check class="size-4" />
							<span>
								{$submitting
									? 'Guardando...'
									: mode === 'create'
										? currentStep === 4
											? 'Guardar Producto'
											: 'Guardar'
										: 'Guardar Cambios'}
							</span>
						</Button>
					{/if}
				</div>
			</div>
		</div>

		<ProductWizardSummary
			{mode}
			{productCode}
			name={$form.name ?? ''}
			description={$form.description ?? ''}
			isActive={Boolean($form.isActive)}
			isShortcut={Boolean($form.isShortcut)}
			salePrice={Number($form.salePrice) || 0}
			{estimatedCost}
			{projectedMargin}
			{projectedMarginPct}
			componentsCount={$form.components?.length ?? 0}
			{tracksDirectStock}
			directStock={$form.directStock ?? null}
			pricingTiersCount={($form.pricingTiers ?? []).length}
			optionGroupsCount={($form.optionGroups ?? []).length}
		/>
	</form>
</div>
