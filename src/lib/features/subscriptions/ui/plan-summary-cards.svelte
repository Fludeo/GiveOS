<script lang="ts">
	import type { EffectiveEntitlements } from '#lib/features/subscriptions/domain/subscription.entity';
	import { HoldConfirmButton } from '#lib/components/ui/hold-confirm-button';
	import { Button } from '#lib/components/ui/button';
	import { Badge } from '#lib/components/ui/badge';
	import {
		Card,
		CardContent,
		CardDescription,
		CardHeader,
		CardTitle
	} from '#lib/components/ui/card';
	import { formatFullDate, formatSmartDate } from '#lib/utils/format-date';
	import CreditCard from '@lucide/svelte/icons/credit-card';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import Clock from '@lucide/svelte/icons/clock';
	import Building2 from '@lucide/svelte/icons/building-2';
	import Users from '@lucide/svelte/icons/users';
	import MessageSquare from '@lucide/svelte/icons/message-square';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import BellRing from '@lucide/svelte/icons/bell-ring';

	let {
		entitlements,
		isAutoRenewActive,
		cancelingAutoRenew,
		activatingAutoRenew = false,
		canActivateAutoRenew = false,
		onCancelAutoRenew,
		onActivateAutoRenew
	}: {
		entitlements: EffectiveEntitlements;
		isAutoRenewActive: boolean;
		cancelingAutoRenew: boolean;
		activatingAutoRenew?: boolean;
		canActivateAutoRenew?: boolean;
		onCancelAutoRenew: () => void;
		onActivateAutoRenew?: () => void;
	} = $props();

	function formatLimit(val: number | null): string {
		return val === null ? '∞' : String(val);
	}

	const cyclePct = $derived(
		entitlements.wallet.planCycleTotal > 0
			? Math.min(
					100,
					Math.round(
						(entitlements.wallet.planCycleRemaining / entitlements.wallet.planCycleTotal) * 100
					)
				)
			: 0
	);
	const packPct = $derived(
		entitlements.wallet.packRemaining > 0
			? Math.min(
					100,
					Math.round(
						(entitlements.wallet.packRemaining /
							Math.max(entitlements.wallet.packTotal || entitlements.wallet.packRemaining, 1)) *
							100
					)
				)
			: 0
	);
	const usingExtraPacks = $derived(
		entitlements.wallet.planCycleRemaining === 0 && entitlements.wallet.packRemaining > 0
	);
	const outOfCredits = $derived(entitlements.wallet.totalRemaining === 0);
</script>

