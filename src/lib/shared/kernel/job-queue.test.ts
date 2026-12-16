import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	InMemoryJobQueue,
	JobRateLimitError,
	TokenBucketRateLimiter
} from './index';

describe('TokenBucketRateLimiter', () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	it('computes minimum interval from RPM and spaces concurrent acquisitions', async () => {
		vi.useFakeTimers();
		const limiter = new TokenBucketRateLimiter(60); // 1000ms interval
		expect(limiter.intervalMs).toBe(1000);

		const resolvedAt: number[] = [];
		const start = Date.now();

		const p1 = limiter.acquire().then(() => resolvedAt.push(Date.now() - start));
		const p2 = limiter.acquire().then(() => resolvedAt.push(Date.now() - start));
		const p3 = limiter.acquire().then(() => resolvedAt.push(Date.now() - start));

		await vi.advanceTimersByTimeAsync(2500);
		await Promise.all([p1, p2, p3]);

		expect(resolvedAt).toEqual([0, 1000, 2000]);
	});

	it('delays subsequent callers after penalize(retryAfterSeconds)', async () => {
		vi.useFakeTimers();
		const limiter = new TokenBucketRateLimiter(600); // 100ms interval
		limiter.penalize(5);

		let done = false;
		const p = limiter.acquire().then(() => {
			done = true;
		});

		await vi.advanceTimersByTimeAsync(4900);
		expect(done).toBe(false);

		await vi.advanceTimersByTimeAsync(200);
		await p;
		expect(done).toBe(true);
	});
});

describe('InMemoryJobQueue', () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	it('executes higher priority jobs first and supports cancelByKey for debounce', async () => {
		vi.useFakeTimers();
		const queue = new InMemoryJobQueue();
		const processed: string[] = [];

		await queue.ensureQueue('test.queue');
		await queue.enqueue('test.queue', { label: 'low-bot' }, { priority: 5 });
		await queue.enqueue('test.queue', { label: 'high-manual' }, { priority: 10 });
		await queue.enqueue(
			'test.queue',
			{ label: 'cancelled-debounce' },
			{ priority: 5, startAfterSeconds: 5, singletonKey: 'chat-1' }
		);

		const cancelled = await queue.cancelByKey('test.queue', 'chat-1');
		expect(cancelled).toBe(1);

		await queue.registerWorker<{ label: string }>(
			'test.queue',
			async (job) => {
				processed.push(job.data.label);
			},
			{ concurrency: 1 }
		);
		await queue.start();
		await vi.advanceTimersByTimeAsync(6000);

		expect(processed).toEqual(['high-manual', 'low-bot']);
		await queue.stop();
	});

	it('requeues on JobRateLimitError respecting retryAfterSeconds and preserving payload', async () => {
		vi.useFakeTimers();
		const queue = new InMemoryJobQueue();
		const attempts: Array<{ idempotencyKey: string; at: number }> = [];
		const start = Date.now();
		let failOnce = true;

		await queue.registerWorker<{ idempotencyKey: string }>(
			'zernio.test',
			async (job) => {
				attempts.push({ idempotencyKey: job.data.idempotencyKey, at: Date.now() - start });
				if (failOnce) {
					failOnce = false;
					throw new JobRateLimitError('429 rate_limited', 3);
				}
			},
			{ concurrency: 1, rateLimitPerMinute: 600 }
		);

		await queue.start();
		await queue.enqueue('zernio.test', { idempotencyKey: 'idem-abc-123' });

		await vi.advanceTimersByTimeAsync(50);
		expect(attempts).toHaveLength(1);

		await vi.advanceTimersByTimeAsync(2500);
		expect(attempts).toHaveLength(1);

		await vi.advanceTimersByTimeAsync(1000);
		expect(attempts).toHaveLength(2);
		expect(attempts[0].idempotencyKey).toBe('idem-abc-123');
		expect(attempts[1].idempotencyKey).toBe('idem-abc-123');
		expect(attempts[1].at).toBeGreaterThanOrEqual(3000);

		await queue.stop();
	});
});
