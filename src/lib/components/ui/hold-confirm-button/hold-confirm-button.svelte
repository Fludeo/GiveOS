<script lang="ts" module>
	import { tv, type VariantProps } from 'tailwind-variants';
	import type { HTMLButtonAttributes } from 'svelte/elements';
	import type { Snippet } from 'svelte';
	import type { WithElementRef } from '#lib/utils';

	export const holdConfirmButtonVariants = tv({
		base: 'relative inline-flex items-center justify-center gap-2 overflow-hidden whitespace-nowrap rounded-md text-sm font-medium select-none transition-colors transition-transform focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 cursor-pointer active:scale-[0.98]',
		variants: {
			variant: {
				ghost: 'text-destructive hover:bg-destructive/10 hover:text-destructive',
				destructive: 'bg-destructive text-destructive-foreground shadow-sm hover:bg-destructive/90',
				outline:
					'border border-destructive/35 bg-background text-destructive shadow-xs hover:bg-destructive/10',
				subtle: 'text-muted-foreground hover:bg-destructive/10 hover:text-destructive',
				menuItem:
					'w-full justify-start rounded-lg px-2.5 py-2 text-left text-xs font-medium text-destructive hover:bg-destructive/10 [&_svg]:size-3.5'
			},
			size: {
				default: 'h-9 px-4 py-2',
				sm: 'h-8 rounded-md px-3 text-xs',
				lg: 'h-10 rounded-md px-8',
				icon: 'h-9 w-9',
				none: ''
			},
			tone: {
				destructive: '',
				warning: '',
				default: ''
			}
		},
		compoundVariants: [
			{
				tone: 'warning',
				variant: ['ghost', 'subtle', 'menuItem'],
				class: 'text-amber-700 dark:text-amber-400 hover:bg-amber-500/10 hover:text-amber-700 dark:hover:text-amber-400'
			},
			{
				tone: 'warning',
				variant: 'outline',
				class:
					'border-amber-500/40 bg-background text-amber-700 dark:text-amber-400 hover:bg-amber-500/10 hover:text-amber-700 dark:hover:text-amber-400'
			},
			{
				tone: 'warning',
				variant: 'destructive',
				class: 'bg-amber-500 text-white hover:bg-amber-600'
			},
			{
				tone: 'default',
				variant: ['ghost', 'menuItem'],
				class: 'text-foreground hover:bg-muted hover:text-foreground'
			},
			{
				tone: 'default',
				variant: 'subtle',
				class: 'text-muted-foreground hover:bg-muted hover:text-foreground'
			},
			{
				tone: 'default',
				variant: 'outline',
				class: 'border-input bg-background text-foreground hover:bg-muted hover:text-foreground'
			},
			{
				tone: 'default',
				variant: 'destructive',
				class: 'bg-primary text-primary-foreground hover:bg-primary/90'
			}
		],
		defaultVariants: {
			variant: 'ghost',
			size: 'default',
			tone: 'destructive'
		}
	});

	export type HoldConfirmButtonVariant = VariantProps<typeof holdConfirmButtonVariants>['variant'];
	export type HoldConfirmButtonSize = VariantProps<typeof holdConfirmButtonVariants>['size'];
	export type HoldConfirmTone = VariantProps<typeof holdConfirmButtonVariants>['tone'];

	export type HoldConfirmButtonProps = Omit<
		WithElementRef<HTMLButtonAttributes, HTMLButtonElement>,
		'type' | 'onclick'
	> & {
		variant?: HoldConfirmButtonVariant;
		size?: HoldConfirmButtonSize;
		tone?: HoldConfirmTone;
		durationMs?: number;
		onConfirm?: () => void | Promise<void>;
		submit?: boolean;
		form?: string;
		loading?: boolean;
		hintLabel?: string;
		hintToastMessage?: string;
		hintMode?: 'auto' | 'inline' | 'toast' | 'none';
		stopPropagation?: boolean;
		children?: Snippet;
	};
