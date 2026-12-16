<script lang="ts">
	import type {
		FlowGraphIssue,
		FlowValidationSummary
	} from '#lib/features/ai/domain/agent-flow-validation';
	import AlertCircle from '@lucide/svelte/icons/alert-circle';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
	import X from '@lucide/svelte/icons/x';

	interface Props {
		open: boolean;
		summary: FlowValidationSummary;
		issues: FlowGraphIssue[];
		errorCount: number;
		warningCount: number;
		onFocusIssue: (issue: FlowGraphIssue) => void;
	}

	let {
		open = $bindable(),
		summary,
		issues,
		errorCount,
		warningCount,
		onFocusIssue
	}: Props = $props();
</script>

<div class="relative">
	<button
		type="button"
		onclick={() => (open = !open)}
		class="inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-semibold transition-colors cursor-pointer {errorCount > 0
			? 'border-destructive/50 bg-destructive/10 text-destructive hover:bg-destructive/15'
			: warningCount > 0
				? 'border-amber-500/50 bg-amber-500/10 text-amber-700 hover:bg-amber-500/15 dark:text-amber-300'
				: 'border-emerald-500/50 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-300'}"
		title="Ver diagnóstico de coherencia del grafo en vivo"
		aria-expanded={open}
	>
		{#if errorCount > 0}
			<AlertCircle class="size-3.5 shrink-0" />
			<span>{errorCount} {errorCount === 1 ? 'error' : 'errores'}</span>
		{:else if warningCount > 0}
			<AlertTriangle class="size-3.5 shrink-0" />
			<span>{warningCount} {warningCount === 1 ? 'aviso' : 'avisos'}</span>
		{:else}
			<CheckCircle2 class="size-3.5 shrink-0" />
			<span>Coherente</span>
		{/if}
	</button>

	{#if open}
		<div
			class="absolute left-0 mt-2 w-[340px] max-w-[calc(100vw-2.5rem)] rounded-xl border border-border bg-card/98 p-3 text-xs shadow-xl backdrop-blur-md z-30"
		>
			<div class="flex items-center justify-between gap-2 pb-2 border-b border-border/70">
				<div class="flex items-center gap-1.5 font-bold text-foreground">
					{#if errorCount > 0}
						<AlertCircle class="size-4 text-destructive" />
						<span>Coherencia del grafo</span>
					{:else if warningCount > 0}
						<AlertTriangle class="size-4 text-amber-500" />
						<span>Coherencia del grafo</span>
					{:else}
						<CheckCircle2 class="size-4 text-emerald-500" />
						<span>Grafo coherente</span>
					{/if}
				</div>
				<button
					type="button"
					onclick={() => (open = false)}
					class="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
					aria-label="Cerrar panel de coherencia"
				>
					<X class="size-3.5" />
				</button>
			</div>

			<div class="flex flex-wrap gap-1.5 py-2 text-[10px]">
				<span class="rounded-md border border-border bg-muted/40 px-2 py-0.5 font-medium text-foreground">
					{summary.enabledStatesCount} activos
				</span>
				{#if summary.disabledStatesCount > 0}
					<span class="rounded-md border border-dashed border-muted-foreground/40 bg-muted/30 px-2 py-0.5 font-medium text-muted-foreground">
						{summary.disabledStatesCount} deshabilitados
					</span>
				{/if}
				<span class="rounded-md border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 font-medium text-rose-700 dark:text-rose-300">
					{summary.endStatesCount} Fin (cierre)
				</span>
				{#if summary.externalExitsCount > 0}
					<span class="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 font-medium text-amber-700 dark:text-amber-300">
						{summary.externalExitsCount} salto(s) a flujo
					</span>
				{/if}
			</div>

			{#if issues.length === 0}
				<p class="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-[11px] text-emerald-700 dark:text-emerald-300 leading-relaxed">
					Todos los estados activos son alcanzables desde el inicio y tienen camino hacia un cierre válido. Los estados o transiciones deshabilitados quedan excluidos del prompt.
				</p>
			{:else}
				<div class="max-h-64 overflow-y-auto space-y-1.5 pr-0.5">
					{#each issues as issue, idx (`${issue.code}-${issue.stateId ?? ''}-${issue.transitionId ?? ''}-${idx}`)}
						<button
							type="button"
							onclick={() => onFocusIssue(issue)}
							class="flex w-full items-start gap-2 rounded-lg border p-2 text-left text-[11px] leading-snug transition-colors cursor-pointer {issue.severity === 'error'
								? 'border-destructive/40 bg-destructive/5 text-foreground hover:bg-destructive/10'
								: 'border-amber-500/40 bg-amber-500/5 text-foreground hover:bg-amber-500/10'}"
						>
							{#if issue.severity === 'error'}
								<AlertCircle class="size-3.5 shrink-0 text-destructive mt-0.5" />
							{:else}
								<AlertTriangle class="size-3.5 shrink-0 text-amber-500 mt-0.5" />
							{/if}
							<span class="flex-1">{issue.message}</span>
						</button>
					{/each}
				</div>
			{/if}
		</div>
	{/if}
</div>
