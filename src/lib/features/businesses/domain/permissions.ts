import type { BusinessRole } from './business.entity';

export const MEMBER_SECTIONS = [
	'dashboard',
	'orders',
	'customers',
	'messages',
	'products',
	'inventory',
	'planning',
	'production',
	'assistant'
] as const;
export type MemberSection = (typeof MEMBER_SECTIONS)[number];

export const ADMIN_ONLY_SECTIONS = ['agents', 'integrations', 'settings', 'team'] as const;
export type AdminOnlySection = (typeof ADMIN_ONLY_SECTIONS)[number];

export const OWNER_ONLY_SECTIONS = ['billing'] as const;
export type OwnerOnlySection = (typeof OWNER_ONLY_SECTIONS)[number];

export const ALL_SECTIONS = [
	...MEMBER_SECTIONS,
	...ADMIN_ONLY_SECTIONS,
	...OWNER_ONLY_SECTIONS
] as const;
export type AppSection = (typeof ALL_SECTIONS)[number];

export interface MemberSectionOption {
	key: MemberSection;
	label: string;
	description: string;
}

export const MEMBER_SECTION_OPTIONS: readonly MemberSectionOption[] = [
	{
		key: 'dashboard',
		label: 'Dashboard',
		description: 'Resumen general y métricas del negocio'
	},
	{
		key: 'orders',
		label: 'Pedidos y Caja',
		description: 'Crear, confirmar, producir y cobrar órdenes'
	},
	{
		key: 'customers',
		label: 'Clientes',
		description: 'Ver y gestionar la base de clientes'
	},
	{
		key: 'messages',
		label: 'Mensajes / WhatsApp',
		description: 'Atender chats y borradores de pedidos'
	},
	{
		key: 'products',
		label: 'Productos',
		description: 'Ver y administrar el catálogo de venta'
	},
	{
		key: 'inventory',
		label: 'Inventario y Recetas',
		description: 'Stock de artículos, recetas, costos operativos y mermas'
	},
	{
		key: 'planning',
		label: 'Planificación (MRP)',
		description: 'Proyectar demanda, calcular faltantes y generar lista de compras y producción'
	},
	{
		key: 'production',
		label: 'Órdenes de Producción',
		description: 'Ejecutar cola de producción en cocina, registrar consumos reales y descartes'
	},
	{
		key: 'assistant',
		label: 'Asistente IA',
		description: 'Usar el asistente interno de gestión'
	}
] as const;

export const MEMBER_PERMISSION_PRESETS: Record<
	'sales' | 'kitchen' | 'production' | 'counter',
	{ label: string; permissions: MemberSection[] }
> = {
	sales: {
		label: 'Ventas / Atención',
		permissions: ['orders', 'customers', 'messages']
	},
	kitchen: {
		label: 'Cocina (Operador)',
		permissions: ['production']
	},
	production: {
		label: 'Jefe de Producción / MRP',
		permissions: ['planning', 'production', 'inventory']
	},
	counter: {
		label: 'Mostrador completo',
		permissions: ['dashboard', 'orders', 'customers', 'products', 'messages']
	}
};

const MEMBER_SECTION_SET = new Set<string>(MEMBER_SECTIONS);
const ADMIN_SECTION_SET = new Set<string>([...MEMBER_SECTIONS, ...ADMIN_ONLY_SECTIONS]);

export function normalizeMemberPermissions(raw: unknown): MemberSection[] {
	if (!Array.isArray(raw)) return [];
	const seen = new Set<MemberSection>();
	for (const item of raw) {
		if (typeof item === 'string' && MEMBER_SECTION_SET.has(item)) {
			seen.add(item as MemberSection);
		}
	}
	return MEMBER_SECTIONS.filter((section) => seen.has(section));
}

export interface MembershipPermissionContext {
	role: BusinessRole;
	permissions?: readonly MemberSection[] | null;
	isActive?: boolean;
}

export function canAccessSection(
	membership: MembershipPermissionContext | null | undefined,
	section: AppSection
): boolean {
	if (!membership) return false;
	if (membership.isActive === false) return false;

	if (membership.role === 'owner') {
		return true;
	}

	if (membership.role === 'admin') {
		return ADMIN_SECTION_SET.has(section);
	}

	if (membership.role === 'member') {
		if (!MEMBER_SECTION_SET.has(section)) {
			return false;
		}
		const perms = normalizeMemberPermissions(membership.permissions ?? []);
		return perms.includes(section as MemberSection);
	}

	return false;
}

