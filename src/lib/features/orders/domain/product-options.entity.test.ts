import { describe, expect, it } from 'vitest';
import {
	normalizeProductOptionGroups,
	resolveProductConfiguration,
	type ProductOptionGroup
} from './product-options.entity';

describe('product-options.entity', () => {
	it('enforces at most one override priceMode and one replace stockMode in normalizeProductOptionGroups', () => {
		const normalized = normalizeProductOptionGroups([
			{
				id: 'g1',
				name: 'Tamaño',
				type: 'single_select',
				required: true,
				priceMode: 'override',
				stockMode: 'replace',
				options: [{ id: 'o1', label: '20 cm', price: 25000 }]
			},
			{
				id: 'g2',
				name: 'Otro override',
				type: 'single_select',
				required: false,
				priceMode: 'override',
				stockMode: 'replace',
				options: [{ id: 'o2', label: 'Extra', price: 3000 }]
			}
		]);

		expect(normalized).toHaveLength(2);
		expect(normalized[0].type === 'single_select' && normalized[0].priceMode).toBe('override');
		expect(normalized[0].type === 'single_select' && normalized[0].stockMode).toBe('replace');
		expect(normalized[1].type === 'single_select' && normalized[1].priceMode).toBe('add');
		expect(normalized[1].type === 'single_select' && normalized[1].stockMode).toBe('add');
	});

	it('resolves override price, additive multi_select, text_input, and merges stock components', () => {
		const optionGroups: ProductOptionGroup[] = [
			{
				id: 'size',
				name: 'Tamaño',
				type: 'single_select',
				required: true,
				priceMode: 'override',
				stockMode: 'replace',
				options: [
					{
						id: 's18',
						label: '18 cm',
						price: 28000,
						stockComponents: [{ itemId: 'biz-18', quantity: 1 }]
					},
					{
						id: 's24',
						label: '24 cm',
						price: 42000,
						stockComponents: [{ itemId: 'biz-24', quantity: 1 }]
					}
				]
			},
			{
				id: 'fillings',
				name: 'Rellenos',
				type: 'multi_select',
				required: true,
				minSelections: 1,
				maxSelections: 2,
				options: [
					{
						id: 'ddl',
						label: 'Dulce de leche',
						price: 2000,
						stockComponents: [{ itemId: 'ddl-kg', quantity: 0.3 }]
					},
					{
						id: 'ganache',
						label: 'Ganache',
						price: 3500,
						stockComponents: [
							{ itemId: 'ddl-kg', quantity: 0.2 },
							{ itemId: 'choco-kg', quantity: 0.25 }
						]
					}
				]
			},
			{
				id: 'dedication',
				name: 'Dedicatoria',
				type: 'text_input',
				required: false,
				priceDelta: 1000
			}
		];

		const res = resolveProductConfiguration(
			{
				salePrice: 20000,
				components: [{ itemId: 'base-default', quantity: 1 }],
				optionGroups
			},
			[
				{ groupName: 'Tamaño', values: ['24 cm'] },
				{ groupId: 'fillings', values: ['Dulce de leche', 'Ganache'] },
				{ groupName: 'Dedicatoria', textValue: 'Feliz cumple' }
			]
		);

		expect(res.missingRequiredGroups).toEqual([]);
		expect(res.validationErrors).toEqual([]);
		expect(res.effectiveUnitPrice).toBe(42000 + 2000 + 3500 + 1000);
		expect(res.configuration.resolvedComponents).toEqual([
			{ itemId: 'biz-24', quantity: 1 },
			{ itemId: 'ddl-kg', quantity: 0.5 },
			{ itemId: 'choco-kg', quantity: 0.25 }
		]);
		expect(res.configuration.summaryText).toBe(
			'Tamaño: 24 cm · Rellenos: Dulce de leche, Ganache · Dedicatoria: Feliz cumple'
		);
	});

	it('reports missing required groups across single_select, multi_select, and text_input', () => {
		const optionGroups: ProductOptionGroup[] = [
			{
				id: 'g1',
				name: 'Tamaño',
				type: 'single_select',
				required: true,
				priceMode: 'override',
				stockMode: 'add',
				options: [{ id: 'o1', label: 'Chica', price: 15000 }]
			},
			{
				id: 'g2',
				name: 'Sabores',
				type: 'multi_select',
				required: true,
				minSelections: 2,
				options: [
					{ id: 'f1', label: 'Vainilla', price: 0 },
					{ id: 'f2', label: 'Chocolate', price: 0 }
				]
			},
			{
				id: 'g3',
				name: 'Nombre en tarjeta',
				type: 'text_input',
				required: true
			}
		];

		const res = resolveProductConfiguration(
			{ salePrice: 15000, components: [], optionGroups },
			[{ groupId: 'g2', optionIds: ['f1'] }]
		);

		expect(res.missingRequiredGroups).toEqual(['Tamaño', 'Sabores', 'Nombre en tarjeta']);
		expect(res.validationErrors).toHaveLength(3);
	});
});