</script>

<script lang="ts">
	import { cn } from '#lib/utils';
	import { toast } from '#lib/components/ui/toast';

	let {
		class: className,
		variant = 'ghost',
		size = undefined,
		tone = 'destructive',
		durationMs = 1200,
		onConfirm,
		submit = false,
		form = undefined,
		loading = false,
		disabled = false,
		hintLabel = undefined,
		hintToastMessage = 'Mantené presionado el botón hasta llenar la barra para confirmar.',
		hintMode = 'auto',
		stopPropagation = false,
		ref = $bindable(null),
		children,
		onpointerdown,
		onkeydown,
		onkeyup,
		onblur,
		oncontextmenu,
		style,
		...restProps
	}: HoldConfirmButtonProps = $props();

	const resolvedSize = $derived<NonNullable<HoldConfirmButtonSize>>(
		size ?? (variant === 'menuItem' ? 'none' : 'default')
	);
	const resolvedHintMode = $derived<'inline' | 'toast' | 'none'>(
		hintMode === 'auto' ? (resolvedSize === 'icon' ? 'toast' : 'inline') : hintMode
	);
	const resolvedHintLabel = $derived(
		hintLabel ?? (resolvedSize === 'sm' ? 'Mantené...' : 'Mantené presionado')
	);

	let isHolding = $state(false);
	let progress = $state(0);
	let showInlineHint = $state(false);
	let isCoolingDown = $state(false);

	let activePointerId: number | null = null;
	let pointerStartX = 0;
	let pointerStartY = 0;
	let keyboardActive = false;
	let startTime = 0;
	let rafId: number | null = null;
	let hintTimer: ReturnType<typeof setTimeout> | null = null;
	let cooldownTimer: ReturnType<typeof setTimeout> | null = null;
	let resetProgressTimer: ReturnType<typeof setTimeout> | null = null;
	let awaitingLoadingFinish = false;

	const sweepBgClass = $derived(
		variant === 'destructive'
			? 'bg-black/20 dark:bg-black/30'
			: tone === 'warning'
				? 'bg-amber-500/20'
				: tone === 'default'
					? 'bg-primary/15'
					: 'bg-destructive/18'
	);

	const progressBarClass = $derived(
		variant === 'destructive'
			? 'bg-destructive-foreground/90'
			: tone === 'warning'
				? 'bg-amber-500'
				: tone === 'default'
					? 'bg-primary'
					: 'bg-destructive'
	);

	const hintOverlayClass = $derived(
		variant === 'destructive'
			? 'bg-destructive text-destructive-foreground'
			: tone === 'warning'
				? 'bg-card/95 text-amber-700 dark:text-amber-400 border-b-2 border-amber-500/40'
				: tone === 'default'
					? 'bg-card/95 text-foreground border-b-2 border-primary/40'
					: 'bg-card/95 text-destructive border-b-2 border-destructive/40'
	);

	function clearRaf() {
		if (rafId !== null) {
			cancelAnimationFrame(rafId);
			rafId = null;
		}
	}

	function clearHintTimer() {
		if (hintTimer) {
			clearTimeout(hintTimer);
			hintTimer = null;
		}
	}

	function clearResetTimer() {
		if (resetProgressTimer) {
			clearTimeout(resetProgressTimer);
			resetProgressTimer = null;
		}
	}

	function clearCooldownTimer() {
		if (cooldownTimer) {
			clearTimeout(cooldownTimer);
			cooldownTimer = null;
		}
	}

	function attachWindowPointerListeners() {
		if (typeof window === 'undefined') return;
		window.addEventListener('pointermove', handleWindowPointerMove);
		window.addEventListener('pointerup', handleWindowPointerUp);
		window.addEventListener('pointercancel', handleWindowPointerCancel);
	}

	function detachWindowPointerListeners() {
		if (typeof window === 'undefined') return;
		window.removeEventListener('pointermove', handleWindowPointerMove);
		window.removeEventListener('pointerup', handleWindowPointerUp);
		window.removeEventListener('pointercancel', handleWindowPointerCancel);
	}

	function triggerHint() {
		if (resolvedHintMode === 'none') return;
		if (resolvedHintMode === 'toast') {
			toast.add('info', 'Mantené presionado', hintToastMessage, 2400);
			return;
		}
		clearHintTimer();
		showInlineHint = true;
		hintTimer = setTimeout(() => {
			hintTimer = null;
			showInlineHint = false;
		}, 1500);
	}

	function cancelHold(withHint = false) {
		const wasHolding = isHolding;
		clearRaf();
		detachWindowPointerListeners();
		isHolding = false;
		keyboardActive = false;
		activePointerId = null;
		if (!awaitingLoadingFinish) {
			progress = 0;
		}
		if (withHint && wasHolding) {
			triggerHint();
		}
	}

	function completeHold() {
		clearRaf();
		detachWindowPointerListeners();
		clearHintTimer();
		showInlineHint = false;
		isHolding = false;
		keyboardActive = false;
		activePointerId = null;
		progress = 1;

		isCoolingDown = true;
		clearCooldownTimer();
		cooldownTimer = setTimeout(() => {
			cooldownTimer = null;
			isCoolingDown = false;
		}, 350);

		if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
			try {
				navigator.vibrate(25);
			} catch {
				// Ignore vibration errors
			}
		}

		clearResetTimer();
		if (loading) {
			awaitingLoadingFinish = true;
		} else {
			resetProgressTimer = setTimeout(() => {
				resetProgressTimer = null;
				if (!loading && !isHolding) {
					progress = 0;
				} else if (loading) {
					awaitingLoadingFinish = true;
				}
			}, 120);
		}

		onConfirm?.();

		if (submit && typeof document !== 'undefined') {
			const targetForm = form
				? (document.getElementById(form) as HTMLFormElement | null)
				: (ref?.closest('form') ?? null);
			targetForm?.requestSubmit();
		}
	}

	function tick(now: number) {
		if (!isHolding) return;
		const elapsed = now - startTime;
		const nextProgress = Math.min(1, elapsed / Math.max(100, durationMs));
		progress = nextProgress;
		if (nextProgress >= 1) {
			completeHold();
			return;
		}
		rafId = requestAnimationFrame(tick);
	}

	function startHold() {
		clearHintTimer();
		clearResetTimer();
		showInlineHint = false;
		awaitingLoadingFinish = false;
		isHolding = true;
		progress = 0;
		startTime = performance.now();
		clearRaf();
		rafId = requestAnimationFrame(tick);
	}

	function handlePointerDown(e: PointerEvent & { currentTarget: EventTarget & HTMLButtonElement }) {
		onpointerdown?.(e);
		if (e.defaultPrevented || disabled || loading || isCoolingDown) return;
		if (e.pointerType === 'mouse' && e.button !== 0) return;
		if (stopPropagation) {
			e.stopPropagation();
		}

		activePointerId = e.pointerId;
		pointerStartX = e.clientX;
		pointerStartY = e.clientY;
		attachWindowPointerListeners();
		startHold();
	}

	function handleWindowPointerMove(e: PointerEvent) {
		if (activePointerId !== e.pointerId || !isHolding) return;

		if (e.pointerType === 'touch') {
			if (Math.hypot(e.clientX - pointerStartX, e.clientY - pointerStartY) > 16) {
				cancelHold(false);
			}
			return;
		}

		if (ref) {
			const rect = ref.getBoundingClientRect();
			const pad = 12;
			if (
				e.clientX < rect.left - pad ||
				e.clientX > rect.right + pad ||
				e.clientY < rect.top - pad ||
				e.clientY > rect.bottom + pad
			) {
				cancelHold(false);
			}
		}
	}

	function handleWindowPointerUp(e: PointerEvent) {
		if (activePointerId !== e.pointerId) return;
		detachWindowPointerListeners();
		if (isHolding) {
			cancelHold(true);
		} else {
			activePointerId = null;
		}
	}

	function handleWindowPointerCancel(e: PointerEvent) {
		if (activePointerId !== e.pointerId) return;
		cancelHold(false);
	}

	function handleKeyDown(e: KeyboardEvent & { currentTarget: EventTarget & HTMLButtonElement }) {
		onkeydown?.(e);
		if (e.defaultPrevented) return;
		if (e.key === 'Enter' || e.key === ' ') {
			e.preventDefault();
			if (!e.repeat && !isHolding && !disabled && !loading && !isCoolingDown) {
				keyboardActive = true;
				startHold();
			}
		}
	}

	function handleKeyUp(e: KeyboardEvent & { currentTarget: EventTarget & HTMLButtonElement }) {
		onkeyup?.(e);
		if (e.key === 'Enter' || e.key === ' ') {
			if (keyboardActive) {
				keyboardActive = false;
				if (isHolding) {
					cancelHold(true);
				}
			}
		}
	}

	function handleBlur(e: FocusEvent & { currentTarget: EventTarget & HTMLButtonElement }) {
		onblur?.(e);
		if (isHolding) {
			cancelHold(false);
		}
	}

	function handleClick(e: MouseEvent) {
		e.preventDefault();
		if (stopPropagation) {
			e.stopPropagation();
		}
	}

	function handleContextMenu(e: MouseEvent & { currentTarget: EventTarget & HTMLButtonElement }) {
		oncontextmenu?.(e);
		e.preventDefault();
	}

	$effect(() => {
		if (loading && awaitingLoadingFinish) {
			progress = 1;
		} else if (!loading && awaitingLoadingFinish) {
			awaitingLoadingFinish = false;
			if (!isHolding) {
				progress = 0;
			}
		}
	});

	$effect(() => {
		if ((disabled || loading) && isHolding) {
			cancelHold(false);
		}
	});

	$effect(() => {
		return () => {
			clearRaf();
			clearHintTimer();
			clearCooldownTimer();
			clearResetTimer();
			detachWindowPointerListeners();
		};
	});
