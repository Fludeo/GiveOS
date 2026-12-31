<script lang="ts">
	import { Badge } from '#lib/components/ui/badge';
	import { resolveDraftRefLabel } from '#lib/features/drafts/domain/draft-display';
	import type { DraftEntry } from '#lib/features/drafts/domain/draft.entity';
	import {
		OPTION_GROUP_TYPE_LABELS,
		formatDraftMoney,
		hasDraftScalarDiff,
		type DraftScalarRow
	} from './draft-entry-helpers';
	import DraftScalarRows from './draft-scalar-rows.svelte';

	let {
		entry,
		data,
		currentValues,
		scalarRows,
		currencySymbol,
		draftEntries = []
	}: {
		entry: DraftEntry;
		data: Record<string, any>;
		currentValues: Record<string, any> | null;
		scalarRows: DraftScalarRow[];
		currencySymbol: string;
		draftEntries?: DraftEntry[];
	} = $props();
</script>

<DraftScalarRows rows={scalarRows} />

{#if data.description}
	<div class="rounded-lg border border-border/60 bg-muted/20 px-2.5 py-1.5 text-[11px] text-foreground">
		{#if hasDraftScalarDiff(entry, currentValues, 'description', data.description)}
			<span class="font-semibold text-muted-foreground">Descripción:</span>
			<span class="line-through text-muted-foreground mx-1">{currentValues?.description || '—'}</span>
			<span class="text-muted-foreground mr-1">→</span>
			<span>{data.description}</span>
		{:else}
			<span class="font-semibold text-muted-foreground">Descripción:</span>
			<span class="ml-1">{data.description}</span>
		{/if}
	</div>
{/if}

{#if Array.isArray(data.components) && data.components.length > 0}
	<div class="space-y-1.5">
		<span class="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground block">
			Composición ({data.components.length})
		</span>
		<div class="space-y-1 rounded-lg border border-border/60 bg-muted/30 p-2">
			{#each data.components as comp, idx (`comp-${idx}`)}
				<div class="flex items-center justify-between gap-2 text-[11px]">
					<span class="font-medium text-foreground truncate">
						{resolveDraftRefLabel(comp.itemRef || comp.itemName || comp.name, draftEntries, 'Ítem')}
					</span>
					<span class="shrink-0 font-mono font-semibold text-primary">×{comp.quantity ?? 1}</span>
				</div>
			{/each}
		</div>
	</div>
{/if}

{#if Array.isArray(data.optionGroups) && data.optionGroups.length > 0}
	<div class="space-y-1.5">
		<span class="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground block">
			Opciones y variantes ({data.optionGroups.length})
		</span>
		<div class="space-y-1.5">
			{#each data.optionGroups as grp, gi (`grp-${gi}`)}
				<div class="rounded-lg border border-border/60 bg-muted/30 p-2 space-y-1.5">
					<div class="flex flex-wrap items-center justify-between gap-1.5">
						<div class="min-w-0">
							<span class="font-semibold text-foreground">{grp.name || 'Grupo'}</span>
							<span class="ml-1 text-[10px] text-muted-foreground">
								· {OPTION_GROUP_TYPE_LABELS[String(grp.type)] ?? grp.type}
							</span>
						</div>
						<Badge
							variant={grp.required ? 'default' : 'outline'}
							class="h-4 px-1.5 text-[9px]"
						>
							{grp.required ? 'Requerido' : 'Opcional'}
						</Badge>
					</div>

					{#if grp.type === 'text_input'}
						<p class="text-[10px] text-muted-foreground">
							{grp.placeholder ? `Ej: ${grp.placeholder}` : 'Campo de texto libre'}
							{#if typeof grp.maxLength === 'number'}
								· Máx. {grp.maxLength} car.
							{/if}
							{#if typeof grp.priceDelta === 'number' && grp.priceDelta > 0}
								· +{formatDraftMoney(grp.priceDelta, currencySymbol)}
							{/if}
						</p>
					{:else if Array.isArray(grp.options) && grp.options.length > 0}
						<div class="space-y-1 border-t border-border/40 pt-1">
							{#each grp.options as opt, oi (`opt-${oi}`)}
								<div class="flex items-start justify-between gap-2 text-[10px]">
									<div class="min-w-0">
										<span class="font-medium text-foreground">{opt.label || 'Opción'}</span>
										{#if Array.isArray(opt.stockComponents) && opt.stockComponents.length > 0}
											<span class="block text-[9px] text-muted-foreground">
												Consume: {opt.stockComponents
													.map((c: any) => `${c.quantity ?? 1}× ${resolveDraftRefLabel(c.itemRef || c.itemName || c.name, draftEntries, 'Ítem')}`)
													.join(', ')}
											</span>
										{/if}
									</div>
									<span class="shrink-0 font-mono text-muted-foreground">
										{#if grp.type === 'single_select' && grp.priceMode === 'override'}
											{formatDraftMoney(opt.price ?? 0, currencySymbol)}
										{:else if Number(opt.price) > 0}
											+{formatDraftMoney(opt.price, currencySymbol)}
										{:else}
											incluido
										{/if}
									</span>
								</div>
							{/each}
						</div>
					{/if}
				</div>
			{/each}
		</div>
	</div>
{/if}
