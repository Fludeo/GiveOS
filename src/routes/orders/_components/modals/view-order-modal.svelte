<script lang="ts">
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import type { OrderItem, OrderWithItems } from '#lib/features/orders/domain/order.entity';
	import {
		ORDER_STATUS_LABELS,
		PAYMENT_STATUS_LABELS
	} from '#lib/features/orders/domain/order.entity';
	import { Button } from '#lib/components/ui/button';
	import { Badge } from '#lib/components/ui/badge';
	import { toast } from '#lib/components/ui/toast';
	import Calendar from '@lucide/svelte/icons/calendar';
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
	import PackageCheck from '@lucide/svelte/icons/package-check';
	import Loader2 from '@lucide/svelte/icons/loader-2';
	import Store from '@lucide/svelte/icons/store';
	import Factory from '@lucide/svelte/icons/factory';
	import DollarSign from '@lucide/svelte/icons/dollar-sign';
	import Phone from '@lucide/svelte/icons/phone';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import X from '@lucide/svelte/icons/x';
	import { formatCurrency, formatDateTime } from '../utils';

	interface Props {
		order: OrderWithItems | null;
		businessId?: string;
		defaultUseDisplayStock?: boolean;
		onClose: () => void;
		onConfirmOrder?: (order: OrderWithItems) => void;
		onProduceOrder?: (order: OrderWithItems) => void;
		onDeliverOrder?: (order: OrderWithItems) => void;
		onPayOrder?: (order: OrderWithItems) => void;
		onCancelOrder?: (order: OrderWithItems) => void;
	}

	let {
		order,
		businessId = '',
		defaultUseDisplayStock = true,
		onClose,
		onConfirmOrder,
		onProduceOrder,
		onDeliverOrder,
		onPayOrder,
		onCancelOrder
	}: Props = $props();

	let useDisplayStock = $state(true);
	let busyKey = $state<string | null>(null);

	$effect(() => {
		if (order) {
			useDisplayStock = defaultUseDisplayStock;
			busyKey = null;
		}
	});

	type OrderItemWithDate = OrderItem & { deliveryDate?: Date | string | null };

	function getLineDeliveryDate(line: OrderItem): Date | string | null {
		return (line as OrderItemWithDate).deliveryDate ?? null;
	}

	const canActOnItems = $derived(
		Boolean(order && order.status !== 'cancelled' && order.status !== 'completed' && order.status !== 'unconfirmed')
	);
	const hasPendingItems = $derived(
		Boolean(order && order.items.some((i) => i.status === 'pending_delivery'))
	);
	const hasActionableItems = $derived(
		Boolean(
			canActOnItems &&
				order &&
				order.items.some((i) => i.status === 'pending_delivery' || i.status === 'ready')
		)
	);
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
			aria-label="Cerrar detalle de orden"
			onclick={onClose}
		></button>
		<div
			class="relative z-10 w-full max-w-full sm:max-w-3xl max-h-[92dvh] flex flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border-t sm:border border-border bg-card shadow-2xl"
		>
			<!-- Header -->
			<div
				class="flex items-start justify-between gap-4 border-b border-border bg-muted/20 p-4 sm:p-6"
			>
				<div class="space-y-1.5 min-w-0">
					<div class="flex flex-wrap items-center gap-2">
						<span
							class="rounded-md bg-primary/10 px-2.5 py-0.5 font-mono text-xs font-bold text-primary"
						>
							{order.orderNumber}
						</span>
						<Badge variant="outline">
							{ORDER_STATUS_LABELS[order.status]}
						</Badge>
						<Badge variant="secondary">
							{PAYMENT_STATUS_LABELS[
								order.status === 'completed' ? 'paid' : order.paymentStatus
							]}
						</Badge>
					</div>
					<div class="flex flex-wrap items-center gap-2">
						<h2 class="text-lg sm:text-xl font-bold text-foreground">
							{order.customerName}
						</h2>
						{#if order.customerId}
							<Badge variant="secondary" class="text-[10px]">Cliente registrado</Badge>
						{/if}
					</div>
					{#if order.customerPhone}
						<div class="flex items-center gap-1.5 text-xs font-mono text-muted-foreground">
							<Phone class="size-3.5" />
							<span>{order.customerPhone}</span>
						</div>
					{/if}
					<div class="flex flex-wrap items-center gap-2 sm:gap-3 text-xs text-muted-foreground">
						<span>Creada: {formatDateTime(order.createdAt)}</span>
						{#if order.deliveryDate}
							<span>·</span>
							<span class="inline-flex items-center gap-1 font-medium text-foreground">
								<Calendar class="size-3.5 text-primary" />
								Entrega: {formatDateTime(order.deliveryDate)}
							</span>
						{:else}
							<span>·</span>
							<span>Entrega Inmediata</span>
						{/if}
					</div>
				</div>
				<Button
					type="button"
					size="icon"
					variant="ghost"
					class="size-9 sm:size-8 text-muted-foreground hover:text-foreground shrink-0"
					onclick={onClose}
				>
					<X class="size-4" />
				</Button>
			</div>

			<!-- Contenido: Lista de Ítems y Acciones Parciales -->
			<div class="flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
				{#if order.notes}
					<div
						class="rounded-xl border border-border bg-muted/30 p-3 text-xs italic text-muted-foreground"
					>
						<strong class="font-semibold text-foreground not-italic">Nota de la orden: </strong>
						"{order.notes}"
					</div>
				{/if}

				{#if canActOnItems && hasPendingItems}
					<div class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/70 bg-muted/20 px-3 py-2 text-xs">
						<span class="text-muted-foreground font-medium">
							Al marcar listo o entregar pendientes:
						</span>
						<div class="inline-flex items-center rounded-lg border border-border bg-background p-0.5">
							<button
								type="button"
								onclick={() => (useDisplayStock = true)}
								class="inline-flex h-8 sm:h-7 items-center gap-1 rounded-md px-2.5 text-[11px] font-semibold transition-colors cursor-pointer {useDisplayStock
									? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300'
									: 'text-muted-foreground hover:text-foreground'}"
							>
								<Store class="size-3" />
								<span>Usar stock</span>
							</button>
							<button
								type="button"
								onclick={() => (useDisplayStock = false)}
								class="inline-flex h-8 sm:h-7 items-center gap-1 rounded-md px-2.5 text-[11px] font-semibold transition-colors cursor-pointer {!useDisplayStock
									? 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
									: 'text-muted-foreground hover:text-foreground'}"
							>
								<Factory class="size-3" />
								<span>Desde cero</span>
							</button>
						</div>
					</div>
				{/if}

				<!-- MOBILE: Tarjetas legibles por ítem -->
				<div class="space-y-2.5 sm:hidden">
					{#each order.items as line (line.id)}
						{@const lineDeliveryDate = getLineDeliveryDate(line)}
						{@const isReadyBusy = busyKey === `ready:${line.id}`}
						{@const isDeliverBusy = busyKey === `deliver:${line.id}`}
						<div class="rounded-xl border border-border bg-muted/10 p-3 space-y-2">
							<div class="flex items-start justify-between gap-2">
								<div class="min-w-0">
									<p class="text-sm font-semibold text-foreground leading-snug">
										<span class="font-mono text-primary mr-1">{line.quantity}×</span>
										{line.productName}
									</p>
									{#if lineDeliveryDate}
										<span
											class="mt-1 inline-flex items-center gap-1 rounded-md border border-primary/25 bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-primary"
										>
											<Calendar class="size-2.5 shrink-0" />
											<span>{formatDateTime(lineDeliveryDate)}</span>
										</span>
									{/if}
									{#if line.notes}
										<p class="mt-1 text-xs text-muted-foreground italic">"{line.notes}"</p>
									{/if}
								</div>
								<div class="text-right shrink-0">
									<p class="font-mono text-xs font-bold text-foreground">
										{formatCurrency(line.quantity * line.unitPrice)}
									</p>
									<Badge
										variant="outline"
										class="mt-1 text-[10px] {line.status === 'delivered' ||
										order.status === 'completed'
											? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
											: line.status === 'ready'
												? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-bold'
												: line.status === 'pending_delivery'
													? 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
													: 'border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300'}"
									>
										{line.status === 'delivered' || order.status === 'completed'
											? 'Entregado'
											: line.status === 'ready'
												? 'Listo'
												: line.status === 'pending_delivery'
													? 'En prep.'
													: 'Cancelado'}
									</Badge>
								</div>
							</div>

							{#if canActOnItems && (line.status === 'pending_delivery' || line.status === 'ready')}
								<div class="flex flex-wrap items-center gap-2 border-t border-border/60 pt-2">
									{#if line.status === 'pending_delivery'}
										<form
											method="POST"
											action="?/markOrderItemReady"
											class="flex-1"
											use:enhance={({ action }) => {
												if (typeof window !== 'undefined') {
													const currentUrl = new URL(window.location.href);
													for (const [k, v] of currentUrl.searchParams.entries()) {
														if (!action.searchParams.has(k)) {
															action.searchParams.set(k, v);
														}
													}
												}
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
											<input type="hidden" name="orderId" value={order.id} />
											<input type="hidden" name="orderItemId" value={line.id} />
											<input type="hidden" name="lineId" value={line.id} />
											<input
												type="hidden"
												name="useDisplayStock"
												value={useDisplayStock ? 'true' : 'false'}
											/>
											<Button
												type="submit"
												size="sm"
												variant="outline"
												disabled={busyKey !== null}
												class="h-9 w-full gap-1.5 text-xs font-semibold border-emerald-500/40 text-emerald-700 hover:bg-emerald-500/10 dark:text-emerald-300 cursor-pointer"
											>
												{#if isReadyBusy}
													<Loader2 class="size-3.5 animate-spin" />
												{:else}
													<CheckCircle2 class="size-3.5" />
												{/if}
												<span>Marcar listo</span>
											</Button>
										</form>
									{/if}

									<form
										method="POST"
										action="?/deliverOrderItem"
										class="flex-1"
										use:enhance={({ action }) => {
											if (typeof window !== 'undefined') {
												const currentUrl = new URL(window.location.href);
												for (const [k, v] of currentUrl.searchParams.entries()) {
													if (!action.searchParams.has(k)) {
														action.searchParams.set(k, v);
													}
												}
											}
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
														(result.data as { error?: string })?.error ??
														'No se pudo entregar el ítem.';
													toast.error('Error al entregar', err);
												}
												busyKey = null;
											};
										}}
									>
										{#if businessId}
											<input type="hidden" name="businessId" value={businessId} />
										{/if}
										<input type="hidden" name="orderId" value={order.id} />
										<input type="hidden" name="orderItemId" value={line.id} />
										<input type="hidden" name="lineId" value={line.id} />
										<input
											type="hidden"
											name="useDisplayStock"
											value={useDisplayStock ? 'true' : 'false'}
										/>
										<Button
											type="submit"
											size="sm"
											variant={line.status === 'ready' ? 'default' : 'secondary'}
											disabled={busyKey !== null}
											class="h-9 w-full gap-1.5 text-xs font-semibold cursor-pointer"
										>
											{#if isDeliverBusy}
												<Loader2 class="size-3.5 animate-spin" />
											{:else}
												<PackageCheck class="size-3.5" />
											{/if}
											<span>Entregar ítem</span>
										</Button>
									</form>
								</div>
							{/if}
						</div>
					{/each}
				</div>

				<!-- DESKTOP: Tabla detallada -->
				<div class="hidden sm:block overflow-x-auto rounded-xl border border-border">
					<table class="w-full text-left text-sm">
						<thead
							class="border-b border-border bg-muted/50 text-xs uppercase tracking-wider text-muted-foreground"
						>
							<tr>
								<th class="py-3 pr-3 pl-4 font-semibold">Producto / Ítem</th>
								<th class="px-3 py-3 text-right font-semibold">Cant.</th>
								<th class="px-3 py-3 text-right font-semibold">Unitario</th>
								<th class="px-3 py-3 text-right font-semibold">Subtotal</th>
								<th class="py-3 pr-4 pl-3 text-right font-semibold">
									{hasActionableItems ? 'Estado / Acciones' : 'Estado'}
								</th>
							</tr>
						</thead>
						<tbody class="divide-y divide-border/60">
							{#each order.items as line (line.id)}
								{@const lineDeliveryDate = getLineDeliveryDate(line)}
								{@const isReadyBusy = busyKey === `ready:${line.id}`}
								{@const isDeliverBusy = busyKey === `deliver:${line.id}`}
								<tr class="hover:bg-muted/10">
									<td class="py-3 pr-3 pl-4 align-top">
										<p class="font-medium text-foreground">{line.productName}</p>
										{#if lineDeliveryDate}
											<div class="mt-1">
												<span
													class="inline-flex items-center gap-1 rounded-md border border-primary/25 bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-primary"
												>
													<Calendar class="size-2.5 shrink-0" />
													<span>{formatDateTime(lineDeliveryDate)}</span>
												</span>
											</div>
										{/if}
										{#if line.notes}
											<p class="mt-0.5 text-xs text-muted-foreground italic">
												"{line.notes}"
											</p>
										{/if}
									</td>
									<td
										class="px-3 py-3 text-right align-top font-mono text-xs font-bold text-foreground"
									>
										{line.quantity}
									</td>
									<td
										class="px-3 py-3 text-right align-top font-mono text-xs text-muted-foreground"
									>
										{formatCurrency(line.unitPrice)}
									</td>
									<td
										class="px-3 py-3 text-right align-top font-mono text-xs font-semibold text-foreground"
									>
										{formatCurrency(line.quantity * line.unitPrice)}
									</td>
									<td class="py-3 pr-4 pl-3 text-right align-top">
										<div class="flex flex-col items-end gap-1.5">
											<Badge
												variant="outline"
												class="text-[10px] {line.status === 'delivered' ||
												order.status === 'completed'
													? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
													: line.status === 'ready'
														? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-bold'
														: line.status === 'pending_delivery'
															? 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
															: 'border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300'}"
											>
												{line.status === 'delivered' || order.status === 'completed'
													? 'Entregado'
													: line.status === 'ready'
														? 'Listo p/ retirar'
														: line.status === 'pending_delivery'
															? 'En preparación'
															: 'Cancelado'}
											</Badge>

											{#if canActOnItems && (line.status === 'pending_delivery' || line.status === 'ready')}
												<div class="flex flex-wrap items-center justify-end gap-1">
													{#if line.status === 'pending_delivery'}
														<form
															method="POST"
															action="?/markOrderItemReady"
															use:enhance={({ action }) => {
																if (typeof window !== 'undefined') {
																	const currentUrl = new URL(window.location.href);
																	for (const [k, v] of currentUrl.searchParams.entries()) {
																		if (!action.searchParams.has(k)) {
																			action.searchParams.set(k, v);
																		}
																	}
																}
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
															<input type="hidden" name="orderId" value={order.id} />
															<input type="hidden" name="orderItemId" value={line.id} />
															<input type="hidden" name="lineId" value={line.id} />
															<input
																type="hidden"
																name="useDisplayStock"
																value={useDisplayStock ? 'true' : 'false'}
															/>
															<Button
																type="submit"
																size="sm"
																variant="outline"
																disabled={busyKey !== null}
																class="h-7 gap-1 px-2 text-[11px] font-semibold border-emerald-500/40 text-emerald-700 hover:bg-emerald-500/10 dark:text-emerald-300 cursor-pointer"
															>
																{#if isReadyBusy}
																	<Loader2 class="size-3 animate-spin" />
																{:else}
																	<CheckCircle2 class="size-3" />
																{/if}
																<span>Marcar listo</span>
															</Button>
														</form>
													{/if}

													<form
														method="POST"
														action="?/deliverOrderItem"
														use:enhance={({ action }) => {
															if (typeof window !== 'undefined') {
																const currentUrl = new URL(window.location.href);
																for (const [k, v] of currentUrl.searchParams.entries()) {
																	if (!action.searchParams.has(k)) {
																		action.searchParams.set(k, v);
																	}
																}
															}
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
																		(result.data as { error?: string })?.error ??
																		'No se pudo entregar el ítem.';
																	toast.error('Error al entregar', err);
																}
																busyKey = null;
															};
														}}
													>
														{#if businessId}
															<input type="hidden" name="businessId" value={businessId} />
														{/if}
														<input type="hidden" name="orderId" value={order.id} />
														<input type="hidden" name="orderItemId" value={line.id} />
														<input type="hidden" name="lineId" value={line.id} />
														<input
															type="hidden"
															name="useDisplayStock"
															value={useDisplayStock ? 'true' : 'false'}
														/>
														<Button
															type="submit"
															size="sm"
															variant={line.status === 'ready' ? 'default' : 'secondary'}
															disabled={busyKey !== null}
															class="h-7 gap-1 px-2 text-[11px] font-semibold cursor-pointer"
														>
															{#if isDeliverBusy}
																<Loader2 class="size-3 animate-spin" />
															{:else}
																<PackageCheck class="size-3" />
															{/if}
															<span>Entregar ítem</span>
														</Button>
													</form>
												</div>
											{/if}
										</div>
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>

				<!-- Resumen Financiero -->
				<div
					class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/20 p-4 text-sm"
				>
					<div class="flex items-center gap-3 text-xs">
						{#if order.status === 'completed' || order.paymentStatus === 'paid'}
							<span
								class="rounded bg-emerald-500/15 px-2 py-1 font-semibold text-emerald-700"
							>
								Totalmente Pagado
							</span>
						{:else if order.paymentStatus === 'partially_paid'}
							<div>
								<span class="text-muted-foreground">Seña pagada: </span>
								<strong class="font-mono text-amber-700">
									{formatCurrency(order.paidAmount)}
								</strong>
								<span class="mx-2 text-muted-foreground">·</span>
								<span class="text-muted-foreground">Saldo pendiente: </span>
								<strong class="font-mono text-foreground">
									{formatCurrency(Math.max(0, order.totalAmount - order.paidAmount))}
								</strong>
							</div>
						{:else}
							<span class="rounded bg-red-500/15 px-2 py-1 font-semibold text-red-700">
								Sin pagar
							</span>
						{/if}
					</div>
					<div class="flex items-baseline gap-2">
						<span class="text-xs text-muted-foreground">Total:</span>
						<span class="font-mono text-lg font-bold text-foreground">
							{formatCurrency(order.totalAmount)}
						</span>
					</div>
				</div>
			</div>

			<!-- Footer con acciones rápidas contextuales -->
			<div
				class="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-muted/20 px-4 sm:px-6 pt-3.5 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:py-4"
			>
				<div>
					{#if onCancelOrder && order.status !== 'cancelled' && order.status !== 'completed'}
						<Button
							type="button"
							variant="ghost"
							size="sm"
							class="text-xs text-destructive hover:bg-destructive/10 hover:text-destructive gap-1.5 cursor-pointer"
							onclick={() => {
								const current = order;
								onClose();
								if (current) onCancelOrder(current);
							}}
						>
							<Trash2 class="size-3.5" />
							<span>Cancelar orden</span>
						</Button>
					{/if}
				</div>

				<div class="flex flex-wrap items-center gap-2">
					{#if onPayOrder && order.status !== 'cancelled' && order.paymentStatus !== 'paid'}
						<Button
							type="button"
							variant="outline"
							size="sm"
							class="gap-1.5 text-xs cursor-pointer"
							onclick={() => {
								const current = order;
								onClose();
								if (current) onPayOrder(current);
							}}
						>
							<DollarSign class="size-3.5" />
							<span>Registrar pago</span>
						</Button>
					{/if}

					{#if order.status === 'unconfirmed' && onConfirmOrder}
						<Button
							type="button"
							size="sm"
							class="gap-1.5 text-xs cursor-pointer"
							onclick={() => {
								const current = order;
								onClose();
								if (current) onConfirmOrder(current);
							}}
						>
							<CheckCircle2 class="size-3.5" />
							<span>Confirmar pedido</span>
						</Button>
					{:else if order.status === 'pending'}
						{#if hasPendingItems && onProduceOrder}
							<Button
								type="button"
								variant="secondary"
								size="sm"
								class="gap-1.5 text-xs cursor-pointer"
								onclick={() => {
									const current = order;
									onClose();
									if (current) onProduceOrder(current);
								}}
							>
								<Factory class="size-3.5" />
								<span>Producir pendientes</span>
							</Button>
						{/if}
						{#if onDeliverOrder}
							<Button
								type="button"
								size="sm"
								class="gap-1.5 text-xs cursor-pointer"
								onclick={() => {
									const current = order;
									onClose();
									if (current) onDeliverOrder(current);
								}}
							>
								<PackageCheck class="size-3.5" />
								<span>Entregar orden</span>
							</Button>
						{/if}
					{/if}

					<Button type="button" variant="outline" size="sm" onclick={onClose}>
						Cerrar
					</Button>
				</div>
			</div>
		</div>
	</div>
{/if}
