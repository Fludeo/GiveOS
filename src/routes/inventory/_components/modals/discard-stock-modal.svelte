<script lang="ts">
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import {
		getDirectUnitCost,
		formatUnit,
		roundStockQty,
		isBatchExpiringSoon,
		formatExpirationCountdown,
		type Item,
		type ItemStockBatch
	} from '#lib/features/items/domain/item.entity';
	import type { StockLossReason } from '#lib/features/items/domain/stock-loss.entity';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import { toast } from '#lib/components/ui/toast';
	import X from '@lucide/svelte/icons/x';
	import PackageX from '@lucide/svelte/icons/package-x';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import Timer from '@lucide/svelte/icons/timer';
	import Info from '@lucide/svelte/icons/info';
	import { formatCurrency, formatDate, getDaysAgo, formatQuantity } from '../utils';

	type ManualDiscardReason = Extract<
		StockLossReason,
		'expired' | 'damaged' | 'production_error' | 'leftover' | 'quality' | 'other'
	>;

	const MANUAL_DISCARD_REASONS: Array<{ value: ManualDiscardReason; label: string }> = [
		{ value: 'expired', label: 'Vencido / Caducado' },
		{ value: 'damaged', label: 'Dañado / Roto' },
		{ value: 'production_error', label: 'Error de producción / Quemado' },
		{ value: 'leftover', label: 'Sobrante del día' },
		{ value: 'quality', label: 'Calidad deficiente' },
		{ value: 'other', label: 'Otro' }
	];

	interface Props {
		open: boolean;
		item: Item | null;
		businessId: string;
		initialBatchId?: string | null;
		estimatedUnitCost?: number;
		actionPath?: string;
		zIndexClass?: string;
		onClose: () => void;
	}

	let {
		open = $bindable(),
		item,
		businessId,
		initialBatchId = null,
		estimatedUnitCost = 0,
		actionPath = '?/discardStock',
		zIndexClass = 'z-50',
		onClose
	}: Props = $props();

	let selectedBatchId = $state<string>('');
	let quantityInput = $state<string>('');
	let selectedReason = $state<ManualDiscardReason | ''>('');
	let hasUserSelectedReason = $state(false);
	let notes = $state<string>('');
	let skipCostImpact = $state(false);
	let isSubmitting = $state(false);
	let submitError = $state<string | null>(null);

	const activeBatches = $derived.by<ItemStockBatch[]>(() => {
		if (!item?.batches) return [];
		return item.batches.filter((b) => b.remainingQuantity > 0);
	});

	// Orden FEFO/FIFO idéntico al consumo de dominio (vencimiento más próximo primero, luego creación)
	const fefoSortedBatches = $derived.by<ItemStockBatch[]>(() => {
		return activeBatches
			.map((batch, index) => ({ batch, index }))
			.sort((a, b) => {
				const aExp = a.batch.expiresAt ? new Date(a.batch.expiresAt).getTime() : Infinity;
				const bExp = b.batch.expiresAt ? new Date(b.batch.expiresAt).getTime() : Infinity;
				const aSafe = Number.isFinite(aExp) ? aExp : Infinity;
				const bSafe = Number.isFinite(bExp) ? bExp : Infinity;
				if (aSafe !== bSafe) return aSafe - bSafe;
				return a.index - b.index;
			})
			.map((entry) => entry.batch);
	});

	const selectedBatch = $derived<ItemStockBatch | null>(
		selectedBatchId ? (activeBatches.find((b) => b.id === selectedBatchId) ?? null) : null
	);

	const unitLabel = $derived(item ? formatUnit(item.baseUnit) : '');

	const maxAvailableQty = $derived.by(() => {
		if (!item) return 0;
		if (selectedBatch) {
			return Math.max(0, selectedBatch.remainingQuantity);
		}
		return Math.max(0, item.currentStock);
	});

	const qtyNum = $derived.by(() => {
		const parsed = Number(quantityInput);
		return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
	});

	const isQtyExceeded = $derived(qtyNum > maxAvailableQty + 0.0005);

	const fallbackUnitCost = $derived.by(() => {
		if (!item) return 0;
		if (item.replenishmentMode !== 'buy') {
			return estimatedUnitCost > 0 ? estimatedUnitCost : getDirectUnitCost(item);
		}
		const direct = getDirectUnitCost(item);
		return direct > 0 ? direct : estimatedUnitCost;
	});

	const estimatedLossPreview = $derived.by(() => {
		if (!item || qtyNum <= 0) {
			return { totalCost: 0, effectiveUnitCost: fallbackUnitCost };
		}
		const effectiveQty = Math.min(qtyNum, maxAvailableQty > 0 ? maxAvailableQty : qtyNum);

		if (selectedBatch) {
			const unitCost = selectedBatch.unitCost > 0 ? selectedBatch.unitCost : fallbackUnitCost;
			return {
				totalCost: effectiveQty * unitCost,
				effectiveUnitCost: unitCost
			};
		}

		// Simulación FEFO/FIFO sobre lotes activos + posible remanente sin lote
		let remaining = effectiveQty;
		let totalCost = 0;

		for (const batch of fefoSortedBatches) {
			if (remaining <= 0) break;
			const take = Math.min(batch.remainingQuantity, remaining);
			const batchUnitCost = batch.unitCost > 0 ? batch.unitCost : fallbackUnitCost;
			totalCost += take * batchUnitCost;
			remaining = Math.max(0, remaining - take);
		}

		if (remaining > 0.0005) {
			totalCost += remaining * fallbackUnitCost;
		}

		return {
			totalCost,
			effectiveUnitCost: effectiveQty > 0 ? totalCost / effectiveQty : fallbackUnitCost
		};
	});

	const canSubmit = $derived(
		Boolean(
			item &&
				!isSubmitting &&
				qtyNum > 0 &&
				!isQtyExceeded &&
				maxAvailableQty > 0 &&
				selectedReason !== ''
		)
	);

	// Reiniciar estado cada vez que el modal se abre o cambia de ítem/lote inicial
	$effect(() => {
		if (open && item) {
			const batches = (item.batches ?? []).filter((b) => b.remainingQuantity > 0);
			const matchedBatch =
				initialBatchId && batches.find((b) => b.id === initialBatchId) ? initialBatchId : '';
			selectedBatchId = matchedBatch;
			quantityInput = '';
			const targetBatch = matchedBatch ? batches.find((b) => b.id === matchedBatch) : null;
			const now = new Date();
			const shouldDefaultExpired = Boolean(
				targetBatch?.expiresAt &&
					(new Date(targetBatch.expiresAt).getTime() <= now.getTime() ||
						isBatchExpiringSoon(targetBatch.expiresAt, now, 6))
			);
			selectedReason = shouldDefaultExpired ? 'expired' : '';
			hasUserSelectedReason = false;
			notes = '';
			skipCostImpact = false;
			submitError = null;
			isSubmitting = false;
		}
	});

	// Sugerir motivo 'expired' si el usuario elige un lote vencido o a <= 6 hs de vencer y aún no eligió motivo manualmente
	$effect(() => {
		if (open && !hasUserSelectedReason && selectedReason === '' && selectedBatch?.expiresAt) {
			const now = new Date();
			if (
				new Date(selectedBatch.expiresAt).getTime() <= now.getTime() ||
				isBatchExpiringSoon(selectedBatch.expiresAt, now, 6)
			) {
				selectedReason = 'expired';
			}
		}
	});

	// Ajustar cantidad si el usuario cambia a un lote con menor saldo disponible
	$effect(() => {
		if (open && qtyNum > maxAvailableQty + 0.0005 && maxAvailableQty > 0) {
			quantityInput = String(roundStockQty(maxAvailableQty));
		}
	});

	function setQuickFraction(fraction: number) {
		if (maxAvailableQty <= 0) return;
		if (fraction >= 1) {
			quantityInput = String(roundStockQty(maxAvailableQty));
			return;
		}
		const half = Math.round(maxAvailableQty * fraction * 100) / 100;
		const safeVal = half > 0 ? half : roundStockQty(maxAvailableQty * fraction);
		quantityInput = String(safeVal);
	}

	function handleClose() {
		if (isSubmitting) return;
		open = false;
		skipCostImpact = false;
		submitError = null;
		onClose();
	}

	function formatBatchOptionLabel(batch: ItemStockBatch): string {
		const datePart = `${formatDate(batch.createdAt)} (${getDaysAgo(batch.createdAt)})`;
		const qtyPart = `${formatQuantity(batch.remainingQuantity)} ${unitLabel} disp.`;
		const countdown = batch.expiresAt ? formatExpirationCountdown(batch.expiresAt) : null;
		const expPart = batch.expiresAt
			? countdown
				? ` · ${countdown}`
				: ` · Vto: ${formatDate(batch.expiresAt)}`
			: '';
		const costPart =
			batch.unitCost > 0
				? ` · ${formatCurrency(batch.unitCost)}/${unitLabel}`
				: fallbackUnitCost > 0
					? ` · ~${formatCurrency(fallbackUnitCost)}/${unitLabel}`
					: '';
		return `${datePart} — ${qtyPart}${expPart}${costPart}`;
	}
