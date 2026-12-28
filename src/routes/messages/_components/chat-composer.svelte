<script lang="ts">
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import Loader2 from '@lucide/svelte/icons/loader-2';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import Send from '@lucide/svelte/icons/send';
	import type { ChatFlowManualTransition } from '#lib/features/messaging/domain/chat.entity';

	let {
		activeManualTransitions,
		isAdvancingFlow,
		replyText = $bindable(''),
		isSending,
		onTriggerManualTransition,
		onSendMessage
	}: {
		activeManualTransitions: ChatFlowManualTransition[];
		isAdvancingFlow: string | null;
		replyText: string;
		isSending: boolean;
		onTriggerManualTransition: (tr: ChatFlowManualTransition) => void;
		onSendMessage: (e: Event) => void;
	} = $props();
</script>

<!-- Barra Inferior de Composición y Respuestas Rápidas (shrink-0) -->
<div class="p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:pb-3 border-t border-border bg-background space-y-2 shrink-0">
	{#if activeManualTransitions.length > 0}
		<div class="flex flex-wrap items-center gap-1.5 rounded-lg border border-violet-500/25 bg-violet-500/5 px-2.5 py-1.5">
			<span class="text-[10px] font-semibold text-violet-700 dark:text-violet-300 shrink-0">
				Avanzar flujo:
			</span>
			{#each activeManualTransitions as tr (tr.id)}
				{@const hasCommitDraft = (tr.actions ?? []).some((a) => a.type === 'commit_draft')}
				{@const hasDiscardDraft = (tr.actions ?? []).some((a) => a.type === 'discard_draft')}
				<button
					type="button"
					disabled={isAdvancingFlow !== null}
					onclick={() => onTriggerManualTransition(tr)}
					title={`Avanzar a "${tr.targetName}"`}
					class="inline-flex h-8 sm:h-6 items-center gap-1 rounded-full border px-3 sm:px-2.5 text-xs sm:text-[11px] font-semibold text-white transition-colors cursor-pointer disabled:opacity-50 {hasCommitDraft
						? 'border-emerald-500/40 bg-emerald-600 hover:bg-emerald-700'
						: hasDiscardDraft
							? 'border-destructive/40 bg-destructive hover:bg-destructive/90'
							: 'border-violet-500/40 bg-violet-600 hover:bg-violet-700'}"
				>
					{#if isAdvancingFlow === tr.id}
						<Loader2 class="size-3 animate-spin" />
					{:else}
						<ArrowRight class="size-3" />
					{/if}
					<span>{tr.label}</span>
				</button>
			{/each}
		</div>
	{/if}

	<!-- Input de Texto y Botón Enviar -->
	<form onsubmit={onSendMessage} class="flex items-center gap-2">
		<Input
			placeholder="Escribe un mensaje..."
			bind:value={replyText}
			enterkeyhint="send"
			class="h-11 sm:h-9 text-base sm:text-sm"
			disabled={isSending}
		/>
		<Button
			type="submit"
			size="sm"
			class="h-11 sm:h-9 px-4 bg-tertiary hover:bg-tertiary/90 text-tertiary-foreground font-semibold gap-1.5 shrink-0 cursor-pointer"
			disabled={!replyText.trim() || isSending}
			aria-label="Enviar mensaje"
		>
			{#if isSending}
				<RefreshCw class="size-4 sm:size-3.5 animate-spin" />
			{:else}
				<Send class="size-4 sm:size-3.5" />
				<span class="hidden sm:inline">Enviar</span>
			{/if}
		</Button>
	</form>
</div>
