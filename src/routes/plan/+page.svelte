<script lang="ts">
	import type { PageProps } from './$types';
	import AppShell from '#lib/components/layout/app-shell.svelte';
	import { formatMinorCurrency } from '#lib/features/subscriptions/domain/subscription.entity';
	import { PLAN_FEATURE_DEFINITIONS } from '#lib/features/subscriptions/domain/plan-features';
	import { Button } from '#lib/components/ui/button';
	import { HoldConfirmButton } from '#lib/components/ui/hold-confirm-button';
	import { Badge } from '#lib/components/ui/badge';
	import {
		Card,
		CardContent,
		CardDescription,
		CardHeader,
		CardTitle
	} from '#lib/components/ui/card';
	import { toast } from '#lib/components/ui/toast/toast.svelte';
	import {
		formatFullDate,
		formatFullDateTime,
		formatSmartDate,
		formatSmartDateTime
	} from '#lib/utils/format-date';
	import CreditCard from '@lucide/svelte/icons/credit-card';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import Check from '@lucide/svelte/icons/check';
	import X from '@lucide/svelte/icons/x';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import Clock from '@lucide/svelte/icons/clock';
	import Building2 from '@lucide/svelte/icons/building-2';
	import Users from '@lucide/svelte/icons/users';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import BellRing from '@lucide/svelte/icons/bell-ring';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import { invalidateAll } from '$app/navigation';

	let { data }: PageProps = $props();

	let requestingPriceId = $state<string | null>(null);
	let cancelingAutoRenew = $state(false);
	let selectedBillingMode = $state<'auto_renew' | 'prepaid'>('auto_renew');
	let selectedDuration = $state<number>(30);
	let dismissedReturnBanner = $state(false);

	const ent = $derived(data.entitlements);
	const plans = $derived(data.catalog.filter((c) => c.product.kind === 'plan'));
	const packs = $derived(data.catalog.filter((c) => c.product.kind === 'credit_pack'));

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
		Object.fromEntries(data.catalog.map((c) => [c.product.id, c.product.name]))
	);

	async function requestCheckout(priceId: string) {
		if (requestingPriceId) return;
		requestingPriceId = priceId;
		try {
			const res = await fetch('/api/subscriptions/checkout', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					businessId: data.activeBusiness.id,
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

	function formatLimit(val: number | null): string {
		return val === null ? 'Ilimitado' : String(val);
	}

	async function cancelAutoRenew() {
		if (cancelingAutoRenew) return;
		cancelingAutoRenew = true;
		try {
			const res = await fetch('/api/subscriptions/cancel', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ businessId: data.activeBusiness.id })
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

	function getMatchingPlanPrice(prices: (typeof plans)[number]['prices']) {
		return (
			prices.find(
				(p) => p.billingMode === selectedBillingMode && p.durationDays === selectedDuration
			) ??
			prices.find((p) => p.billingMode === selectedBillingMode) ??
			null
		);
	}

	function formatRecurringPeriodLabel(durationDays: number | null): string {
		if (!durationDays || durationDays === 30) return 'cada 1 mes';
		if (durationDays === 90) return 'cada 3 meses';
		if (durationDays === 365) return 'cada 1 año';
		return `cada ${durationDays} días`;
	}
</script>

<svelte:head>
	<title>Mi Plan y Créditos — {data.activeBusiness.name}</title>
</svelte:head>

<AppShell
	user={data.user}
	activeBusiness={data.activeBusiness}
	businesses={data.businesses}
	currentSection="plan"
	title="Mi Plan y Créditos"
	description="Administra tu suscripción, límites de sucursales y bolsa de créditos IA"
>
	<div class="max-w-5xl space-y-6">
		{#if data.paymentReturnStatus && !dismissedReturnBanner}
			<div
				class="flex items-start justify-between gap-3 rounded-2xl border p-4 text-xs {data.paymentReturnStatus === 'success'
					? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
					: data.paymentReturnStatus === 'pending'
						? 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300'
						: 'border-destructive/40 bg-destructive/10 text-destructive'}"
			>
				<div class="space-y-0.5">
					<p class="font-bold">
						{#if data.paymentReturnStatus === 'success'}
							¡Pago recibido! Estamos confirmando la acreditación con Mercado Pago.
						{:else if data.paymentReturnStatus === 'pending'}
							Tu pago quedó pendiente de acreditación en Mercado Pago.
						{:else}
							El pago no se completó o fue cancelado.
						{/if}
					</p>
					<p class="opacity-85">
						{#if data.paymentReturnStatus === 'success'}
							En unos segundos se actualizará tu plan y tus créditos automáticamente.
						{:else if data.paymentReturnStatus === 'pending'}
							Apenas Mercado Pago acredite el pago, activaremos tu plan o pack automáticamente.
						{:else}
							Podés volver a intentarlo eligiendo un plan o pack abajo.
						{/if}
					</p>
				</div>
				<div class="flex items-center gap-1.5 shrink-0">
					{#if data.paymentReturnStatus === 'success' || data.paymentReturnStatus === 'pending'}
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
			<!-- Resumen de suscripción y billetera -->
			<div class="grid gap-4 md:grid-cols-2">
				<Card class="border-border shadow-xs">
					<CardHeader class="pb-3">
						<div class="flex items-center justify-between gap-2">
							<CardTitle class="flex items-center gap-2 text-base">
								<CreditCard class="size-4.5 text-primary" />
								<span>Plan {ent.plan.name}</span>
							</CardTitle>
							{#if ent.effectiveState.inGracePeriod}
								<Badge variant="destructive" class="text-[10px]">
									Gracia ({ent.effectiveState.graceDaysRemaining}d)
								</Badge>
							{:else if ent.effectiveState.isPaidAccessActive}
								<Badge variant="default" class="text-[10px]">
									Activo · {ent.effectiveState.daysRemaining}d restantes
								</Badge>
							{:else}
								<Badge variant="secondary" class="text-[10px]">Plan Free</Badge>
							{/if}
						</div>
						<CardDescription>{ent.plan.description}</CardDescription>
					</CardHeader>
					<CardContent class="space-y-3 text-xs">
						<div class="grid grid-cols-2 gap-3">
							<div class="rounded-xl border border-border bg-muted/30 p-3">
								<p class="flex items-center gap-1.5 text-muted-foreground">
									<Building2 class="size-3.5" />
									<span>Sucursales</span>
								</p>
								<p class="mt-1 text-base font-bold text-foreground tabular-nums">
									{ent.usage.businessCount} / {formatLimit(ent.features.maxBusinesses)}
								</p>
							</div>
							<div class="rounded-xl border border-border bg-muted/30 p-3">
								<p class="flex items-center gap-1.5 text-muted-foreground">
									<Users class="size-3.5" />
									<span>Equipo activo</span>
								</p>
								<p class="mt-1 text-base font-bold text-foreground tabular-nums">
									{ent.usage.teamMemberCount} / {formatLimit(ent.features.maxTeamMembers)}
								</p>
							</div>
						</div>

						{#if ent.subscription?.currentPeriodEnd}
							<div class="flex flex-wrap items-center justify-between gap-2 pt-1">
								<p class="flex items-center gap-1.5 text-muted-foreground" title={formatFullDate(ent.subscription.currentPeriodEnd)}>
									<Clock class="size-3.5" />
									<span>
										{isAutoRenewActive ? 'Próximo débito:' : 'Vence:'}{' '}
										<strong class="font-semibold text-foreground">{formatSmartDate(ent.subscription.currentPeriodEnd)}</strong>
									</span>
								</p>
								{#if isAutoRenewActive}
									<Badge variant="outline" class="gap-1 text-[10px] border-emerald-500/40 text-emerald-700 dark:text-emerald-300">
										<RefreshCw class="size-2.5" />
										<span>Auto-renovación activa</span>
									</Badge>
								{:else if !ent.plan.isDefaultFree}
									<Badge variant="outline" class="gap-1 text-[10px]">
										<BellRing class="size-2.5" />
										<span>Con aviso de renovación</span>
									</Badge>
								{/if}
							</div>
						{/if}

						{#if isAutoRenewActive}
							<div class="pt-1">
								<HoldConfirmButton
									variant="subtle"
									size="sm"
									durationMs={1400}
									disabled={cancelingAutoRenew}
									loading={cancelingAutoRenew}
									onConfirm={cancelAutoRenew}
									title="Mantené presionado para cancelar la renovación automática. Conservarás tu plan hasta el final del período ya pagado."
									class="h-8 px-2.5 text-xs"
								>
									{cancelingAutoRenew ? 'Cancelando...' : 'Cancelar renovación automática'}
								</HoldConfirmButton>
							</div>
						{/if}
					</CardContent>
				</Card>

				<Card class="border-border shadow-xs">
					<CardHeader class="pb-3">
						<div class="flex items-center justify-between gap-2">
							<CardTitle class="flex items-center gap-2 text-base">
								<Sparkles class="size-4.5 text-primary" />
								<span>Billetera de Créditos IA</span>
							</CardTitle>
							<Badge variant="outline" class="tabular-nums">
								{ent.wallet.totalRemaining.toLocaleString('es-AR')} disponibles
							</Badge>
						</div>
						<CardDescription>
							Se consume primero la cuota mensual y luego tus packs extra (que no vencen).
						</CardDescription>
					</CardHeader>
					<CardContent class="space-y-2.5 text-xs">
						<div class="flex items-center justify-between rounded-xl border border-border bg-muted/30 px-3.5 py-2.5">
							<span class="text-muted-foreground">Cuota del ciclo actual</span>
							<span class="font-semibold text-foreground tabular-nums">
								{ent.wallet.planCycleRemaining.toLocaleString('es-AR')} / {ent.wallet.planCycleTotal.toLocaleString('es-AR')}
							</span>
						</div>
						<div class="flex items-center justify-between rounded-xl border border-border bg-muted/30 px-3.5 py-2.5">
							<span class="text-muted-foreground">Packs extra (sin vencimiento)</span>
							<span class="font-semibold text-foreground tabular-nums">
								{ent.wallet.packRemaining.toLocaleString('es-AR')} créditos
							</span>
						</div>
						{#if ent.wallet.nextExpirationAt}
							<p class="text-[11px] text-muted-foreground" title={formatFullDate(ent.wallet.nextExpirationAt)}>
								La cuota del ciclo actual renueva/vence:{' '}
								<strong class="font-medium text-foreground">{formatSmartDate(ent.wallet.nextExpirationAt)}</strong>.
							</p>
						{/if}
					</CardContent>
				</Card>
			</div>
		{/if}

		<!-- Planes por período y auto-renovación -->
		<div id="planes-section" class="space-y-4">
			<div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
				<div>
					<h2 class="text-base font-bold text-foreground">Planes disponibles</h2>
					<p class="text-xs text-muted-foreground">
						Precios para {ent?.account.countryCode ?? 'AR'}. Elegí débito automático o pago por período con aviso antes de vencer.
					</p>
				</div>

				<div class="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2">
					<div class="grid grid-cols-2 sm:inline-flex rounded-xl border border-border bg-muted/40 p-1">
						<button
							type="button"
							onclick={() => (selectedBillingMode = 'auto_renew')}
							class="inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 sm:py-1.5 text-xs font-medium transition-colors cursor-pointer {selectedBillingMode ===
							'auto_renew'
								? 'bg-background text-foreground shadow-xs font-semibold'
								: 'text-muted-foreground hover:text-foreground'}"
						>
							<RefreshCw class="size-3 shrink-0" />
							<span class="truncate">Auto-renovación</span>
						</button>
						<button
							type="button"
							onclick={() => (selectedBillingMode = 'prepaid')}
							class="inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 sm:py-1.5 text-xs font-medium transition-colors cursor-pointer {selectedBillingMode ===
							'prepaid'
								? 'bg-background text-foreground shadow-xs font-semibold'
								: 'text-muted-foreground hover:text-foreground'}"
						>
							<BellRing class="size-3 shrink-0" />
							<span class="truncate">Por período</span>
						</button>
					</div>

					<div class="grid grid-cols-3 sm:inline-flex rounded-xl border border-border bg-muted/40 p-1">
						{#each [
							{ days: 30, label: '1 mes' },
							{ days: 90, label: '3m (-10%)' },
							{ days: 365, label: '1 año (-20%)' }
						] as opt (opt.days)}
							<button
								type="button"
								onclick={() => (selectedDuration = opt.days)}
								class="rounded-lg px-2 py-2 sm:px-2.5 sm:py-1.5 text-xs font-medium transition-colors cursor-pointer {selectedDuration ===
								opt.days
									? 'bg-background text-foreground shadow-xs font-semibold'
									: 'text-muted-foreground hover:text-foreground'}"
							>
								{opt.label}
							</button>
						{/each}
					</div>
				</div>
			</div>

			<div class="grid gap-4 md:grid-cols-3">
				{#each plans as item (item.product.id)}
					{@const isCurrent = ent?.plan.id === item.product.id}
					{@const matchedPrice = getMatchingPlanPrice(item.prices)}
					{@const alreadyActiveAutoRenew = Boolean(
						isCurrent && isAutoRenewActive && matchedPrice?.billingMode === 'auto_renew'
					)}
					<Card class="flex flex-col border-border shadow-xs {isCurrent ? 'ring-2 ring-primary/50' : ''}">
						<CardHeader class="pb-3">
							<div class="flex items-center justify-between gap-2">
								<CardTitle class="text-base">{item.product.name}</CardTitle>
								{#if isCurrent}
									<Badge variant="default" class="text-[10px]">Actual</Badge>
								{/if}
							</div>
							<CardDescription class="text-xs">{item.product.description}</CardDescription>
							<div class="pt-2">
								{#if item.product.isDefaultFree}
									<p class="text-2xl font-bold text-foreground">Gratis</p>
								{:else if matchedPrice}
									<p class="text-2xl font-bold text-foreground tabular-nums">
										{formatMinorCurrency(matchedPrice.unitAmountCents, matchedPrice.currency)}
									</p>
									<p class="text-[11px] text-muted-foreground">
										{#if matchedPrice.billingMode === 'auto_renew'}
											{formatRecurringPeriodLabel(matchedPrice.durationDays)} · débito automático con Mercado Pago
										{:else}
											por {matchedPrice.durationDays ?? 30} días · pago único con aviso
										{/if}
									</p>
								{:else}
									<p class="text-sm text-muted-foreground">Sin precio configurado</p>
								{/if}
							</div>
						</CardHeader>
						<CardContent class="flex-1 flex flex-col justify-between space-y-4">
							<ul class="space-y-1.5 text-xs">
								{#each PLAN_FEATURE_DEFINITIONS as def (def.key)}
									{@const val = item.product.features[def.key]}
									<li class="flex items-center justify-between gap-2">
										<span class="text-muted-foreground">{def.label}</span>
										{#if def.kind === 'boolean'}
											{#if val}
												<Check class="size-4 text-emerald-500 shrink-0" />
											{:else}
												<X class="size-4 text-muted-foreground/40 shrink-0" />
											{/if}
										{:else}
											<span class="font-semibold text-foreground tabular-nums">
												{val === null ? 'Ilimitado' : Number(val).toLocaleString('es-AR')}
											</span>
										{/if}
									</li>
								{/each}
							</ul>

							{#if !item.product.isDefaultFree && matchedPrice}
								<Button
									type="button"
									variant={isCurrent ? 'outline' : 'default'}
									disabled={requestingPriceId !== null || alreadyActiveAutoRenew}
									onclick={() => requestCheckout(matchedPrice.id)}
									class="w-full cursor-pointer"
								>
									{#if requestingPriceId === matchedPrice.id}
										<LoaderCircle class="size-4 animate-spin mr-1.5" />
										<span>Generando orden...</span>
									{:else if matchedPrice.billingMode === 'auto_renew'}
										<span>{alreadyActiveAutoRenew ? 'Auto-renovación activa' : 'Suscribirme con auto-renovación'}</span>
									{:else}
										<span>{isCurrent ? 'Extender período' : `Elegir ${item.product.name}`}</span>
									{/if}
								</Button>
							{/if}
						</CardContent>
					</Card>
				{/each}
			</div>
		</div>

		<!-- Packs one-time -->
		{#if packs.length > 0}
			<div class="space-y-3">
				<div>
					<h2 class="text-base font-bold text-foreground">Packs extra de Créditos IA</h2>
					<p class="text-xs text-muted-foreground">
						Pago único. Se suman a tu billetera y no vencen al cambiar de mes.
					</p>
				</div>

				<div class="grid gap-4 sm:grid-cols-2">
					{#each packs as pack (pack.product.id)}
						{@const packPrice = pack.prices[0] ?? null}
						<Card class="border-border shadow-xs">
							<CardContent class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 p-4 sm:p-5">
								<div class="space-y-1">
									<p class="text-sm font-bold text-foreground">{pack.product.name}</p>
									<p class="text-xs text-muted-foreground">{pack.product.description}</p>
									{#if packPrice}
										<p class="text-lg font-bold text-primary tabular-nums pt-1">
											{formatMinorCurrency(packPrice.unitAmountCents, packPrice.currency)}
										</p>
									{/if}
								</div>
								{#if packPrice}
									<Button
										type="button"
										size="sm"
										disabled={requestingPriceId !== null}
										onclick={() => requestCheckout(packPrice.id)}
										class="w-full sm:w-auto shrink-0 h-10 sm:h-8 cursor-pointer"
									>
										{requestingPriceId === packPrice.id ? 'Generando...' : 'Comprar pack'}
									</Button>
								{/if}
							</CardContent>
						</Card>
					{/each}
				</div>
			</div>
		{/if}

		<!-- Historial de pagos -->
		<Card class="border-border shadow-xs">
			<CardHeader class="pb-3">
				<CardTitle class="text-base">Historial de órdenes y pagos</CardTitle>
			</CardHeader>
			<CardContent>
				{#if data.payments.length === 0}
					<p class="text-xs text-muted-foreground">Todavía no registraste pagos.</p>
				{:else}
					<div class="divide-y divide-border/70">
						{#each data.payments as pay (pay.id)}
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
	</div>
</AppShell>
