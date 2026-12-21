import { json, type RequestHandler } from '@sveltejs/kit';
import { z } from 'zod';
import { requireBusinessApiAccess } from '#lib/server/business-resolver';
import { getServices } from '#lib/server/container';
import { MEMBER_SECTIONS } from '#lib/features/businesses/domain/permissions';

const createStaffSchema = z.object({
	businessId: z.string().trim().min(1),
	name: z.string().trim().min(2, 'El nombre debe tener al menos 2 caracteres'),
	username: z.string().trim().min(2, 'El usuario es obligatorio'),
	password: z.string().min(6, 'La contraseña debe tener al menos 6 caracteres'),
	role: z.enum(['admin', 'member']),
	permissions: z.array(z.enum(MEMBER_SECTIONS)).optional()
});

export const GET: RequestHandler = async ({ url, locals }) => {
	const businessId = url.searchParams.get('businessId') || url.searchParams.get('business');
	const access = await requireBusinessApiAccess(locals, businessId, 'team');
	if (!access.ok) return access.response;

	const { teamMemberService } = getServices();
	try {
		const members = await teamMemberService.listMembers(
			access.activeBusiness.id,
			locals.user!.id
		);
		return json({
			success: true,
			actorRole: access.activeMembership.role,
			members
		});
	} catch (err) {
		return json(
			{ error: err instanceof Error ? err.message : 'No se pudo cargar el equipo.' },
			{ status: 400 }
		);
	}
};

export const POST: RequestHandler = async ({ request, locals }) => {
	const body = await request.json().catch(() => ({}));
	const parsed = createStaffSchema.safeParse(body);
	if (!parsed.success) {
		return json(
			{ error: parsed.error.issues[0]?.message || 'Datos inválidos para crear miembro.' },
			{ status: 400 }
		);
	}

	const access = await requireBusinessApiAccess(locals, parsed.data.businessId, 'team');
	if (!access.ok) return access.response;

	const { teamMemberService } = getServices();
	try {
		const member = await teamMemberService.createStaffMember(
			access.activeBusiness.id,
			locals.user!.id,
			{
				name: parsed.data.name,
				username: parsed.data.username,
				password: parsed.data.password,
				role: parsed.data.role,
				permissions: parsed.data.permissions
			}
		);
		return json({ success: true, member }, { status: 201 });
	} catch (err) {
		const message = err instanceof Error ? err.message : 'No se pudo crear el miembro.';
		const status = message.includes('ya existe') ? 409 : 400;
		return json({ error: message }, { status });
	}
};
