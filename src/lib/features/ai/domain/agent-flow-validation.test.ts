import { describe, expect, it } from 'vitest';
import type { AgentFlowState } from './agent-flow.entity';
import {
	autoLayoutStates,
	matchDeterministicTransition,
	normalizeStates,
	validateFlowGraph
} from './agent-flow-validation';
import { AGENT_FLOW_TOOLS, describeBotToolsForAssistant } from './bot-tool-registry';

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
				position: { x: 80, y: 40 },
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
				name: '3. Pago',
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

	it('valida estados y transiciones deshabilitados y conserva el reinicio por inactividad en cualquier estado', () => {
		// Flujo A -> B (con reinicio por inactividad 45m, sin necesidad de marcar Fin), más estado C deshabilitado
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
				name: 'Confirmación',
				objective: 'Despedir',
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

		expect(states[1].endResetMode).toBe('timeout');
		expect(states[1].endResetMinutes).toBe(45);

		const coherent = validateFlowGraph(states, 'a', ctx);
		expect(coherent.errors).toEqual([]);
		expect(coherent.warnings).toEqual([]);
		expect(coherent.summary.isCoherent).toBe(true);
		expect(coherent.summary.disabledStatesCount).toBe(1);

		// Si activamos la transición t_off hacia el estado deshabilitado C -> error target_state_disabled
		const broken = structuredClone(states);
		broken[0].transitions[1].enabled = true;
		const brokenRes = validateFlowGraph(broken, 'a', ctx);
		expect(brokenRes.issues.some((i) => i.code === 'target_state_disabled')).toBe(true);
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

	it('advierte cuando un estado con transiciones manuales usa reinicio automático (default, timeout o next_day)', () => {
		const modes: Array<{ endResetMode?: 'timeout' | 'next_day'; endResetMinutes?: number; expected: string }> = [
			{ expected: 'tras 24 h por defecto' },
			{ endResetMode: 'timeout', endResetMinutes: 30, expected: 'tras 30 min' },
			{ endResetMode: 'next_day', expected: 'al cambiar de día' }
		];

		for (const mode of modes) {
			const states = normalizeStates([
				{
					id: 'review',
					name: 'Revisión',
					objective: 'Esperar operador',
					...(mode.endResetMode ? { endResetMode: mode.endResetMode } : {}),
					...(mode.endResetMinutes !== undefined ? { endResetMinutes: mode.endResetMinutes } : {}),
					transitions: [
						{
							id: 'tr_ok',
							mode: 'manual',
							buttonLabel: 'Aprobar',
							targetType: 'state',
							targetId: 'done'
						}
					]
				},
				{
					id: 'done',
					name: 'Listo',
					objective: 'Cerrar',
					transitions: []
				}
			]);

			const res = validateFlowGraph(states, 'review', ctx);
			const autoResetIssues = res.issues.filter((i) => i.code === 'human_state_auto_reset');
			expect(res.errors).toEqual([]);
			expect(res.summary.isCoherent).toBe(true);
			expect(autoResetIssues).toHaveLength(1);
			expect(autoResetIssues[0].severity).toBe('warning');
			expect(autoResetIssues[0].stateId).toBe('review');
			expect(autoResetIssues[0].message).toContain(mode.expected);
		}
	});

	it('advierte cuando un estado con notify en onEnter usa reinicio automático', () => {
		const states = normalizeStates([
			{
				id: 'alert_step',
				name: 'Aviso',
				objective: 'Avisar al equipo',
				endResetMode: 'timeout',
				endResetMinutes: 45,
				onEnter: [{ id: 'n1', type: 'notify', topicId: 'human_attention' }],
				transitions: []
			}
		]);

		const res = validateFlowGraph(states, 'alert_step', ctx);
		const autoResetIssues = res.issues.filter((i) => i.code === 'human_state_auto_reset');
		expect(res.errors).toEqual([]);
		expect(autoResetIssues).toHaveLength(1);
		expect(autoResetIssues[0].severity).toBe('warning');
		expect(autoResetIssues[0].stateId).toBe('alert_step');
		expect(autoResetIssues[0].message).toContain('notificación al entrar');
		expect(autoResetIssues[0].message).toContain('tras 45 min');
	});

	it('emite un solo aviso combinado cuando tiene notify en onEnter y transiciones manuales con reinicio automático', () => {
		const states = normalizeStates([
			{
				id: 'review',
				name: 'Revisión',
				objective: 'Esperar equipo',
				onEnter: [{ id: 'n1', type: 'notify', topicId: 'human_attention' }],
				transitions: [
					{
						id: 'tr_ok',
						mode: 'manual',
						buttonLabel: 'Aprobar',
						targetType: 'state',
						targetId: 'done'
					}
				]
			},
			{
				id: 'done',
				name: 'Listo',
				objective: 'Cerrar',
				transitions: []
			}
		]);

		const res = validateFlowGraph(states, 'review', ctx);
		const autoResetIssues = res.issues.filter((i) => i.code === 'human_state_auto_reset');
		expect(autoResetIssues).toHaveLength(1);
		expect(autoResetIssues[0].message).toContain('dispara una notificación y tiene transiciones manuales');
	});

	it('no advierte human_state_auto_reset si el reinicio es manual o si el notify y la transición manual están deshabilitados', () => {
		const states = normalizeStates([
			{
				id: 'manual_reset',
				name: 'Revisión manual',
				objective: 'Esperar',
				endResetMode: 'manual',
				onEnter: [{ id: 'n1', type: 'notify', topicId: 'human_attention' }],
				transitions: [
					{
						id: 'tr_ok',
						mode: 'manual',
						buttonLabel: 'Aprobar',
						targetType: 'state',
						targetId: 'disabled_triggers'
					}
				]
			},
			{
				id: 'disabled_triggers',
				name: 'Solo automático',
				objective: 'Atender',
				endResetMode: 'next_day',
				onEnter: [{ id: 'n2', type: 'notify', topicId: 'human_attention', enabled: false }],
				transitions: [
					{
						id: 'tr_off',
						mode: 'manual',
						buttonLabel: 'Desactivado',
						enabled: false,
						targetType: 'state',
						targetId: 'manual_reset'
					}
				]
			}
		]);

		const res = validateFlowGraph(states, 'manual_reset', ctx);
		expect(res.issues.filter((i) => i.code === 'human_state_auto_reset')).toEqual([]);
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

	it('normaliza transiciones manuales y permite buttonLabel sin when', () => {
		const normalized = normalizeStates([
			{
				id: 'review',
				name: 'Revisión humana',
				objective: 'Esperar aprobación',
				transitions: [
					{
						id: 'tr_man',
						mode: 'manual',
						buttonLabel: 'Aprobar pedido',
						autoRespond: false,
						inputFields: [
							{
								key: ' precio_cotizado ',
								label: 'Precio ($)',
								required: true,
								applyToDraftUnitPrice: true
							},
							{
								key: 'precio_cotizado',
								label: 'Duplicado',
								required: false
							},
							{
								key: '   ',
								label: 'Vacio'
							}
						],
						when: '',
						targetType: 'state',
						targetId: 'done'
					}
				]
			},
			{
				id: 'done',
				name: 'Finalizado',
				objective: 'Cerrar',
				transitions: []
			}
		]);

		expect(normalized[0].transitions[0]).toMatchObject({
			id: 'tr_man',
			mode: 'manual',
			buttonLabel: 'Aprobar pedido',
			autoRespond: false,
			inputFields: [
				{
					key: 'precio_cotizado',
					label: 'Precio ($)',
					required: true,
					applyToDraftUnitPrice: true
				}
			]
		});

		const validation = validateFlowGraph(normalized, 'review', ctx);
		expect(validation.issues.some((i) => i.code === 'empty_transition_when')).toBe(false);
	});

	it('normaliza actions y replyMessage en transiciones manuales y advierte conflictos', () => {
		const normalized = normalizeStates([
			{
				id: 'review',
				name: 'Revisión',
				objective: 'Esperar operador',
				transitions: [
					{
						id: 'tr_conflict_same',
						mode: 'manual',
						buttonLabel: 'Aprobar con conflicto',
						replyMessage: '  Pedido confirmado  ',
						actions: [
							{ type: 'pause_bot', mode: 'end_of_day' },
							{ type: 'resume_bot' },
							{ type: 'commit_draft' },
							{ type: 'discard_draft' }
						],
						targetType: 'state',
						targetId: 'paused_target'
					},
					{
						id: 'tr_reset_conflict',
						mode: 'manual',
						buttonLabel: 'Reiniciar',
						actions: [{ type: 'reset_flow' }],
						targetType: 'state',
						targetId: 'paused_target'
					}
				]
			},
			{
				id: 'paused_target',
				name: 'Pausado',
				mode: 'static',
				staticMessage: 'En breve te atendemos',
				onEnter: [{ id: 'en_pause', type: 'pause_bot', mode: 'end_of_day' }],
				transitions: []
			}
		]);

		expect(normalized[0].transitions[0].replyMessage).toBe('Pedido confirmado');
		expect(normalized[0].transitions[0].actions).toHaveLength(4);
		expect(normalized[0].transitions[0].actions?.[0].id).toBe('tr_0_0_act_1');

		const validation = validateFlowGraph(normalized, 'review', ctx);
		const conflictMessages = validation.issues
			.filter((i) => i.code === 'conflicting_transition_actions')
			.map((i) => i.message);
		expect(conflictMessages.some((m) => m.includes('Pausar bot') && m.includes('Reanudar bot'))).toBe(
			true
		);
		expect(
			conflictMessages.some(
				(m) => m.includes('Crear pedido desde borrador') && m.includes('Descartar borrador')
			)
		).toBe(true);
		expect(conflictMessages.some((m) => m.includes('pausa al entrar'))).toBe(true);
		expect(conflictMessages.some((m) => m.includes('reinicia el flujo al inicio'))).toBe(true);
	});

	it('preserva actions en modos ai, deterministic y manual, opciones de commit_draft y advierte log_event sin título', () => {
		const normalized = normalizeStates([
			{
				id: 'start',
				name: 'Inicio',
				objective: 'Clasificar',
				onEnter: [{ type: 'log_event', title: '   ', color: 'violet' }],
				transitions: [
					{
						id: 'tr_ai',
						mode: 'ai',
						when: 'Pide confirmar',
						targetType: 'state',
						targetId: 'end',
						actions: [
							{
								type: 'commit_draft',
								orderStatus: 'unconfirmed',
								paidAmountVar: ' sena '
							},
							{ type: 'discard_draft' },
							{
								type: 'log_event',
								eventKey: ' pedido_ia ',
								title: ' Pedido creado ',
								description: ' Por IA ',
								color: 'emerald'
							}
						]
					},
					{
						id: 'tr_det',
						mode: 'deterministic',
						matchType: 'exact',
						patterns: ['ok'],
						when: 'Dice ok',
						targetType: 'state',
						targetId: 'end',
						actions: [
							{ type: 'log_event', title: '', color: 'invalid_color' }
						]
					}
				]
			},
			{
				id: 'end',
				name: 'Fin',
				objective: 'Cerrar',
				transitions: []
			}
		]);

		expect(normalized[0].transitions[0].actions).toEqual([
			{
				id: 'tr_0_0_act_1',
				type: 'commit_draft',
				orderStatus: 'unconfirmed',
				paidAmountVar: 'sena'
			},
			{
				id: 'tr_0_0_act_2',
				type: 'discard_draft'
			},
			{
				id: 'tr_0_0_act_3',
				type: 'log_event',
				eventKey: 'pedido_ia',
				title: 'Pedido creado',
				description: 'Por IA',
				color: 'emerald'
			}
		]);
		expect(normalized[0].transitions[1].actions).toEqual([
			{
				id: 'tr_0_1_act_1',
				type: 'log_event',
				title: ''
			}
		]);

		const validation = validateFlowGraph(normalized, 'start', ctx);
		expect(
			validation.issues.some(
				(i) => i.code === 'conflicting_transition_actions' && i.transitionId === 'tr_ai'
			)
		).toBe(true);
		expect(
			validation.issues.filter((i) => i.code === 'empty_log_event_title').length
		).toBe(2);
	});

	it('descarta commit_draft, discard_draft y reset_flow en onEnter y omite onExit/onMessage', () => {
		const normalized = normalizeStates([
			{
				id: 'start',
				name: 'Inicio',
				objective: 'Atender',
				onEnter: [
					{ type: 'commit_draft' },
					{ type: 'discard_draft' },
					{ type: 'reset_flow' },
					{ type: 'pause_bot', mode: 'end_of_day' }
				],
				onExit: [{ type: 'resume_bot' }],
				onMessage: [{ type: 'pause_bot', mode: 'minutes', durationMinutes: 10 }],
				transitions: [
					{
						id: 'tr_ok',
						when: 'Confirmar',
						targetType: 'state',
						targetId: 'start',
						actions: [{ type: 'commit_draft' }, { type: 'discard_draft' }, { type: 'reset_flow' }]
					}
				]
			}
		]);

		expect(normalized[0].onEnter).toEqual([
			{ id: 'enter_0_4', type: 'pause_bot', mode: 'end_of_day' }
		]);
		expect('onExit' in normalized[0]).toBe(false);
		expect('onMessage' in normalized[0]).toBe(false);
		expect(normalized[0].transitions[0].actions?.map((a) => a.type)).toEqual([
			'commit_draft',
			'discard_draft',
			'reset_flow'
		]);
	});

	it('normaliza requireConfirmation de forma dispersa solo en transiciones manuales', () => {
		const normalized = normalizeStates([
			{
				id: 'review',
				name: 'Revisión',
				objective: 'Esperar operador',
				transitions: [
					{
						id: 'tr_man_default',
						mode: 'manual',
						buttonLabel: 'Por defecto',
						targetType: 'state',
						targetId: 'done'
					},
					{
						id: 'tr_man_true',
						mode: 'manual',
						buttonLabel: 'Explícito true',
						requireConfirmation: true,
						targetType: 'state',
						targetId: 'done'
					},
					{
						id: 'tr_man_false',
						mode: 'manual',
						buttonLabel: 'Sin confirmar',
						requireConfirmation: false,
						targetType: 'state',
						targetId: 'done'
					},
					{
						id: 'tr_ai',
						mode: 'ai',
						when: 'Cuando confirma',
						requireConfirmation: false,
						targetType: 'state',
						targetId: 'done'
					},
					{
						id: 'tr_det',
						mode: 'deterministic',
						when: 'Al enviar foto',
						matchType: 'media_image',
						requireConfirmation: false,
						targetType: 'state',
						targetId: 'done'
					}
				]
			},
			{
				id: 'done',
				name: 'Listo',
				objective: 'Cerrar',
				transitions: []
			}
		]);

		const [manDefault, manTrue, manFalse, trAi, trDet] = normalized[0].transitions;
		expect('requireConfirmation' in manDefault).toBe(false);
		expect('requireConfirmation' in manTrue).toBe(false);
		expect(manFalse.requireConfirmation).toBe(false);
		expect('requireConfirmation' in trAi).toBe(false);
		expect('requireConfirmation' in trDet).toBe(false);
	});
});
