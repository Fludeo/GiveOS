<script lang="ts">
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import ShoppingCart from '@lucide/svelte/icons/shopping-cart';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Check from '@lucide/svelte/icons/check';
	import type { PaymentStatus } from '#lib/features/orders/domain/order.entity';
	import CustomerPicker from '#lib/features/customers/ui/customer-picker.svelte';
	import { formatCurrency, type DraftOrderLine } from '../../_components/utils';
	import PosCartLines from './pos-cart-lines.svelte';
	import PosCartPaymentSection from './pos-cart-payment-section.svelte';

	let {
		activeBusinessId,
		draftLines = $bindable(),
		draftCustomerId = $bindable(null),
		draftCustomerName = $bindable(),
		draftCustomerPhone = $bindable(''),
		draftPaymentStatus = $bindable(),
		draftPaidAmount = $bindable(),
		draftDeliveryDate = $bindable(),
		draftNotes = $bindable(),
		draftTransactionId = $bindable(),
		draftCreateAsUnconfirmed = $bindable(),
		isSubmitting = false,
		isMobileDrawer = false,
		saleMode = 'order',
		onChangeSaleMode,
		canToggleLineFulfillment,
		onToggleLineFulfillment,
		canIncrementLine,
		onChangeLineQuantity,
		onRemoveLine,
		onClearCart
	}: {
		activeBusinessId: string;
		draftLines: DraftOrderLine[];
		draftCustomerId?: string | null;
		draftCustomerName: string;
		draftCustomerPhone?: string;
		draftPaymentStatus: PaymentStatus;
		draftPaidAmount: number;
		draftDeliveryDate: string;
		draftNotes: string;
		draftTransactionId: string;
		draftCreateAsUnconfirmed: boolean;
		isSubmitting?: boolean;
		isMobileDrawer?: boolean;
		saleMode?: 'immediate' | 'order';
		onChangeSaleMode?: (mode: 'immediate' | 'order') => void;
		canToggleLineFulfillment?: (index: number) => boolean;
		onToggleLineFulfillment?: (index: number) => void;
		canIncrementLine?: (index: number) => boolean;
		onChangeLineQuantity: (index: number, delta: number) => void;
		onRemoveLine: (index: number) => void;
		onClearCart?: () => void;
	} = $props();

	const draftImmediateAmount = $derived(
		draftLines
			.filter((l) => l.fulfillmentType === 'immediate')
			.reduce((sum, l) => sum + (l.quantity > 0 ? l.quantity : 0) * (l.unitPrice >= 0 ? l.unitPrice : 0), 0)
	);
	const draftPreorderAmount = $derived(
		draftLines
			.filter((l) => l.fulfillmentType === 'preorder')
			.reduce((sum, l) => sum + (l.quantity > 0 ? l.quantity : 0) * (l.unitPrice >= 0 ? l.unitPrice : 0), 0)
	);
	const draftTotalAmount = $derived(draftImmediateAmount + draftPreorderAmount);
	const draftHasImmediate = $derived(draftImmediateAmount > 0);
	const draftHasPreorder = $derived(draftPreorderAmount > 0);
	const draftIsMixed = $derived(draftHasImmediate && draftHasPreorder);

	$effect(() => {
		if (draftPaymentStatus === 'paid') {
			draftPaidAmount = Number(draftTotalAmount.toFixed(2));
		} else if (draftPaymentStatus === 'pending') {
			draftPaidAmount = draftHasImmediate ? Number(draftImmediateAmount.toFixed(2)) : 0;
		} else if (draftPaymentStatus === 'partially_paid') {
			if (draftHasImmediate && draftPaidAmount < draftImmediateAmount) {
				draftPaidAmount = Number(draftImmediateAmount.toFixed(2));
			}
		}
	});

	const serializedDraftLines = $derived(
		JSON.stringify(
			draftLines.map((l) => ({
				salesProductId: l.salesProductId,
				quantity: Number(l.quantity),
				unitPrice: Number(l.unitPrice),
				fulfillmentType: l.fulfillmentType,
				notes: l.notes.trim() || null
			}))
		)
	);
</script>

<input type="hidden" name="businessId" value={activeBusinessId} />
<input type="hidden" name="customerId" value={draftCustomerId ?? ''} />
<input type="hidden" name="customerName" value={draftCustomerName} />
<input type="hidden" name="customerPhone" value={draftCustomerPhone} />
<input type="hidden" name="deliveryDate" value={draftDeliveryDate} />
<input type="hidden" name="paymentStatus" value={draftPaymentStatus} />
<input type="hidden" name="paidAmount" value={draftPaidAmount} />
<input type="hidden" name="notes" value={draftNotes} />
<input type="hidden" name="transactionId" value={draftTransactionId} />
<input type="hidden" name="status" value={draftCreateAsUnconfirmed ? 'unconfirmed' : 'pending'} />
<input type="hidden" name="linesJson" value={serializedDraftLines} />

