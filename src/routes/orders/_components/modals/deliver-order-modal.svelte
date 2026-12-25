<script lang="ts">
	import { enhance } from '$app/forms';
	import {
		hasOrderPendingBalance,
		isOrderReadyToDeliver,
		type OrderWithItems
	} from '#lib/features/orders/domain/order.entity';
	import { Button } from '#lib/components/ui/button';
	import { Badge } from '#lib/components/ui/badge';
	import Check from '@lucide/svelte/icons/check';
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
	import Clock from '@lucide/svelte/icons/clock';
	import Factory from '@lucide/svelte/icons/factory';
	import Store from '@lucide/svelte/icons/store';
	import DollarSign from '@lucide/svelte/icons/dollar-sign';
	import PackageCheck from '@lucide/svelte/icons/package-check';
	import { toast } from '#lib/components/ui/toast';
	import { formatCurrency } from '../utils';

	interface Props {
		order: OrderWithItems | null;
		businessId: string;
		defaultUseDisplayStock?: boolean;
		onClose: () => void;
	}

	let { order, businessId, defaultUseDisplayStock = true, onClose }: Props = $props();

	let markAsPaid = $state(true);
	let useDisplayStock = $state(true);
	let isSubmitting = $state(false);

	$effect(() => {
		if (order) {
			markAsPaid = true;
			useDisplayStock = defaultUseDisplayStock;
			isSubmitting = false;
		}
	});

	const alreadyReady = $derived(order ? isOrderReadyToDeliver(order) : false);
	const hasBalance = $derived(order ? hasOrderPendingBalance(order) : false);
	const remainingBalance = $derived(
		order ? Math.max(0, Number((order.totalAmount - order.paidAmount).toFixed(2))) : 0
	);

	const readyLines = $derived(
		order ? order.items.filter((i) => i.status === 'ready') : []
	);
	const pendingLines = $derived(
		order ? order.items.filter((i) => i.status === 'pending_delivery') : []
	);
	const deliveredLines = $derived(
		order ? order.items.filter((i) => i.status === 'delivered') : []
	);
	const hasPendingLines = $derived(pendingLines.length > 0);
</script>