export function canManageTeam(role: BusinessRole | null | undefined): boolean {
	return role === 'owner' || role === 'admin';
}

export function canAssignRole(
	actorRole: BusinessRole | null | undefined,
	targetRole: BusinessRole
): boolean {
	if (actorRole === 'owner') {
		return targetRole === 'admin' || targetRole === 'member';
	}
	if (actorRole === 'admin') {
		return targetRole === 'member';
	}
	return false;
}

export interface OperationalCapabilities {
	canViewInventory: boolean;
	canManageStock: boolean;
	canManageRecipes: boolean;
	canPlanMrp: boolean;
	canConfirmMrpPlan: boolean;
	canViewProduction: boolean;
	canExecuteProduction: boolean;
	canCreateManualProductionOrder: boolean;
	canCancelProductionOrder: boolean;
	canViewCosts: boolean;
}

export function getOperationalCapabilities(
	membership: MembershipPermissionContext | null | undefined
): OperationalCapabilities {
	if (!membership || membership.isActive === false) {
		return {
			canViewInventory: false,
			canManageStock: false,
			canManageRecipes: false,
			canPlanMrp: false,
			canConfirmMrpPlan: false,
			canViewProduction: false,
			canExecuteProduction: false,
			canCreateManualProductionOrder: false,
			canCancelProductionOrder: false,
			canViewCosts: false
		};
	}

	const isManager = membership.role === 'owner' || membership.role === 'admin';
	const canInventory = canAccessSection(membership, 'inventory');
	const canPlanning = canAccessSection(membership, 'planning');
	const canProduction = canAccessSection(membership, 'production');

	return {
		canViewInventory: canInventory,
		canManageStock: canInventory,
		canManageRecipes: canInventory,
		canPlanMrp: canPlanning,
		canConfirmMrpPlan: canPlanning,
		canViewProduction: canProduction,
		canExecuteProduction: canProduction,
		canCreateManualProductionOrder: isManager || canPlanning || canProduction,
		canCancelProductionOrder: isManager || canPlanning || canInventory,
		canViewCosts: isManager || canInventory || canPlanning
	};
}

const DEFAULT_ROUTE_ORDER: ReadonlyArray<{ section: MemberSection; href: string }> = [
	{ section: 'dashboard', href: '/dashboard' },
	{ section: 'orders', href: '/orders' },
	{ section: 'production', href: '/production' },
	{ section: 'planning', href: '/planning' },
	{ section: 'messages', href: '/messages' },
	{ section: 'customers', href: '/customers' },
	{ section: 'products', href: '/products' },
	{ section: 'inventory', href: '/inventory' },
	{ section: 'assistant', href: '/assistant' }
];

export function getDefaultRouteForMembership(
	membership: MembershipPermissionContext | null | undefined
): string {
	if (!membership || membership.isActive === false) {
		return '/login?error=account_disabled';
	}
	for (const candidate of DEFAULT_ROUTE_ORDER) {
		if (canAccessSection(membership, candidate.section)) {
			return candidate.href;
		}
	}
	return '/login?error=no_permissions';
}

const STAFF_USERNAME_REGEX = /^[a-z0-9][a-z0-9._-]{1,31}$/;

export function validateStaffUsername(raw: string): {
	valid: boolean;
	normalized: string;
	error?: string;
} {
	const normalized = String(raw ?? '')
		.trim()
		.toLowerCase();

	if (!normalized) {
		return {
			valid: false,
			normalized,
			error: 'El usuario es obligatorio.'
		};
	}

	if (normalized.length < 2 || normalized.length > 32) {
		return {
			valid: false,
			normalized,
			error: 'El usuario debe tener entre 2 y 32 caracteres.'
		};
	}

	if (!STAFF_USERNAME_REGEX.test(normalized)) {
		return {
			valid: false,
			normalized,
			error: 'Usa solo letras minúsculas, números, puntos, guiones o guiones bajos (empezando con letra o número).'
		};
	}

	return { valid: true, normalized };
}
