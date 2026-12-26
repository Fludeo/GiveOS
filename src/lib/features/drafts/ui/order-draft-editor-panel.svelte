<script lang="ts">
	import { Button } from '#lib/components/ui/button';
	import { HoldConfirmButton } from '#lib/components/ui/hold-confirm-button';
	import { Badge } from '#lib/components/ui/badge';
	import { Input } from '#lib/components/ui/input';
	import { toast } from '#lib/components/ui/toast';
	import FilePenLine from '@lucide/svelte/icons/file-pen-line';
	import Plus from '@lucide/svelte/icons/plus';
	import Minus from '@lucide/svelte/icons/minus';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Check from '@lucide/svelte/icons/check';
	import Save from '@lucide/svelte/icons/save';
	import X from '@lucide/svelte/icons/x';
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import type {
		ChatOrderDraftItem,
		ChatOrderDraftSummary
	} from '#lib/features/messaging/domain/chat.entity';
	import { extractDraftLineDisplay } from '#lib/features/drafts/domain/draft-display';

	interface CatalogProductOption {
		id: string;
		code: string;
		name: string;
		salePrice: number;
	}

	interface Props {
		businessId: string;
		draft: ChatOrderDraftSummary;
		catalogProducts?: CatalogProductOption[];
		currencySymbol?: string;
		onClose?: () => void;
		onUpdated?: (draft: ChatOrderDraftSummary) => void;
		onConverted?: (order: any) => void;
		onDiscarded?: () => void;
	}

	let {
		businessId,
		draft,
		catalogProducts = [],
		currencySymbol = '$',
		onClose,
		onUpdated,
		onConverted,
		onDiscarded
	}: Props = $props();

	let customerName = $state('');
	let deliveryDate = $state('');
	let notes = $state('');
	let items = $state<ChatOrderDraftItem[]>([]);
	let selectedProductToAdd = $state('');
	let isDirty = $state(false);
	let isSaving = $state(false);
	let isConverting = $state(false);
	let isDiscarding = $state(false);

	// Sincronizar cuando llega una actualización externa (SSE) si no hay cambios locales sin guardar
	$effect(() => {
		if (!isDirty && draft) {
			customerName = draft.customerName || '';
			deliveryDate = draft.deliveryDate || '';
			notes = draft.notes || '';
			items = (draft.items || []).map((i) => ({ ...i }));
		}
	});

	const estimatedTotal = $derived(
		items.reduce((acc, item) => acc + (item.unitPrice || 0) * (item.quantity || 1), 0)
	);

	function updateQty(index: number, delta: number) {
		const next = [...items];
		const updatedQty = (next[index].quantity || 1) + delta;
		if (updatedQty <= 0) {
			next.splice(index, 1);
		} else {
			next[index] = { ...next[index], quantity: updatedQty };
		}
		items = next;
		isDirty = true;
	}

	function removeItem(index: number) {
		items = items.filter((_, i) => i !== index);
		isDirty = true;
	}

	function handleAddProduct() {
		if (!selectedProductToAdd) return;
		const prod = catalogProducts.find((p) => p.id === selectedProductToAdd);
		if (!prod) return;

		const existingIdx = items.findIndex((i) => i.salesProductId === prod.id);
		if (existingIdx >= 0) {
			updateQty(existingIdx, 1);
		} else {
			items = [
				...items,
				{
					salesProductId: prod.id,
					productName: prod.name,
					unitPrice: prod.salePrice,
					quantity: 1,
					fulfillmentType: deliveryDate ? 'preorder' : 'immediate'
				}
			];
			isDirty = true;
		}
		selectedProductToAdd = '';
	}

	async function handleSaveDraft(): Promise<boolean> {
		isSaving = true;
		try {
			const res = await fetch('/api/integrations/whatsapp/draft/action', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					businessId,
					action: 'update',
					draftId: draft.draftId,
					contactId: draft.phone,
					channel: draft.channel,
					customerName,
					deliveryDate,
					notes,
					items
				})
			});
			const result = await res.json();
			if (!res.ok || !result.success) {
				throw new Error(result.error || 'No se pudo guardar el borrador');
			}
			isDirty = false;
			onUpdated?.(result.draft);
			toast.success('Borrador actualizado', 'Los cambios del borrador fueron guardados.');
			return true;
		} catch (e: any) {
			toast.error('Error al guardar borrador', e.message || 'Error de red');
			return false;
		} finally {
			isSaving = false;
		}
	}

	async function handleConvertToOrder() {
		if (isDirty) {
			const saved = await handleSaveDraft();
			if (!saved) return;
		}
		isConverting = true;
		try {
			const res = await fetch('/api/integrations/whatsapp/draft/action', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					businessId,
					action: 'convert',
					draftId: draft.draftId,
					contactId: draft.phone,
					channel: draft.channel,
					customerName
				})
			});
			const result = await res.json();
			if (!res.ok || !result.success) {
				throw new Error(result.error || 'No se pudo convertir el borrador en pedido');
			}
			toast.success(
				'Pedido creado desde borrador',
				`Orden #${result.order?.orderNumber || ''} lista para confirmar.`
			);
			onConverted?.(result.order);
		} catch (e: any) {
			toast.error('Error al convertir', e.message || 'Error de red');
		} finally {
			isConverting = false;
		}
	}

	async function handleDiscardDraft() {
		isDiscarding = true;
		try {
			const res = await fetch('/api/integrations/whatsapp/draft/action', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					businessId,
					action: 'discard',
					draftId: draft.draftId,
					contactId: draft.phone,
					channel: draft.channel
				})
			});
			const result = await res.json();
			if (!res.ok || !result.success) {
				throw new Error(result.error || 'No se pudo descartar el borrador');
			}
			isDirty = false;
			toast.info('Borrador descartado', 'Se eliminó el borrador activo de este chat.');
			onDiscarded?.();
		} catch (e: any) {
			toast.error('Error al descartar', e.message || 'Error de red');
		} finally {
			isDiscarding = false;
		}
	}
