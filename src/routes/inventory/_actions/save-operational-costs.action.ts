import { fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { z } from 'zod';
import { getServices } from '#lib/server/container';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';

const operationalCostResourceSchema = z.object({
	id: z.string().min(1),
	name: z.string().trim().min(1, 'Cada recurso debe tener un nombre.'),
	type: z.enum(['active', 'passive']),
	ratePerHour: z.coerce.number().min(0, 'La tarifa debe ser mayor o igual a 0.')
});

const operationalCostsArraySchema = z.array(operationalCostResourceSchema);

export async function saveOperationalCostsAction({ request, locals, url }: RequestEvent) {
	if (!locals.user) throw redirect(302, '/login');

	const formData = await request.formData();
	const businessIdParam =
		String(formData.get('businessId') ?? '') || url.searchParams.get('business');
	const { activeBusiness } = await resolveBusinessOrRedirect(locals.user.id, businessIdParam, {
		requiredSection: 'inventory',
		isStaffAccount: locals.user.isStaffAccount
	});

	const rawJson = String(formData.get('operationalCostsJson') ?? '[]');
	let parsedRaw: unknown;
	try {
		parsedRaw = JSON.parse(rawJson);
	} catch {
		return fail(400, { error: 'Formato inválido de costos operativos.' });
	}

	const validation = operationalCostsArraySchema.safeParse(parsedRaw);
	if (!validation.success) {
		const firstIssue = validation.error.issues[0];
		return fail(400, {
			error: firstIssue?.message || 'Revisa los datos de los recursos operativos.'
		});
	}

	const { businessService } = getServices();
	try {
		await businessService.updateBusinessForUser(locals.user.id, activeBusiness.id, {
			settings: {
				...(activeBusiness.settings ?? {}),
				operationalCosts: validation.data
			}
		});
		return {
			success: true,
			message: 'Costos operativos actualizados correctamente.'
		};
	} catch (e) {
		return fail(400, {
			error: e instanceof Error ? e.message : 'No se pudieron guardar los costos operativos.'
		});
	}
}
