import { describe, expect, it } from 'vitest';
import { createDefaultSalesFlowTemplate } from './agent-flow.entity';
import {
	autoLayoutStates,
	matchDeterministicTransition,
	normalizeStates,
	validateFlowGraph
} from './agent-flow-validation';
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

	it('valida estados y transiciones deshabilitados y detecta cierres/ciclos correctamente', () => {
		// Flujo A -> B (End manual), más un estado C deshabilitado (sin objetivo ni conexiones activas)
		const states = normalizeStates([
			{
				id: 'a',
				name: 'Inicio',
				objective: 'Saludar',
				transitions: [
					{ id: 't1', when: 'quiere cerrar', targetType: 'state', targetId: 'b' },
					{ id: 't_off', when: 'paso apagado', targetType: 'state', targetId: 'c', enabled: false }
				]
			},
			{
				id: 'b',
				name: 'Cierre',
				objective: 'Despedir',
				isEnd: true,
				endResetMode: 'timeout',
				endResetMinutes: 45,
				transitions: []
			},
			{
				id: 'c',
				name: 'Borrador apagado',
				objective: '',
				enabled: false,
				transitions: []
			}
		]);

		const coherent = validateFlowGraph(states, 'a', ctx);
		expect(coherent.errors).toEqual([]);
		expect(coherent.warnings).toEqual([]);
		expect(coherent.summary.isCoherent).toBe(true);
		expect(coherent.summary.disabledStatesCount).toBe(1);
		expect(coherent.summary.endStatesCount).toBe(1);

		// Si activamos la transición t_off hacia el estado deshabilitado C -> error target_state_disabled
		const broken = structuredClone(states);
		broken[0].transitions[1].enabled = true;
		const brokenRes = validateFlowGraph(broken, 'a', ctx);
		expect(brokenRes.issues.some((i) => i.code === 'target_state_disabled')).toBe(true);

		// Si hay un ciclo (a -> loop1 <-> loop2) sin salida hacia el End b -> warning cannot_reach_end
		const withTrap = normalizeStates([
			{
				id: 'a',
				name: 'Inicio',
				objective: 'Saludar',
				transitions: [
					{ id: 't1', when: 'fin', targetType: 'state', targetId: 'b' },
					{ id: 't2', when: 'bucle', targetType: 'state', targetId: 'loop1' }
				]
			},
			{ id: 'b', name: 'Fin', objective: 'Chau', isEnd: true, endResetMode: 'manual', transitions: [] },
			{
				id: 'loop1',
				name: 'Loop 1',
				objective: 'A',
				transitions: [{ id: 'tl1', when: 'ir', targetType: 'state', targetId: 'loop2' }]
			},
			{
				id: 'loop2',
				name: 'Loop 2',
				objective: 'B',
				transitions: [{ id: 'tl2', when: 'volver', targetType: 'state', targetId: 'loop1' }]
			}
		]);
		const trapRes = validateFlowGraph(withTrap, 'a', ctx);
		expect(trapRes.errors).toEqual([]);
		expect(trapRes.issues.some((i) => i.code === 'cannot_reach_end' && i.stateId === 'loop1')).toBe(true);
		expect(trapRes.issues.some((i) => i.code === 'cannot_reach_end' && i.stateId === 'loop2')).toBe(true);
	});

	it('matchDeterministicTransition ignora transiciones deshabilitadas', () => {
		const transitions = [
			{
				id: 't1',
				when: 'Opcion 1',
				targetType: 'state' as const,
				targetId: 's2',
				enabled: false,
				mode: 'deterministic' as const,
				matchType: 'exact' as const,
				patterns: ['1']
			}
		];
		expect(matchDeterministicTransition(transitions, '1')).toBeNull();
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
