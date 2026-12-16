import fs from 'node:fs';
import { PgBoss } from 'pg-boss';
import {
	InMemoryJobQueue,
	JobRateLimitError,
	TokenBucketRateLimiter,
	type EnqueueJobOptions,
	type IJobQueue,
	type JobQueueConfig,
	type JobWorkerHandler,
	type RegisterWorkerOptions
} from '#lib/shared/kernel';

const RATE_LIMIT_REQUEUE_KEY = '__rateLimitRequeues';

export interface PgBossJobQueueOptions {
	connectionString: string;
	schema?: string;
	maxConnections?: number;
}

/**
 * Adaptador de `IJobQueue` respaldado por PostgreSQL mediante `pg-boss` v12.
 *
 * Características:
 * - Persiste jobs, prioridades, `startAfter` (debounce) y reintentos en el esquema `pgboss` de tu mismo PostgreSQL.
 * - Aplica fairness multi-tenant por `groupId` (`businessId`) para evitar que un negocio monopolice el cupo de Zernio.
 * - Ante `JobRateLimitError` (HTTP 429), penaliza el `TokenBucketRateLimiter` compartido y re-encola el job
 *   respetando exactamente el `Retry-After` del proveedor sin perder su `Idempotency-Key`.
 */
export class PgBossJobQueue implements IJobQueue {
	readonly backend = 'pg-boss' as const;

	private readonly boss: PgBoss;
	private started = false;
	private startPromise: Promise<void> | null = null;
	private ensuredQueues = new Set<string>();
	private shutdownHookAttached = false;

	constructor(options: PgBossJobQueueOptions) {
		this.boss = new PgBoss({
			connectionString: options.connectionString,
			schema: options.schema ?? 'pgboss',
			max: options.maxConnections ?? 3,
			// LISTEN/NOTIFY nativo: despierta workers en <5ms con ~0 queries/seg en reposo
			useListenNotify: true,
			// Housekeeping relajado para minimizar carga en PostgreSQL
			monitorIntervalSeconds: 120,
			maintenanceIntervalSeconds: 120,
			superviseIntervalSeconds: 120
		});

		this.boss.on('error', (err) => {
			console.error('[PgBossJobQueue] Error interno de pg-boss:', err);
		});
	}

	isStarted(): boolean {
		return this.started;
	}

	async start(): Promise<void> {
		if (this.started) return;
		if (!this.startPromise) {
			this.startPromise = (async () => {
				await this.boss.start();
				this.started = true;
				this.attachShutdownHooks();
				console.log('[PgBossJobQueue] Iniciado correctamente sobre PostgreSQL (schema: pgboss).');
			})().catch((err) => {
				this.startPromise = null;
				throw err;
			});
		}
		await this.startPromise;
	}

	async stop(): Promise<void> {
		if (!this.started) return;
		this.started = false;
		this.startPromise = null;
		await this.boss.stop({ graceful: true, timeout: 10_000 });
	}

	async ensureQueue(name: string, options?: JobQueueConfig): Promise<void> {
		await this.start();
		if (this.ensuredQueues.has(name)) return;
		await this.boss.createQueue(name, {
			policy: 'standard',
			retryLimit: options?.retryLimit ?? 3,
			retryDelay: options?.retryDelaySeconds ?? 5,
			retryBackoff: options?.retryBackoff ?? true,
			retryDelayMax: options?.retryDelayMaxSeconds ?? 300,
			expireInSeconds: options?.expireInSeconds ?? 120,
			notify: options?.notify ?? false
		});
		if (options?.notify !== undefined) {
			await this.boss.updateQueue(name, { notify: options.notify }).catch(() => {});
		}
		this.ensuredQueues.add(name);
	}

	async enqueue<T extends object>(
		name: string,
		data: T,
		options?: EnqueueJobOptions
	): Promise<string | null> {
		await this.ensureQueue(name);
		return this.boss.send(name, data, {
			priority: options?.priority,
			startAfter: options?.startAfterSeconds,
			singletonKey: options?.singletonKey,
			group: options?.groupId ? { id: options.groupId } : undefined,
			retryLimit: options?.retryLimit,
			retryDelay: options?.retryDelaySeconds,
			retryBackoff: options?.retryBackoff
		});
	}

	async cancelByKey(name: string, singletonKey: string): Promise<number> {
		if (!this.started) return 0;
		const queued = await this.boss.findJobs(name, {
			key: singletonKey,
			queued: true,
			limit: 50
		});
		if (!queued || queued.length === 0) return 0;
		const ids = queued.map((j) => j.id);
		await this.boss.cancel(name, ids);
		return ids.length;
	}

