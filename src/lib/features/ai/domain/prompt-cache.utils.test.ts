import { describe, expect, it } from 'vitest';
import { sliceHistoryByBlocks } from './prompt-cache.utils';

describe('sliceHistoryByBlocks (prefix-preserving history window)', () => {
	it('keeps full history up to maxMessages without shifting prefix', () => {
		const msgs = Array.from({ length: 20 }, (_, i) => `m${i + 1}`);
		expect(sliceHistoryByBlocks(msgs.slice(0, 5), 20, 10)).toEqual(['m1', 'm2', 'm3', 'm4', 'm5']);
		expect(sliceHistoryByBlocks(msgs, 20, 10)).toEqual(msgs);
	});

	it('drops one full block at msg 21 and preserves the exact same prefix across msgs 21..30', () => {
		const msgs30 = Array.from({ length: 30 }, (_, i) => `m${i + 1}`);

		const at21 = sliceHistoryByBlocks(msgs30.slice(0, 21), 20, 10);
		const at25 = sliceHistoryByBlocks(msgs30.slice(0, 25), 20, 10);
		const at30 = sliceHistoryByBlocks(msgs30.slice(0, 30), 20, 10);

		expect(at21[0]).toBe('m11');
		expect(at25[0]).toBe('m11');
		expect(at30[0]).toBe('m11');

		// Prefijo byte-a-byte idéntico durante 10 turnos seguidos
		expect(at25.slice(0, at21.length)).toEqual(at21);
		expect(at30.slice(0, at25.length)).toEqual(at25);
		expect(at30).toHaveLength(20);
	});

	it('drops the next block at msg 31', () => {
		const msgs31 = Array.from({ length: 31 }, (_, i) => `m${i + 1}`);
		const at31 = sliceHistoryByBlocks(msgs31, 20, 10);
		expect(at31[0]).toBe('m21');
		expect(at31).toHaveLength(11);
	});
});
