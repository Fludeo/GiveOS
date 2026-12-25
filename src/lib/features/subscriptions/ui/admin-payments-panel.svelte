<script lang="ts">
	import type { AdminPaymentOverviewRow } from '../domain/subscription.repository';
	import {
		formatMinorCurrency,
		type SubscriptionAuditLog
	} from '../domain/subscription.entity';
	import { ActionMenu } from '#lib/components/ui/action-menu';
	import { Badge } from '#lib/components/ui/badge';
	import { Card, CardContent, CardHeader, CardTitle } from '#lib/components/ui/card';
	import { toast } from '#lib/components/ui/toast/toast.svelte';
	import { invalidateAll } from '$app/navigation';
	import { formatFullDateTime, formatSmartDateTime } from '#lib/utils/format-date';
	import Check from '@lucide/svelte/icons/check';

	let {
		payments,
		auditLogs
	}: {
		payments: AdminPaymentOverviewRow[];
		auditLogs: SubscriptionAuditLog[];
	} = $props();

	let approvingId = $state<string | null>(null);

	async function approvePayment(paymentId: string) {
		if (approvingId) return;
		approvingId = paymentId;
		try {
			const res = await fetch('/api/admin/subscriptions/payments', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					action: 'approve_payment',
					paymentId
				})
			});
			const data = await res.json();
			if (!res.ok) {
				toast.error('Error aprobando', data?.error || 'No se pudo aprobar.');
				return;
			}
			toast.success('Pago aprobado', 'Se activó el plan / acreditaron los créditos.');
			await invalidateAll();
		} finally {
			approvingId = null;
		}
	}
</script>

<div class="space-y-5">
	<Card>
		<CardHeader class="pb-3">
			<CardTitle class="text-base">Órdenes y pagos recientes</CardTitle>
		</CardHeader>
		<CardContent>
			{#if payments.length === 0}
				<p class="text-xs text-muted-foreground">No hay órdenes registradas.</p>
			{:else}
				<div class="divide-y divide-border/70 text-xs">
					{#each payments as pay (pay.id)}
						<div class="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
							<div class="space-y-0.5">
								<div class="flex flex-wrap items-center gap-2">
									<span class="font-bold text-foreground">{pay.accountName}</span>
									<span class="text-muted-foreground">· {pay.productName}</span>
									<Badge
										variant={pay.status === 'paid'
											? 'default'
											: pay.status === 'pending'
												? 'secondary'
												: 'destructive'}
										class="text-[10px]"
									>
										{pay.status}
									</Badge>
								</div>
								<p class="text-muted-foreground" title={formatFullDateTime(pay.createdAt)}>
									{pay.ownerEmail} · {pay.provider} · {formatSmartDateTime(pay.createdAt)}
								</p>
							</div>
							<div class="flex items-center gap-3 shrink-0">
								<span class="font-bold tabular-nums text-foreground">
									{formatMinorCurrency(pay.amountCents, pay.currency)}
								</span>
								{#if pay.status === 'pending'}
									<ActionMenu
										size="sm"
										triggerVariant="outline"
										items={[
											{
												label: approvingId === pay.id ? 'Aprobando...' : 'Aprobar pago',
												icon: Check,
												variant: 'primary',
												disabled: approvingId === pay.id,
												onclick: () => approvePayment(pay.id)
											}
										]}
									/>
								{/if}
							</div>
						</div>
					{/each}
				</div>
			{/if}
		</CardContent>
	</Card>

	<Card>
		<CardHeader class="pb-3">
			<CardTitle class="text-base">Auditoría reciente</CardTitle>
		</CardHeader>
		<CardContent>
			{#if auditLogs.length === 0}
				<p class="text-xs text-muted-foreground">Sin eventos de auditoría todavía.</p>
			{:else}
				<div class="divide-y divide-border/70 text-xs">
					{#each auditLogs as log (log.id)}
						<div class="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0">
							<div class="min-w-0">
								<p class="font-semibold text-foreground">{log.action}</p>
								<p class="truncate text-muted-foreground">
									{log.entityType} · {log.reason || log.entityId}
								</p>
							</div>
							<span class="shrink-0 text-muted-foreground tabular-nums" title={formatFullDateTime(log.createdAt)}>
								{formatSmartDateTime(log.createdAt)}
							</span>
						</div>
					{/each}
				</div>
			{/if}
		</CardContent>
	</Card>
</div>
