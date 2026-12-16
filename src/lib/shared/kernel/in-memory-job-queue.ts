import { randomUUID } from 'node:crypto';
import {
	JobRateLimitError,
	TokenBucketRateLimiter,
	type EnqueueJobOptions,
	type IJobQueue,
	type JobQueueConfig,
	type JobWorkerHandler,
	type RegisterWorkerOptions
} from './job-queue';

interface StoredMemoryJob {
	id: string;
	name: string;
	data: Record<string, unknown>;
	priority: number;
	availableAt: number;
	singletonKey?: string;
	groupId?: string;
	retryLimit: number;
	retryDelaySeconds: number;
	retryBackoff: boolean;
	retryCount: number;
	rateLimitRequeues: number;
	createdSeq: number;
}

interface RegisteredMemoryWorker {
	handler: JobWorkerHandler<any>;
	concurrency: number;
	groupConcurrency: number;
	maxRateLimitRequeues: number;
	rateLimiter: TokenBucketRateLimiter | null;
	activeCount: number;
	activeByGroup: Map<string, number>;
}

/**
 * Implementación en memoria de `IJobQueue` para desarrollo local con PGlite y tests unitarios.
 * Soporta prioridades, retrasos (`startAfterSeconds`), cancelación por `singletonKey`,
 * equidad por `groupId`, rate-limiting y re-encolado en `JobRateLimitError`.
 */
export class InMemoryJobQueue implements IJobQueue {
	readonly backend = 'memory' as const;

	private started = false;
	private seq = 0;
	private queueConfigs = new Map<string, JobQueueConfig>();
	private queues = new Map<string, StoredMemoryJob[]>();
	private workers = new Map<string, RegisteredMemoryWorker>();
	private wakeTimers = new Map<string, ReturnType<typeof setTimeout>>();

	isStarted(): boolean {
		return this.started;
	}

	async start(): Promise<void> {
		this.started = true;
		for (const name of this.workers.keys()) {
			this.pump(name);
		}
	}

	async stop(): Promise<void> {
		this.started = false;
		for (const timer of this.wakeTimers.values()) {
			clearTimeout(timer);
		}
		this.wakeTimers.clear();
	}

	async ensureQueue(name: string, options?: JobQueueConfig): Promise<void> {
		this.queueConfigs.set(name, { ...this.queueConfigs.get(name), ...options });
		if (!this.queues.has(name)) {
			this.queues.set(name, []);
		}
	}

	async enqueue<T extends object>(
		name: string,
		data: T,
		options?: EnqueueJobOptions
	): Promise<string | null> {
		if (!this.queues.has(name)) {
			this.queues.set(name, []);
		}
		const defaults = this.queueConfigs.get(name);
		const delayMs = Math.max(0, (options?.startAfterSeconds ?? 0) * 1_000);
		const job: StoredMemoryJob = {
			id: randomUUID(),
			name,
			data: { ...(data as Record<string, unknown>) },
			priority: options?.priority ?? 0,
			availableAt: Date.now() + delayMs,
			singletonKey: options?.singletonKey,
			groupId: options?.groupId,
			retryLimit: options?.retryLimit ?? defaults?.retryLimit ?? 3,
			retryDelaySeconds: options?.retryDelaySeconds ?? defaults?.retryDelaySeconds ?? 2,
			retryBackoff: options?.retryBackoff ?? defaults?.retryBackoff ?? true,
			retryCount: 0,
			rateLimitRequeues: 0,
			createdSeq: ++this.seq
		};

		this.queues.get(name)!.push(job);
		if (this.started) {
			this.pump(name);
		}
		return job.id;
	}

	async cancelByKey(name: string, singletonKey: string): Promise<number> {
		const list = this.queues.get(name);
		if (!list || list.length === 0) return 0;
		const before = list.length;
		const remaining = list.filter((j) => j.singletonKey !== singletonKey);
		this.queues.set(name, remaining);
		return before - remaining.length;
	}

