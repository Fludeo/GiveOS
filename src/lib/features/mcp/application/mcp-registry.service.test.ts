import { describe, expect, it, vi } from 'vitest';

vi.mock('#lib/server/container', () => ({ getServices: () => ({}) }));

import { McpRegistryService } from './mcp-registry.service';
import {
	draftItemCreateSchema,
	draftItemUpdateSchema
} from '#lib/features/drafts/domain/draft-schema-registry';
import { formatDraftEntryFields } from '#lib/features/drafts/domain/draft-display';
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
});
