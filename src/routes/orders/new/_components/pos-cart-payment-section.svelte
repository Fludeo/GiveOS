<script lang="ts">
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import Calendar from '@lucide/svelte/icons/calendar';
	import Zap from '@lucide/svelte/icons/zap';
	import type { PaymentStatus } from '#lib/features/orders/domain/order.entity';
	import { formatCurrency } from '../../_components/utils';

	let {
		draftPaymentStatus = $bindable(),
		draftPaidAmount = $bindable(),
		draftImmediateAmount,
		draftPreorderAmount,
		draftTotalAmount,
		draftHasImmediate,
		draftHasPreorder,
		draftIsMixed
	}: {
		draftPaymentStatus: PaymentStatus;
		draftPaidAmount: number;
		draftImmediateAmount: number;
		draftPreorderAmount: number;
		draftTotalAmount: number;
		draftHasImmediate: boolean;
		draftHasPreorder: boolean;
		draftIsMixed: boolean;
	} = $props();

	const sliderFillPct = $derived(
		draftTotalAmount > draftImmediateAmount
			? Math.min(100, Math.max(0, ((Number(draftPaidAmount) - draftImmediateAmount) / (draftTotalAmount - draftImmediateAmount)) * 100))
			: 100
	);

	function setDepositPercentage(pct: number) {
		const targetPreorderPart = (draftPreorderAmount * pct) / 100;
		const total = draftImmediateAmount + targetPreorderPart;
		draftPaidAmount = Number(total.toFixed(2));
	}
</script>

