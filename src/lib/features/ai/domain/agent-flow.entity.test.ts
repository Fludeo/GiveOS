import { describe, expect, it } from 'vitest';
import {
	createDefaultSalesFlowTemplate,
	getPublishedFlowView,
	hasUnpublishedFlowChanges,
	resolveActiveStateForTurn,
	validateFlowTransition,
	type AgentFlow
} from './agent-flow.entity';

function buildFlow(overrides: Partial<AgentFlow> = {}): AgentFlow {
	const tpl = createDefaultSalesFlowTemplate();
	const now = new Date('2026-12-08T00:00:00.000Z');
	return {
		id: 'flow-main',
		businessId: 'biz-1',
		name: tpl.name,
		description: tpl.description,
		isDefault: true,
		isActive: true,
		initialStateId: tpl.initialStateId,
		states: tpl.states,
		createdAt: now,
		updatedAt: now,
		...overrides
	};
}

describe('agent-flow.entity', () => {
	it('creates a 3-state default sales flow template', () => {
		const tpl = createDefaultSalesFlowTemplate();
		expect(tpl.initialStateId).toBe('welcome');
		expect(tpl.states.map((s) => s.id)).toEqual([
			'welcome',
			'collect_order',
			'payment_confirmation'
		]);
		expect(tpl.states[0].transitions[0]?.targetId).toBe('collect_order');
	});

	it('resolves initial state when session has no state or when TTL (24h) expired', () => {
		const flow = buildFlow();
		const nowMs = new Date('2026-12-08T12:00:00.000Z').getTime();

		const fresh = resolveActiveStateForTurn([flow], null, nowMs);
		expect(fresh?.flow.id).toBe('flow-main');
		expect(fresh?.state.id).toBe('welcome');
		expect(fresh?.wasReset).toBe(true);

		const expired = resolveActiveStateForTurn(
			[flow],
			{
				activeFlowId: 'flow-main',
				currentStateId: 'collect_order',
				variables: { producto: 'Torta' },
				updatedAt: '2026-12-06T00:00:00.000Z'
			},
			nowMs
		);
		expect(expired?.state.id).toBe('welcome');
		expect(expired?.variables).toEqual({});
		expect(expired?.wasReset).toBe(true);
	});

	it('resumes active state and variables within TTL and falls back if state was disabled', () => {
		const flow = buildFlow();
		const nowMs = new Date('2026-12-08T12:00:00.000Z').getTime();

		const resumed = resolveActiveStateForTurn(
			[flow],
			{
				activeFlowId: 'flow-main',
				currentStateId: 'collect_order',
				variables: { cliente: 'Ana' },
				updatedAt: '2026-12-08T10:00:00.000Z'
			},
			nowMs
		);
		expect(resumed?.state.id).toBe('collect_order');
		expect(resumed?.variables).toEqual({ cliente: 'Ana' });
		expect(resumed?.wasReset).toBe(false);

		const disabledStateFlow = buildFlow({
			states: flow.states.map((s) => (s.id === 'collect_order' ? { ...s, enabled: false } : s))
		});
		const fallback = resolveActiveStateForTurn(
			[disabledStateFlow],
			{
				activeFlowId: 'flow-main',
				currentStateId: 'collect_order',
				variables: { cliente: 'Ana' },
				updatedAt: '2026-12-08T10:00:00.000Z'
			},
			nowMs
		);
		expect(fallback?.state.id).toBe('welcome');
		expect(fallback?.wasReset).toBe(true);
	});

	it('validates same-flow state transitions, cross-flow transitions, and rejects undeclared targets', () => {
		const secondaryFlow = buildFlow({
			id: 'flow-custom-cake',
			name: 'Tortas Personalizadas',
			isDefault: false,
			initialStateId: 'ask_theme',
			states: [
				{
					id: 'ask_theme',
					name: 'Temática y porciones',
					objective: 'Preguntar temática y cantidad de porciones.',
					enabled: true,
					catalogMode: 'none',
					allowedProductIds: [],
					allowedTools: ['get_business_info'],
					transitions: []
				}
			]
		});

		const mainFlow = buildFlow();
		mainFlow.states[0].transitions.push({
			id: 'tr_custom',
			when: 'Cuando pide torta personalizada',
			targetType: 'flow',
			targetId: 'flow-custom-cake'
		});

		const flows = [mainFlow, secondaryFlow];

		const stateOk = validateFlowTransition(
			flows,
			mainFlow,
			mainFlow.states[0],
			'state',
			'collect_order'
		);
		expect(stateOk.valid).toBe(true);
		if (stateOk.valid) {
			expect(stateOk.nextFlow.id).toBe('flow-main');
			expect(stateOk.nextState.id).toBe('collect_order');
		}

		const flowOk = validateFlowTransition(
			flows,
			mainFlow,
			mainFlow.states[0],
			'flow',
			'flow-custom-cake'
		);
		expect(flowOk.valid).toBe(true);
		if (flowOk.valid) {
			expect(flowOk.nextFlow.id).toBe('flow-custom-cake');
			expect(flowOk.nextState.id).toBe('ask_theme');
		}

		const invalid = validateFlowTransition(
			flows,
			mainFlow,
			mainFlow.states[0],
			'state',
			'payment_confirmation'
		);
		expect(invalid.valid).toBe(false);
	});

	it('separates published view from draft changes cleanly', () => {
		const liveFlow = buildFlow();
		// Legacy flow without publishedStates falls back to states
		expect(getPublishedFlowView(liveFlow).states).toEqual(liveFlow.states);
		expect(hasUnpublishedFlowChanges(liveFlow)).toBe(false);

		// Snapshot published, then mutate draft
		const withDraft = buildFlow({
			publishedInitialStateId: liveFlow.initialStateId,
			publishedStates: structuredClone(liveFlow.states),
			states: liveFlow.states.map((s) =>
				s.id === 'welcome' ? { ...s, objective: 'Nuevo objetivo en borrador' } : s
			)
		});

		expect(hasUnpublishedFlowChanges(withDraft)).toBe(true);
		const publishedView = getPublishedFlowView(withDraft);
		expect(publishedView.states[0].objective).toBe(liveFlow.states[0].objective);
		expect(withDraft.states[0].objective).toBe('Nuevo objetivo en borrador');
	});
});
