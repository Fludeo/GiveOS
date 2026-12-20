import type { RequestHandler } from './$types';
import { and, count, desc, eq, isNotNull, isNull } from 'drizzle-orm';
import { getDb } from '#lib/server/db/index';
import { chatSessions, orders } from '#lib/server/db/schema';
import { getServices } from '#lib/server/container';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';
import type { RealtimeEvent } from '#lib/features/integrations/whatsapp/domain/whatsapp.entity';

export const GET: RequestHandler = async ({ url, locals }) => {
	if (!locals.user) {
		return new Response('No autorizado', { status: 401 });
	}

	const businessId = url.searchParams.get('businessId') || url.searchParams.get('business');
	if (!businessId) {
		return new Response('businessId requerido', { status: 400 });
	}

	// Verificar acceso del usuario a este negocio
	try {
		await resolveBusinessOrRedirect(locals.user.id, businessId);
	} catch (e) {
		return new Response('Acceso no autorizado al negocio', { status: 403 });
	}

	const { zernioWhatsAppAdapter, chatService } = getServices();
	const sessionInfo = await zernioWhatsAppAdapter.getSessionInfoAsync(businessId);

	// Contar alertas de chat sin atender (lastAlertTopicId != null y lastAlertAcknowledgedAt == null),
	// ordenadas de la más reciente a la más antigua para mostrar cantidad y color en el badge de Mensajes.
	const db = getDb();
	const [unattendedAlertRows, [businessUnconfirmedRow]] = await Promise.all([
		db
			.select({
				phone: chatSessions.customerPhone,
				topicId: chatSessions.lastAlertTopicId
			})
			.from(chatSessions)
			.where(
				and(
					eq(chatSessions.businessId, businessId),
					isNotNull(chatSessions.lastAlertTopicId),
					isNull(chatSessions.lastAlertAcknowledgedAt)
				)
			)
			.orderBy(desc(chatSessions.lastAlertAt)),
		db
			.select({ total: count() })
			.from(orders)
			.where(
				and(
					eq(orders.businessId, businessId),
					eq(orders.status, 'unconfirmed'),
					isNull(orders.transactionId)
				)
			)
	]);
	const seenAlertPhones = new Set<string>();
	const initialUnattendedAlerts: Array<{ phone: string; topicId: string }> = [];
	for (const r of unattendedAlertRows) {
		const norm = String(r.phone || '').replace(/\D/g, '') || String(r.phone || '').trim();
		if (!norm || !r.topicId || seenAlertPhones.has(norm)) continue;
		seenAlertPhones.add(norm);
		initialUnattendedAlerts.push({ phone: r.phone, topicId: r.topicId });
	}
	const initialChatAlertCount = initialUnattendedAlerts.length;
	const initialBusinessUnconfirmedCount = Number(businessUnconfirmedRow?.total ?? 0);

	let keepAliveTimer: NodeJS.Timeout | null = null;
	let unsubscribe: (() => void) | null = null;

	const stream = new ReadableStream({
		start(controller) {
			const encoder = new TextEncoder();

			function sendEvent(event: RealtimeEvent) {
				const payload = `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
				controller.enqueue(encoder.encode(payload));
			}

			// 1. Emitir estado inicial actual y conteo real de pedidos por confirmar
			sendEvent({
				type: 'whatsapp:status',
				businessId,
				status: sessionInfo.status,
				phone: sessionInfo.phone,
				pushName: sessionInfo.pushName
			});

			sendEvent({
				type: 'whatsapp:unconfirmed_count',
				businessId,
				count: initialChatAlertCount,
				businessCount: initialBusinessUnconfirmedCount,
				unattendedAlerts: initialUnattendedAlerts
			} as any);

			// 2. Suscribirse a eventos en tiempo real (agnóstico al canal)
			unsubscribe = chatService.subscribe(businessId, (event) => {
				sendEvent(event);
			});

			// 3. Keep-alive cada 25 segundos para mantener el canal abierto
			keepAliveTimer = setInterval(() => {
				try {
					controller.enqueue(encoder.encode(': ping\n\n'));
				} catch (_) {}
			}, 25000);
		},
		cancel() {
			if (keepAliveTimer) clearInterval(keepAliveTimer);
			if (unsubscribe) unsubscribe();
		}
	});

	return new Response(stream, {
		headers: {
			'Content-Type': 'text/event-stream; charset=utf-8',
			'Cache-Control': 'no-cache, no-transform',
			Connection: 'keep-alive',
			'X-Accel-Buffering': 'no'
		}
	});
};
