<script lang="ts">
	import { Button } from '#lib/components/ui/button';
	import { Badge } from '#lib/components/ui/badge';
	import OrderDraftEditorPanel from '#lib/features/drafts/ui/order-draft-editor-panel.svelte';
	import { extractDraftLineDisplay } from '#lib/features/drafts/domain/draft-display';
	import type { ChatOrderDraftSummary } from '#lib/features/messaging/domain/chat.entity';
	import { formatSmartDateTime, formatFullDateTime } from '#lib/utils/format-date';
	import Calendar from '@lucide/svelte/icons/calendar';
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import CircleX from '@lucide/svelte/icons/circle-x';
	import FilePenLine from '@lucide/svelte/icons/file-pen-line';
	import ReceiptText from '@lucide/svelte/icons/receipt-text';
	import ShoppingBag from '@lucide/svelte/icons/shopping-bag';
	import X from '@lucide/svelte/icons/x';

	interface Props {
		open: boolean;
		businessId: string;
		currencySymbol: string;
		catalogProducts: any[];
		activeConversationPhone: string;
		activeUnconfirmedOrder: any | null;
		activeDraft: ChatOrderDraftSummary | null;
		activeChatOrders: any[];
		formatPhoneNumber: (phone: string) => string;
		getOrderStatusMeta: (status: string) => { label: string; badgeClass: string };
		onClose: () => void;
		onOpenRejectOrderModal: (order: any) => void;
		onOpenConfirmOrderModal: (order: any) => void;
		onDraftUpdated: (updated: ChatOrderDraftSummary) => void;
		onDraftConverted: (order: any) => void;
		onDraftDiscarded: () => void;
	}

	let {
		open,
		businessId,
		currencySymbol,
		catalogProducts,
		activeConversationPhone,
		activeUnconfirmedOrder,
		activeDraft,
		activeChatOrders,
		formatPhoneNumber,
		getOrderStatusMeta,
		onClose,
		onOpenRejectOrderModal,
		onOpenConfirmOrderModal,
		onDraftUpdated,
		onDraftConverted,
		onDraftDiscarded
	}: Props = $props();

	type SideTab = 'pending' | 'draft' | 'history';
	let selectedTab = $state<SideTab>('pending');
	let lastPhone = $state('');

	const availableTabs = $derived.by<Array<{ id: SideTab; label: string }>>(() => {
		const tabs: Array<{ id: SideTab; label: string }> = [];
		if (activeUnconfirmedOrder) {
			tabs.push({ id: 'pending', label: 'Por confirmar' });
		}
		if (activeDraft) {
			tabs.push({ id: 'draft', label: `Borrador (${activeDraft.items.length})` });
		}
		if (activeChatOrders.length > 0) {
			tabs.push({ id: 'history', label: `Pedidos (${activeChatOrders.length})` });
		}
		return tabs;
	});

	$effect(() => {
		const phone = activeConversationPhone;
		const ids = availableTabs.map((t) => t.id);
		if (phone !== lastPhone) {
			lastPhone = phone;
			if (ids.length > 0) selectedTab = ids[0];
			return;
		}
		if (ids.length > 0 && !ids.includes(selectedTab)) {
			selectedTab = ids[0];
		}
	});
</script>

