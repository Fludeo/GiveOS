<script lang="ts">
	import { Badge } from '#lib/components/ui/badge';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import { DatePicker } from '#lib/components/ui/date-picker';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import Zap from '@lucide/svelte/icons/zap';
	import Clock from '@lucide/svelte/icons/clock';
	import Check from '@lucide/svelte/icons/check';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import { time15Slots } from '../../_components/utils';

	let {
		productName,
		step = $bindable<'config' | 'preorder_details'>('config'),
		configDeliveryDateOnly = $bindable(''),
		configDeliveryTimeOnly = $bindable(''),
		notes = $bindable(''),
		minDeliveryDateOnly,
		atpWarningMaterials,
		atpMaterialsPreview,
		hasInsufficientStockForSale,
		hasMissingRequiredOptions,
		isCounterJitOnly,
		willUseJitForQuantity,
		maxProducibleNow,
		maxImmediateQty,
		onSyncDeliveryDateTime,
		onSetQuickDeliveryOffset,
		onAddImmediate,
		onAddPreorder
	}: {
		productName: string;
		step?: 'config' | 'preorder_details';
		configDeliveryDateOnly?: string;
		configDeliveryTimeOnly?: string;
		notes?: string;
		minDeliveryDateOnly: string;
		atpWarningMaterials: string[];
		atpMaterialsPreview: string;
		hasInsufficientStockForSale: boolean;
		hasMissingRequiredOptions: boolean;
		isCounterJitOnly: boolean;
		willUseJitForQuantity: boolean;
		maxProducibleNow: number;
		maxImmediateQty: number;
		onSyncDeliveryDateTime: () => void;
		onSetQuickDeliveryOffset: (hoursFromNow: number) => void;
		onAddImmediate: () => void;
		onAddPreorder: () => void;
	} = $props();
</script>

