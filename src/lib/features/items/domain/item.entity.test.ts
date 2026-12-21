import { describe, expect, it } from 'vitest';
import {
	applyBatchDiscard,
	applyStockConsumption,
	applyStockRestoration,
	computeBatchExpiresAt,
	formatExpirationCountdown,
	formatShelfLifeLabel,
	getActiveUsableStock,
	getBatchedInventoryValue,
	getNextExpiringBatch,
	getShelfLifePolicy,
	getShelfLifeValue,
	getUsableStockAtDate,
	isBatchExpiringSoon,
	isImmediateShelfLife,
	parseExpirationDateInput,
	reconcileStockWithBatches,
	removeStockBatch,
	roundStockQty,
	type ItemStockBatch
} from './item.entity';

describe('ShelfLife helpers', () => {
	it('resolves shelfLifePolicy and shelfLifeValue safely with defaults', () => {
		expect(getShelfLifePolicy({ recipeConfig: null })).toBe('none');
		expect(getShelfLifeValue({ recipeConfig: null })).toBeNull();
		expect(isImmediateShelfLife({ recipeConfig: null })).toBe(false);

		expect(
			getShelfLifePolicy({
				recipeConfig: { yieldQuantity: 1, activeTimeMinutes: 0, shelfLifePolicy: 'immediate' }
			})
		).toBe('immediate');
		expect(
			isImmediateShelfLife({
				recipeConfig: { yieldQuantity: 1, activeTimeMinutes: 0, shelfLifePolicy: 'immediate' }
			})
		).toBe(true);
		expect(
			getShelfLifeValue({
				recipeConfig: {
					yieldQuantity: 1,
					activeTimeMinutes: 0,
					shelfLifePolicy: 'hours',
					shelfLifeValue: 6
				}
			})
		).toBe(6);
		expect(
			getShelfLifeValue({
				recipeConfig: {
					yieldQuantity: 1,
					activeTimeMinutes: 0,
					shelfLifePolicy: 'end_of_day',
					shelfLifeValue: 5
				}
			})
		).toBeNull();
	});

	it('formats Spanish shelf-life labels accurately', () => {
		expect(formatShelfLifeLabel('immediate')).toBe('Uso inmediato');
		expect(formatShelfLifeLabel('hours', 1)).toBe('1 h');
		expect(formatShelfLifeLabel('hours', 6)).toBe('6 hs');
		expect(formatShelfLifeLabel('end_of_day')).toBe('Fin del día');
		expect(formatShelfLifeLabel('days', 1)).toBe('1 día');
		expect(formatShelfLifeLabel('days', 3)).toBe('3 días');
		expect(formatShelfLifeLabel('none')).toBe('Sin vencimiento');
	});

	it('computes expiresAt for hours, days, end_of_day, immediate, and none', () => {
		const baseDate = new Date('2026-03-15T15:00:00.000Z'); // 12:00 ART (UTC-3)

		expect(computeBatchExpiresAt('none', null, baseDate)).toBeNull();
		expect(computeBatchExpiresAt('immediate', null, baseDate)).toBeNull();
		expect(computeBatchExpiresAt('hours', 6, baseDate)).toBe('2026-03-15T21:00:00.000Z');
		expect(computeBatchExpiresAt('days', 2, baseDate)).toBe('2026-03-17T15:00:00.000Z');

		// 23:59:59 ART (UTC-3) on 2026-03-15 is 2026-03-16T02:59:59.000Z
		expect(
			computeBatchExpiresAt('end_of_day', null, baseDate, 'America/Argentina/Buenos_Aires')
		).toBe('2026-03-16T02:59:59.000Z');

		// Late evening in ART (22:00 local = 01:00 UTC next day) still resolves to same ART day 23:59:59
		const lateArt = new Date('2026-03-16T01:00:00.000Z');
		expect(
			computeBatchExpiresAt('end_of_day', null, lateArt, 'America/Argentina/Buenos_Aires')
		).toBe('2026-03-16T02:59:59.000Z');

		// UTC timezone check
		expect(computeBatchExpiresAt('end_of_day', null, baseDate, 'UTC')).toBe(
			'2026-03-15T23:59:59.000Z'
		);
	});
});

