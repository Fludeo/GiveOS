import { describe, expect, it } from 'vitest';
import { createDefaultSalesFlowTemplate } from './agent-flow.entity';
import { autoLayoutStates, normalizeStates, validateFlowGraph } from './agent-flow-validation';
import { AGENT_FLOW_TOOLS, describeBotToolsForAssistant } from './bot-tool-registry';

const ctx = { activeProductIds: new Set(['p1']), otherFlowIds: new Set(['f2']) };

describe('bot-tool-registry', () => {
	it('expone todas las herramientas con etiqueta y descripción', () => {
		const described = describeBotToolsForAssistant();
		expect(described.map((t) => t.id)).toEqual([...AGENT_FLOW_TOOLS]);
		expect(described.every((t) => t.label && t.description)).toBe(true);
	});
});

describe('validateFlowGraph', () => {
	it('acepta la plantilla por defecto', () => {
		const tpl = createDefaultSalesFlowTemplate();
		const res = validateFlowGraph(tpl.states, tpl.initialStateId, ctx);
		expect(res.errors).toEqual([]);
	});

	it('detecta transición a estado inexistente, estado inalcanzable y inicial inválido', () => {
		const tpl = createDefaultSalesFlowTemplate();
		const states = structuredClone(tpl.states);
		states[0].transitions[0].targetId = 'nope';
		const res = validateFlowGraph(states, 'missing', ctx);
		expect(res.errors.some((e) => e.includes('"nope"'))).toBe(true);
		expect(res.errors.some((e) => e.includes('estado inicial "missing"'))).toBe(true);

		const res2 = validateFlowGraph(states, tpl.initialStateId, ctx);
		expect(res2.errors.some((e) => e.includes('inalcanzable'))).toBe(true);
	});

	it('valida productos seleccionados y flujos destino', () => {
		const states = normalizeStates([
			{
				id: 'a',
				name: 'A',
				objective: 'x',
				catalogMode: 'selected',
				allowedProductIds: ['p1', 'ghost'],
				allowedTools: ['get_catalog'],
				transitions: [{ when: 'siempre', targetType: 'flow', targetId: 'f-ghost' }]
			}
		]);
		const res = validateFlowGraph(states, 'a', ctx);
		expect(res.errors.some((e) => e.includes('"ghost"'))).toBe(true);
		expect(res.errors.some((e) => e.includes('"f-ghost"'))).toBe(true);
		expect(res.errors.some((e) => e.includes('"p1"'))).toBe(false);
	});
});

describe('autoLayoutStates', () => {
	it('asigna posiciones por nivel respetando las existentes', () => {
		const tpl = createDefaultSalesFlowTemplate();
		const noPos = tpl.states.map(({ position: _p, ...rest }) => rest);
		const laid = autoLayoutStates(noPos as any, tpl.initialStateId);
		expect(laid.map((s) => s.position?.y)).toEqual([40, 400, 760]);
		const kept = autoLayoutStates(tpl.states, tpl.initialStateId);
		expect(kept[0].position).toEqual(tpl.states[0].position);
	});
});