	async registerWorker<T extends object>(
		name: string,
		handler: JobWorkerHandler<T>,
		options?: RegisterWorkerOptions
	): Promise<void> {
		await this.ensureQueue(name);

		const rateLimiter =
			options?.rateLimitPerMinute && options.rateLimitPerMinute > 0
				? new TokenBucketRateLimiter(options.rateLimitPerMinute)
				: null;
		const maxRateLimitRequeues = Math.max(1, options?.maxRateLimitRequeues ?? 6);

		await this.boss.work<T>(
			name,
			{
				batchSize: 1,
				pollingIntervalSeconds: options?.pollingIntervalSeconds ?? 2,
				notifyPollingIntervalSeconds: options?.notifyPollingIntervalSeconds ?? 30,
				localConcurrency: Math.max(1, options?.concurrency ?? 1),
				localGroupConcurrency: options?.groupConcurrency
			},
			async (jobs) => {
				for (const job of jobs) {
					const rawData = (job.data ?? {}) as Record<string, unknown>;
					const prevRateLimitRequeues =
						typeof rawData[RATE_LIMIT_REQUEUE_KEY] === 'number'
							? (rawData[RATE_LIMIT_REQUEUE_KEY] as number)
							: 0;

					try {
						if (rateLimiter) {
							await rateLimiter.acquire(job.signal);
						}

						await handler({
							id: job.id,
							name: job.name,
							data: job.data,
							retryCount: job.retryCount,
							signal: job.signal
						});
					} catch (err) {
						if (err instanceof JobRateLimitError) {
							rateLimiter?.penalize(err.retryAfterSeconds);

							if (prevRateLimitRequeues < maxRateLimitRequeues) {
								console.warn(
									`[PgBossJobQueue] Rate limit (429) en "${name}" (${job.id}). Re-encolando en ${err.retryAfterSeconds}s (intento ${prevRateLimitRequeues + 1}/${maxRateLimitRequeues}).`
								);
								await this.boss.send(
									name,
									{
										...rawData,
										[RATE_LIMIT_REQUEUE_KEY]: prevRateLimitRequeues + 1
									},
									{
										startAfter: err.retryAfterSeconds,
										group: job.groupId ? { id: job.groupId } : undefined
									}
								);
								// Completar este intento para que pg-boss no dispare su propio retry paralelo
								continue;
							}
						}
						throw err;
					}
				}
			}
		);
	}

	async schedule(
		name: string,
		cron: string,
		data?: Record<string, unknown>,
		options?: { tz?: string; key?: string }
	): Promise<void> {
		await this.ensureQueue(name);
		await this.boss.schedule(name, cron, data ?? null, {
			tz: options?.tz,
			key: options?.key
		});
	}

	private attachShutdownHooks(): void {
		if (this.shutdownHookAttached) return;
		this.shutdownHookAttached = true;

		const shutdown = () => {
			void this.stop().catch((err) => {
				console.error('[PgBossJobQueue] Error durante shutdown:', err);
			});
		};
		process.once('SIGTERM', shutdown);
		process.once('SIGINT', shutdown);
	}
}

function resolvePostgresConnectionString(): string | null {
	if (process.env.USE_PGLITE === 'true') return null;

	let dbUrl = process.env.DATABASE_URL;
	if (!dbUrl && fs.existsSync('./.env')) {
		const match = fs.readFileSync('./.env', 'utf8').match(/^DATABASE_URL=(.+)$/m);
		if (match) dbUrl = match[1].trim();
	}

	if (dbUrl && (dbUrl.startsWith('postgres://') || dbUrl.startsWith('postgresql://'))) {
		return dbUrl;
	}
	return null;
}

const globalForQueue = globalThis as unknown as {
	_serverJobQueue?: IJobQueue;
};

/**
 * Devuelve la instancia singleton del motor de colas del servidor:
 * - Si hay `DATABASE_URL` de PostgreSQL (staging/producción), usa `PgBossJobQueue`.
 * - En desarrollo local con PGlite o sin PostgreSQL, usa `InMemoryJobQueue`.
 */
export function getServerJobQueue(): IJobQueue {
	if (!globalForQueue._serverJobQueue) {
		const pgUrl = resolvePostgresConnectionString();
		if (pgUrl) {
			globalForQueue._serverJobQueue = new PgBossJobQueue({ connectionString: pgUrl });
		} else {
			globalForQueue._serverJobQueue = new InMemoryJobQueue();
		}
	}
	return globalForQueue._serverJobQueue;
}
