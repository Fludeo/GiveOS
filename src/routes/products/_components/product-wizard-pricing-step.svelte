<script lang="ts">
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import Star from '@lucide/svelte/icons/star';

	interface Props {
		hasComponents: boolean;
		salePrice: number;
		directCost: number | null;
		isShortcut: boolean;
		description: string;
		salePriceError?: unknown;
		directCostError?: unknown;
		descriptionError?: unknown;
		onDirectCostInput: (rawValue: string) => void;
	}

	let {
		hasComponents,
		salePrice = $bindable(),
		directCost,
		isShortcut = $bindable(),
		description = $bindable(),
		salePriceError,
		directCostError,
		descriptionError,
		onDirectCostInput
	}: Props = $props();
</script>

<!-- PASO 2: Precio, Costo, Atajo y Descripción -->
<div class="grid grid-cols-1 gap-4 {!hasComponents ? 'sm:grid-cols-2' : ''}">
	<div class="space-y-2">
		<Label for="sp-step-price">Precio de Venta ($)</Label>
		<Input
			id="sp-step-price"
			name="salePrice"
			type="number"
			step="any"
			min="0"
			bind:value={salePrice}
			class="h-11 font-mono text-xl font-bold"
			placeholder="0.00"
			required
			autofocus
		/>
		{#if salePriceError}
			<p class="text-xs text-destructive">{salePriceError}</p>
		{/if}
	</div>

	{#if !hasComponents}
		<div class="space-y-2">
			<Label for="sp-step-cost">Precio de Costo ($)</Label>
			<Input
				id="sp-step-cost"
				name="directCost"
				type="number"
				step="any"
				min="0"
				value={directCost ?? ''}
				oninput={(e) => onDirectCostInput(e.currentTarget.value)}
				class="h-11 font-mono text-base"
				placeholder="Opcional"
			/>
			{#if directCostError}
				<p class="text-xs text-destructive">{directCostError}</p>
			{/if}
		</div>
	{/if}
</div>

<label class="flex items-center gap-2.5 rounded-xl border border-border bg-muted/20 p-4 cursor-pointer">
	<input
		type="checkbox"
		bind:checked={isShortcut}
		class="size-4 rounded border-input text-amber-500 focus:ring-amber-500"
	/>
	<span class="flex items-center gap-1.5 text-xs font-semibold text-foreground">
		<Star
			class="size-3.5 {isShortcut
				? 'fill-amber-500 text-amber-500'
				: 'text-muted-foreground'}"
		/>
		Fijar como atajo rápido en la pantalla de ventas
	</span>
</label>

<div class="space-y-2">
	<Label for="sp-step-desc">Descripción (opcional)</Label>
	<Input
		id="sp-step-desc"
		name="description"
		bind:value={description}
		placeholder="Ej. Incluye vela y cartel"
		class="h-10"
	/>
	{#if descriptionError}
		<p class="text-xs text-destructive">{descriptionError}</p>
	{/if}
</div>
