import { v7 as uuidv7 } from 'uuid';
import type { TransactionRunner } from '#lib/shared/kernel';
import type {
	BusinessRole,
	BusinessTeamMember,
	CreateStaffMemberInput,
	UpdateTeamMemberInput,
	UserBusinessMembership
} from '../domain/business.entity';
import type { IBusinessRepository } from '../domain/business.repository';
import {
	canAssignRole,
	canManageTeam,
	normalizeMemberPermissions,
	validateStaffUsername
} from '../domain/permissions';
import type { ITeamMemberRepository } from '../domain/team-member.repository';

export type HashPasswordFn = (password: string) => Promise<string>;

export interface TeamMemberServiceDeps {
	runInTransaction: TransactionRunner;
	hashPassword: HashPasswordFn;
	assertCanAddTeamMember?: (businessId: string) => Promise<void>;
}

const MIN_STAFF_PASSWORD_LENGTH = 6;

export class TeamMemberService {
	constructor(
		private readonly teamRepo: ITeamMemberRepository,
		private readonly businessRepo: IBusinessRepository,
		private readonly deps: TeamMemberServiceDeps
	) {}

	private async requireActorManager(
		businessId: string,
		actorUserId: string
	): Promise<UserBusinessMembership> {
		const actor = await this.businessRepo.findByIdForUser(businessId, actorUserId);
		if (!actor || !actor.isActive || !canManageTeam(actor.role)) {
			throw new Error('No tienes permiso para gestionar el equipo de este negocio.');
		}
		return actor;
	}

	async listMembers(businessId: string, actorUserId: string): Promise<BusinessTeamMember[]> {
		await this.requireActorManager(businessId, actorUserId);
		return this.teamRepo.listByBusinessId(businessId);
	}

	async createStaffMember(
		businessId: string,
		actorUserId: string,
		input: CreateStaffMemberInput
	): Promise<BusinessTeamMember> {
		const actor = await this.requireActorManager(businessId, actorUserId);
		const business = actor.business;

		if (this.deps.assertCanAddTeamMember) {
			await this.deps.assertCanAddTeamMember(businessId);
		}

		if (!business.slug || !business.slug.trim()) {
			throw new Error(
				'Configura primero el enlace/código de tu tienda en Configuración → General para que los empleados puedan iniciar sesión.'
			);
		}

		const targetRole: Exclude<BusinessRole, 'owner'> =
			input.role === 'admin' ? 'admin' : 'member';
		if (!canAssignRole(actor.role, targetRole)) {
			throw new Error('No tienes permiso para crear cuentas con este rol.');
		}

		const name = input.name.trim();
		if (name.length < 2) {
			throw new Error('El nombre debe tener al menos 2 caracteres.');
		}

		const usernameCheck = validateStaffUsername(input.username);
		if (!usernameCheck.valid) {
			throw new Error(usernameCheck.error || 'Usuario inválido.');
		}

		if (!input.password || input.password.length < MIN_STAFF_PASSWORD_LENGTH) {
			throw new Error(
				`La contraseña debe tener al menos ${MIN_STAFF_PASSWORD_LENGTH} caracteres.`
			);
		}

		const existing = await this.teamRepo.findStaffByBusinessAndUsername(
			businessId,
			usernameCheck.normalized
		);
		if (existing) {
			throw new Error(`El usuario "${usernameCheck.normalized}" ya existe en este negocio.`);
		}

		const permissions =
			targetRole === 'admin' ? [] : normalizeMemberPermissions(input.permissions ?? []);

		const userId = uuidv7();
		const accountId = uuidv7();
		const syntheticEmail = `staff.${userId}@internal.giveo.local`;
		const passwordHash = await this.deps.hashPassword(input.password);

		return this.deps.runInTransaction(async () =>
			this.teamRepo.createStaffUserWithMembership({
				userId,
				accountId,
				businessId,
				name,
				email: syntheticEmail,
				passwordHash,
				staffUsername: usernameCheck.normalized,
				role: targetRole,
				permissions
			})
		);
	}

