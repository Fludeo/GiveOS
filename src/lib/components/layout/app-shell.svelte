<script lang="ts">
	import type { Snippet } from 'svelte';
	import { enhance } from '$app/forms';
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
	import { Button } from '#lib/components/ui/button';
	import { Badge } from '#lib/components/ui/badge';
	import ScanFace from '@lucide/svelte/icons/scan-face';
	import LayoutDashboard from '@lucide/svelte/icons/layout-dashboard';
	import ShoppingBag from '@lucide/svelte/icons/shopping-bag';
	import ShoppingCart from '@lucide/svelte/icons/shopping-cart';
	import Package from '@lucide/svelte/icons/package';
	import Blocks from '@lucide/svelte/icons/blocks';
	import MessageSquare from '@lucide/svelte/icons/message-square';
	import Settings from '@lucide/svelte/icons/settings';
	import Store from '@lucide/svelte/icons/store';
	import LogOut from '@lucide/svelte/icons/log-out';
	import Phone from '@lucide/svelte/icons/phone';
	import Clock from '@lucide/svelte/icons/clock';
	import Plus from '@lucide/svelte/icons/plus';
	import Zap from '@lucide/svelte/icons/zap';
	import Repeat from '@lucide/svelte/icons/repeat';
	import X from '@lucide/svelte/icons/x';
	import PanelLeftClose from '@lucide/svelte/icons/panel-left-close';
	import PanelLeftOpen from '@lucide/svelte/icons/panel-left-open';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Tag from '@lucide/svelte/icons/tag';
	import GraphHub from '@lucide/svelte/icons/graph-hub';
	import Flame from '@lucide/svelte/icons/flame';
	import DollarSign from '@lucide/svelte/icons/dollar-sign';
	import Boxes from '@lucide/svelte/icons/boxes';
	import Factory from '@lucide/svelte/icons/factory';
	import Bot from '@lucide/svelte/icons/bot';
	import Bell from '@lucide/svelte/icons/bell';
	import Users from '@lucide/svelte/icons/users';
	import Shield from '@lucide/svelte/icons/shield';
	import CreditCard from '@lucide/svelte/icons/credit-card';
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
	import PushSettingsCard from '#lib/features/notifications/ui/push-settings-card.svelte';
	import AssistantDrawer from '#lib/features/mcp/ui/assistant-drawer.svelte';
	import SidebarCreditsMeter from '#lib/features/ai/ui/sidebar-credits-meter.svelte';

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
		currentSection:
			| 'dashboard'
			| 'orders'
			| 'products'
			| 'customers'
			| 'recipes'
			| 'inventory'
			| 'planning'
			| 'production'
			| 'assistant'
			| 'settings'
			| 'integrations'
			| 'plan'
			| 'messages';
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
	let isSigningOut = $state(false);
	let isCollapsed = $state(false);
	let unattendedAlerts = $state<Array<{ phone: string; topicId: string }>>([]);
	let liveBusinessUnconfirmedCount = $state(0);
	let collapsedFlyoutId = $state<string | null>(null);
	let collapsedFlyoutTop = $state(96);
	let openGroupId = $state<string | null>('orders');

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
	const isAgentsRoute = $derived(page.url.pathname.startsWith('/messages/agents'));
	const isLoopRoute = $derived(
		page.url.pathname === '/orders' && page.url.searchParams.get('tab') === 'loop'
	);
	const shouldHideMobileDock = $derived(hideMobileDock);

	$effect(() => {
		const _path = page.url.pathname;
		const _search = page.url.search;
		if (!isCollapsed || _path || _search) {
			collapsedFlyoutId = null;
		}
	});

	$effect(() => {
		if (currentSection === 'orders' || currentSection === 'products' || currentSection === 'customers') {
			openGroupId = 'orders';
		} else if (currentSection === 'production' || currentSection === 'planning') {
			openGroupId = 'production';
		} else if (currentSection === 'inventory' || currentSection === 'recipes') {
			openGroupId = 'inventory';
		} else if (currentSection === 'assistant' || isAgentsRoute) {
			openGroupId = 'ai';
		}
	});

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
						href: '/inventory?tab=stock',
						icon: Package,
						active:
							page.url.pathname === '/inventory' &&
							(page.url.searchParams.get('tab') === 'stock' ||
								(!page.url.searchParams.get('tab') && !page.url.searchParams.get('item')))
					},
					{
						label: 'Recetas',
						href: '/inventory?tab=recipes',
						icon: GraphHub,
						active:
							page.url.pathname === '/inventory' &&
							(page.url.searchParams.get('tab') === 'recipes' ||
								page.url.searchParams.get('tab') === 'bom' ||
								Boolean(page.url.searchParams.get('item')))
					},
					{
						label: 'Costos Operativos',
						href: '/inventory?tab=costs',
						icon: Coins,
						active:
							page.url.pathname === '/inventory' &&
							page.url.searchParams.get('tab') === 'costs'
					},
					{
						label: 'Mermas',
						href: '/inventory?tab=losses',
						icon: Flame,
						active:
							page.url.pathname === '/inventory' &&
							page.url.searchParams.get('tab') === 'losses'
					}
				];
				return [
					{
						id: 'inventory' as const,
						group: 'management' as const,
						label: 'Inventario',
						mobileLabel: 'Inventario',
						href: '/inventory',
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
							href: '/messages/agents',
							icon: Bot,
							isActive: isAgentsRoute,
							subItems: [
								{
									label: 'Flujos',
									href: '/messages/agents',
									icon: Bot,
									active: isAgentsRoute && page.url.searchParams.get('tab') !== 'personality'
								},
								{
									label: 'Bot Config',
									href: '/messages/agents?tab=personality',
									icon: Settings,
									active: isAgentsRoute && page.url.searchParams.get('tab') === 'personality'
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
						href: '/messages/agents',
						icon: Bot
					}
				]
			: []),
		...(canSettings ? [settingsNavItem] : []),
		...(canBilling
			? [
					{
						id: 'plan' as const,
						label: 'Mi Plan y Créditos',
						mobileLabel: 'Plan',
						href: '/plan',
						icon: CreditCard
					}
				]
			: []),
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
			currentSection === 'plan' ||
			(!isProductionDockLayout &&
				(currentSection === 'inventory' ||
					currentSection === 'planning' ||
					currentSection === 'production' ||
					currentSection === 'recipes')) ||
			currentSection === 'assistant' ||
			currentSection === 'settings' ||
			currentSection === 'integrations' ||
			isAgentsRoute
	);
