<script lang="ts">
	import { renderSimpleMarkdown } from '#lib/utils/simple-markdown';
	import Check from '@lucide/svelte/icons/check';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import ChevronUp from '@lucide/svelte/icons/chevron-up';
	import Copy from '@lucide/svelte/icons/copy';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import Wrench from '@lucide/svelte/icons/wrench';

	export interface AssistantChatMessage {
		id: string;
		role: 'user' | 'assistant';
		text: string;
		createdAt?: string;
		durationMs?: number;
		toolsExecuted?: Array<{ name: string; args: Record<string, any>; result: any }>;
		showTools?: boolean;
	}

	export interface AssistantQuickSuggestion {
		label: string;
		prompt: string;
	}

	let {
		variant = 'page',
		messages,
		isThinking,
		thinkingLabel = 'Pensando...',
		emptyTitle,
		emptySubtitle,
		suggestions = [],
		showCopyButton = false,
		showDevTools = false,
		scrollContainer = $bindable<HTMLDivElement | null>(null),
		onSelectSuggestion,
		onCopyMessage
	}: {
		variant?: 'page' | 'drawer';
		messages: AssistantChatMessage[];
		isThinking: boolean;
		thinkingLabel?: string;
		emptyTitle: string;
		emptySubtitle: string;
		suggestions?: readonly AssistantQuickSuggestion[];
		showCopyButton?: boolean;
		showDevTools?: boolean;
		scrollContainer: HTMLDivElement | null;
		onSelectSuggestion: (prompt: string) => void;
		onCopyMessage?: (msg: AssistantChatMessage) => void;
	} = $props();

	let copiedMsgId = $state<string | null>(null);

	function formatTime(iso?: string): string {
		if (!iso) return '';
		try {
			return new Date(iso).toLocaleTimeString('es-AR', {
				hour: '2-digit',
				minute: '2-digit'
			});
		} catch {
			return '';
		}
	}

	async function handleCopy(msg: AssistantChatMessage) {
		if (onCopyMessage) {
			onCopyMessage(msg);
		} else if (typeof navigator !== 'undefined' && navigator.clipboard) {
			await navigator.clipboard.writeText(msg.text);
		}
		copiedMsgId = msg.id;
		setTimeout(() => {
			if (copiedMsgId === msg.id) copiedMsgId = null;
		}, 1800);
	}
</script>

<div
	bind:this={scrollContainer}
	class={variant === 'drawer'
		? `flex-1 overflow-y-auto ${messages.length > 0 ? 'assistant-fade-top' : ''}`
		: 'flex-1 min-h-0 space-y-3.5 overflow-y-auto p-3.5 sm:p-4'}
