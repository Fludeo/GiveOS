import { json, type RequestHandler } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { getDb } from '#lib/server/db/index';
import { orders, orderItems } from '#lib/server/db/schema';
import { getServices } from '#lib/server/container';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';
import { getEcommerceBotService } from '#lib/features/ai/application/ecommerce-bot.service';

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) {
		return json({ error: 'No autorizado' }, { status: 401 });
	}

	const body = await request.json().catch(() => ({}));
	const {
		businessId,
		action,
		draftId,
		contactId,
		channel = 'whatsapp',
		customerName,
		deliveryDate,
		notes,
		items
	} = body;

	if (!businessId || !action || !contactId) {
		return json({ error: 'businessId, action y contactId son requeridos' }, { status: 400 });
	}

	await resolveBusinessOrRedirect(locals.user.id, businessId);

	const botService = getEcommerceBotService();

	try {
		if (action === 'update') {
			const updated = await botService.updateOrderDraft({
				businessId,
				draftId,
				channel,
				customerPhone: contactId,
				customerName,
				deliveryDate,
				notes,
				items
			});
			return json({ success: true, draft: updated });
		}

		if (action === 'discard') {
			await botService.discardOrderDraft({
				businessId,
				draftId,
				channel,
				customerPhone: contactId
			});
			return json({ success: true });
		}

		if (action === 'convert') {
			const finalized = await botService.finalizeDraftOnPaymentProof({
				businessId,
				channel,
				customerPhone: contactId,
				customerName
			});

			if (!finalized.orderCreated) {
				return json(
					{
						error:
							finalized.replyText ||
							'El borrador no tiene productos válidos para convertir en pedido.'
					},
					{ status: 400 }
				);
			}

			const db = getDb();
			const fullOrder = await db.query.orders.findFirst({
				where: eq(orders.id, finalized.orderCreated.orderId)
			});
			const createdItems = await db.query.orderItems.findMany({
				where: eq(orderItems.orderId, finalized.orderCreated.orderId)
			});
			const enrichedOrder = {
				...(fullOrder || finalized.orderCreated),
				items: createdItems || []
			};

			const { chatService } = getServices();
			chatService.broadcast(businessId, {
				type: 'whatsapp:unconfirmed_order_created',
				businessId,
				channel,
				phone: contactId,
				order: enrichedOrder
			});

			return json({ success: true, order: enrichedOrder });
		}

		return json({ error: `Acción no soportada: ${action}` }, { status: 400 });
	} catch (err: any) {
		console.error('[API Draft Action] Error:', err);
		return json({ error: err?.message || 'Error procesando el borrador' }, { status: 500 });
	}
};
