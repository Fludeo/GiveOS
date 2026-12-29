<script lang="ts">
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import {
		getBusinessOpenStatus,
		parseWeeklySchedule,
		type Business,
		type BusinessRole
	} from '#lib/features/businesses/domain/business.entity';
	import {
		canAccessSection,
		type AppSection,
		type MemberSection
	} from '#lib/features/businesses/domain/permissions';
	import type { AuthUser } from '#lib/features/auth/domain/auth.entity';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import ThemeToggle from '#lib/components/theme-toggle.svelte';
	import { draftOrderStore } from '#lib/features/orders/ui/draft-order.svelte';
	import {
		pushStore,
		syncAppIconBadge
	} from '#lib/features/notifications/ui/push-notifications.svelte';
	import {
		getEffectiveNotificationTopics,
		NOTIFICATION_TOPIC_COLOR_STYLES
	} from '#lib/features/notifications/domain/notification-topic.entity';
	import AssistantDrawer from '#lib/features/mcp/ui/assistant-drawer.svelte';
	import DesktopSidebar from './desktop-sidebar.svelte';
	import MobileBottomDock from './mobile-bottom-dock.svelte';
	import MobileMoreSheet from './mobile-more-sheet.svelte';
	import AppShellModals from './app-shell-modals.svelte';
	import {
		SETTINGS_NAV_ITEM,
		buildMobileMoreItems,
		buildSidebarNavItems,
		isMoreMenuActive
	} from './app-shell-nav';
	import {
		subscribeAppShellAlerts,
		upsertOrRemoveAlert,
		type UnattendedAlertItem
	} from './app-shell-realtime';
	import type { AppShellSection } from './app-shell.types';

	let {
		user,
		activeBusiness,
		businesses: _businesses,
		currentSection,
		title,
		description,
		headerActions,
		hideMobileDock = false,
		hideMobileHeader = false,
		fullBleed = false,
		unconfirmedOrdersCount = 0,
		children
	}: {
		user: AuthUser;
		activeBusiness: Business;
		businesses?: Array<Business & { role: BusinessRole; permissions?: MemberSection[] }>;
		currentSection: AppShellSection;
		title: string;
		description: string;
		headerActions?: Snippet;
		hideMobileDock?: boolean;
		hideMobileHeader?: boolean;
		fullBleed?: boolean;
		unconfirmedOrdersCount?: number;
		children: Snippet;
	} = $props();

	let showScheduleModal = $state(false);
	let showSignOutModal = $state(false);
	let showNotificationsModal = $state(false);
	let showMobileMoreMenu = $state(false);
	let assistantOpen = $state(false);
	let isCollapsed = $state(false);
	let unattendedAlerts = $state<UnattendedAlertItem[]>([]);
	let liveBusinessUnconfirmedCount = $state(0);

	const liveUnconfirmedCount = $derived(unattendedAlerts.length);
	const messagesAlertBadgeColor = $derived.by(() => {
		const latest = unattendedAlerts[0];
		if (!latest) return 'bg-violet-600';
		const topics = getEffectiveNotificationTopics(activeBusiness?.settings);
		const topic = topics.find((t) => t.id === latest.topicId);
		return topic ? NOTIFICATION_TOPIC_COLOR_STYLES[topic.color].dot : 'bg-violet-600';
	});

	// Sincronizar el badge numérico del ícono de la PWA instalada cuando cambian las alertas sin atender
	$effect(() => {
		syncAppIconBadge(liveUnconfirmedCount + liveBusinessUnconfirmedCount);
	});

	$effect(() => {
		void pushStore.init();
	});

	// Suscripción SSE global para alertas de atención humana (comprobantes / pedidos por confirmar) en CUALQUIER pestaña
	$effect(() => {
		if (typeof window === 'undefined' || !activeBusiness?.id) return;

		return subscribeAppShellAlerts(activeBusiness.id, {
			onUnconfirmedSnapshot: (alerts, businessCount) => {
				if (alerts) unattendedAlerts = alerts;
				if (typeof businessCount === 'number') {
					liveBusinessUnconfirmedCount = businessCount;
				}
			},
			onAlertUpdated: (phone, topicId, acknowledged) => {
				unattendedAlerts = upsertOrRemoveAlert(unattendedAlerts, phone, topicId, acknowledged);
			},
			onCustomNotification: (phone, topicId) => {
				if (topicId) {
					unattendedAlerts = upsertOrRemoveAlert(unattendedAlerts, phone, topicId, false);
				}
			}
		});
	});

	$effect(() => {
		if (typeof window !== 'undefined') {
			const saved = localStorage.getItem('giveos_sidebar_collapsed');
			if (saved !== null) {
				isCollapsed = saved === 'true';
			} else if (window.innerWidth < 1280) {
				isCollapsed = true;
			}
		}
	});

	function toggleSidebar() {
		isCollapsed = !isCollapsed;
		if (typeof window !== 'undefined') {
			localStorage.setItem('giveos_sidebar_collapsed', String(isCollapsed));
		}
	}

	$effect(() => {
		if (activeBusiness?.id) {
			draftOrderStore.init(activeBusiness.id);
		}
	});

	const activeMembership = $derived.by(() => {
		const found = _businesses?.find((b) => b.id === activeBusiness?.id);
		return found
			? { role: found.role, permissions: found.permissions ?? [], isActive: true }
			: { role: 'owner' as BusinessRole, permissions: [] as MemberSection[], isActive: true };
	});
	const can = (section: AppSection) => canAccessSection(activeMembership, section);
	const canOrders = $derived(can('orders'));
	const canAssistant = $derived(can('assistant'));
	const canMessages = $derived(can('messages'));
	const canProduction = $derived(can('production'));
	const canPlanning = $derived(can('planning'));
	const canInventory = $derived(can('inventory'));
	const canSettings = $derived(can('settings'));
	const canBilling = $derived(can('billing'));
	const canSeeCredits = $derived(can('settings') || can('assistant'));
	const isSuperAdmin = $derived(
		user.systemRole === 'superadmin' &&
			user.email.toLowerCase() === 'medinaleandron@gmail.com'
	);
	const userIdentityLabel = $derived(
		user.isStaffAccount && user.staffUsername ? `@${user.staffUsername}` : user.email
	);
	const roleBadgeLabel = $derived(
		activeMembership.role === 'owner'
			? 'Dueño'
			: activeMembership.role === 'admin'
				? 'Encargado'
				: 'Operador'
	);
	const draftOrderCount = $derived(draftOrderStore.count);
	const openStatus = $derived(getBusinessOpenStatus(activeBusiness.openingHours));
	const parsedSchedule = $derived(parseWeeklySchedule(activeBusiness.openingHours));
	const isNewOrderRoute = $derived(page.url.pathname.startsWith('/orders/new'));
	const isAgentsRoute = $derived(
		page.url.pathname.startsWith('/ai') || page.url.pathname.startsWith('/messages/agents')
	);
	const isLoopRoute = $derived(page.url.pathname.startsWith('/orders/loop'));
	const shouldHideMobileDock = $derived(hideMobileDock);

	const navItems = $derived(
		buildSidebarNavItems({
			can,
			pathname: page.url.pathname,
			tabParam: page.url.searchParams.get('tab'),
			currentSection,
			isAgentsRoute
		})
	);

	const settingsNavItem = SETTINGS_NAV_ITEM;

	const settingsActive = $derived(
		currentSection === 'settings' || currentSection === 'integrations'
	);

	const mobileMoreItems = $derived(
		buildMobileMoreItems({
			can,
			canSettings,
			isSuperAdmin
		})
	);

	const isProductionDockLayout = $derived(!canOrders && (can('production') || can('planning') || can('inventory')));

	const isMoreMenuSectionActive = $derived(
		isMoreMenuActive({
			currentSection,
			isProductionDockLayout,
			isAgentsRoute
		})
	);
