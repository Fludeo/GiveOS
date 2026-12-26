<script lang="ts">
	import { Badge } from '#lib/components/ui/badge';
	import { extractDraftLineDisplay } from '#lib/features/drafts/domain/draft-display';

	interface Props {
		customerName?: string | null;
		customerPhone?: string | null;
		deliveryDate?: string | null;
		fulfillmentType?: string | null;
		paymentStatus?: string | null;
		notes?: string | null;
		items?: Array<any>;
		estimatedTotal?: number | null;
		missingFields?: string[];
		currencySymbol?: string;
		compact?: boolean;
	}

	let {
		customerName = null,
		customerPhone = null,
		deliveryDate = null,
		fulfillmentType = null,
		paymentStatus = null,
		notes = null,
		items = [],
		estimatedTotal = null,
		missingFields = [],
		currencySymbol = '$',
		compact = false
	}: Props = $props();

	const parsedItems = $derived((items ?? []).map((item) => extractDraftLineDisplay(item)));

	const computedTotal = $derived(
		typeof estimatedTotal === 'number' && Number.isFinite(estimatedTotal)
			? estimatedTotal
			: parsedItems.reduce(
					(acc, item) => acc + (item.unitPrice ?? 0) * (item.quantity || 1),
					0
				)
	);

	function formatMoney(val: number): string {
		return `${currencySymbol}${new Intl.NumberFormat('es-AR').format(val)}`;
	}
</script>

<div class="space-y-2.5 {compact ? 'text-[11px]' : 'text-xs'}">
	{#if fulfillmentType || paymentStatus}
		<div class="flex flex-wrap items-center gap-1">
			{#if fulfillmentType}
				<Badge variant="secondary" class="h-4 px-1.5 text-[9px]">
					{fulfillmentType === 'immediate' ? 'Mostrador' : 'Encargo'}
				</Badge>
			{/if}
			{#if paymentStatus}
				<Badge variant="outline" class="h-4 px-1.5 text-[9px]">
					{paymentStatus === 'paid'
						? 'Pagado'
						: paymentStatus === 'partial' || paymentStatus === 'partially_paid'
							? 'Señado'
							: 'Pendiente de pago'}
				</Badge>
			{/if}
		</div>
	{/if}

	{#if customerName || customerPhone || deliveryDate}
		<div class="space-y-1 rounded-lg border border-border/60 bg-muted/20 px-2.5 py-2">
			{#if customerName}
				<div class="flex items-center justify-between gap-2">
					<span class="text-muted-foreground">Cliente:</span>
					<span class="font-semibold text-foreground text-right">{customerName}</span>
				</div>
			{/if}
			{#if customerPhone}
				<div class="flex items-center justify-between gap-2">
					<span class="text-muted-foreground">Teléfono:</span>
					<span class="font-mono font-medium text-foreground text-right">{customerPhone}</span>
				</div>
			{/if}
			{#if deliveryDate}
				<div class="flex items-center justify-between gap-2">
					<span class="text-muted-foreground">Entrega:</span>
					<span class="font-mono font-medium text-foreground text-right">{deliveryDate}</span>
				</div>
			{/if}
		</div>
	{/if}

	<div class="space-y-1.5">
		<span class="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground block">
			Productos ({parsedItems.length})
		</span>

		{#if parsedItems.length === 0}
			<p class="text-[11px] text-muted-foreground italic">Sin productos agregados aún.</p>
		{:else}
			<div class="space-y-1.5 rounded-lg border border-border/60 bg-muted/30 p-2">
				{#each parsedItems as item, idx (`${item.productName}-${idx}`)}
					<div class="space-y-0.5 {idx > 0 ? 'border-t border-border/50 pt-1.5' : ''}">
						<div class="flex items-start justify-between gap-2">
							<div class="min-w-0 flex-1">
								<span class="font-semibold text-foreground break-words">
									{item.quantity}× {item.productName}
								</span>
								{#if item.fulfillmentLabel}
									<span class="ml-1 text-[10px] text-muted-foreground">
										({item.fulfillmentLabel})
									</span>
								{/if}
							</div>
							{#if item.unitPrice !== null}
								<span class="shrink-0 font-mono font-semibold text-foreground">
									{formatMoney(item.unitPrice * item.quantity)}
								</span>
							{/if}
						</div>

						{#if item.optionsSummary}
							<p class="text-[10px] text-primary/90 leading-snug">
								{item.optionsSummary}
							</p>
						{/if}

						{#if item.notes}
							<p class="text-[10px] text-muted-foreground italic leading-snug">
								Nota: {item.notes}
							</p>
						{/if}

						{#if item.missingOptions.length > 0}
							<span class="inline-block rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:text-amber-300">
								Falta: {item.missingOptions.join(', ')}
							</span>
						{/if}

						{#if item.pendingOptionalOptions.length > 0}
							<span class="inline-block rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-medium text-sky-800 dark:text-sky-300">
								Opcional: {item.pendingOptionalOptions.join(', ')}
							</span>
						{/if}
					</div>
				{/each}
			</div>
		{/if}
	</div>

	{#if notes}
		<div class="rounded-lg border border-border/60 bg-muted/20 px-2.5 py-1.5 text-[11px] text-foreground">
			<span class="font-semibold text-muted-foreground">Notas:</span>
			<span class="ml-1 whitespace-pre-wrap">{notes}</span>
		</div>
	{/if}

	<div class="flex items-center justify-between border-t border-border/60 pt-2">
		<span class="font-semibold text-muted-foreground">Total estimado</span>
		<span class="font-mono text-sm font-bold text-primary">
			{formatMoney(computedTotal)}
		</span>
	</div>

	{#if missingFields.length > 0}
		<div class="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2 space-y-1">
			<span class="text-[10px] font-semibold uppercase tracking-wider text-amber-800 dark:text-amber-300 block">
				Faltan completar
			</span>
			<div class="flex flex-wrap gap-1">
				{#each missingFields as field (field)}
					<span class="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-900 dark:text-amber-200">
						{field}
					</span>
				{/each}
			</div>
		</div>
	{/if}
</div>
