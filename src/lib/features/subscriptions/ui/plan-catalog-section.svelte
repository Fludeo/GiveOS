<script lang="ts">
	import { formatMinorCurrency } from '#lib/features/subscriptions/domain/subscription.entity';
	import type { CatalogProductWithPrices } from '#lib/features/subscriptions/application/subscription-catalog.service';
	import type { PlanFeatures } from '#lib/features/subscriptions/domain/plan-features';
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
	import Sparkles from '@lucide/svelte/icons/sparkles';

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

	let billingInterval = $state<'monthly' | 'annual'>('monthly');

	function getPrimaryPrice(prices: CatalogProductWithPrices['prices']) {
		if (billingInterval === 'annual') {
			return (
				prices.find((p) => p.billingMode === 'prepaid' && p.durationDays === 365) ??
				prices.find((p) => p.durationDays === 365) ??
				prices[0] ??
				null
			);
		}
		return (
			prices.find((p) => p.billingMode === 'auto_renew' && p.durationDays === 30) ??
			prices.find((p) => p.billingMode === 'prepaid' && p.durationDays === 30) ??
			prices[0] ??
			null
		);
	}

	function getOneTimeMonthlyFallback(prices: CatalogProductWithPrices['prices']) {
		if (billingInterval !== 'monthly') return null;
		const primary = getPrimaryPrice(prices);
		if (!primary || primary.billingMode !== 'auto_renew') return null;
		return prices.find((p) => p.billingMode === 'prepaid' && p.durationDays === 30) ?? null;
	}

	function buildPlanHighlights(f: PlanFeatures): Array<{ label: string; included: boolean; detail?: string }> {
		const channels = f.maxMessagingChannels;
		const channelsLabel =
			channels === null
				? 'Canales de mensajería ilimitados'
				: channels === 0
					? 'Bot de mensajería (WhatsApp / IG)'
					: channels === 1
						? '1 canal de mensajería (WhatsApp o IG)'
						: `Hasta ${channels} canales de mensajería`;

		return [
			{
				label: channelsLabel,
				included: channels === null || channels > 0
			},
			{
				label: `${f.monthlyAiCredits.toLocaleString('es-AR')} créditos IA / mes`,
				included: f.monthlyAiCredits > 0
			},
			{
				label:
					f.maxBusinesses === null
						? 'Sucursales ilimitadas'
						: f.maxBusinesses === 1
							? '1 sucursal'
							: `Hasta ${f.maxBusinesses} sucursales`,
				included: true
			},
			{
				label:
					f.maxTeamMembers === null
						? 'Equipo ilimitado'
						: `Hasta ${f.maxTeamMembers} miembros de equipo`,
				included: true
			},
			{
				label:
					f.maxAgentFlows === null
						? 'Flujos de agente ilimitados'
						: `Hasta ${f.maxAgentFlows} ${f.maxAgentFlows === 1 ? 'flujo' : 'flujos'} de agente`,
				included: true
			},
			{
				label: 'Audios y comprobantes con IA',
				included: (channels === null || channels > 0) && (f.audioTranscription || f.mediaHandling)
			},
			{
				label: 'Integración MCP (API externa)',
				included: f.mcpEnabled
			}
		];
	}
</script>

