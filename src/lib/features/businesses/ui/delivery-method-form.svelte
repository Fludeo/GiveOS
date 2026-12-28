<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import { Switch } from '#lib/components/ui/switch';
	import {
		DELIVERY_METHOD_COST_MODES,
		DELIVERY_METHOD_TYPES,
		DELIVERY_METHOD_TYPE_META,
		type DeliveryMethodType
	} from '../domain/commerce-methods.entity';
	import { applyDeliveryTypeChange, type DeliveryDraft } from './commerce-methods-drafts';

	let {
		mode,
		idPrefix,
		currencySymbol,
		draft = $bindable(),
		isSaving,
		onCancel,
		onSubmit
	}: {
		mode: 'create' | 'edit';
		idPrefix: string;
		currencySymbol: string;
		draft: DeliveryDraft;
		isSaving: boolean;
		onCancel: () => void;
		onSubmit: () => void;
	} = $props();

	const locationSpanClass = $derived(
		(mode === 'create' && draft.costMode !== 'fixed') ||
			(mode === 'edit' && draft.costMode === 'fixed')
			? 'sm:col-span-2'
			: ''
	);
</script>

<div
	class={mode === 'create'
		? 'rounded-xl border border-primary/30 bg-primary/5 p-4 space-y-4'
		: 'border-t border-border bg-muted/20 p-4 space-y-3.5'}
>
	{#if mode === 'create'}
		<div class="space-y-1.5">
			<Label class="text-xs font-semibold">Tipo de entrega</Label>
			<div class="flex flex-wrap gap-1.5">
				{#each DELIVERY_METHOD_TYPES as typeOption (typeOption)}
					<button
						type="button"
						onclick={() => applyDeliveryTypeChange(draft, typeOption, true)}
						class="h-9 sm:h-8 rounded-lg border px-3 text-xs font-medium transition-colors cursor-pointer {draft.type ===
						typeOption
							? 'border-primary bg-primary text-primary-foreground shadow-2xs'
							: 'border-border bg-background text-muted-foreground hover:text-foreground'}"
					>
						{DELIVERY_METHOD_TYPE_META[typeOption].label}
					</button>
				{/each}
			</div>
		</div>
	{/if}

	<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
		<div class="space-y-1.5">
			<Label for="{idPrefix}-name">Nombre visible</Label>
			<Input
				id="{idPrefix}-name"
				bind:value={draft.name}
				placeholder={mode === 'create' ? 'Ej. Punto de encuentro Centro' : undefined}
				class="h-10 sm:h-9 text-base sm:text-sm"
			/>
		</div>

		{#if mode === 'edit'}
			<div class="space-y-1.5">
				<Label for="{idPrefix}-type">Tipo</Label>
				<select
					id="{idPrefix}-type"
					value={draft.type}
					onchange={(e) =>
						applyDeliveryTypeChange(draft, e.currentTarget.value as DeliveryMethodType, false)}
					class="flex h-10 sm:h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-base sm:text-sm shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
				>
					{#each DELIVERY_METHOD_TYPES as typeOption (typeOption)}
						<option value={typeOption}>
							{DELIVERY_METHOD_TYPE_META[typeOption].label}
						</option>
					{/each}
				</select>
			</div>
		{/if}

		<div class="space-y-1.5">
			<Label>Costo</Label>
			<div class="grid grid-cols-3 gap-1 rounded-lg border border-input bg-background p-1">
				{#each DELIVERY_METHOD_COST_MODES as costOption (costOption)}
					<button
						type="button"
						onclick={() => (draft.costMode = costOption)}
						class="h-8 sm:h-7 rounded-md text-xs font-medium transition-colors cursor-pointer {draft.costMode ===
						costOption
							? 'bg-primary text-primary-foreground'
							: 'text-muted-foreground hover:text-foreground'}"
					>
						{costOption === 'free' ? 'Gratis' : costOption === 'fixed' ? 'Fijo' : 'Coordinar'}
					</button>
				{/each}
			</div>
		</div>

		{#if draft.costMode === 'fixed'}
			<div class="space-y-1.5">
				<Label for="{idPrefix}-cost">Monto fijo ({currencySymbol})</Label>
				<Input
					id="{idPrefix}-cost"
					type="number"
					min="0"
					step="0.01"
					inputmode="decimal"
					bind:value={draft.costInput}
					placeholder="0"
					class="h-10 sm:h-9 font-mono text-base sm:text-sm"
				/>
			</div>
		{/if}

		<div class="space-y-1.5 {locationSpanClass}">
			<Label for="{idPrefix}-location">
				{DELIVERY_METHOD_TYPE_META[draft.type].locationLabel}
			</Label>
			<Input
				id="{idPrefix}-location"
				bind:value={draft.locationOrZone}
				placeholder={DELIVERY_METHOD_TYPE_META[draft.type].locationPlaceholder}
				class="h-10 sm:h-9 text-base sm:text-sm"
			/>
		</div>

		<div class="sm:col-span-2 flex items-center justify-between rounded-lg border border-border bg-background px-3 py-2.5">
			<div class="space-y-0.5 pr-3">
				<p class="text-xs font-semibold text-foreground">Solicitar dirección al cliente</p>
				<p class="text-[11px] text-muted-foreground">
					{#if mode === 'create'}
						Indica al bot y a la tienda si hace falta pedir calle, altura y piso.
					{:else}
						Si está activo, se indicará al bot y al cliente que complete dirección de envío.
					{/if}
				</p>
			</div>
			<Switch
				checked={draft.requiresAddress}
				onchange={(checked) => (draft.requiresAddress = checked)}
				aria-label="Solicitar dirección al cliente"
			/>
		</div>

		<div class="sm:col-span-2 space-y-1.5">
			<Label for="{idPrefix}-instructions">
				{mode === 'create'
					? 'Instrucciones opcionales'
					: 'Instrucciones para el cliente / bot'}
			</Label>
			<textarea
				id="{idPrefix}-instructions"
				rows={2}
				bind:value={draft.instructions}
				placeholder={mode === 'create'
					? 'Ej. Entregas de 14 a 19 hs. Avisar por WhatsApp al llegar.'
					: 'Horarios de retiro, demora estimada, requisitos, etc.'}
				class="flex w-full rounded-md border border-input bg-background px-3 py-2 text-base sm:text-sm shadow-xs placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
			></textarea>
		</div>
	</div>

	<div class="flex flex-wrap justify-end gap-2">
		<Button
			type="button"
			variant="outline"
			size="sm"
			class="h-10 sm:h-9 cursor-pointer"
			onclick={onCancel}
		>
			Cancelar
		</Button>
		<Button
			type="button"
			size="sm"
			disabled={isSaving}
			class="h-10 sm:h-9 gap-1.5 cursor-pointer"
			onclick={onSubmit}
		>
			{#if isSaving}
				<LoaderCircle class="size-4 animate-spin" />
			{:else}
				<Check class="size-4" />
			{/if}
			<span>{mode === 'create' ? 'Crear método' : 'Guardar cambios'}</span>
		</Button>
	</div>
</div>
