<script module lang="ts">
	import type { MonthlyAiCreditsSummary } from '#lib/features/ai/application/ai-credits.service';

	const creditsSummaryCache = new Map<string, MonthlyAiCreditsSummary>();
</script>

<script lang="ts">
	import { dev } from '$app/env';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';

	let {
		businessId,
		collapsed = false,
		canBilling = true
	}: {
		businessId: string;
		collapsed?: boolean;
		canBilling?: boolean;
	} = $props();

	// svelte-ignore state_referenced_locally
	let summary = $state<MonthlyAiCreditsSummary | null>(creditsSummaryCache.get(businessId) ?? null);
	let showDetails = $state(false);
	let resetting = $state(false);
	let containerEl: HTMLDivElement | null = null;

	function formatCompactCredits(val: number): string {
		if (val >= 10_000) return `${Math.round(val / 1000)}k`;
		if (val >= 1_000) return `${(val / 1000).toFixed(1).replace(/\.0$/, '')}k`;
		return String(val);
	}

	const radius = 15;
	const circumference = 2 * Math.PI * radius;
	const innerRadius = 11;
	const innerCircumference = 2 * Math.PI * innerRadius;

	const percent = $derived(summary?.percentUsed ?? 0);
	const wallet = $derived(summary?.wallet ?? null);
	const usingExtraPacks = $derived(
		Boolean(wallet && wallet.planCycleRemaining === 0 && wallet.packRemaining > 0)
	);
	const outOfCredits = $derived(Boolean(wallet && wallet.totalRemaining === 0));
	const totalAvailable = $derived(
		wallet ? wallet.totalRemaining : Math.max(0, (summary?.monthlyLimit ?? 0) - (summary?.creditsUsed ?? 0))
	);
	const dashOffset = $derived(circumference - (Math.min(100, percent) / 100) * circumference);
	const cycleRemainingRatio = $derived(
		wallet && wallet.planCycleTotal > 0
			? Math.min(1, Math.max(0, wallet.planCycleRemaining / wallet.planCycleTotal))
			: 0
	);
	const cycleDashOffset = $derived(circumference * (1 - cycleRemainingRatio));
	const hasExtraPacks = $derived(Boolean(wallet && wallet.packRemaining > 0));
	const packRemainingRatio = $derived(
		wallet && wallet.packRemaining > 0
			? Math.min(
					1,
					Math.max(
						0,
						wallet.packRemaining / Math.max(wallet.packTotal || wallet.packRemaining, 1)
					)
				)
			: 0
	);
	const packDashOffset = $derived(innerCircumference * (1 - packRemainingRatio));
	const strokeClass = $derived(
		outOfCredits
			? 'text-rose-500'
			: usingExtraPacks
				? 'text-violet-500'
				: percent >= 90
					? 'text-rose-500'
					: percent >= 75
						? 'text-amber-500'
						: 'text-primary'
	);

	async function loadCredits() {
		if (!businessId) return;
		try {
			const res = await fetch(`/api/ai/credits?businessId=${encodeURIComponent(businessId)}`);
			if (res.ok) {
				const data = await res.json();
				const next: MonthlyAiCreditsSummary | null = data.summary ?? null;
				summary = next;
				if (next) {
					creditsSummaryCache.set(businessId, next);
				}
			}
		} catch {
			// silencioso
		}
	}

	async function resetCredits() {
		if (!businessId || resetting) return;
		resetting = true;
		try {
			const res = await fetch('/api/ai/credits', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ businessId, action: 'reset' })
			});
			if (res.ok) {
				const data = await res.json();
				const next: MonthlyAiCreditsSummary | null = data.summary ?? null;
				summary = next;
				if (next) {
					creditsSummaryCache.set(businessId, next);
				}
				window.dispatchEvent(new CustomEvent('giveos:ai-credits-updated'));
			}
		} catch {
			// silencioso
		} finally {
			resetting = false;
		}
	}

	$effect(() => {
		if (!businessId) return;
		const cached = creditsSummaryCache.get(businessId);
		if (cached) {
			summary = cached;
		}
		loadCredits();
		const handler = () => loadCredits();
		window.addEventListener('giveos:ai-credits-updated', handler);
		return () => window.removeEventListener('giveos:ai-credits-updated', handler);
	});
	$effect(() => {
		if (!showDetails) return;
		const onPointerDown = (e: PointerEvent) => {
			if (containerEl && !containerEl.contains(e.target as Node)) {
				showDetails = false;
			}
		};
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === 'Escape') showDetails = false;
		};
		document.addEventListener('pointerdown', onPointerDown, true);
		document.addEventListener('keydown', onKeyDown);
		return () => {
			document.removeEventListener('pointerdown', onPointerDown, true);
			document.removeEventListener('keydown', onKeyDown);
		};
	});
