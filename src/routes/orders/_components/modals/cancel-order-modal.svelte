<script lang="ts">
	import { enhance } from '$app/forms';
	import type { OrderWithItems } from '#lib/features/orders/domain/order.entity';
	import { Button } from '#lib/components/ui/button';
	import { ModalShell } from '#lib/components/ui/modal-shell';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import PackageX from '@lucide/svelte/icons/package-x';

	interface Props {
		order: OrderWithItems | null;
		businessId: string;
		onClose: () => void;
	}

	let { order, businessId, onClose }: Props = $props();

	let discardProducedStock = $state(false);
	let isSubmitting = $state(false);

	const readyItems = $derived(order ? order.items.filter((i) => i.status === 'ready') : []);
	const hasReadyItems = $derived(readyItems.length > 0);

	$effect(() => {
		void order?.id;
		discardProducedStock = false;
		isSubmitting = false;
	});
</script>

<ModalShell
	open={Boolean(order)}
	{onClose}
	closeDisabled={isSubmitting}
	size="md"
	closeLabel="Cerrar cancelación"
	panelClass="shadow-xl"
>
	{#if order}
		<form
			method="POST"
			action="?/cancelOrder"
			use:enhance={({ action }) => {
				isSubmitting = true;
				if (typeof window !== 'undefined') {
					const currentUrl = new URL(window.location.href);
					for (const [k, v] of currentUrl.searchParams.entries()) {
						if (!action.searchParams.has(k)) {
							action.searchParams.set(k, v);
						}
					}
				}
				return async ({ update }) => {
					await update({ reset: false });
					isSubmitting = false;
					onClose();
				};
			}}
			class="flex min-h-0 flex-1 flex-col"
		>
			<input type="hidden" name="businessId" value={businessId} />
			<input type="hidden" name="orderId" value={order.id} />

			<div class="flex-1 overflow-y-auto space-y-4 p-6">
				<div
					class="flex size-11 items-center justify-center rounded-xl bg-destructive/10 text-destructive"
				>
					<AlertTriangle class="size-5" />
				</div>
				<div class="space-y-1.5">
					<h2 class="text-lg font-bold text-foreground">
						¿Cancelar la orden {order.orderNumber}?
					</h2>
					<p class="text-sm text-muted-foreground">
						Los encargos pendientes de esta orden quedarán cancelados y dejarán de
						comprometer sub-ensambles a futuro.
					</p>
				</div>

				{#if hasReadyItems}
					<div
						class="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5 space-y-2.5"
					>
						<div class="flex items-center gap-2 text-xs font-semibold text-amber-800 dark:text-amber-300">
							<PackageX class="size-4 shrink-0" />
							<span>
								Esta orden tiene {readyItems.length} {readyItems.length === 1 ? 'producto ya elaborado' : 'productos ya elaborados'}
							</span>
						</div>

						<label class="flex items-start gap-2.5 cursor-pointer select-none">
							<input
								type="checkbox"
								name="discardProducedStock"
								value="true"
								bind:checked={discardProducedStock}
								class="mt-0.5 size-4 shrink-0 rounded border-amber-500/50 accent-destructive cursor-pointer"
							/>
							<span class="space-y-1">
								<span class="block text-xs font-bold text-foreground leading-snug">
									Descartar productos ya elaborados como pérdida (no devolver a stock)
								</span>
								<span class="block text-[11px] text-muted-foreground leading-relaxed">
									Recomendado para productos perecederos o personalizados que no pueden volver a vitrina. Su costo quedará registrado como merma por cancelación.
								</span>
							</span>
						</label>
					</div>
				{/if}
			</div>

			<div
				class="flex items-center justify-end gap-2.5 border-t border-border bg-muted/20 px-6 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:py-4"
			>
				<Button
					type="button"
					variant="outline"
					size="sm"
					onclick={onClose}
					disabled={isSubmitting}
				>
					Volver
				</Button>
				<Button type="submit" variant="destructive" size="sm" disabled={isSubmitting}>
					{isSubmitting ? 'Cancelando...' : 'Sí, cancelar orden'}
				</Button>
			</div>
		</form>
	{/if}
</ModalShell>
