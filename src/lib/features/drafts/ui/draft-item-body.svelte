<script lang="ts">
	import { Badge } from '#lib/components/ui/badge';
	import {
		formatDraftScalarValue,
		resolveDraftRefLabel
	} from '#lib/features/drafts/domain/draft-display';
	import type { DraftEntry } from '#lib/features/drafts/domain/draft.entity';
	import type { DraftScalarRow } from './draft-entry-helpers';
	import DraftScalarRows from './draft-scalar-rows.svelte';

	let {
		data,
		scalarRows,
		currencySymbol,
		draftEntries = []
	}: {
		data: Record<string, any>;
		scalarRows: DraftScalarRow[];
		currencySymbol: string;
		draftEntries?: DraftEntry[];
	} = $props();
</script>

{#if data.replenishmentMode || data.baseUnit || data.shelfLifePolicy || data.isPhantom}
	<div class="flex flex-wrap items-center gap-1">
		{#if data.replenishmentMode}
			<Badge variant="secondary" class="h-4.5 px-1.5 text-[10px]">
				{formatDraftScalarValue('replenishmentMode', data.replenishmentMode, currencySymbol)}
			</Badge>
		{/if}
		{#if data.baseUnit}
			<Badge variant="outline" class="h-4.5 px-1.5 text-[10px] font-mono">
				{formatDraftScalarValue('baseUnit', data.baseUnit, currencySymbol)}
			</Badge>
		{/if}
		{#if data.shelfLifePolicy}
			<Badge variant="outline" class="h-4.5 px-1.5 text-[10px]">
				{formatDraftScalarValue('shelfLifePolicy', data.shelfLifePolicy, currencySymbol, data)}
			</Badge>
		{/if}
		{#if data.isPhantom}
			<Badge variant="outline" class="h-4.5 px-1.5 text-[10px]">
				Al vuelo
			</Badge>
		{/if}
	</div>
{/if}

<DraftScalarRows rows={scalarRows} />

{#if Array.isArray(data.ingredients) && data.ingredients.length > 0}
	<div class="space-y-1.5">
		<span class="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground block">
			Ingredientes ({data.ingredients.length})
		</span>
		<div class="space-y-1 rounded-lg border border-border/60 bg-muted/30 p-2">
			{#each data.ingredients as ing, idx (`ing-${idx}`)}
				<div class="flex items-center justify-between gap-2 text-[11px]">
					<span class="truncate text-foreground font-medium">
						{resolveDraftRefLabel(
							ing.componentRef || ing.itemName || ing.name || ing.itemId,
							draftEntries,
							'Insumo'
						)}
					</span>
					<span class="shrink-0 font-mono text-muted-foreground">
						{ing.quantity ?? ''} {ing.unit ?? ''}
					</span>
				</div>
			{/each}
		</div>
	</div>
{/if}

{#if data.notes}
	<div class="rounded-lg border border-border/60 bg-muted/20 px-2.5 py-1.5 text-[11px] text-foreground">
		<span class="font-semibold text-muted-foreground">Notas:</span>
		<span class="ml-1 whitespace-pre-wrap">{data.notes}</span>
	</div>
{/if}
