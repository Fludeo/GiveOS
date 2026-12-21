import { describe, expect, it } from 'vitest';
import {
	ALL_SECTIONS,
	canAccessSection,
	canAssignRole,
	canManageTeam,
	getDefaultRouteForMembership,
	getOperationalCapabilities,
	normalizeMemberPermissions,
	validateStaffUsername
} from './permissions';

describe('permissions domain helpers', () => {
	it('grants owner access to every section including billing', () => {
		for (const section of ALL_SECTIONS) {
			expect(canAccessSection({ role: 'owner', permissions: [], isActive: true }, section)).toBe(
				true
			);
		}
	});

	it('grants admin access to operational and team sections, but denies billing', () => {
		const admin = { role: 'admin' as const, permissions: [], isActive: true };
		expect(canAccessSection(admin, 'dashboard')).toBe(true);
		expect(canAccessSection(admin, 'agents')).toBe(true);
		expect(canAccessSection(admin, 'integrations')).toBe(true);
		expect(canAccessSection(admin, 'settings')).toBe(true);
		expect(canAccessSection(admin, 'team')).toBe(true);
		expect(canAccessSection(admin, 'billing')).toBe(false);
	});

	it('restricts member access strictly to assigned sections and blocks admin-only sections', () => {
		const member = {
			role: 'member' as const,
			permissions: ['orders', 'messages'] as const,
			isActive: true
		};
		expect(canAccessSection(member, 'orders')).toBe(true);
		expect(canAccessSection(member, 'messages')).toBe(true);
		expect(canAccessSection(member, 'dashboard')).toBe(false);
		expect(canAccessSection(member, 'inventory')).toBe(false);
		expect(canAccessSection(member, 'agents')).toBe(false);
		expect(canAccessSection(member, 'settings')).toBe(false);
		expect(canAccessSection(member, 'team')).toBe(false);
		expect(canAccessSection(member, 'billing')).toBe(false);
	});

	it('denies all access when membership is inactive', () => {
		expect(canAccessSection({ role: 'owner', isActive: false }, 'dashboard')).toBe(false);
		expect(
			canAccessSection({ role: 'member', permissions: ['orders'], isActive: false }, 'orders')
		).toBe(false);
	});

	it('enforces role assignment rules', () => {
		expect(canManageTeam('owner')).toBe(true);
		expect(canManageTeam('admin')).toBe(true);
		expect(canManageTeam('member')).toBe(false);

		expect(canAssignRole('owner', 'admin')).toBe(true);
		expect(canAssignRole('owner', 'member')).toBe(true);
		expect(canAssignRole('admin', 'member')).toBe(true);
		expect(canAssignRole('admin', 'admin')).toBe(false);
		expect(canAssignRole('member', 'member')).toBe(false);
	});

	it('computes default route for member without dashboard and handles empty permissions', () => {
		expect(
			getDefaultRouteForMembership({ role: 'member', permissions: ['messages', 'orders'] })
		).toBe('/orders');
		expect(getDefaultRouteForMembership({ role: 'member', permissions: ['messages'] })).toBe(
			'/messages'
		);
		expect(getDefaultRouteForMembership({ role: 'member', permissions: [] })).toBe(
			'/login?error=no_permissions'
		);
		expect(getDefaultRouteForMembership({ role: 'member', permissions: ['orders'], isActive: false })).toBe(
			'/login?error=account_disabled'
		);
	});

	it('normalizes unknown permissions and validates staff usernames', () => {
		expect(normalizeMemberPermissions(['messages', 'invalid', 'orders', 'messages'])).toEqual([
			'orders',
			'messages'
		]);
		expect(validateStaffUsername(' Caja_1 ').valid).toBe(true);
		expect(validateStaffUsername(' Caja_1 ').normalized).toBe('caja_1');
		expect(validateStaffUsername('a').valid).toBe(false);
		expect(validateStaffUsername('caja 1').valid).toBe(false);
	});

	it('resolves operational capabilities and default routes for kitchen, planner, inventory, and manager roles', () => {
		const kitchen = { role: 'member' as const, permissions: ['production'] as const, isActive: true };
		expect(getDefaultRouteForMembership(kitchen)).toBe('/production');
		expect(getOperationalCapabilities(kitchen)).toEqual({
			canViewInventory: false,
			canManageStock: false,
			canManageRecipes: false,
			canPlanMrp: false,
			canConfirmMrpPlan: false,
			canViewProduction: true,
			canExecuteProduction: true,
			canCreateManualProductionOrder: true,
			canCancelProductionOrder: false,
			canViewCosts: false
		});

		const planner = { role: 'member' as const, permissions: ['planning'] as const, isActive: true };
		expect(getDefaultRouteForMembership(planner)).toBe('/planning');
		expect(getOperationalCapabilities(planner)).toEqual({
			canViewInventory: false,
			canManageStock: false,
			canManageRecipes: false,
			canPlanMrp: true,
			canConfirmMrpPlan: true,
			canViewProduction: false,
			canExecuteProduction: false,
			canCreateManualProductionOrder: true,
			canCancelProductionOrder: true,
			canViewCosts: true
		});

		const inventoryMember = {
			role: 'member' as const,
			permissions: ['inventory'] as const,
			isActive: true
		};
		expect(getOperationalCapabilities(inventoryMember).canManageStock).toBe(true);
		expect(getOperationalCapabilities(inventoryMember).canCancelProductionOrder).toBe(true);
		expect(getOperationalCapabilities(inventoryMember).canExecuteProduction).toBe(false);
		expect(getOperationalCapabilities(inventoryMember).canPlanMrp).toBe(false);

		const owner = { role: 'owner' as const, permissions: [] as const, isActive: true };
		expect(Object.values(getOperationalCapabilities(owner)).every(Boolean)).toBe(true);

		const admin = { role: 'admin' as const, permissions: [] as const, isActive: true };
		expect(Object.values(getOperationalCapabilities(admin)).every(Boolean)).toBe(true);
	});
});
