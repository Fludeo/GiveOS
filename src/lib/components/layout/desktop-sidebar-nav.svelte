<script lang="ts">
	import { page } from '$app/state';
	import { Button } from '#lib/components/ui/button';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Repeat from '@lucide/svelte/icons/repeat';
	import ShoppingCart from '@lucide/svelte/icons/shopping-cart';
	import type { AppShellSection, SidebarNavItem } from './app-shell.types';

	let {
		currentSection,
		isCollapsed,
		isAgentsRoute,
		isLoopRoute,
		navItems,
		canOrders,
		draftOrderCount,
		liveUnconfirmedCount,
		liveBusinessUnconfirmedCount,
		messagesAlertBadgeColor
	}: {
		currentSection: AppShellSection;
		isCollapsed: boolean;
		isAgentsRoute: boolean;
		isLoopRoute: boolean;
		navItems: SidebarNavItem[];
		canOrders: boolean;
		draftOrderCount: number;
		liveUnconfirmedCount: number;
		liveBusinessUnconfirmedCount: number;
		messagesAlertBadgeColor: string;
	} = $props();

	let collapsedFlyoutId = $state<string | null>(null);
	let collapsedFlyoutTop = $state(96);
	let openGroupId = $state<string | null>('orders');

	$effect(() => {
		const _path = page.url.pathname;
		const _search = page.url.search;
		if (!isCollapsed || _path || _search) {
			collapsedFlyoutId = null;
		}
	});

	$effect(() => {
		if (
			currentSection === 'orders' ||
			currentSection === 'products' ||
			currentSection === 'customers'
		) {
			openGroupId = 'orders';
		} else if (currentSection === 'production' || currentSection === 'planning') {
			openGroupId = 'production';
		} else if (currentSection === 'inventory' || currentSection === 'recipes') {
			openGroupId = 'inventory';
		} else if (currentSection === 'assistant' || currentSection === 'ai' || isAgentsRoute) {
			openGroupId = 'ai';
		}
	});
</script>