describe('Batch consumption, restoration, and rounding reconciliation', () => {
	const now = new Date('2026-03-15T14:00:00.000Z');

	it('consumes FEFO/FIFO skipping expired and discarded batches and snaps micro-residuals to 0', () => {
		const batches: ItemStockBatch[] = [
			{
				id: 'expired-by-date',
				createdAt: '2026-03-14T10:00:00.000Z',
				initialQuantity: 5,
				remainingQuantity: 5,
				totalCost: 50,
				unitCost: 10,
				expiresAt: '2026-03-15T12:00:00.000Z',
				status: 'active'
			},
			{
				id: 'discarded-batch',
				createdAt: '2026-03-14T11:00:00.000Z',
				initialQuantity: 5,
				remainingQuantity: 2,
				totalCost: 50,
				unitCost: 10,
				status: 'discarded',
				discardedQuantity: 3
			},
			{
				id: 'later-expiry',
				createdAt: '2026-03-15T08:00:00.000Z',
				initialQuantity: 4,
				remainingQuantity: 4,
				totalCost: 80,
				unitCost: 20,
				expiresAt: '2026-03-16T10:00:00.000Z',
				status: 'active'
			},
			{
				id: 'sooner-expiry',
				createdAt: '2026-03-15T09:00:00.000Z',
				initialQuantity: 3,
				remainingQuantity: 3,
				totalCost: 45,
				unitCost: 15,
				expiresAt: '2026-03-15T18:00:00.000Z',
				status: 'active'
			}
		];

		// Consume 2.9996 -> should take from 'sooner-expiry' (FEFO), snap remaining 0.0004 -> 0, mark 'consumed'
		const res = applyStockConsumption(batches, 2.9996, 15, 1, now);

		expect(res.batches.find((b) => b.id === 'expired-by-date')?.remainingQuantity).toBe(5);
		expect(res.batches.find((b) => b.id === 'discarded-batch')?.remainingQuantity).toBe(2);
		expect(res.batches.find((b) => b.id === 'sooner-expiry')?.remainingQuantity).toBe(0);
		expect(res.batches.find((b) => b.id === 'sooner-expiry')?.status).toBe('consumed');
		expect(res.batches.find((b) => b.id === 'sooner-expiry')?.closedAt).toBe(now.toISOString());
		expect(res.batches.find((b) => b.id === 'later-expiry')?.remainingQuantity).toBe(4);
	});

	it('restores stock skipping expired/discarded batches and respects discardedQuantity capacity cap', () => {
		const batches: ItemStockBatch[] = [
			{
				id: 'active-partial-discard',
				createdAt: '2026-03-15T08:00:00.000Z',
				initialQuantity: 10,
				remainingQuantity: 2,
				discardedQuantity: 3, // max restorable remaining = 10 - 3 = 7 -> capacity = 5
				totalCost: 100,
				unitCost: 10,
				expiresAt: '2026-03-16T08:00:00.000Z',
				status: 'active'
			},
			{
				id: 'expired-batch',
				createdAt: '2026-03-15T09:00:00.000Z',
				initialQuantity: 10,
				remainingQuantity: 0,
				totalCost: 100,
				unitCost: 10,
				expiresAt: '2026-03-15T10:00:00.000Z', // expired before `now`
				status: 'expired'
			},
			{
				id: 'discarded-batch',
				createdAt: '2026-03-15T10:00:00.000Z',
				initialQuantity: 10,
				remainingQuantity: 0,
				discardedQuantity: 10,
				totalCost: 100,
				unitCost: 10,
				status: 'discarded'
			}
		];

		// Restore 4 units -> skips discarded & expired, restores into active-partial-discard (2 + 4 = 6 <= 7)
		const res = applyStockRestoration(batches, 4, 10, 1, now);
		expect(res.batches.find((b) => b.id === 'expired-batch')?.remainingQuantity).toBe(0);
		expect(res.batches.find((b) => b.id === 'expired-batch')?.status).toBe('expired');
		expect(res.batches.find((b) => b.id === 'discarded-batch')?.remainingQuantity).toBe(0);
		expect(res.batches.find((b) => b.id === 'discarded-batch')?.status).toBe('discarded');
		expect(res.batches.find((b) => b.id === 'active-partial-discard')?.remainingQuantity).toBe(6);
	});

	it('does not resurrect expired/discarded batches when ALL batches are expired or discarded', () => {
		const batches: ItemStockBatch[] = [
			{
				id: 'expired-only',
				createdAt: '2026-03-14T10:00:00.000Z',
				initialQuantity: 5,
				remainingQuantity: 0,
				totalCost: 50,
				unitCost: 10,
				expiresAt: '2026-03-15T10:00:00.000Z',
				status: 'expired'
			}
		];
		const res = applyStockRestoration(batches, 2, 10, 1, now);
		expect(res.batches[0].remainingQuantity).toBe(0);
		expect(res.batches[0].status).toBe('expired');
	});

	it('eliminates floating-point drift between currentStock and batches', () => {
		expect(roundStockQty(0.0004)).toBe(0);
		expect(roundStockQty(0.0005)).toBe(0);
		expect(roundStockQty(0.0006)).toBe(0.0006);

		const prevBatches: ItemStockBatch[] = [
			{
				id: 'b1',
				createdAt: '2026-03-15T08:00:00.000Z',
				initialQuantity: 10,
				remainingQuantity: 10,
				totalCost: 100,
				unitCost: 10,
				status: 'active'
			}
		];
		const { batches: nextBatches } = applyStockConsumption(prevBatches, 9.9997, 10, 1, now);
		expect(nextBatches[0].remainingQuantity).toBe(0);

		const nextStock = reconcileStockWithBatches(10, prevBatches, nextBatches, -9.9997);
		expect(nextStock).toBe(0);

		const removed = removeStockBatch(prevBatches, 'b1', 10, 10, 1);
		expect(removed.newStock).toBe(0);
	});

	it('returns 0 active usable stock for immediate items and ignores expired batches', () => {
		expect(
			getActiveUsableStock(
				{
					currentStock: 12,
					batches: [],
					recipeConfig: { yieldQuantity: 6, activeTimeMinutes: 10, shelfLifePolicy: 'immediate' }
				},
				now
			)
		).toBe(0);

		expect(
			getActiveUsableStock(
				{
					currentStock: 8,
					batches: [
						{
							id: 'exp',
							createdAt: '2026-03-14T10:00:00.000Z',
							initialQuantity: 5,
							remainingQuantity: 5,
							totalCost: 50,
							unitCost: 10,
							expiresAt: '2026-03-15T10:00:00.000Z',
							status: 'active'
						},
						{
							id: 'ok',
							createdAt: '2026-03-15T10:00:00.000Z',
							initialQuantity: 3,
							remainingQuantity: 3,
							totalCost: 30,
							unitCost: 10,
							expiresAt: '2026-03-15T20:00:00.000Z',
							status: 'active'
						}
					],
					recipeConfig: {
						yieldQuantity: 6,
						activeTimeMinutes: 10,
						shelfLifePolicy: 'hours',
						shelfLifeValue: 6
					}
				},
				now
			)
		).toBe(3);
	});
});

