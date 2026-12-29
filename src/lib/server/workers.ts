import { building } from '$app/env';
import {
	JOB_QUEUES,
	type IJobQueue
} from '#lib/shared/kernel';
import type { ZernioOutboundMessageJob } from '#lib/features/integrations/zernio/application/zernio-whatsapp.adapter';
import type { BotDebouncedReplyJob } from '#lib/features/messaging/application/chat.service';
import type { CustomTopicNotificationInput } from '#lib/features/notifications/domain/push-notification.port';
import { cleanupExpiredMessagingChannels } from '#lib/features/subscriptions/application/expired-channels-cleanup';
import { getServices } from './container';

const EXPIRED_CHANNELS_CRON = '0 0 * * *';
const EXPIRED_CHANNELS_TZ = 'America/Argentina/Buenos_Aires';
const EXPIRED_CHANNELS_SCHEDULE_KEY = 'daily-expired-channels-cleanup';

export type WebPushNotificationJob = {
	kind: 'custom_notification';
	payload: CustomTopicNotificationInput;
};

/**
 * Resuelve el límite de envíos por minuto hacia Zernio desde `ZERNIO_RATE_LIMIT_RPM`.
 * Por defecto usa 50 req/min (margen seguro bajo el límite oficial de 60 req/min para 1–2 cuentas;
 * subir a 500 cuando el workspace supere las 2 cuentas conectadas).
 */
export function resolveZernioRateLimitRpm(): number {
	const raw = Number(process.env.ZERNIO_RATE_LIMIT_RPM);
	if (Number.isFinite(raw) && raw >= 1) {
		return Math.floor(raw);
	}
	return 50;
}

const globalForWorkers = globalThis as unknown as {
	_workersStarted?: boolean;
	_workersStartPromise?: Promise<void>;
};

/**
 * Registra e inicia los workers de fondo sobre la cola configurada (`pg-boss` en Postgres o `InMemoryJobQueue` en PGlite).
 * Es idempotente y seguro llamarlo desde `hooks.server.ts -> init()`.
 */
export async function startBackgroundWorkers(customQueue?: IJobQueue): Promise<void> {
	if (building) return;
	if (!customQueue && globalForWorkers._workersStarted) return;

	const run = async () => {
		const services = getServices();
		const queue = customQueue ?? services.jobQueue;
		const zernioRpm = resolveZernioRateLimitRpm();

		await queue.start();

		// 1. Envíos salientes a WhatsApp vía Zernio regulados al rate limit del workspace + fairness por negocio.
		// Usa Postgres LISTEN/NOTIFY para despertar en <5ms al encolar y casi 0 queries en reposo (backstop 30s).
		await queue.ensureQueue(JOB_QUEUES.ZERNIO_SEND_MESSAGE, {
			retryLimit: 5,
			retryDelaySeconds: 5,
			retryBackoff: true,
			retryDelayMaxSeconds: 120,
			expireInSeconds: 120,
			notify: true
		});
		await queue.registerWorker<ZernioOutboundMessageJob>(
			JOB_QUEUES.ZERNIO_SEND_MESSAGE,
			async (job) => {
				await services.zernioWhatsAppAdapter.deliverQueuedMessage(job.data);
			},
			{
				concurrency: zernioRpm > 120 ? 2 : 1,
				groupConcurrency: 1,
				pollingIntervalSeconds: 2,
				notifyPollingIntervalSeconds: 30,
				rateLimitPerMinute: zernioRpm,
				maxRateLimitRequeues: 6
			}
		);

		// 2. Debounce durable de respuestas del Bot de IA (jobs diferidos con startAfter ~10s).
		// Polling liviano de 2s (imperceptible frente a una ventana de debounce de 10s).
		await queue.ensureQueue(JOB_QUEUES.BOT_DEBOUNCED_REPLY, {
			retryLimit: 2,
			retryDelaySeconds: 10,
			retryBackoff: true,
			expireInSeconds: 180,
			notify: false
		});
		await queue.registerWorker<BotDebouncedReplyJob>(
			JOB_QUEUES.BOT_DEBOUNCED_REPLY,
			async (job) => {
				await services.chatService.executeQueuedBotReply(job.data);
			},
			{
				concurrency: 2,
				groupConcurrency: 1,
				pollingIntervalSeconds: 2
			}
		);

		// 3. Notificaciones Web Push con LISTEN/NOTIFY (despierta al instante, backstop 30s en reposo).
		await queue.ensureQueue(JOB_QUEUES.NOTIFICATIONS_WEB_PUSH, {
			retryLimit: 3,
			retryDelaySeconds: 5,
			retryBackoff: true,
			expireInSeconds: 60,
			notify: true
		});
		await queue.registerWorker<WebPushNotificationJob>(
			JOB_QUEUES.NOTIFICATIONS_WEB_PUSH,
			async (job) => {
				if (job.data.kind === 'custom_notification') {
					await services.pushNotificationService.notifyCustomTopic(job.data.payload);
				}
			},
			{
				concurrency: 1,
				groupConcurrency: 1,
				pollingIntervalSeconds: 3,
				notifyPollingIntervalSeconds: 30
			}
		);

		// 4. Limpieza diaria de canales Zernio en planes vencidos a las 00:00 (Argentina) vía pg-boss schedule.
		await queue.ensureQueue(JOB_QUEUES.SUBSCRIPTIONS_EXPIRED_CHANNELS_CLEANUP, {
			retryLimit: 2,
			retryDelaySeconds: 60,
			retryBackoff: true,
			expireInSeconds: 300,
			notify: false
		});
		await queue.registerWorker<Record<string, unknown>>(
			JOB_QUEUES.SUBSCRIPTIONS_EXPIRED_CHANNELS_CLEANUP,
			async () => {
				await cleanupExpiredMessagingChannels({
					entitlementService: services.entitlementService,
					channelDisconnector: services.zernioWhatsAppAdapter
				});
			},
			{
				concurrency: 1,
				pollingIntervalSeconds: 60
			}
		);
		await queue.schedule?.(
			JOB_QUEUES.SUBSCRIPTIONS_EXPIRED_CHANNELS_CLEANUP,
			EXPIRED_CHANNELS_CRON,
			{},
			{
				tz: EXPIRED_CHANNELS_TZ,
				key: EXPIRED_CHANNELS_SCHEDULE_KEY
			}
		);

		if (!customQueue) {
			globalForWorkers._workersStarted = true;
		}
		console.log(
			`[Workers] Colas activas en "${queue.backend}" (Zernio rate limit: ${zernioRpm} req/min).`
		);
	};

	if (customQueue) {
		await run();
		return;
	}

	if (!globalForWorkers._workersStartPromise) {
		globalForWorkers._workersStartPromise = run().catch((err) => {
			globalForWorkers._workersStartPromise = undefined;
			throw err;
		});
	}
	await globalForWorkers._workersStartPromise;
}
