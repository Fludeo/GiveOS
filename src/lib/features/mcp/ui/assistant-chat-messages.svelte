<script lang="ts">
	import type { Snippet } from 'svelte';
	import { fade, fly, slide } from 'svelte/transition';
	import { flip } from 'svelte/animate';
	import { cubicOut } from 'svelte/easing';
	import {
		DRAFT_SCOPE_LABELS,
		type DraftScope,
		type DraftSummaryStatus
	} from '#lib/features/drafts/domain/draft.entity';
	import DraftEntryCompactCard from '#lib/features/drafts/ui/draft-entry-compact-card.svelte';
	import {
		buildAnchoredDraftGroups,
		type AnchoredDraftCardItem
	} from '../domain/assistant-draft-anchors';
	import AssistantDraftInlineGroup from './assistant-draft-inline-group.svelte';
	import AssistantRevealMarkdown from './assistant-reveal-markdown.svelte';
	import Check from '@lucide/svelte/icons/check';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import ChevronUp from '@lucide/svelte/icons/chevron-up';
	import Copy from '@lucide/svelte/icons/copy';
	import ScanFace from '@lucide/svelte/icons/scan-face';
	import Wrench from '@lucide/svelte/icons/wrench';

	export interface AssistantChatMessage {
		id: string;
		role: 'user' | 'assistant';
		text: string;
		createdAt?: string;
		durationMs?: number;
		toolsExecuted?: Array<{ name: string; args: Record<string, any>; result: any }>;
		showTools?: boolean;
		animateReveal?: boolean;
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
		activeDrafts = [],
		currencySymbol = '$',
		committingDraft = false,
		reviewOpen = false,
		hideReviewOnDesktop = false,
		scrollContainer = $bindable<HTMLDivElement | null>(null),
		onSelectSuggestion,
		onCopyMessage,
		onSelectDraftScope,
		onRemoveDraftEntry,
		onReviewDraft,
		onCommitDraft,
		onClearDraft,
		afterMessages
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
		activeDrafts?: DraftSummaryStatus[];
		currencySymbol?: string;
		committingDraft?: boolean;
		reviewOpen?: boolean;
		hideReviewOnDesktop?: boolean;
		scrollContainer: HTMLDivElement | null;
		onSelectSuggestion: (prompt: string) => void;
		onCopyMessage?: (msg: AssistantChatMessage) => void;
		onSelectDraftScope?: (scope: DraftScope) => void;
		onRemoveDraftEntry?: (draft: DraftSummaryStatus, entryId: string) => void;
		onReviewDraft?: (draft: DraftSummaryStatus) => void;
		onCommitDraft?: (draft: DraftSummaryStatus) => void;
		onClearDraft?: (draft: DraftSummaryStatus) => void;
		afterMessages?: Snippet;
	} = $props();

	let copiedMsgId = $state<string | null>(null);
	let stickyDockEl = $state<HTMLDivElement | null>(null);
	let passedCardKeys = $state<string[]>([]);
	let stackExpanded = $state(false);
	let highlightedCardKey = $state<string | null>(null);
	let highlightTimer: ReturnType<typeof setTimeout> | null = null;

	const MAX_STICKY_COLLAPSED = 3;

	const anchored = $derived(buildAnchoredDraftGroups(messages, activeDrafts));
	const passedCards = $derived.by<AnchoredDraftCardItem[]>(() => {
		if (passedCardKeys.length === 0 || anchored.allCards.length === 0) return [];
		const keySet = new Set(passedCardKeys);
		return anchored.allCards.filter((c) => keySet.has(c.cardKey));
	});
	const visibleStickyCards = $derived(
		stackExpanded ? passedCards : passedCards.slice(0, MAX_STICKY_COLLAPSED)
	);
	const stickyOverflowCount = $derived(Math.max(0, passedCards.length - MAX_STICKY_COLLAPSED));

	function measurePassedCards() {
		if (typeof window === 'undefined' || !scrollContainer) {
			if (passedCardKeys.length > 0) passedCardKeys = [];
			return;
		}
		const allCards = anchored.allCards;
		if (allCards.length === 0) {
			if (passedCardKeys.length > 0) passedCardKeys = [];
			return;
		}

		const containerRect = scrollContainer.getBoundingClientRect();
		const nodes = scrollContainer.querySelectorAll<HTMLElement>('[data-draft-card-key]');
		const nodeMap = new Map<string, HTMLElement>();
		for (const el of nodes) {
			const key = el.dataset.draftCardKey;
			if (key) nodeMap.set(key, el);
		}

		const currentSet = new Set(passedCardKeys);
		const nextKeys: string[] = [];
		for (const card of allCards) {
			const el = nodeMap.get(card.cardKey);
			if (!el) continue;
			const rect = el.getBoundingClientRect();
			const wasPassed = currentSet.has(card.cardKey);
			// Histéresis de 28px para evitar parpadeo en el borde superior
			const isPassed = wasPassed
				? rect.bottom < containerRect.top + 52
				: rect.bottom < containerRect.top + 24;
			if (isPassed) {
				nextKeys.push(card.cardKey);
			}
		}

		if (
			nextKeys.length !== passedCardKeys.length ||
			nextKeys.some((k, idx) => k !== passedCardKeys[idx])
		) {
			passedCardKeys = nextKeys;
			if (nextKeys.length <= MAX_STICKY_COLLAPSED) {
				stackExpanded = false;
			}
		}
	}

	$effect(() => {
		if (typeof window === 'undefined') return;
		const container = scrollContainer;
		const _cardsLen = anchored.allCards.length;
		const _msgsLen = messages.length;
		if (!container) return;

		let rafId: number | null = null;
		const scheduleMeasure = () => {
			if (rafId !== null) return;
			rafId = requestAnimationFrame(() => {
				rafId = null;
				measurePassedCards();
			});
		};

		scheduleMeasure();
		container.addEventListener('scroll', scheduleMeasure, { passive: true });
		let resizeObserver: ResizeObserver | null = null;
		if (typeof ResizeObserver !== 'undefined') {
			resizeObserver = new ResizeObserver(scheduleMeasure);
			resizeObserver.observe(container);
		}

		return () => {
			container.removeEventListener('scroll', scheduleMeasure);
			if (rafId !== null) cancelAnimationFrame(rafId);
			resizeObserver?.disconnect();
		};
	});

	$effect(() => {
		return () => {
			if (highlightTimer) clearTimeout(highlightTimer);
		};
	});

	function scrollToDraftCard(card: AnchoredDraftCardItem) {
		onSelectDraftScope?.(card.draft.draft.scope);
		if (!scrollContainer) return;

		const nodes = scrollContainer.querySelectorAll<HTMLElement>('[data-draft-card-key]');
		let targetEl: HTMLElement | null = null;
		for (const el of nodes) {
			if (el.dataset.draftCardKey === card.cardKey) {
				targetEl = el;
				break;
			}
		}
		if (!targetEl) return;

		const containerRect = scrollContainer.getBoundingClientRect();
		const targetRect = targetEl.getBoundingClientRect();
		const dockOffset = stickyDockEl ? stickyDockEl.offsetHeight + 24 : 96;
		const desiredTop =
			scrollContainer.scrollTop + (targetRect.top - containerRect.top) - Math.max(88, dockOffset);

		scrollContainer.scrollTo({
			top: Math.max(0, desiredTop),
			behavior: 'smooth'
		});

		highlightedCardKey = card.cardKey;
		if (highlightTimer) clearTimeout(highlightTimer);
		highlightTimer = setTimeout(() => {
			if (highlightedCardKey === card.cardKey) highlightedCardKey = null;
		}, 1400);
	}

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

