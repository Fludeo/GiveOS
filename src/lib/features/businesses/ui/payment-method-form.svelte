<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import ClipboardCheck from '@lucide/svelte/icons/clipboard-check';
	import Info from '@lucide/svelte/icons/info';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import Lock from '@lucide/svelte/icons/lock';
	import Zap from '@lucide/svelte/icons/zap';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import {
		PAYMENT_CONFIRMATION_LABELS,
		PAYMENT_METHOD_TYPES,
		PAYMENT_METHOD_TYPE_META,
		type PaymentMethodType
	} from '../domain/commerce-methods.entity';
	import { applyPaymentTypeChange, type PaymentDraft } from './commerce-methods-drafts';

	let {
		mode,
		idPrefix,
		draft = $bindable(),
		isSaving,
		onCancel,
		onSubmit
	}: {
		mode: 'create' | 'edit';
		idPrefix: string;
		draft: PaymentDraft;
		isSaving: boolean;
		onCancel: () => void;
		onSubmit: () => void;
	} = $props();

	const payMeta = $derived(PAYMENT_METHOD_TYPE_META[draft.type]);
</script>

<div
	class={mode === 'create'
		? 'rounded-xl border border-secondary/30 bg-secondary/5 p-4 space-y-4'
		: 'border-t border-border bg-muted/20 p-4 space-y-3.5'}
>
	{#if mode === 'create'}
		<div class="space-y-1.5">
			<Label class="text-xs font-semibold">Tipo de pago</Label>
			<div class="flex flex-wrap gap-1.5">
				{#each PAYMENT_METHOD_TYPES as typeOption (typeOption)}
					<button
						type="button"
						onclick={() => applyPaymentTypeChange(draft, typeOption, true)}
						class="h-9 sm:h-8 rounded-lg border px-3 text-xs font-medium transition-colors cursor-pointer {draft.type ===
						typeOption
							? 'border-primary bg-primary text-primary-foreground shadow-2xs'
							: 'border-border bg-background text-muted-foreground hover:text-foreground'}"
					>
						{PAYMENT_METHOD_TYPE_META[typeOption].shortLabel}
					</button>
				{/each}
			</div>
		</div>
	{/if}

	<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
		<div class="space-y-1.5 {mode === 'create' ? 'sm:col-span-2' : ''}">
			<Label for="{idPrefix}-name">Nombre visible</Label>
			<Input
				id="{idPrefix}-name"
				bind:value={draft.name}
				placeholder={mode === 'create'
					? 'Ej. Transferencia Galicia, Link Mercado Pago...'
					: undefined}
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
						applyPaymentTypeChange(draft, e.currentTarget.value as PaymentMethodType, false)}
					class="flex h-10 sm:h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-base sm:text-sm shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
				>
					{#each PAYMENT_METHOD_TYPES as typeOption (typeOption)}
						<option value={typeOption}>
							{PAYMENT_METHOD_TYPE_META[typeOption].label}
						</option>
					{/each}
				</select>
			</div>
		{/if}

		<!-- Regla de confirmación -->
		<div class="sm:col-span-2 rounded-xl border border-border bg-background p-3.5 space-y-2">
			<div class="flex flex-wrap items-center justify-between gap-2">
				<span class="text-xs font-semibold text-foreground">Confirmación de pedido</span>
				{#if payMeta.confirmationModeLocked}
					<span class="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
						<Lock class="size-2.5" />
						<span>Regla fija</span>
					</span>
				{/if}
			</div>

			{#if payMeta.confirmationModeLocked}
				<div
					class="flex items-start gap-2 rounded-lg px-3 py-2 text-xs {draft.confirmationMode ===
					'automatic'
						? 'bg-success/15 text-foreground'
						: 'bg-tertiary/25 text-tertiary-foreground dark:bg-tertiary/15 dark:text-tertiary'}"
				>
					{#if draft.confirmationMode === 'automatic'}
						<Zap class="size-4 shrink-0 text-success mt-0.5" />
					{:else}
						<ClipboardCheck class="size-4 shrink-0 mt-0.5" />
					{/if}
					<div class="space-y-0.5">
						<p class="font-semibold">
							{PAYMENT_CONFIRMATION_LABELS[draft.confirmationMode]}
						</p>
						<p class="text-[11px] opacity-90">{payMeta.confirmationNote}</p>
					</div>
				</div>
			{:else}
				<div class="grid grid-cols-2 gap-1.5 rounded-lg border border-input bg-muted/20 p-1">
					<button
						type="button"
						onclick={() => (draft.confirmationMode = 'manual')}
						class="h-9 sm:h-8 rounded-md text-xs font-medium transition-colors cursor-pointer flex items-center justify-center gap-1.5 {draft.confirmationMode ===
						'manual'
							? 'bg-background text-foreground shadow-xs font-semibold'
							: 'text-muted-foreground hover:text-foreground'}"
					>
						<ClipboardCheck class="size-3.5" />
						<span>Comprobación manual</span>
					</button>
					<button
						type="button"
						onclick={() => (draft.confirmationMode = 'automatic')}
						class="h-9 sm:h-8 rounded-md text-xs font-medium transition-colors cursor-pointer flex items-center justify-center gap-1.5 {draft.confirmationMode ===
						'automatic'
							? 'bg-background text-foreground shadow-xs font-semibold'
							: 'text-muted-foreground hover:text-foreground'}"
					>
						<Zap class="size-3.5 text-success" />
						<span>Automática</span>
					</button>
				</div>
			{/if}
		</div>

		{#if draft.type === 'bank_transfer'}
			<div class="space-y-1.5">
				<Label for="{idPrefix}-alias">Alias</Label>
				<Input
					id="{idPrefix}-alias"
					bind:value={draft.alias}
					placeholder="Ej. minegocio.mp"
					class="h-10 sm:h-9 font-mono text-base sm:text-sm"
				/>
			</div>
			<div class="space-y-1.5">
				<Label for="{idPrefix}-cbu">CBU / CVU</Label>
				<Input
					id="{idPrefix}-cbu"
					bind:value={draft.cbuCvu}
					placeholder="22 dígitos"
					inputmode="numeric"
					class="h-10 sm:h-9 font-mono text-base sm:text-sm"
				/>
			</div>
			<div class="space-y-1.5">
				<Label for="{idPrefix}-holder">Titular de la cuenta</Label>
				<Input
					id="{idPrefix}-holder"
					bind:value={draft.accountHolder}
					placeholder="Nombre y apellido o razón social"
					class="h-10 sm:h-9 text-base sm:text-sm"
				/>
			</div>
			<div class="space-y-1.5">
				<Label for="{idPrefix}-bank">Banco o billetera</Label>
				<Input
					id="{idPrefix}-bank"
					bind:value={draft.bankName}
					placeholder="Ej. Mercado Pago, Galicia, Santander"
					class="h-10 sm:h-9 text-base sm:text-sm"
				/>
			</div>
		{:else if payMeta.futureFlowHint}
			<div class="sm:col-span-2 flex items-start gap-2 rounded-lg border border-dashed border-border bg-background/70 px-3 py-2.5 text-xs text-muted-foreground">
				<Info class="size-4 shrink-0 text-primary mt-0.5" />
				<span>{payMeta.futureFlowHint}</span>
			</div>
		{/if}

		<div class="sm:col-span-2 space-y-1.5">
			<Label for="{idPrefix}-instructions">Instrucciones para el cliente / bot</Label>
			<textarea
				id="{idPrefix}-instructions"
				rows={2}
				bind:value={draft.instructions}
				placeholder="Ej. Enviar comprobante por este chat indicando tu nombre."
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
