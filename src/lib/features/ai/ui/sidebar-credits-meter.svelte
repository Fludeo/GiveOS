<script lang="ts">
	import type { MonthlyAiCreditsSummary } from '#lib/features/ai/application/ai-credits.service';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';

	let {
		businessId,
		collapsed = false
	}: {
		businessId: string;
		collapsed?: boolean;
	} = $props();

	let summary = $state<MonthlyAiCreditsSummary | null>(null);
	let showDetails = $state(false);
	let resetting = $state(false);

	const radius = 14;
	const circumference = 2 * Math.PI * radius;

	const percent = $derived(summary?.percentUsed ?? 0);
	const dashOffset = $derived(circumference - (Math.min(100, percent) / 100) * circumference);
	const strokeClass = $derived(
		percent >= 90 ? 'text-rose-500' : percent >= 75 ? 'text-amber-500' : 'text-primary'
	);

	async function loadCredits() {
		if (!businessId) return;
		try {
			const res = await fetch(`/api/ai/credits?businessId=${encodeURIComponent(businessId)}`);
			if (res.ok) {
				const data = await res.json();
				summary = data.summary ?? null;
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
				summary = data.summary ?? null;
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
		loadCredits();
		const handler = () => loadCredits();
		window.addEventListener('giveos:ai-credits-updated', handler);
		return () => window.removeEventListener('giveos:ai-credits-updated', handler);
	});
</script>

<div class="relative {collapsed ? 'px-2 pb-2' : 'px-4 pb-2'}">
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
		<!-- Círculo de progreso -->
		<div class="relative flex size-9 shrink-0 items-center justify-center">
			<svg class="size-9 -rotate-90" viewBox="0 0 36 36" aria-hidden="true">
				<circle
					cx="18"
					cy="18"
					r={radius}
					fill="none"
					stroke="currentColor"
					stroke-width="3"
					class="text-muted-foreground/20"
				/>
				<circle
					cx="18"
					cy="18"
					r={radius}
					fill="none"
					stroke="currentColor"
					stroke-width="3"
					stroke-linecap="round"
					stroke-dasharray={circumference}
					stroke-dashoffset={dashOffset}
					class="transition-all duration-300 {strokeClass}"
				/>
			</svg>
			<span class="absolute text-[10px] font-bold text-foreground tabular-nums">
				{summary?.creditsUsed ?? 0}
			</span>
		</div>

		{#if !collapsed}
			<div class="min-w-0 flex-1 text-left">
				<div class="flex items-baseline justify-between gap-1">
					<span class="text-xs font-semibold text-foreground">Créditos IA</span>
					<span class="text-[11px] font-medium text-muted-foreground tabular-nums">
						{summary?.creditsUsed ?? 0}/{summary?.monthlyLimit ?? 1500}
					</span>
				</div>
				<p class="truncate text-[11px] text-muted-foreground tabular-nums">
					{summary?.percentUsed ?? 0}% usado este mes
				</p>
			</div>
		{/if}
	</button>

	{#if showDetails && summary}
		<div
			class="absolute bottom-full left-2 right-2 z-50 mb-2 min-w-56 rounded-xl border border-border bg-card p-3 text-xs shadow-xl space-y-1.5"
		>
			<div class="flex items-center justify-between font-semibold text-foreground">
				<span>Consumo mensual IA</span>
				<span class="tabular-nums">{summary.percentUsed}%</span>
			</div>
			<div class="space-y-0.5 text-[11px] text-muted-foreground tabular-nums">
				<div class="flex justify-between">
					<span>Asistente</span>
					<span class="font-medium text-foreground">{summary.bySource.assistant.credits} créditos</span>
				</div>
				<div class="flex justify-between">
					<span>Bot</span>
					<span class="font-medium text-foreground">{summary.bySource.bot.credits} créditos</span>
				</div>
			</div>
			<div class="border-t border-border/60 pt-2">
				<button
					type="button"
					onclick={resetCredits}
					disabled={resetting}
					class="flex w-full items-center justify-center gap-1.5 rounded-lg border border-border/80 bg-muted/40 px-2.5 py-1.5 text-[11px] font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-50 cursor-pointer"
				>
					<RotateCcw class="size-3 {resetting ? 'animate-spin' : ''}" />
					<span>{resetting ? 'Reseteando...' : 'Resetear conteo (pruebas)'}</span>
				</button>
			</div>
		</div>
	{/if}
</div>
