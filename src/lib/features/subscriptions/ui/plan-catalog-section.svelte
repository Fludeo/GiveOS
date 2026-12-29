<script lang="ts">
	import { formatMinorCurrency } from '#lib/features/subscriptions/domain/subscription.entity';
	import type { CatalogProductWithPrices } from '#lib/features/subscriptions/application/subscription-catalog.service';
	import { PLAN_FEATURE_DEFINITIONS } from '#lib/features/subscriptions/domain/plan-features';
	import { Button } from '#lib/components/ui/button';
	import { Badge } from '#lib/components/ui/badge';
	import {
		Card,
		CardContent,
		CardDescription,
		CardHeader,
		CardTitle
	} from '#lib/components/ui/card';
	import Check from '@lucide/svelte/icons/check';
	import X from '@lucide/svelte/icons/x';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import BellRing from '@lucide/svelte/icons/bell-ring';

	let {
		countryCode,
		currentPlanId,
		isAutoRenewActive,
		plans,
		packs,
		requestingPriceId,
		onRequestCheckout
	}: {
		countryCode: string;
		currentPlanId: string | null;
		isAutoRenewActive: boolean;
		plans: CatalogProductWithPrices[];
		packs: CatalogProductWithPrices[];
		requestingPriceId: string | null;
		onRequestCheckout: (priceId: string) => void;
	} = $props();

	let selectedBillingMode = $state<'auto_renew' | 'prepaid'>('auto_renew');
	let selectedDuration = $state<number>(30);

	function getMatchingPlanPrice(prices: CatalogProductWithPrices['prices']) {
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

<!-- Planes por período y auto-renovación -->
<div id="planes-section" class="space-y-4">
	<div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
		<div>
			<h2 class="text-base font-bold text-foreground">Planes disponibles</h2>
			<p class="text-xs text-muted-foreground">
				Precios para {countryCode}. Elegí débito automático o pago por período con aviso antes de vencer.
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
			{@const isCurrent = currentPlanId === item.product.id}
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
							onclick={() => onRequestCheckout(matchedPrice.id)}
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
								onclick={() => onRequestCheckout(packPrice.id)}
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
