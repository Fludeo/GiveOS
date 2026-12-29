<script lang="ts">
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import type { OrderItem } from '#lib/features/orders/domain/order.entity';
	import { Button } from '#lib/components/ui/button';
	import { toast } from '#lib/components/ui/toast';
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
	import PackageCheck from '@lucide/svelte/icons/package-check';
	import Loader2 from '@lucide/svelte/icons/loader-2';

	let {
		orderId,
		line,
		businessId = '',
		useDisplayStock,
		busyKey = $bindable<string | null>(null),
		compact = false
	}: {
		orderId: string;
		line: OrderItem;
		businessId?: string;
		useDisplayStock: boolean;
		busyKey?: string | null;
		compact?: boolean;
	} = $props();

	const isReadyBusy = $derived(busyKey === `ready:${line.id}`);
	const isDeliverBusy = $derived(busyKey === `deliver:${line.id}`);

	function appendCurrentQueryParams(action: URL) {
		if (typeof window === 'undefined') return;
		const currentUrl = new URL(window.location.href);
		for (const [k, v] of currentUrl.searchParams.entries()) {
			if (!action.searchParams.has(k)) {
				action.searchParams.set(k, v);
			}
		}
	}
</script>

{#if line.status === 'pending_delivery'}
	<form
		method="POST"
		action="?/markOrderItemReady"
		class={compact ? undefined : 'flex-1'}
		use:enhance={({ action }) => {
			appendCurrentQueryParams(action);
			busyKey = `ready:${line.id}`;
			return async ({ result, update }) => {
				await update({ reset: false });
				if (result.type === 'success') {
					await invalidateAll();
					const msg =
						(result.data as { message?: string })?.message ??
						`"${line.productName}" marcado como listo.`;
					toast.success('Ítem listo', msg);
				} else if (result.type === 'failure') {
					const err =
						(result.data as { error?: string })?.error ??
						'No se pudo marcar el ítem como listo.';
					toast.error('Error', err);
				}
				busyKey = null;
			};
		}}
	>
		{#if businessId}
			<input type="hidden" name="businessId" value={businessId} />
		{/if}
		<input type="hidden" name="orderId" value={orderId} />
		<input type="hidden" name="orderItemId" value={line.id} />
		<input type="hidden" name="lineId" value={line.id} />
		<input type="hidden" name="useDisplayStock" value={useDisplayStock ? 'true' : 'false'} />
		<Button
			type="submit"
			size="sm"
			variant="outline"
			disabled={busyKey !== null}
			class={compact
				? 'h-7 gap-1 px-2 text-[11px] font-semibold border-emerald-500/40 text-emerald-700 hover:bg-emerald-500/10 dark:text-emerald-300 cursor-pointer'
				: 'h-9 w-full gap-1.5 text-xs font-semibold border-emerald-500/40 text-emerald-700 hover:bg-emerald-500/10 dark:text-emerald-300 cursor-pointer'}
		>
			{#if isReadyBusy}
				<Loader2 class="{compact ? 'size-3' : 'size-3.5'} animate-spin" />
			{:else}
				<CheckCircle2 class={compact ? 'size-3' : 'size-3.5'} />
			{/if}
			<span>Marcar listo</span>
		</Button>
	</form>
{/if}

<form
	method="POST"
	action="?/deliverOrderItem"
	class={compact ? undefined : 'flex-1'}
	use:enhance={({ action }) => {
		appendCurrentQueryParams(action);
		busyKey = `deliver:${line.id}`;
		return async ({ result, update }) => {
			await update({ reset: false });
			if (result.type === 'success') {
				await invalidateAll();
				const msg =
					(result.data as { message?: string })?.message ??
					`"${line.productName}" entregado con éxito.`;
				toast.success('Ítem entregado', msg);
			} else if (result.type === 'failure') {
				const err =
					(result.data as { error?: string })?.error ?? 'No se pudo entregar el ítem.';
				toast.error('Error al entregar', err);
			}
			busyKey = null;
		};
	}}
>
	{#if businessId}
		<input type="hidden" name="businessId" value={businessId} />
	{/if}
	<input type="hidden" name="orderId" value={orderId} />
	<input type="hidden" name="orderItemId" value={line.id} />
	<input type="hidden" name="lineId" value={line.id} />
	<input type="hidden" name="useDisplayStock" value={useDisplayStock ? 'true' : 'false'} />
	<Button
		type="submit"
		size="sm"
		variant={line.status === 'ready' ? 'default' : 'secondary'}
		disabled={busyKey !== null}
		class={compact
			? 'h-7 gap-1 px-2 text-[11px] font-semibold cursor-pointer'
			: 'h-9 w-full gap-1.5 text-xs font-semibold cursor-pointer'}
	>
		{#if isDeliverBusy}
			<Loader2 class="{compact ? 'size-3' : 'size-3.5'} animate-spin" />
		{:else}
			<PackageCheck class={compact ? 'size-3' : 'size-3.5'} />
		{/if}
		<span>Entregar ítem</span>
	</Button>
</form>
