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
	import LayoutDashboard from '@lucide/svelte/icons/layout-dashboard';
	import ShoppingBag from '@lucide/svelte/icons/shopping-bag';
	import Package from '@lucide/svelte/icons/package';
	import MessageSquare from '@lucide/svelte/icons/message-square';
	import Settings from '@lucide/svelte/icons/settings';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import Tag from '@lucide/svelte/icons/tag';
	import GraphHub from '@lucide/svelte/icons/graph-hub';
	import Flame from '@lucide/svelte/icons/flame';
	import DollarSign from '@lucide/svelte/icons/dollar-sign';
	import Boxes from '@lucide/svelte/icons/boxes';
	import Factory from '@lucide/svelte/icons/factory';
	import Bot from '@lucide/svelte/icons/bot';
	import Users from '@lucide/svelte/icons/users';
	import Shield from '@lucide/svelte/icons/shield';
	import Coins from '@lucide/svelte/icons/coins';
	import ThemeToggle from '#lib/components/theme-toggle.svelte';
	import { toast } from '#lib/components/ui/toast';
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
	let unattendedAlerts = $state<Array<{ phone: string; topicId: string }>>([]);
	let liveBusinessUnconfirmedCount = $state(0);

	const liveUnconfirmedCount = $derived(unattendedAlerts.length);
	const messagesAlertBadgeColor = $derived.by(() => {
		const latest = unattendedAlerts[0];
		if (!latest) return 'bg-violet-600';
		const topics = getEffectiveNotificationTopics(activeBusiness?.settings);
		const topic = topics.find((t) => t.id === latest.topicId);
		return topic ? NOTIFICATION_TOPIC_COLOR_STYLES[topic.color].dot : 'bg-violet-600';
	});

	function normalizeAlertPhone(phone: string): string {
		return String(phone || '').replace(/\D/g, '') || String(phone || '').trim();
	}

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

		const es = new EventSource(`/api/realtime?business=${activeBusiness.id}`);

		es.addEventListener('whatsapp:unconfirmed_count', (e) => {
			try {
				const payload = JSON.parse(e.data);
				if (Array.isArray(payload.unattendedAlerts)) {
					unattendedAlerts = payload.unattendedAlerts;
				}
				if (typeof payload.businessCount === 'number') {
					liveBusinessUnconfirmedCount = Math.max(0, payload.businessCount);
				}
			} catch (_) {}
		});

		es.addEventListener('whatsapp:alert_updated', (e) => {
			try {
				const payload = JSON.parse(e.data);
				const normPhone = normalizeAlertPhone(payload.phone);
				if (!normPhone) return;
				const filtered = unattendedAlerts.filter(
					(a) => normalizeAlertPhone(a.phone) !== normPhone
				);
				if (payload.topicId && !payload.acknowledgedAt) {
					unattendedAlerts = [
						{ phone: String(payload.phone), topicId: String(payload.topicId) },
						...filtered
					];
				} else {
					unattendedAlerts = filtered;
				}
			} catch (_) {}
		});

		es.addEventListener('whatsapp:custom_notification', (e) => {
			try {
				const payload = JSON.parse(e.data);
				const normPhone = normalizeAlertPhone(payload.phone);
				if (normPhone && payload.topicId) {
					const filtered = unattendedAlerts.filter(
						(a) => normalizeAlertPhone(a.phone) !== normPhone
					);
					unattendedAlerts = [
						{ phone: String(payload.phone), topicId: String(payload.topicId) },
						...filtered
					];
				}
				const label = String(payload.senderName || payload.phone || 'Un cliente');
				const topicName = String(payload.topicName || 'Alerta');
				const message = String(payload.message || '');
				if (payload.priority === 'high') {
					try {
						const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
						if (AudioCtx) {
							const ctx = new AudioCtx();
							[660, 880].forEach((freq, idx) => {
								const osc = ctx.createOscillator();
								const gain = ctx.createGain();
								osc.type = 'sine';
								osc.frequency.value = freq;
								gain.gain.value = 0.08;
								osc.connect(gain);
								gain.connect(ctx.destination);
								const start = ctx.currentTime + idx * 0.14;
								osc.start(start);
								osc.stop(start + 0.12);
							});
						}
					} catch (_) {}
					toast.warning(`${topicName} · ${label}`, message);
				} else {
					toast.info(`${topicName} · ${label}`, message);
				}
			} catch (_) {}
		});

		return () => {
			es.close();
		};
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

	const navItems = $derived.by(() => {
		const rawItems = [
			...(can('messages')
				? [
						{
							id: 'messages' as const,
							group: 'operations' as const,
							label: 'Mensajes',
							mobileLabel: 'Mensajes',
							href: '/messages',
							icon: MessageSquare,
							isActive: currentSection === 'messages' && !isAgentsRoute
						}
					]
				: []),
			...(can('dashboard')
				? [
						{
							id: 'dashboard' as const,
							group: 'management' as const,
							label: 'Dashboard',
							mobileLabel: 'Inicio',
							href: '/dashboard',
							icon: LayoutDashboard
						}
					]
				: []),
			...(() => {
				const subs = [
					...(can('orders')
						? [
								{
									label: 'Órdenes',
									href: '/orders',
									icon: ShoppingBag,
									active:
										page.url.pathname === '/orders' &&
										page.url.searchParams.get('tab') !== 'forecast' &&
										page.url.searchParams.get('tab') !== 'loop'
								}
							]
						: []),
					...(can('products')
						? [
								{
									label: 'Productos',
									href: '/products',
									icon: Tag,
									active: page.url.pathname.startsWith('/products')
								}
							]
						: []),
					...(can('customers')
						? [
								{
									label: 'Clientes',
									href: '/customers',
									icon: Users,
									active: page.url.pathname.startsWith('/customers')
								}
							]
						: [])
				];
				if (subs.length === 0) return [];
				return [
					{
						id: 'orders' as const,
						group: 'management' as const,
						label: 'Ventas',
						mobileLabel: 'Órdenes',
						href: subs[0].href,
						icon: DollarSign,
						isActive:
							currentSection === 'orders' ||
							currentSection === 'products' ||
							currentSection === 'customers',
						subItems: subs
					}
				];
			})(),
			...(() => {
				const hasProduction = can('production');
				const hasPlanning = can('planning');
				if (!hasProduction && !hasPlanning) return [];
				if (hasProduction && hasPlanning) {
					return [
						{
							id: 'production' as const,
							group: 'management' as const,
							label: 'Producción',
							mobileLabel: 'Producción',
							href: '/production',
							icon: Factory,
							isActive: currentSection === 'production' || currentSection === 'planning',
							subItems: [
								{
									label: 'Demanda y Planificación',
									href: '/planning',
									icon: Boxes,
									active: page.url.pathname.startsWith('/planning')
								},
								{
									label: 'Órdenes de Producción',
									href: '/production',
									icon: Factory,
									active: page.url.pathname.startsWith('/production')
								}
							]
						}
					];
				}
				if (hasProduction) {
					return [
						{
							id: 'production' as const,
							group: 'management' as const,
							label: 'Producción',
							mobileLabel: 'Producción',
							href: '/production',
							icon: Factory,
							isActive: currentSection === 'production'
						}
					];
				}
				return [
					{
						id: 'planning' as const,
						group: 'management' as const,
						label: 'Demanda y Planificación',
						mobileLabel: 'Demanda',
						href: '/planning',
						icon: Boxes,
						isActive: currentSection === 'planning'
					}
				];
			})(),
			...(() => {
				const hasInventory = can('inventory');
				if (!hasInventory) return [];
				const subs = [
					{
						label: 'Stock',
						href: '/inventory/stock',
						icon: Package,
						active:
							page.url.pathname.startsWith('/inventory/stock') ||
							page.url.pathname === '/inventory'
					},
					{
						label: 'Recetas',
						href: '/inventory/recipes',
						icon: GraphHub,
						active: page.url.pathname.startsWith('/inventory/recipes')
					},
					{
						label: 'Costos Operativos',
						href: '/inventory/costs',
						icon: Coins,
						active: page.url.pathname.startsWith('/inventory/costs')
					},
					{
						label: 'Mermas',
						href: '/inventory/losses',
						icon: Flame,
						active: page.url.pathname.startsWith('/inventory/losses')
					}
				];
				return [
					{
						id: 'inventory' as const,
						group: 'management' as const,
						label: 'Inventario',
						mobileLabel: 'Inventario',
						href: '/inventory/stock',
						icon: Package,
						isActive: currentSection === 'inventory' || currentSection === 'recipes',
						subItems: subs
					}
				];
			})(),
			...(can('agents')
				? [
						{
							id: 'ai' as const,
							group: 'automation' as const,
							label: 'Agentes y Flujos',
							mobileLabel: 'IA',
							href: '/ai/flows',
							icon: Bot,
							isActive: currentSection === 'ai' || isAgentsRoute,
							subItems: [
								{
									label: 'Flujos',
									href: '/ai/flows',
									icon: Bot,
									active:
										page.url.pathname.startsWith('/ai/flows') || page.url.pathname === '/ai'
								},
								{
									label: 'Bot Config',
									href: '/ai/config',
									icon: Settings,
									active: page.url.pathname.startsWith('/ai/config')
								}
							]
						}
					]
				: [])
		];
		return rawItems;
	});

	const settingsNavItem = {
		id: 'settings' as const,
		label: 'Configuración',
		mobileLabel: 'Ajustes',
		href: '/settings',
		icon: Settings
	};

	const settingsActive = $derived(
		currentSection === 'settings' || currentSection === 'integrations'
	);

	const mobileMoreItems = $derived([
		...(can('dashboard')
			? [
					{
						id: 'dashboard' as const,
						label: 'Dashboard',
						mobileLabel: 'Inicio',
						href: '/dashboard',
						icon: LayoutDashboard
					}
				]
			: []),
		...(can('products')
			? [
					{
						id: 'products' as const,
						label: 'Catálogo de Productos',
						mobileLabel: 'Productos',
						href: '/products',
						icon: Tag
					}
				]
			: []),
		...(can('customers')
			? [
					{
						id: 'customers' as const,
						label: 'Clientes',
						mobileLabel: 'Clientes',
						href: '/customers',
						icon: Users
					}
				]
			: []),
		...(can('production')
			? [
					{
						id: 'production' as const,
						label: 'Órdenes de Producción',
						mobileLabel: 'Producción',
						href: '/production',
						icon: Factory
					}
				]
			: []),
		...(can('planning')
			? [
					{
						id: 'planning' as const,
						label: 'Demanda y Planificación',
						mobileLabel: 'Demanda',
						href: '/planning',
						icon: Boxes
					}
				]
			: []),
		...(can('inventory')
			? [
					{
						id: 'inventory' as const,
						label: 'Inventario',
						mobileLabel: 'Inventario',
						href: '/inventory',
						icon: Package
					}
				]
			: []),
		...(can('agents')
			? [
					{
						id: 'agents' as const,
						label: 'Agentes y Flujos',
						mobileLabel: 'Agentes',
						href: '/ai/flows',
						icon: Bot
					}
				]
			: []),
		...(canSettings ? [settingsNavItem] : []),
		...(isSuperAdmin
			? [
					{
						id: 'admin' as const,
						label: 'SuperAdmin',
						mobileLabel: 'Admin',
						href: '/admin',
						icon: Shield
					}
				]
			: [])
	]);

	const isProductionDockLayout = $derived(!canOrders && (can('production') || can('planning') || can('inventory')));

	const isMoreMenuSectionActive = $derived(
		currentSection === 'dashboard' ||
			currentSection === 'products' ||
			currentSection === 'customers' ||
			(!isProductionDockLayout &&
				(currentSection === 'inventory' ||
					currentSection === 'planning' ||
					currentSection === 'production' ||
					currentSection === 'recipes')) ||
			currentSection === 'assistant' ||
			currentSection === 'settings' ||
			currentSection === 'integrations' ||
			currentSection === 'ai' ||
			isAgentsRoute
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
