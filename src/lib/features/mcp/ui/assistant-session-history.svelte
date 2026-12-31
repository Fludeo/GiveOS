<script lang="ts">
	import { fade, fly } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';
	import { HoldConfirmButton } from '#lib/components/ui/hold-confirm-button';
	import Trash2 from '@lucide/svelte/icons/trash-2';

	export interface AssistantSessionSummary {
		id: string;
		title: string;
		messagesCount: number;
		updatedAt: string;
	}

	let {
		open,
		loading,
		sessions,
		activeSessionId,
		onOpenSession,
		onDeleteSession
	}: {
		open: boolean;
		loading: boolean;
		sessions: AssistantSessionSummary[];
		activeSessionId: string | null;
		onOpenSession: (sessionId: string) => void;
		onDeleteSession: (sessionId: string) => void;
	} = $props();
</script>

{#if open}
	<div
		in:fly={{ y: -8, duration: 160, easing: cubicOut }}
		out:fade={{ duration: 120, easing: cubicOut }}
		class="absolute top-13 right-4 sm:right-6 z-20 w-72 max-h-80 overflow-y-auto rounded-2xl border border-border bg-popover p-2 shadow-xl space-y-1"
	>
		<p class="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
			Conversaciones recientes
		</p>
		{#if loading}
			<p class="px-2.5 py-3 text-xs text-muted-foreground">Cargando...</p>
		{:else if sessions.length === 0}
			<p class="px-2.5 py-3 text-xs text-muted-foreground">Sin conversaciones guardadas.</p>
		{:else}
			{#each sessions as sess (sess.id)}
				<div
					class="group flex items-center justify-between gap-1 rounded-xl px-2.5 py-2 text-xs transition {activeSessionId ===
					sess.id
						? 'bg-primary/12 text-primary font-semibold'
						: 'hover:bg-muted/70'}"
				>
					<button
						type="button"
						onclick={() => onOpenSession(sess.id)}
						class="flex-1 truncate text-left cursor-pointer"
						title={sess.title}
					>
						{sess.title}
					</button>
					<HoldConfirmButton
						size="icon"
						variant="subtle"
						durationMs={1000}
						stopPropagation
						class="size-7 shrink-0 sm:opacity-0 sm:group-hover:opacity-100 data-[holding=true]:opacity-100"
						title="Mantené presionado para eliminar conversación"
						aria-label="Eliminar conversación"
						onConfirm={() => onDeleteSession(sess.id)}
					>
						<Trash2 class="size-3.5" />
					</HoldConfirmButton>
				</div>
			{/each}
		{/if}
	</div>
{/if}
