import { describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '$lib/../lib/features/auth/domain/auth.entity';
import type { IAuthRepository } from '$lib/../lib/features/auth/domain/auth.repository';
import { AuthService } from '$lib/../lib/features/auth/application/auth.service';
import { DEFAULT_SUPERADMIN_EMAIL, isSuperAdminEmail, isSuperAdminUser } from './superadmin';

function makeUser(overrides: Partial<AuthUser> = {}): AuthUser {
	return {
		id: 'u-1',
		name: 'Test',
		email: DEFAULT_SUPERADMIN_EMAIL,
		systemRole: 'user',
		isStaffAccount: false,
		...overrides
	};
}

describe('superadmin guard and auth restrictions', () => {
	it('requires both superadmin systemRole and exact configured email', () => {
		expect(isSuperAdminEmail('MEDINALEANDRON@GMAIL.COM')).toBe(true);
		expect(isSuperAdminUser(makeUser({ systemRole: 'superadmin' }))).toBe(true);
		expect(isSuperAdminUser(makeUser({ systemRole: 'user' }))).toBe(false);
		expect(
			isSuperAdminUser(makeUser({ systemRole: 'superadmin', email: 'other@example.com' }))
		).toBe(false);
		expect(isSuperAdminUser(null)).toBe(false);
	});

	it('blocks public sign-up for the reserved superadmin email', async () => {
		const repo: IAuthRepository = {
			getSession: vi.fn(),
			signInWithEmail: vi.fn(),
			signUpWithEmail: vi.fn(),
			signOut: vi.fn()
		};
		const authService = new AuthService(repo, {
			isReservedEmail: (email) => isSuperAdminEmail(email)
		});

		await expect(
			authService.signUp(
				{ name: 'Impostor', email: DEFAULT_SUPERADMIN_EMAIL, password: 'password123' },
				new Headers()
			)
		).rejects.toThrow(/reservado/i);
		expect(repo.signUpWithEmail).not.toHaveBeenCalled();
	});
});