</script>

<div class="flex h-screen h-dvh w-full overflow-hidden bg-muted/20">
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
							onclick={toggleSidebar}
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
						onclick={() => (showNotificationsModal = true)}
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
							onclick={toggleSidebar}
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
						href="/orders?tab=loop"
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
						href="/orders?tab=loop"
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

		{#if activeBusiness?.id && canSeeCredits}
			<SidebarCreditsMeter
				businessId={activeBusiness.id}
				collapsed={isCollapsed}
				canBilling={canBilling}
			/>
		{/if}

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

			{#if canBilling}
				<a
					href="/plan"
					title="Mi Plan y Créditos"
					class="flex items-center gap-3 rounded-xl py-2 text-sm transition-colors {isCollapsed
						? 'justify-center px-0'
						: 'px-3.5'} {currentSection === 'plan'
						? 'bg-muted font-semibold text-foreground'
						: 'font-medium text-muted-foreground hover:bg-muted/60 hover:text-foreground'}"
				>
					<CreditCard
						class="size-4 shrink-0"
						strokeWidth={currentSection === 'plan' ? 2.25 : 2}
					/>
					{#if !isCollapsed}
						<span class="truncate flex-1">Mi Plan</span>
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
						onclick={() => (showSignOutModal = true)}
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
						onclick={() => (showSignOutModal = true)}
					>
						<LogOut class="size-4" />
					</Button>
				</div>
			{/if}
		</div>
	</aside>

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
		{@const ordersActive = currentSection === 'orders' && !isNewOrderRoute && !isLoopRoute}
		{@const messagesActive = currentSection === 'messages' && !isAgentsRoute}
		{@const productionActive = currentSection === 'production'}
		{@const planningActive = currentSection === 'planning'}
		{@const inventoryActive = currentSection === 'inventory' || currentSection === 'recipes'}
		<nav
			aria-label="Navegación principal móvil"
			class="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_20px_-4px_rgba(0,0,0,0.08)] lg:hidden"
		>
			<div class="mx-auto flex h-16 max-w-lg items-center justify-around px-1.5">
				{#if canOrders}
					<!-- 1. Órdenes -->
					<a
						href="/orders"
						class="group flex min-w-0 flex-1 flex-col items-center justify-center gap-1 py-1.5 text-center transition-colors {ordersActive
							? 'text-primary'
							: 'text-muted-foreground hover:text-foreground'}"
					>
						<div
							class="relative flex h-7 w-11 items-center justify-center rounded-full transition-colors {ordersActive
								? 'bg-primary/12 text-primary'
								: 'group-hover:bg-muted/60'}"
						>
							<ShoppingBag class="size-4.5 shrink-0" />
							{#if liveBusinessUnconfirmedCount > 0}
								<span
									class="absolute -top-0.5 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-violet-600 px-1 text-[9px] font-bold leading-none text-white ring-2 ring-background shadow-xs"
								>
									{liveBusinessUnconfirmedCount > 9 ? '9+' : liveBusinessUnconfirmedCount}
								</span>
							{/if}
						</div>
						<span class="text-[10px] leading-none {ordersActive ? 'font-bold' : 'font-medium'}">
							Órdenes
						</span>
					</a>

					<!-- 2. Flujo Operativo -->
					<a
						href="/orders?tab=loop"
						class="group flex min-w-0 flex-1 flex-col items-center justify-center gap-1 py-1.5 text-center transition-colors {isLoopRoute
							? 'text-primary'
							: 'text-muted-foreground hover:text-foreground'}"
					>
						<div
							class="relative flex h-7 w-11 items-center justify-center rounded-full transition-colors {isLoopRoute
								? 'bg-primary/12 text-primary'
								: 'group-hover:bg-muted/60'}"
						>
							<Repeat class="size-4.5 shrink-0" />
						</div>
						<span class="text-[10px] leading-none {isLoopRoute ? 'font-bold' : 'font-medium'}">
							Flujo
						</span>
					</a>

					<!-- 3. Botón Central Destacado: Nueva Orden (POS) -->
					<div class="flex min-w-0 flex-1 flex-col items-center justify-center">
						<a
							href="/orders/new"
							aria-label="Nueva Orden"
							title={draftOrderCount > 0 ? `Continuar Orden (${draftOrderCount} prod.)` : 'Nueva Orden'}
							class="group relative -mt-6 flex flex-col items-center justify-center focus-visible:outline-none"
						>
							<div
								class="relative flex size-13 items-center justify-center rounded-2xl shadow-lg ring-4 ring-background transition-all duration-150 group-active:scale-95 {isNewOrderRoute
									? 'bg-primary text-primary-foreground shadow-primary/30'
									: 'bg-primary text-primary-foreground hover:brightness-95'}"
							>
								<ShoppingCart class="size-5.5 stroke-[2.25]" />
								{#if draftOrderCount > 0}
									<span
										class="absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full bg-tertiary text-tertiary-foreground text-[10px] font-bold shadow-sm ring-2 ring-background"
									>
										{draftOrderCount > 9 ? '9+' : draftOrderCount}
									</span>
								{/if}
							</div>
							<span
								class="mt-1 text-[10px] leading-none font-bold tracking-tight {isNewOrderRoute
									? 'text-primary'
									: 'text-foreground'}"
							>
								{draftOrderCount > 0 ? 'Carrito' : 'Vender'}
							</span>
						</a>
					</div>

					<!-- 4. Mensajes (o Producción / Inventario si el rol no tiene Mensajes) -->
					{#if canMessages}
						<a
							href="/messages"
							class="group flex min-w-0 flex-1 flex-col items-center justify-center gap-1 py-1.5 text-center transition-colors {messagesActive
								? 'text-primary'
								: 'text-muted-foreground hover:text-foreground'}"
						>
							<div
								class="relative flex h-7 w-11 items-center justify-center rounded-full transition-colors {messagesActive
									? 'bg-primary/12 text-primary'
									: 'group-hover:bg-muted/60'}"
							>
								<MessageSquare class="size-4.5 shrink-0" />
								{#if liveUnconfirmedCount > 0}
									<span
										class="absolute -top-0.5 right-1 flex h-4 min-w-4 items-center justify-center rounded-full {messagesAlertBadgeColor} px-1 text-[9px] font-bold leading-none text-white ring-2 ring-background shadow-xs"
									>
										{liveUnconfirmedCount > 9 ? '9+' : liveUnconfirmedCount}
									</span>
								{/if}
							</div>
							<span class="text-[10px] leading-none {messagesActive ? 'font-bold' : 'font-medium'}">
								Mensajes
							</span>
						</a>
					{:else if can('production')}
						<a
							href="/production"
							class="group flex min-w-0 flex-1 flex-col items-center justify-center gap-1 py-1.5 text-center transition-colors {productionActive
								? 'text-primary'
								: 'text-muted-foreground hover:text-foreground'}"
						>
							<div
								class="relative flex h-7 w-11 items-center justify-center rounded-full transition-colors {productionActive
									? 'bg-primary/12 text-primary'
									: 'group-hover:bg-muted/60'}"
							>
								<Factory class="size-4.5 shrink-0" />
							</div>
							<span class="text-[10px] leading-none {productionActive ? 'font-bold' : 'font-medium'}">
								Producción
							</span>
						</a>
					{:else if can('inventory')}
						<a
							href="/inventory"
							class="group flex min-w-0 flex-1 flex-col items-center justify-center gap-1 py-1.5 text-center transition-colors {inventoryActive
								? 'text-primary'
								: 'text-muted-foreground hover:text-foreground'}"
						>
							<div
								class="relative flex h-7 w-11 items-center justify-center rounded-full transition-colors {inventoryActive
									? 'bg-primary/12 text-primary'
									: 'group-hover:bg-muted/60'}"
							>
								<Package class="size-4.5 shrink-0" />
							</div>
							<span class="text-[10px] leading-none {inventoryActive ? 'font-bold' : 'font-medium'}">
								Inventario
							</span>
						</a>
					{/if}
				{:else if isProductionDockLayout}
					<!-- Dock operativo para roles de Cocina / Producción / Stock -->
					{#if can('production')}
						<a
							href="/production"
							class="group flex min-w-0 flex-1 flex-col items-center justify-center gap-1 py-1.5 text-center transition-colors {productionActive
								? 'text-primary'
								: 'text-muted-foreground hover:text-foreground'}"
						>
							<div
								class="relative flex h-7 w-11 items-center justify-center rounded-full transition-colors {productionActive
									? 'bg-primary/12 text-primary'
									: 'group-hover:bg-muted/60'}"
							>
								<Factory class="size-4.5 shrink-0" />
							</div>
							<span class="text-[10px] leading-none {productionActive ? 'font-bold' : 'font-medium'}">
								Producción
							</span>
						</a>
					{/if}
					{#if can('planning')}
						<a
							href="/planning"
							class="group flex min-w-0 flex-1 flex-col items-center justify-center gap-1 py-1.5 text-center transition-colors {planningActive
								? 'text-primary'
								: 'text-muted-foreground hover:text-foreground'}"
						>
							<div
								class="relative flex h-7 w-11 items-center justify-center rounded-full transition-colors {planningActive
									? 'bg-primary/12 text-primary'
									: 'group-hover:bg-muted/60'}"
							>
								<Boxes class="size-4.5 shrink-0" />
							</div>
							<span class="text-[10px] leading-none {planningActive ? 'font-bold' : 'font-medium'}">
								Plan
							</span>
						</a>
					{/if}
					{#if can('inventory')}
						<a
							href="/inventory"
							class="group flex min-w-0 flex-1 flex-col items-center justify-center gap-1 py-1.5 text-center transition-colors {inventoryActive
								? 'text-primary'
								: 'text-muted-foreground hover:text-foreground'}"
						>
							<div
								class="relative flex h-7 w-11 items-center justify-center rounded-full transition-colors {inventoryActive
									? 'bg-primary/12 text-primary'
									: 'group-hover:bg-muted/60'}"
							>
								<Package class="size-4.5 shrink-0" />
							</div>
							<span class="text-[10px] leading-none {inventoryActive ? 'font-bold' : 'font-medium'}">
								Stock
							</span>
						</a>
					{/if}
					{#if canMessages}
						<a
							href="/messages"
							class="group flex min-w-0 flex-1 flex-col items-center justify-center gap-1 py-1.5 text-center transition-colors {messagesActive
								? 'text-primary'
								: 'text-muted-foreground hover:text-foreground'}"
						>
							<div
								class="relative flex h-7 w-11 items-center justify-center rounded-full transition-colors {messagesActive
									? 'bg-primary/12 text-primary'
									: 'group-hover:bg-muted/60'}"
							>
								<MessageSquare class="size-4.5 shrink-0" />
								{#if liveUnconfirmedCount > 0}
									<span
										class="absolute -top-0.5 right-1 flex h-4 min-w-4 items-center justify-center rounded-full {messagesAlertBadgeColor} px-1 text-[9px] font-bold leading-none text-white ring-2 ring-background shadow-xs"
									>
										{liveUnconfirmedCount > 9 ? '9+' : liveUnconfirmedCount}
									</span>
								{/if}
							</div>
							<span class="text-[10px] leading-none {messagesActive ? 'font-bold' : 'font-medium'}">
								Mensajes
							</span>
						</a>
					{/if}
				{:else}
					{#if canMessages}
						<a
							href="/messages"
							class="group flex min-w-0 flex-1 flex-col items-center justify-center gap-1 py-1.5 text-center transition-colors {messagesActive
								? 'text-primary'
								: 'text-muted-foreground hover:text-foreground'}"
						>
							<div
								class="relative flex h-7 w-11 items-center justify-center rounded-full transition-colors {messagesActive
									? 'bg-primary/12 text-primary'
									: 'group-hover:bg-muted/60'}"
							>
								<MessageSquare class="size-4.5 shrink-0" />
								{#if liveUnconfirmedCount > 0}
									<span
										class="absolute -top-0.5 right-1 flex h-4 min-w-4 items-center justify-center rounded-full {messagesAlertBadgeColor} px-1 text-[9px] font-bold leading-none text-white ring-2 ring-background shadow-xs"
									>
										{liveUnconfirmedCount > 9 ? '9+' : liveUnconfirmedCount}
									</span>
								{/if}
							</div>
							<span class="text-[10px] leading-none {messagesActive ? 'font-bold' : 'font-medium'}">
								Mensajes
							</span>
						</a>
					{/if}
					{#if canAssistant}
						<button
							type="button"
							onclick={() => (assistantOpen = !assistantOpen)}
							class="group flex min-w-0 flex-1 flex-col items-center justify-center gap-1 py-1.5 text-center transition-colors cursor-pointer {assistantOpen
								? 'text-primary'
								: 'text-muted-foreground hover:text-foreground'}"
						>
							<div
								class="relative flex h-7 w-11 items-center justify-center rounded-full transition-colors {assistantOpen
									? 'bg-primary/12 text-primary'
									: 'group-hover:bg-muted/60'}"
							>
								<Sparkles class="size-4.5 shrink-0" />
							</div>
							<span class="text-[10px] leading-none {assistantOpen ? 'font-bold' : 'font-medium'}">
								Asistente
							</span>
						</button>
					{/if}
				{/if}

				<!-- 5. Más opciones (3 puntos) -->
				<button
					type="button"
					onclick={() => (showMobileMoreMenu = true)}
					aria-label="Más secciones y opciones"
					aria-expanded={showMobileMoreMenu}
					class="group flex min-w-0 flex-1 flex-col items-center justify-center gap-1 py-1.5 text-center transition-colors cursor-pointer {showMobileMoreMenu ||
					isMoreMenuSectionActive
						? 'text-primary'
						: 'text-muted-foreground hover:text-foreground'}"
				>
					<div
						class="relative flex h-7 w-11 items-center justify-center rounded-full transition-colors {showMobileMoreMenu ||
						isMoreMenuSectionActive
							? 'bg-primary/12 text-primary'
							: 'group-hover:bg-muted/60'}"
					>
						<Ellipsis class="size-5 shrink-0" />
					</div>
					<span
						class="text-[10px] leading-none {showMobileMoreMenu || isMoreMenuSectionActive
							? 'font-bold'
							: 'font-medium'}"
					>
						Más
					</span>
				</button>
			</div>
		</nav>
	{/if}