</script>

<button
	bind:this={ref}
	type="button"
	disabled={disabled || loading}
	data-holding={isHolding ? 'true' : undefined}
	aria-busy={loading || undefined}
	class={cn(holdConfirmButtonVariants({ variant, size: resolvedSize, tone }), className)}
	style="touch-action: pan-y; -webkit-user-select: none; -webkit-touch-callout: none;{style ? ` ${style}` : ''}"
	onpointerdown={handlePointerDown}
	onkeydown={handleKeyDown}
	onkeyup={handleKeyUp}
	onblur={handleBlur}
	onclick={handleClick}
	oncontextmenu={handleContextMenu}
	{...restProps}
>
	<span
		aria-hidden="true"
		class={cn(
			'pointer-events-none absolute inset-0 origin-left',
			!isHolding && 'transition-transform duration-150 ease-out',
			sweepBgClass
		)}
		style="transform: scaleX({progress});"
	></span>

	<span
		aria-hidden="true"
		class={cn(
			'pointer-events-none absolute inset-x-0 bottom-0 h-[3px] origin-left',
			!isHolding && 'transition-transform duration-150 ease-out',
			progressBarClass
		)}
		style="transform: scaleX({progress});"
	></span>

	<span
		class={cn(
			'relative z-10 inline-flex items-center gap-[inherit] min-w-0',
			variant === 'menuItem' ? 'w-full justify-start' : 'justify-center'
		)}
	>
		{@render children?.()}
	</span>

	{#if showInlineHint}
		<span
			aria-live="polite"
			class={cn(
				'pointer-events-none absolute inset-0 z-20 flex items-center justify-center px-2 text-[11px] font-semibold',
				hintOverlayClass
			)}
		>
			<span class="truncate">{resolvedHintLabel}</span>
		</span>
	{/if}
</button>