<!-- Planes disponibles -->
<div id="planes-section" class="space-y-4">
	<div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
		<div>
			<h2 class="text-base font-bold text-foreground">Elegí tu plan</h2>
			<p class="text-xs text-muted-foreground">
				Precios en {countryCode}. Cambiá o cancelá cuando quieras.
			</p>
		</div>

		<div class="grid grid-cols-2 sm:inline-flex rounded-xl border border-border bg-muted/40 p-1">
			<button
				type="button"
				onclick={() => (billingInterval = 'monthly')}
				class="inline-flex items-center justify-center rounded-lg px-3.5 py-2 sm:py-1.5 text-xs font-medium transition-colors cursor-pointer {billingInterval ===
				'monthly'
					? 'bg-background text-foreground shadow-xs font-semibold'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				Mensual
			</button>
			<button
				type="button"
				onclick={() => (billingInterval = 'annual')}
				class="inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 sm:py-1.5 text-xs font-medium transition-colors cursor-pointer {billingInterval ===
				'annual'
					? 'bg-background text-foreground shadow-xs font-semibold'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				<span>Anual</span>
				<span class="rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
					-20%
				</span>
			</button>
		</div>
	</div>

	<div class="grid gap-4 md:grid-cols-3">
		{#each plans as item (item.product.id)}
			{@const isCurrent = currentPlanId === item.product.id}
			{@const isRecommended = item.product.code === 'pro'}
			{@const matchedPrice = getPrimaryPrice(item.prices)}
			{@const oneTimeFallback = getOneTimeMonthlyFallback(item.prices)}
			{@const alreadyActiveAutoRenew = Boolean(
				isCurrent && isAutoRenewActive && matchedPrice?.billingMode === 'auto_renew'
			)}
			{@const highlights = buildPlanHighlights(item.product.features)}

			<Card
				class="flex flex-col border-border shadow-xs transition-shadow {isCurrent
					? 'ring-2 ring-primary/60'
					: isRecommended
						? 'border-primary/40 shadow-sm'
						: ''}"
			>
				<CardHeader class="pb-3">
					<div class="flex items-center justify-between gap-2">
						<CardTitle class="text-base">{item.product.name}</CardTitle>
						{#if isCurrent}
							<Badge variant="default" class="text-[10px]">Plan actual</Badge>
						{:else if isRecommended}
							<Badge variant="outline" class="gap-1 text-[10px] border-primary/30 bg-primary/10 text-primary font-semibold">
								<Sparkles class="size-2.5" />
								<span>Recomendado</span>
							</Badge>
						{/if}
					</div>
					<CardDescription class="text-xs min-h-[2rem]">{item.product.description}</CardDescription>

					<div class="pt-2">
						{#if item.product.isDefaultFree}
							<p class="text-2xl font-bold text-foreground">Gratis</p>
							<p class="text-[11px] text-muted-foreground">Sin tarjeta · para siempre</p>
						{:else if matchedPrice}
							<div class="flex items-baseline gap-1.5">
								<p class="text-2xl font-bold text-foreground tabular-nums">
									{formatMinorCurrency(matchedPrice.unitAmountCents, matchedPrice.currency)}
								</p>
								<span class="text-xs text-muted-foreground">
									{billingInterval === 'annual' ? '/ año' : '/ mes'}
								</span>
							</div>
							<p class="text-[11px] text-muted-foreground mt-0.5">
								{#if billingInterval === 'annual'}
									Pago único · equivale a {formatMinorCurrency(Math.round(matchedPrice.unitAmountCents / 12), matchedPrice.currency)}/mes
								{:else if matchedPrice.billingMode === 'auto_renew'}
									Débito automático con Mercado Pago
								{:else}
									Pago único por 30 días
								{/if}
							</p>
						{:else}
							<p class="text-sm text-muted-foreground">Sin precio configurado</p>
						{/if}
					</div>
				</CardHeader>

				<CardContent class="flex-1 flex flex-col justify-between space-y-4">
					<ul class="space-y-2 text-xs">
						{#each highlights as row (row.label)}
							<li class="flex items-start gap-2 {row.included ? 'text-foreground' : 'text-muted-foreground/60'}">
								{#if row.included}
									<Check class="size-3.5 text-emerald-500 shrink-0 mt-0.5" />
								{:else}
									<X class="size-3.5 text-muted-foreground/40 shrink-0 mt-0.5" />
								{/if}
								<span>{row.label}</span>
							</li>
						{/each}
					</ul>

					{#if !item.product.isDefaultFree && matchedPrice}
						<div class="space-y-2 pt-2">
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
								{:else if alreadyActiveAutoRenew}
									<span>Auto-renovación activa</span>
								{:else if billingInterval === 'annual'}
									<span>{isCurrent ? 'Extender 1 año' : `Elegir ${item.product.name} anual`}</span>
								{:else if matchedPrice.billingMode === 'auto_renew'}
									<span>Suscribirme a {item.product.name}</span>
								{:else}
									<span>{isCurrent ? 'Extender 30 días' : `Elegir ${item.product.name}`}</span>
								{/if}
							</Button>

							{#if oneTimeFallback}
								<button
									type="button"
									disabled={requestingPriceId !== null}
									onclick={() => onRequestCheckout(oneTimeFallback.id)}
									class="w-full text-center text-[11px] text-muted-foreground hover:text-foreground underline-offset-2 hover:underline transition-colors disabled:opacity-50 cursor-pointer"
								>
									{#if requestingPriceId === oneTimeFallback.id}
										Generando pago único...
									{:else}
										¿Preferís pagar 1 mes único sin débito automático?
									{/if}
								</button>
							{/if}
						</div>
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
