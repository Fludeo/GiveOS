import { json, type RequestHandler } from '@sveltejs/kit';
import { requireBusinessApiAccess } from '#lib/server/business-resolver';
import { getServices } from '#lib/server/container';
import {
	getEffectiveDeliveryMethods,
	getEffectivePaymentMethods
} from '#lib/features/businesses/domain/commerce-methods.entity';

export const GET: RequestHandler = async ({ url, locals }) => {
	if (!locals.user) {
		return json({ error: 'No autorizado' }, { status: 401 });
	}

	const businessId = url.searchParams.get('businessId')?.trim() || '';
	if (!businessId) {
		return json({ error: 'businessId requerido' }, { status: 400 });
	}

	const access = await requireBusinessApiAccess(locals, businessId, [
		'settings',
		'orders',
		'messages'
	]);
	if (!access.ok) return access.response;

	const { activeBusiness } = access;
	return json({
		success: true,
		deliveryMethods: getEffectiveDeliveryMethods(activeBusiness.settings),
		paymentMethods: getEffectivePaymentMethods(activeBusiness.settings)
	});
};

export const PUT: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) {
		return json({ error: 'No autorizado' }, { status: 401 });
	}

	const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
	const businessId = typeof body.businessId === 'string' ? body.businessId.trim() : '';
	const hasDelivery = Array.isArray(body.deliveryMethods);
	const hasPayment = Array.isArray(body.paymentMethods);

	if (!businessId || (!hasDelivery && !hasPayment)) {
		return json(
			{ error: 'businessId y al menos deliveryMethods o paymentMethods (array) son requeridos' },
			{ status: 400 }
		);
	}

	const access = await requireBusinessApiAccess(locals, businessId, 'settings');
	if (!access.ok) return access.response;

	try {
		const { businessService } = getServices();
		const updated = await businessService.updateCommerceMethods(locals.user.id, businessId, {
			...(hasDelivery ? { deliveryMethods: body.deliveryMethods as unknown[] } : {}),
			...(hasPayment ? { paymentMethods: body.paymentMethods as unknown[] } : {})
		});

		return json({
			success: true,
			deliveryMethods: updated.deliveryMethods,
			paymentMethods: updated.paymentMethods
		});
	} catch (err) {
		return json(
			{
				error:
					err instanceof Error
						? err.message
						: 'No se pudieron actualizar los métodos de entrega y pago.'
			},
			{ status: 400 }
		);
	}
};