<!-- Modalidad de Cobro -->
<div class="space-y-2.5 border-t border-border pt-4">
	<div class="flex items-center justify-between">
		<Label class="text-xs font-semibold">Modalidad de Cobro</Label>
		{#if draftIsMixed}
			<span class="rounded bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">
				Venta + Encargo
			</span>
		{/if}
	</div>

	{#if draftIsMixed}
		<div class="rounded-xl border border-border/80 bg-muted/30 p-2.5 text-xs space-y-1">
			<div class="flex items-center justify-between">
				<span class="flex items-center gap-1.5 text-muted-foreground text-[11px]">
					<Zap class="size-3 text-emerald-600" />
					<span>Venta (se entrega ahora):</span>
				</span>
				<span class="font-mono font-bold text-foreground">
					{formatCurrency(draftImmediateAmount)}
				</span>
			</div>
			<div class="flex items-center justify-between">
				<span class="flex items-center gap-1.5 text-muted-foreground text-[11px]">
					<Calendar class="size-3 text-sky-600" />
					<span>Encargo pactado:</span>
				</span>
				<span class="font-mono text-muted-foreground">
					{formatCurrency(draftPreorderAmount)}
				</span>
			</div>
			<p class="text-[10px] text-muted-foreground pt-1 border-t border-border/40 italic">
				* La venta se cobra en el acto de forma obligatoria.
			</p>
		</div>
	{/if}

	{#if draftHasPreorder}
		<div class="grid {draftIsMixed ? 'grid-cols-2' : 'grid-cols-3'} gap-2">
			<button
				type="button"
				onclick={() => {
					draftPaymentStatus = 'paid';
					draftPaidAmount = Number(draftTotalAmount.toFixed(2));
				}}
				class="rounded-xl border p-2.5 text-center transition-all cursor-pointer active:scale-95 {draftPaymentStatus === 'paid'
					? 'border-emerald-500 bg-emerald-500/10 ring-1 ring-success'
					: 'border-border bg-card hover:bg-muted'}"
			>
				<span class="block text-xs font-bold text-foreground">Total</span>
				<span class="block font-mono text-[11px] text-emerald-600 truncate">
					{formatCurrency(draftTotalAmount)}
				</span>
			</button>

			<button
				type="button"
				onclick={() => {
					draftPaymentStatus = 'partially_paid';
					if (draftPaidAmount <= draftImmediateAmount || draftPaidAmount >= draftTotalAmount) {
						setDepositPercentage(50);
					}
				}}
				class="rounded-xl border p-2.5 text-center transition-all cursor-pointer active:scale-95 {draftPaymentStatus === 'partially_paid'
					? 'border-sky-500 bg-sky-500/10 ring-1 ring-sky-500'
					: 'border-border bg-card hover:bg-muted'}"
			>
				<span class="block text-xs font-bold text-foreground">
					{draftIsMixed ? 'Venta + Seña' : 'Seña'}
				</span>
				<span class="block font-mono text-[11px] text-sky-600 truncate">
					{draftIsMixed ? 'Anticipo' : 'Parcial'}
				</span>
			</button>

			{#if !draftIsMixed}
				<button
					type="button"
					onclick={() => {
						draftPaymentStatus = 'pending';
						draftPaidAmount = 0;
					}}
					class="rounded-xl border p-2.5 text-center transition-all cursor-pointer active:scale-95 {draftPaymentStatus === 'pending'
						? 'border-amber-500 bg-amber-500/10 ring-1 ring-amber-500'
						: 'border-border bg-card hover:bg-muted'}"
				>
					<span class="block text-xs font-bold text-foreground">Al retirar</span>
					<span class="block font-mono text-[11px] text-amber-600 dark:text-amber-400">
						$ 0
					</span>
				</button>
			{/if}
		</div>
	{:else}
		<div class="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3.5 text-center">
			<span class="block text-xs font-bold text-emerald-600">
				Cobro Total
			</span>
			<span class="block font-mono text-sm font-bold text-emerald-600 mt-1">
				{formatCurrency(draftTotalAmount)}
			</span>
		</div>
	{/if}

	{#if draftHasPreorder && draftPaymentStatus === 'partially_paid'}
		<div class="rounded-xl border border-sky-500/30 bg-sky-500/5 p-3.5 space-y-3">
			<Label class="text-xs font-semibold text-foreground">
				{draftIsMixed ? 'Ajuste de Seña sobre el Encargo' : 'Ajuste de Seña'}
			</Label>

			<div class="space-y-1.5">
				<input
					type="range"
					min={draftImmediateAmount}
					max={draftTotalAmount}
					step="100"
					bind:value={draftPaidAmount}
					style="background: linear-gradient(to right, #0284c7 0%, #0284c7 {sliderFillPct}%, #cbd5e1 {sliderFillPct}%, #cbd5e1 100%);"
					class="w-full h-2 rounded-lg appearance-none cursor-pointer accent-sky-600 transition-all"
				/>
				<div class="flex justify-between text-[10px] font-mono text-muted-foreground">
					<span>
						Mín: {formatCurrency(draftImmediateAmount)}
						{#if draftHasImmediate}<span class="text-emerald-600 font-sans font-medium">(Venta)</span>{/if}
					</span>
					<span>
						Máx: {formatCurrency(draftTotalAmount)}
						<span class="font-sans font-medium">(Total)</span>
					</span>
				</div>
			</div>

			<div class="space-y-1 pt-0.5">
				<div class="flex items-center justify-between text-[11px]">
					<span class="font-medium text-foreground">Total a Cobrar Ahora:</span>
					<span class="font-mono font-bold text-sky-700 dark:text-sky-300">
						{formatCurrency(draftPaidAmount)}
					</span>
				</div>
				<div class="relative">
					<Input
						type="number"
						inputmode="decimal"
						step="100"
						min={draftImmediateAmount}
						max={draftTotalAmount}
						bind:value={draftPaidAmount}
						class="h-10 sm:h-9 font-mono text-base sm:text-sm font-bold"
					/>
				</div>
			</div>

			<div class="space-y-1 pt-1.5 border-t border-sky-500/20 text-[11px]">
				{#if draftIsMixed}
					<div class="flex justify-between text-muted-foreground text-[10px]">
						<span>Venta en mostrador:</span>
						<span class="font-mono">{formatCurrency(draftImmediateAmount)}</span>
					</div>
					<div class="flex justify-between text-muted-foreground text-[10px]">
						<span>Seña asignada al encargo:</span>
						<span class="font-mono font-semibold text-sky-700 dark:text-sky-300">
							{formatCurrency(Math.max(0, draftPaidAmount - draftImmediateAmount))}
						</span>
					</div>
				{/if}
				<div class="flex justify-between font-semibold text-foreground pt-0.5">
					<span>Resta abonar al retirar:</span>
					<span class="font-mono">
						{formatCurrency(Math.max(0, draftTotalAmount - draftPaidAmount))}
					</span>
				</div>
			</div>
		</div>
	{/if}
</div>
