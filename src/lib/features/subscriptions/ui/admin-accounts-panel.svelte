<script lang="ts">
	import type { AdminAccountOverviewRow } from '../domain/subscription.repository';
	import type { CatalogProductWithPrices } from '../application/subscription-catalog.service';
	import { ActionMenu } from '#lib/components/ui/action-menu';
	import { Button } from '#lib/components/ui/button';
	import { ModalShell } from '#lib/components/ui/modal-shell';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import { Badge } from '#lib/components/ui/badge';
	import { Card, CardContent, CardHeader, CardTitle } from '#lib/components/ui/card';
	import { toast } from '#lib/components/ui/toast/toast.svelte';
	import { invalidateAll } from '$app/navigation';
	import { formatFullDate, formatSmartDate } from '#lib/utils/format-date';
	import Gift from '@lucide/svelte/icons/gift';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import X from '@lucide/svelte/icons/x';

	let {
		accounts,
		catalog
	}: {
		accounts: AdminAccountOverviewRow[];
		catalog: CatalogProductWithPrices[];
	} = $props();

	let grantTarget = $state<AdminAccountOverviewRow | null>(null);
	let grantProductId = $state('');
	let grantDays = $state(30);
	let grantReason = $state('Cortesía / Transferencia aprobada');
	let submitting = $state(false);

	let creditsTarget = $state<AdminAccountOverviewRow | null>(null);
	let creditsAmount = $state(5000);
	let creditsReason = $state('Bono de créditos IA');

	const plans = $derived(catalog.filter((c) => c.product.kind === 'plan' && !c.product.isDefaultFree));

	function openGrantModal(acc: AdminAccountOverviewRow) {
		grantTarget = acc;
		grantProductId = plans[0]?.product.id ?? '';
		grantDays = 30;
		grantReason = 'Cortesía / Transferencia aprobada';
	}

	async function handleGrantPlan(e: SubmitEvent) {
		e.preventDefault();
		if (!grantTarget || !grantProductId || submitting) return;
		submitting = true;
		try {
			const res = await fetch('/api/admin/subscriptions/accounts', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					action: 'grant_plan',
					accountId: grantTarget.account.id,
					productId: grantProductId,
					durationDays: Number(grantDays) || 30,
					reason: grantReason.trim()
				})
			});
			const data = await res.json();
			if (!res.ok) {
				toast.error('Error asignando plan', data?.error || 'Intenta nuevamente.');
				return;
			}
			toast.success('Plan asignado', `Se activó el período para ${grantTarget.account.name}.`);
			grantTarget = null;
			await invalidateAll();
		} finally {
			submitting = false;
		}
	}

	async function handleAdjustCredits(e: SubmitEvent) {
		e.preventDefault();
		if (!creditsTarget || submitting) return;
		submitting = true;
		try {
			const res = await fetch('/api/admin/subscriptions/accounts', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					action: 'adjust_credits',
					accountId: creditsTarget.account.id,
					credits: Number(creditsAmount) || 0,
					reason: creditsReason.trim()
				})
			});
			const data = await res.json();
			if (!res.ok) {
				toast.error('Error sumando créditos', data?.error || 'Intenta nuevamente.');
				return;
			}
			toast.success('Créditos acreditados', `Se sumaron ${creditsAmount} créditos.`);
			creditsTarget = null;
			await invalidateAll();
		} finally {
			submitting = false;
		}
	}
</script>