</script>

<div bind:this={containerEl} class="relative {collapsed ? 'px-2 pb-2' : 'px-4 pb-2'}">
	<button
		type="button"
		onclick={() => (showDetails = !showDetails)}
		title={summary
			? `Créditos IA del mes: ${summary.creditsUsed} / ${summary.monthlyLimit}`
			: 'Créditos IA del mes'}
		class="flex w-full items-center rounded-xl border border-border/80 bg-muted/30 transition-colors hover:bg-muted/60 cursor-pointer {collapsed
			? 'flex-col justify-center gap-0.5 py-2 px-1'
			: 'gap-3 px-3 py-2'}"
	>
		<!-- Círculos concéntricos de progreso (exterior: cuota mensual, interior: packs extra) -->
		<div class="relative flex size-10 shrink-0 items-center justify-center">
			<svg class="size-10 -rotate-90" viewBox="0 0 36 36" aria-hidden="true">
				<!-- Anillo exterior: Cuota mensual -->
				<circle
					cx="18"
					cy="18"
					r={radius}
					fill="none"
					stroke="currentColor"
					stroke-width="2.5"
					class="text-muted-foreground/20"
				/>
				{#if wallet}
					<circle
						cx="18"
						cy="18"
						r={radius}
						fill="none"
						stroke="currentColor"
						stroke-width="2.5"
						stroke-linecap="round"
						stroke-dasharray={circumference}
						stroke-dashoffset={cycleDashOffset}
						class="transition-all duration-300 {cycleRemainingRatio > 0 ? 'text-primary' : 'text-muted-foreground/20'}"
					/>
					<!-- Anillo interior: Packs extra (una vuelta completa = 100% de packs activos) -->
					{#if hasExtraPacks}
						<circle
							cx="18"
							cy="18"
							r={innerRadius}
							fill="none"
							stroke="currentColor"
							stroke-width="2.5"
							class="text-violet-500/20"
						/>
						<circle
							cx="18"
							cy="18"
							r={innerRadius}
							fill="none"
							stroke="currentColor"
							stroke-width="2.5"
							stroke-linecap="round"
							stroke-dasharray={innerCircumference}
							stroke-dashoffset={packDashOffset}
							class="transition-all duration-300 text-violet-500"
						/>
					{/if}
				{:else}
					<circle
						cx="18"
						cy="18"
						r={radius}
						fill="none"
						stroke="currentColor"
						stroke-width="2.5"
						stroke-linecap="round"
						stroke-dasharray={circumference}
						stroke-dashoffset={dashOffset}
						class="transition-all duration-300 {strokeClass}"
					/>
				{/if}
			</svg>
			<span class="absolute text-[8.5px] font-bold text-foreground tabular-nums tracking-tighter">
				{formatCompactCredits(wallet ? wallet.totalRemaining : (summary?.creditsUsed ?? 0))}
			</span>
		</div>

		{#if !collapsed}
			<div class="min-w-0 flex-1 text-left">
				<div class="flex items-baseline justify-between gap-1">
					<span class="text-xs font-semibold text-foreground">
						{wallet ? `Plan ${wallet.planName}` : 'Créditos IA'}
					</span>
					<span class="text-[11px] font-medium text-muted-foreground tabular-nums">
						{totalAvailable.toLocaleString('es-AR')} disp.
					</span>
				</div>
				<p class="truncate text-[11px] tabular-nums {usingExtraPacks ? 'text-violet-600 dark:text-violet-400 font-medium' : 'text-muted-foreground'}">
					{#if usingExtraPacks}
						Usando packs extra · {wallet?.packRemaining.toLocaleString('es-AR')} disp.
					{:else if wallet && wallet.packRemaining > 0}
						{wallet.planCycleRemaining.toLocaleString('es-AR')} mes + {wallet.packRemaining.toLocaleString('es-AR')} extra
					{:else}
						{summary?.percentUsed ?? 0}% del ciclo usado
					{/if}
				</p>
			</div>
		{/if}
	</button>

	{#if showDetails && summary}
		<div
			class="absolute bottom-full left-2 right-2 z-50 mb-2 min-w-64 rounded-xl border border-border bg-card p-3.5 text-xs shadow-xl space-y-2"
		>
			<div class="flex items-center justify-between gap-2 font-semibold text-foreground">
				<span>{wallet ? `Plan ${wallet.planName}` : 'Consumo mensual IA'}</span>
				{#if usingExtraPacks}
					<span class="rounded-full bg-violet-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-violet-600 dark:text-violet-400">
						Usando extra
					</span>
				{:else if outOfCredits}
					<span class="rounded-full bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-rose-600 dark:text-rose-400">
						Sin créditos
					</span>
				{:else}
					<span class="tabular-nums">{summary.percentUsed}%</span>
				{/if}
			</div>
			{#if wallet}
				<div class="space-y-1 text-[11px] tabular-nums">
					<div class="flex items-center justify-between gap-3 rounded-lg px-2 py-1.5 {!usingExtraPacks && !outOfCredits ? 'bg-primary/10 text-foreground' : 'text-muted-foreground'}">
						<span class="flex items-center gap-1.5 shrink-0">
							<span class="size-2 rounded-full {!usingExtraPacks && !outOfCredits ? 'bg-primary' : 'bg-muted-foreground/40'}"></span>
							<span>Plan base (mensuales)</span>
						</span>
						<span class="font-semibold">
							{wallet.planCycleRemaining.toLocaleString('es-AR')} / {wallet.planCycleTotal.toLocaleString('es-AR')}
						</span>
					</div>
					<div class="flex items-center justify-between gap-3 rounded-lg px-2 py-1.5 {usingExtraPacks ? 'bg-violet-500/15 text-violet-700 dark:text-violet-300' : 'text-muted-foreground'}">
						<span class="flex items-center gap-1.5 shrink-0">
							<span class="size-2 rounded-full {usingExtraPacks ? 'bg-violet-500' : 'bg-violet-500/40'}"></span>
							<span>Packs extra {usingExtraPacks ? '(en uso)' : '(sin vencer)'}</span>
						</span>
						<span class="font-semibold">{wallet.packRemaining.toLocaleString('es-AR')}</span>
					</div>
				</div>
			{/if}
			<div class="space-y-0.5 text-[11px] text-muted-foreground tabular-nums border-t border-border/60 pt-1.5">
				<div class="flex justify-between">
					<span>Asistente</span>
					<span class="font-medium text-foreground">{summary.bySource.assistant.credits} créditos</span>
				</div>
				<div class="flex justify-between">
					<span>Bot</span>
					<span class="font-medium text-foreground">{summary.bySource.bot.credits} créditos</span>
				</div>
			</div>
			{#if canBilling || dev}
				<div class="border-t border-border/60 pt-2 space-y-1.5">
					{#if canBilling}
						<a
							href="/settings?tab=plan&business={encodeURIComponent(businessId)}"
							class="flex w-full items-center justify-center rounded-lg bg-primary/10 px-2.5 py-1.5 text-[11px] font-semibold text-primary transition-colors hover:bg-primary/20"
						>
							Ver plan y recargar créditos
						</a>
					{/if}
					{#if dev}
						<button
							type="button"
							onclick={resetCredits}
							disabled={resetting}
							class="flex w-full items-center justify-center gap-1.5 rounded-lg border border-border/80 bg-muted/40 px-2.5 py-1.5 text-[11px] font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-50 cursor-pointer"
						>
							<RotateCcw class="size-3 {resetting ? 'animate-spin' : ''}" />
							<span>{resetting ? 'Reseteando...' : 'Resetear conteo (pruebas)'}</span>
						</button>
					{/if}
				</div>
			{/if}
		</div>
	{/if}
</div>
