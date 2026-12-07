import { describe, expect, it } from 'vitest';
import { zod4 } from 'sveltekit-superforms/adapters';
import { addStockBatchSchema, createItemSchema, updateItemSchema } from './item.schema';

describe('item.schema shelfLifePolicy & shelfLifeValue validation', () => {
	it('defaults shelfLifePolicy to none and preprocesses empty shelfLifeValue to null', () => {
		const parsed = createItemSchema.parse({
			name: 'Bizcochuelo',
			type: 'prepared',
			baseUnit: 'unit',
			shelfLifeValue: ''
		});
		expect(parsed.shelfLifePolicy).toBe('none');
		expect(parsed.shelfLifeValue).toBeNull();
	});

	it('coerces string shelfLifeValue for hours/days and rejects missing or non-positive values', () => {
		const validHours = updateItemSchema.safeParse({
			id: 'item-1',
			name: 'Chantilly',
			shelfLifePolicy: 'hours',
			shelfLifeValue: '6'
		});
		expect(validHours.success).toBe(true);
		if (validHours.success) {
			expect(validHours.data.shelfLifeValue).toBe(6);
		}

		const invalidHours = updateItemSchema.safeParse({
			id: 'item-1',
			name: 'Chantilly',
			shelfLifePolicy: 'hours',
			shelfLifeValue: ''
		});
		expect(invalidHours.success).toBe(false);

		const invalidDays = createItemSchema.safeParse({
			name: 'Torta',
			type: 'prepared',
			baseUnit: 'unit',
			shelfLifePolicy: 'days',
			shelfLifeValue: 0
		});
		expect(invalidDays.success).toBe(false);
	});

	it('works cleanly with sveltekit-superforms zod4 adapter', async () => {
		const createAdapter = zod4(createItemSchema);
		expect(createAdapter.defaults.shelfLifePolicy).toBe('none');
		expect(createAdapter.defaults.shelfLifeValue).toBeNull();

		const updateAdapter = zod4(updateItemSchema);
		expect(updateAdapter.defaults.shelfLifePolicy).toBe('none');
		expect(updateAdapter.defaults.shelfLifeValue).toBeNull();

		const validated = await updateAdapter.validate({
			id: 'item-1',
			name: 'Crema',
			shelfLifePolicy: 'hours',
			shelfLifeValue: '6'
		});
		expect(validated.success).toBe(true);
	});

	it('validates addStockBatchSchema optional expiresAt field (empty -> null, YYYY-MM-DD, ISO 8601)', async () => {
		const emptyParsed = addStockBatchSchema.parse({
			id: 'item-1',
			quantity: 1000,
			totalCost: 2500,
			expiresAt: ''
		});
		expect(emptyParsed.expiresAt).toBeNull();

		const omittedParsed = addStockBatchSchema.parse({
			id: 'item-1',
			quantity: 500,
			totalCost: 1200
		});
		expect(omittedParsed.expiresAt).toBeNull();

		const dateOnlyParsed = addStockBatchSchema.parse({
			id: 'item-1',
			quantity: 500,
			totalCost: 1200,
			expiresAt: '2026-04-15'
		});
		expect(dateOnlyParsed.expiresAt).toBe('2026-04-15');

		const isoParsed = addStockBatchSchema.parse({
			id: 'item-1',
			quantity: 500,
			totalCost: 1200,
			expiresAt: '2026-04-15T18:00:00.000Z'
		});
		expect(isoParsed.expiresAt).toBe('2026-04-15T18:00:00.000Z');

		const invalidCalendar = addStockBatchSchema.safeParse({
			id: 'item-1',
			quantity: 500,
			totalCost: 1200,
			expiresAt: '2026-02-31'
		});
		expect(invalidCalendar.success).toBe(false);

		const invalidStr = addStockBatchSchema.safeParse({
			id: 'item-1',
			quantity: 500,
			totalCost: 1200,
			expiresAt: 'mañana'
		});
		expect(invalidStr.success).toBe(false);

		const adapter = zod4(addStockBatchSchema);
		expect(adapter.defaults.expiresAt).toBeNull();
	});
});