<Card>
	<CardHeader class="pb-3">
		<CardTitle class="text-base">Cuentas de suscripción</CardTitle>
	</CardHeader>
	<CardContent>
		{#if accounts.length === 0}
			<p class="text-xs text-muted-foreground">Todavía no hay cuentas registradas.</p>
		{:else}
			<div class="divide-y divide-border/70 text-xs">
				{#each accounts as row (row.account.id)}
					<div class="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
						<div class="space-y-1">
							<div class="flex flex-wrap items-center gap-2">
								<span class="font-bold text-foreground">{row.account.name}</span>
								<Badge variant="default" class="text-[10px]">{row.planName}</Badge>
								<Badge variant="outline" class="text-[10px]">{row.account.countryCode}</Badge>
							</div>
							<p class="text-muted-foreground">
								{row.ownerName} ({row.ownerEmail}) · {row.businessCount} sucursales ·{' '}
								<span class="font-semibold text-foreground tabular-nums">
									{row.remainingCredits.toLocaleString('es-AR')} créditos
								</span>
								{#if row.currentPeriodEnd}
									· vence <span title={formatFullDate(row.currentPeriodEnd)}>{formatSmartDate(row.currentPeriodEnd)}</span>
								{/if}
							</p>
						</div>

						<ActionMenu
							triggerVariant="outline"
							items={[
								{
									label: 'Asignar plan',
									icon: Gift,
									onclick: () => openGrantModal(row)
								},
								{
									label: 'Sumar créditos',
									icon: Sparkles,
									onclick: () => {
										creditsTarget = row;
										creditsAmount = 5000;
										creditsReason = 'Bono de créditos IA';
									}
								}
							]}
						/>
					</div>
				{/each}
			</div>
		{/if}
	</CardContent>
</Card>

<ModalShell
	open={Boolean(grantTarget)}
	onClose={() => (grantTarget = null)}
	closeDisabled={submitting}
	size="md"
	closeLabel="Cerrar asignación de plan"
	panelClass="shadow-xl"
>
	{#if grantTarget}
		<div class="overflow-y-auto p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5 space-y-4">
			<div class="flex items-center justify-between">
				<h3 class="text-base font-bold">Asignar plan · {grantTarget.account.name}</h3>
				<Button type="button" variant="ghost" size="icon" class="size-8" onclick={() => (grantTarget = null)}>
					<X class="size-4" />
				</Button>
			</div>
			<form onsubmit={handleGrantPlan} class="space-y-3 text-xs">
				<div class="space-y-1">
					<Label>Plan</Label>
					<select bind:value={grantProductId} class="h-9 w-full rounded-md border border-input bg-background px-3 text-base sm:text-xs">
						{#each plans as p (p.product.id)}
							<option value={p.product.id}>{p.product.name}</option>
						{/each}
					</select>
				</div>
				<div class="space-y-1">
					<Label>Duración (días)</Label>
					<Input type="number" bind:value={grantDays} min="1" required />
				</div>
				<div class="space-y-1">
					<Label>Motivo</Label>
					<Input bind:value={grantReason} required />
				</div>
				<div class="flex justify-end gap-2 pt-2">
					<Button type="button" variant="outline" onclick={() => (grantTarget = null)}>Cancelar</Button>
					<Button type="submit" disabled={submitting} class="cursor-pointer">Aplicar</Button>
				</div>
			</form>
		</div>
	{/if}
</ModalShell>

<ModalShell
	open={Boolean(creditsTarget)}
	onClose={() => (creditsTarget = null)}
	closeDisabled={submitting}
	size="md"
	closeLabel="Cerrar acreditación"
	panelClass="shadow-xl"
>
	{#if creditsTarget}
		<div class="overflow-y-auto p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5 space-y-4">
			<div class="flex items-center justify-between">
				<h3 class="text-base font-bold">Sumar créditos · {creditsTarget.account.name}</h3>
				<Button type="button" variant="ghost" size="icon" class="size-8" onclick={() => (creditsTarget = null)}>
					<X class="size-4" />
				</Button>
			</div>
			<form onsubmit={handleAdjustCredits} class="space-y-3 text-xs">
				<div class="space-y-1">
					<Label>Créditos a acreditar</Label>
					<Input type="number" bind:value={creditsAmount} min="1" required />
				</div>
				<div class="space-y-1">
					<Label>Motivo</Label>
					<Input bind:value={creditsReason} required />
				</div>
				<div class="flex justify-end gap-2 pt-2">
					<Button type="button" variant="outline" onclick={() => (creditsTarget = null)}>Cancelar</Button>
					<Button type="submit" disabled={submitting} class="cursor-pointer">Acreditar</Button>
				</div>
			</form>
		</div>
	{/if}
</ModalShell>
