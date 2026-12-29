<script lang="ts">
	import type { AuthUser } from '#lib/features/auth/domain/auth.entity';
	import type { Business } from '#lib/features/businesses/domain/business.entity';
	import Bell from '@lucide/svelte/icons/bell';
	import PanelLeftClose from '@lucide/svelte/icons/panel-left-close';
	import PanelLeftOpen from '@lucide/svelte/icons/panel-left-open';
	import ScanFace from '@lucide/svelte/icons/scan-face';
	import { pushStore } from '#lib/features/notifications/ui/push-notifications.svelte';
	import SidebarCreditsMeter from '#lib/features/ai/ui/sidebar-credits-meter.svelte';
	import DesktopSidebarNav from './desktop-sidebar-nav.svelte';
	import DesktopSidebarFooter from './desktop-sidebar-footer.svelte';
	import type { AppShellSection, MobileMoreItem, SidebarNavItem } from './app-shell.types';

	let {
		user,
		activeBusiness,
		currentSection,
		isCollapsed,
		isAgentsRoute,
		isLoopRoute,
		navItems,
		settingsNavItem,
		settingsActive,
		canOrders,
		canSettings,
		canBilling,
		canSeeCredits,
		isSuperAdmin,
		draftOrderCount,
		liveUnconfirmedCount,
		liveBusinessUnconfirmedCount,
		messagesAlertBadgeColor,
		userIdentityLabel,
		roleBadgeLabel,
		onToggleSidebar,
		onOpenNotificationsModal,
		onOpenSignOutModal
	}: {
		user: AuthUser;
		activeBusiness: Business;
		currentSection: AppShellSection;
		isCollapsed: boolean;
		isAgentsRoute: boolean;
		isLoopRoute: boolean;
		navItems: SidebarNavItem[];
		settingsNavItem: MobileMoreItem;
		settingsActive: boolean;
		canOrders: boolean;
		canSettings: boolean;
		canBilling: boolean;
		canSeeCredits: boolean;
		isSuperAdmin: boolean;
		draftOrderCount: number;
		liveUnconfirmedCount: number;
		liveBusinessUnconfirmedCount: number;
		messagesAlertBadgeColor: string;
		userIdentityLabel: string;
		roleBadgeLabel: string;
		onToggleSidebar: () => void;
		onOpenNotificationsModal: () => void;
		onOpenSignOutModal: () => void;
	} = $props();
</script>

<!-- Sidebar lateral en escritorio con modo comprimido/expandido -->
<aside
	class="hidden h-full shrink-0 flex-col border-r border-border bg-background transition-all duration-200 lg:flex {isCollapsed
		? 'w-20'
		: 'w-64 xl:w-72'}"
>
	<!-- Logo, Nombre, Notificaciones y Comprimir -->
	<div class="shrink-0 border-b border-border {isCollapsed ? 'px-2 py-3.5' : 'px-5 py-4'}">
		<div class="flex items-center {isCollapsed ? 'flex-col gap-2' : 'justify-between gap-2'}">
			<div class="flex items-center gap-2.5 min-w-0">
				{#if isCollapsed}
					<button
						type="button"
						onclick={onToggleSidebar}
						title="Expandir barra lateral"
						aria-label="Expandir barra lateral"
						class="group relative flex size-9 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground cursor-pointer"
					>
						<ScanFace
							class="size-7 transition-all duration-200 ease-out opacity-100 scale-100 blur-[0px] group-hover:opacity-0 group-hover:scale-75 group-hover:blur-[4px] group-focus-visible:opacity-0 group-focus-visible:scale-75 group-focus-visible:blur-[4px]"
						/>
						<PanelLeftOpen
							class="size-5 absolute transition-all duration-200 ease-out opacity-0 scale-75 blur-[4px] group-hover:opacity-100 group-hover:scale-100 group-hover:blur-[0px] group-focus-visible:opacity-100 group-focus-visible:scale-100 group-focus-visible:blur-[0px]"
						/>
					</button>
				{:else}
					<div
						class="flex size-9 shrink-0 items-center justify-center text-muted-foreground"
						title="GiveOS"
					>
						<ScanFace class="size-7" />
					</div>
					<p class="truncate text-base font-bold tracking-tight text-foreground">GiveOS</p>
				{/if}
			</div>

			<div class="flex items-center gap-1 shrink-0">
				<button
					type="button"
					onclick={onOpenNotificationsModal}
					title="Notificaciones"
					aria-label="Configurar notificaciones"
					class="relative flex size-9 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground cursor-pointer"
				>
					<Bell class="size-4.5" />
					{#if pushStore.subscribed}
						<span
							class="absolute top-1.5 right-1.5 size-2 rounded-full bg-emerald-500 ring-2 ring-background"
							title="Notificaciones activas"
						></span>
					{/if}
				</button>

				{#if !isCollapsed}
					<button
						type="button"
						onclick={onToggleSidebar}
						title="Comprimir barra lateral"
						aria-label="Comprimir barra lateral"
						class="flex size-9 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground cursor-pointer"
					>
						<PanelLeftClose class="size-4.5" />
					</button>
				{/if}
			</div>
		</div>
	</div>

	<DesktopSidebarNav
		{currentSection}
		{isCollapsed}
		{isAgentsRoute}
		{isLoopRoute}
		{navItems}
		{canOrders}
		{draftOrderCount}
		{liveUnconfirmedCount}
		{liveBusinessUnconfirmedCount}
		{messagesAlertBadgeColor}
	/>

	{#if activeBusiness?.id && canSeeCredits}
		<SidebarCreditsMeter
			businessId={activeBusiness.id}
			collapsed={isCollapsed}
			{canBilling}
		/>
	{/if}

	<DesktopSidebarFooter
		{user}
		{isCollapsed}
		{settingsNavItem}
		{settingsActive}
		{canSettings}
		{isSuperAdmin}
		{userIdentityLabel}
		{roleBadgeLabel}
		{onOpenSignOutModal}
	/>
</aside>