<!-- Header Comanda (solo visible en Desktop, el Drawer Mobile ya tiene el suyo) -->
{#if !isMobileDrawer}
	<div class="flex items-center justify-between border-b border-border pb-3">
		<div class="flex items-center gap-2">
			<ShoppingCart class="size-5 text-primary" />
			<h3 class="text-base font-bold text-foreground">
				Orden de Compra
			</h3>
		</div>
		<div class="flex items-center gap-2">
			<span class="rounded-full bg-primary/10 px-2.5 py-0.5 font-mono text-xs font-bold text-primary">
				{draftLines.length} {draftLines.length === 1 ? 'producto' : 'productos'}
			</span>
			{#if draftLines.length > 0 && onClearCart}
				<button
					type="button"
					onclick={onClearCart}
					class="inline-flex items-center gap-1 rounded-lg border border-destructive/20 bg-destructive/10 px-2 py-0.5 text-xs font-semibold text-destructive hover:bg-destructive hover:text-white transition-all cursor-pointer active:scale-95"
					title="Vaciar comanda completa"
				>
					<Trash2 class="size-3" />
					<span>Vaciar</span>
				</button>
			{/if}
		</div>
	</div>
{/if}

{#if onChangeSaleMode}
	<div class="grid grid-cols-2 gap-1 rounded-xl border border-border bg-muted/30 p-0.5">
		<button
			type="button"
			onclick={() => onChangeSaleMode('order')}
			class="rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-all cursor-pointer {saleMode === 'order'
				? 'bg-background text-foreground shadow-2xs'
				: 'text-muted-foreground hover:text-foreground'}"
		>
			Pedido / Encargo
		</button>
		<button
			type="button"
			onclick={() => onChangeSaleMode('immediate')}
			class="rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-all cursor-pointer {saleMode === 'immediate'
				? 'bg-emerald-600 text-white shadow-2xs'
				: 'text-muted-foreground hover:text-foreground'}"
		>
			Venta Inmediata
		</button>
	</div>
{/if}

<PosCartLines
	{draftLines}
	{isMobileDrawer}
	{canToggleLineFulfillment}
	{onToggleLineFulfillment}
	{canIncrementLine}
	{onChangeLineQuantity}
	{onRemoveLine}
/>

<!-- Datos del Cliente -->
<div class="border-t border-border pt-4">
	<CustomerPicker
		businessId={activeBusinessId}
		bind:customerId={draftCustomerId}
		bind:customerName={draftCustomerName}
		bind:customerPhone={draftCustomerPhone}
		inputId={isMobileDrawer ? 'pos-mobile-customer' : 'pos-desktop-customer'}
	/>
</div>

<PosCartPaymentSection
	bind:draftPaymentStatus
	bind:draftPaidAmount
	{draftImmediateAmount}
	{draftPreorderAmount}
	{draftTotalAmount}
	{draftHasImmediate}
	{draftHasPreorder}
	{draftIsMixed}
/>

<!-- Comprobante / Transacción y Estado Inicial -->
<div class="space-y-3 border-t border-border pt-4">
	<div class="space-y-1.5">
		<div class="flex items-center justify-between">
			<Label for={isMobileDrawer ? 'pos-mobile-transaction' : 'pos-desktop-transaction'} class="text-xs font-semibold">ID de Transacción / Comprobante</Label>
			<span class="text-[10px] text-muted-foreground">Opcional</span>
		</div>
		<Input
			id={isMobileDrawer ? 'pos-mobile-transaction' : 'pos-desktop-transaction'}
			bind:value={draftTransactionId}
			placeholder="Ej. TRANS-12345, Ticket #, etc."
			class="h-10 sm:h-9 text-base sm:text-xs font-mono"
		/>
	</div>

	<div class="rounded-xl border border-border bg-muted/20 p-3 space-y-1.5">
		<label class="flex items-start gap-2.5 cursor-pointer">
			<input
				type="checkbox"
				bind:checked={draftCreateAsUnconfirmed}
				class="size-4 mt-0.5 rounded border-border text-secondary focus:ring-secondary accent-secondary cursor-pointer"
			/>
			<div class="space-y-0.5">
				<span class="block text-xs font-bold text-foreground">
					Guardar como "Por Confirmar"
				</span>
				<span class="block text-[11px] text-muted-foreground leading-tight">
					Se contabiliza en el listado pero queda pendiente de validación por caja. No descuenta stock ni compromete insumos hasta su confirmación.
				</span>
			</div>
		</label>
	</div>
</div>

<!-- Totales y Confirmación Final (Sticky en Drawer Mobile) -->
<div
	class="border-t border-border pt-3.5 space-y-3 {isMobileDrawer
		? 'sticky bottom-0 -mx-5 bg-card/95 px-5 pb-[calc(1rem+env(safe-area-inset-bottom))] backdrop-blur-md shadow-[0_-4px_16px_-4px_rgba(0,0,0,0.1)]'
		: 'pt-4'}"
>
	<div class="flex items-center justify-between">
		<span class="text-xs text-muted-foreground">Total de la Orden</span>
		<span class="font-mono text-xl font-bold text-foreground">
			{formatCurrency(draftTotalAmount)}
		</span>
	</div>

	<Button
		type="submit"
		disabled={draftLines.length === 0 || isSubmitting}
		variant={draftCreateAsUnconfirmed ? 'secondary' : 'default'}
		class="w-full h-12 text-sm font-bold gap-2 shadow-md cursor-pointer"
	>
		<Check class="size-5" />
		{#if draftCreateAsUnconfirmed}
			<span>Guardar Por Confirmar ({formatCurrency(draftTotalAmount)})</span>
		{:else}
			<span>Confirmar Orden ({formatCurrency(draftTotalAmount)})</span>
		{/if}
	</Button>
</div>
