import { json, redirect } from '@sveltejs/kit';
import type { Business, BusinessRole, UserBusinessMembership } from '#lib/features/businesses/domain/business.entity';
import {
	canAccessSection,
	getDefaultRouteForMembership,
	type AppSection,
	type MemberSection
} from '#lib/features/businesses/domain/permissions';
import { getServices } from '#lib/server/container';

export type ShellBusinessItem = Business & {
	role: BusinessRole;
	permissions: MemberSection[];
};

export interface ResolveBusinessOptions {
	requiredSection?: AppSection | AppSection[];
	isStaffAccount?: boolean;
}

export function mapMembershipsForShell(
	memberships: UserBusinessMembership[]
): ShellBusinessItem[] {
	return memberships.map((m) => ({
		...m.business,
		role: m.role,
		permissions: m.permissions
	}));
}

function hasAnyRequiredSection(
	membership: UserBusinessMembership,
	requiredSection?: AppSection | AppSection[]
): boolean {
	if (!requiredSection) return true;
	const required = Array.isArray(requiredSection) ? requiredSection : [requiredSection];
	return required.some((section) => canAccessSection(membership, section));
}

export async function resolveBusinessOrRedirect(
	userId: string,
	requestedBusinessId?: string | null,
	options: ResolveBusinessOptions = {}
) {
	const { businessService } = getServices();
	const memberships = await businessService.listUserBusinesses(userId);
	if (memberships.length === 0) {
		if (options.isStaffAccount) {
			throw redirect(302, '/login?error=account_disabled');
		}
		throw redirect(302, '/onboarding');
	}

	const activeMembership =
		(requestedBusinessId
			? memberships.find((m) => m.business.id === requestedBusinessId)
			: null) ?? memberships[0];

	if (!hasAnyRequiredSection(activeMembership, options.requiredSection)) {
		throw redirect(302, getDefaultRouteForMembership(activeMembership));
	}

	return {
		memberships,
		activeMembership,
		activeBusiness: activeMembership.business,
		businessesForShell: mapMembershipsForShell(memberships)
	};
}

export type BusinessApiAccessResult =
	| {
			ok: false;
			response: Response;
	  }
	| {
			ok: true;
			memberships: UserBusinessMembership[];
			activeMembership: UserBusinessMembership;
			activeBusiness: Business;
	  };

export async function requireBusinessApiAccess(
	locals: App.Locals,
	requestedBusinessId?: string | null,
	requiredSection?: AppSection | AppSection[]
): Promise<BusinessApiAccessResult> {
	if (!locals.user) {
		return {
			ok: false,
			response: json({ error: 'No autorizado' }, { status: 401 })
		};
	}

	const { businessService } = getServices();
	const memberships = await businessService.listUserBusinesses(locals.user.id);
	if (memberships.length === 0) {
		return {
			ok: false,
			response: json({ error: 'Sin acceso a negocios activos' }, { status: 403 })
		};
	}

	const activeMembership = requestedBusinessId
		? memberships.find((m) => m.business.id === requestedBusinessId) ?? null
		: memberships[0];

	if (!activeMembership) {
		return {
			ok: false,
			response: json({ error: 'No tienes acceso a este negocio' }, { status: 403 })
		};
	}

	if (!hasAnyRequiredSection(activeMembership, requiredSection)) {
		return {
			ok: false,
			response: json(
				{ error: 'No tienes permiso para acceder a esta sección' },
				{ status: 403 }
			)
		};
	}

	return {
		ok: true,
		memberships,
		activeMembership,
		activeBusiness: activeMembership.business
	};
}
