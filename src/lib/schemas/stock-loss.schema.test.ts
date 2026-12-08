import { describe, expect, it } from 'vitest';
import { discardStockSchema } from './stock-loss.schema';
import {
	aggregateStockLossesByPeriod,
	getLossPeriodKey
} from '#lib/features/items/domain/stock-loss.entity';

describe('discardStockSchema', () => {
	it('parses valid FormData-like payload, converts empty batchId to null, coerces quantity, and trims notes', () => {
		const res = discardStockSchema.safeParse({
			itemId: ' item-123 ',
			batchId: '',
			quantity: '2.5',
			reason: 'damaged',
			notes: '  Se cayó de la mesada  '
		});

		expect(res.success).toBe(true);
		if (res.success) {
			expect(res.data.itemId).toBe('item-123');
			expect(res.data.batchId).toBeNull();
			expect(res.data.quantity).toBe(2.5);
			expect(res.data.reason).toBe('damaged');
			expect(res.data.notes).toBe('Se cayó de la mesada');
		}
	});

	it('accepts comma decimals and specific batchId', () => {
		const res = discardStockSchema.safeParse({
			itemId: 'item-1',
			batchId: 'batch-abc',
			quantity: '1,25',
			reason: 'expired',
			notes: '   '
		});

		expect(res.success).toBe(true);
		if (res.success) {
			expect(res.data.batchId).toBe('batch-abc');
			expect(res.data.quantity).toBe(1.25);
			expect(res.data.notes).toBeUndefined();
		}
	});

	it('rejects non-positive quantity, missing itemId, and system-only reason production_surplus', () => {
		expect(
			discardStockSchema.safeParse({
				itemId: '',
				quantity: '2',
				reason: 'expired'
			}).success
		).toBe(false);

		expect(
			discardStockSchema.safeParse({
				itemId: 'item-1',
				quantity: '0',
				reason: 'expired'
			}).success
		).toBe(false);

		expect(
			discardStockSchema.safeParse({
				itemId: 'item-1',
				quantity: '1',
				reason: 'production_surplus'
			}).success
		).toBe(false);
	});

	it('parses skipCostImpact boolean/string flags cleanly and defaults to false', () => {
		const omitted = discardStockSchema.safeParse({
			itemId: 'item-1',
			quantity: '2',
			reason: 'other'
		});
		expect(omitted.success).toBe(true);
		if (omitted.success) expect(omitted.data.skipCostImpact).toBe(false);

		const falseStr = discardStockSchema.safeParse({
			itemId: 'item-1',
			quantity: '2',
			reason: 'other',
			skipCostImpact: 'false'
		});
		expect(falseStr.success).toBe(true);
		if (falseStr.success) expect(falseStr.data.skipCostImpact).toBe(false);

		const trueStr = discardStockSchema.safeParse({
			itemId: 'item-1',
			quantity: '2',
			reason: 'other',
			skipCostImpact: 'true'
		});
		expect(trueStr.success).toBe(true);
		if (trueStr.success) expect(trueStr.data.skipCostImpact).toBe(true);
	});
});

describe('StockLoss period aggregation in business timezone', () => {
	it('groups losses by YYYY-MM using the business IANA timezone across month boundaries', () => {
		// 2026-04-01 01:30 UTC is 2026-03-31 22:30 in Buenos Aires (UTC-3)
		const borderUtc = new Date('2026-04-01T01:30:00.000Z');
		expect(getLossPeriodKey(borderUtc, 'America/Argentina/Buenos_Aires')).toBe('2026-03');
		expect(getLossPeriodKey(borderUtc, 'UTC')).toBe('2026-04');

		const metrics = aggregateStockLossesByPeriod(
			[
				{ occurredAt: new Date('2026-03-10T15:00:00.000Z'), totalLossCost: 120.5 },
				{ occurredAt: borderUtc, totalLossCost: 79.5 }, // Still 2026-03 in ART
				{ occurredAt: new Date('2026-04-05T15:00:00.000Z'), totalLossCost: 50 }
			],
			'America/Argentina/Buenos_Aires',
			new Date('2026-03-20T12:00:00.000Z')
		);

		expect(metrics.monthlyLossesByPeriod).toEqual({
			'2026-03': 200,
			'2026-04': 50
		});
		expect(metrics.totalAllTimeLosses).toBe(250);
		expect(metrics.currentMonthSummary).toEqual({
			periodKey: '2026-03',
			totalLossCost: 200,
			count: 2
		});
	});
});
