<script lang="ts">
	import type { DraftScalarRow } from './draft-entry-helpers';

	let { rows }: { rows: DraftScalarRow[] } = $props();
</script>

{#if rows.length > 0}
	<div class="space-y-1 rounded-lg border border-border/60 bg-muted/20 px-2.5 py-2">
		{#each rows as row (row.key)}
			<div class="flex items-start justify-between gap-2">
				<span class="text-muted-foreground shrink-0">{row.label}:</span>
				<span
					class="text-right font-medium break-words {row.highlight
						? 'font-mono font-bold text-primary'
						: row.mono
							? 'font-mono text-foreground'
							: 'text-foreground'}"
				>
					{#if row.oldValue}
						<span class="line-through font-normal text-muted-foreground mr-1">{row.oldValue}</span>
						<span class="text-muted-foreground font-normal mr-1">→</span>
					{/if}
					<span>{row.value}</span>
				</span>
			</div>
		{/each}
	</div>
{/if}
