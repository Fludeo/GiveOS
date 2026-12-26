import { describe, expect, it } from 'vitest';
import { updateSalesProductSchema } from '#lib/schemas/sales-product.schema';
import {
	applyOptionDirectStockDelta,
	formatOptionGroupForBot,
	getSelectedOptionDirectStockTargets,
	getVariantDirectStockSummary,
	hasVariantDirectStockTracking,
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

	it('updateSalesProductSchema accepts optionGroups with stringified numbers and nullable fields', () => {
		const parsed = updateSalesProductSchema.safeParse({
			id: 'sp-1',
			businessId: 'biz-1',
			name: 'Torta de Merengue',
			description: null,
			salePrice: 14000,
			isActive: true,
			isShortcut: false,
			defaultFulfillmentMode: 'stock',
			directStock: null,
			directCost: null,
			components: [],
			pricingTiers: [],
			optionGroups: [
				{
					id: 'grp_1',
					name: 'Porciones',
					type: 'single_select',
					required: true,
					enabled: true,
					priceMode: 'override',
					stockMode: 'replace',
					options: [
						{
							id: 'opt_1',
							label: '10',
							price: '14000',
							isDefault: true,
							isActive: true,
							stockComponents: [{ itemId: 'item_1', quantity: '1.5' }],
							directStock: null
						}
					]
				},
				{
					id: 'grp_2',
					name: 'Dedicatoria',
					type: 'text_input',
					required: false,
					enabled: true,
					inputType: 'text',
					placeholder: null,
					maxLength: null,
					priceDelta: null
				}
			]
		});

		expect(parsed.success).toBe(true);
		if (parsed.success) {
			const g1 = parsed.data.optionGroups[0];
			expect(g1.type === 'single_select' && g1.options[0].price).toBe(14000);
			expect(g1.type === 'single_select' && g1.options[0].stockComponents?.[0].quantity).toBe(1.5);
		}
	});

	it('resolves directCost override and additive option costs when stockComponents are absent', () => {
		const optionGroups: ProductOptionGroup[] = [
			{
				id: 'size',
				name: 'Porciones',
				type: 'single_select',
				required: true,
				priceMode: 'override',
				stockMode: 'add',
				options: [
					{ id: 'p10', label: '10', price: 14000, directCost: 4500 },
					{ id: 'p20', label: '20', price: 26000, directCost: 8200 }
				]
			},
			{
				id: 'extras',
				name: 'Extras',
				type: 'multi_select',
				required: false,
				options: [{ id: 'berries', label: 'Frutillas', price: 3000, directCost: 900 }]
			}
		];

		const res = resolveProductConfiguration(
			{ salePrice: 14000, directCost: 4500, components: [], optionGroups },
			[
				{ groupId: 'size', optionIds: ['p20'] },
				{ groupId: 'extras', optionIds: ['berries'] }
			]
		);

		expect(res.effectiveUnitPrice).toBe(29000);
		expect(res.effectiveUnitCost).toBe(9100);
		expect(res.configuration.costOverride).toBe(8200);
		expect(res.configuration.optionsCostDelta).toBe(900);
	});

	it('tracks, summarizes, targets, and updates per-variant directStock', () => {
		const normalized = normalizeProductOptionGroups([
			{
				id: 'size',
				name: 'Tamaño',
				type: 'single_select',
				required: true,
				priceMode: 'override',
				stockMode: 'add',
				options: [
					{ id: 'chica', label: 'Chica', price: 10000, directStock: 5 },
					{ id: 'grande', label: 'Grande', price: 18000, directStock: 3 },
					{
						id: 'con-insumo',
						label: 'Con insumo',
						price: 20000,
						directStock: 99,
						stockComponents: [{ itemId: 'item-1', quantity: 1 }]
					}
				]
			}
		]);

		// directStock must be cleared when stockComponents are present
		const conInsumo =
			normalized[0].type === 'single_select' ? normalized[0].options[2] : undefined;
		expect(conInsumo?.directStock).toBeUndefined();

		expect(hasVariantDirectStockTracking({ optionGroups: normalized })).toBe(true);
		expect(getVariantDirectStockSummary(normalized)).toBe(8);

		const resolved = resolveProductConfiguration(
			{ salePrice: 10000, components: [], optionGroups: normalized },
			[{ groupId: 'size', optionIds: ['chica'] }]
		);

		const targets = getSelectedOptionDirectStockTargets(normalized, resolved.configuration);
		expect(targets).toEqual([
			{ groupId: 'size', groupName: 'Tamaño', optionId: 'chica', label: 'Chica', directStock: 5 }
		]);

		const deducted = applyOptionDirectStockDelta(normalized, targets, -2);
		expect(deducted.changed).toBe(true);
		expect(getVariantDirectStockSummary(deducted.nextOptionGroups)).toBe(6);

		const restored = applyOptionDirectStockDelta(deducted.nextOptionGroups, targets, 2);
		expect(restored.changed).toBe(true);
		expect(getVariantDirectStockSummary(restored.nextOptionGroups)).toBe(8);
	});

	it('resolves unambiguous numeric tokens ("10" -> "10 porciones") and flags unmatched/ambiguous values', () => {
		const optionGroups: ProductOptionGroup[] = [
			{
				id: 'size',
				name: 'Porciones',
				type: 'single_select',
				required: true,
				priceMode: 'override',
				stockMode: 'add',
				options: [
					{ id: 'p10', label: '10 porciones', price: 14000, isDefault: true },
					{ id: 'p20', label: '20 porciones', price: 26000 },
					{ id: 'p100', label: '100 porciones', price: 90000 }
				]
			},
			{
				id: 'flavor',
				name: 'Cobertura',
				type: 'single_select',
				required: true,
				priceMode: 'add',
				stockMode: 'add',
				options: [
					{ id: 'cb', label: 'Chocolate blanco', price: 1000 },
					{ id: 'ca', label: 'Chocolate amargo', price: 1200 }
				]
			},
			{
				id: 'extras',
				name: 'Extras',
				type: 'multi_select',
				required: false,
				options: [{ id: 'velas', label: 'Velas', price: 500 }]
			}
		];

		// "10" debe matchear "10 porciones" sin matchear "100 porciones"
		const ok = resolveProductConfiguration(
			{ salePrice: 0, components: [], optionGroups },
			[{ groupName: 'Porciones', values: ['10'] }],
			{ applyDefaults: false }
		);
		expect(ok.missingRequiredGroups).toEqual(['Cobertura']);
		expect(ok.missingOptionalGroups).toEqual(['Extras']);
		expect(ok.optionIssues).toEqual([]);
		expect(ok.effectiveUnitPrice).toBe(14000);

		// "15" no existe -> unmatched; "chocolate" es ambiguo -> no elige ninguno
		const bad = resolveProductConfiguration(
			{ salePrice: 0, components: [], optionGroups },
			[
				{ groupName: 'Porciones', values: ['15'] },
				{ groupName: 'Cobertura', values: ['chocolate'] },
				{ groupName: 'Extras', skipped: true }
			],
			{ applyDefaults: false }
		);
		expect(bad.optionIssues).toEqual([
			{
				groupId: 'size',
				groupName: 'Porciones',
				kind: 'unmatched',
				rawValue: '15',
				availableOptions: ['10 porciones', '20 porciones', '100 porciones']
			},
			{
				groupId: 'flavor',
				groupName: 'Cobertura',
				kind: 'ambiguous',
				rawValue: 'chocolate',
				candidates: ['Chocolate blanco', 'Chocolate amargo'],
				availableOptions: ['Chocolate blanco', 'Chocolate amargo']
			}
		]);
		expect(bad.missingOptionalGroups).toEqual([]);
		expect(bad.configuration.summaryText).toBe('');
	});

	it('formats option groups deterministically for the bot', () => {
		const formatted = formatOptionGroupForBot(
			{
				id: 'size',
				name: 'Porciones',
				type: 'single_select',
				required: true,
				priceMode: 'override',
				stockMode: 'add',
				options: [
					{ id: 'p10', label: '10 porciones', price: 14000 },
					{ id: 'p20', label: '20 porciones', price: 26000 }
				]
			},
			'$'
		);
		expect(formatted).toBe(
			'**Porciones** (requerido, elegí 1):\n- 10 porciones — $14.000\n- 20 porciones — $26.000'
		);

		const optionalFormatted = formatOptionGroupForBot(
			{
				id: 'dedication',
				name: 'Dedicatoria',
				type: 'text_input',
				required: false,
				priceDelta: 500,
				placeholder: 'Ej: Feliz cumple'
			},
			'$'
		);
		expect(optionalFormatted).toContain('(opcional');
		expect(optionalFormatted).not.toContain('obligatorio');
	});

	it('treats natural decline answers on optional groups as skipped and ignores empty optional groups', () => {
		const optionGroups: ProductOptionGroup[] = [
			{
				id: 'extras',
				name: 'Extras',
				type: 'multi_select',
				required: false,
				options: [{ id: 'velas', label: 'Velas', price: 500 }]
			},
			{
				id: 'dedication',
				name: 'Dedicatoria',
				type: 'text_input',
				required: false
			},
			{
				id: 'empty_opt',
				name: 'Decoración sin cargar',
				type: 'single_select',
				required: false,
				priceMode: 'add',
				stockMode: 'add',
				options: []
			}
		];

		// Sin responder: los opcionales con opciones (o text_input) quedan en missingOptionalGroups; el vacío se ignora
		const unanswered = resolveProductConfiguration(
			{ salePrice: 10000, components: [], optionGroups },
			[],
			{ applyDefaults: false }
		);
		expect(unanswered.missingOptionalGroups).toEqual(['Extras', 'Dedicatoria']);
		expect(unanswered.optionIssues).toEqual([]);

		// Respuestas naturales de rechazo marcan skipped: true sin error ni pendiente
		for (const decline of ['ninguno', 'no gracias', 'sin dedicatoria']) {
			const declined = resolveProductConfiguration(
				{ salePrice: 10000, components: [], optionGroups },
				[
					{ groupName: 'Extras', values: [decline] },
					{ groupName: 'Dedicatoria', textValue: decline }
				],
				{ applyDefaults: false }
			);
			expect(declined.optionIssues).toEqual([]);
			expect(declined.missingOptionalGroups).toEqual([]);
			expect(
				declined.configuration.selections.every((s) => s.skipped === true)
			).toBe(true);
			expect(declined.configuration.selections).toHaveLength(2);
		}
	});
});