</div>

<!-- Hoja inferior (Bottom Sheet) de Más Opciones en Mobile -->
{#if showMobileMoreMenu}
	<div
		class="fixed inset-0 z-50 flex items-end justify-center bg-foreground/40 backdrop-blur-[1px] lg:hidden"
		role="dialog"
		aria-modal="true"
		aria-labelledby="mobile-more-menu-title"
	>
		<button
			type="button"
			class="fixed inset-0 cursor-default"
			aria-label="Cerrar menú"
			onclick={() => (showMobileMoreMenu = false)}
		></button>

		<div
			class="relative z-10 flex max-h-[85dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border-t border-border bg-card pb-[env(safe-area-inset-bottom)] shadow-2xl"
		>
			<!-- Encabezado con negocio, tema y notificaciones -->
			<div class="shrink-0 flex items-center justify-between gap-2 border-b border-border px-4 py-3.5">
				<div class="flex min-w-0 items-center gap-2.5">
					<div
						class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-secondary-foreground shadow-2xs"
					>
						<ScanFace class="size-5" />
					</div>
					<div class="min-w-0">
						<h2 id="mobile-more-menu-title" class="truncate text-sm font-bold text-foreground">
							{activeBusiness.name}
						</h2>
						<button
							type="button"
							onclick={() => {
								showMobileMoreMenu = false;
								showScheduleModal = true;
							}}
							class="mt-0.5 inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
						>
							<span
								class="size-2 rounded-full {openStatus.isOpen ? 'bg-emerald-500' : 'bg-red-500'}"
							></span>
							<span>{openStatus.isOpen ? 'Abierto ahora' : 'Cerrado'} · Horarios</span>
						</button>
					</div>
				</div>

				<div class="flex items-center gap-1 shrink-0">
					<button
						type="button"
						onclick={() => {
							showMobileMoreMenu = false;
							showNotificationsModal = true;
						}}
						title="Notificaciones"
						aria-label="Configurar notificaciones"
						class="relative flex size-9 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground cursor-pointer"
					>
						<Bell class="size-4.5" />
						{#if pushStore.subscribed}
							<span class="absolute top-1.5 right-1.5 size-2 rounded-full bg-emerald-500 ring-2 ring-card"></span>
						{/if}
					</button>
					<ThemeToggle />
					<Button
						type="button"
						variant="ghost"
						size="icon"
						class="size-9 text-muted-foreground hover:text-foreground"
						onclick={() => (showMobileMoreMenu = false)}
						aria-label="Cerrar menú"
					>
						<X class="size-4" />
					</Button>
				</div>
			</div>

			<!-- Secciones adicionales en grilla compacta scrolleable -->
			<div class="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
				<div class="grid grid-cols-2 gap-2">
					{#each mobileMoreItems as item (item.id)}
						{@const Icon = item.icon}
						{@const active = item.id === 'agents' ? isAgentsRoute : currentSection === item.id}
						<a
							href={item.href}
							onclick={() => (showMobileMoreMenu = false)}
							class="flex items-center gap-2.5 rounded-xl border px-3 py-3 text-sm font-medium transition-colors active:scale-[0.98] {active
								? 'border-primary/40 bg-primary/10 text-primary font-semibold'
								: 'border-border/70 bg-muted/20 text-foreground hover:bg-muted/60'}"
						>
							<div
								class="flex size-8 shrink-0 items-center justify-center rounded-lg {active
									? 'bg-primary/15 text-primary'
									: 'bg-background text-muted-foreground border border-border/60'}"
							>
								<Icon class="size-4 shrink-0" />
							</div>
							<span class="truncate text-xs sm:text-sm leading-tight">{item.mobileLabel}</span>
						</a>
					{/each}
				</div>
			</div>

			<!-- Cuenta y cerrar sesión -->
			<div class="shrink-0 flex items-center justify-between gap-3 border-t border-border bg-muted/20 px-4 py-3">
				<div class="flex min-w-0 items-center gap-2.5">
					<div
						class="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary"
					>
						{user.name.charAt(0).toUpperCase()}
					</div>
					<div class="min-w-0">
						<p class="truncate text-xs font-semibold text-foreground">{user.name}</p>
						<p class="truncate text-[11px] text-muted-foreground">
							{userIdentityLabel} · {roleBadgeLabel}
						</p>
					</div>
				</div>

				<Button
					type="button"
					variant="ghost"
					size="sm"
					class="h-9 gap-1.5 text-xs text-muted-foreground hover:text-destructive cursor-pointer"
					onclick={() => {
						showMobileMoreMenu = false;
						showSignOutModal = true;
					}}
				>
					<LogOut class="size-3.5" />
					<span>Salir</span>
				</Button>
			</div>
		</div>
	</div>
{/if}

<!-- Modal de Horarios de Atención -->
{#if showScheduleModal}
	<div
		class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-foreground/40 p-0 sm:p-4 backdrop-blur-[1px]"
		role="dialog"
		aria-modal="true"
		aria-labelledby="schedule-modal-title"
	>
		<div class="w-full max-w-full sm:max-w-md max-h-[90vh] flex flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border-t sm:border border-border bg-card shadow-xl">
			<div class="flex items-start justify-between gap-4 border-b border-border p-5">
				<div class="space-y-1">
					<div class="flex items-center gap-2">
						<span
							class="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/40 px-2.5 py-0.5 text-xs font-medium text-foreground"
						>
							<span
								class="size-2 rounded-full {openStatus.isOpen ? 'bg-emerald-500' : 'bg-red-500'}"
							></span>
							<span>{openStatus.isOpen ? 'Abierto ahora' : 'Cerrado ahora'}</span>
						</span>
					</div>
					<h2 id="schedule-modal-title" class="text-lg font-bold text-foreground">
						Horarios de {activeBusiness.name}
					</h2>
				</div>
				<Button
					type="button"
					size="icon"
					variant="ghost"
					class="size-8 text-muted-foreground hover:text-foreground"
					onclick={() => (showScheduleModal = false)}
					title="Cerrar"
				>
					<X class="size-4" />
				</Button>
			</div>

			<div class="space-y-3 p-5">
				{#if parsedSchedule}
					<div class="divide-y divide-border/60 rounded-xl border border-border bg-background">
						{#each parsedSchedule as dayItem (dayItem.day)}
							{@const isToday = dayItem.day === openStatus.todayKey}
							<div
								class="flex items-center justify-between gap-3 px-4 py-2.5 text-xs {isToday
									? 'bg-primary/5 font-semibold'
									: ''}"
							>
								<div class="flex items-center gap-2">
									<span class="text-foreground">{dayItem.label}</span>
									{#if isToday}
										<Badge variant="secondary" class="px-1.5 py-0 text-[10px]">Hoy</Badge>
									{/if}
								</div>

								{#if dayItem.enabled && dayItem.blocks.length > 0}
									<span class="font-mono text-foreground">
										{dayItem.blocks.map((b) => `${b.open}–${b.close}`).join(' / ')}
									</span>
								{:else}
									<span class="italic text-muted-foreground">Cerrado</span>
								{/if}
							</div>
						{/each}
					</div>
				{:else}
					<p class="text-sm text-muted-foreground">
						{activeBusiness.openingHours || 'Sin horarios configurados.'}
					</p>
				{/if}
			</div>

			<div class="flex items-center justify-between gap-3 border-t border-border bg-muted/20 px-5 py-3.5">
				{#if canSettings}
					<Button
						href="/settings"
						variant="outline"
						size="sm"
						onclick={() => (showScheduleModal = false)}
					>
						Editar horarios
					</Button>
				{:else}
					<span></span>
				{/if}
				<Button type="button" size="sm" onclick={() => (showScheduleModal = false)}>
					Cerrar
				</Button>
			</div>
		</div>
	</div>
{/if}

<!-- Modal de Confirmación para Cerrar Sesión -->
{#if showSignOutModal}
	<div
		class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-foreground/40 p-0 sm:p-4 backdrop-blur-[1px]"
		role="dialog"
		aria-modal="true"
		aria-labelledby="signout-modal-title"
	>
		<div class="w-full max-w-full sm:max-w-sm overflow-hidden rounded-t-2xl sm:rounded-2xl border-t sm:border border-border bg-card shadow-xl">
			<div class="flex items-start justify-between gap-4 border-b border-border p-5">
				<div class="flex items-center gap-3">
					<div
						class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive"
					>
						<LogOut class="size-5" />
					</div>
					<div>
						<h2 id="signout-modal-title" class="text-base font-bold text-foreground">
							¿Cerrar sesión?
						</h2>
						<p class="text-xs text-muted-foreground truncate max-w-[180px]">
							{userIdentityLabel}
						</p>
					</div>
				</div>
				<Button
					type="button"
					size="icon"
					variant="ghost"
					class="size-8 text-muted-foreground hover:text-foreground cursor-pointer"
					onclick={() => (showSignOutModal = false)}
					title="Cerrar"
					disabled={isSigningOut}
				>
					<X class="size-4" />
				</Button>
			</div>

			<div class="p-5 text-xs text-muted-foreground">
				¿Estás seguro de que deseas salir? Tendrás que volver a iniciar sesión para ingresar al sistema.
			</div>

			<div class="flex items-center justify-end gap-2 border-t border-border bg-muted/20 px-5 py-3.5">
				<Button
					type="button"
					variant="outline"
					size="sm"
					onclick={() => (showSignOutModal = false)}
					disabled={isSigningOut}
				>
					Cancelar
				</Button>
				<form
					method="POST"
					action="/?/signOut"
					use:enhance={() => {
						isSigningOut = true;
						return async ({ update }) => {
							await update();
							isSigningOut = false;
							showSignOutModal = false;
						};
					}}
				>
					<Button
						type="submit"
						variant="destructive"
						size="sm"
						class="gap-1.5 font-semibold cursor-pointer"
						disabled={isSigningOut}
					>
						<LogOut class="size-3.5" />
						<span>{isSigningOut ? 'Saliendo...' : 'Cerrar sesión'}</span>
					</Button>
				</form>
			</div>
		</div>
	</div>
{/if}

{#if showNotificationsModal}
	<div
		class="fixed inset-0 z-50 flex items-center justify-center bg-foreground/40 p-4 backdrop-blur-[1px]"
		role="dialog"
		aria-modal="true"
		aria-labelledby="notifications-modal-title"
	>
		<button
			type="button"
			class="fixed inset-0 cursor-default"
			aria-label="Cerrar notificaciones"
			onclick={() => (showNotificationsModal = false)}
		></button>
		<div class="relative z-10 w-full max-w-lg rounded-2xl border border-border bg-background p-4 sm:p-5 shadow-2xl space-y-3">
			<div class="flex items-center justify-between gap-2">
				<h2 id="notifications-modal-title" class="text-base font-bold text-foreground">
					Notificaciones
				</h2>
				<Button
					type="button"
					variant="ghost"
					size="icon"
					class="size-8 text-muted-foreground hover:text-foreground cursor-pointer"
					onclick={() => (showNotificationsModal = false)}
					aria-label="Cerrar"
				>
					<X class="size-4" />
				</Button>
			</div>

			<PushSettingsCard businessId={activeBusiness?.id} />
		</div>
	</div>
{/if}

{#if activeBusiness?.id && currentSection !== 'assistant' && canAssistant}
	<AssistantDrawer
		businessId={activeBusiness.id}
		sidebarCollapsed={isCollapsed}
		bind:isOpen={assistantOpen}
		hideMobileTrigger={true}
	/>
{/if}