<!-- Menú de Navegación Principal -->
<nav class="flex-1 space-y-1.5 overflow-y-auto {isCollapsed ? 'p-2' : 'p-4'}">
	{#if canOrders}
		<div class="pb-2 space-y-2">
			{#if !isCollapsed}
				<p class="px-3 pb-0.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
					Atajos
				</p>
				<Button
					href="/orders/new"
					variant="tertiary"
					class="relative w-full justify-start gap-3 px-3.5 shadow-xs font-semibold group cursor-pointer"
				>
					<div class="flex items-center gap-3 truncate">
						<ShoppingCart class="size-4 shrink-0" />
						<span>{draftOrderCount > 0 ? 'Continuar Orden' : 'Nueva Orden'}</span>
					</div>
					{#if draftOrderCount > 0}
						<span
							class="absolute right-3 inline-flex items-center justify-center rounded-full bg-primary text-primary-foreground px-2 py-0.5 font-mono text-xs font-bold shadow-xs shrink-0 pointer-events-none"
							title="{draftOrderCount} {draftOrderCount === 1 ? 'producto' : 'productos'} en la orden"
						>
							{draftOrderCount}
						</span>
					{/if}
				</Button>
				<a
					href="/orders/loop"
					title="Flujo Operativo"
					class="flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm transition-colors {isLoopRoute
						? 'bg-muted font-semibold text-foreground'
						: 'font-medium text-muted-foreground hover:bg-muted/60 hover:text-foreground'}"
				>
					<Repeat
						class="size-4 shrink-0"
						strokeWidth={isLoopRoute ? 2.25 : 2}
					/>
					<span class="truncate flex-1">Flujo Operativo</span>
				</a>
			{:else}
				<div class="relative w-full">
					<Button
						href="/orders/new"
						variant="tertiary"
						size="icon"
						class="w-full h-10 justify-center shadow-xs cursor-pointer"
						title={draftOrderCount > 0 ? `Continuar Orden (${draftOrderCount} prod.)` : 'Nueva Orden'}
					>
						<ShoppingCart class="size-4" />
					</Button>
					{#if draftOrderCount > 0}
						<span
							class="absolute -top-1 -right-1 flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground text-[10px] font-bold shadow-xs pointer-events-none"
						>
							{draftOrderCount}
						</span>
					{/if}
				</div>
				<a
					href="/orders/loop"
					title="Flujo Operativo"
					class="flex items-center justify-center rounded-xl py-2.5 px-0 text-sm transition-colors {isLoopRoute
						? 'bg-muted font-semibold text-foreground'
						: 'font-medium text-muted-foreground hover:bg-muted/60 hover:text-foreground'}"
				>
					<Repeat
						class="size-4 shrink-0"
						strokeWidth={isLoopRoute ? 2.25 : 2}
					/>
				</a>
			{/if}
		</div>
	{/if}

	{#each navItems as item, idx (item.id)}
		{@const Icon = item.icon}
		{@const prevGroup = idx > 0 ? navItems[idx - 1].group : null}
		{@const showGroupDivider = prevGroup !== null && prevGroup !== item.group}
		{@const active = 'isActive' in item ? Boolean(item.isActive) : currentSection === item.id}
		{@const hasSubItems = 'subItems' in item && Array.isArray(item.subItems) && item.subItems.length > 0}
		{@const hasSubs = hasSubItems && !isCollapsed}
		{@const isGroupOpen = openGroupId === item.id}
		{#if showGroupDivider}
			<div class="my-2 border-t border-border/70"></div>
		{/if}
		<div class="space-y-1">
			<div
				class="flex items-center {hasSubs
					? `rounded-xl transition-colors ${
							active
								? 'bg-muted font-semibold text-foreground'
								: 'font-medium text-muted-foreground hover:bg-muted/60 hover:text-foreground'
						}`
					: 'gap-1'}"
			>
				{#if isCollapsed && hasSubItems}
					<button
						type="button"
						title={item.label}
						aria-expanded={collapsedFlyoutId === item.id}
						onclick={(e) => {
							if (collapsedFlyoutId === item.id) {
								collapsedFlyoutId = null;
								return;
							}
							const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
							collapsedFlyoutTop = Math.max(
								12,
								Math.min(rect.top, window.innerHeight - 200)
							);
							collapsedFlyoutId = item.id;
						}}
						class="flex flex-1 min-w-0 items-center justify-center rounded-xl py-2.5 px-0 text-sm transition-colors cursor-pointer {active || collapsedFlyoutId === item.id
							? 'bg-muted font-semibold text-foreground'
							: 'font-medium text-muted-foreground hover:bg-muted/60 hover:text-foreground'}"
					>
						<div class="relative">
							<Icon
								class="size-4 shrink-0"
								strokeWidth={active || collapsedFlyoutId === item.id ? 2.25 : 2}
							/>
							{#if item.id === 'orders' && liveBusinessUnconfirmedCount > 0}
								<span
									class="absolute -top-2 -right-2.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-violet-600 px-1 text-[9px] font-bold leading-none text-white ring-2 ring-background shadow-xs"
									title={`${liveBusinessUnconfirmedCount} orden${liveBusinessUnconfirmedCount > 1 ? 'es' : ''} sin confirmar`}
								>
									{liveBusinessUnconfirmedCount > 9 ? '9+' : liveBusinessUnconfirmedCount}
								</span>
							{/if}
						</div>
					</button>
				{:else}
					<a
						href={item.href}
						title={item.label}
						class="flex flex-1 min-w-0 items-center gap-3 py-2.5 text-sm transition-colors {isCollapsed
							? 'justify-center px-0 rounded-xl'
							: hasSubs
								? 'pl-3.5 pr-2'
								: 'px-3.5 rounded-xl'} {!hasSubs
							? active
								? 'bg-muted font-semibold text-foreground'
								: 'font-medium text-muted-foreground hover:bg-muted/60 hover:text-foreground'
							: ''}"
					>
						<div class="relative">
							<Icon
								class="size-4 shrink-0"
								strokeWidth={active ? 2.25 : 2}
							/>
							{#if item.id === 'messages' && liveUnconfirmedCount > 0 && isCollapsed}
								<span
									class="absolute -top-2 -right-2.5 flex h-4 min-w-4 items-center justify-center rounded-full {messagesAlertBadgeColor} px-1 text-[9px] font-bold leading-none text-white ring-2 ring-background shadow-xs"
									title={`${liveUnconfirmedCount} notificación${liveUnconfirmedCount > 1 ? 'es' : ''} sin atender`}
								>
									{liveUnconfirmedCount > 9 ? '9+' : liveUnconfirmedCount}
								</span>
							{:else if item.id === 'orders' && liveBusinessUnconfirmedCount > 0 && isCollapsed}
								<span
									class="absolute -top-2 -right-2.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-violet-600 px-1 text-[9px] font-bold leading-none text-white ring-2 ring-background shadow-xs"
									title={`${liveBusinessUnconfirmedCount} orden${liveBusinessUnconfirmedCount > 1 ? 'es' : ''} sin confirmar`}
								>
									{liveBusinessUnconfirmedCount > 9 ? '9+' : liveBusinessUnconfirmedCount}
								</span>
							{/if}
						</div>
						{#if !isCollapsed}
							<span class="truncate flex-1">{item.label}</span>
							{#if item.id === 'messages' && liveUnconfirmedCount > 0}
								<span
									class="ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full {messagesAlertBadgeColor} text-white font-bold text-[10px] px-1.5 shadow-xs"
									title={`${liveUnconfirmedCount} notificación${liveUnconfirmedCount > 1 ? 'es' : ''} sin atender`}
								>
									{liveUnconfirmedCount > 99 ? '99+' : liveUnconfirmedCount}
								</span>
							{:else if item.id === 'orders' && liveBusinessUnconfirmedCount > 0}
								<span
									class="ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-violet-600 text-white font-bold text-[10px] px-1.5 shadow-xs"
									title={`${liveBusinessUnconfirmedCount} orden${liveBusinessUnconfirmedCount > 1 ? 'es' : ''} sin confirmar`}
								>
									{liveBusinessUnconfirmedCount > 99 ? '99+' : liveBusinessUnconfirmedCount}
								</span>
							{/if}
						{/if}
					</a>
				{/if}

				{#if hasSubs}
					<button
						type="button"
						onclick={() => (openGroupId = isGroupOpen ? null : item.id)}
						aria-label="Alternar submenú de {item.label}"
						class="flex size-8 mr-1 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
					>
						<ChevronDown class="size-4 transition-transform {isGroupOpen ? 'rotate-180' : ''}" />
					</button>
				{/if}
			</div>

			{#if hasSubs && isGroupOpen && item.subItems}
				<div class="ml-4 border-l border-border pl-2.5 space-y-0.5">
					{#each item.subItems as sub (sub.href)}
						{@const SubIcon = sub.icon}
						<a
							href={sub.href}
							class="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors {sub.active
								? 'bg-muted font-semibold text-foreground'
								: 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'}"
						>
							<SubIcon class="size-3.5 shrink-0" />
							<span class="truncate">{sub.label}</span>
						</a>
					{/each}
				</div>
			{/if}
		</div>
	{/each}
</nav>

{#if isCollapsed && collapsedFlyoutId}
	{@const flyoutItem = navItems.find(
		(n) => n.id === collapsedFlyoutId && 'subItems' in n && Array.isArray(n.subItems)
	)}
	{#if flyoutItem && 'subItems' in flyoutItem && flyoutItem.subItems}
		<button
			type="button"
			aria-label="Cerrar menú"
			onclick={() => (collapsedFlyoutId = null)}
			class="fixed inset-0 z-40 cursor-default bg-transparent"
		></button>
		<div
			style="top: {collapsedFlyoutTop}px;"
			class="fixed left-[5.25rem] z-50 w-56 rounded-2xl border border-border bg-card p-2 shadow-xl space-y-1"
		>
			<p class="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground border-b border-border/60">
				{flyoutItem.label}
			</p>
			{#each flyoutItem.subItems as sub (sub.href)}
				{@const SubIcon = sub.icon}
				<a
					href={sub.href}
					onclick={() => (collapsedFlyoutId = null)}
					class="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs transition-colors {sub.active
						? 'bg-muted text-foreground font-semibold'
						: 'font-medium text-muted-foreground hover:bg-muted/60 hover:text-foreground'}"
				>
					<SubIcon
						class="size-3.5 shrink-0"
						strokeWidth={sub.active ? 2.25 : 2}
					/>
					<span class="truncate flex-1">{sub.label}</span>
					{#if sub.href === '/orders' && liveBusinessUnconfirmedCount > 0}
						<span
							class="ml-auto inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-violet-600 px-1 text-[9px] font-bold leading-none text-white shadow-xs"
						>
							{liveBusinessUnconfirmedCount > 99 ? '99+' : liveBusinessUnconfirmedCount}
						</span>
					{/if}
				</a>
			{/each}
		</div>
	{/if}
{/if}
