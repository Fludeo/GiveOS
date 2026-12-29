<script lang="ts">
	import {
		STOCK_LOSS_REASON_LABELS,
		type StockLoss
	} from '#lib/features/items/domain/stock-loss.entity';
	import { formatUnit } from '#lib/features/items/domain/item.entity';
	import ReplenishmentModeBadge from '#lib/features/items/ui/replenishment-mode-badge.svelte';
	import Calendar from '@lucide/svelte/icons/calendar';
	import Clock from '@lucide/svelte/icons/clock';
	import { formatCurrency, formatDate, formatQuantity, getDaysAgo } from '../utils';
	import {
		REASON_BADGE_CLASSES,
		SOURCE_BADGE_CLASSES,
		SOURCE_LABELS,
		formatDateTimeAR,
		getLossSourceTooltip,
		hasBackdatedExpiry,
		toIsoDate
	} from './losses-helpers';

	let { losses }: { losses: StockLoss[] } = $props();
</script>

<!-- Vista Mobile (< sm): Tarjetas limpias -->
<div class="space-y-3 sm:hidden">
	{#each losses as loss (loss.id)}
		{@const isoDate = toIsoDate(loss.occurredAt)}
		{@const unitLabel = formatUnit(loss.baseUnitSnapshot)}
		{@const isAutoExpiry = loss.source === 'auto_expiry'}
		{@const isBackdatedExpiry = hasBackdatedExpiry(loss)}
		{@const expiredAtLabel = isBackdatedExpiry ? formatDateTimeAR(loss.occurredAt) : ''}
		{@const recordedAtLabel = isBackdatedExpiry ? formatDateTimeAR(loss.createdAt) : ''}
		<div class="rounded-2xl border border-border bg-card p-4 shadow-2xs space-y-2.5">
			<div class="flex items-start justify-between gap-2">
				<div class="min-w-0 space-y-1">
					<div class="flex flex-wrap items-center gap-1.5">
						<ReplenishmentModeBadge mode={loss.itemReplenishmentModeSnapshot} short={true} />
					</div>
					<p class="font-bold text-base text-foreground leading-snug">
						{loss.itemNameSnapshot}
					</p>
				</div>
				<div class="text-right shrink-0">
					<p class="font-mono text-sm font-black text-destructive">
						-{formatCurrency(loss.totalLossCost)}
					</p>
					<p class="font-mono text-[11px] font-semibold text-muted-foreground">
						-{formatQuantity(loss.quantity)} {unitLabel}
					</p>
				</div>
			</div>

			<div class="flex flex-wrap items-center gap-1.5">
				<span
					class="inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold {REASON_BADGE_CLASSES[loss.reason]}"
				>
					{STOCK_LOSS_REASON_LABELS[loss.reason]}
				</span>
				<span
					class="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium {SOURCE_BADGE_CLASSES[loss.source]}"
					title={getLossSourceTooltip(loss, isBackdatedExpiry, expiredAtLabel, recordedAtLabel)}
				>
					{#if isAutoExpiry}
						<Clock class="size-2.5 shrink-0" />
					{/if}
					<span>{SOURCE_LABELS[loss.source]}</span>
				</span>
			</div>

			{#if loss.notes}
				<p class="text-xs text-muted-foreground leading-relaxed border-t border-border/50 pt-2">
					{loss.notes}
				</p>
			{/if}

			<div class="space-y-1 border-t border-border/40 pt-2">
				<div class="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
					<span class="inline-flex items-center gap-1 font-mono">
						<Calendar class="size-3 shrink-0" />
						{formatDate(isoDate)}
					</span>
					<span>{getDaysAgo(isoDate)}</span>
				</div>
				{#if isBackdatedExpiry}
					<p
						class="inline-flex items-center gap-1 text-[10px] font-medium text-amber-700 dark:text-amber-400"
						title={`Registrado automáticamente el ${recordedAtLabel}`}
					>
						<Clock class="size-2.5 shrink-0" />
						<span>Venció el {expiredAtLabel}</span>
					</p>
				{/if}
			</div>
		</div>
	{/each}
</div>

<!-- Vista Desktop (sm+): Tabla -->
<div class="hidden sm:block overflow-x-auto rounded-xl border border-border">
	<table class="w-full text-left text-sm">
		<thead class="border-b border-border bg-muted/50 text-xs uppercase tracking-wider text-muted-foreground">
			<tr>
				<th class="py-3.5 pr-4 pl-5 font-semibold whitespace-nowrap">Fecha</th>
				<th class="px-4 py-3.5 font-semibold whitespace-nowrap">Ítem</th>
				<th class="px-4 py-3.5 font-semibold whitespace-nowrap">Cantidad</th>
				<th class="px-4 py-3.5 font-semibold whitespace-nowrap">Motivo</th>
				<th class="px-4 py-3.5 font-semibold whitespace-nowrap">Origen</th>
				<th class="px-4 py-3.5 font-semibold">Notas</th>
				<th class="py-3.5 pr-5 pl-4 text-right font-semibold whitespace-nowrap">Pérdida ($)</th>
			</tr>
		</thead>
		<tbody class="divide-y divide-border/60">
			{#each losses as loss (loss.id)}
				{@const isoDate = toIsoDate(loss.occurredAt)}
				{@const unitLabel = formatUnit(loss.baseUnitSnapshot)}
				{@const isAutoExpiry = loss.source === 'auto_expiry'}
				{@const isBackdatedExpiry = hasBackdatedExpiry(loss)}
				{@const expiredAtLabel = isBackdatedExpiry ? formatDateTimeAR(loss.occurredAt) : ''}
				{@const recordedAtLabel = isBackdatedExpiry ? formatDateTimeAR(loss.createdAt) : ''}
				<tr class="transition-colors hover:bg-muted/20">
					<td class="py-3.5 pr-4 pl-5 align-middle whitespace-nowrap">
						<p class="font-mono text-xs font-medium text-foreground">
							{formatDate(isoDate)}
						</p>
						<p class="text-[11px] text-muted-foreground">
							{getDaysAgo(isoDate)}
						</p>
						{#if isBackdatedExpiry}
							<p
								class="mt-0.5 inline-flex items-center gap-1 text-[10px] font-medium text-amber-700 dark:text-amber-400"
								title={`Detectado y registrado el ${recordedAtLabel}`}
							>
								<Clock class="size-2.5 shrink-0" />
								<span>Venció el {expiredAtLabel}</span>
							</p>
						{/if}
					</td>

					<td class="px-4 py-3.5 align-middle">
						<div class="flex flex-wrap items-center gap-2">
							<span class="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] font-semibold text-muted-foreground">
								{loss.itemCodeSnapshot}
							</span>
							<span class="font-medium text-foreground">
								{loss.itemNameSnapshot}
							</span>
							<ReplenishmentModeBadge mode={loss.itemReplenishmentModeSnapshot} short={true} />
						</div>
					</td>

					<td class="px-4 py-3.5 align-middle whitespace-nowrap">
						<span class="font-mono text-xs font-bold text-foreground">
							-{formatQuantity(loss.quantity)} {unitLabel}
						</span>
					</td>

					<td class="px-4 py-3.5 align-middle whitespace-nowrap">
						<span
							class="inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold {REASON_BADGE_CLASSES[loss.reason]}"
						>
							{STOCK_LOSS_REASON_LABELS[loss.reason]}
						</span>
					</td>

					<td class="px-4 py-3.5 align-middle whitespace-nowrap">
						<span
							class="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium {SOURCE_BADGE_CLASSES[loss.source]}"
							title={getLossSourceTooltip(loss, isBackdatedExpiry, expiredAtLabel, recordedAtLabel)}
						>
							{#if isAutoExpiry}
								<Clock class="size-3 shrink-0" />
							{/if}
							<span>{SOURCE_LABELS[loss.source]}</span>
						</span>
					</td>

					<td class="px-4 py-3.5 align-middle max-w-xs">
						{#if loss.notes}
							<p class="text-xs text-muted-foreground line-clamp-2" title={loss.notes}>
								{loss.notes}
							</p>
						{:else}
							<span class="text-xs text-muted-foreground/50">—</span>
						{/if}
					</td>

					<td class="py-3.5 pr-5 pl-4 text-right align-middle whitespace-nowrap">
						<p class="font-mono text-sm font-bold text-destructive">
							-{formatCurrency(loss.totalLossCost)}
						</p>
						{#if loss.unitCost > 0}
							<p class="font-mono text-[10px] text-muted-foreground">
								{formatCurrency(loss.unitCost)}/{unitLabel}
							</p>
						{/if}
					</td>
				</tr>
			{/each}
		</tbody>
	</table>
</div>
