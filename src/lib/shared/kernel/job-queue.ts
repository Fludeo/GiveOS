/**
 * Puerto agnóstico de cola de trabajos diferidos y regulados por tasa (Fase 4).
 *
 * Permite respaldar tareas en PostgreSQL mediante `pg-boss` (staging/producción)
 * y en memoria mediante `InMemoryJobQueue` (PGlite local / tests unitarios)
 * sin acoplar los servicios de aplicación al motor de colas.
 */

export const JOB_QUEUES = {
	ZERNIO_SEND_MESSAGE: 'zernio.send_message',
	BOT_DEBOUNCED_REPLY: 'bot.debounced_reply',
	NOTIFICATIONS_WEB_PUSH: 'notifications.web_push',
	SUBSCRIPTIONS_EXPIRED_CHANNELS_CLEANUP: 'subscriptions.expired_channels_cleanup'
} as const;

export type KnownJobQueueName = (typeof JOB_QUEUES)[keyof typeof JOB_QUEUES];

export interface JobQueueConfig {
	/** Cantidad máxima de reintentos automáticos ante errores transitorios. */
	retryLimit?: number;
	/** Segundos base entre reintentos. */
	retryDelaySeconds?: number;
	/** Habilita backoff exponencial en reintentos. */
	retryBackoff?: boolean;
	/** Tope máximo en segundos para el backoff exponencial. */
	retryDelayMaxSeconds?: number;
	/** Tiempo máximo de ejecución (en segundos) antes de considerar expirado el job. */
	expireInSeconds?: number;
	/** Habilita Postgres LISTEN/NOTIFY en la cola para despertar workers al instante con casi 0 polling en reposo. */
	notify?: boolean;
}

export interface EnqueueJobOptions {
	/** Mayor número = mayor prioridad (ej: manual=10, bot=5, sistema=1). */
	priority?: number;
	/** Retraso en segundos antes de que el job pueda ser ejecutado. */
	startAfterSeconds?: number;
	/** Clave lógica para identificar/cancelar jobs pendientes (ej. debounce por chat). */
	singletonKey?: string;
	/** Identificador de grupo para equidad multi-tenant (ej. businessId). */
	groupId?: string;
	retryLimit?: number;
	retryDelaySeconds?: number;
	retryBackoff?: boolean;
}

export interface RegisterWorkerOptions {
	/** Concurrencia máxima local de workers en esta instancia Node. */
	concurrency?: number;
	/** Concurrencia máxima simultánea por `groupId` (fairness multi-tenant). */
	groupConcurrency?: number;
	/** Intervalo de sondeo base en segundos para pg-boss cuando NOTIFY no aplica (default: 2). */
	pollingIntervalSeconds?: number;
	/** Intervalo de sondeo de respaldo en segundos mientras LISTEN/NOTIFY está activo (default: 30). */
	notifyPollingIntervalSeconds?: number;
	/** Límite máximo de ejecuciones por minuto en esta cola (ej. 50 para Zernio). */
	rateLimitPerMinute?: number;
	/** Máximo de re-encolados explícitos por `JobRateLimitError` (429 Retry-After). */
	maxRateLimitRequeues?: number;
}

export interface JobContext<T extends object = Record<string, unknown>> {
	id: string;
	name: string;
	data: T;
	retryCount: number;
	signal?: AbortSignal;
}

export type JobWorkerHandler<T extends object = Record<string, unknown>> = (
	job: JobContext<T>
) => Promise<void>;

/**
 * Error especial lanzado por un handler cuando un proveedor externo (ej. Zernio / Meta)
 * responde HTTP 429 (`rate_limited`). El motor de colas pausa el limitador compartido
 * durante `retryAfterSeconds` y re-encola el mismo payload conservando su Idempotency-Key.
 */
export class JobRateLimitError extends Error {
	readonly retryAfterSeconds: number;

	constructor(message: string, retryAfterSeconds = 15) {
		super(message);
		this.name = 'JobRateLimitError';
		this.retryAfterSeconds = Math.max(1, Math.ceil(retryAfterSeconds));
	}
}

/**
 * Limitador de tasa por espaciado mínimo (pacing) con soporte de penalización global (`Retry-After`).
 * Garantiza que un worker nunca supere `maxPerMinute` llamadas por minuto y que ante un `429`
 * todas las llamadas en cola esperen la ventana indicada antes de volver a golpear la API.
 */
export class TokenBucketRateLimiter {
	private readonly minIntervalMs: number;
	private nextAvailableAt = 0;

	constructor(maxPerMinute: number) {
		const safeRpm = Math.max(1, Number.isFinite(maxPerMinute) ? maxPerMinute : 50);
		this.minIntervalMs = Math.ceil(60_000 / safeRpm);
	}

	get intervalMs(): number {
		return this.minIntervalMs;
	}

	/**
	 * Desplaza la ventana compartida hacia adelante cuando el upstream devuelve `429 Retry-After`.
	 */
	penalize(retryAfterSeconds: number): void {
		const waitMs = Math.max(1_000, Math.ceil(retryAfterSeconds * 1_000));
		const until = Date.now() + waitMs;
		if (until > this.nextAvailableAt) {
			this.nextAvailableAt = until;
		}
	}

	/**
	 * Reserva el próximo slot disponible y espera hasta alcanzarlo.
	 * Es seguro ante llamadas concurrentes: cada caller reserva su propio timestamp escalonado.
	 */
	async acquire(signal?: AbortSignal): Promise<void> {
		const now = Date.now();
		const scheduledAt = Math.max(now, this.nextAvailableAt);
		this.nextAvailableAt = scheduledAt + this.minIntervalMs;

		const waitMs = scheduledAt - now;
		if (waitMs <= 0) return;

		await new Promise<void>((resolve, reject) => {
			if (signal?.aborted) {
				reject(new Error('Rate limiter wait aborted'));
				return;
			}
			const onAbort = () => {
				clearTimeout(timer);
				reject(new Error('Rate limiter wait aborted'));
			};
			const timer = setTimeout(() => {
				signal?.removeEventListener('abort', onAbort);
				resolve();
			}, waitMs);
			if (typeof timer.unref === 'function') {
				timer.unref();
			}
			signal?.addEventListener('abort', onAbort, { once: true });
		});
	}
}

export interface IJobQueue {
	readonly backend: 'pg-boss' | 'memory';
	isStarted(): boolean;
	start(): Promise<void>;
	stop(): Promise<void>;
	ensureQueue(name: string, options?: JobQueueConfig): Promise<void>;
	enqueue<T extends object>(
		name: string,
		data: T,
		options?: EnqueueJobOptions
	): Promise<string | null>;
	cancelByKey(name: string, singletonKey: string): Promise<number>;
	registerWorker<T extends object>(
		name: string,
		handler: JobWorkerHandler<T>,
		options?: RegisterWorkerOptions
	): Promise<void>;
	schedule?(
		name: string,
		cron: string,
		data?: Record<string, unknown>,
		options?: { tz?: string; key?: string }
	): Promise<void>;
}