{#if order}
	<div
		class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-foreground/40 p-0 sm:p-4 backdrop-blur-[1px]"
		role="dialog"
		aria-modal="true"
	>
		<button
			type="button"
			class="fixed inset-0 cursor-default"
			aria-label="Cerrar entrega"
			onclick={onClose}
		></button>
		<div
			class="relative z-10 flex max-h-[92dvh] w-full max-w-full sm:max-w-lg flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border-t sm:border border-border bg-card shadow-xl"
		>
			<div class="flex-1 space-y-4 overflow-y-auto p-5 sm:p-6">
				<div class="flex items-start gap-3">
					<div
						class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600"
					>
						<PackageCheck class="size-5" />
					</div>
					<div class="space-y-1 min-w-0">
						<h2 class="text-lg font-bold text-foreground">
							¿Confirmar entrega de {order.orderNumber}?
						</h2>
						{#if alreadyReady}
							<p class="text-xs sm:text-sm text-muted-foreground">
								El pedido de <strong>{order.customerName}</strong> ya está <strong>Listo</strong>
								(materiales descontados). Al confirmar se registra la entrega.
							</p>
						{:else}
							<p class="text-xs sm:text-sm text-muted-foreground">
								Se registrará la entrega para <strong>{order.customerName}</strong> y se ejecutará
								la producción/descuento JIT de los ítems pendientes.
							</p>
						{/if}
					</div>
				</div>

				<!-- Resumen Pre-flight de ítems: Listo vs Pendiente -->
				{#if readyLines.length > 0 || pendingLines.length > 0 || deliveredLines.length > 0}
					<div class="space-y-2 rounded-xl border border-border bg-muted/15 p-3 text-xs">
						<span class="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground block">
							Resumen de impacto en stock
						</span>

						{#if readyLines.length > 0}
							<div class="space-y-1 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-2.5">
								<div class="flex items-center justify-between gap-2">
									<span class="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-300">
										<CheckCircle2 class="size-3.5 shrink-0" />
										<span>Listo ({readyLines.length})</span>
									</span>
									<Badge variant="outline" class="border-emerald-500/30 bg-emerald-500/10 text-[10px] text-emerald-700 dark:text-emerald-300">
										No descontará nuevamente
									</Badge>
								</div>
								<ul class="space-y-0.5 pl-4 text-[11px] text-muted-foreground list-disc">
									{#each readyLines as line (line.id)}
										<li>
											<strong class="font-mono text-foreground">{line.quantity}×</strong> {line.productName}
										</li>
									{/each}
								</ul>
							</div>
						{/if}

						{#if pendingLines.length > 0}
							<div class="space-y-1 rounded-lg border border-amber-500/35 bg-amber-500/5 p-2.5">
								<div class="flex items-center justify-between gap-2">
									<span class="inline-flex items-center gap-1 font-semibold text-amber-800 dark:text-amber-300">
										<Clock class="size-3.5 shrink-0" />
										<span>Pendiente ({pendingLines.length})</span>
									</span>
									<Badge variant="outline" class="border-amber-500/35 bg-amber-500/10 text-[10px] text-amber-800 dark:text-amber-300">
										Descuento / producción JIT
									</Badge>
								</div>
								<ul class="space-y-0.5 pl-4 text-[11px] text-muted-foreground list-disc">
									{#each pendingLines as line (line.id)}
										<li>
											<strong class="font-mono text-foreground">{line.quantity}×</strong> {line.productName}
										</li>
									{/each}
								</ul>
							</div>
						{/if}

						{#if deliveredLines.length > 0}
							<p class="text-[11px] text-muted-foreground px-1">
								• {deliveredLines.length} {deliveredLines.length === 1 ? 'ítem ya entregado' : 'ítems ya entregados'} previamente (sin cambios).
							</p>
						{/if}
					</div>
				{/if}

				<!-- Elección de stock disponible vs fabricar desde cero (solo si hay ítems pendientes) -->
				{#if hasPendingLines}
					<div class="space-y-2">
						<span class="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block">
							Origen del stock para ítems pendientes
						</span>
						<div class="grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Origen del stock al entregar">
							<button
								type="button"
								role="radio"
								aria-checked={useDisplayStock}
								onclick={() => (useDisplayStock = true)}
								class="flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-all cursor-pointer {useDisplayStock
									? 'border-emerald-500/60 bg-emerald-500/10 ring-1 ring-emerald-500/30'
									: 'border-border bg-muted/15 hover:bg-muted/30'}"
							>
								<div class="flex items-center gap-1.5 text-xs font-bold {useDisplayStock ? 'text-emerald-800 dark:text-emerald-300' : 'text-foreground'}">
									<Store class="size-4 shrink-0 {useDisplayStock ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground'}" />
									<span>Usar stock si hay disponible</span>
								</div>
								<p class="text-[11px] leading-snug text-muted-foreground">
									Descuenta del stock primero y produce solo el faltante.
								</p>
							</button>

							<button
								type="button"
								role="radio"
								aria-checked={!useDisplayStock}
								onclick={() => (useDisplayStock = false)}
								class="flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-all cursor-pointer {!useDisplayStock
									? 'border-amber-500/60 bg-amber-500/10 ring-1 ring-amber-500/30'
									: 'border-border bg-muted/15 hover:bg-muted/30'}"
							>
								<div class="flex items-center gap-1.5 text-xs font-bold {!useDisplayStock ? 'text-amber-800 dark:text-amber-300' : 'text-foreground'}">
									<Factory class="size-4 shrink-0 {!useDisplayStock ? 'text-amber-600 dark:text-amber-400' : 'text-muted-foreground'}" />
									<span>Fabricar desde cero</span>
								</div>
								<p class="text-[11px] leading-snug text-muted-foreground">
									Conserva el stock intacto y descuenta insumos desde cero.
								</p>
							</button>
						</div>
					</div>
				{/if}

				{#if hasBalance}
					<label
						class="flex items-start gap-2.5 rounded-xl border p-3 text-xs cursor-pointer transition-colors {markAsPaid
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

			<div
				class="flex items-center justify-end gap-2.5 border-t border-border bg-muted/20 px-5 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:px-6 sm:py-4"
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
					<input type="hidden" name="useDisplayStock" value={useDisplayStock ? 'true' : 'false'} />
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
