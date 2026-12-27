import { describe, expect, it } from 'vitest';
import { FLOW_TEMPLATES, buildFlowFromTemplate, isFlowTemplateId } from './agent-flow-templates';
import { validateFlowGraph } from './agent-flow-validation';

describe('agent-flow-templates', () => {
	it('validates template IDs properly', () => {
		expect(isFlowTemplateId('blank')).toBe(true);
		expect(isFlowTemplateId('sales_orders')).toBe(true);
		expect(isFlowTemplateId('services_quotes')).toBe(true);
		expect(isFlowTemplateId('static_menu')).toBe(true);
		expect(isFlowTemplateId('unknown_template')).toBe(false);
	});

	for (const meta of FLOW_TEMPLATES) {
		it(`builds "${meta.id}" template with 0 validation errors`, () => {
			const built = buildFlowFromTemplate(meta.id, { topicId: 'human_attention' });
			expect(built.states.length).toBe(meta.stateCount);
			expect(built.states.some((s) => s.id === built.initialStateId)).toBe(true);

			const validation = validateFlowGraph(built.states, built.initialStateId, {
				activeProductIds: new Set<string>(),
				otherFlowIds: new Set<string>()
			});
			expect(validation.errors).toEqual([]);
		});
	}
});
