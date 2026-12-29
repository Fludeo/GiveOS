<script lang="ts">
	import { Badge } from '#lib/components/ui/badge';
	import GitBranch from '@lucide/svelte/icons/git-branch';
	import Bot from '@lucide/svelte/icons/bot';
	import MessageSquareText from '@lucide/svelte/icons/message-square-text';
	import Zap from '@lucide/svelte/icons/zap';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';

	let { data }: { data: Record<string, any> } = $props();

	const flowStates = $derived<any[]>(Array.isArray(data.states) ? data.states : []);
	const totalTransitions = $derived(
		flowStates.reduce(
			(acc: number, s: any) => acc + (Array.isArray(s?.transitions) ? s.transitions.length : 0),
			0
		)
	);

	function getFlowStateName(states: any[], targetId: string): string {
		const found = states.find((s) => s?.id === targetId);
		return found?.name || targetId;
	}
</script>

{#if data.description}
	<p class="text-[11px] text-muted-foreground line-clamp-2">{data.description}</p>
{/if}
<div class="flex items-center gap-1.5 text-[10px] text-muted-foreground">
	<GitBranch class="size-3 text-primary shrink-0" />
	<span>
		{flowStates.length} {flowStates.length === 1 ? 'estado' : 'estados'} · {totalTransitions}
		{totalTransitions === 1 ? 'transición' : 'transiciones'}
	</span>
</div>
<div class="space-y-1.5">
	{#each flowStates as st (st.id)}
		<div class="rounded-lg border border-border/50 bg-muted/35 px-2.5 py-1.5 space-y-1">
			<div class="flex items-center justify-between gap-1.5">
				<div class="flex items-center gap-1 min-w-0">
					{#if st.mode === 'static'}
						<MessageSquareText class="size-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
					{:else}
						<Bot class="size-3 text-primary shrink-0" />
					{/if}
					<span class="font-medium text-[11px] text-foreground truncate">
						{st.name || st.id}
					</span>
				</div>
				<div class="flex items-center gap-1 shrink-0">
					{#if st.mode === 'static'}
						<Badge variant="outline" class="text-[9px] px-1.5 py-0 h-4 border-emerald-500/40 text-emerald-700 dark:text-emerald-300">
							Estático
						</Badge>
					{/if}
					{#if st.id === data.initialStateId}
						<Badge variant="secondary" class="text-[9px] px-1.5 py-0 h-4">Inicio</Badge>
					{/if}
				</div>
			</div>
			{#if st.mode === 'static' && st.staticMessage}
				<p class="text-[10px] text-muted-foreground line-clamp-2 leading-snug italic">
					"{st.staticMessage}"
				</p>
			{:else if st.objective}
				<p class="text-[10px] text-muted-foreground line-clamp-2 leading-snug">
					{st.objective}
				</p>
			{/if}
			{#if Array.isArray(st.transitions) && st.transitions.length > 0}
				<div class="space-y-0.5 pt-0.5">
					{#each st.transitions as tr (tr.id ?? `${st.id}-${tr.targetId}-${tr.when}`)}
						<div class="flex items-start gap-1 text-[10px] text-muted-foreground">
							{#if tr.mode === 'deterministic'}
								<Zap class="size-2.5 mt-0.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
							{:else}
								<ArrowRight class="size-2.5 mt-0.5 shrink-0 text-primary" />
							{/if}
							<span class="min-w-0 leading-snug">
								<span class="font-medium text-foreground">
									{tr.targetType === 'flow'
										? `Flujo: ${tr.targetId}`
										: getFlowStateName(flowStates, tr.targetId)}
								</span>
								{#if tr.mode === 'deterministic' && Array.isArray(tr.patterns) && tr.patterns.length > 0}
									<span class="text-emerald-700 dark:text-emerald-300">
										[{tr.patterns.join(', ')}]
									</span>
								{:else if tr.when}
									<span> — {tr.when}</span>
								{/if}
							</span>
						</div>
					{/each}
				</div>
			{/if}
		</div>
	{/each}
</div>
