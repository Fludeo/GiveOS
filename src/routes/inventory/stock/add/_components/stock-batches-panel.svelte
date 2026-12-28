<script lang="ts">
	import { enhance as nativeEnhance } from '$app/forms';
	import {
		getDirectUnitCost,
		isBatchExpiringSoon,
		formatExpirationCountdown,
		type Item,
		type ItemStockBatch
	} from '#lib/features/items/domain/item.entity';
	import { Button } from '#lib/components/ui/button';
	import { ModalShell } from '#lib/components/ui/modal-shell';
	import Clock from '@lucide/svelte/icons/clock';
	import History from '@lucide/svelte/icons/history';
	import Package from '@lucide/svelte/icons/package';
	import PackageX from '@lucide/svelte/icons/package-x';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import Timer from '@lucide/svelte/icons/timer';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import DiscardStockModal from '../../../_components/modals/discard-stock-modal.svelte';
	import { formatCurrency, formatDate, getDaysAgo, formatQuantity } from '../../../_components/utils';
	import { formatFullDateTime } from '#lib/utils/format-date';

	let {
		item,
		businessId,
		estimatedUnitCost = 0,
		maxProducible = null
	}: {
		item: Item;
		businessId: string;
		estimatedUnitCost?: number;
		maxProducible?: number | null;
	} = $props();

	let batchToDelete = $state<ItemStockBatch | null>(null);
	let isDeletingBatch = $state(false);
	let showDiscardModal = $state(false);
	let discardTargetBatchId = $state<string | null>(null);

	const batches = $derived(item.batches ?? []);
	const activeBatches = $derived(batches.filter((b) => b.remainingQuantity > 0));
	const oldestActive = $derived(activeBatches.length > 0 ? activeBatches[0] : null);
</script>

