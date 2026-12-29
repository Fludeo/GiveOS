<script lang="ts">
	import {
		PAYMENT_CONFIRMATION_LABELS,
		formatBankDetailsSummary,
		formatDeliveryCostLabel,
		type DeliveryMethod,
		type PaymentMethod
	} from '#lib/features/businesses/domain/commerce-methods.entity';
	import { ModalShell } from '#lib/components/ui/modal-shell';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import ShoppingBag from '@lucide/svelte/icons/shopping-bag';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import X from '@lucide/svelte/icons/x';
	import Minus from '@lucide/svelte/icons/minus';
	import Plus from '@lucide/svelte/icons/plus';
	import MessageCircle from '@lucide/svelte/icons/message-circle';
	import type { StoreCartItem } from './store-types';

	let {
		open,
		cartItems,
		cartTotalUnits,
		cartTotalAmount,
		deliveryFee,
		cartGrandTotal,
		currency,
		deliveryMethods,
		paymentMethods,
		selectedDeliveryMethodId = $bindable(''),
		selectedPaymentMethodId = $bindable(''),
		customerName = $bindable(''),
		orderNote = $bindable(''),
		selectedDeliveryMethod,
		selectedPaymentMethod,
		cartWhatsAppUrl,
		formatPrice,
		onSetCartQty,
		onClearCart,
		onWhatsAppOrderSent,
		onClose
	}: {
		open: boolean;
		cartItems: StoreCartItem[];
		cartTotalUnits: number;
		cartTotalAmount: number;
		deliveryFee: number;
		cartGrandTotal: number;
		currency: string;
		deliveryMethods: DeliveryMethod[];
		paymentMethods: PaymentMethod[];
		selectedDeliveryMethodId?: string;
		selectedPaymentMethodId?: string;
		customerName?: string;
		orderNote?: string;
		selectedDeliveryMethod: DeliveryMethod | null;
		selectedPaymentMethod: PaymentMethod | null;
		cartWhatsAppUrl: string;
		formatPrice: (amount: number) => string;
		onSetCartQty: (productId: string, nextQty: number) => void;
		onClearCart: () => void;
		onWhatsAppOrderSent: () => void;
		onClose: () => void;
	} = $props();
</script>

<!-- Bottom-Sheet / Modal de Resumen del Pedido antes de enviar a WhatsApp -->
<ModalShell
	open={open && cartItems.length > 0}
	{onClose}
	size="md"
	labelledBy="store-cart-title"
	closeLabel="Cerrar resumen de pedido"
	panelClass="max-h-[88dvh]"
