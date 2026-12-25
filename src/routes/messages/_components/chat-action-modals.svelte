<script lang="ts">
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import Check from '@lucide/svelte/icons/check';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import CircleX from '@lucide/svelte/icons/circle-x';
	import Pencil from '@lucide/svelte/icons/pencil';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import X from '@lucide/svelte/icons/x';

	interface Props {
		showRenameModal: boolean;
		renameContactInput: string;
		isRenamingContact: boolean;
		onSaveContactName: () => void;

		showClearChatModal: boolean;
		isClearingChat: boolean;
		onClearChat: () => void;

		showConfirmOrderModal: boolean;
		selectedOrderToConfirm: any | null;
		confirmPaidAmount: number;
		sendWhatsAppConfirm: boolean;
		isConfirmingOrder: boolean;
		onConfirmOrder: () => void;

		showRejectOrderModal: boolean;
		selectedOrderToReject: any | null;
		rejectReason: string;
		sendWhatsAppReject: boolean;
		isRejectingOrder: boolean;
		onRejectOrder: () => void;
	}

	let {
		showRenameModal = $bindable(),
		renameContactInput = $bindable(),
		isRenamingContact,
		onSaveContactName,
		showClearChatModal = $bindable(),
		isClearingChat,
		onClearChat,
		showConfirmOrderModal = $bindable(),
		selectedOrderToConfirm,
		confirmPaidAmount = $bindable(),
		sendWhatsAppConfirm = $bindable(),
		isConfirmingOrder,
		onConfirmOrder,
		showRejectOrderModal = $bindable(),
		selectedOrderToReject,
		rejectReason = $bindable(),
		sendWhatsAppReject = $bindable(),
		isRejectingOrder,
		onRejectOrder
	}: Props = $props();
</script>

