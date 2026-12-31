import { describe, expect, it, vi } from 'vitest';

vi.mock('#lib/server/container', () => ({ getServices: () => ({}) }));

import { McpRegistryService } from './mcp-registry.service';
import {
	draftItemCreateSchema,
	draftItemUpdateSchema
} from '#lib/features/drafts/domain/draft-schema-registry';
import {
	extractDraftLineDisplay,
	formatDraftEntryFields,
	getDraftEntrySubject,
	getDraftEntryTitle
} from '#lib/features/drafts/domain/draft-display';
import { resolveAssistantSection } from '../domain/assistant-sections';

const NEW_MRP_PRODUCTION_TOOLS = [
	'get_historical_forecast_prefill',
	'calculate_mrp_plan',
	'confirm_mrp_plan',
	'list_production_orders',
	'create_production_order',
	'manage_production_order'
];

describe('McpRegistryService MRP & Production tools', () => {
	it('exposes all 6 new MRP and production tools in both MCP protocol list and AI tools with valid JSON schemas', () => {
		const registry = new McpRegistryService();

		const mcpTools = registry.getMcpProtocolToolsList();
		const aiTools = registry.getAiTools({ excludeInternalRedundant: true });

		for (const toolName of NEW_MRP_PRODUCTION_TOOLS) {
			const mcpTool = mcpTools.find((t) => t.name === toolName);
			expect(mcpTool, `Missing MCP tool ${toolName}`).toBeDefined();
			expect(mcpTool!.inputSchema.type).toBe('object');
			expect(Object.keys(mcpTool!.inputSchema.properties ?? {}).length).toBeGreaterThan(0);

			const aiTool = aiTools.find((t) => t.name === toolName);
			expect(aiTool, `Missing AI tool ${toolName}`).toBeDefined();
			expect(aiTool!.parameters.type).toBe('object');
			expect(Object.keys(aiTool!.parameters.properties ?? {}).length).toBeGreaterThan(0);
		}
	});

	it('includes production_orders in list_existing_entities category enum', () => {
		const registry = new McpRegistryService();
		const listTool = registry
			.getMcpProtocolToolsList()
			.find((t) => t.name === 'list_existing_entities');
		expect(listTool).toBeDefined();
		const categoryProp = listTool!.inputSchema.properties?.category as { enum?: string[] };
		expect(categoryProp?.enum).toContain('production_orders');
	});

	it('validates unified item fields in draftItemCreateSchema and draftItemUpdateSchema', () => {
		const created = draftItemCreateSchema.safeParse({
			name: 'Almíbar rápido',
			replenishmentMode: 'make',
			baseUnit: 'ml',
			yieldQuantity: 500,
			lotSizingMode: 'min_plus_step',
			minBatchQuantity: 250,
			batchStep: 250,
			isPhantom: true
		});
		expect(created.success).toBe(true);

		const updated = draftItemUpdateSchema.safeParse({
			replenishmentMode: 'both',
			lotSizingMode: 'exact',
			batchStep: null,
			minBatchQuantity: null,
			isPhantom: false
		});
		expect(updated.success).toBe(true);
	});

	it('formats lotSizingMode and isPhantom in Spanish for draft display', () => {
		const fields = formatDraftEntryFields({
			entryId: 'item:almibar',
			entityType: 'item',
			action: 'create',
			targetId: null,
			data: {
				name: 'Almíbar',
				replenishmentMode: 'make',
				lotSizingMode: 'exact',
				isPhantom: true
			},
			isValid: true,
			missingOrInvalidFields: [],
			updatedAt: new Date().toISOString()
		});

		const lotField = fields.find((f) => f.key === 'lotSizingMode');
		expect(lotField?.label).toBe('Regla de loteo');
		expect(lotField?.text).toBe('Cantidad exacta');

		const phantomField = fields.find((f) => f.key === 'isPhantom');
		expect(phantomField?.label).toBe('Sub-receta al vuelo');
		expect(phantomField?.text).toBe('Sí');
	});

	it('resolves /planning and /production assistant sections', () => {
		expect(resolveAssistantSection('/planning').label).toBe('Planificación MRP');
		expect(resolveAssistantSection('/production').label).toBe('Órdenes de Producción');
	});

	it('formats optionGroups cleanly with Requerido/Opcional labels and prices', () => {
		const fields = formatDraftEntryFields(
			{
				entryId: 'prod:torta',
				entityType: 'sales_product',
				action: 'create',
				targetId: null,
				data: {
					name: 'Torta de Chocolate',
					salePrice: 15000,
					optionGroups: [
						{
							id: 'size',
							name: 'Tamaño',
							type: 'single_select',
							required: true,
							priceMode: 'override',
							options: [
								{ id: 's1', label: 'Chica', price: 12000 },
								{ id: 's2', label: 'Grande', price: 22000 }
							]
						},
						{
							id: 'dedication',
							name: 'Dedicatoria',
							type: 'text_input',
							required: false,
							priceDelta: 500,
							placeholder: 'Feliz cumple'
						}
					]
				},
				isValid: true,
				missingOrInvalidFields: [],
				updatedAt: new Date().toISOString()
			},
			'$'
		);

		const optField = fields.find((f) => f.key === 'optionGroups');
		expect(optField?.kind).toBe('list');
		expect(optField?.items).toHaveLength(2);
		expect(optField?.items?.[0].primary).toContain('Requerido');
		expect(optField?.items?.[0].secondary).toContain('$12.000');
		expect(optField?.items?.[0].secondary).toContain('$22.000');
		expect(optField?.items?.[1].primary).toContain('Opcional');
		expect(optField?.items?.[1].secondary).toContain('Feliz cumple');
		expect(optField?.items?.[1].secondary).toContain('+$500');
		expect(JSON.stringify(optField)).not.toContain('single_select');
		expect(JSON.stringify(optField)).not.toContain('obligatorio');
	});

	it('uses targetPreview.name for subject and title when data.name is absent', () => {
		const entry = {
			entryId: 'prod:update-1',
			entityType: 'sales_product' as const,
			action: 'update' as const,
			targetId: 'abc-123',
			targetPreview: { name: 'Tarta de Frutilla', code: 'TF-01' },
			data: { salePrice: 18500 },
			isValid: true,
			missingOrInvalidFields: [],
			updatedAt: new Date().toISOString()
		};

		expect(getDraftEntrySubject(entry)).toBe('Tarta de Frutilla');
		expect(getDraftEntryTitle(entry)).toContain('Tarta de Frutilla');
	});

	it('extracts selectedOptions summary and pendingOptionalOptions from order lines', () => {
		const display = extractDraftLineDisplay({
			productName: 'Torta Oreo',
			quantity: 2,
			unitPrice: 14000,
			selectedOptions: [
				{ groupName: 'Porciones', values: ['10 porciones'] },
				{ groupName: 'Dedicatoria', textValue: 'Feliz cumple Ana' }
			],
			pendingOptionalOptions: ['Extras']
		});

		expect(display.productName).toBe('Torta Oreo');
		expect(display.quantity).toBe(2);
		expect(display.optionsSummary).toBe('Porciones: 10 porciones · Dedicatoria: Feliz cumple Ana');
		expect(display.pendingOptionalOptions).toEqual(['Extras']);
	});

	it('exposes get_draft_status in internal AI tools and scope enum in draft tools', () => {
		const registry = new McpRegistryService();
		const aiTools = registry.getAiTools({ excludeInternalRedundant: true });

		for (const toolName of ['get_draft_status', 'remove_draft_entry', 'commit_draft']) {
			const tool = aiTools.find((t) => t.name === toolName);
			expect(tool, `Missing AI tool ${toolName}`).toBeDefined();
			const scopeProp = tool!.parameters.properties?.scope as { enum?: string[] } | undefined;
			expect(scopeProp?.enum).toEqual(['catalog', 'orders', 'flows', 'general']);
		}
	});
});