>
	{#snippet header()}
		<div class="flex items-center justify-between gap-3 border-b border-border px-5 py-4">
			<div class="flex items-center gap-2">
				<ShoppingBag class="size-5 text-primary" />
				<h2 id="store-cart-title" class="text-base font-bold text-foreground">
					Tu pedido ({cartTotalUnits})
				</h2>
			</div>
			<div class="flex items-center gap-1">
				<Button
					type="button"
					variant="ghost"
					size="sm"
					class="h-8 px-2 text-xs text-muted-foreground hover:text-destructive gap-1 cursor-pointer"
					onclick={onClearCart}
				>
					<Trash2 class="size-3.5" />
					<span>Vaciar</span>
				</Button>
				<Button
					type="button"
					variant="ghost"
					size="icon"
					class="size-8 text-muted-foreground hover:text-foreground cursor-pointer"
					onclick={onClose}
					aria-label="Cerrar"
				>
					<X class="size-4" />
				</Button>
			</div>
		</div>
	{/snippet}

	<div class="flex-1 min-h-0 overflow-y-auto px-5">
		<div class="divide-y divide-border">
			{#each cartItems as item (item.product.id)}
				<div class="py-3.5 flex items-center justify-between gap-3">
					<div class="min-w-0 flex-1">
						<p class="text-sm font-semibold text-foreground truncate">{item.product.name}</p>
						<p class="text-xs text-muted-foreground font-mono">
							{formatPrice(item.unitPrice)} c/u
							{#if item.discountPct > 0}
								<span class="text-emerald-700 dark:text-emerald-400 font-semibold">
									(-{item.discountPct}%)
								</span>
							{/if}
						</p>
					</div>

					<div class="flex items-center gap-1.5 shrink-0">
						<button
							type="button"
							onclick={() => onSetCartQty(item.product.id, item.quantity - 1)}
							class="inline-flex size-9 sm:size-8 items-center justify-center rounded-lg border border-border bg-background text-foreground hover:bg-muted cursor-pointer"
							aria-label="Restar 1 unidad"
						>
							<Minus class="size-3.5" />
						</button>
						<span class="w-6 text-center font-mono text-xs font-bold">{item.quantity}</span>
						<button
							type="button"
							onclick={() => onSetCartQty(item.product.id, item.quantity + 1)}
							class="inline-flex size-9 sm:size-8 items-center justify-center rounded-lg border border-border bg-background text-foreground hover:bg-muted cursor-pointer"
							aria-label="Sumar 1 unidad"
						>
							<Plus class="size-3.5" />
						</button>
					</div>

					<span class="font-mono text-sm font-bold text-foreground shrink-0 min-w-[4.5rem] text-right">
						{formatPrice(item.subtotal)}
					</span>
				</div>
			{/each}
		</div>

		<!-- Datos opcionales para incluir en el mensaje de WhatsApp -->
		<div class="border-t border-border py-4 space-y-4">
			<p class="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
				Datos para el pedido (opcional)
			</p>

			{#if deliveryMethods.length > 0}
				<div class="space-y-2">
					<p class="text-xs font-semibold text-foreground">Método de entrega</p>
					<div class="grid gap-2 {deliveryMethods.length >= 2 ? 'grid-cols-2' : 'grid-cols-1'}">
						{#each deliveryMethods as method (method.id)}
							{@const isSelected = selectedDeliveryMethodId === method.id}
							<button
								type="button"
								onclick={() => (selectedDeliveryMethodId = isSelected ? '' : method.id)}
								class="min-h-11 rounded-xl border px-3 py-2 text-left transition-colors cursor-pointer {isSelected
									? 'border-primary bg-primary/10 text-primary'
									: 'border-border bg-background text-foreground hover:bg-muted/40'}"
							>
								<span class="block text-xs font-semibold leading-tight">
									{method.name}
								</span>
								<span
									class="block font-mono text-[10px] mt-0.5 {isSelected
										? 'text-primary/80'
										: 'text-muted-foreground'}"
								>
									{formatDeliveryCostLabel(method, currency)}
								</span>
							</button>
						{/each}
					</div>

					{#if selectedDeliveryMethod && (selectedDeliveryMethod.locationOrZone || selectedDeliveryMethod.instructions)}
						<div class="rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground space-y-1">
							{#if selectedDeliveryMethod.locationOrZone}
								<p class="text-foreground font-medium">
									{selectedDeliveryMethod.locationOrZone}
								</p>
							{/if}
							{#if selectedDeliveryMethod.instructions}
								<p>{selectedDeliveryMethod.instructions}</p>
							{/if}
						</div>
					{/if}
				</div>
			{/if}

			{#if paymentMethods.length > 0}
				{@const selectedBankSummary =
					selectedPaymentMethod?.type === 'bank_transfer'
						? formatBankDetailsSummary(selectedPaymentMethod.bankDetails)
						: ''}
				<div class="space-y-2">
					<p class="text-xs font-semibold text-foreground">Forma de pago</p>
					<div class="grid gap-2 {paymentMethods.length >= 2 ? 'grid-cols-2' : 'grid-cols-1'}">
						{#each paymentMethods as method (method.id)}
							{@const isSelected = selectedPaymentMethodId === method.id}
							<button
								type="button"
								onclick={() => (selectedPaymentMethodId = isSelected ? '' : method.id)}
								class="min-h-11 rounded-xl border px-3 py-2 text-left transition-colors cursor-pointer {isSelected
									? 'border-primary bg-primary/10 text-primary'
									: 'border-border bg-background text-foreground hover:bg-muted/40'}"
							>
								<span class="block text-xs font-semibold leading-tight">
									{method.name}
								</span>
								<span
									class="block text-[10px] mt-0.5 {isSelected
										? 'text-primary/80'
										: 'text-muted-foreground'}"
								>
									{PAYMENT_CONFIRMATION_LABELS[method.confirmationMode]}
								</span>
							</button>
						{/each}
					</div>

					{#if selectedPaymentMethod && (selectedBankSummary || selectedPaymentMethod.instructions)}
						<div class="rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground space-y-1">
							{#if selectedBankSummary}
								<p class="font-mono text-[11px] text-foreground break-words">
									{selectedBankSummary}
								</p>
							{/if}
							{#if selectedPaymentMethod.instructions}
								<p>{selectedPaymentMethod.instructions}</p>
							{/if}
						</div>
					{/if}
				</div>
			{/if}

			<div class="space-y-2">
				<Input
					type="text"
					placeholder="Tu nombre"
					autocomplete="name"
					bind:value={customerName}
					class="h-10 sm:h-9 text-base sm:text-sm"
				/>

				<Input
					type="text"
					placeholder={selectedDeliveryMethod?.requiresAddress
						? 'Dirección de entrega y aclaraciones (fecha, piso, sabores...)'
						: 'Aclaraciones (fecha, sabores...)'}
					bind:value={orderNote}
					class="h-10 sm:h-9 text-base sm:text-sm"
				/>
			</div>
		</div>
	</div>

	{#snippet footer()}
		<div
			class="border-t border-border bg-muted/20 px-5 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:pb-4 space-y-3"
		>
			{#if deliveryFee > 0 && selectedDeliveryMethod}
				<div class="space-y-1 text-xs text-muted-foreground">
					<div class="flex items-center justify-between">
						<span>Subtotal productos</span>
						<span class="font-mono">{formatPrice(cartTotalAmount)}</span>
					</div>
					<div class="flex items-center justify-between">
						<span>Entrega ({selectedDeliveryMethod.name})</span>
						<span class="font-mono">{formatPrice(deliveryFee)}</span>
					</div>
				</div>
			{/if}
			<div class="flex items-center justify-between">
				<span class="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
					Total estimado
				</span>
				<span class="font-mono text-lg font-extrabold text-foreground">
					{formatPrice(cartGrandTotal)}
				</span>
			</div>

			<Button
				href={cartWhatsAppUrl}
				target="_blank"
				rel="noopener noreferrer"
				onclick={onWhatsAppOrderSent}
				class="h-11 w-full gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold shadow-sm"
			>
				<MessageCircle class="size-4" />
				<span>Enviar pedido por WhatsApp</span>
			</Button>
		</div>
	{/snippet}
</ModalShell>
