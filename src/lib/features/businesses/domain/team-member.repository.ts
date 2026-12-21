import type { BusinessRole, BusinessTeamMember } from './business.entity';
import type { MemberSection } from './permissions';

export interface StaffLoginLookupResult {
	userId: string;
	email: string;
	isActive: boolean;
}

export interface CreateStaffUserRecord {
	userId: string;
	accountId: string;
	businessId: string;
	name: string;
	email: string;
	passwordHash: string;
	staffUsername: string;
	role: Exclude<BusinessRole, 'owner'>;
	permissions: MemberSection[];
}

export interface UpdateTeamMembershipRecord {
	role?: Exclude<BusinessRole, 'owner'>;
	permissions?: MemberSection[];
	isActive?: boolean;
}

export interface TeamMemberDetail extends BusinessTeamMember {
	staffBusinessId: string | null;
}

export interface ITeamMemberRepository {
	listByBusinessId(businessId: string): Promise<BusinessTeamMember[]>;
	findByBusinessAndUserId(businessId: string, userId: string): Promise<TeamMemberDetail | null>;
	findStaffLoginTarget(
		businessSlug: string,
		staffUsername: string
	): Promise<StaffLoginLookupResult | null>;
	findStaffByBusinessAndUsername(
		businessId: string,
		staffUsername: string
	): Promise<{ userId: string } | null>;
	createStaffUserWithMembership(input: CreateStaffUserRecord): Promise<BusinessTeamMember>;
	updateMembership(
		businessId: string,
		userId: string,
		input: UpdateTeamMembershipRecord
	): Promise<void>;
	updateUserName(userId: string, name: string): Promise<void>;
	updateCredentialPassword(userId: string, passwordHash: string): Promise<void>;
	revokeUserSessions(userId: string): Promise<void>;
	deleteStaffUser(userId: string): Promise<void>;
	removeMembership(businessId: string, userId: string): Promise<void>;
}
