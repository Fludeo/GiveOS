<script lang="ts">
	import { enhance } from '$app/forms';
	import {
		hasOrderPendingBalance,
		isOrderReadyToDeliver,
		type OrderWithItems
	} from '#lib/features/orders/domain/order.entity';
	import { Button } from '#lib/components/ui/button';
	import Check from '@lucide/svelte/icons/check';
	import DollarSign from '@lucide/svelte/icons/dollar-sign';
	import PackageCheck from '@lucide/svelte/icons/package-check';
	import { toast } from '#lib/components/ui/toast';
	import { formatCurrency } from '../utils';

	interface Props {
		order: OrderWithItems | null;
		businessId: string;
		onClose: () => void;
	}

	let { order, businessId, onClose }: Props = $props();

	let markAsPaid = $state(true);
	let isSubmitting = $state(false);

	$effect(() => {
		if (order) {
			markAsPaid = true;
			isSubmitting = false;
		}
	});

	const alreadyReady = $derived(order ? isOrderReadyToDeliver(order) : false);
	const hasBalance = $derived(order ? hasOrderPendingBalance(order) : false);
	const remainingBalance = $derived(
		order ? Math.max(0, Number((order.totalAmount - order.paidAmount).toFixed(2))) : 0
	);
</script>

{#if order}
	<div
		class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-foreground/40 p-0 sm:p-4 backdrop-blur-[1px]"
		role="dialog"
		aria-modal="true"
	>
		<div
			class="w-full max-w-full sm:max-w-md overflow-hidden rounded-t-2xl sm:rounded-2xl border-t sm:border border-border bg-card shadow-xl"
		>
			<div class="space-y-4 p-6">
				<div
					class="flex size-11 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600"
				>
					<PackageCheck class="size-5" />
				</div>
				<div class="space-y-2">
					<h2 class="text-lg font-bold text-foreground">
						¿Confirmar entrega de {order.orderNumber}?
					</h2>

					{#if alreadyReady}
						<p class="text-sm text-muted-foreground">
							El pedido de <strong>{order.customerName}</strong> ya está <strong>Listo</strong>
							(materiales descontados). Al confirmar se registra la entrega.
						</p>
					{:else}
						<p class="text-sm text-muted-foreground">
							Se registrará la entrega para <strong>{order.customerName}</strong> y se descontará
							automáticamente el stock o los materiales de los ítems pendientes.
						</p>
					{/if}

					{#if hasBalance}
						<label
							class="mt-3 flex items-start gap-2.5 rounded-xl border p-3 text-xs cursor-pointer transition-colors {markAsPaid
								? 'border-emerald-500/40 bg-emerald-500/10'
								: 'border-amber-500/40 bg-amber-500/10'}"
						>
							<input
								type="checkbox"
								bind:checked={markAsPaid}
								class="mt-0.5 size-4 rounded border-border accent-primary cursor-pointer"
							/>
							<div class="space-y-0.5">
								<div class="flex items-center gap-1 font-semibold text-foreground">
									<DollarSign class="size-3.5 text-emerald-600" />
									<span>Registrar cobro del saldo pendiente ({formatCurrency(remainingBalance)})</span>
								</div>
								<p class="text-[11px] text-muted-foreground">
									{#if markAsPaid}
										La orden quedará entregada y pagada al 100%.
									{:else}
										Se entregará ahora y quedará visible en el filtro <strong>Con saldo</strong> hasta cobrarse.
									{/if}
								</p>
							</div>
						</label>
					{/if}
				</div>
			</div>

			<div
				class="flex items-center justify-end gap-2.5 border-t border-border bg-muted/20 px-6 py-4"
			>
				<Button type="button" variant="outline" size="sm" onclick={onClose} disabled={isSubmitting}>
					Cancelar
				</Button>
				<form
					method="POST"
					action="?/completeOrder"
					use:enhance={({ action }) => {
						if (typeof window !== 'undefined') {
							const currentUrl = new URL(window.location.href);
							for (const [k, v] of currentUrl.searchParams.entries()) {
								if (!action.searchParams.has(k)) {
									action.searchParams.set(k, v);
								}
							}
						}
						isSubmitting = true;
						return async ({ result, update }) => {
							await update({ reset: false });
							isSubmitting = false;
							if (result.type === 'success') {
								toast.success(
									`Orden ${order.orderNumber} entregada`,
									hasBalance && !markAsPaid
										? `Quedó con saldo pendiente de ${formatCurrency(remainingBalance)}.`
										: 'La entrega y el estado de la orden fueron actualizados.'
								);
								onClose();
							} else if (result.type === 'failure') {
								const err =
									(result.data as { error?: string })?.error ??
									'No se pudo registrar la entrega.';
								toast.error('Error al entregar', err);
							}
						};
					}}
				>
					<input type="hidden" name="businessId" value={businessId} />
					<input type="hidden" name="orderId" value={order.id} />
					<input type="hidden" name="useDisplayStock" value="true" />
					<input type="hidden" name="markAsPaid" value={hasBalance && !markAsPaid ? 'false' : 'true'} />
					<Button type="submit" size="sm" class="gap-1.5 font-semibold" disabled={isSubmitting}>
						<Check class="size-3.5" />
						<span>
							{#if isSubmitting}
								Entregando...
							{:else if hasBalance && markAsPaid}
								Cobrar y entregar
							{:else if hasBalance && !markAsPaid}
								Entregar con saldo
							{:else}
								Confirmar entrega
							{/if}
						</span>
					</Button>
				</form>
			</div>
		</div>
	</div>
{/if}
