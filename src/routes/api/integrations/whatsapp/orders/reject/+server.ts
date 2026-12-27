import { json, type RequestHandler } from '@sveltejs/kit';
import { requireBusinessApiAccess } from '#lib/server/business-resolver';
import { getServices } from '#lib/server/container';
import { getDb } from '#lib/server/db/index';
import { orders } from '#lib/server/db/schema';
import { eq, and } from 'drizzle-orm';

export const POST: RequestHandler = async ({ request, locals }) => {
	const body = await request.json().catch(() => ({}));
	const { businessId, orderId, reason, sendWhatsApp = true, channel = 'whatsapp' } = body;

	if (!businessId || !orderId) {
		return json({ error: 'businessId y orderId son requeridos' }, { status: 400 });
	}

	const access = await requireBusinessApiAccess(locals, businessId, ['messages', 'orders']);
	if (!access.ok) return access.response;

	const db = getDb();
	const order = await db.query.orders.findFirst({
		where: and(eq(orders.id, orderId), eq(orders.businessId, businessId))
	});

	if (!order) {
		return json({ error: 'Pedido no encontrado' }, { status: 404 });
	}

	// Actualización atómica e idempotente: solo rechaza si sigue en estado 'unconfirmed'
	const updatedRows = await db
		.update(orders)
		.set({
			status: 'cancelled',
			notes: reason ? `${order.notes || ''} [Rechazado: ${reason}]`.trim() : order.notes,
			updatedAt: new Date()
		})
		.where(
			and(
				eq(orders.id, orderId),
				eq(orders.businessId, businessId),
				eq(orders.status, 'unconfirmed')
			)
		)
		.returning({ id: orders.id });

	const { chatService } = getServices();
	const customerContact = order.transactionId?.trim();

	if (updatedRows.length === 0) {
		chatService.broadcast(businessId, {
			type: 'whatsapp:order_resolved',
			businessId,
			orderId: order.id,
			status:
				order.status === 'cancelled'
					? 'cancelled'
					: order.status === 'completed'
						? 'completed'
						: 'pending',
			paidAmount: order.paidAmount,
			paymentStatus: order.paymentStatus,
			phone: customerContact || null
		});

		if (order.status === 'cancelled') {
			return json({
				success: true,
				alreadyResolved: true,
				orderId: order.id,
				orderNumber: order.orderNumber,
				status: order.status
			});
		}

		return json(
			{
				error: `No se puede rechazar: el pedido #${order.orderNumber} ya fue confirmado en otro dispositivo.`,
				conflict: true,
				orderId: order.id,
				status: order.status
			},
			{ status: 409 }
		);
	}

	chatService.broadcast(businessId, {
		type: 'whatsapp:order_resolved',
		businessId,
		orderId: order.id,
		status: 'cancelled',
		phone: customerContact || null
	});

	const actor = {
		type: 'user' as const,
		userId: locals.user?.id ?? null,
		name: locals.user?.name || locals.user?.email || 'Equipo'
	};

	if (customerContact) {
		await chatService.recordChatEvent({
			businessId,
			channel,
			customerPhone: customerContact,
			type: 'order_cancelled',
			mode: 'manual',
			actorType: 'user',
			actorUserId: actor.userId,
			actorName: actor.name,
			title: `Pedido #${order.orderNumber} rechazado`,
			summary: reason ? `Motivo: ${reason}` : null,
			payload: {
				orderId: order.id,
				orderNumber: order.orderNumber,
				orderStatus: 'cancelled',
				totalAmount: order.totalAmount,
				...(reason ? { reason } : {})
			}
		});
	}

	// Notificar al cliente por el canal de mensajería activo si hay un contacto registrado
	if (customerContact && sendWhatsApp) {
		const reasonText = reason ? ` Motivo: ${reason}.` : '';
		const msg = `¡Hola ${order.customerName}! Te informamos que tu pedido #${order.orderNumber} no pudo ser confirmado.${reasonText} Si deseas consultar alternativas o reprogramar tu pedido, escríbenos por aquí. ¡Muchas gracias!`;
		chatService.sendMessage(businessId, customerContact, msg, channel, false, actor).catch((err) => {
			console.error('[Reject Order] Error enviando notificación al cliente:', err);
		});
	}

	return json({
		success: true,
		orderId: order.id,
		orderNumber: order.orderNumber,
		status: 'cancelled'
	});
};
