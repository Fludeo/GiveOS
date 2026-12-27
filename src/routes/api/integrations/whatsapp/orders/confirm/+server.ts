import { json, type RequestHandler } from '@sveltejs/kit';
import { requireBusinessApiAccess } from '#lib/server/business-resolver';
import { getServices } from '#lib/server/container';
import { getDb } from '#lib/server/db/index';
import { orders } from '#lib/server/db/schema';
import { eq, and } from 'drizzle-orm';

export const POST: RequestHandler = async ({ request, locals }) => {
	const body = await request.json().catch(() => ({}));
	const { businessId, orderId, paidAmount, sendWhatsApp = true, channel = 'whatsapp' } = body;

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

	const payment =
		typeof paidAmount === 'number' && Number.isFinite(paidAmount) && paidAmount >= 0
			? paidAmount
			: order.totalAmount;

	const { chatService, orderService } = getServices();
	const customerContact = order.transactionId?.trim();

	const handleAlreadyResolved = (resolved: typeof order) => {
		chatService.broadcast(businessId, {
			type: 'whatsapp:order_resolved',
			businessId,
			orderId: resolved.id,
			status:
				resolved.status === 'cancelled'
					? 'cancelled'
					: resolved.status === 'completed'
						? 'completed'
						: 'pending',
			paidAmount: resolved.paidAmount,
			paymentStatus: resolved.paymentStatus,
			phone: customerContact || null
		});

		// Mismo estado confirmado y mismo monto => idempotente (200 OK)
		if (
			(resolved.status === 'pending' || resolved.status === 'completed') &&
			Math.abs((resolved.paidAmount ?? 0) - payment) < 0.01
		) {
			return json({
				success: true,
				alreadyResolved: true,
				order: {
					id: resolved.id,
					orderNumber: resolved.orderNumber,
					status: resolved.status,
					paymentStatus: resolved.paymentStatus,
					paidAmount: resolved.paidAmount
				}
			});
		}

		// Estado opuesto o monto distinto => 409 Conflict con detalle real
		const conflictMsg =
			resolved.status === 'cancelled'
				? `Este pedido (#${resolved.orderNumber}) ya fue rechazado/cancelado en otro dispositivo.`
				: `Este pedido (#${resolved.orderNumber}) ya fue confirmado en otro dispositivo con un pago de $${(resolved.paidAmount ?? 0).toLocaleString('es-AR')}.`;
		return json(
			{
				error: conflictMsg,
				conflict: true,
				order: {
					id: resolved.id,
					orderNumber: resolved.orderNumber,
					status: resolved.status,
					paymentStatus: resolved.paymentStatus,
					paidAmount: resolved.paidAmount
				}
			},
			{ status: 409 }
		);
	};

	if (order.status !== 'unconfirmed') {
		return handleAlreadyResolved(order);
	}

	let confirmedOrder;
	try {
		confirmedOrder = await orderService.confirmOrder(businessId, orderId, {
			paidAmount: payment
		});
	} catch (err) {
		const latest = await db.query.orders.findFirst({
			where: and(eq(orders.id, orderId), eq(orders.businessId, businessId))
		});
		if (latest && latest.status !== 'unconfirmed') {
			return handleAlreadyResolved(latest);
		}
		return json(
			{
				error: err instanceof Error ? err.message : 'Error al confirmar el pedido.'
			},
			{ status: 400 }
		);
	}

	// Sincronizar todos los dispositivos abiertos inmediatamente
	chatService.broadcast(businessId, {
		type: 'whatsapp:order_resolved',
		businessId,
		orderId: confirmedOrder.id,
		status: confirmedOrder.status === 'completed' ? 'completed' : 'pending',
		paidAmount: confirmedOrder.paidAmount,
		paymentStatus: confirmedOrder.paymentStatus,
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
			type: 'order_confirmed',
			mode: 'manual',
			actorType: 'user',
			actorUserId: actor.userId,
			actorName: actor.name,
			title: `Pedido #${confirmedOrder.orderNumber} confirmado`,
			summary:
				confirmedOrder.paidAmount > 0
					? `Pago: $${confirmedOrder.paidAmount.toLocaleString('es-AR')} / $${confirmedOrder.totalAmount.toLocaleString('es-AR')}`
					: `Total: $${confirmedOrder.totalAmount.toLocaleString('es-AR')}`,
			payload: {
				orderId: confirmedOrder.id,
				orderNumber: confirmedOrder.orderNumber,
				orderStatus: confirmedOrder.status,
				totalAmount: confirmedOrder.totalAmount,
				paidAmount: confirmedOrder.paidAmount
			}
		});
	}

	// Notificar al cliente por el canal de mensajería activo si hay un contacto registrado
	if (customerContact && sendWhatsApp) {
		const currency = '$';
		const msg =
			confirmedOrder.paidAmount > 0
				? `¡Hola ${confirmedOrder.customerName}! Confirmamos el pago de ${currency}${confirmedOrder.paidAmount.toLocaleString('es-AR')} para tu pedido #${confirmedOrder.orderNumber}. Ya está agendado y en preparación. ¡Muchas gracias por tu compra!`
				: `¡Hola ${confirmedOrder.customerName}! Confirmamos tu pedido #${confirmedOrder.orderNumber}. Ya está agendado y en preparación. ¡Muchas gracias por tu compra!`;
		chatService.sendMessage(businessId, customerContact, msg, channel, false, actor).catch((err) => {
			console.error('[Confirm Order] Error enviando notificación al cliente:', err);
		});
	}

	return json({
		success: true,
		order: {
			id: confirmedOrder.id,
			orderNumber: confirmedOrder.orderNumber,
			status: confirmedOrder.status,
			paymentStatus: confirmedOrder.paymentStatus,
			paidAmount: confirmedOrder.paidAmount
		}
	});
};
