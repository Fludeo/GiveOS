export const SYSTEM_ROLES = ['user', 'superadmin'] as const;
export type SystemRole = (typeof SYSTEM_ROLES)[number];

export interface AuthUser {
	id: string;
	name: string;
	email: string;
	image?: string | null;
	systemRole: SystemRole;
	isStaffAccount: boolean;
	staffUsername?: string | null;
	staffBusinessId?: string | null;
}

export interface AuthSession {
	id: string;
	userId: string;
	expiresAt: Date;
}

export interface SignInEmailInput {
	email: string;
	password: string;
}

export interface SignInStaffInput {
	businessSlug: string;
	username: string;
	password: string;
}

export interface SignUpEmailInput {
	name: string;
	email: string;
	password: string;
}