</script>

{#if open && item}
	<div
		class="fixed inset-0 {zIndexClass} flex items-end sm:items-center justify-center bg-foreground/50 p-0 sm:p-4 backdrop-blur-[1px]"
		role="dialog"
		aria-modal="true"
		aria-labelledby="discard-stock-modal-title"
	>
		<div
			class="flex max-h-[94vh] sm:max-h-[90vh] w-full max-w-full sm:max-w-lg flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border-t sm:border border-border bg-card shadow-2xl"
		>
			<!-- Encabezado -->
			<div class="flex items-start justify-between gap-3 border-b border-border px-5 py-4 sm:px-6">
				<div class="flex items-start gap-3 min-w-0">
					<div
						class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400"
					>
						<PackageX class="size-5" />
					</div>
					<div class="min-w-0 space-y-0.5">
						<div class="flex flex-wrap items-center gap-1.5">
							<span
								class="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] font-semibold text-muted-foreground"
							>
								{item.code}
							</span>
							<span
								class="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-400"
							>
								Registro de Merma
							</span>
						</div>
						<h2
							id="discard-stock-modal-title"
							class="text-base sm:text-lg font-bold text-foreground truncate"
						>
							Descartar: {item.name}
						</h2>
						<p class="text-xs text-muted-foreground">
							Descuenta stock físicamente perdido y contabiliza su costo como merma operativa.
						</p>
					</div>
				</div>
				<Button
					type="button"
					size="icon"
					variant="ghost"
					class="size-8 shrink-0"
					onclick={handleClose}
					disabled={isSubmitting}
				>
					<X class="size-4" />
				</Button>
			</div>

			<!-- Cuerpo del Formulario -->
			<form
				id="discard-stock-form"
				method="POST"
				action={actionPath}
				class="flex-1 space-y-4 overflow-y-auto px-5 py-4 sm:px-6"
				use:enhance={({ action }) => {
					submitError = null;
					isSubmitting = true;
					if (typeof window !== 'undefined') {
						const currentUrl = new URL(window.location.href);
						for (const [k, v] of currentUrl.searchParams.entries()) {
							if (!action.searchParams.has(k)) {
								action.searchParams.set(k, v);
							}
						}
					}
					return async ({ result }) => {
						isSubmitting = false;
						if (result.type === 'success') {
							const resData = result.data as
								| { success?: boolean; message?: string; lossCost?: number }
								| undefined;
							const lossHint =
								typeof resData?.lossCost === 'number' && resData.lossCost > 0
									? ` (${formatCurrency(resData.lossCost)})`
									: '';
							toast.success(
								'Merma registrada',
								resData?.message ?? `Descarte contabilizado correctamente${lossHint}.`
							);
							await invalidateAll();
							open = false;
							onClose();
						} else if (result.type === 'failure') {
							const resData = result.data as { error?: string } | undefined;
							const msg = resData?.error ?? 'No se pudo registrar el descarte.';
							submitError = msg;
							toast.error('No se pudo registrar la merma', msg);
						} else if (result.type === 'error') {
							const msg = 'Ocurrió un error inesperado al registrar la merma.';
							submitError = msg;
							toast.error('Error', msg);
						}
					};
				}}
			>
				<input type="hidden" name="businessId" value={businessId} />
				<input type="hidden" name="itemId" value={item.id} />
				<input type="hidden" name="reason" value={selectedReason} />
				<input type="hidden" name="skipCostImpact" value={skipCostImpact ? 'true' : 'false'} />

				{#if submitError}
					<div
						class="flex items-start gap-2.5 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive"
					>
						<TriangleAlert class="size-4 shrink-0 mt-0.5" />
						<span class="font-medium leading-relaxed">{submitError}</span>
					</div>
				{/if}

				<!-- Selector de Lote (cuando existen lotes activos) -->
				{#if activeBatches.length > 0}
					<div class="space-y-1.5">
						<Label for="discard-batch-select" class="text-xs font-semibold text-foreground">
							Lote a descontar
						</Label>
						<select
							id="discard-batch-select"
							name="batchId"
							bind:value={selectedBatchId}
							class="flex h-10 sm:h-9 w-full rounded-lg border border-input bg-background px-3 py-1.5 text-xs font-medium text-foreground shadow-2xs transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring cursor-pointer"
						>
							<option value="">
								Automático (primero en rotación · {formatQuantity(item.currentStock)} {unitLabel} disp.)
							</option>
							{#each fefoSortedBatches as batch (batch.id)}
								<option value={batch.id}>
									{formatBatchOptionLabel(batch)}
								</option>
							{/each}
						</select>
						{#if selectedBatch?.expiresAt}
							{@const selectedExpMs = new Date(selectedBatch.expiresAt).getTime()}
							{@const isSelectedPast = Number.isFinite(selectedExpMs) && selectedExpMs <= Date.now()}
							{@const isSelectedSoon = !isSelectedPast && isBatchExpiringSoon(selectedBatch.expiresAt)}
							{@const selectedCountdown = formatExpirationCountdown(selectedBatch.expiresAt)}
							<p
								class="inline-flex items-center gap-1 text-[11px] font-medium {isSelectedPast
									? 'text-destructive'
									: isSelectedSoon
										? 'text-amber-700 dark:text-amber-400'
										: 'text-muted-foreground'}"
							>
								<Timer class="size-3 shrink-0" />
								<span>
									Vencimiento del lote: {formatDate(selectedBatch.expiresAt)}{#if selectedCountdown} · {selectedCountdown}{/if}
								</span>
							</p>
						{/if}
					</div>
				{:else}
					<input type="hidden" name="batchId" value="" />
				{/if}

				<!-- Cantidad a descartar + accesos rápidos -->
				<div class="space-y-1.5">
					<div class="flex items-center justify-between gap-2">
						<Label for="discard-quantity-input" class="text-xs font-semibold text-foreground">
							Cantidad a descartar *
						</Label>
						<span class="font-mono text-[11px] text-muted-foreground">
							Disponible: <strong class="text-foreground">{formatQuantity(maxAvailableQty)} {unitLabel}</strong>
						</span>
					</div>

					<div class="flex items-center gap-2">
						<div class="relative flex-1">
							<Input
								id="discard-quantity-input"
								name="quantity"
								type="number"
								step="any"
								min="0"
								max={maxAvailableQty}
								bind:value={quantityInput}
								placeholder="0"
								required
								class="h-10 sm:h-9 pr-12 font-mono text-base sm:text-sm {isQtyExceeded
									? 'border-destructive focus-visible:ring-destructive'
									: ''}"
							/>
							<span
								class="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 font-mono text-xs font-semibold text-muted-foreground"
							>
								{unitLabel}
							</span>
						</div>

						<Button
							type="button"
							variant="outline"
							size="sm"
							class="h-10 sm:h-9 px-2.5 font-mono text-xs font-semibold cursor-pointer"
							disabled={maxAvailableQty <= 0}
							onclick={() => setQuickFraction(0.5)}
						>
							50%
						</Button>
						<Button
							type="button"
							variant="outline"
							size="sm"
							class="h-10 sm:h-9 px-2.5 font-mono text-xs font-semibold cursor-pointer"
							disabled={maxAvailableQty <= 0}
							onclick={() => setQuickFraction(1)}
						>
							Todo
						</Button>
					</div>

					{#if isQtyExceeded}
						<p class="text-[11px] font-medium text-destructive">
							La cantidad supera el saldo disponible ({formatQuantity(maxAvailableQty)} {unitLabel}).
						</p>
					{/if}
				</div>

				<!-- Motivo de la merma (pills obligatorias) -->
				<div class="space-y-2">
					<span class="block text-xs font-semibold text-foreground">
						Motivo del descarte *
					</span>
					<div class="grid grid-cols-2 gap-1.5">
						{#each MANUAL_DISCARD_REASONS as r (r.value)}
							{@const isActive = selectedReason === r.value}
							<button
								type="button"
								onclick={() => {
									selectedReason = r.value;
									hasUserSelectedReason = true;
								}}
								class="rounded-xl border px-3 py-2 text-left text-xs font-medium transition-all cursor-pointer {isActive
									? 'border-amber-500 bg-amber-500/15 text-amber-800 dark:text-amber-300 font-semibold ring-1 ring-amber-500/40'
									: 'border-border bg-card text-muted-foreground hover:border-foreground/30 hover:text-foreground'}"
							>
								{r.label}
							</button>
						{/each}
					</div>
				</div>

				<!-- Notas opcionales -->
				<div class="space-y-1.5">
					<Label for="discard-notes-input" class="text-xs font-semibold text-foreground">
						Notas / Observaciones (opcional)
					</Label>
					<Input
						id="discard-notes-input"
						name="notes"
						type="text"
						bind:value={notes}
						placeholder="Ej. Se cortó la cadena de frío, borde quemado..."
						class="h-10 sm:h-9 text-base sm:text-xs"
					/>
				</div>

				<!-- Opción: Solo ajustar stock sin impacto en costos -->
				<label
					class="flex items-start gap-2.5 rounded-xl border p-3 cursor-pointer transition-colors {skipCostImpact
						? 'border-primary/40 bg-primary/5'
						: 'border-border bg-muted/20 hover:bg-muted/35'}"
				>
					<input
						type="checkbox"
						bind:checked={skipCostImpact}
						class="mt-0.5 size-4 rounded border-border accent-primary cursor-pointer"
					/>
					<div class="space-y-0.5">
						<span class="block text-xs font-semibold text-foreground">
							Solo ajustar stock (sin impacto en costos)
						</span>
						<span class="block text-[11px] text-muted-foreground leading-snug">
							Descuenta las unidades para acomodar el inventario sin generar pérdida económica ($ 0,00).
						</span>
					</div>
				</label>

				<!-- Banner en vivo: Pérdida Estimada / Ajuste Sin Costo -->
				<div
					class="rounded-xl border p-3.5 space-y-2 {skipCostImpact
						? 'border-border bg-muted/30'
						: qtyNum > 0
							? 'border-destructive/35 bg-destructive/5'
							: 'border-border bg-muted/20'}"
				>
					<div class="flex items-center justify-between gap-3">
						<div class="space-y-0.5">
							<span class="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block">
								{skipCostImpact ? 'Ajuste de Inventario (Sin Costo)' : 'Pérdida Económica Estimada'}
							</span>
							<p class="text-[11px] text-muted-foreground">
								{#if skipCostImpact}
									{#if qtyNum > 0}
										Se descontarán {formatQuantity(Math.min(qtyNum, maxAvailableQty))} {unitLabel} sin imputar costos
									{:else}
										Ingresa una cantidad para ajustar el stock
									{/if}
								{:else if qtyNum > 0}
									{formatQuantity(Math.min(qtyNum, maxAvailableQty))} {unitLabel} × {formatCurrency(estimatedLossPreview.effectiveUnitCost)}/{unitLabel}
								{:else}
									Ingresa una cantidad para calcular el impacto
								{/if}
							</p>
						</div>
						<div
							class="font-mono text-lg sm:text-xl font-black tracking-tight {skipCostImpact
								? 'text-foreground'
								: qtyNum > 0
									? 'text-destructive'
									: 'text-muted-foreground'}"
						>
							{skipCostImpact ? formatCurrency(0) : `- ${formatCurrency(estimatedLossPreview.totalCost)}`}
						</div>
					</div>

					{#if item.replenishmentMode !== 'buy' && !skipCostImpact}
						<div
							class="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-800 dark:text-amber-300"
						>
							<Info class="size-3.5 shrink-0 mt-0.5" />
							<span class="leading-snug">
								No devuelve materias primas al stock; registra el costo ya invertido como pérdida.
							</span>
						</div>
					{/if}
				</div>
			</form>

			<!-- Footer de acciones -->
			<div
				class="flex items-center justify-end gap-2 border-t border-border bg-muted/20 px-5 pt-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))] sm:px-6 sm:py-3.5"
			>
				<Button
					type="button"
					variant="outline"
					size="sm"
					onclick={handleClose}
					disabled={isSubmitting}
				>
					Cancelar
				</Button>
				<Button
					type="submit"
					form="discard-stock-form"
					variant={skipCostImpact ? 'default' : 'destructive'}
					size="sm"
					disabled={!canSubmit}
					class="gap-1.5 cursor-pointer"
				>
					<PackageX class="size-3.5" />
					<span>{isSubmitting ? 'Registrando...' : skipCostImpact ? 'Confirmar Ajuste' : 'Confirmar Descarte'}</span>
				</Button>
			</div>
		</div>
	</div>
{/if}
