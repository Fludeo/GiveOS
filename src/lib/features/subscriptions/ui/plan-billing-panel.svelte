<script lang="ts">
	import type {
		EffectiveEntitlements,
		SubscriptionPayment
	} from '#lib/features/subscriptions/domain/subscription.entity';
	import type { CatalogProductWithPrices } from '#lib/features/subscriptions/application/subscription-catalog.service';
	import { Button } from '#lib/components/ui/button';
	import { toast } from '#lib/components/ui/toast/toast.svelte';
	import X from '@lucide/svelte/icons/x';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import { invalidateAll } from '$app/navigation';
	import PlanSummaryCards from './plan-summary-cards.svelte';
	import PlanCatalogSection from './plan-catalog-section.svelte';
	import PlanPaymentsHistoryCard from './plan-payments-history-card.svelte';

	interface Props {
		businessId: string;
		entitlements: EffectiveEntitlements | null;
		catalog: CatalogProductWithPrices[];
		payments: SubscriptionPayment[];
		paymentReturnStatus?: 'success' | 'pending' | 'failure' | null;
	}

	let {
		businessId,
		entitlements,
		catalog,
		payments,
		paymentReturnStatus = null
	}: Props = $props();

	let requestingPriceId = $state<string | null>(null);
	let cancelingAutoRenew = $state(false);
	let dismissedReturnBanner = $state(false);

	const ent = $derived(entitlements);
	const plans = $derived(catalog.filter((c) => c.product.kind === 'plan'));
	const packs = $derived(catalog.filter((c) => c.product.kind === 'credit_pack'));

	const isAutoRenewActive = $derived(
		Boolean(
			ent?.subscription?.billingMode === 'auto_renew' &&
				ent.effectiveState.isPaidAccessActive
		)
	);
	const showRenewalNoticeBanner = $derived(
		Boolean(
			ent?.subscription &&
				ent.subscription.billingMode !== 'auto_renew' &&
				!ent.plan.isDefaultFree &&
				(ent.effectiveState.inGracePeriod ||
					(ent.effectiveState.daysRemaining !== null && ent.effectiveState.daysRemaining <= 7))
		)
	);

	const productNameMap = $derived(
		Object.fromEntries(catalog.map((c) => [c.product.id, c.product.name]))
	);

	const currentPlanAutoRenewPriceId = $derived.by(() => {
		if (!ent || ent.plan.isDefaultFree) return null;
		const currentCatalogPlan = plans.find((p) => p.product.id === ent.plan.id);
		if (!currentCatalogPlan) return null;
		const monthlyAuto =
			currentCatalogPlan.prices.find(
				(p) => p.billingMode === 'auto_renew' && p.durationDays === 30
			) ?? currentCatalogPlan.prices.find((p) => p.billingMode === 'auto_renew');
		return monthlyAuto?.id ?? null;
	});

	async function requestCheckout(priceId: string) {
		if (requestingPriceId) return;
		requestingPriceId = priceId;
		try {
			const res = await fetch('/api/subscriptions/checkout', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					businessId,
					priceId
				})
			});
			const payload = await res.json();
			if (!res.ok) {
				toast.error('No se pudo generar la orden', payload?.error || 'Intenta nuevamente.');
				return;
			}
			if (payload.payment?.checkoutUrl) {
				window.location.href = payload.payment.checkoutUrl;
				return;
			}
			toast.success(
				'Solicitud de pago registrada',
				'Tu orden quedó pendiente de acreditación. Puedes coordinar la transferencia con soporte.'
			);
			await invalidateAll();
		} catch {
			toast.error('Error de red', 'No se pudo conectar con el servidor.');
		} finally {
			requestingPriceId = null;
		}
	}

	async function cancelAutoRenew() {
		if (cancelingAutoRenew) return;
		cancelingAutoRenew = true;
		try {
			const res = await fetch('/api/subscriptions/cancel', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ businessId })
			});
			const payload = await res.json();
			if (!res.ok) {
				toast.error('No se pudo cancelar', payload?.error || 'Intenta nuevamente.');
				return;
			}
			toast.success(
				'Auto-renovación cancelada',
				'Conservás tu plan activo hasta la fecha de vencimiento actual.'
			);
			await invalidateAll();
		} catch {
			toast.error('Error de red', 'No se pudo conectar con el servidor.');
		} finally {
			cancelingAutoRenew = false;
		}
	}
