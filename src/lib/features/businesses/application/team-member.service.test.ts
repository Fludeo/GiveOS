import { describe, expect, it, vi } from 'vitest';
import type { Business, BusinessTeamMember, UserBusinessMembership } from '../domain/business.entity';
import type { IBusinessRepository } from '../domain/business.repository';
import type { ITeamMemberRepository, TeamMemberDetail } from '../domain/team-member.repository';
import { TeamMemberService } from './team-member.service';

const baseBusiness: Business = {
	id: 'biz-1',
	name: 'Pastelería Prueba',
	slug: 'pasteleria-prueba',
	description: 'Test',
	whatsapp: '1234',
	openingHours: '[]',
	settings: null,
	createdAt: new Date()
};

function createMocks(options?: {
	actorRole?: 'owner' | 'admin' | 'member';
	businessSlug?: string | null;
	existingStaffUsername?: string | null;
	target?: Partial<TeamMemberDetail>;
}) {
	const business: Business = {
		...baseBusiness,
		slug: options?.businessSlug === undefined ? 'pasteleria-prueba' : options.businessSlug
	};
	const actorMembership: UserBusinessMembership = {
		business,
		role: options?.actorRole ?? 'owner',
		permissions: [],
		isActive: true,
		joinedAt: new Date()
	};

	const targetDetail: TeamMemberDetail = {
		userId: 'user-target',
		businessId: business.id,
		name: 'Caja 1',
		email: 'staff.user-target@internal.giveo.local',
		isStaffAccount: true,
		staffUsername: 'caja',
		staffBusinessId: business.id,
		role: 'member',
		permissions: ['orders'],
		isActive: true,
		joinedAt: new Date(),
		...options?.target
	};

	const businessRepo: IBusinessRepository = {
		findBusinessesByUserId: vi.fn(async () => [actorMembership]),
		findById: vi.fn(async () => business),
		findByIdForUser: vi.fn(async () => actorMembership),
		findBySlug: vi.fn(async () => business),
		createForUser: vi.fn(),
		update: vi.fn()
	};

	const teamRepo: ITeamMemberRepository = {
		listByBusinessId: vi.fn(async (): Promise<BusinessTeamMember[]> => [targetDetail]),
		findByBusinessAndUserId: vi.fn(async () => targetDetail),
		findStaffLoginTarget: vi.fn(async () => null),
		findStaffByBusinessAndUsername: vi.fn(async (_bId, username) =>
			options?.existingStaffUsername === username ? { userId: 'existing-1' } : null
		),
		createStaffUserWithMembership: vi.fn(async (rec) => ({
			userId: rec.userId,
			businessId: rec.businessId,
			name: rec.name,
			email: rec.email,
			isStaffAccount: true,
			staffUsername: rec.staffUsername,
			role: rec.role,
			permissions: rec.permissions,
			isActive: true,
			joinedAt: new Date()
		})),
		updateMembership: vi.fn(async () => {}),
		updateUserName: vi.fn(async () => {}),
		updateCredentialPassword: vi.fn(async () => {}),
		revokeUserSessions: vi.fn(async () => {}),
		deleteStaffUser: vi.fn(async () => {}),
		removeMembership: vi.fn(async () => {})
	};

	const service = new TeamMemberService(teamRepo, businessRepo, {
		runInTransaction: async (fn) => fn(),
		hashPassword: vi.fn(async (pwd) => `hashed:${pwd}`)
	});

	return { service, teamRepo, businessRepo };
}

describe('TeamMemberService', () => {
	it('creates a staff member with synthetic email and hashed password', async () => {
		const { service, teamRepo } = createMocks({ actorRole: 'owner' });

		const created = await service.createStaffMember('biz-1', 'owner-1', {
			name: 'Caja Mañana',
			username: 'Caja1',
			password: 'secret123',
			role: 'member',
			permissions: ['orders', 'messages']
		});

		expect(created.staffUsername).toBe('caja1');
		expect(created.email).toMatch(/^staff\..+@internal\.giveo\.local$/);
		expect(created.permissions).toEqual(['orders', 'messages']);
		expect(teamRepo.createStaffUserWithMembership).toHaveBeenCalledWith(
			expect.objectContaining({
				passwordHash: 'hashed:secret123',
				staffUsername: 'caja1',
				role: 'member'
			})
		);
	});

	it('requires business slug before creating staff accounts', async () => {
		const { service } = createMocks({ businessSlug: null });

		await expect(
			service.createStaffMember('biz-1', 'owner-1', {
				name: 'Caja',
				username: 'caja',
				password: 'secret123',
				role: 'member'
			})
		).rejects.toThrow(/código de tu tienda/i);
	});

	it('rejects duplicate staff usernames within the same business', async () => {
		const { service } = createMocks({ existingStaffUsername: 'caja' });

		await expect(
			service.createStaffMember('biz-1', 'owner-1', {
				name: 'Caja',
				username: 'caja',
				password: 'secret123',
				role: 'member'
			})
		).rejects.toThrow(/ya existe/i);
	});

	it('prevents admin from creating another admin and blocks members from team management', async () => {
		const adminMocks = createMocks({ actorRole: 'admin' });
		await expect(
			adminMocks.service.createStaffMember('biz-1', 'admin-1', {
				name: 'Otro Admin',
				username: 'admin2',
				password: 'secret123',
				role: 'admin'
			})
		).rejects.toThrow(/permiso/i);

		const memberMocks = createMocks({ actorRole: 'member' });
		await expect(memberMocks.service.listMembers('biz-1', 'member-1')).rejects.toThrow(/permiso/i);
	});

	it('revokes sessions when deactivating a member or resetting staff password', async () => {
		const { service, teamRepo } = createMocks({ actorRole: 'owner' });

		await service.updateMember('biz-1', 'owner-1', 'user-target', { isActive: false });
		expect(teamRepo.revokeUserSessions).toHaveBeenCalledWith('user-target');

		await service.resetStaffPassword('biz-1', 'owner-1', 'user-target', 'newpass123');
		expect(teamRepo.updateCredentialPassword).toHaveBeenCalledWith(
			'user-target',
			'hashed:newpass123'
		);
		expect(teamRepo.revokeUserSessions).toHaveBeenCalledTimes(2);
	});

	it('deletes staff user directly to free username, but only removes membership for regular users', async () => {
		const staffMocks = createMocks({ target: { isStaffAccount: true } });
		await staffMocks.service.deleteMember('biz-1', 'owner-1', 'user-target');
		expect(staffMocks.teamRepo.deleteStaffUser).toHaveBeenCalledWith('user-target');
		expect(staffMocks.teamRepo.removeMembership).not.toHaveBeenCalled();

		const regularMocks = createMocks({
			target: { isStaffAccount: false, staffBusinessId: null, staffUsername: null }
		});
		await regularMocks.service.deleteMember('biz-1', 'owner-1', 'user-target');
		expect(regularMocks.teamRepo.removeMembership).toHaveBeenCalledWith('biz-1', 'user-target');
		expect(regularMocks.teamRepo.deleteStaffUser).not.toHaveBeenCalled();
	});
});