<div class="rounded-2xl border border-border bg-card shadow-2xs overflow-hidden">
	<div class="border-b border-border px-5 py-4 flex items-center justify-between gap-2">
		<div class="flex items-center gap-2">
			<History class="size-4 text-muted-foreground" />
			<h2 class="text-sm font-bold text-foreground">
				Lotes y trazabilidad ({activeBatches.length}/{batches.length})
			</h2>
		</div>
		<span class="text-[11px] text-muted-foreground">
			{activeBatches.length} {activeBatches.length === 1 ? 'activo' : 'activos'}
		</span>
	</div>

	<div class="p-4 sm:p-5 space-y-4">
		<!-- KPIs -->
		<div class="grid grid-cols-2 gap-3 rounded-xl border border-border bg-muted/20 p-3.5">
			<div class="flex flex-col justify-between">
				<div class="flex h-5 items-center gap-1 text-[11px] font-medium text-muted-foreground">
					<Package class="size-3 shrink-0" />
					<span>Stock Actual</span>
				</div>
				<div>
					<p class="font-mono text-base font-bold text-foreground">
						{formatQuantity(item.currentStock)} <span class="text-xs font-normal text-muted-foreground">{item.baseUnit === 'unit' ? 'un' : item.baseUnit}</span>
					</p>
				</div>
			</div>
			<div class="flex flex-col justify-between">
				<div class="flex h-5 items-center text-[11px] font-medium text-muted-foreground">
					<span>Costo Unit.</span>
				</div>
				<div>
					<p class="font-mono text-base font-bold text-foreground">
						{#if item.replenishmentMode !== 'make'}
							{formatCurrency(getDirectUnitCost(item))}
						{:else}
							{formatCurrency(estimatedUnitCost)}
						{/if}
					</p>
					<p class="text-[10px] text-muted-foreground">
						{item.replenishmentMode !== 'make' ? `por ${item.baseUnit}` : 'por receta'}
					</p>
				</div>
			</div>
			<div class="flex flex-col justify-between">
				<div class="flex h-5 items-center text-[11px] font-medium text-muted-foreground">
					<span>{item.replenishmentMode !== 'make' ? 'Lotes Activos' : 'Lotes Registrados'}</span>
				</div>
				<div>
					<p class="font-mono text-base font-bold text-foreground">
						{activeBatches.length} <span class="text-xs font-normal text-muted-foreground">({batches.length} hist.)</span>
					</p>
				</div>
			</div>
			<div class="flex flex-col justify-between">
				<div class="flex h-5 items-center gap-1 text-[11px] font-medium text-muted-foreground">
					<Package class="size-3 shrink-0" />
					<span>{item.replenishmentMode !== 'make' ? 'Lote más Antiguo' : 'Máx. Fabricable'}</span>
				</div>
				<div>
					{#if item.replenishmentMode !== 'make'}
						{#if oldestActive}
							<p class="text-xs font-semibold text-foreground">
								{getDaysAgo(oldestActive.createdAt)}
							</p>
							<p class="text-[10px] text-muted-foreground">1º en rotación</p>
						{:else}
							<p class="text-xs text-muted-foreground">Sin stock previo</p>
						{/if}
					{:else if maxProducible !== null}
						<p class="font-mono text-base font-bold {maxProducible > 0 ? 'text-primary' : 'text-destructive'}">
							{formatQuantity(maxProducible)} <span class="text-xs font-normal text-muted-foreground">{item.baseUnit}</span>
						</p>
						<p class="text-[10px] text-muted-foreground">según BOM multinivel</p>
					{:else}
						<p class="text-xs text-muted-foreground">Sin receta</p>
					{/if}
				</div>
			</div>
		</div>

		<!-- Historial de lotes -->
		<div class="space-y-2.5">
			<div class="flex items-center justify-between">
				<h3 class="text-xs font-bold uppercase tracking-wider text-muted-foreground">
					Historial de Cargas
				</h3>
				<span class="text-[11px] text-muted-foreground">FIFO / FEFO</span>
			</div>

			{#if batches.length > 0}
				<div class="space-y-2 lg:max-h-[56vh] lg:overflow-y-auto lg:pr-1">
					{#each batches.slice().reverse() as batch (batch.id)}
						{@const isOldestActive = oldestActive && batch.id === oldestActive.id}
						{@const isExhausted = batch.remainingQuantity <= 0}
						{@const canRevertBatch =
							batch.remainingQuantity === batch.initialQuantity &&
							!(batch.discardedQuantity && batch.discardedQuantity > 0) &&
							batch.status !== 'expired' &&
							batch.status !== 'discarded'}
						{@const preparedTotalCost =
							batch.totalCost != null && batch.totalCost > 0
								? batch.totalCost
								: batch.initialQuantity * (batch.unitCost ?? 0)}
						<div
							class="rounded-xl border p-3 transition-colors {isOldestActive
								? 'border-primary/50 bg-primary/5 ring-1 ring-primary/30'
								: isExhausted
									? 'border-border/40 bg-muted/10 opacity-55'
									: 'border-border bg-card'}"
						>
							<div class="flex flex-wrap items-center justify-between gap-2.5">
								<div class="flex flex-wrap items-center gap-1.5 min-w-0">
									<span
										class="font-mono text-xs font-semibold text-foreground"
										title={formatFullDateTime(batch.createdAt)}
									>
										{formatDate(batch.createdAt)}
									</span>
									<span class="text-[11px] text-muted-foreground">
										({getDaysAgo(batch.createdAt)})
									</span>
									{#if batch.status === 'expired'}
										<span class="rounded-full border border-destructive/30 bg-destructive/10 px-2 py-0.5 text-[10px] font-bold text-destructive">
											Vencido
										</span>
									{:else if batch.status === 'discarded'}
										<span class="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-400">
											Descartado
										</span>
									{:else if isOldestActive}
										<span class="rounded-full border border-primary/30 bg-primary/15 px-2 py-0.5 text-[10px] font-bold text-primary">
											1º en rotación
										</span>
									{:else if isExhausted}
										<span class="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
											Agotado
										</span>
									{:else}
										<span class="rounded-full border border-secondary/30 bg-secondary/15 px-2 py-0.5 text-[10px] font-medium text-secondary">
											En cola
										</span>
									{/if}
									{#if batch.expiresAt && batch.remainingQuantity > 0}
										{@const batchExpMs = new Date(batch.expiresAt).getTime()}
										{@const isBatchPastExpiry = Number.isFinite(batchExpMs) && batchExpMs <= Date.now()}
										{@const isBatchSoon = !isBatchPastExpiry && isBatchExpiringSoon(batch.expiresAt)}
										{@const batchCountdown = formatExpirationCountdown(batch.expiresAt)}
										{#if isBatchPastExpiry}
											<span
												class="inline-flex items-center gap-1 rounded-full border border-destructive/35 bg-destructive/10 px-2 py-0.5 text-[10px] font-bold text-destructive"
												title={`Vencimiento: ${formatFullDateTime(batch.expiresAt)}`}
											>
												<TriangleAlert class="size-2.5 shrink-0" />
												<span>{batchCountdown ?? 'Vencido'}</span>
											</span>
										{:else if isBatchSoon}
											<span
												class="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300"
												title={`Vencimiento: ${formatFullDateTime(batch.expiresAt)}`}
											>
												<Clock class="size-2.5 shrink-0" />
												<span>{batchCountdown ? `Por vencer · ${batchCountdown}` : 'Por vencer'}</span>
											</span>
										{:else}
											<span
												class="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-400"
												title={`Vencimiento: ${formatFullDateTime(batch.expiresAt)}`}
											>
												<Timer class="size-2.5 shrink-0" />
												<span>{batchCountdown ?? `Vto: ${formatDate(batch.expiresAt)}`}</span>
											</span>
										{/if}
									{/if}
									{#if (batch.discardedQuantity ?? 0) > 0}
										<span
											class="inline-flex items-center gap-1 rounded-full border border-destructive/30 bg-destructive/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-destructive"
											title="Cantidad descartada o vencida de este lote"
										>
											<PackageX class="size-2.5" />
											Merma: -{formatQuantity(batch.discardedQuantity ?? 0)} {item.baseUnit === 'unit' ? 'un' : item.baseUnit}
										</span>
									{/if}
								</div>

								<div class="flex items-center gap-2 ml-auto shrink-0">
									<div class="text-right">
										{#if item.replenishmentMode !== 'make'}
											{@const totalCostVal = batch.totalCost != null && batch.totalCost > 0
												? batch.totalCost
												: (batch.initialQuantity * batch.unitCost)}
											<p class="font-mono text-xs font-bold text-foreground">
												{formatQuantity(batch.remainingQuantity)} / {formatQuantity(batch.initialQuantity)} {item.baseUnit}
											</p>
											<p class="font-mono text-[11px] text-muted-foreground">
												Total: {formatCurrency(totalCostVal)} · <span class="text-muted-foreground/80">{formatCurrency(batch.unitCost)}/{item.baseUnit}</span>
											</p>
										{:else}
											<p class="font-mono text-xs font-bold text-foreground">
												+{formatQuantity(batch.initialQuantity)} {item.baseUnit} <span class="text-[11px] font-normal text-muted-foreground">prod.</span>
											</p>
											<p class="font-mono text-[11px] text-muted-foreground">
												{formatQuantity(batch.remainingQuantity)} {item.baseUnit} disp.
											</p>
											{#if preparedTotalCost > 0 || (batch.unitCost ?? 0) > 0}
												<p class="font-mono text-[11px] text-muted-foreground">
													Total: {formatCurrency(preparedTotalCost)} · <span class="text-muted-foreground/80">{formatCurrency(batch.unitCost ?? 0)}/{item.baseUnit === 'unit' ? 'un' : item.baseUnit}</span>
												</p>
											{/if}
										{/if}
									</div>

									<div class="flex items-center gap-1">
										{#if batch.remainingQuantity > 0}
											<Button
												type="button"
												size="icon"
												variant="outline"
												class="size-8 border-amber-500/40 bg-amber-500/10 text-amber-700 hover:border-destructive/40 hover:bg-destructive/10 hover:text-destructive dark:text-amber-400 cursor-pointer"
												title="Descartar como pérdida"
												aria-label="Descartar lote"
												onclick={() => {
													discardTargetBatchId = batch.id;
													showDiscardModal = true;
												}}
											>
												<PackageX class="size-3.5" />
											</Button>
										{/if}

										{#if canRevertBatch}
											<Button
												type="button"
												size="icon"
												variant="ghost"
												class="size-8 text-muted-foreground hover:bg-destructive/10 hover:text-destructive cursor-pointer"
												title="Revertir carga"
												aria-label="Revertir carga"
												onclick={() => {
													batchToDelete = batch;
												}}
											>
												<Trash2 class="size-3.5" />
											</Button>
										{/if}
									</div>
								</div>
							</div>

							{#if batch.supplier || batch.notes}
								<div class="mt-2 flex flex-wrap items-center gap-2 border-t border-border/40 pt-1.5 text-[11px] text-muted-foreground">
									{#if batch.supplier}
										<span class="font-medium text-foreground/80">Prov: {batch.supplier}</span>
									{/if}
									{#if batch.notes}
										<span>· {batch.notes}</span>
									{/if}
								</div>
							{/if}
						</div>
					{/each}
				</div>
			{:else}
				<div class="rounded-xl border border-dashed border-border p-6 text-center">
					<p class="text-xs text-muted-foreground">
						{item.replenishmentMode !== 'make'
							? 'Aún no hay compras registradas para este artículo. Al ingresar la primera carga, quedará documentada con su fecha y costo unitario.'
							: 'Aún no hay registros de elaboración. Al cargar stock de producción, quedará registrado con la fecha y cantidad producida.'}
					</p>
				</div>
			{/if}
		</div>
	</div>
</div>

<!-- Modal de confirmación para eliminar/revertir carga de stock -->
<ModalShell
	open={Boolean(batchToDelete)}
	onClose={() => (batchToDelete = null)}
	closeDisabled={isDeletingBatch}
	size="md"
	zIndexClass="z-60"
>
	{#if batchToDelete}
		<div class="border-b border-border px-5 py-4">
			<div class="flex items-center gap-2.5">
				<div
					class="flex size-9 items-center justify-center rounded-xl {item.replenishmentMode === 'make'
						? 'bg-amber-500/15 text-amber-500'
						: 'bg-destructive/15 text-destructive'}"
				>
					{#if item.replenishmentMode === 'make'}
						<RotateCcw class="size-5" />
					{:else}
						<TriangleAlert class="size-5" />
					{/if}
				</div>
				<div>
					<h3 class="text-sm font-bold text-foreground">
						{item.replenishmentMode === 'make'
							? '¿Revertir esta elaboración?'
							: '¿Eliminar esta carga de stock?'}
					</h3>
					<p class="text-xs text-muted-foreground" title={formatFullDateTime(batchToDelete.createdAt)}>
						Lote del {formatDate(batchToDelete.createdAt)}
					</p>
				</div>
			</div>
		</div>

		<div class="space-y-3.5 p-5 text-xs text-muted-foreground">
			<div class="rounded-xl border border-border/60 bg-muted/20 p-3">
				<p class="font-semibold text-foreground">{item.name}</p>
				<p class="mt-0.5 font-mono text-[11px]">
					Carga inicial: <span class="font-bold text-foreground">{formatQuantity(batchToDelete.initialQuantity)} {item.baseUnit}</span>
					{#if batchToDelete.remainingQuantity !== batchToDelete.initialQuantity}
						· Restante: <span class="font-bold text-foreground">{formatQuantity(batchToDelete.remainingQuantity)} {item.baseUnit}</span>
					{/if}
				</p>
			</div>

			{#if item.replenishmentMode === 'make'}
				<div class="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-amber-700 dark:text-amber-300">
					<RotateCcw class="size-4 shrink-0 mt-0.5" />
					<div class="space-y-1">
						<p class="font-bold">Se devolverán los insumos consumidos</p>
						<p class="leading-relaxed">
							Se descontarán los <strong class="font-mono">{formatQuantity(batchToDelete.remainingQuantity)} {item.baseUnit}</strong> del stock de esta elaboración, se retirarán los sobrantes de tanda generados y se <strong>restaurarán automáticamente todos los insumos e ingredientes</strong> consumidos a sus inventarios correspondientes.
						</p>
					</div>
				</div>
			{:else}
				<div class="flex items-start gap-2.5 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-destructive">
					<TriangleAlert class="size-4 shrink-0 mt-0.5" />
					<div class="space-y-1">
						<p class="font-bold">Ajuste de inventario y costo</p>
						<p class="leading-relaxed">
							Se descontarán <strong class="font-mono">{formatQuantity(batchToDelete.remainingQuantity)} {item.baseUnit}</strong> del stock disponible de este artículo y se recalculará automáticamente el costo promedio ponderado.
						</p>
					</div>
				</div>
			{/if}
		</div>

		<div class="flex items-center justify-end gap-2 border-t border-border bg-muted/20 px-5 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:py-3">
			<Button
				type="button"
				variant="outline"
				size="sm"
				disabled={isDeletingBatch}
				onclick={() => (batchToDelete = null)}
			>
				Cancelar
			</Button>

			<form
				method="POST"
				action="?/deleteStockBatch"
				use:nativeEnhance={() => {
					isDeletingBatch = true;
					return async ({ update }) => {
						await update();
						isDeletingBatch = false;
						batchToDelete = null;
					};
				}}
			>
				<input type="hidden" name="businessId" value={businessId} />
				<input type="hidden" name="id" value={item.id} />
				<input type="hidden" name="batchId" value={batchToDelete.id} />
				<Button
					type="submit"
					variant="destructive"
					size="sm"
					disabled={isDeletingBatch}
					class="gap-1.5"
				>
					{#if item.replenishmentMode === 'make'}
						<RotateCcw class="size-3.5" />
						<span>{isDeletingBatch ? 'Revirtiendo...' : 'Revertir y Devolver Insumos'}</span>
					{:else}
						<Trash2 class="size-3.5" />
						<span>{isDeletingBatch ? 'Eliminando...' : 'Eliminar Carga'}</span>
					{/if}
				</Button>
			</form>
		</div>
	{/if}
</ModalShell>

<!-- Modal de descarte / merma sobre lote específico -->
<DiscardStockModal
	bind:open={showDiscardModal}
	{item}
	{businessId}
	initialBatchId={discardTargetBatchId}
	estimatedUnitCost={item.replenishmentMode === 'make' ? estimatedUnitCost : getDirectUnitCost(item)}
	actionPath="?/discardStock"
	zIndexClass="z-60"
	onClose={() => {
		showDiscardModal = false;
		discardTargetBatchId = null;
	}}
/>
