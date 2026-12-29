<script lang="ts">
	import { enhance } from '$app/forms';
	import type {
		OrderWithItems,
		SalesProductWithItems
	} from '#lib/features/orders/domain/order.entity';
	import { Button } from '#lib/components/ui/button';
	import { ModalShell } from '#lib/components/ui/modal-shell';
	import { Badge } from '#lib/components/ui/badge';
	import Factory from '@lucide/svelte/icons/factory';
	import Store from '@lucide/svelte/icons/store';
	import X from '@lucide/svelte/icons/x';
	import PackageCheck from '@lucide/svelte/icons/package-check';
	import { toast } from '#lib/components/ui/toast';
	import {
		computeExtraStockMap,
		consolidateOrderProducts,
		getCompKey
	} from './produce-orders-helpers';
	import ProduceOrdersSelector from './produce-orders-selector.svelte';
	import ProduceOrderProductRow from './produce-order-product-row.svelte';

	interface Props {
		orders: OrderWithItems[];
		salesProducts?: SalesProductWithItems[];
		businessId: string;
		periodLabel?: string;
		defaultUseDisplayStock?: boolean;
		onClose: () => void;
	}

	let {
		orders,
		salesProducts = [],
		businessId,
		periodLabel = 'Seleccionados',
		defaultUseDisplayStock = true,
		onClose
	}: Props = $props();

	let selectedIds = $state<string[]>([]);
	let useDisplayStock = $state(true);
	let isSubmitting = $state(false);
	let customProducedByProduct = $state<Record<string, number>>({});
	let customProducedByComponent = $state<Record<string, number>>({});
	let showOrdersList = $state(false);
	let expandedCombos = $state<Record<string, boolean>>({});

	$effect(() => {
		if (orders && orders.length > 0) {
			selectedIds = orders.map((o) => o.id);
			useDisplayStock = defaultUseDisplayStock;
			isSubmitting = false;
			customProducedByProduct = {};
			customProducedByComponent = {};
			showOrdersList = false;
			expandedCombos = {};
		}
	});

	function toggleOrder(id: string) {
		if (selectedIds.includes(id)) {
			selectedIds = selectedIds.filter((i) => i !== id);
		} else {
			selectedIds = [...selectedIds, id];
		}
	}

	function toggleAll() {
		if (selectedIds.length === orders.length) {
			selectedIds = [];
		} else {
			selectedIds = orders.map((o) => o.id);
		}
	}

	function setProducedQty(salesProductId: string, minQty: number, val: number) {
		const clamped = Math.max(minQty, Number.isFinite(val) ? val : minQty);
		customProducedByProduct = {
			...customProducedByProduct,
			[salesProductId]: clamped
		};
	}

	function setCompProducedQty(
		salesProductId: string,
		itemId: string,
		minQty: number,
		val: number
	) {
		const clamped = Math.max(minQty, Number.isFinite(val) ? Number(val.toFixed(4)) : minQty);
		const key = getCompKey(salesProductId, itemId);
		customProducedByComponent = {
			...customProducedByComponent,
			[key]: clamped
		};
	}

	const selectedOrders = $derived(orders.filter((o) => selectedIds.includes(o.id)));
	const consolidatedProducts = $derived(consolidateOrderProducts(selectedOrders, salesProducts));
	const totalUnits = $derived(consolidatedProducts.reduce((acc, p) => acc + p.totalQty, 0));

	const hasAnyDisplayStock = $derived(
		consolidatedProducts.some(
			(p) =>
				(p.availableDisplayStock ?? 0) > 0 ||
				p.components.some((c) => !c.isImmediate && c.usableStock > 0)
		)
	);

	const extraStockMap = $derived(
		computeExtraStockMap(
			consolidatedProducts,
			useDisplayStock,
			customProducedByProduct,
			customProducedByComponent
		)
	);
</script>

<ModalShell
	open={orders.length > 0}
	{onClose}
	closeDisabled={isSubmitting}
	size="xl"
	closeLabel="Cerrar producción de pedidos"