describe('applyBatchDiscard', () => {
	const now = new Date('2026-03-15T15:00:00.000Z');

	it('applies specific-batch partial and full discard with status, closedAt, and micro-residual snap', () => {
		const batches: ItemStockBatch[] = [
			{
				id: 'b-1',
				createdAt: '2026-03-14T10:00:00.000Z',
				initialQuantity: 10,
				remainingQuantity: 10,
				totalCost: 200,
				unitCost: 20,
				status: 'active',
				discardedQuantity: 0,
				closedAt: null
			},
			{
				id: 'b-2',
				createdAt: '2026-03-15T10:00:00.000Z',
				initialQuantity: 5,
				remainingQuantity: 5,
				totalCost: 150,
				unitCost: 30,
				status: 'active',
				discardedQuantity: 0,
				closedAt: null
			}
		];

		// Partial discard of 4 from b-1
		const partial = applyBatchDiscard({
			batches,
			currentStock: 15,
			quantity: 4,
			batchId: 'b-1',
			reason: 'damaged',
			fallbackUnitCost: 12,
			replenishmentMode: 'buy',
			referenceCost: 2333.33,
			purchaseQuantity: 100,
			now
		});

		const b1Partial = partial.batches.find((b) => b.id === 'b-1')!;
		expect(b1Partial.remainingQuantity).toBe(6);
		expect(b1Partial.discardedQuantity).toBe(4);
		expect(b1Partial.status).toBe('active');
		expect(b1Partial.closedAt).toBeNull();
		expect(partial.newCurrentStock).toBe(11);
		expect(partial.totalLossCost).toBe(80);
		expect(partial.allocations).toEqual([
			{ batchId: 'b-1', quantity: 4, unitCost: 20, totalCost: 80 }
		]);
		// Weighted unit cost of remaining active batches: (6*20 + 5*30) / 11 = 270/11 = 24.54545... -> * 100 = 2454.5455
		expect(partial.newReferenceCost).toBeCloseTo(2454.5455, 3);

		// Full discard of remaining ~6 with micro-residual (5.9996 leaves 0.0004 <= 0.0005 -> snaps to 0)
		const full = applyBatchDiscard({
			batches: partial.batches,
			currentStock: partial.newCurrentStock,
			quantity: 5.9996,
			batchId: 'b-1',
			reason: 'expired',
			fallbackUnitCost: 12,
			replenishmentMode: 'buy',
			referenceCost: partial.newReferenceCost,
			purchaseQuantity: 100,
			now
		});

		const b1Full = full.batches.find((b) => b.id === 'b-1')!;
		expect(b1Full.remainingQuantity).toBe(0);
		expect(b1Full.discardedQuantity).toBe(10);
		expect(b1Full.status).toBe('expired');
		expect(b1Full.closedAt).toBe(now.toISOString());
		expect(full.newCurrentStock).toBe(5);
		expect(full.totalLossCost).toBe(120);
		// Only b-2 remains at unitCost 30 -> referenceCost = 30 * 100 = 3000
		expect(full.newReferenceCost).toBe(3000);
	});

	it('discards item-level in FEFO/FIFO order (earliest expiresAt first, null last, createdAt tiebreak)', () => {
		const batches: ItemStockBatch[] = [
			{
				id: 'no-exp-newer',
				createdAt: '2026-03-15T12:00:00.000Z',
				initialQuantity: 4,
				remainingQuantity: 4,
				totalCost: 160,
				unitCost: 40,
				expiresAt: null,
				status: 'active'
			},
			{
				id: 'no-exp-older',
				createdAt: '2026-03-14T12:00:00.000Z',
				initialQuantity: 3,
				remainingQuantity: 3,
				totalCost: 90,
				unitCost: 30,
				expiresAt: null,
				status: 'active'
			},
			{
				id: 'exp-later',
				createdAt: '2026-03-15T08:00:00.000Z',
				initialQuantity: 2,
				remainingQuantity: 2,
				totalCost: 40,
				unitCost: 20,
				expiresAt: '2026-03-17T10:00:00.000Z',
				status: 'active'
			},
			{
				id: 'exp-sooner',
				createdAt: '2026-03-15T09:00:00.000Z',
				initialQuantity: 2,
				remainingQuantity: 2,
				totalCost: 20,
				unitCost: 10,
				expiresAt: '2026-03-16T10:00:00.000Z',
				status: 'active'
			}
		];

		// Discard 6 -> 2 from exp-sooner (@10), 2 from exp-later (@20), 2 from no-exp-older (@30)
		const res = applyBatchDiscard({
			batches,
			currentStock: 11,
			quantity: 6,
			batchId: null,
			reason: 'leftover',
			fallbackUnitCost: 5,
			replenishmentMode: 'make',
			referenceCost: 999,
			purchaseQuantity: 1,
			now
		});

		expect(res.allocations).toEqual([
			{ batchId: 'exp-sooner', quantity: 2, unitCost: 10, totalCost: 20 },
			{ batchId: 'exp-later', quantity: 2, unitCost: 20, totalCost: 40 },
			{ batchId: 'no-exp-older', quantity: 2, unitCost: 30, totalCost: 60 }
		]);
		expect(res.totalLossCost).toBe(120);
		expect(res.weightedUnitCost).toBe(20);
		expect(res.newCurrentStock).toBe(5);
		expect(res.batches.find((b) => b.id === 'exp-sooner')?.status).toBe('discarded');
		expect(res.batches.find((b) => b.id === 'exp-later')?.status).toBe('discarded');
		expect(res.batches.find((b) => b.id === 'no-exp-older')?.remainingQuantity).toBe(1);
		expect(res.batches.find((b) => b.id === 'no-exp-older')?.status).toBe('active');
		// Prepared item referenceCost MUST NOT be overwritten
		expect(res.newReferenceCost).toBe(999);
	});

	it('allocates unbatched legacy remainder and falls back to fallbackUnitCost for zero-cost batches', () => {
		const batches: ItemStockBatch[] = [
			{
				id: 'zero-cost-batch',
				createdAt: '2026-03-15T08:00:00.000Z',
				initialQuantity: 3,
				remainingQuantity: 3,
				totalCost: 0,
				unitCost: 0,
				status: 'active'
			}
		];

		// currentStock is 8 (3 batched + 5 unbatched legacy), discard 5
		const res = applyBatchDiscard({
			batches,
			currentStock: 8,
			quantity: 5,
			batchId: null,
			reason: 'quality',
			fallbackUnitCost: 25,
			replenishmentMode: 'make',
			referenceCost: 0,
			purchaseQuantity: 1,
			now
		});

		expect(res.allocations).toEqual([
			{ batchId: 'zero-cost-batch', quantity: 3, unitCost: 25, totalCost: 75 },
			{ batchId: null, quantity: 2, unitCost: 25, totalCost: 50 }
		]);
		expect(res.discardedQuantity).toBe(5);
		expect(res.totalLossCost).toBe(125);
		expect(res.newCurrentStock).toBe(3);
		expect(res.batches[0].remainingQuantity).toBe(0);
		expect(res.batches[0].discardedQuantity).toBe(3);
		expect(res.batches[0].status).toBe('discarded');
	});
});

