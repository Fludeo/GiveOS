<script lang="ts">
	import type { ShelfLifePolicy } from '#lib/features/items/domain/item.entity';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import Clock from '@lucide/svelte/icons/clock';
	import Timer from '@lucide/svelte/icons/timer';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import CalendarClock from '@lucide/svelte/icons/calendar-clock';
	import InfinityIcon from '@lucide/svelte/icons/infinity';

	interface Props {
		policy?: ShelfLifePolicy | string | null;
		value?: number | null;
		onPolicyChange: (policy: ShelfLifePolicy) => void;
		onValueChange: (value: number | null) => void;
		policyError?: string[] | string;
		valueError?: string[] | string;
		idPrefix?: string;
	}

	let {
		policy = 'none',
		value = null,
		onPolicyChange,
		onValueChange,
		policyError,
		valueError,
		idPrefix = 'shelf-life'
	}: Props = $props();

	interface PolicyOption {
		id: ShelfLifePolicy;
		label: string;
		shortLabel: string;
		description: string;
		defaultValue?: number;
	}

	const OPTIONS: PolicyOption[] = [
		{
			id: 'none',
			label: 'Sin vencimiento automático',
			shortLabel: 'Sin vencimiento',
			description:
				'Conservación estándar. El stock producido permanece disponible hasta consumirse o descartarse manualmente.'
		},
		{
			id: 'immediate',
			label: 'Uso inmediato (al momento, sin stock)',
			shortLabel: 'Uso inmediato',
			description:
				'Para preparados al instante (ej. merengue italiano, crema batida al servir). No guarda stock físico y explota sus ingredientes en cada pedido.'
		},
		{
			id: 'hours',
			label: 'Por horas',
			shortLabel: 'Por horas',
			description:
				'Cada tanda producida vence automáticamente tras las horas indicadas (ej. crema chantilly fresca: 6 hs). Ideal para preparaciones ultraperecederas.',
			defaultValue: 6
		},
		{
			id: 'end_of_day',
			label: 'Fin del día',
			shortLabel: 'Fin del día',
			description:
				'Las tandas producidas son válidas durante la jornada y vencen automáticamente al cierre del día (23:59).'
		},
		{
			id: 'days',
			label: 'Por días',
			shortLabel: 'Por días',
			description:
				'Cada tanda producida vence automáticamente al cumplirse los días indicados (ej. bizcochuelos o rellenos refrigerados: 3 días).',
			defaultValue: 3
		}
	];

	const HOURS_PRESETS = [4, 6, 12, 24];
	const DAYS_PRESETS = [1, 2, 3, 5, 7];

	const normalizedPolicy = $derived<ShelfLifePolicy>(
		policy === 'immediate' ||
			policy === 'hours' ||
			policy === 'end_of_day' ||
			policy === 'days' ||
			policy === 'none'
			? policy
			: 'none'
	);

	const selectedOption = $derived(OPTIONS.find((o) => o.id === normalizedPolicy) ?? OPTIONS[0]);
	const needsNumericValue = $derived(normalizedPolicy === 'hours' || normalizedPolicy === 'days');

	function selectPolicy(next: ShelfLifePolicy) {
		onPolicyChange(next);
		if (next === 'hours') {
			if (!value || Number(value) <= 0) {
				onValueChange(6);
			}
		} else if (next === 'days') {
			if (!value || Number(value) <= 0) {
				onValueChange(3);
			}
		} else {
			onValueChange(null);
		}
	}

	function handleNumericInput(event: Event) {
		const raw = (event.currentTarget as HTMLInputElement).value.trim();
		if (raw === '') {
			onValueChange(null);
			return;
		}
		const parsed = Number(raw);
		onValueChange(Number.isFinite(parsed) ? parsed : null);
	}
</script>

