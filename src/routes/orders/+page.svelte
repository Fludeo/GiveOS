<script lang="ts">
	import { replaceState } from '$app/navigation';
	import type { PageProps } from './$types';
	import type { OrderWithItems } from '#lib/features/orders/domain/order.entity';
	import AppShell from '#lib/components/layout/app-shell.svelte';
	import { Button } from '#lib/components/ui/button';
	import { toast } from '#lib/components/ui/toast';
	import { draftOrderStore } from '#lib/features/orders/ui/draft-order.svelte';

	import OrdersSummaryCards from './_components/sections/orders-summary-cards.svelte';
	import OrdersListSection from './_components/sections/orders-list-section.svelte';
	import ViewOrderModal from './_components/modals/view-order-modal.svelte';
	import PayOrderModal from './_components/modals/pay-order-modal.svelte';
	import CancelOrderModal from './_components/modals/cancel-order-modal.svelte';
	import DeliverOrderModal from './_components/modals/deliver-order-modal.svelte';
	import ConfirmOrderModal from './_components/modals/confirm-order-modal.svelte';
	import ProduceOrdersModal from './_components/modals/produce-orders-modal.svelte';
	import Plus from '@lucide/svelte/icons/plus';

	let { data }: PageProps = $props();

	const ordersPageData = $derived(
		data as typeof data & {
			monthlyLossesByPeriod?: Record<string, number>;
			totalAllTimeLosses?: number;
		}
	);
	const monthlyLossesByPeriod = $derived<Record<string, number>>(
		ordersPageData.monthlyLossesByPeriod ?? {}
	);
	const totalAllTimeLosses = $derived<number>(ordersPageData.totalAllTimeLosses ?? 0);

	$effect(() => {
		if (data.createdOrderNumber) {
			draftOrderStore.clear();
			toast.success(
				`¡Orden ${data.createdOrderNumber} registrada con éxito!`,
				'Los productos y cobros han sido actualizados en el sistema.'
			);
			if (typeof window !== 'undefined') {
				const url = new URL(window.location.href);
				url.searchParams.delete('created');
				replaceState(url, {});
			}
		}
	});

	let viewingOrderId = $state<string | null>(null);
	let payingOrderId = $state<string | null>(null);
	let cancellingOrderId = $state<string | null>(null);
	let deliveringOrderId = $state<string | null>(null);
	let confirmingOrderId = $state<string | null>(null);
	let producingOrders = $state<OrderWithItems[]>([]);
	let producingPeriodLabel = $state<string>('Seleccionados');

	const viewingOrder = $derived(
		viewingOrderId ? (data.orders.find((o) => o.id === viewingOrderId) ?? null) : null
	);
	const payingOrder = $derived(
		payingOrderId ? (data.orders.find((o) => o.id === payingOrderId) ?? null) : null
	);
	const cancellingOrder = $derived(
		cancellingOrderId ? (data.orders.find((o) => o.id === cancellingOrderId) ?? null) : null
	);
	const deliveringOrder = $derived(
		deliveringOrderId ? (data.orders.find((o) => o.id === deliveringOrderId) ?? null) : null
	);
	const confirmingOrder = $derived(
		confirmingOrderId ? (data.orders.find((o) => o.id === confirmingOrderId) ?? null) : null
	);
</script>

<svelte:head>
	<title>Pedidos y Ventas — {data.activeBusiness.name}</title>
</svelte:head>

<AppShell
	user={data.user}
	activeBusiness={data.activeBusiness}
	businesses={data.businesses}
	currentSection="orders"
	title="Pedidos y Ventas"
	description="Gestión de pedidos, producción, entregas y cobranzas"
>
	{#snippet headerActions()}
		<Button href="/orders/new" size="sm" variant="default" class="h-9 sm:h-8 gap-1.5 text-xs font-semibold cursor-pointer">
			<Plus class="size-3.5" />
			<span>Nueva Orden</span>
		</Button>
	{/snippet}

	<OrdersSummaryCards
		orders={data.orders}
		salesProducts={data.allSalesProducts ?? data.salesProducts}
		{monthlyLossesByPeriod}
		{totalAllTimeLosses}
	/>

	<OrdersListSection
		orders={data.orders}
		onViewOrder={(order: OrderWithItems) => (viewingOrderId = order.id)}
		onPayOrder={(order: OrderWithItems) => (payingOrderId = order.id)}
		onDeliverOrder={(order: OrderWithItems) => (deliveringOrderId = order.id)}
		onCancelOrder={(order: OrderWithItems) => (cancellingOrderId = order.id)}
		onConfirmOrder={(order: OrderWithItems) => (confirmingOrderId = order.id)}
		onProduceOrders={(ordersToProduce: OrderWithItems[], periodLabel: string) => {
			producingOrders = ordersToProduce;
			producingPeriodLabel = periodLabel;
		}}
	/>

	<ViewOrderModal
		order={viewingOrder}
		businessId={data.activeBusiness.id}
		defaultUseDisplayStock={!data.preserveDisplayStock}
		onClose={() => (viewingOrderId = null)}
		onConfirmOrder={(order) => (confirmingOrderId = order.id)}
		onProduceOrder={(order) => {
			producingOrders = [order];
			producingPeriodLabel = `Orden ${order.orderNumber}`;
		}}
		onDeliverOrder={(order) => (deliveringOrderId = order.id)}
		onPayOrder={(order) => (payingOrderId = order.id)}
		onCancelOrder={(order) => (cancellingOrderId = order.id)}
	/>

	<PayOrderModal
		formData={data.updatePaymentForm}
		order={payingOrder}
		businessId={data.activeBusiness.id}
		onClose={() => (payingOrderId = null)}
	/>

	<CancelOrderModal
		order={cancellingOrder}
		businessId={data.activeBusiness.id}
		onClose={() => (cancellingOrderId = null)}
	/>

	<DeliverOrderModal
		order={deliveringOrder}
		businessId={data.activeBusiness.id}
		defaultUseDisplayStock={!data.preserveDisplayStock}
		onClose={() => (deliveringOrderId = null)}
	/>

	<ConfirmOrderModal
		order={confirmingOrder}
		businessId={data.activeBusiness.id}
		onClose={() => (confirmingOrderId = null)}
	/>

	<ProduceOrdersModal
		orders={producingOrders}
		salesProducts={data.allSalesProducts ?? data.salesProducts}
		businessId={data.activeBusiness.id}
		periodLabel={producingPeriodLabel}
		defaultUseDisplayStock={!data.preserveDisplayStock}
		onClose={() => (producingOrders = [])}
	/>
</AppShell>
