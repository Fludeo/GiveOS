<script lang="ts" module>
	const MAX_REVEALED_IDS = 200;
	const revealedMessageIds = new Set<string>();

	function markMessageRevealed(id: string) {
		if (!id) return;
		if (revealedMessageIds.has(id)) return;
		if (revealedMessageIds.size >= MAX_REVEALED_IDS) {
			const oldest = revealedMessageIds.values().next().value;
			if (oldest !== undefined) revealedMessageIds.delete(oldest);
		}
		revealedMessageIds.add(id);
	}
</script>

<script lang="ts">
	import { untrack } from 'svelte';
	import { renderAnimatedSimpleMarkdown, renderSimpleMarkdown } from '#lib/utils/simple-markdown';

	let {
		messageId,
		text,
		animate = false,
		class: className = ''
	}: {
		messageId: string;
		text: string;
		animate?: boolean;
		class?: string;
	} = $props();

	function prefersReducedMotion(): boolean {
		return (
			typeof window !== 'undefined' &&
			typeof window.matchMedia === 'function' &&
			window.matchMedia('(prefers-reduced-motion: reduce)').matches
		);
	}

	let isRevealing = $state(
		untrack(() => Boolean(animate && !prefersReducedMotion() && !revealedMessageIds.has(messageId)))
	);

	const animatedResult = $derived(isRevealing ? renderAnimatedSimpleMarkdown(text) : null);
	const plainHtml = $derived(renderSimpleMarkdown(text));

	$effect(() => {
		if (!isRevealing) return;
		const id = messageId;
		const settleMs = (animatedResult?.totalDelayMs ?? 0) + 260;
		markMessageRevealed(id);
		const timer = setTimeout(() => {
			isRevealing = false;
		}, settleMs);
		return () => clearTimeout(timer);
	});
</script>

<div class={className}>{@html isRevealing && animatedResult ? animatedResult.html : plainHtml}</div>