<!-- Resumen de suscripción y billetera -->
<div class="grid gap-4 md:grid-cols-2">
	<Card class="border-border shadow-xs">
		<CardHeader class="pb-3">
			<div class="flex items-center justify-between gap-2">
				<CardTitle class="flex items-center gap-2 text-base">
					<CreditCard class="size-4.5 text-primary" />
					<span>Plan {entitlements.plan.name}</span>
				</CardTitle>
				{#if entitlements.effectiveState.inGracePeriod}
					<Badge variant="destructive" class="text-[10px]">
						Gracia ({entitlements.effectiveState.graceDaysRemaining}d)
					</Badge>
				{:else if entitlements.effectiveState.isPaidAccessActive}
					<Badge variant="default" class="text-[10px]">
						Activo · {entitlements.effectiveState.daysRemaining}d restantes
					</Badge>
				{:else}
					<Badge variant="secondary" class="text-[10px]">Plan Free</Badge>
				{/if}
			</div>
			<CardDescription>{entitlements.plan.description}</CardDescription>
		</CardHeader>
		<CardContent class="space-y-3 text-xs">
			<div class="grid grid-cols-3 gap-2.5">
				<div class="rounded-xl border border-border bg-muted/30 p-2.5">
					<p class="flex items-center gap-1 text-[11px] text-muted-foreground">
						<MessageSquare class="size-3 shrink-0" />
						<span class="truncate">Canales</span>
					</p>
					<p class="mt-1 text-base font-bold text-foreground tabular-nums">
						{formatLimit(entitlements.features.maxMessagingChannels)}
					</p>
				</div>
				<div class="rounded-xl border border-border bg-muted/30 p-2.5">
					<p class="flex items-center gap-1 text-[11px] text-muted-foreground">
						<Building2 class="size-3 shrink-0" />
						<span class="truncate">Sucursales</span>
					</p>
					<p class="mt-1 text-base font-bold text-foreground tabular-nums">
						{entitlements.usage.businessCount}/{formatLimit(entitlements.features.maxBusinesses)}
					</p>
				</div>
				<div class="rounded-xl border border-border bg-muted/30 p-2.5">
					<p class="flex items-center gap-1 text-[11px] text-muted-foreground">
						<Users class="size-3 shrink-0" />
						<span class="truncate">Equipo</span>
					</p>
					<p class="mt-1 text-base font-bold text-foreground tabular-nums">
						{entitlements.usage.teamMemberCount}/{formatLimit(entitlements.features.maxTeamMembers)}
					</p>
				</div>
			</div>

			{#if entitlements.subscription?.currentPeriodEnd}
				<div class="flex flex-wrap items-center justify-between gap-2 pt-1">
					<p
						class="flex items-center gap-1.5 text-muted-foreground"
						title={formatFullDate(entitlements.subscription.currentPeriodEnd)}
					>
						<Clock class="size-3.5" />
						<span>
							{isAutoRenewActive ? 'Próximo débito:' : 'Vence:'}{' '}
							<strong class="font-semibold text-foreground"
								>{formatSmartDate(entitlements.subscription.currentPeriodEnd)}</strong
							>
						</span>
					</p>
					{#if isAutoRenewActive}
						<Badge
							variant="outline"
							class="gap-1 text-[10px] border-emerald-500/40 text-emerald-700 dark:text-emerald-300"
						>
							<RefreshCw class="size-2.5" />
							<span>Auto-renovación</span>
						</Badge>
					{:else if !entitlements.plan.isDefaultFree}
						<Badge variant="outline" class="gap-1 text-[10px]">
							<BellRing class="size-2.5" />
							<span>Prepago</span>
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
						onConfirm={onCancelAutoRenew}
						title="Mantené presionado para cancelar la renovación automática. Conservarás tu plan hasta el final del período ya pagado."
						class="h-8 px-2.5 text-xs"
					>
						{cancelingAutoRenew ? 'Cancelando...' : 'Cancelar renovación automática'}
					</HoldConfirmButton>
				</div>
			{:else if canActivateAutoRenew && onActivateAutoRenew}
				<div class="pt-1">
					<Button
						type="button"
						variant="outline"
						size="sm"
						disabled={activatingAutoRenew}
						onclick={onActivateAutoRenew}
						class="h-8 gap-1.5 px-3 text-xs cursor-pointer"
					>
						<RefreshCw class="size-3.5 {activatingAutoRenew ? 'animate-spin' : ''}" />
						<span>{activatingAutoRenew ? 'Generando suscripción...' : 'Activar auto-renovación'}</span>
					</Button>
				</div>
			{/if}
		</CardContent>
	</Card>

	<Card class="border-border shadow-xs">
		<CardHeader class="pb-3">
			<div class="flex items-center justify-between gap-2">
				<CardTitle class="flex items-center gap-2 text-base">
					<Sparkles class="size-4.5 text-primary" />
					<span>Créditos IA</span>
				</CardTitle>
				<Badge variant="outline" class="tabular-nums font-semibold">
					{entitlements.wallet.totalRemaining.toLocaleString('es-AR')} disponibles
				</Badge>
			</div>
			<CardDescription>
				Se usa primero tu cuota mensual y luego los packs extra (que nunca vencen).
			</CardDescription>
		</CardHeader>
		<CardContent class="space-y-3 text-xs">
			<div
				class="space-y-1.5 rounded-xl border p-3 transition-colors {!usingExtraPacks && !outOfCredits
					? 'border-primary/40 bg-primary/5'
					: 'border-border bg-muted/30'}"
			>
				<div class="flex items-center justify-between gap-2">
					<span class="flex items-center gap-1.5 font-medium text-foreground">
						<span class="size-2 rounded-full {!usingExtraPacks && !outOfCredits ? 'bg-primary' : 'bg-muted-foreground/40'}"></span>
						<span>Cuota mensual</span>
						{#if !usingExtraPacks && !outOfCredits}
							<Badge variant="secondary" class="text-[10px] px-1.5 py-0">En uso</Badge>
						{:else if entitlements.wallet.planCycleRemaining === 0}
							<Badge variant="outline" class="text-[10px] px-1.5 py-0 text-muted-foreground">Agotada</Badge>
						{/if}
					</span>
					<span class="font-semibold text-foreground tabular-nums">
						{entitlements.wallet.planCycleRemaining.toLocaleString('es-AR')} / {entitlements.wallet.planCycleTotal.toLocaleString('es-AR')}
					</span>
				</div>
				<div class="h-1.5 w-full overflow-hidden rounded-full bg-muted">
					<div
						class="h-full rounded-full bg-primary transition-all"
						style="width: {cyclePct}%"
					></div>
				</div>
			</div>

			<div
				class="space-y-1.5 rounded-xl border p-3 transition-colors {usingExtraPacks
					? 'border-violet-500/40 bg-violet-500/10'
					: 'border-border bg-muted/30'}"
			>
				<div class="flex items-center justify-between gap-2">
					<div class="flex items-center gap-1.5">
						<span class="size-2 rounded-full {usingExtraPacks ? 'bg-violet-500' : 'bg-violet-500/40'}"></span>
						<span class="{usingExtraPacks ? 'font-medium text-violet-700 dark:text-violet-300' : 'text-muted-foreground'}">
							Packs extra
						</span>
						{#if usingExtraPacks}
							<Badge class="bg-violet-600 text-white text-[10px] px-1.5 py-0 hover:bg-violet-600">
								Consumiendo ahora
							</Badge>
						{:else if entitlements.wallet.packRemaining > 0}
							<Badge variant="outline" class="text-[10px] px-1.5 py-0 text-muted-foreground">
								En reserva
							</Badge>
						{/if}
					</div>
					<span class="font-semibold text-foreground tabular-nums">
						{#if entitlements.wallet.packRemaining > 0 && entitlements.wallet.packTotal > 0}
							{entitlements.wallet.packRemaining.toLocaleString('es-AR')} / {entitlements.wallet.packTotal.toLocaleString('es-AR')}
						{:else}
							{entitlements.wallet.packRemaining.toLocaleString('es-AR')} créditos
						{/if}
					</span>
				</div>
				{#if entitlements.wallet.packRemaining > 0}
					<div class="h-1.5 w-full overflow-hidden rounded-full bg-violet-500/15">
						<div
							class="h-full rounded-full bg-violet-500 transition-all"
							style="width: {packPct}%"
						></div>
					</div>
				{/if}
			</div>

			{#if entitlements.wallet.nextExpirationAt}
				<p
					class="text-[11px] text-muted-foreground"
					title={formatFullDate(entitlements.wallet.nextExpirationAt)}
				>
					La cuota del ciclo renueva/vence:{' '}
					<strong class="font-medium text-foreground"
						>{formatSmartDate(entitlements.wallet.nextExpirationAt)}</strong
					>.
				</p>
			{/if}
		</CardContent>
	</Card>
</div>