<div class="relative flex flex-1 min-h-0 flex-col overflow-hidden">
	{#if passedCards.length > 0}
		<div
			bind:this={stickyDockEl}
			transition:fade={{ duration: 150, easing: cubicOut }}
			class="pointer-events-none absolute inset-x-0 top-0 z-20 bg-gradient-to-b from-background via-background/92 to-transparent pb-4 pt-2"
		>
			<div
				class="mx-auto w-full space-y-1.5 {variant === 'drawer'
					? 'max-w-2xl px-4 sm:px-6'
					: 'px-3.5 sm:px-4'}"
			>
				<div class="pointer-events-auto space-y-1.5">
					{#each visibleStickyCards as card (card.cardKey)}
						<div
							animate:flip={{ duration: 200, easing: cubicOut }}
							in:fly={{ y: -8, duration: 180, easing: cubicOut }}
							out:fly={{ y: -6, duration: 140, easing: cubicOut }}
						>
							<DraftEntryCompactCard
								entry={card.entry}
								scopeLabel={DRAFT_SCOPE_LABELS[card.draft.draft.scope]}
								{currencySymbol}
								onClick={() => scrollToDraftCard(card)}
							/>
						</div>
					{/each}
					{#if stickyOverflowCount > 0}
						<button
							type="button"
							transition:fade={{ duration: 140, easing: cubicOut }}
							onclick={() => (stackExpanded = !stackExpanded)}
							class="inline-flex items-center gap-1 rounded-full border border-border/80 bg-card/95 px-2.5 py-1 text-[11px] font-medium text-muted-foreground shadow-2xs backdrop-blur-md transition hover:border-primary/40 hover:text-foreground cursor-pointer"
						>
							{#if stackExpanded}
								<ChevronUp class="size-3" />
								<span>Mostrar menos</span>
							{:else}
								<ChevronDown class="size-3" />
								<span>+{stickyOverflowCount} más en borrador</span>
							{/if}
						</button>
					{/if}
				</div>
			</div>
		</div>
	{/if}

	<div
		bind:this={scrollContainer}
		class={variant === 'drawer'
			? `flex-1 overflow-y-auto ${messages.length > 0 ? 'assistant-fade-top' : ''}`
			: 'flex-1 min-h-0 space-y-3.5 overflow-y-auto p-3.5 sm:p-4'}
	>
		<div
			class={variant === 'drawer'
				? 'mx-auto flex w-full max-w-2xl flex-col gap-5 px-4 sm:px-6 pt-6 pb-6'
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
							class="mx-auto flex size-12 items-center justify-center rounded-2xl border border-border/70 bg-card text-foreground shadow-2xs"
						>
							<ScanFace class="size-6" />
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
					{@const anchoredGroups =
						msg.role === 'assistant' ? (anchored.byMessageId.get(msg.id) ?? []) : []}
					{#if variant === 'drawer'}
						{#if msg.role === 'user'}
							<div
								in:fly={{
									y: msg.animateReveal ? 8 : 0,
									duration: msg.animateReveal ? 180 : 0,
									easing: cubicOut
								}}
								class="flex flex-col items-end"
							>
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
							<div class="flex flex-col items-start gap-2.5">
								<AssistantRevealMarkdown
									messageId={msg.id}
									text={msg.text}
									animate={Boolean(msg.animateReveal)}
									class="prose prose-sm dark:prose-invert max-w-none leading-relaxed text-foreground"
								/>
								{#if anchoredGroups.length > 0}
									<div class="w-full space-y-2.5 pt-0.5">
										{#each anchoredGroups as group (group.groupKey)}
											<AssistantDraftInlineGroup
												{group}
												{currencySymbol}
												{highlightedCardKey}
												{committingDraft}
												{reviewOpen}
												{hideReviewOnDesktop}
												animateEntrance={Boolean(msg.animateReveal)}
												onRemoveEntry={onRemoveDraftEntry}
												onReview={onReviewDraft}
												onCommit={onCommitDraft}
												onClear={onClearDraft}
											/>
										{/each}
									</div>
								{/if}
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
						<div
							in:fly={{
								y: msg.animateReveal ? 8 : 0,
								duration: msg.animateReveal ? 180 : 0,
								easing: cubicOut
							}}
							class="flex flex-col {msg.role === 'user' ? 'items-end' : 'items-start gap-2.5'}"
						>
							<div
								class="max-w-[88%] rounded-2xl px-3.5 py-2.5 sm:px-4 sm:py-3 text-sm shadow-2xs {msg.role === 'user'
									? 'bg-primary text-primary-foreground'
									: 'border border-border bg-card text-card-foreground'}"
							>
								{#if msg.role === 'assistant'}
									<AssistantRevealMarkdown
										messageId={msg.id}
										text={msg.text}
										animate={Boolean(msg.animateReveal)}
										class="leading-relaxed break-words"
									/>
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
											<div transition:slide={{ duration: 180, easing: cubicOut }} class="mt-2 space-y-2">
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

							{#if anchoredGroups.length > 0}
								<div class="w-full space-y-2.5">
									{#each anchoredGroups as group (group.groupKey)}
										<AssistantDraftInlineGroup
											{group}
											{currencySymbol}
											{highlightedCardKey}
											{committingDraft}
											{reviewOpen}
											{hideReviewOnDesktop}
											animateEntrance={Boolean(msg.animateReveal)}
											onRemoveEntry={onRemoveDraftEntry}
											onReview={onReviewDraft}
											onCommit={onCommitDraft}
											onClear={onClearDraft}
										/>
									{/each}
								</div>
							{/if}
						</div>
					{/if}
				{/each}

				{#if isThinking}
					<div
						in:fade={{ duration: 150, easing: cubicOut }}
						out:fade={{ duration: 120, easing: cubicOut }}
						class="flex items-center gap-2 text-muted-foreground {variant === 'drawer'
							? 'text-sm'
							: 'text-xs'}"
					>
						<ScanFace class="size-4 animate-pulse text-foreground" />
						<span class="animate-text-shimmer font-medium">{thinkingLabel}</span>
					</div>
				{/if}
			{/if}

			{#if !isThinking && anchored.tailGroups.length > 0}
				<div class="w-full space-y-2.5">
					{#each anchored.tailGroups as group (group.groupKey)}
						<AssistantDraftInlineGroup
							{group}
							{currencySymbol}
							{highlightedCardKey}
							{committingDraft}
							{reviewOpen}
							{hideReviewOnDesktop}
							onRemoveEntry={onRemoveDraftEntry}
							onReview={onReviewDraft}
							onCommit={onCommitDraft}
							onClear={onClearDraft}
						/>
					{/each}
				</div>
			{/if}

			{#if !isThinking && afterMessages}
				{@render afterMessages()}
			{/if}
		</div>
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
