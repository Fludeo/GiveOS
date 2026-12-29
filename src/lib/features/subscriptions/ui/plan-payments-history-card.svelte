<script lang="ts">
	import {
		formatMinorCurrency,
		type SubscriptionPayment
	} from '#lib/features/subscriptions/domain/subscription.entity';
	import { Badge } from '#lib/components/ui/badge';
	import { Card, CardContent, CardHeader, CardTitle } from '#lib/components/ui/card';
	import { formatFullDateTime, formatSmartDateTime } from '#lib/utils/format-date';
	import ExternalLink from '@lucide/svelte/icons/external-link';

	let {
		payments,
		productNameMap
	}: {
		payments: SubscriptionPayment[];
		productNameMap: Record<string, string>;
	} = $props();
</script>

<!-- Historial de pagos -->
<Card class="border-border shadow-xs">
	<CardHeader class="pb-3">
		<CardTitle class="text-base">Historial de órdenes y pagos</CardTitle>
	</CardHeader>
	<CardContent>
		{#if payments.length === 0}
			<p class="text-xs text-muted-foreground">Todavía no registraste pagos.</p>
		{:else}
			<div class="divide-y divide-border/70">
				{#each payments as pay (pay.id)}
					<div class="flex flex-col gap-2 py-3 text-xs first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
						<div class="space-y-0.5">
							<div class="flex items-center gap-2">
								<span class="font-semibold text-foreground">
									{productNameMap[pay.productId] ?? pay.kind}
								</span>
								<Badge
									variant={pay.status === 'paid'
										? 'default'
										: pay.status === 'pending'
											? 'secondary'
											: 'destructive'}
									class="text-[10px]"
								>
									{pay.status === 'paid'
										? 'Pagado'
										: pay.status === 'pending'
											? 'Pendiente'
											: pay.status}
								</Badge>
							</div>
							<p class="text-muted-foreground" title={formatFullDateTime(pay.createdAt)}>
								{formatSmartDateTime(pay.createdAt)}
								{#if pay.durationDays}
									· {pay.durationDays} días
								{/if}
								{#if pay.creditsAmount}
									· +{pay.creditsAmount.toLocaleString('es-AR')} créditos
								{/if}
							</p>
						</div>
						<div class="flex items-center gap-3">
							{#if pay.status === 'pending' && pay.checkoutUrl}
								<a
									href={pay.checkoutUrl}
									class="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
								>
									<span>Completar pago</span>
									<ExternalLink class="size-3" />
								</a>
							{/if}
							<span class="font-bold text-foreground tabular-nums">
								{formatMinorCurrency(pay.amountCents, pay.currency)}
							</span>
						</div>
					</div>
				{/each}
			</div>
		{/if}
	</CardContent>
</Card>