>
	<!-- Header -->
	<div class="flex items-start justify-between gap-4 border-b border-border bg-muted/20 p-5 sm:p-6">
		<div class="flex items-start gap-3">
			<div
				class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"
			>
				<Factory class="size-5" />
			</div>
			<div class="space-y-1">
				<div class="flex items-center gap-2">
					<h2 class="text-base sm:text-lg font-bold text-foreground">
						Producir y Marcar como Listo
					</h2>
					<Badge variant="outline" class="text-[10px] border-primary/30 bg-primary/10 text-primary">
						{periodLabel}
					</Badge>
				</div>
				<p class="text-xs text-muted-foreground">
					Descuenta los insumos de la receta y deja el pedido <strong>Listo para entregar</strong>.
				</p>
			</div>
		</div>
		<Button
			type="button"
			size="icon"
			variant="ghost"
			class="size-8 text-muted-foreground hover:text-foreground"
			onclick={onClose}
		>
			<X class="size-4" />
		</Button>
	</div>

	<!-- Body -->
	<div class="flex-1 space-y-4 overflow-y-auto p-5 sm:p-6">
		<ProduceOrdersSelector
			{orders}
			{selectedIds}
			selectedCount={selectedOrders.length}
			{totalUnits}
			bind:showOrdersList
			onToggleOrder={toggleOrder}
			onToggleAll={toggleAll}
		/>

		<!-- Elección rápida: Cubrir con stock vs Fabricar desde cero -->
		{#if hasAnyDisplayStock}
			<div class="space-y-1.5">
				<div class="grid grid-cols-2 rounded-xl border border-border bg-muted/30 p-1 gap-1" role="radiogroup" aria-label="Origen del stock para producción">
					<button
						type="button"
						role="radio"
						aria-checked={useDisplayStock}
						onclick={() => {
							useDisplayStock = true;
							customProducedByProduct = {};
							customProducedByComponent = {};
						}}
						class="flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-all cursor-pointer {useDisplayStock
							? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 ring-1 ring-emerald-500/40 shadow-2xs'
							: 'text-muted-foreground hover:text-foreground'}"
					>
						<Store class="size-3.5 shrink-0" />
						<span>Cubrir con stock</span>
					</button>

					<button
						type="button"
						role="radio"
						aria-checked={!useDisplayStock}
						onclick={() => {
							useDisplayStock = false;
							customProducedByProduct = {};
							customProducedByComponent = {};
						}}
						class="flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-all cursor-pointer {!useDisplayStock
							? 'bg-amber-500/15 text-amber-800 dark:text-amber-300 ring-1 ring-amber-500/40 shadow-2xs'
							: 'text-muted-foreground hover:text-foreground'}"
					>
						<Factory class="size-3.5 shrink-0" />
						<span>Fabricar desde cero</span>
					</button>
				</div>
				<p class="text-[11px] text-muted-foreground px-1">
					{useDisplayStock
						? 'Usa stock disponible primero y fabrica solo el faltante.'
						: 'Deja el stock intacto y fabrica el 100% para pedidos.'}
				</p>
			</div>
		{/if}

		<!-- Detalle de productos a preparar -->
		<div class="space-y-2">
			<span class="text-xs font-semibold uppercase tracking-wider text-muted-foreground block">
				Detalle de Producción
			</span>

			{#if consolidatedProducts.length === 0}
				<div class="rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
					Selecciona al menos un pedido para ver los productos a producir.
				</div>
			{:else}
				<div class="divide-y divide-border/60 rounded-xl border border-border bg-card">
					{#each consolidatedProducts as prod (prod.salesProductId)}
						<ProduceOrderProductRow
							{prod}
							{useDisplayStock}
							{customProducedByProduct}
							{customProducedByComponent}
							isComboExpanded={Boolean(expandedCombos[prod.salesProductId])}
							onToggleComboExpanded={() =>
								(expandedCombos = {
									...expandedCombos,
									[prod.salesProductId]: !expandedCombos[prod.salesProductId]
								})}
							onSetProducedQty={setProducedQty}
							onSetCompProducedQty={setCompProducedQty}
						/>
					{/each}
				</div>
			{/if}
		</div>
	</div>

	<!-- Footer -->
	<div
		class="flex items-center justify-between gap-3 border-t border-border bg-muted/20 px-5 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:px-6 sm:py-4"
	>
		<Button type="button" variant="outline" size="sm" class="h-10 sm:h-9" onclick={onClose} disabled={isSubmitting}>
			Cancelar
		</Button>

		<form
			method="POST"
			action="?/produceOrdersBatch"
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
						const msg =
							(result.data as { message?: string })?.message ??
							'Producción registrada con éxito.';
						toast.success('¡Producción completada!', msg);
						onClose();
					} else if (result.type === 'failure') {
						const err =
							(result.data as { error?: string })?.error ??
							'No se pudo registrar la producción.';
						toast.error('Error al producir', err);
					}
				};
			}}
		>
			<input type="hidden" name="businessId" value={businessId} />
			<input type="hidden" name="orderIdsJson" value={JSON.stringify(selectedIds)} />
			<input type="hidden" name="extraStockJson" value={JSON.stringify(extraStockMap)} />
			<input type="hidden" name="useDisplayStock" value={useDisplayStock ? 'true' : 'false'} />

			<Button
				type="submit"
				size="sm"
				class="h-10 sm:h-9 gap-1.5 font-semibold"
				disabled={isSubmitting || selectedIds.length === 0}
			>
				<PackageCheck class="size-4" />
				<span>
					{isSubmitting
						? 'Procesando...'
						: orders.length === 1
							? 'Confirmar y Marcar Listo'
							: `Confirmar (${selectedIds.length} ${selectedIds.length === 1 ? 'pedido' : 'pedidos'})`}
				</span>
			</Button>
		</form>
	</div>
</ModalShell>
