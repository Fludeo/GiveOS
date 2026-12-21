import { describe, it, expect } from 'vitest';
import { zod4 } from 'sveltekit-superforms/adapters';
import { createItemSchema } from './item.schema';

describe('createItemSchema with zod4 adapter', () => {
	it('builds jsonSchema and validates buy payload without shelfLifeValue', async () => {
		const adapter = zod4(createItemSchema);
		expect(adapter.jsonSchema).toBeDefined();

		const res = await adapter.validate({
			businessId: 'biz-1',
			replenishmentMode: 'buy',
			baseUnit: 'g',
			name: 'Harina 0000',
			shelfLifePolicy: 'none',
			minStock: 0,
			notes: ''
		});

		expect(res.success).toBe(true);
		if (res.success) {
			expect(res.data.name).toBe('Harina 0000');
			expect(res.data.replenishmentMode).toBe('buy');
			expect(res.data.shelfLifePolicy).toBe('none');
			expect(res.data.shelfLifeValue).toBeNull();
		}
	});

	it('validates buy payload when shelfLifeValue is empty string or null', async () => {
		const adapter = zod4(createItemSchema);

		const resEmpty = await adapter.validate({
			businessId: 'biz-1',
			replenishmentMode: 'buy',
			baseUnit: 'g',
			name: 'Azucar',
			shelfLifePolicy: 'none',
			shelfLifeValue: '',
			minStock: 0
		});

		expect(resEmpty.success).toBe(true);
		if (resEmpty.success) {
			expect(resEmpty.data.shelfLifeValue).toBeNull();
		}
	});

	it('validates make payload with hours shelfLife', async () => {
		const adapter = zod4(createItemSchema);

		const res = await adapter.validate({
			businessId: 'biz-1',
			replenishmentMode: 'make',
			baseUnit: 'unit',
			name: 'Bizcochuelo',
			shelfLifePolicy: 'hours',
			shelfLifeValue: '12',
			minStock: 0
		});

		expect(res.success).toBe(true);
		if (res.success) {
			expect(res.data.shelfLifePolicy).toBe('hours');
			expect(res.data.shelfLifeValue).toBe(12);
		}
	});

	it('fails validation when name is missing (as happened when Step 3 unmounted name input)', async () => {
		const adapter = zod4(createItemSchema);

		const res = await adapter.validate({
			businessId: 'biz-1',
			replenishmentMode: 'buy',
			baseUnit: 'g',
			shelfLifePolicy: 'none',
			minStock: 0
		});

		expect(res.success).toBe(false);
	});
});
