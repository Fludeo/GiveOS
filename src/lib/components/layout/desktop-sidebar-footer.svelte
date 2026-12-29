<script lang="ts">
	import type { AuthUser } from '#lib/features/auth/domain/auth.entity';
	import { Button } from '#lib/components/ui/button';
	import LogOut from '@lucide/svelte/icons/log-out';
	import Settings from '@lucide/svelte/icons/settings';
	import Shield from '@lucide/svelte/icons/shield';
	import type { MobileMoreItem } from './app-shell.types';

	let {
		user,
		isCollapsed,
		settingsNavItem,
		settingsActive,
		canSettings,
		isSuperAdmin,
		userIdentityLabel,
		roleBadgeLabel,
		onOpenSignOutModal
	}: {
		user: AuthUser;
		isCollapsed: boolean;
		settingsNavItem: MobileMoreItem;
		settingsActive: boolean;
		canSettings: boolean;
		isSuperAdmin: boolean;
		userIdentityLabel: string;
		roleBadgeLabel: string;
		onOpenSignOutModal: () => void;
	} = $props();
</script>

<!-- Pie del Sidebar: Configuración, Usuario y Cerrar sesión -->
<div class="shrink-0 border-t border-border {isCollapsed ? 'p-2 space-y-1.5' : 'p-4 space-y-2'}">
	{#if canSettings}
		<a
			href={settingsNavItem.href}
			title={settingsNavItem.label}
			class="flex items-center gap-3 rounded-xl py-2.5 text-sm transition-colors {isCollapsed
				? 'justify-center px-0'
				: 'px-3.5'} {settingsActive
				? 'bg-muted font-semibold text-foreground'
				: 'font-medium text-muted-foreground hover:bg-muted/60 hover:text-foreground'}"
		>
			<Settings
				class="size-4 shrink-0"
				strokeWidth={settingsActive ? 2.25 : 2}
			/>
			{#if !isCollapsed}
				<span class="truncate flex-1">{settingsNavItem.label}</span>
			{/if}
		</a>
	{/if}

	{#if isSuperAdmin}
		<a
			href="/admin"
			title="Panel SuperAdmin"
			class="flex items-center gap-3 rounded-xl py-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground {isCollapsed
				? 'justify-center px-0'
				: 'px-3.5'}"
		>
			<Shield class="size-4 shrink-0 text-primary" />
			{#if !isCollapsed}
				<span class="truncate flex-1">SuperAdmin</span>
			{/if}
		</a>
	{/if}

	{#if !isCollapsed}
		<div class="flex items-center justify-between gap-3 rounded-xl bg-muted/30 p-3">
			<div class="min-w-0">
				<p class="truncate text-sm font-medium text-foreground">{user.name}</p>
				<p class="truncate text-xs text-muted-foreground">
					{userIdentityLabel} · {roleBadgeLabel}
				</p>
			</div>
			<Button
				type="button"
				variant="ghost"
				size="icon"
				class="size-8 text-muted-foreground hover:text-destructive cursor-pointer"
				title="Cerrar sesión"
				onclick={onOpenSignOutModal}
			>
				<LogOut class="size-4" />
			</Button>
		</div>
	{:else}
		<div class="flex flex-col items-center gap-2">
			<div
				class="flex size-8 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary"
				title="{user.name} ({userIdentityLabel})"
			>
				{user.name.charAt(0).toUpperCase()}
			</div>
			<Button
				type="button"
				variant="ghost"
				size="icon"
				class="size-8 text-muted-foreground hover:text-destructive cursor-pointer"
				title="Cerrar sesión"
				onclick={onOpenSignOutModal}
			>
				<LogOut class="size-4" />
			</Button>
		</div>
	{/if}
</div>