<div class="rounded-xl border border-secondary/25 bg-secondary/5 p-3.5 space-y-3">
	<input type="hidden" name="shelfLifePolicy" value={normalizedPolicy} />
	{#if !needsNumericValue}
		<input type="hidden" name="shelfLifeValue" value="" />
	{/if}

	<div class="space-y-0.5">
		<Label class="flex items-center gap-1.5 text-xs font-bold text-foreground">
			<Timer class="size-3.5 text-secondary shrink-0" />
			<span>Vida útil / Conservación</span>
		</Label>
		<p class="text-[11px] text-muted-foreground">
			Define cuánto tiempo se conserva cada tanda producida y si acumula stock físico.
		</p>
	</div>

	<div class="grid grid-cols-2 sm:grid-cols-3 gap-1.5" role="radiogroup" aria-label="Política de vida útil">
		{#each OPTIONS as opt (opt.id)}
			{@const isSelected = normalizedPolicy === opt.id}
			<button
				type="button"
				role="radio"
				aria-checked={isSelected}
				onclick={() => selectPolicy(opt.id)}
				class="flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-left text-xs font-semibold transition-all cursor-pointer {isSelected
					? 'border-secondary bg-secondary/15 text-foreground ring-1 ring-secondary/35 shadow-2xs'
					: 'border-border bg-card text-muted-foreground hover:bg-muted/40 hover:text-foreground'} {opt.id ===
				'none'
					? 'col-span-2 sm:col-span-1'
					: ''}"
			>
				{#if opt.id === 'immediate'}
					<Sparkles class="size-3.5 shrink-0 {isSelected ? 'text-secondary' : 'text-muted-foreground'}" />
				{:else if opt.id === 'hours'}
					<Clock class="size-3.5 shrink-0 {isSelected ? 'text-amber-600 dark:text-amber-400' : 'text-muted-foreground'}" />
				{:else if opt.id === 'end_of_day'}
					<Timer class="size-3.5 shrink-0 {isSelected ? 'text-amber-600 dark:text-amber-400' : 'text-muted-foreground'}" />
				{:else if opt.id === 'days'}
					<CalendarClock class="size-3.5 shrink-0 {isSelected ? 'text-primary' : 'text-muted-foreground'}" />
				{:else}
					<InfinityIcon class="size-3.5 shrink-0 {isSelected ? 'text-secondary' : 'text-muted-foreground'}" />
				{/if}
				<span class="truncate">{opt.shortLabel}</span>
			</button>
		{/each}
	</div>

	{#if needsNumericValue}
		{@const presets = normalizedPolicy === 'hours' ? HOURS_PRESETS : DAYS_PRESETS}
		{@const unitLabel = normalizedPolicy === 'hours' ? 'horas' : 'días'}
		{@const unitShort = normalizedPolicy === 'hours' ? 'hs' : 'd'}
		<div class="flex flex-wrap items-center gap-2 rounded-lg border border-border/80 bg-card p-2.5">
			<Label for="{idPrefix}-value" class="text-xs font-semibold text-foreground shrink-0">
				Duración ({unitLabel}):
			</Label>
			<div class="flex items-center gap-1.5">
				<Input
					id="{idPrefix}-value"
					name="shelfLifeValue"
					type="number"
					min="1"
					step="1"
					value={value ?? ''}
					oninput={handleNumericInput}
					class="h-8 w-20 font-mono text-sm text-center"
					required
				/>
				<span class="text-xs text-muted-foreground font-medium">{unitLabel}</span>
			</div>

			<div class="flex items-center gap-1 ml-auto">
				{#each presets as preset (preset)}
					<button
						type="button"
						onclick={() => onValueChange(preset)}
						class="rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold transition-colors cursor-pointer {Number(
							value
						) === preset
							? 'border-secondary bg-secondary text-secondary-foreground'
							: 'border-border bg-muted/40 text-muted-foreground hover:text-foreground'}"
					>
						{preset}{unitShort}
					</button>
				{/each}
			</div>
		</div>
	{/if}

	<p class="text-[11px] text-muted-foreground leading-relaxed bg-background/60 rounded-lg border border-border/50 px-2.5 py-2">
		<strong class="text-foreground">{selectedOption.label}:</strong>
		{selectedOption.description}
	</p>

	{#if policyError}
		<p class="text-xs text-destructive">
			{Array.isArray(policyError) ? policyError.join(', ') : policyError}
		</p>
	{/if}
	{#if valueError}
		<p class="text-xs text-destructive">
			{Array.isArray(valueError) ? valueError.join(', ') : valueError}
		</p>
	{/if}
</div>