	async registerWorker<T extends object>(
		name: string,
		handler: JobWorkerHandler<T>,
		options?: RegisterWorkerOptions
	): Promise<void> {
		if (!this.queues.has(name)) {
			this.queues.set(name, []);
		}
		const rateLimiter =
			options?.rateLimitPerMinute && options.rateLimitPerMinute > 0
				? new TokenBucketRateLimiter(options.rateLimitPerMinute)
				: null;

		this.workers.set(name, {
			handler: handler as JobWorkerHandler<any>,
			concurrency: Math.max(1, options?.concurrency ?? 1),
			groupConcurrency: Math.max(1, options?.groupConcurrency ?? 100),
			maxRateLimitRequeues: Math.max(1, options?.maxRateLimitRequeues ?? 6),
			rateLimiter,
			activeCount: 0,
			activeByGroup: new Map()
		});

		if (this.started) {
			this.pump(name);
		}
	}

	/** Utilidad para inspección en tests unitarios. */
	getPendingCount(name: string): number {
		return this.queues.get(name)?.length ?? 0;
	}

	private scheduleWake(name: string, delayMs: number): void {
		const existing = this.wakeTimers.get(name);
		if (existing) clearTimeout(existing);
		const timer = setTimeout(() => {
			this.wakeTimers.delete(name);
			this.pump(name);
		}, Math.max(1, delayMs));
		if (typeof timer.unref === 'function') {
			timer.unref();
		}
		this.wakeTimers.set(name, timer);
	}

	private pump(name: string): void {
		if (!this.started) return;
		const worker = this.workers.get(name);
		const list = this.queues.get(name);
		if (!worker || !list || list.length === 0) return;

		// Ordenar por prioridad descendente, luego FIFO
		list.sort((a, b) => b.priority - a.priority || a.createdSeq - b.createdSeq);

		const now = Date.now();
		let earliestFuture: number | null = null;

		while (worker.activeCount < worker.concurrency) {
			let pickedIdx = -1;

			for (let i = 0; i < list.length; i++) {
				const candidate = list[i];
				if (candidate.availableAt > now) {
					if (earliestFuture === null || candidate.availableAt < earliestFuture) {
						earliestFuture = candidate.availableAt;
					}
					continue;
				}
				if (candidate.groupId) {
					const inGroup = worker.activeByGroup.get(candidate.groupId) ?? 0;
					if (inGroup >= worker.groupConcurrency) {
						continue;
					}
				}
				pickedIdx = i;
				break;
			}

			if (pickedIdx === -1) break;

			const [job] = list.splice(pickedIdx, 1);
			worker.activeCount++;
			if (job.groupId) {
				worker.activeByGroup.set(job.groupId, (worker.activeByGroup.get(job.groupId) ?? 0) + 1);
			}

			void this.executeJob(name, worker, job);
		}

		if (earliestFuture !== null) {
			this.scheduleWake(name, Math.max(5, earliestFuture - Date.now()));
		}
	}

	private async executeJob(
		name: string,
		worker: RegisteredMemoryWorker,
		job: StoredMemoryJob
	): Promise<void> {
		try {
			if (worker.rateLimiter) {
				await worker.rateLimiter.acquire();
			}
			await worker.handler({
				id: job.id,
				name: job.name,
				data: job.data,
				retryCount: job.retryCount
			});
		} catch (err) {
			if (err instanceof JobRateLimitError) {
				worker.rateLimiter?.penalize(err.retryAfterSeconds);
				if (job.rateLimitRequeues < worker.maxRateLimitRequeues) {
					job.rateLimitRequeues++;
					job.availableAt = Date.now() + err.retryAfterSeconds * 1_000;
					this.queues.get(name)?.push(job);
				} else {
					console.error(
						`[InMemoryJobQueue] Job "${name}" (${job.id}) superó máximo de reintentos por rate limit:`,
						err.message
					);
				}
			} else if (job.retryCount < job.retryLimit) {
				job.retryCount++;
				const multiplier = job.retryBackoff ? 2 ** (job.retryCount - 1) : 1;
				const backoffMs = Math.max(100, job.retryDelaySeconds * multiplier * 1_000);
				job.availableAt = Date.now() + backoffMs;
				this.queues.get(name)?.push(job);
			} else {
				console.error(`[InMemoryJobQueue] Job "${name}" (${job.id}) falló definitivamente:`, err);
			}
		} finally {
			worker.activeCount = Math.max(0, worker.activeCount - 1);
			if (job.groupId) {
				const cur = (worker.activeByGroup.get(job.groupId) ?? 1) - 1;
				if (cur <= 0) worker.activeByGroup.delete(job.groupId);
				else worker.activeByGroup.set(job.groupId, cur);
			}
			this.pump(name);
		}
	}
}