<!-- PASO 3: MODALIDAD DE LA ORDEN Y ENTREGA -->
<div class="space-y-4 border-t border-border pt-4">
	<Label class="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
		3. Modalidad de Entrega
	</Label>

	{#if step === 'config'}
		{#if atpWarningMaterials.length > 0 && !hasInsufficientStockForSale}
			<div
				class="flex items-start gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200"
				role="status"
			>
				<AlertTriangle class="size-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
				<p class="leading-snug">
					<strong>Atención:</strong> usa insumos comprometidos para pedidos confirmados ({atpMaterialsPreview}).
				</p>
			</div>
		{/if}

		<div class="grid grid-cols-1 gap-3 sm:gap-4 sm:grid-cols-2">
			<!-- Venta -->
			<button
				type="button"
				onclick={onAddImmediate}
				disabled={hasInsufficientStockForSale || hasMissingRequiredOptions}
				class="group flex flex-col justify-between rounded-2xl border-2 p-4 sm:p-5 text-left transition-all active:scale-[0.98] {hasInsufficientStockForSale || hasMissingRequiredOptions
					? 'border-border bg-muted/30 opacity-60 cursor-not-allowed'
					: isCounterJitOnly
						? 'border-teal-500/45 bg-teal-500/5 hover:border-teal-500 hover:bg-teal-500/10 hover:shadow-md cursor-pointer'
						: 'border-emerald-500/40 bg-emerald-500/5 hover:border-emerald-500 hover:bg-emerald-500/10 hover:shadow-md cursor-pointer'}"
			>
				<div class="space-y-1.5">
					<div
						class="flex size-9 items-center justify-center rounded-lg {hasInsufficientStockForSale
							? 'bg-muted text-muted-foreground'
							: isCounterJitOnly
								? 'bg-teal-500/20 text-teal-700 dark:text-teal-300'
								: 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'}"
					>
						{#if isCounterJitOnly}
							<Sparkles class="size-5" />
						{:else}
							<Zap class="size-5" />
						{/if}
					</div>
					<div class="flex flex-wrap items-center justify-between gap-2">
						<h4
							class="text-base font-bold text-foreground {hasInsufficientStockForSale
								? ''
								: isCounterJitOnly
									? 'group-hover:text-teal-700 dark:group-hover:text-teal-300'
									: 'group-hover:text-emerald-700 dark:group-hover:text-emerald-300'}"
						>
							{isCounterJitOnly ? 'Venta al momento' : 'Venta'}
						</h4>
						{#if hasInsufficientStockForSale}
							<Badge variant="destructive" class="text-[10px]">Sin stock</Badge>
						{:else if isCounterJitOnly}
							<Badge variant="outline" class="border-teal-500/40 bg-teal-500/15 text-[10px] text-teal-700 dark:text-teal-300">
								Al momento (hasta {maxProducibleNow} u)
							</Badge>
						{/if}
					</div>
					<p class="text-xs text-muted-foreground leading-relaxed">
						{#if willUseJitForQuantity && !hasInsufficientStockForSale}
							Se prepara al momento descontando insumos de la receta.
						{:else}
							Descuenta stock disponible inmediatamente.
						{/if}
					</p>
					{#if hasInsufficientStockForSale}
						<p class="text-[11px] font-semibold text-destructive mt-1">
							{maxImmediateQty === 0
								? 'No hay stock ni insumos disponibles para venta inmediata.'
								: `Disponible inmediato: máximo ${maxImmediateQty} u.`}
						</p>
					{/if}
				</div>
				<div
					class="mt-4 flex flex-wrap items-center justify-between gap-2 border-t {hasInsufficientStockForSale
						? 'border-border/60'
						: isCounterJitOnly
							? 'border-teal-500/20'
							: 'border-emerald-500/20'} pt-3"
				>
					<span
						class="text-xs font-medium {hasInsufficientStockForSale
							? 'text-muted-foreground'
							: isCounterJitOnly
								? 'text-teal-700 dark:text-teal-300'
								: 'text-emerald-700 dark:text-emerald-300'}"
					>
						{hasInsufficientStockForSale
							? 'Stock insuficiente'
							: isCounterJitOnly
								? 'Prepara y entrega ahora'
								: 'Entrega ahora'}
					</span>
					<span
						class="rounded-lg px-3 py-1 text-xs font-bold shadow-xs {hasInsufficientStockForSale
							? 'bg-muted text-muted-foreground'
							: isCounterJitOnly
								? 'bg-teal-600 text-white'
								: 'bg-emerald-600 text-white'}"
					>
						{hasInsufficientStockForSale ? 'No disponible' : '+ Cargar Venta'}
					</span>
				</div>
			</button>

			<!-- Orden por Encargo -->
			<button
				type="button"
				disabled={hasMissingRequiredOptions}
				onclick={() => (step = 'preorder_details')}
				class="group flex flex-col justify-between rounded-2xl border-2 border-amber-500/40 bg-amber-500/5 p-4 sm:p-5 text-left transition-all hover:border-amber-500 hover:bg-amber-500/10 hover:shadow-md cursor-pointer active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed"
			>
				<div class="space-y-1.5">
					<div class="flex size-9 items-center justify-center rounded-lg bg-amber-500/20 text-amber-700 dark:text-amber-300">
						<Clock class="size-5" />
					</div>
					<h4 class="text-base font-bold text-foreground group-hover:text-amber-700 dark:group-hover:text-amber-300">
						Orden por Encargo
					</h4>
					<p class="text-xs text-muted-foreground leading-relaxed">
						Para entregar en fecha y hora pactada, con dedicatoria y producción a pedido.
					</p>
				</div>
				<div class="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-amber-500/20 pt-3">
					<span class="text-xs font-medium text-amber-700 dark:text-amber-300">Pactar entrega</span>
					<span class="rounded-lg bg-amber-600 px-3 py-1 text-xs font-bold text-white shadow-xs">
						Elegir Horario →
					</span>
				</div>
			</button>
		</div>
	{:else}
		<!-- Detalles de Orden por Encargo -->
		<div class="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4 space-y-4">
			<div>
				<h4 class="text-sm font-semibold text-amber-900 dark:text-amber-200">
					Detalles del Encargo para {productName}
				</h4>
				<p class="text-xs text-muted-foreground mt-0.5">
					Ingresa la fecha y hora pactada de entrega y cualquier indicación para elaboración.
				</p>
			</div>

			<div class="space-y-3">
				<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
					<div class="space-y-1.5">
						<Label for="pos-item-delivery-date" class="text-xs font-semibold">
							Fecha de Entrega
						</Label>
						<DatePicker
							bind:value={configDeliveryDateOnly}
							min={minDeliveryDateOnly}
							onchange={onSyncDeliveryDateTime}
						/>
					</div>

					<div class="space-y-1.5">
						<div class="flex items-center justify-between">
							<Label for="pos-item-delivery-time" class="text-xs font-semibold">
								Hora Pactada
							</Label>
							<span class="text-[10px] text-muted-foreground font-mono">Paso: 15 min</span>
						</div>
						<select
							id="pos-item-delivery-time"
							bind:value={configDeliveryTimeOnly}
							onchange={onSyncDeliveryDateTime}
							class="flex h-11 sm:h-10 w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-base sm:text-sm shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring cursor-pointer"
						>
							{#each time15Slots as slot}
								<option value={slot}>{slot} hs</option>
							{/each}
						</select>
					</div>
				</div>

				<div class="flex flex-wrap items-center gap-1.5 pt-0.5">
					<span class="text-[11px] text-muted-foreground">Atajos:</span>
					<button
						type="button"
						onclick={() => onSetQuickDeliveryOffset(2)}
						class="rounded-md bg-muted px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
					>
						Hoy (+2h)
					</button>
					<button
						type="button"
						onclick={() => onSetQuickDeliveryOffset(24)}
						class="rounded-md bg-muted px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
					>
						Mañana (+24h)
					</button>
					<button
						type="button"
						onclick={() => onSetQuickDeliveryOffset(48)}
						class="rounded-md bg-muted px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
					>
						En 48 horas
					</button>
				</div>
			</div>

			<div class="space-y-2">
				<Label class="text-xs font-semibold">
					Nota Especial / Dedicatoria / Sabores
				</Label>
				<Input
					bind:value={notes}
					placeholder="Ej. Dedicatoria: Feliz Cumple Juan, decoración con fresas..."
					class="h-11 sm:h-10 text-base sm:text-sm"
				/>
			</div>

			<div class="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:items-center sm:justify-between">
				<Button
					type="button"
					variant="outline"
					class="gap-1.5"
					onclick={() => (step = 'config')}
				>
					<ArrowLeft class="size-4" />
					<span>Volver</span>
				</Button>

				<Button
					type="button"
					disabled={hasMissingRequiredOptions}
					class="bg-amber-600 hover:bg-amber-700 text-white gap-2 font-bold shadow-sm"
					onclick={onAddPreorder}
				>
					<Check class="size-4" />
					<span>Agregar Encargo a la Orden</span>
				</Button>
			</div>
		</div>
	{/if}
</div>
