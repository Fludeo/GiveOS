<script lang="ts">
	import type { AgentFlowState } from '#lib/features/ai/domain/agent-flow.entity';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import CalendarClock from '@lucide/svelte/icons/calendar-clock';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Clock from '@lucide/svelte/icons/clock';
	import Hand from '@lucide/svelte/icons/hand';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';

	interface Props {
		flowState: AgentFlowState;
	}

	let { flowState }: Props = $props();
</script>

<details class="group rounded-xl border border-border bg-muted/15 p-3">
	<summary class="flex items-center justify-between gap-2 cursor-pointer list-none select-none [&::-webkit-details-marker]:hidden">
		<div class="flex items-center gap-1.5">
			<RefreshCw class="size-3.5 text-primary" />
			<span class="font-semibold text-foreground">Reinicio al principio</span>
		</div>
		<ChevronDown class="size-3.5 text-muted-foreground transition-transform group-open:rotate-180" />
	</summary>

	<div class="pt-2.5 space-y-2.5">
		<div class="inline-flex w-full rounded-lg border border-border bg-background p-0.5 gap-0.5">
			<button
				type="button"
				onclick={() => {
					flowState.endResetMode = 'timeout';
					if (!flowState.endResetMinutes || flowState.endResetMinutes < 1) {
						flowState.endResetMinutes = 60;
					}
				}}
				class="flex-1 inline-flex items-center justify-center gap-1 rounded-md py-1 text-[11px] font-semibold transition-colors cursor-pointer {flowState.endResetMode !== 'manual' && flowState.endResetMode !== 'next_day'
					? 'bg-primary text-primary-foreground'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				<Clock class="size-3" />
				<span>Inactividad</span>
			</button>
			<button
				type="button"
				onclick={() => {
					flowState.endResetMode = 'next_day';
					flowState.endResetMinutes = undefined;
				}}
				class="flex-1 inline-flex items-center justify-center gap-1 rounded-md py-1 text-[11px] font-semibold transition-colors cursor-pointer {flowState.endResetMode === 'next_day'
					? 'bg-primary text-primary-foreground'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				<CalendarClock class="size-3" />
				<span>Otro día</span>
			</button>
			<button
				type="button"
				onclick={() => {
					flowState.endResetMode = 'manual';
					flowState.endResetMinutes = undefined;
				}}
				class="flex-1 inline-flex items-center justify-center gap-1 rounded-md py-1 text-[11px] font-semibold transition-colors cursor-pointer {flowState.endResetMode === 'manual'
					? 'bg-primary text-primary-foreground'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				<Hand class="size-3" />
				<span>Manual</span>
			</button>
		</div>

		{#if flowState.endResetMode === 'next_day'}
			<p class="text-[10px] text-muted-foreground leading-snug">
				Se reinicia automáticamente al estado inicial cuando cambia el día (después de las 00:00).
			</p>
		{:else if flowState.endResetMode !== 'manual'}
			<div class="space-y-1.5">
				<Label for="inspector-end-reset-mins" class="text-[11px] text-muted-foreground">
					Minutos de inactividad para reiniciar al inicio:
				</Label>
				<div class="flex items-center gap-2">
					<Input
						id="inspector-end-reset-mins"
						type="number"
						min="1"
						step="1"
						value={String(flowState.endResetMode === 'timeout' ? (flowState.endResetMinutes ?? 60) : 1440)}
						oninput={(e) => {
							const v = Number(e.currentTarget.value);
							flowState.endResetMode = 'timeout';
							flowState.endResetMinutes = Number.isFinite(v) && v >= 1 ? Math.round(v) : 0;
						}}
						class="h-8 w-24 text-xs font-mono"
					/>
					<span class="text-[11px] text-muted-foreground">min</span>
				</div>
				<div class="flex flex-wrap gap-1">
					{#each [
						{ label: '15m', mins: 15 },
						{ label: '30m', mins: 30 },
						{ label: '1h', mins: 60 },
						{ label: '4h', mins: 240 },
						{ label: '24h', mins: 1440 }
					] as preset (preset.mins)}
						<button
							type="button"
							onclick={() => {
								flowState.endResetMode = 'timeout';
								flowState.endResetMinutes = preset.mins;
							}}
							class="rounded border px-1.5 py-0.5 text-[10px] font-medium transition-colors cursor-pointer {(flowState.endResetMode === 'timeout' ? flowState.endResetMinutes : 1440) === preset.mins
								? 'border-primary bg-primary/15 text-primary font-semibold'
								: 'border-border bg-background text-muted-foreground hover:text-foreground'}"
						>
							{preset.label}
						</button>
					{/each}
				</div>
			</div>
		{:else}
			<p class="text-[10px] text-muted-foreground leading-snug">
				Permanece en este estado hasta que reinicies la conversación manualmente desde el chat.
			</p>
		{/if}
	</div>
</details>