<!-- MODAL RENOMBRAR CONTACTO -->
{#if showRenameModal}
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 backdrop-blur-[2px] p-0 sm:p-4 animate-in fade-in duration-200"
		role="dialog"
		aria-modal="true"
		tabindex="-1"
		onclick={(e) => {
			if (e.target === e.currentTarget && !isRenamingContact) showRenameModal = false;
		}}
	>
		<div class="w-full max-w-full sm:max-w-sm rounded-t-2xl sm:rounded-2xl border-t sm:border border-border bg-card p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5 shadow-2xl space-y-3">
			<div class="flex items-center justify-between gap-2">
				<div class="flex items-center gap-2">
					<Pencil class="size-4 text-success" />
					<h3 class="font-bold text-sm">Editar nombre del contacto</h3>
				</div>
				<button
					type="button"
					class="flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
					onclick={() => (showRenameModal = false)}
					aria-label="Cerrar"
				>
					<X class="size-4" />
				</button>
			</div>

			<div class="space-y-1">
				<label for="rename-contact-input" class="text-xs text-muted-foreground">Nombre para este cliente:</label>
				<Input id="rename-contact-input" bind:value={renameContactInput} class="h-10 sm:h-9 text-base sm:text-xs" />
			</div>

			<div class="flex items-center justify-end gap-2 pt-2">
				<Button
					type="button"
					variant="outline"
					size="sm"
					class="text-xs h-10 sm:h-8"
					disabled={isRenamingContact}
					onclick={() => (showRenameModal = false)}
				>
					Cancelar
				</Button>
				<Button
					type="button"
					size="sm"
					class="text-xs h-10 sm:h-8 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
					disabled={isRenamingContact || !renameContactInput.trim()}
					onclick={onSaveContactName}
				>
					Guardar
				</Button>
			</div>
		</div>
	</div>
{/if}

<!-- MODAL VACIAR CHAT -->
{#if showClearChatModal}
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 backdrop-blur-[2px] p-0 sm:p-4 animate-in fade-in duration-200"
		role="dialog"
		aria-modal="true"
		tabindex="-1"
		onclick={(e) => {
			if (e.target === e.currentTarget && !isClearingChat) showClearChatModal = false;
		}}
	>
		<div class="w-full max-w-full sm:max-w-sm rounded-t-2xl sm:rounded-2xl border-t sm:border border-border bg-card p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5 shadow-2xl space-y-3">
			<div class="flex items-center gap-3 text-destructive">
				<Trash2 class="size-5" />
				<h3 class="font-bold text-sm text-foreground">¿Vaciar este chat?</h3>
			</div>

			<p class="text-xs text-muted-foreground leading-relaxed">
				Se borrarán todos los mensajes de este chat en GiveOS. El cliente en su teléfono seguirá teniendo su historial.
			</p>

			<div class="flex items-center justify-end gap-2 pt-2">
				<Button
					type="button"
					variant="outline"
					size="sm"
					class="text-xs h-10 sm:h-8"
					disabled={isClearingChat}
					onclick={() => (showClearChatModal = false)}
				>
					Cancelar
				</Button>
				<Button
					type="button"
					variant="destructive"
					size="sm"
					class="text-xs h-10 sm:h-8 font-semibold"
					disabled={isClearingChat}
					onclick={onClearChat}
				>
					{#if isClearingChat}
						<RefreshCw class="size-3.5 animate-spin" />
						<span>Borrando...</span>
					{:else}
						<span>Sí, vaciar chat</span>
					{/if}
				</Button>
			</div>
		</div>
	</div>
{/if}

<!-- MODAL CONFIRMAR PEDIDO DE WHATSAPP -->
{#if showConfirmOrderModal && selectedOrderToConfirm}
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 backdrop-blur-[2px] p-0 sm:p-4 animate-in fade-in duration-200"
		role="dialog"
		aria-modal="true"
		tabindex="-1"
		onclick={(e) => {
			if (e.target === e.currentTarget && !isConfirmingOrder) showConfirmOrderModal = false;
		}}
	>
		<div class="w-full max-w-full sm:max-w-md max-h-[92dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl border-t sm:border border-border bg-card p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5 shadow-2xl space-y-3">
			<div class="flex items-center justify-between border-b border-border pb-3">
				<div class="flex items-center gap-2">
					<CircleCheck class="size-5 text-success" />
					<h3 class="font-bold text-sm">Confirmar Pedido #{selectedOrderToConfirm.orderNumber}</h3>
				</div>
				<button
					type="button"
					class="flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
					onclick={() => (showConfirmOrderModal = false)}
					aria-label="Cerrar"
				>
					<X class="size-4" />
				</button>
			</div>

			<div class="space-y-3 text-xs">
				<div class="p-3 rounded-xl border border-border bg-muted/30 space-y-1">
					<p class="text-muted-foreground">
						Cliente: <strong class="text-foreground">{selectedOrderToConfirm.customerName}</strong>
					</p>
					<p class="text-muted-foreground">
						Total del pedido: <strong class="text-foreground">${selectedOrderToConfirm.totalAmount.toLocaleString('es-AR')}</strong>
					</p>
				</div>

				<div class="space-y-1.5">
					<label for="confirm-paid-input" class="text-xs font-semibold text-foreground">
						Monto cobrado/acreditado (según comprobante):
					</label>
					<Input
						id="confirm-paid-input"
						type="number"
						step="any"
						bind:value={confirmPaidAmount}
						class="h-10 sm:h-9 font-mono text-base sm:text-xs"
					/>
					{#if confirmPaidAmount < selectedOrderToConfirm.totalAmount}
						<p class="text-[11px] text-amber-600 dark:text-amber-400 font-medium">
							⚠️ Se registrará como <strong>pago parcial</strong> (Saldo pendiente: ${(selectedOrderToConfirm.totalAmount - confirmPaidAmount).toLocaleString('es-AR')}).
						</p>
					{:else}
						<p class="text-[11px] text-success dark:text-success/90 font-medium">
							✓ Se registrará como <strong>pago completo</strong>.
						</p>
					{/if}
				</div>

				<label class="flex items-center gap-2 pt-1 cursor-pointer">
					<input
						type="checkbox"
						bind:checked={sendWhatsAppConfirm}
						class="size-4 rounded border-input text-success focus:ring-success"
					/>
					<span class="text-xs text-muted-foreground">
						Enviar mensaje de confirmación por WhatsApp al cliente automáticamente.
					</span>
				</label>
			</div>

			<div class="flex items-center justify-end gap-2 pt-2 border-t border-border">
				<Button
					type="button"
					variant="outline"
					size="sm"
					class="text-xs h-10 sm:h-8"
					disabled={isConfirmingOrder}
					onclick={() => (showConfirmOrderModal = false)}
				>
					Cancelar
				</Button>
				<Button
					type="button"
					size="sm"
					class="text-xs h-10 sm:h-8 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold gap-1.5 cursor-pointer shadow-xs"
					disabled={isConfirmingOrder}
					onclick={onConfirmOrder}
				>
					{#if isConfirmingOrder}
						<RefreshCw class="size-3.5 animate-spin" />
						<span>Confirmando...</span>
					{:else}
						<Check class="size-3.5" />
						<span>Confirmar Pedido</span>
					{/if}
				</Button>
			</div>
		</div>
	</div>
{/if}

<!-- MODAL RECHAZAR PEDIDO DE WHATSAPP -->
{#if showRejectOrderModal && selectedOrderToReject}
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 backdrop-blur-[2px] p-0 sm:p-4 animate-in fade-in duration-200"
		role="dialog"
		aria-modal="true"
		tabindex="-1"
		onclick={(e) => {
			if (e.target === e.currentTarget && !isRejectingOrder) showRejectOrderModal = false;
		}}
	>
		<div class="w-full max-w-full sm:max-w-md max-h-[92dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl border-t sm:border border-border bg-card p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5 shadow-2xl space-y-3">
			<div class="flex items-center justify-between border-b border-border pb-3">
				<div class="flex items-center gap-2 text-destructive">
					<CircleX class="size-5" />
					<h3 class="font-bold text-sm text-foreground">Rechazar Pedido #{selectedOrderToReject.orderNumber}</h3>
				</div>
				<button
					type="button"
					class="flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
					onclick={() => (showRejectOrderModal = false)}
					aria-label="Cerrar"
				>
					<X class="size-4" />
				</button>
			</div>

			<div class="space-y-3 text-xs">
				<div class="p-3 rounded-xl border border-destructive/20 bg-destructive/5 space-y-1">
					<p class="text-muted-foreground">
						Cliente: <strong class="text-foreground">{selectedOrderToReject.customerName}</strong>
					</p>
					<p class="text-muted-foreground">
						Total a cancelar: <strong class="text-foreground">${selectedOrderToReject.totalAmount.toLocaleString('es-AR')}</strong>
					</p>
					<p class="text-[11px] text-muted-foreground pt-1">
						El pedido pasará a estado <strong>cancelado</strong> y se removerá de la lista de órdenes pendientes.
					</p>
				</div>

				<div class="space-y-1.5">
					<label for="reject-reason-input" class="text-xs font-semibold text-foreground">
						Motivo del rechazo (opcional):
					</label>
					<Input
						id="reject-reason-input"
						placeholder="Ej: Comprobante no válido o no acreditado en cuenta"
						bind:value={rejectReason}
						class="h-10 sm:h-9 text-base sm:text-xs"
					/>
					<div class="flex flex-wrap gap-1.5 pt-0.5">
						<button
							type="button"
							class="text-[11px] sm:text-[10px] px-2.5 py-1 sm:py-0.5 rounded-full border border-border bg-muted/40 hover:bg-muted text-muted-foreground hover:text-foreground cursor-pointer"
							onclick={() => (rejectReason = 'Comprobante no acreditado en cuenta bancaria')}
						>
							Pago no acreditado
						</button>
						<button
							type="button"
							class="text-[11px] sm:text-[10px] px-2.5 py-1 sm:py-0.5 rounded-full border border-border bg-muted/40 hover:bg-muted text-muted-foreground hover:text-foreground cursor-pointer"
							onclick={() => (rejectReason = 'Sin disponibilidad para la fecha solicitada')}
						>
							Sin disponibilidad
						</button>
						<button
							type="button"
							class="text-[11px] sm:text-[10px] px-2.5 py-1 sm:py-0.5 rounded-full border border-border bg-muted/40 hover:bg-muted text-muted-foreground hover:text-foreground cursor-pointer"
							onclick={() => (rejectReason = 'Cancelado a pedido del cliente')}
						>
							Cancelado por cliente
						</button>
					</div>
				</div>

				<label class="flex items-center gap-2 pt-1 cursor-pointer">
					<input
						type="checkbox"
						bind:checked={sendWhatsAppReject}
						class="size-4 rounded border-input text-destructive focus:ring-destructive"
					/>
					<span class="text-xs text-muted-foreground">
						Enviar aviso por WhatsApp informando el rechazo al cliente automáticamente.
					</span>
				</label>
			</div>

			<div class="flex items-center justify-end gap-2 pt-2 border-t border-border">
				<Button
					type="button"
					variant="outline"
					size="sm"
					class="text-xs h-10 sm:h-8"
					disabled={isRejectingOrder}
					onclick={() => (showRejectOrderModal = false)}
				>
					Volver
				</Button>
				<Button
					type="button"
					size="sm"
					variant="destructive"
					class="text-xs h-10 sm:h-8 font-semibold gap-1.5 cursor-pointer"
					disabled={isRejectingOrder}
					onclick={onRejectOrder}
				>
					{#if isRejectingOrder}
						<RefreshCw class="size-3.5 animate-spin" />
						<span>Rechazando...</span>
					{:else}
						<CircleX class="size-3.5" />
						<span>Confirmar Rechazo</span>
					{/if}
				</Button>
			</div>
		</div>
	</div>
{/if}
