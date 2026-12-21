import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { sveltekitCookies } from 'better-auth/svelte-kit';
import { getRequestEvent } from '$app/server';
import type { AppDb } from '#lib/server/db/index';
import * as schema from '#lib/server/db/schema';
import type {
	AuthSession,
	AuthUser,
	SignInEmailInput,
	SignUpEmailInput,
	SystemRole
} from '../domain/auth.entity';
import type { IAuthRepository } from '../domain/auth.repository';

function mapAuthUser(raw: Record<string, unknown>): AuthUser {
	const systemRole: SystemRole = raw.systemRole === 'superadmin' ? 'superadmin' : 'user';
	return {
		id: String(raw.id),
		name: String(raw.name ?? ''),
		email: String(raw.email ?? ''),
		image: (raw.image as string | null | undefined) ?? null,
		systemRole,
		isStaffAccount: Boolean(raw.isStaffAccount),
		staffUsername: typeof raw.staffUsername === 'string' ? raw.staffUsername : null,
		staffBusinessId: typeof raw.staffBusinessId === 'string' ? raw.staffBusinessId : null
	};
}

export function createBetterAuthInstance(db: AppDb) {
	const origin = process.env.ORIGIN || process.env.BETTER_AUTH_URL || 'http://localhost:5173';
	const secret =
		process.env.BETTER_AUTH_SECRET ||
		'cakes-super-secret-key-for-local-development-2026';

	return betterAuth({
		baseURL: origin,
		secret: secret,
		database: drizzleAdapter(db as any, {
			provider: 'pg',
			schema: {
				user: schema.user,
				session: schema.session,
				account: schema.account,
				verification: schema.verification
			}
		}),
		user: {
			additionalFields: {
				systemRole: {
					type: 'string',
					required: false,
					defaultValue: 'user',
					input: false
				},
				isStaffAccount: {
					type: 'boolean',
					required: false,
					defaultValue: false,
					input: false
				},
				staffUsername: {
					type: 'string',
					required: false,
					input: false
				},
				staffBusinessId: {
					type: 'string',
					required: false,
					input: false
				}
			}
		},
		emailAndPassword: {
			enabled: true
		},
		plugins: [sveltekitCookies(getRequestEvent)]
	});
}

export type BetterAuthInstance = ReturnType<typeof createBetterAuthInstance>;

export class BetterAuthRepository implements IAuthRepository {
	constructor(private readonly auth: BetterAuthInstance) {}

	async getSession(headers: Headers): Promise<{ user: AuthUser; session: AuthSession } | null> {
		const res = await this.auth.api.getSession({ headers });
		if (!res) return null;
		return {
			user: mapAuthUser(res.user as unknown as Record<string, unknown>),
			session: {
				id: res.session.id,
				userId: res.session.userId,
				expiresAt: new Date(res.session.expiresAt)
			}
		};
	}

	async signInWithEmail(
		input: SignInEmailInput,
		headers: Headers
	): Promise<{ user: AuthUser }> {
		const res = await this.auth.api.signInEmail({
			body: {
				email: input.email,
				password: input.password
			},
			headers
		});

		return {
			user: mapAuthUser(res.user as unknown as Record<string, unknown>)
		};
	}

	async signUpWithEmail(
		input: SignUpEmailInput,
		headers: Headers
	): Promise<{ user: AuthUser }> {
		const res = await this.auth.api.signUpEmail({
			body: {
				name: input.name,
				email: input.email,
				password: input.password
			},
			headers
		});

		return {
			user: mapAuthUser(res.user as unknown as Record<string, unknown>)
		};
	}

	async signOut(headers: Headers): Promise<void> {
		await this.auth.api.signOut({ headers });
	}
}
