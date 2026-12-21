import { json, type RequestHandler } from '@sveltejs/kit';
import { z } from 'zod';
import { requireBusinessApiAccess } from '#lib/server/business-resolver';
import { getServices } from '#lib/server/container';
import { MEMBER_SECTIONS } from '#lib/features/businesses/domain/permissions';

const patchTeamMemberSchema = z.object({
	businessId: z.string().trim().min(1),
	action: z.enum(['update', 'reset_password']).optional().default('update'),
	name: z.string().trim().min(2).optional(),
	role: z.enum(['admin', 'member']).optional(),
	permissions: z.array(z.enum(MEMBER_SECTIONS)).optional(),
	isActive: z.boolean().optional(),
	newPassword: z.string().min(6, 'La contraseña debe tener al menos 6 caracteres').optional()
});

export const PATCH: RequestHandler = async ({ params, request, locals }) => {
	const targetUserId = params.userId?.trim();
	if (!targetUserId) {
		return json({ error: 'userId requerido' }, { status: 400 });
	}

	const body = await request.json().catch(() => ({}));
	const parsed = patchTeamMemberSchema.safeParse(body);
	if (!parsed.success) {
		return json(
			{ error: parsed.error.issues[0]?.message || 'Datos inválidos.' },
			{ status: 400 }
		);
	}

	const access = await requireBusinessApiAccess(locals, parsed.data.businessId, 'team');
	if (!access.ok) return access.response;

	const { teamMemberService } = getServices();
	try {
		if (parsed.data.action === 'reset_password') {
			if (!parsed.data.newPassword) {
				return json({ error: 'Ingresa la nueva contraseña (mínimo 6 caracteres).' }, { status: 400 });
			}
			await teamMemberService.resetStaffPassword(
				access.activeBusiness.id,
				locals.user!.id,
				targetUserId,
				parsed.data.newPassword
			);
			return json({ success: true });
		}

		const member = await teamMemberService.updateMember(
			access.activeBusiness.id,
			locals.user!.id,
			targetUserId,
			{
				name: parsed.data.name,
				role: parsed.data.role,
				permissions: parsed.data.permissions,
				isActive: parsed.data.isActive
			}
		);
		return json({ success: true, member });
	} catch (err) {
		return json(
			{ error: err instanceof Error ? err.message : 'No se pudo actualizar el miembro.' },
			{ status: 400 }
		);
	}
};

export const DELETE: RequestHandler = async ({ params, request, url, locals }) => {
	const targetUserId = params.userId?.trim();
	if (!targetUserId) {
		return json({ error: 'userId requerido' }, { status: 400 });
	}

	const body = await request.json().catch(() => ({}));
	const businessId =
		(typeof body.businessId === 'string' ? body.businessId.trim() : '') ||
		url.searchParams.get('businessId') ||
		url.searchParams.get('business');

	const access = await requireBusinessApiAccess(locals, businessId, 'team');
	if (!access.ok) return access.response;

	const { teamMemberService } = getServices();
	try {
		await teamMemberService.deleteMember(
			access.activeBusiness.id,
			locals.user!.id,
			targetUserId
		);
		return json({ success: true });
	} catch (err) {
		return json(
			{ error: err instanceof Error ? err.message : 'No se pudo eliminar el miembro.' },
			{ status: 400 }
		);
	}
};
