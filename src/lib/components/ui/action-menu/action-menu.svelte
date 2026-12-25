<script lang="ts">
	import { enhance } from '$app/forms';
	import { cn } from '#lib/utils';
	import { Button } from '#lib/components/ui/button';
	import { HoldConfirmButton } from '#lib/components/ui/hold-confirm-button';
	import { Popover, PopoverTrigger, PopoverContent } from '#lib/components/ui/popover';
	import EllipsisVertical from '@lucide/svelte/icons/ellipsis-vertical';
	import type { ActionMenuItem } from './types';

	interface Props {
		items: ActionMenuItem[];
		label?: string;
		align?: 'start' | 'center' | 'end';
		size?: 'sm' | 'default';
		triggerVariant?: 'ghost' | 'outline';
		class?: string;
		contentClass?: string;
	}

	let {
		items,
		label = 'Acciones',
		align = 'end',
		size = 'default',
		triggerVariant = 'ghost',
		class: className,
		contentClass
	}: Props = $props();

	let open = $state(false);

	const visibleItems = $derived(items.filter((i) => !i.hidden));

	const variantClasses: Record<NonNullable<ActionMenuItem['variant']>, string> = {
		default: 'text-foreground hover:bg-muted',
		primary: 'text-primary font-semibold hover:bg-primary/10',
		warning: 'text-amber-700 dark:text-amber-400 hover:bg-amber-500/10',
		destructive: 'text-destructive hover:bg-destructive/10'
	};

	const baseItemClass =
		'flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-colors cursor-pointer disabled:pointer-events-none disabled:opacity-50';
</script>

{#if visibleItems.length > 0}
	<Popover bind:open>
		<PopoverTrigger>
			{#snippet child({ props })}
				<Button
					{...props}
					type="button"
					variant={triggerVariant}
					size="icon"
					aria-label={label}
					title={label}
					onclick={(e: MouseEvent) => {
						e.stopPropagation();
						const triggerOnClick = (props as { onclick?: (ev: MouseEvent) => void }).onclick;
						triggerOnClick?.(e);
					}}
					class={cn(
						'shrink-0 text-muted-foreground hover:text-foreground cursor-pointer',
						size === 'sm' ? 'size-9 sm:size-7' : 'size-10 sm:size-8',
						className
					)}
				>
					<EllipsisVertical class="size-4" />
				</Button>
			{/snippet}
		</PopoverTrigger>
		<PopoverContent
			{align}
			sideOffset={4}
			class={cn('w-52 p-1 rounded-xl border border-border bg-popover shadow-lg', contentClass)}
		>
			<div class="flex flex-col" role="menu">
				{#each visibleItems as item, index (`${index}-${item.label}`)}
					{@const variantClass = variantClasses[item.variant ?? 'default']}
					{@const holdTone =
						item.variant === 'warning'
							? 'warning'
							: item.variant === 'destructive'
								? 'destructive'
								: 'default'}
					{@const Icon = item.icon}
					{#if item.separatorBefore && index > 0}
						<div class="my-1 h-px bg-border/60" role="separator"></div>
					{/if}

					{#if item.form}
						<form
							method="POST"
							action={item.form.action}
							use:enhance={({ action }) => {
								if (typeof window !== 'undefined') {
									const currentUrl = new URL(window.location.href);
									for (const [k, v] of currentUrl.searchParams.entries()) {
										if (!action.searchParams.has(k)) {
											action.searchParams.set(k, v);
										}
									}
								}
								open = false;
								return async ({ update }) => {
									await update({ navigate: false, reset: false });
								};
							}}
						>
							{#each Object.entries(item.form.fields) as [fieldName, fieldValue] (fieldName)}
								<input type="hidden" name={fieldName} value={fieldValue} />
							{/each}
							{#if item.holdToConfirm}
								<HoldConfirmButton
									variant="menuItem"
									submit={true}
									tone={holdTone}
									durationMs={item.holdDurationMs}
									hintLabel={item.holdHintLabel ?? 'Mantené presionado'}
									disabled={item.disabled}
									title={item.title ?? `${item.label} (mantené presionado)`}
									role="menuitem"
								>
									{#if Icon}
										<Icon class="size-3.5 shrink-0" />
									{/if}
									<span class="truncate">{item.label}</span>
								</HoldConfirmButton>
							{:else}
								<button
									type="submit"
									role="menuitem"
									disabled={item.disabled}
									title={item.title}
									class={cn(baseItemClass, variantClass)}
								>
									{#if Icon}
										<Icon class="size-3.5 shrink-0" />
									{/if}
									<span class="truncate">{item.label}</span>
								</button>
							{/if}
						</form>
					{:else if item.href}
						<a
							href={item.disabled ? undefined : item.href}
							role="menuitem"
							title={item.title}
							aria-disabled={item.disabled ? 'true' : undefined}
							onclick={(e) => {
								if (item.disabled) {
									e.preventDefault();
									return;
								}
								open = false;
							}}
							class={cn(
								baseItemClass,
								variantClass,
								item.disabled && 'pointer-events-none opacity-50'
							)}
						>
							{#if Icon}
								<Icon class="size-3.5 shrink-0" />
							{/if}
							<span class="truncate">{item.label}</span>
						</a>
					{:else if item.holdToConfirm}
						<HoldConfirmButton
							variant="menuItem"
							tone={holdTone}
							durationMs={item.holdDurationMs}
							hintLabel={item.holdHintLabel ?? 'Mantené presionado'}
							disabled={item.disabled}
							title={item.title ?? `${item.label} (mantené presionado)`}
							role="menuitem"
							onConfirm={() => {
								open = false;
								item.onclick?.();
							}}
						>
							{#if Icon}
								<Icon class="size-3.5 shrink-0" />
							{/if}
							<span class="truncate">{item.label}</span>
						</HoldConfirmButton>
					{:else}
						<button
							type="button"
							role="menuitem"
							disabled={item.disabled}
							title={item.title}
							onclick={() => {
								open = false;
								item.onclick?.();
							}}
							class={cn(baseItemClass, variantClass)}
						>
							{#if Icon}
								<Icon class="size-3.5 shrink-0" />
							{/if}
							<span class="truncate">{item.label}</span>
						</button>
					{/if}
				{/each}
			</div>
		</PopoverContent>
	</Popover>
{/if}
