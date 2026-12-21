import { error } from '@sveltejs/kit';
import { eq, sql } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { hashPassword } from 'better-auth/crypto';
import type { AuthUser } from '#lib/features/auth/domain/auth.entity';
import type { AppDb } from '#lib/server/db';
import * as schema from '#lib/server/db/schema';

export const DEFAULT_SUPERADMIN_EMAIL = 'medinaleandron@gmail.com';

export function getSuperAdminEmail(): string {
	const configured = process.env.SUPERADMIN_EMAIL?.trim().toLowerCase();
	return configured || DEFAULT_SUPERADMIN_EMAIL;
}

export function isSuperAdminEmail(email: string | null | undefined): boolean {
	if (!email) return false;
	return email.trim().toLowerCase() === getSuperAdminEmail();
}

export function isSuperAdminUser(user: AuthUser | null | undefined): boolean {
	if (!user) return false;
	return user.systemRole === 'superadmin' && isSuperAdminEmail(user.email);
}

export function requireSuperAdmin(locals: App.Locals): AuthUser {
	if (!isSuperAdminUser(locals.user)) {
		throw error(404, 'Not found');
	}
	return locals.user!;
}

/**
 * Garantiza que exista una única cuenta superadmin para `getSuperAdminEmail()`.
 * - Si el usuario ya existe, lo promueve a `superadmin` (si no hay otro).
 * - Si no existe y `SUPERADMIN_BOOTSTRAP_PASSWORD` (>= 8 chars) está definido, crea la cuenta con credencial.
 */
export async function ensureSuperAdminAccount(db: AppDb): Promise<void> {
	const targetEmail = getSuperAdminEmail();
	const [existingTarget] = await db
		.select()
		.from(schema.user)
		.where(sql`lower(${schema.user.email}) = ${targetEmail}`)
		.limit(1);

	if (existingTarget) {
		if (existingTarget.systemRole !== 'superadmin') {
			const [otherSuperAdmin] = await db
				.select({ id: schema.user.id })
				.from(schema.user)
				.where(eq(schema.user.systemRole, 'superadmin'))
				.limit(1);

			if (otherSuperAdmin && otherSuperAdmin.id !== existingTarget.id) {
				console.warn(
					'[superadmin] Ya existe otro superadmin en DB; no se promovió la cuenta configurada.'
				);
				return;
			}

			await db
				.update(schema.user)
				.set({ systemRole: 'superadmin', updatedAt: new Date() })
				.where(eq(schema.user.id, existingTarget.id));
			console.log(`[superadmin] Cuenta promovida a superadmin: ${targetEmail}`);
		}
		return;
	}

	const bootstrapPassword = process.env.SUPERADMIN_BOOTSTRAP_PASSWORD ?? '';
	if (bootstrapPassword.length < 8) {
		return;
	}

	const [otherSuperAdmin] = await db
		.select({ id: schema.user.id })
		.from(schema.user)
		.where(eq(schema.user.systemRole, 'superadmin'))
		.limit(1);
	if (otherSuperAdmin) {
		return;
	}

	const userId = uuidv7();
	const now = new Date();
	const passwordHash = await hashPassword(bootstrapPassword);

	await db.insert(schema.user).values({
		id: userId,
		name: 'Super Admin',
		email: targetEmail,
		emailVerified: true,
		systemRole: 'superadmin',
		isStaffAccount: false,
		createdAt: now,
		updatedAt: now
	});

	await db.insert(schema.account).values({
		id: uuidv7(),
		accountId: userId,
		providerId: 'credential',
		userId,
		password: passwordHash,
		createdAt: now,
		updatedAt: now
	});

	console.log(`[superadmin] Cuenta superadmin inicializada: ${targetEmail}`);
}