</script>

<div class="flex h-screen h-dvh w-full overflow-hidden bg-muted/20">
	<DesktopSidebar
		{user}
		{activeBusiness}
		{currentSection}
		{isCollapsed}
		{isAgentsRoute}
		{isLoopRoute}
		{navItems}
		{settingsNavItem}
		{settingsActive}
		{canOrders}
		{canSettings}
		{canBilling}
		{canSeeCredits}
		{isSuperAdmin}
		{draftOrderCount}
		{liveUnconfirmedCount}
		{liveBusinessUnconfirmedCount}
		{messagesAlertBadgeColor}
		{userIdentityLabel}
		{roleBadgeLabel}
		onToggleSidebar={toggleSidebar}
		onOpenNotificationsModal={() => (showNotificationsModal = true)}
		onOpenSignOutModal={() => (showSignOutModal = true)}
	/>

	<!-- Contenedor Derecho: Encabezado compacto (solo título 1 línea en mobile, oculto si hideMobileHeader) + Contenido -->
	<div class="flex h-full min-w-0 flex-1 flex-col {fullBleed ? 'overflow-hidden' : 'overflow-y-auto'}">
		<header class="shrink-0 border-b border-border bg-background pt-[env(safe-area-inset-top)] {hideMobileHeader ? 'hidden lg:block' : ''}">
			<div class="flex items-center justify-between gap-2 sm:gap-3 {fullBleed ? 'px-3 py-2 lg:px-5 lg:py-2.5' : 'px-3 py-2 sm:px-5 lg:px-8 lg:py-2.5'}">
				<div class="min-w-0 flex-1">
					<h1 class="truncate text-base sm:text-lg font-bold tracking-tight text-foreground">{title}</h1>
				</div>

				<div class="flex items-center justify-end gap-1.5 sm:gap-2.5 shrink-0">
					{#if headerActions}
						{@render headerActions()}
					{/if}
					{#if canAssistant && currentSection !== 'assistant'}
						<button
							type="button"
							onclick={() => (assistantOpen = !assistantOpen)}
							aria-label={assistantOpen ? 'Cerrar Asistente IA' : 'Abrir Asistente IA'}
							aria-expanded={assistantOpen}
							title="Asistente IA"
							class="flex size-9 shrink-0 items-center justify-center rounded-xl border transition-colors lg:hidden cursor-pointer {assistantOpen
								? 'border-primary bg-primary text-primary-foreground shadow-xs'
								: 'border-border bg-muted/40 text-primary hover:bg-primary/10'}"
						>
							<Sparkles class="size-4" />
						</button>
					{/if}
					{#if headerActions}
						<div class="hidden h-5 w-px bg-border lg:block"></div>
					{/if}
					<div class="hidden lg:block">
						<ThemeToggle />
					</div>
				</div>
			</div>
		</header>

		<!-- Contenido principal de la página (con espaciado inferior para el Bottom Dock en mobile) -->
		{#if fullBleed}
			<main class="flex w-full flex-1 min-h-0 flex-col overflow-hidden {hideMobileHeader ? 'pt-[env(safe-area-inset-top)] lg:pt-0' : ''} {shouldHideMobileDock ? 'pb-0' : 'pb-[calc(4rem+env(safe-area-inset-bottom))] lg:pb-0'}">
				{@render children()}
			</main>
		{:else}
			<main class="w-full flex-1 space-y-4 sm:space-y-6 px-2 sm:px-5 lg:px-8 {hideMobileHeader ? 'pt-[calc(0.5rem+env(safe-area-inset-top))] lg:py-6' : 'pt-3 sm:pt-4 lg:py-6'} {shouldHideMobileDock ? 'pb-8' : 'pb-28'}">
				{@render children()}
			</main>
		{/if}
	</div>

	<!-- Bottom Dock de Navegación Mobile (< lg): dinámico por permisos y oculto en vistas dedicadas (POS, Chat) -->
	{#if !shouldHideMobileDock}
		<MobileBottomDock
			{currentSection}
			{isNewOrderRoute}
			{isLoopRoute}
			{isAgentsRoute}
			{canOrders}
			{canMessages}
			{canAssistant}
			{canProduction}
			{canPlanning}
			{canInventory}
			{isProductionDockLayout}
			{isMoreMenuSectionActive}
			{showMobileMoreMenu}
			{assistantOpen}
			{draftOrderCount}
			{liveUnconfirmedCount}
			{liveBusinessUnconfirmedCount}
			{messagesAlertBadgeColor}
			onToggleMoreMenu={() => (showMobileMoreMenu = true)}
			onToggleAssistant={() => (assistantOpen = !assistantOpen)}
		/>
	{/if}
</div>

<MobileMoreSheet
	bind:open={showMobileMoreMenu}
	{activeBusiness}
	{user}
	{userIdentityLabel}
	{roleBadgeLabel}
	{openStatus}
	{currentSection}
	{isAgentsRoute}
	{mobileMoreItems}
	onOpenScheduleModal={() => (showScheduleModal = true)}
	onOpenNotificationsModal={() => (showNotificationsModal = true)}
	onOpenSignOutModal={() => (showSignOutModal = true)}
/>

<AppShellModals
	bind:showScheduleModal
	bind:showSignOutModal
	bind:showNotificationsModal
	{activeBusiness}
	{userIdentityLabel}
	{openStatus}
	{parsedSchedule}
	{canSettings}
/>

{#if activeBusiness?.id && currentSection !== 'assistant' && canAssistant}
	<AssistantDrawer
		businessId={activeBusiness.id}
		sidebarCollapsed={isCollapsed}
		bind:isOpen={assistantOpen}
		hideMobileTrigger={true}
		currencySymbol={activeBusiness.settings?.currencySymbol || '$'}
	/>
{/if}