</script>

<div class="space-y-6">
	{#if paymentReturnStatus && !dismissedReturnBanner}
		<div
			class="flex items-start justify-between gap-3 rounded-2xl border p-4 text-xs {paymentReturnStatus === 'success'
				? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
				: paymentReturnStatus === 'pending'
					? 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300'
					: 'border-destructive/40 bg-destructive/10 text-destructive'}"
		>
			<div class="space-y-0.5">
				<p class="font-bold">
					{#if paymentReturnStatus === 'success'}
						¡Pago recibido! Estamos confirmando la acreditación con Mercado Pago.
					{:else if paymentReturnStatus === 'pending'}
						Tu pago quedó pendiente de acreditación en Mercado Pago.
					{:else}
						El pago no se completó o fue cancelado.
					{/if}
				</p>
				<p class="opacity-85">
					{#if paymentReturnStatus === 'success'}
						En unos segundos se actualizará tu plan y tus créditos automáticamente.
					{:else if paymentReturnStatus === 'pending'}
						Apenas Mercado Pago acredite el pago, activaremos tu plan o pack automáticamente.
					{:else}
						Podés volver a intentarlo eligiendo un plan o pack abajo.
					{/if}
				</p>
			</div>
			<div class="flex items-center gap-1.5 shrink-0">
				{#if paymentReturnStatus === 'success' || paymentReturnStatus === 'pending'}
					<Button
						type="button"
						size="sm"
						variant="outline"
						class="h-8 gap-1 text-xs bg-background/80 cursor-pointer"
						onclick={() => invalidateAll()}
					>
						<RefreshCw class="size-3.5" />
						<span>Actualizar</span>
					</Button>
				{/if}
				<button
					type="button"
					onclick={() => (dismissedReturnBanner = true)}
					class="shrink-0 rounded-md p-1.5 opacity-70 hover:opacity-100 cursor-pointer"
					aria-label="Cerrar aviso"
				>
					<X class="size-4" />
				</button>
			</div>
		</div>
	{/if}

	{#if showRenewalNoticeBanner && ent}
		<div class="flex flex-col gap-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-900 dark:text-amber-200 sm:flex-row sm:items-center sm:justify-between">
			<div class="flex items-start gap-2.5">
				<AlertTriangle class="size-4.5 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
				<div class="space-y-0.5">
					<p class="font-bold">
						{#if ent.effectiveState.inGracePeriod}
							Tu plan {ent.plan.name} venció y está en período de gracia ({ent.effectiveState.graceDaysRemaining} días restantes)
						{:else if (ent.effectiveState.daysRemaining ?? 0) === 0}
							Tu plan {ent.plan.name} venció
						{:else}
							Aviso de renovación: tu plan {ent.plan.name} vence en {ent.effectiveState.daysRemaining} días
						{/if}
					</p>
					<p class="opacity-85">
						Renová un nuevo período o activá la auto-renovación mensual para no perder tus beneficios.
					</p>
				</div>
			</div>
			<Button
				type="button"
				size="sm"
				variant="outline"
				onclick={() => {
					document.getElementById('planes-section')?.scrollIntoView({ behavior: 'smooth' });
				}}
				class="shrink-0 border-amber-500/40 bg-background text-xs font-semibold cursor-pointer"
			>
				Renovar ahora
			</Button>
		</div>
	{/if}

	{#if ent}
		<PlanSummaryCards
			entitlements={ent}
			{isAutoRenewActive}
			{cancelingAutoRenew}
			activatingAutoRenew={Boolean(
				currentPlanAutoRenewPriceId && requestingPriceId === currentPlanAutoRenewPriceId
			)}
			canActivateAutoRenew={Boolean(!isAutoRenewActive && currentPlanAutoRenewPriceId)}
			onCancelAutoRenew={cancelAutoRenew}
			onActivateAutoRenew={() => {
				if (currentPlanAutoRenewPriceId) {
					requestCheckout(currentPlanAutoRenewPriceId);
				}
			}}
		/>
	{/if}

	<PlanCatalogSection
		countryCode={ent?.account.countryCode ?? 'AR'}
		currentPlanId={ent?.plan.id ?? null}
		{isAutoRenewActive}
		{plans}
		{packs}
		{requestingPriceId}
		onRequestCheckout={requestCheckout}
	/>

	<PlanPaymentsHistoryCard {payments} {productNameMap} />
</div>
