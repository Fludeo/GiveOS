import { describe, expect, it } from 'vitest';
import {
	appendFlowTrace,
	getActiveStateTransitions,
	getPublishedFlowView,
	hasUnpublishedFlowChanges,
	MAX_FLOW_TRACE_EVENTS,
	resolveActiveStateForTurn,
	resolveDefaultFlow,
	resolveManualTransitionsForState,
	validateFlowTransition,
	type AgentFlow,
	type AgentFlowState
} from './agent-flow.entity';

function createDefaultSalesFlowTemplate(): {
	name: string;
	description: string;
	initialStateId: string;
	states: AgentFlowState[];
} {
	return {
		name: 'Flujo de Ventas',
		description: 'Flujo de prueba',
		initialStateId: 'welcome',
		states: [
			{
				id: 'welcome',
				name: '1. Bienvenida',
				objective: 'Saludar y clasificar.',
				enabled: true,
				catalogMode: 'all',
				allowedProductIds: [],
				allowedTools: ['get_catalog', 'get_business_info', 'get_customer_orders'],
				transitions: [
					{
						id: 'tr_welcome_to_collect',
						when: 'Cuando quiere pedir.',
						targetType: 'state',
						targetId: 'collect_order'
					}
				]
			},
			{
				id: 'collect_order',
				name: '2. Armado del Pedido',
				objective: 'Confirmar productos y datos con upsert_order_draft.',
				enabled: true,
				catalogMode: 'all',
				allowedProductIds: [],
				allowedTools: ['get_catalog', 'get_business_info', 'upsert_order_draft'],
				transitions: [
					{
						id: 'tr_collect_to_payment',
						when: 'Cuando el borrador está completo.',
						targetType: 'state',
						targetId: 'payment_confirmation'
					}
				]
			},
			{
				id: 'payment_confirmation',
				name: '3. Seña y Confirmación',
				objective: 'Mostrar resumen y datos de pago.',
				enabled: true,
				catalogMode: 'none',
				allowedProductIds: [],
				allowedTools: ['get_business_info', 'get_customer_orders'],
				transitions: [
					{
						id: 'tr_payment_back_to_collect',
						when: 'Si quiere modificar el pedido.',
						targetType: 'state',
						targetId: 'collect_order'
					}
				]
			}
		]
	};
}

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

	it('ignores position, groupId, synthetic ids, and equivalent defaults in hasUnpublishedFlowChanges', () => {
		const liveFlow = buildFlow({
			states: [
				{
					id: 'welcome',
					name: 'Bienvenida',
					objective: 'Saludar',
					enabled: true,
					catalogMode: 'all',
					allowedProductIds: [],
					allowedTools: ['get_catalog'],
					position: { x: 80, y: 40 },
					transitions: [
						{
							id: 'tr_orig',
							groupId: 'grp_orig',
							when: 'Cuando quiere pedir',
							targetType: 'state',
							targetId: 'done',
							position: { x: 100, y: 180 },
							actions: [{ id: 'act_1', type: 'set_variables', values: { a: '1', b: '2' } }]
						}
					]
				},
				{
					id: 'done',
					name: 'Fin',
					objective: 'Cerrar',
					enabled: true,
					isEnd: true,
					catalogMode: 'none',
					allowedProductIds: [],
					allowedTools: [],
					position: { x: 80, y: 360 },
					transitions: []
				}
			]
		});

		const movedDraft = buildFlow({
			publishedInitialStateId: liveFlow.initialStateId,
			publishedStates: structuredClone(liveFlow.states),
			states: [
				{
					...structuredClone(liveFlow.states[0]),
					mode: 'ai',
					onEnter: [],
					position: { x: 420, y: 260 },
					transitions: [
						{
							id: 'blk_renamed_welcome',
							groupId: 'blk_renamed',
							mode: 'ai',
							enabled: true,
							when: '  Cuando quiere pedir  ',
							targetType: 'state',
							targetId: 'done',
							position: { x: 350, y: 400 },
							actions: [{ id: 'act_renamed', type: 'set_variables', values: { b: '2', a: '1' } }]
						}
					]
				},
				{
					...structuredClone(liveFlow.states[1]),
					isEnd: undefined,
					position: { x: 520, y: 640 }
				}
			]
		});

		expect(hasUnpublishedFlowChanges(movedDraft)).toBe(false);
	});

	it('detects real functional changes in hasUnpublishedFlowChanges', () => {
		const liveFlow = buildFlow();
		const basePublished = structuredClone(liveFlow.states);

		// Transición eliminada / desconectada
		expect(
			hasUnpublishedFlowChanges(
				buildFlow({
					publishedInitialStateId: liveFlow.initialStateId,
					publishedStates: basePublished,
					states: liveFlow.states.map((s) =>
						s.id === 'welcome' ? { ...s, transitions: [] } : s
					)
				})
			)
		).toBe(true);

		// Destino de transición modificado
		expect(
			hasUnpublishedFlowChanges(
				buildFlow({
					publishedInitialStateId: liveFlow.initialStateId,
					publishedStates: basePublished,
					states: liveFlow.states.map((s) =>
						s.id === 'welcome'
							? {
									...s,
									transitions: s.transitions.map((t) => ({ ...t, targetId: 'payment_confirmation' }))
								}
							: s
					)
				})
			)
		).toBe(true);

		// Toggle enabled en transición
		expect(
			hasUnpublishedFlowChanges(
				buildFlow({
					publishedInitialStateId: liveFlow.initialStateId,
					publishedStates: basePublished,
					states: liveFlow.states.map((s) =>
						s.id === 'welcome'
							? { ...s, transitions: s.transitions.map((t) => ({ ...t, enabled: false })) }
							: s
					)
				})
			)
		).toBe(true);

		// Cambio en onEnter / acción
		expect(
			hasUnpublishedFlowChanges(
				buildFlow({
					publishedInitialStateId: liveFlow.initialStateId,
					publishedStates: basePublished,
					states: liveFlow.states.map((s) =>
						s.id === 'welcome'
							? { ...s, onEnter: [{ id: 'a1', type: 'pause_bot', mode: 'end_of_day' }] }
							: s
					)
				})
			)
		).toBe(true);

		// Cambio en initialStateId
		expect(
			hasUnpublishedFlowChanges(
				buildFlow({
					publishedInitialStateId: liveFlow.initialStateId,
					publishedStates: basePublished,
					initialStateId: 'collect_order'
				})
			)
		).toBe(true);
	});

	it('excludes disabled transitions and disabled target states from getActiveStateTransitions and validateFlowTransition', () => {
		const flow = buildFlow();
		flow.states[0].transitions.push({
			id: 'tr_disabled',
			when: 'Transición apagada',
			targetType: 'state',
			targetId: 'payment_confirmation',
			enabled: false
		});

		// Transición deshabilitada nunca aparece ni valida
		const activeFromWelcome = getActiveStateTransitions(flow, flow.states[0], [flow]);
		expect(activeFromWelcome.map((t) => t.id)).toEqual(['tr_welcome_to_collect']);

		const disabledCheck = validateFlowTransition(
			[flow],
			flow,
			flow.states[0],
			'state',
			'payment_confirmation'
		);
		expect(disabledCheck.valid).toBe(false);

		// Si deshabilitamos el estado destino collect_order, tampoco aparece en activeTransitions
		const withDisabledTarget = buildFlow({
			states: flow.states.map((s) =>
				s.id === 'collect_order' ? { ...s, enabled: false } : s
			)
		});
		expect(getActiveStateTransitions(withDisabledTarget, withDisabledTarget.states[0], [withDisabledTarget])).toEqual([]);
	});

	it('respects End state reset policies: manual never auto-resets, timeout resets after X minutes', () => {
		const base = buildFlow();
		const manualEndFlow = buildFlow({
			states: base.states.map((s) =>
				s.id === 'payment_confirmation'
					? { ...s, isEnd: true, endResetMode: 'manual' as const }
					: s
			)
		});

		const threeDaysLaterMs = new Date('2026-12-11T12:00:00.000Z').getTime();
		const stayedManual = resolveActiveStateForTurn(
			[manualEndFlow],
			{
				activeFlowId: 'flow-main',
				currentStateId: 'payment_confirmation',
				variables: { pedido: '123' },
				updatedAt: '2026-12-08T10:00:00.000Z'
			},
			threeDaysLaterMs
		);
		expect(stayedManual?.state.id).toBe('payment_confirmation');
		expect(stayedManual?.wasReset).toBe(false);

		const timeoutEndFlow = buildFlow({
			states: base.states.map((s) =>
				s.id === 'payment_confirmation'
					? { ...s, isEnd: true, endResetMode: 'timeout' as const, endResetMinutes: 30 }
					: s
			)
		});

		const baseTime = new Date('2026-12-08T10:00:00.000Z').getTime();
		const beforeTimeout = resolveActiveStateForTurn(
			[timeoutEndFlow],
			{
				activeFlowId: 'flow-main',
				currentStateId: 'payment_confirmation',
				variables: { pedido: '123' },
				updatedAt: '2026-12-08T10:00:00.000Z'
			},
			baseTime + 20 * 60_000
		);
		expect(beforeTimeout?.state.id).toBe('payment_confirmation');
		expect(beforeTimeout?.wasReset).toBe(false);

		const afterTimeout = resolveActiveStateForTurn(
			[timeoutEndFlow],
			{
				activeFlowId: 'flow-main',
				currentStateId: 'payment_confirmation',
				variables: { pedido: '123' },
				updatedAt: '2026-12-08T10:00:00.000Z'
			},
			baseTime + 31 * 60_000
		);
		expect(afterTimeout?.state.id).toBe('welcome');
		expect(afterTimeout?.wasReset).toBe(true);

		const nextDayFlow = buildFlow({
			states: base.states.map((s) =>
				s.id === 'payment_confirmation'
					? { ...s, endResetMode: 'next_day' as const }
					: s
			)
		});

		// Mismo día en America/Argentina/Buenos_Aires (2026-12-08 23:55 vs 2026-12-08 22:00)
		const sameDay = resolveActiveStateForTurn(
			[nextDayFlow],
			{
				activeFlowId: 'flow-main',
				currentStateId: 'payment_confirmation',
				variables: { pedido: '123' },
				updatedAt: '2026-12-09T01:00:00.000Z' // 22:00 ART del 08/12
			},
			new Date('2026-12-09T02:55:00.000Z').getTime(), // 23:55 ART del 08/12
			undefined,
			'America/Argentina/Buenos_Aires'
		);
		expect(sameDay?.state.id).toBe('payment_confirmation');
		expect(sameDay?.wasReset).toBe(false);

		// Día siguiente tras las 00:00 ART (2026-12-09 00:05 ART)
		const afterMidnight = resolveActiveStateForTurn(
			[nextDayFlow],
			{
				activeFlowId: 'flow-main',
				currentStateId: 'payment_confirmation',
				variables: { pedido: '123' },
				updatedAt: '2026-12-09T02:55:00.000Z' // 23:55 ART del 08/12
			},
			new Date('2026-12-09T03:05:00.000Z').getTime(), // 00:05 ART del 09/12
			undefined,
			'America/Argentina/Buenos_Aires'
		);
		expect(afterMidnight?.state.id).toBe('welcome');
		expect(afterMidnight?.wasReset).toBe(true);
	});

	it('detecta automáticamente el flujo principal (raíz) si el marcado como default es usado como subflujo', () => {
		const subFlow = buildFlow({
			id: 'flow-sub',
			name: 'Subflujo Ventas',
			isDefault: true
		});

		const rootFlow = buildFlow({
			id: 'flow-root',
			name: 'Menú Principal',
			isDefault: false,
			initialStateId: 'menu',
			states: [
				{
					id: 'menu',
					name: 'Menú',
					objective: 'Derivar',
					enabled: true,
					catalogMode: 'none',
					allowedProductIds: [],
					allowedTools: [],
					transitions: [
						{
							id: 'tr_to_sub',
							when: 'Quiere comprar',
							targetType: 'flow',
							targetId: 'flow-sub'
						}
					]
				}
			]
		});

		expect(resolveDefaultFlow([subFlow, rootFlow])?.id).toBe('flow-root');

		const resetTurn = resolveActiveStateForTurn([subFlow, rootFlow], null);
		expect(resetTurn?.flow.id).toBe('flow-root');
		expect(resetTurn?.state.id).toBe('menu');
		expect(resetTurn?.wasReset).toBe(true);
	});

	it('blocks manual transitions from AI validation unless allowManual is true, and resolves manual button metadata', () => {
		const flow = buildFlow();
		flow.states[0].transitions.push({
			id: 'tr_manual_approve',
			when: '',
			buttonLabel: 'Aprobar manualmente',
			autoRespond: false,
			inputFields: [
				{
					key: 'precio_cotizado',
					label: 'Precio cotizado ($)',
					required: true,
					applyToDraftUnitPrice: true
				}
			],
			mode: 'manual',
			targetType: 'state',
			targetId: 'payment_confirmation'
		});

		const aiCheck = validateFlowTransition(
			[flow],
			flow,
			flow.states[0],
			'state',
			'payment_confirmation'
		);
		expect(aiCheck.valid).toBe(false);

		const manualCheck = validateFlowTransition(
			[flow],
			flow,
			flow.states[0],
			'state',
			'payment_confirmation',
			{ allowManual: true }
		);
		expect(manualCheck.valid).toBe(true);

		const manualButtons = resolveManualTransitionsForState(flow, flow.states[0], [flow]);
		expect(manualButtons).toEqual([
			{
				id: 'tr_manual_approve',
				label: 'Aprobar manualmente',
				targetType: 'state',
				targetId: 'payment_confirmation',
				targetName: '3. Seña y Confirmación',
				autoRespond: false,
				requireConfirmation: true,
				inputFields: [
					{
						key: 'precio_cotizado',
						label: 'Precio cotizado ($)',
						required: true,
						applyToDraftUnitPrice: true
					}
				]
			}
		]);
	});

	it('resolves requireConfirmation defaults, preserves false, and exposes hasReplyMessage', () => {
		const flow = buildFlow();
		flow.states[0].transitions.push(
			{
				id: 'tr_manual_default',
				when: '',
				buttonLabel: 'Continuar',
				mode: 'manual',
				targetType: 'state',
				targetId: 'payment_confirmation'
			},
			{
				id: 'tr_manual_no_confirm',
				when: '',
				buttonLabel: 'Directo',
				mode: 'manual',
				requireConfirmation: false,
				replyMessage: '  Listo, seguimos.  ',
				targetType: 'state',
				targetId: 'payment_confirmation'
			}
		);

		const manualButtons = resolveManualTransitionsForState(flow, flow.states[0], [flow]);
		expect(manualButtons).toEqual([
			{
				id: 'tr_manual_default',
				label: 'Continuar',
				targetType: 'state',
				targetId: 'payment_confirmation',
				targetName: '3. Seña y Confirmación',
				autoRespond: true,
				requireConfirmation: true
			},
			{
				id: 'tr_manual_no_confirm',
				label: 'Directo',
				targetType: 'state',
				targetId: 'payment_confirmation',
				targetName: '3. Seña y Confirmación',
				autoRespond: true,
				requireConfirmation: false,
				hasReplyMessage: true
			}
		]);
	});

	it('treats requireConfirmation undefined and true as identical in hasUnpublishedFlowChanges and detects false', () => {
		const baseFlow = buildFlow();
		baseFlow.states[0].transitions.push({
			id: 'tr_manual_confirm',
			when: '',
			buttonLabel: 'Aprobar',
			mode: 'manual',
			targetType: 'state',
			targetId: 'payment_confirmation'
		});
		const publishedStates = structuredClone(baseFlow.states);

		const withExplicitTrue = structuredClone(baseFlow.states);
		withExplicitTrue[0].transitions[withExplicitTrue[0].transitions.length - 1].requireConfirmation =
			true;

		const withExplicitFalse = structuredClone(baseFlow.states);
		withExplicitFalse[0].transitions[withExplicitFalse[0].transitions.length - 1].requireConfirmation =
			false;

		expect(
			hasUnpublishedFlowChanges({
				...baseFlow,
				states: withExplicitTrue,
				publishedStates,
				publishedInitialStateId: baseFlow.initialStateId
			})
		).toBe(false);

		expect(
			hasUnpublishedFlowChanges({
				...baseFlow,
				states: withExplicitFalse,
				publishedStates,
				publishedInitialStateId: baseFlow.initialStateId
			})
		).toBe(true);
	});

	it('blocks deterministic transitions from AI validation unless allowDeterministic is true', () => {
		const flow = buildFlow();
		flow.states[0].transitions.push({
			id: 'tr_det_media',
			when: 'Al enviar comprobante',
			mode: 'deterministic',
			matchType: 'media_image',
			targetType: 'state',
			targetId: 'payment_confirmation'
		});

		const aiCheck = validateFlowTransition(
			[flow],
			flow,
			flow.states[0],
			'state',
			'payment_confirmation'
		);
		expect(aiCheck.valid).toBe(false);

		const detCheck = validateFlowTransition(
			[flow],
			flow,
			flow.states[0],
			'state',
			'payment_confirmation',
			{ allowDeterministic: true }
		);
		expect(detCheck.valid).toBe(true);
	});

	it('caps appendFlowTrace ring buffer at MAX_FLOW_TRACE_EVENTS and preserves trace across resolveActiveStateForTurn', () => {
		let trace = appendFlowTrace(undefined, {
			at: '2026-12-08T10:00:00.000Z',
			kind: 'reset',
			mode: 'system',
			toStateId: 'welcome',
			toStateName: 'Bienvenida'
		});
		for (let i = 1; i <= MAX_FLOW_TRACE_EVENTS + 5; i++) {
			trace = appendFlowTrace(trace, {
				at: `2026-12-08T10:${String(i).padStart(2, '0')}:00.000Z`,
				kind: 'transition',
				mode: 'ai',
				fromStateId: 'welcome',
				fromStateName: 'Bienvenida',
				toStateId: `s_${i}`,
				toStateName: `Estado ${i}`
			});
		}
		expect(trace).toHaveLength(MAX_FLOW_TRACE_EVENTS);
		expect(trace[trace.length - 1].toStateId).toBe(`s_${MAX_FLOW_TRACE_EVENTS + 5}`);

		const flow = buildFlow();
		const nowMs = new Date('2026-12-08T12:00:00.000Z').getTime();
		const active = resolveActiveStateForTurn(
			[flow],
			{
				activeFlowId: 'flow-main',
				currentStateId: 'collect_order',
				variables: {},
				updatedAt: '2026-12-08T11:30:00.000Z',
				trace
			},
			nowMs
		);
		expect(active?.wasReset).toBe(false);
		expect(active?.trace).toEqual(trace);

		const expired = resolveActiveStateForTurn(
			[flow],
			{
				activeFlowId: 'flow-main',
				currentStateId: 'collect_order',
				variables: {},
				updatedAt: '2026-12-01T11:30:00.000Z',
				trace
			},
			nowMs
		);
		expect(expired?.wasReset).toBe(true);
		expect(expired?.trace).toEqual(trace);
	});
});
