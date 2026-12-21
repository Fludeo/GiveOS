import { json, type RequestHandler } from '@sveltejs/kit';
import { requireBusinessApiAccess } from '#lib/server/business-resolver';
import { getServices } from '#lib/server/container';

export const GET: RequestHandler = async ({ url, locals }) => {
	const businessIdParam = url.searchParams.get('business');
	const access = await requireBusinessApiAccess(locals, businessIdParam, [
		'customers',
		'orders',
		'messages'
	]);
	if (!access.ok) return access.response;
	const { activeBusiness } = access;

	const q = url.searchParams.get('q') ?? '';
	const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit') ?? 15) || 15));

	const { customerService } = getServices();
	const customers = await customerService.searchCustomers(activeBusiness.id, q, limit);

	return json({ customers });
};

export const POST: RequestHandler = async ({ request, locals, url }) => {
	const body = await request.json().catch(() => ({}));
	const businessIdParam =
		(typeof body.businessId === 'string' ? body.businessId.trim() : '') ||
		url.searchParams.get('business');
	const access = await requireBusinessApiAccess(locals, businessIdParam, ['customers', 'orders']);
	if (!access.ok) return access.response;
	const { activeBusiness } = access;

	const name = typeof body.name === 'string' ? body.name.trim() : '';
	const phone = typeof body.phone === 'string' ? body.phone.trim() : '';
	const email = typeof body.email === 'string' ? body.email.trim() : null;
	const notes = typeof body.notes === 'string' ? body.notes.trim() : null;

	if (!name) {
		return json({ error: 'El nombre del cliente es obligatorio.' }, { status: 400 });
	}

	const { customerService } = getServices();
	try {
		const customer = await customerService.createCustomer({
			businessId: activeBusiness.id,
			name,
			phone,
			email,
			notes
		});
		return json({ customer }, { status: 201 });
	} catch (err) {
		const message = err instanceof Error ? err.message : 'No se pudo crear el cliente.';
		const status = message.includes('Ya existe') ? 409 : 400;
		return json({ error: message }, { status });
	}
};
