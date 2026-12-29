import type { AppSection } from '#lib/features/businesses/domain/permissions';
import LayoutDashboard from '@lucide/svelte/icons/layout-dashboard';
import ShoppingBag from '@lucide/svelte/icons/shopping-bag';
import Package from '@lucide/svelte/icons/package';
import MessageSquare from '@lucide/svelte/icons/message-square';
import Settings from '@lucide/svelte/icons/settings';
import Tag from '@lucide/svelte/icons/tag';
import GraphHub from '@lucide/svelte/icons/graph-hub';
import Flame from '@lucide/svelte/icons/flame';
import DollarSign from '@lucide/svelte/icons/dollar-sign';
import Boxes from '@lucide/svelte/icons/boxes';
import Factory from '@lucide/svelte/icons/factory';
import Bot from '@lucide/svelte/icons/bot';
import DiagramFlowHorizontal from '#lib/components/icons/diagram-flow-horizontal.svelte';
import Users from '@lucide/svelte/icons/users';
import Shield from '@lucide/svelte/icons/shield';
import Coins from '@lucide/svelte/icons/coins';
import type { AppShellSection, MobileMoreItem, SidebarNavItem } from './app-shell.types';

export const SETTINGS_NAV_ITEM: MobileMoreItem = {
	id: 'settings',
	label: 'Configuración',
	mobileLabel: 'Ajustes',
	href: '/settings',
	icon: Settings
};

export function buildSidebarNavItems(params: {
	can: (section: AppSection) => boolean;
	pathname: string;
	tabParam: string | null;
	currentSection: AppShellSection;
	isAgentsRoute: boolean;
}): SidebarNavItem[] {
	const { can, pathname, tabParam, currentSection, isAgentsRoute } = params;
	return [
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
									pathname === '/orders' && tabParam !== 'forecast' && tabParam !== 'loop'
							}
						]
					: []),
				...(can('products')
					? [
							{
								label: 'Productos',
								href: '/products',
								icon: Tag,
								active: pathname.startsWith('/products')
							}
						]
					: []),
				...(can('customers')
					? [
							{
								label: 'Clientes',
								href: '/customers',
								icon: Users,
								active: pathname.startsWith('/customers')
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
								active: pathname.startsWith('/planning')
							},
							{
								label: 'Órdenes de Producción',
								href: '/production',
								icon: Factory,
								active: pathname.startsWith('/production')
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
					active: pathname.startsWith('/inventory/stock') || pathname === '/inventory'
				},
				{
					label: 'Recetas',
					href: '/inventory/recipes',
					icon: GraphHub,
					active: pathname.startsWith('/inventory/recipes')
				},
				{
					label: 'Costos Operativos',
					href: '/inventory/costs',
					icon: Coins,
					active: pathname.startsWith('/inventory/costs')
				},
				{
					label: 'Mermas',
					href: '/inventory/losses',
					icon: Flame,
					active: pathname.startsWith('/inventory/losses')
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
								icon: DiagramFlowHorizontal,
								active: pathname.startsWith('/ai/flows') || pathname === '/ai'
							},
							{
								label: 'Bot Config',
								href: '/ai/config',
								icon: Settings,
								active: pathname.startsWith('/ai/config')
							}
						]
					}
				]
			: [])
	];
}

export function buildMobileMoreItems(params: {
	can: (section: AppSection) => boolean;
	canSettings: boolean;
	isSuperAdmin: boolean;
}): MobileMoreItem[] {
	const { can, canSettings, isSuperAdmin } = params;
	return [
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
		...(canSettings ? [SETTINGS_NAV_ITEM] : []),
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
	];
}

export function isMoreMenuActive(params: {
	currentSection: AppShellSection;
	isProductionDockLayout: boolean;
	isAgentsRoute: boolean;
}): boolean {
	const { currentSection, isProductionDockLayout, isAgentsRoute } = params;
	return (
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
}