	async updateMember(
		businessId: string,
		actorUserId: string,
		targetUserId: string,
		input: UpdateTeamMemberInput
	): Promise<BusinessTeamMember> {
		const actor = await this.requireActorManager(businessId, actorUserId);

		if (actorUserId === targetUserId) {
			throw new Error('No puedes modificar tu propia membresía desde aquí.');
		}

		const target = await this.teamRepo.findByBusinessAndUserId(businessId, targetUserId);
		if (!target) {
			throw new Error('El miembro no pertenece a este negocio.');
		}

		if (target.role === 'owner') {
			throw new Error('No se puede modificar al dueño del negocio.');
		}

		if (actor.role === 'admin' && target.role === 'admin') {
			throw new Error('Solo el dueño puede modificar a otro encargado.');
		}

		const nextRole = input.role ?? (target.role as Exclude<BusinessRole, 'owner'>);
		if (input.role !== undefined && !canAssignRole(actor.role, nextRole)) {
			throw new Error('No tienes permiso para asignar este rol.');
		}

		const nextName = input.name !== undefined ? input.name.trim() : undefined;
		if (nextName !== undefined && nextName.length < 2) {
			throw new Error('El nombre debe tener al menos 2 caracteres.');
		}

		const nextPermissions =
			nextRole === 'admin'
				? []
				: input.permissions !== undefined
					? normalizeMemberPermissions(input.permissions)
					: target.permissions;

		const shouldRevokeSessions = input.isActive === false;

		await this.deps.runInTransaction(async () => {
			if (nextName !== undefined && nextName !== target.name) {
				await this.teamRepo.updateUserName(targetUserId, nextName);
			}
			await this.teamRepo.updateMembership(businessId, targetUserId, {
				role: nextRole,
				permissions: nextPermissions,
				...(input.isActive !== undefined ? { isActive: input.isActive } : {})
			});
			if (shouldRevokeSessions) {
				await this.teamRepo.revokeUserSessions(targetUserId);
			}
		});

		const updated = await this.teamRepo.findByBusinessAndUserId(businessId, targetUserId);
		if (!updated) {
			throw new Error('No se pudo leer el miembro actualizado.');
		}
		return updated;
	}

	async resetStaffPassword(
		businessId: string,
		actorUserId: string,
		targetUserId: string,
		newPassword: string
	): Promise<void> {
		const actor = await this.requireActorManager(businessId, actorUserId);

		if (actorUserId === targetUserId) {
			throw new Error('No puedes resetear tu propia contraseña desde aquí.');
		}

		const target = await this.teamRepo.findByBusinessAndUserId(businessId, targetUserId);
		if (!target) {
			throw new Error('El miembro no pertenece a este negocio.');
		}
		if (target.role === 'owner') {
			throw new Error('No se puede cambiar la contraseña del dueño.');
		}
		if (actor.role === 'admin' && target.role === 'admin') {
			throw new Error('Solo el dueño puede resetear la contraseña de un encargado.');
		}
		if (!target.isStaffAccount || target.staffBusinessId !== businessId) {
			throw new Error('Solo puedes resetear la contraseña de cuentas de empleado de este negocio.');
		}
		if (!newPassword || newPassword.length < MIN_STAFF_PASSWORD_LENGTH) {
			throw new Error(
				`La contraseña debe tener al menos ${MIN_STAFF_PASSWORD_LENGTH} caracteres.`
			);
		}

		const passwordHash = await this.deps.hashPassword(newPassword);
		await this.deps.runInTransaction(async () => {
			await this.teamRepo.updateCredentialPassword(targetUserId, passwordHash);
			await this.teamRepo.revokeUserSessions(targetUserId);
		});
	}

	async deleteMember(
		businessId: string,
		actorUserId: string,
		targetUserId: string
	): Promise<void> {
		const actor = await this.requireActorManager(businessId, actorUserId);

		if (actorUserId === targetUserId) {
			throw new Error('No puedes eliminarte a ti mismo del negocio.');
		}

		const target = await this.teamRepo.findByBusinessAndUserId(businessId, targetUserId);
		if (!target) {
			throw new Error('El miembro no pertenece a este negocio.');
		}
		if (target.role === 'owner') {
			throw new Error('No se puede eliminar al dueño del negocio.');
		}
		if (actor.role === 'admin' && target.role === 'admin') {
			throw new Error('Solo el dueño puede eliminar a otro encargado.');
		}

		await this.deps.runInTransaction(async () => {
			if (target.isStaffAccount && target.staffBusinessId === businessId) {
				await this.teamRepo.revokeUserSessions(targetUserId);
				await this.teamRepo.deleteStaffUser(targetUserId);
			} else {
				await this.teamRepo.removeMembership(businessId, targetUserId);
			}
		});
	}
}
