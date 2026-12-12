import type { RequestHandler } from './$types';
import { and, count, eq, isNotNull, isNull } from 'drizzle-orm';
import { getDb } from '#lib/server/db/index';
import { orders, chatSessions } from '#lib/server/db/schema';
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

	const { whatsappProvider, zernioWhatsAppAdapter, whatsAppSessionManager, chatService } =
		getServices();
	const sessionInfo =
		whatsappProvider === 'baileys' && whatsAppSessionManager
			? whatsAppSessionManager.getSessionInfo(businessId)
			: await zernioWhatsAppAdapter.getSessionInfoAsync(businessId);

	// Contar chats que requieren atención humana (pedidos unconfirmed + sesiones pausadas) deduplicados por teléfono,
	// separados de pedidos del negocio sin chat para no duplicar badges en el sidebar
	const db = getDb();
	const [chatUnconfirmedRows, pausedSessionRows, [businessUnconfirmedRow]] = await Promise.all([
		db
			.select({ phone: orders.transactionId })
			.from(orders)
			.where(
				and(
					eq(orders.businessId, businessId),
					eq(orders.status, 'unconfirmed'),
					isNotNull(orders.transactionId)
				)
			),
		db
			.select({ phone: chatSessions.customerPhone })
			.from(chatSessions)
			.where(and(eq(chatSessions.businessId, businessId), eq(chatSessions.botPaused, true))),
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
	const attentionPhones = new Set<string>();
	for (const r of chatUnconfirmedRows) {
		const norm = String(r.phone || '').replace(/\D/g, '') || String(r.phone || '').trim();
		if (norm) attentionPhones.add(norm);
	}
	for (const r of pausedSessionRows) {
		const norm = String(r.phone || '').replace(/\D/g, '') || String(r.phone || '').trim();
		if (norm) attentionPhones.add(norm);
	}
	const initialChatUnconfirmedCount = attentionPhones.size;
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
				count: initialChatUnconfirmedCount,
				businessCount: initialBusinessUnconfirmedCount
			});

			if (sessionInfo.qr) {
				sendEvent({
					type: 'whatsapp:qr',
					businessId,
					qr: sessionInfo.qr
				});
			}

			// 2. Suscribirse a eventos en tiempo real (agnóstico al canal)
			if (whatsappProvider === 'baileys' && whatsAppSessionManager) {
				unsubscribe = whatsAppSessionManager.subscribe(businessId, (event) => {
					sendEvent(event);
				});
			} else {
				unsubscribe = chatService.subscribe(businessId, (event) => {
					sendEvent(event);
				});
			}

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
