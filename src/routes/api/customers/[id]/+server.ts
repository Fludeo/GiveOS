import { json, type RequestHandler } from '@sveltejs/kit';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';
import { getServices } from '#lib/server/container';

export const PATCH: RequestHandler = async ({ params, request, locals, url }) => {
	if (!locals.user) {
		return json({ error: 'No autorizado' }, { status: 401 });
	}

	const body = await request.json().catch(() => ({}));
	const businessIdParam =
		(typeof body.businessId === 'string' ? body.businessId.trim() : '') ||
		url.searchParams.get('business');
	const { activeBusiness } = await resolveBusinessOrRedirect(locals.user.id, businessIdParam);

	const id = params.id?.trim();
	if (!id) {
		return json({ error: 'ID de cliente requerido' }, { status: 400 });
	}

	const { customerService } = getServices();
	try {
		const updated = await customerService.updateCustomer(id, activeBusiness.id, {
			name: typeof body.name === 'string' ? body.name : undefined,
			phone: typeof body.phone === 'string' ? body.phone : undefined,
			email: body.email === undefined ? undefined : typeof body.email === 'string' ? body.email : null,
			notes: body.notes === undefined ? undefined : typeof body.notes === 'string' ? body.notes : null
		});
		if (!updated) {
			return json({ error: 'Cliente no encontrado' }, { status: 404 });
		}
		return json({ customer: updated });
	} catch (err) {
		const message = err instanceof Error ? err.message : 'No se pudo actualizar el cliente.';
		const status = message.includes('Ya existe') ? 409 : 400;
		return json({ error: message }, { status });
	}
};

export const DELETE: RequestHandler = async ({ params, locals, url, request }) => {
	if (!locals.user) {
		return json({ error: 'No autorizado' }, { status: 401 });
	}

	const body = await request.json().catch(() => ({}));
	const businessIdParam =
		(typeof body.businessId === 'string' ? body.businessId.trim() : '') ||
		url.searchParams.get('business');
	const { activeBusiness } = await resolveBusinessOrRedirect(locals.user.id, businessIdParam);

	const id = params.id?.trim();
	if (!id) {
		return json({ error: 'ID de cliente requerido' }, { status: 400 });
	}

	const { customerService } = getServices();
	const deleted = await customerService.deleteCustomer(id, activeBusiness.id);
	if (!deleted) {
		return json({ error: 'Cliente no encontrado' }, { status: 404 });
	}
	return json({ success: true });
};