{#if open && availableTabs.length > 0}
	<div class="fixed inset-0 z-50 flex flex-col justify-end xl:static xl:z-auto xl:block xl:h-full xl:w-96 xl:shrink-0">
		<!-- Backdrop solo visible en < xl -->
		<button
			type="button"
			class="fixed inset-0 bg-black/50 backdrop-blur-[1px] xl:hidden cursor-default"
			onclick={onClose}
			aria-label="Cerrar panel de orden"
		></button>

		<div class="relative z-10 flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-3xl border-t border-border bg-card shadow-2xl pb-[env(safe-area-inset-bottom)] xl:max-h-none xl:h-full xl:rounded-none xl:border-t-0 xl:border-l xl:pb-0 xl:shadow-xs">
			{#if availableTabs.length > 1}
				<div class="flex items-center gap-1 border-b border-border bg-muted/30 px-3 py-2 shrink-0">
					<div class="grid flex-1 gap-1 rounded-xl border border-border bg-background p-0.5 {availableTabs.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}">
						{#each availableTabs as tab (tab.id)}
							<button
								type="button"
								onclick={() => (selectedTab = tab.id)}
								class="h-8 sm:h-7 rounded-lg px-2 text-[11px] font-semibold truncate transition-colors cursor-pointer {selectedTab === tab.id
									? 'bg-primary text-primary-foreground shadow-2xs'
									: 'text-muted-foreground hover:text-foreground'}"
							>
								{tab.label}
							</button>
						{/each}
					</div>
					<button
						type="button"
						class="flex size-8 items-center justify-center text-muted-foreground hover:text-foreground rounded-lg hover:bg-muted cursor-pointer shrink-0"
						onclick={onClose}
						title="Ocultar panel lateral"
						aria-label="Ocultar panel lateral"
					>
						<X class="size-4" />
					</button>
				</div>
			{/if}

			{#if selectedTab === 'pending' && activeUnconfirmedOrder}
				<div class="w-full flex flex-col flex-1 min-h-0 overflow-hidden">
					<div class="p-3 sm:px-4 border-b border-border flex items-center justify-between bg-muted/20 shrink-0">
						<div class="flex items-center gap-2">
							<div class="flex size-7 items-center justify-center rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400">
								<ReceiptText class="size-4" />
							</div>
							<div>
								<h3 class="text-xs font-bold text-foreground">
									Orden #{activeUnconfirmedOrder.orderNumber}
								</h3>
								<span class="text-[10px] text-amber-700 dark:text-amber-400 font-medium">
									Esperando verificación
								</span>
							</div>
						</div>

						<div class="flex items-center gap-1">
							<Badge variant="outline" class="text-[10px] border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300 font-semibold">
								No confirmado
							</Badge>
							{#if availableTabs.length === 1}
								<button
									type="button"
									class="p-1.5 text-muted-foreground hover:text-foreground rounded-md hover:bg-muted cursor-pointer"
									onclick={onClose}
									title="Ocultar panel lateral"
								>
									<X class="size-4" />
								</button>
							{/if}
						</div>
					</div>

					<div class="flex-1 min-h-0 overflow-y-auto p-4 space-y-4 text-xs">
						<div class="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 space-y-1.5">
							<div class="flex items-center gap-1.5 font-bold text-amber-900 dark:text-amber-300">
								<CircleAlert class="size-4 text-amber-600 shrink-0" />
								<span>Revisión de Pago Pendiente</span>
							</div>
							<p class="text-[11px] text-amber-800/90 dark:text-amber-300/90 leading-relaxed">
								Revisa el comprobante enviado en el chat y corrobora la acreditación en tu cuenta bancaria. Luego ingresa el monto cobrado para confirmar o rechazar la orden.
							</p>
						</div>

						<div class="rounded-xl border border-border bg-muted/10 p-3 space-y-2">
							<span class="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block">
								Datos de Entrega
							</span>
							<div class="space-y-1.5 text-xs">
								<div class="flex items-center justify-between">
									<span class="text-muted-foreground">Cliente:</span>
									<span class="font-semibold text-foreground">{activeUnconfirmedOrder.customerName}</span>
								</div>
								<div class="flex items-center justify-between">
									<span class="text-muted-foreground">WhatsApp:</span>
									<span class="font-mono text-foreground">{formatPhoneNumber(activeUnconfirmedOrder.transactionId || activeConversationPhone)}</span>
								</div>
								{#if activeUnconfirmedOrder.deliveryDate}
									<div class="flex items-center justify-between">
										<span class="text-muted-foreground">Fecha solicitada:</span>
										<span
											class="font-semibold text-foreground"
											title={formatFullDateTime(activeUnconfirmedOrder.deliveryDate)}
										>
											{formatSmartDateTime(activeUnconfirmedOrder.deliveryDate)}
										</span>
									</div>
								{/if}
							</div>
						</div>

						<div class="rounded-xl border border-border bg-background p-3 space-y-2.5">
							<span class="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block">
								Productos Solicitados
							</span>
							{#if activeUnconfirmedOrder.items && activeUnconfirmedOrder.items.length > 0}
								<div class="divide-y divide-border/40">
									{#each activeUnconfirmedOrder.items as item}
										{@const lineDisplay = extractDraftLineDisplay(item)}
										<div class="py-2 flex items-start justify-between gap-2 text-xs">
											<div class="min-w-0 flex-1 space-y-0.5">
												<span class="font-semibold text-foreground block truncate">{lineDisplay.productName}</span>
												<span class="text-[10px] text-muted-foreground block">
													Cant: {lineDisplay.quantity} × ${(lineDisplay.unitPrice ?? item.unitPrice).toLocaleString('es-AR')}
												</span>
												{#if lineDisplay.optionsSummary}
													<p class="text-[10px] text-primary/90 leading-snug">{lineDisplay.optionsSummary}</p>
												{/if}
												{#if lineDisplay.notes}
													<p class="text-[10px] text-muted-foreground italic leading-snug">Nota: {lineDisplay.notes}</p>
												{/if}
											</div>
											<span class="font-bold text-foreground shrink-0">
												${(item.quantity * item.unitPrice).toLocaleString('es-AR')}
											</span>
										</div>
									{/each}
								</div>
							{:else}
								<p class="text-[11px] text-muted-foreground italic">Detalle de productos guardado en orden.</p>
							{/if}

							{#if activeUnconfirmedOrder.notes}
								<div class="pt-2 border-t border-border/40 space-y-1">
									<span class="text-[10px] font-semibold text-muted-foreground">Notas / Aclaraciones:</span>
									<p class="text-[11px] text-foreground bg-muted/30 p-2 rounded-lg font-mono whitespace-pre-wrap">{activeUnconfirmedOrder.notes}</p>
								</div>
							{/if}
						</div>

						<div class="p-3 rounded-xl border border-border bg-muted/20 flex items-center justify-between">
							<div>
								<span class="text-[10px] font-semibold text-muted-foreground block">Monto Total del Pedido</span>
								<span class="text-lg font-black text-foreground">
									${activeUnconfirmedOrder.totalAmount.toLocaleString('es-AR')}
								</span>
							</div>
							<Badge variant="outline" class="border-amber-500/40 bg-amber-500/10 text-amber-700 text-xs font-bold">
								Por cobrar
							</Badge>
						</div>
					</div>

					<div class="p-3.5 border-t border-border bg-background space-y-2 shrink-0">
						<div class="grid grid-cols-2 gap-2">
							<Button
								type="button"
								variant="outline"
								class="h-10 sm:h-9 text-xs border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive font-semibold gap-1.5 cursor-pointer"
								onclick={() => onOpenRejectOrderModal(activeUnconfirmedOrder)}
							>
								<CircleX class="size-4" />
								<span>Rechazar</span>
							</Button>

							<Button
								type="button"
								class="h-10 sm:h-9 text-xs bg-emerald-600 hover:bg-emerald-700 text-white font-semibold gap-1.5 cursor-pointer shadow-xs"
								onclick={() => onOpenConfirmOrderModal(activeUnconfirmedOrder)}
							>
								<CircleCheck class="size-4" />
								<span>Confirmar</span>
							</Button>
						</div>
					</div>
				</div>
			{:else if selectedTab === 'draft' && activeDraft}
				<div class="flex-1 min-h-0 flex flex-col overflow-hidden">
					<OrderDraftEditorPanel
						{businessId}
						draft={activeDraft}
						{catalogProducts}
						{currencySymbol}
						{onClose}
						onUpdated={onDraftUpdated}
						onConverted={onDraftConverted}
						onDiscarded={onDraftDiscarded}
					/>
				</div>
			{:else if activeChatOrders.length > 0}
				<div class="w-full flex flex-col flex-1 min-h-0 overflow-hidden">
					<div class="p-3 sm:px-4 border-b border-border flex items-center justify-between bg-muted/20 shrink-0">
						<div class="flex items-center gap-2">
							<div class="flex size-7 items-center justify-center rounded-lg bg-primary/15 text-primary">
								<ShoppingBag class="size-4" />
							</div>
							<div>
								<h3 class="text-xs font-bold text-foreground">
									Pedidos de este chat
								</h3>
								<span class="text-[10px] text-muted-foreground font-medium">
									{activeChatOrders.length} {activeChatOrders.length === 1 ? 'pedido registrado' : 'pedidos registrados'}
								</span>
							</div>
						</div>
						{#if availableTabs.length === 1}
							<button
								type="button"
								class="p-1.5 text-muted-foreground hover:text-foreground rounded-md hover:bg-muted cursor-pointer"
								onclick={onClose}
								title="Ocultar panel lateral"
							>
								<X class="size-4" />
							</button>
						{/if}
					</div>

					<div class="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-3 text-xs">
						{#each activeChatOrders as ord (ord.id)}
							{@const meta = getOrderStatusMeta(ord.status)}
							{@const balance = Math.max(0, (ord.totalAmount || 0) - (ord.paidAmount || 0))}
							<div class="rounded-xl border border-border bg-background p-3 space-y-2 shadow-2xs">
								<div class="flex items-center justify-between gap-2">
									<span class="font-mono font-bold text-foreground">#{ord.orderNumber}</span>
									<Badge variant="outline" class="text-[10px] font-semibold {meta.badgeClass}">
										{meta.label}
									</Badge>
								</div>

								{#if ord.deliveryDate}
									<div
										class="flex items-center gap-1.5 text-[11px] text-muted-foreground"
										title={formatFullDateTime(ord.deliveryDate)}
									>
										<Calendar class="size-3 shrink-0" />
										<span>{formatSmartDateTime(ord.deliveryDate)}</span>
									</div>
								{/if}

								{#if ord.items?.length}
									<div class="text-[11px] text-foreground/90 space-y-1.5 pt-1 border-t border-border/40">
										{#each ord.items as item}
											{@const lineDisplay = extractDraftLineDisplay(item)}
											<div class="flex items-start justify-between gap-2">
												<div class="min-w-0 flex-1 space-y-0.5">
													<span class="block leading-snug">{item.quantity}× {item.productName}</span>
													{#if lineDisplay.optionsSummary}
														<p class="text-[10px] text-primary/90 leading-snug">{lineDisplay.optionsSummary}</p>
													{/if}
													{#if lineDisplay.notes}
														<p class="text-[10px] text-muted-foreground italic leading-snug">Nota: {lineDisplay.notes}</p>
													{/if}
												</div>
												<span class="font-mono text-muted-foreground shrink-0">
													${(item.quantity * item.unitPrice).toLocaleString('es-AR')}
												</span>
											</div>
										{/each}
									</div>
								{/if}

								<div class="flex items-center justify-between pt-1.5 border-t border-border/40">
									<div>
										<span class="font-mono font-bold text-foreground">
											${(ord.totalAmount || 0).toLocaleString('es-AR')}
										</span>
										{#if ord.status !== 'cancelled'}
											<span class="ml-1.5 text-[10px] {balance <= 0 ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : 'text-amber-700 dark:text-amber-400'}">
												{balance <= 0 ? 'Pagado' : `Debe $${balance.toLocaleString('es-AR')}`}
											</span>
										{/if}
									</div>
									{#if ord.status === 'unconfirmed'}
										<Button
											type="button"
											size="sm"
											class="h-8 sm:h-6.5 text-[11px] sm:text-[10px] bg-emerald-600 hover:bg-emerald-700 text-white font-semibold cursor-pointer"
											onclick={() => onOpenConfirmOrderModal(ord)}
										>
											Confirmar
										</Button>
									{/if}
								</div>
							</div>
						{/each}
					</div>
				</div>
			{/if}
		</div>
	</div>
{/if}