describe('Phase 3 expiration, FEFO, valuation & horizon helpers', () => {
	const now = new Date('2026-03-15T15:00:00.000Z');

	it('parseExpirationDateInput converts YYYY-MM-DD to 23:59:59.999 in business timezone and passes ISO through', () => {
		expect(parseExpirationDateInput(null)).toBeNull();
		expect(parseExpirationDateInput('')).toBeNull();
		expect(parseExpirationDateInput('2026-02-31')).toBeNull();
		// 2026-03-15 23:59:59.999 ART (UTC-3) = 2026-03-16T02:59:59.999Z
		expect(parseExpirationDateInput('2026-03-15', 'America/Argentina/Buenos_Aires')).toBe(
			'2026-03-16T02:59:59.999Z'
		);
		expect(parseExpirationDateInput('2026-03-15', 'UTC')).toBe('2026-03-15T23:59:59.999Z');
		expect(parseExpirationDateInput('2026-03-20T18:30:00.000Z')).toBe('2026-03-20T18:30:00.000Z');
	});

	it('applyStockConsumption follows strict FEFO (earliest expiresAt, null last, createdAt tie-break) skipping expired/discarded', () => {
		const batches: ItemStockBatch[] = [
			{
				id: 'no-exp-newer',
				createdAt: '2026-03-15T10:00:00.000Z',
				initialQuantity: 3,
				remainingQuantity: 3,
				totalCost: 90,
				unitCost: 30,
				expiresAt: null,
				status: 'active'
			},
			{
				id: 'no-exp-older',
				createdAt: '2026-03-14T10:00:00.000Z',
				initialQuantity: 3,
				remainingQuantity: 3,
				totalCost: 60,
				unitCost: 20,
				expiresAt: null,
				status: 'active'
			},
			{
				id: 'expired-past',
				createdAt: '2026-03-13T10:00:00.000Z',
				initialQuantity: 5,
				remainingQuantity: 5,
				totalCost: 50,
				unitCost: 10,
				expiresAt: '2026-03-15T14:00:00.000Z',
				status: 'active'
			},
			{
				id: 'exp-same-newer',
				createdAt: '2026-03-15T12:00:00.000Z',
				initialQuantity: 2,
				remainingQuantity: 2,
				totalCost: 30,
				unitCost: 15,
				expiresAt: '2026-03-16T10:00:00.000Z',
				status: 'active'
			},
			{
				id: 'exp-same-older',
				createdAt: '2026-03-15T08:00:00.000Z',
				initialQuantity: 2,
				remainingQuantity: 2,
				totalCost: 20,
				unitCost: 10,
				expiresAt: '2026-03-16T10:00:00.000Z',
				status: 'active'
			}
		];

		// Consume 5: takes 2 from exp-same-older (@10), 2 from exp-same-newer (@15), 1 from no-exp-older (@20) => cost 70
		const res = applyStockConsumption(batches, 5, 10, 1, now);
		expect(res.consumedCost).toBe(70);
		expect(res.batches.find((b) => b.id === 'expired-past')?.remainingQuantity).toBe(5);
		expect(res.batches.find((b) => b.id === 'exp-same-older')?.remainingQuantity).toBe(0);
		expect(res.batches.find((b) => b.id === 'exp-same-newer')?.remainingQuantity).toBe(0);
		expect(res.batches.find((b) => b.id === 'no-exp-older')?.remainingQuantity).toBe(2);
		expect(res.batches.find((b) => b.id === 'no-exp-newer')?.remainingQuantity).toBe(3);
	});

	it('getBatchedInventoryValue values active FIFO batches, falls back for zero-cost/unbatched stock, and skips expired/immediate', () => {
		const item = {
			currentStock: 10, // 2 + 3 + 2 (expired) = 7 batched -> +3 unbatched remainder
			recipeConfig: null,
			batches: [
				{
					id: 'b1',
					createdAt: '2026-03-15T08:00:00.000Z',
					initialQuantity: 2,
					remainingQuantity: 2,
					totalCost: 40,
					unitCost: 20,
					expiresAt: '2026-03-16T10:00:00.000Z',
					status: 'active' as const
				},
				{
					id: 'b2-zero',
					createdAt: '2026-03-15T09:00:00.000Z',
					initialQuantity: 3,
					remainingQuantity: 3,
					totalCost: 0,
					unitCost: 0,
					expiresAt: null,
					status: 'active' as const
				},
				{
					id: 'b3-expired',
					createdAt: '2026-03-14T09:00:00.000Z',
					initialQuantity: 2,
					remainingQuantity: 2,
					totalCost: 100,
					unitCost: 50,
					expiresAt: '2026-03-15T12:00:00.000Z',
					status: 'active' as const
				}
			]
		};

		// b1: 2 * 20 = 40; b2-zero: 3 * 10 (fallback) = 30; b3-expired: 0; unbatched: 3 * 10 = 30 => total 100
		expect(getBatchedInventoryValue(item, 10, now)).toBe(100);

		// Immediate shelf-life always values at 0
		expect(
			getBatchedInventoryValue(
				{
					currentStock: 5,
					batches: [],
					recipeConfig: { yieldQuantity: 1, activeTimeMinutes: 5, shelfLifePolicy: 'immediate' }
				},
				50,
				now
			)
		).toBe(0);
	});

	it('getNextExpiringBatch, isBatchExpiringSoon, and formatExpirationCountdown work across all thresholds', () => {
		const item = {
			batches: [
				{
					id: 'discarded-earliest',
					createdAt: '2026-03-14T08:00:00.000Z',
					initialQuantity: 3,
					remainingQuantity: 3,
					totalCost: 30,
					unitCost: 10,
					expiresAt: '2026-03-15T16:00:00.000Z',
					status: 'discarded' as const
				},
				{
					id: 'later',
					createdAt: '2026-03-15T08:00:00.000Z',
					initialQuantity: 4,
					remainingQuantity: 4,
					totalCost: 40,
					unitCost: 10,
					expiresAt: '2026-03-18T15:00:00.000Z',
					status: 'active' as const
				},
				{
					id: 'soonest',
					createdAt: '2026-03-15T09:00:00.000Z',
					initialQuantity: 2,
					remainingQuantity: 2,
					totalCost: 20,
					unitCost: 10,
					expiresAt: '2026-03-15T20:00:00.000Z',
					status: 'active' as const
				}
			]
		};

		const next = getNextExpiringBatch(item, now);
		expect(next?.batch.id).toBe('soonest');
		expect(next?.hoursRemaining).toBe(5);

		expect(getNextExpiringBatch({ batches: [] }, now)).toBeNull();

		expect(isBatchExpiringSoon('2026-03-15T20:00:00.000Z', now)).toBe(true); // 5h <= 24h
		expect(isBatchExpiringSoon('2026-03-16T15:00:00.000Z', now)).toBe(true); // exactly 24h
		expect(isBatchExpiringSoon('2026-03-16T16:00:00.000Z', now)).toBe(false); // 25h > 24h
		expect(isBatchExpiringSoon('2026-03-15T15:00:00.000Z', now)).toBe(false); // expired (0h)
		expect(isBatchExpiringSoon('2026-03-15T18:00:00.000Z', now, 2)).toBe(false); // 3h > 2h custom
		expect(isBatchExpiringSoon(null, now)).toBe(false);

		expect(formatExpirationCountdown(null, now)).toBeNull();
		expect(formatExpirationCountdown('2026-03-15T14:59:59.000Z', now)).toBe('Vencido');
		expect(formatExpirationCountdown('2026-03-15T15:00:00.000Z', now)).toBe('Vencido');
		expect(formatExpirationCountdown('2026-03-15T15:25:00.000Z', now)).toBe('Vence en 25 min');
		expect(formatExpirationCountdown('2026-03-15T16:15:00.000Z', now)).toBe('Vence en 1 h');
		expect(formatExpirationCountdown('2026-03-15T20:00:00.000Z', now)).toBe('Vence en 5 hs');
		expect(formatExpirationCountdown('2026-03-16T18:00:00.000Z', now)).toBe('Vence en 1 día');
		expect(formatExpirationCountdown('2026-03-18T18:00:00.000Z', now)).toBe('Vence en 3 días');
	});

	it('getUsableStockAtDate filters batches expiring before targetDate while keeping valid and unbatched stock', () => {
		const item = {
			currentStock: 8, // 2 (tonight) + 3 (next week) + 1 (already expired) = 6 batched + 2 unbatched
			recipeConfig: null,
			batches: [
				{
					id: 'tonight',
					createdAt: '2026-03-15T08:00:00.000Z',
					initialQuantity: 2,
					remainingQuantity: 2,
					totalCost: 20,
					unitCost: 10,
					expiresAt: '2026-03-15T21:00:00.000Z',
					status: 'active' as const
				},
				{
					id: 'next-week',
					createdAt: '2026-03-15T09:00:00.000Z',
					initialQuantity: 3,
					remainingQuantity: 3,
					totalCost: 30,
					unitCost: 10,
					expiresAt: '2026-03-22T21:00:00.000Z',
					status: 'active' as const
				},
				{
					id: 'already-expired',
					createdAt: '2026-03-14T08:00:00.000Z',
					initialQuantity: 1,
					remainingQuantity: 1,
					totalCost: 10,
					unitCost: 10,
					expiresAt: '2026-03-15T10:00:00.000Z',
					status: 'active' as const
				}
			]
		};

		// Today at 18:00 -> tonight (2) + next-week (3) + unbatched (2) = 7
		expect(getUsableStockAtDate(item, new Date('2026-03-15T18:00:00.000Z'), now)).toBe(7);
		// Friday at 15:00 -> next-week (3) + unbatched (2) = 5 (tonight excluded!)
		expect(getUsableStockAtDate(item, new Date('2026-03-20T15:00:00.000Z'), now)).toBe(5);
		// Immediate always returns 0
		expect(
			getUsableStockAtDate(
				{
					...item,
					recipeConfig: { yieldQuantity: 1, activeTimeMinutes: 5, shelfLifePolicy: 'immediate' }
				},
				new Date('2026-03-15T18:00:00.000Z'),
				now
			)
		).toBe(0);
	});
});