>
	<div
		class={variant === 'drawer'
			? 'mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 sm:px-6 pt-14 pb-6'
			: 'flex min-h-full flex-col space-y-3.5'}
	>
		{#if messages.length === 0 && !isThinking}
			<div
				class={variant === 'drawer'
					? 'flex flex-col items-center justify-center py-12 sm:py-20 text-center space-y-5'
					: 'flex flex-1 flex-col items-center justify-center py-6 text-center space-y-5'}
			>
				<div class="space-y-2 max-w-sm">
					<div
						class="mx-auto flex size-12 items-center justify-center rounded-2xl {variant === 'drawer'
							? 'bg-primary/10 text-primary'
							: 'bg-secondary/15 text-secondary'}"
					>
						<Sparkles class="size-6" />
					</div>
					<h3
						class={variant === 'drawer'
							? 'text-lg font-semibold tracking-tight text-foreground'
							: 'text-base font-bold text-foreground'}
					>
						{emptyTitle}
					</h3>
					<p class="text-xs text-muted-foreground leading-relaxed">
						{emptySubtitle}
					</p>
				</div>

				{#if suggestions.length > 0}
					{#if variant === 'drawer'}
						<div class="flex flex-wrap justify-center gap-2 pt-2">
							{#each suggestions as item (item.label)}
								<button
									type="button"
									onclick={() => onSelectSuggestion(item.prompt)}
									class="rounded-full border border-border bg-card px-3.5 py-2 text-xs font-medium text-foreground shadow-2xs transition hover:border-primary/50 hover:bg-muted/40 cursor-pointer"
								>
									{item.label}
								</button>
							{/each}
						</div>
					{:else}
						<div class="grid w-full max-w-md grid-cols-1 gap-2 sm:grid-cols-2">
							{#each suggestions as item (item.label)}
								<button
									type="button"
									onclick={() => onSelectSuggestion(item.prompt)}
									class="rounded-xl border border-border bg-muted/30 px-3.5 py-3 text-left text-xs font-medium text-foreground transition hover:border-primary/40 hover:bg-primary/5 active:scale-[0.99] cursor-pointer"
								>
									{item.label}
								</button>
							{/each}
						</div>
					{/if}
				{/if}
			</div>
		{:else}
			{#each messages as msg (msg.id)}
				{#if variant === 'drawer'}
					{#if msg.role === 'user'}
						<div class="flex flex-col items-end">
							<div class="max-w-[85%] rounded-2xl bg-muted/70 px-4 py-2.5 text-sm leading-relaxed text-foreground">
								<p class="whitespace-pre-wrap">{msg.text}</p>
							</div>
							{#if msg.createdAt}
								<span class="mt-1 px-1 text-[11px] text-muted-foreground tabular-nums">
									{formatTime(msg.createdAt)}
								</span>
							{/if}
						</div>
					{:else}
						<div class="flex flex-col items-start gap-2">
							<div class="prose prose-sm dark:prose-invert max-w-none leading-relaxed text-foreground">
								{@html renderSimpleMarkdown(msg.text)}
							</div>
							{#if showCopyButton}
								<button
									type="button"
									onclick={() => handleCopy(msg)}
									class="inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground transition-colors cursor-pointer"
									title="Copiar respuesta"
									aria-label="Copiar respuesta"
								>
									{#if copiedMsgId === msg.id}
										<Check class="size-3.5 text-emerald-500" />
										<span class="text-emerald-600 dark:text-emerald-400">Copiado</span>
									{:else}
										<Copy class="size-3.5" />
									{/if}
								</button>
							{/if}
						</div>
					{/if}
				{:else}
					<div class="flex flex-col {msg.role === 'user' ? 'items-end' : 'items-start'}">
						<div
							class="max-w-[88%] rounded-2xl px-3.5 py-2.5 sm:px-4 sm:py-3 text-sm shadow-2xs {msg.role === 'user'
								? 'bg-primary text-primary-foreground'
								: 'border border-border bg-card text-card-foreground'}"
						>
							{#if msg.role === 'assistant'}
								<div class="leading-relaxed break-words">
									{@html renderSimpleMarkdown(msg.text)}
								</div>
							{:else}
								<div class="whitespace-pre-wrap leading-relaxed break-words">{msg.text}</div>
							{/if}

							{#if showDevTools && msg.toolsExecuted && msg.toolsExecuted.length > 0}
								<div class="mt-2.5 border-t border-border/60 pt-2">
									<button
										type="button"
										onclick={() => (msg.showTools = !msg.showTools)}
										class="flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer"
									>
										<Wrench class="size-3.5" />
										<span>
											{msg.toolsExecuted.length} acción(es) internas ({msg.toolsExecuted
												.map((t) => t.name)
												.join(', ')})
										</span>
										{#if msg.showTools}
											<ChevronUp class="size-3.5" />
										{:else}
											<ChevronDown class="size-3.5" />
										{/if}
									</button>

									{#if msg.showTools}
										<div class="mt-2 space-y-2">
											{#each msg.toolsExecuted as t, idx (idx)}
												<pre
													class="max-h-40 overflow-auto rounded-lg bg-muted p-2 font-mono text-[11px] text-foreground">{JSON.stringify(
														{ tool: t.name, args: t.args },
														null,
														2
													)}</pre>
											{/each}
										</div>
									{/if}
								</div>
							{/if}
						</div>
					</div>
				{/if}
			{/each}

			{#if isThinking}
				{#if variant === 'drawer'}
					<div class="flex items-center gap-2 text-sm text-muted-foreground">
						<Sparkles class="size-4 animate-pulse text-primary" />
						<span>{thinkingLabel}</span>
					</div>
				{:else}
					<div class="flex items-center gap-2 text-xs text-muted-foreground">
						<RefreshCw class="size-3.5 animate-spin" />
						<span>{thinkingLabel}</span>
					</div>
				{/if}
			{/if}
		{/if}
	</div>
</div>

<style>
	.assistant-fade-top {
		-webkit-mask-image: linear-gradient(
			to bottom,
			transparent 0%,
			rgba(0, 0, 0, 0.35) 3%,
			black 8%,
			black 100%
		);
		mask-image: linear-gradient(
			to bottom,
			transparent 0%,
			rgba(0, 0, 0, 0.35) 3%,
			black 8%,
			black 100%
		);
	}
</style>