</script>

<div class="w-full flex flex-col h-full overflow-hidden">
	<!-- Header -->
	<div class="p-3 sm:px-4 border-b border-border flex items-center justify-between bg-muted/20 shrink-0">
		<div class="flex items-center gap-2">
			<div class="flex size-7 items-center justify-center rounded-lg bg-primary/15 text-primary">
				<FilePenLine class="size-4" />
			</div>
			<div>
				<h3 class="text-xs font-bold text-foreground">Borrador de Pedido</h3>
				<span class="text-[10px] text-muted-foreground font-medium">
					{draft.readyForPayment ? 'Listo para pago / convertir' : 'En armado en vivo'}
				</span>
			</div>
		</div>

		<div class="flex items-center gap-1">
			<Badge
				variant="outline"
				class="text-[10px] {draft.readyForPayment
					? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
					: 'border-primary/30 bg-primary/10 text-primary'} font-semibold"
			>
				{draft.readyForPayment ? 'Completo' : 'Draft'}
			</Badge>
			{#if onClose}
				<button
					type="button"
					class="p-1 text-muted-foreground hover:text-foreground rounded-md hover:bg-muted cursor-pointer"
					onclick={onClose}
					title="Ocultar panel lateral"
				>
					<X class="size-4" />
				</button>
			{/if}
		</div>
	</div>

	<!-- Body -->
	<div class="flex-1 min-h-0 overflow-y-auto p-4 space-y-4 text-xs">
		{#if draft.missingFields.length > 0}
			<div class="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 space-y-1">
				<div class="flex items-center gap-1.5 font-bold text-amber-900 dark:text-amber-300">
					<CircleAlert class="size-3.5 text-amber-600 shrink-0" />
					<span>Datos pendientes</span>
				</div>
				<ul class="list-disc list-inside text-[11px] text-amber-800/90 dark:text-amber-300/90 space-y-0.5">
					{#each draft.missingFields as field}
						<li>{field}</li>
					{/each}
				</ul>
			</div>
		{/if}

		<!-- Datos editables del cliente -->
		<div class="rounded-xl border border-border bg-muted/10 p-3 space-y-2.5">
			<span class="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block">
				Datos del pedido (editable)
			</span>
			<div class="space-y-2">
				<div>
					<label for="draft-customer-name" class="text-[10px] text-muted-foreground block mb-1">
						Nombre del cliente
					</label>
					<Input
						id="draft-customer-name"
						type="text"
						bind:value={customerName}
						oninput={() => (isDirty = true)}
						placeholder="Ej. María Gómez"
						class="h-10 sm:h-8 text-base sm:text-xs"
					/>
				</div>
				<div>
					<label for="draft-delivery-date" class="text-[10px] text-muted-foreground block mb-1">
						Fecha y horario de entrega
					</label>
					<Input
						id="draft-delivery-date"
						type="text"
						bind:value={deliveryDate}
						oninput={() => (isDirty = true)}
						placeholder="Ej. 2026-12-05 16:00"
						class="h-10 sm:h-8 text-base sm:text-xs"
					/>
				</div>
				<div>
					<label for="draft-notes" class="text-[10px] text-muted-foreground block mb-1">
						Notas / dedicatoria
					</label>
					<Input
						id="draft-notes"
						type="text"
						bind:value={notes}
						oninput={() => (isDirty = true)}
						placeholder="Aclaraciones del pedido..."
						class="h-10 sm:h-8 text-base sm:text-xs"
					/>
				</div>
			</div>
		</div>

		<!-- Productos editables -->
		<div class="rounded-xl border border-border bg-background p-3 space-y-2.5">
			<span class="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block">
				Productos ({items.length})
			</span>

			{#if items.length > 0}
				<div class="divide-y divide-border/40">
					{#each items as item, idx (item.salesProductId + '_' + idx)}
						{@const lineDisplay = extractDraftLineDisplay(item)}
						<div class="py-2.5 space-y-1.5">
							<div class="flex items-center justify-between gap-2">
								<div class="min-w-0 flex-1">
									<span class="font-semibold text-foreground block truncate">
										{lineDisplay.productName}
									</span>
									<span class="text-[10px] text-muted-foreground">
										{currencySymbol}{item.unitPrice.toLocaleString('es-AR')} c/u · Subtotal:
										{currencySymbol}{(item.unitPrice * item.quantity).toLocaleString('es-AR')}
									</span>
								</div>
								<div class="flex items-center gap-1 shrink-0">
									<button
										type="button"
										class="size-8 sm:size-6 flex items-center justify-center rounded border border-border hover:bg-muted cursor-pointer"
										onclick={() => updateQty(idx, -1)}
										aria-label="Restar cantidad"
									>
										<Minus class="size-3.5 sm:size-3" />
									</button>
									<span class="w-6 text-center font-mono font-bold text-xs">{item.quantity}</span>
									<button
										type="button"
										class="size-8 sm:size-6 flex items-center justify-center rounded border border-border hover:bg-muted cursor-pointer"
										onclick={() => updateQty(idx, 1)}
										aria-label="Sumar cantidad"
									>
										<Plus class="size-3.5 sm:size-3" />
									</button>
									<button
										type="button"
										class="size-8 sm:size-6 flex items-center justify-center rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer ml-0.5"
										onclick={() => removeItem(idx)}
										aria-label="Quitar producto"
									>
										<Trash2 class="size-3.5 sm:size-3" />
									</button>
								</div>
							</div>

							{#if lineDisplay.optionsSummary}
								<p class="text-[10px] text-primary/90 leading-snug">
									{lineDisplay.optionsSummary}
								</p>
							{/if}

							{#if lineDisplay.missingOptions.length > 0}
								<span class="inline-block rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:text-amber-300">
									Falta: {lineDisplay.missingOptions.join(', ')}
								</span>
							{/if}

							<Input
								type="text"
								value={item.notes ?? ''}
								oninput={(e) => {
									const next = [...items];
									next[idx] = { ...next[idx], notes: e.currentTarget.value };
									items = next;
									isDirty = true;
								}}
								placeholder="Nota del producto..."
								class="h-8 sm:h-7 text-xs bg-muted/20"
							/>
						</div>
					{/each}
				</div>
			{:else}
				<p class="text-[11px] text-muted-foreground italic">Sin productos agregados aún.</p>
			{/if}

			{#if catalogProducts.length > 0}
				<div class="pt-2 border-t border-border/40 flex items-center gap-1.5">
					<select
						bind:value={selectedProductToAdd}
						class="flex-1 min-w-0 h-10 sm:h-8 rounded-md border border-input bg-background px-2 text-base sm:text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
					>
						<option value="">+ Agregar producto...</option>
						{#each catalogProducts as prod (prod.id)}
							<option value={prod.id}>
								{prod.name} ({currencySymbol}{prod.salePrice.toLocaleString('es-AR')})
							</option>
						{/each}
					</select>
					<Button
						type="button"
						size="sm"
						variant="outline"
						class="h-10 sm:h-8 px-3 sm:px-2.5 text-xs shrink-0"
						disabled={!selectedProductToAdd}
						onclick={handleAddProduct}
					>
						<Plus class="size-4 sm:size-3.5" />
					</Button>
				</div>
			{/if}
		</div>

		<!-- Total estimado -->
		<div class="p-3 rounded-xl border border-border bg-muted/20 flex items-center justify-between">
			<div>
				<span class="text-[10px] font-semibold text-muted-foreground block">Total Estimado</span>
				<span class="text-lg font-black text-foreground">
					{currencySymbol}{estimatedTotal.toLocaleString('es-AR')}
				</span>
			</div>
			{#if isDirty}
				<Button
					type="button"
					size="sm"
					variant="outline"
					class="h-9 sm:h-8 text-xs gap-1"
					disabled={isSaving}
					onclick={handleSaveDraft}
				>
					{#if isSaving}
						<RefreshCw class="size-3 animate-spin" />
					{:else}
						<Save class="size-3" />
					{/if}
					<span>Guardar</span>
				</Button>
			{/if}
		</div>
	</div>

	<!-- Footer Actions -->
	<div class="p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] xl:pb-3 sm:px-4 border-t border-border bg-muted/10 flex flex-col gap-2 shrink-0">
		<Button
			type="button"
			size="sm"
			class="w-full h-11 sm:h-9 text-sm sm:text-xs bg-emerald-600 hover:bg-emerald-700 text-white font-semibold gap-1.5 cursor-pointer"
			disabled={isConverting || items.length === 0}
			onclick={handleConvertToOrder}
		>
			{#if isConverting}
				<RefreshCw class="size-3.5 animate-spin" />
				<span>Convirtiendo...</span>
			{:else}
				<Check class="size-3.5" />
				<span>Convertir en Pedido</span>
			{/if}
		</Button>
		<HoldConfirmButton
			variant="ghost"
			size="sm"
			durationMs={1000}
			hintLabel="Mantené..."
			class="w-full h-9 sm:h-8 text-xs text-muted-foreground hover:text-destructive hover:bg-destructive/10 gap-1.5"
			disabled={isDiscarding}
			loading={isDiscarding}
			onConfirm={handleDiscardDraft}
			title="Mantené presionado para descartar el borrador"
		>
			<Trash2 class="size-3.5" />
			<span>{isDiscarding ? 'Descartando...' : 'Descartar borrador'}</span>
		</HoldConfirmButton>
	</div>
</div>
