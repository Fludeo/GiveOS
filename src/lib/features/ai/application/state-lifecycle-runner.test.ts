import { describe, expect, it, vi } from 'vitest';

vi.mock('$app/env/private', () => ({
	VAPID_PRIVATE_KEY: '',
	VAPID_PUBLIC_KEY: '',
	VAPID_SUBJECT: ''
}));

import type { AgentFlowState } from '../domain/agent-flow.entity';
import {
	interpolateLifecycleTemplate,
	runStateOnMessageHooks,
	runStateTransitionHooks
} from './state-lifecycle-runner';

function makeState(overrides: Partial<AgentFlowState>): AgentFlowState {
	return {
		id: 'state_a',
		name: 'Estado A',
		objective: 'Obj',
		enabled: true,
		catalogMode: 'all',
		allowedProductIds: [],
		allowedTools: [],
		transitions: [],
		...overrides
	};
}

describe('state-lifecycle-runner', () => {
	it('interpola variables en messageTemplate', () => {
		const out = interpolateLifecycleTemplate(
			'Hola {{customerName}} ({{customerPhone}}) pidió {{tipo}}',
			{
				customerName: 'Ana',
				customerPhone: '5491112345678',
				tipo: 'Torta personalizada'
			}
		);
		expect(out).toBe('Hola Ana (5491112345678) pidió Torta personalizada');
	});

	it('no ejecuta hooks si fromState y toState tienen el mismo id', async () => {
		const persistState = vi.fn(async () => {});
		const st = makeState({
			id: 'same',
			onEnter: [{ id: 'a1', type: 'pause_bot', mode: 'end_of_day' }]
		});

		const res = await runStateTransitionHooks({
			fromState: st,
			toState: st,
			variables: { x: '1' },
			ctx: {
				businessId: 'biz-1',
				channel: 'whatsapp',
				customerPhone: '54911',
				sessionChatId: null,
				isSandbox: true,
				now: new Date(),
				db: {} as any,
				chatService: {} as any
			},
			persistState
		});

		expect(persistState).not.toHaveBeenCalled();
		expect(res.sandboxLogs).toEqual([]);
	});

	it('ejecuta onExit -> set_variables -> persistState -> onEnter en orden en Sandbox sin efectos reales', async () => {
		const order: string[] = [];
		const setSessionBotPaused = vi.fn(async () => ({
			botPaused: true,
			botPausedAt: null,
			botPausedUntil: null
		}));
		const broadcast = vi.fn();

		const fromState = makeState({
			id: 'from',
			name: 'Inicio',
			onExit: [
				{ id: 'ex1', type: 'set_variables', values: { etapa: 'presupuesto' } },
				{ id: 'ex2', type: 'resume_bot' }
			]
		});
		const toState = makeState({
			id: 'to',
			name: 'Presupuesto',
			onEnter: [
				{ id: 'en0', type: 'set_variables', values: { prioridad: 'alta' } },
				{
					id: 'en1',
					type: 'notify',
					topicId: 'quote',
					messageTemplate: '{{customerName}} pidió {{etapa}} ({{prioridad}})'
				},
				{ id: 'en2', type: 'pause_bot', mode: 'minutes', durationMinutes: 45 }
			]
		});

		const res = await runStateTransitionHooks({
			fromState,
			toState,
			variables: {},
			ctx: {
				businessId: 'biz-1',
				channel: 'whatsapp',
				customerPhone: '5491199999999',
				customerName: 'Sofía',
				sessionChatId: 'sess-1',
				isSandbox: true,
				now: new Date(),
				db: {} as any,
				chatService: { setSessionBotPaused, broadcast } as any
			},
			persistState: async (vars) => {
				order.push(`persist:${vars.etapa}:${vars.prioridad}`);
			}
		});

		expect(order).toEqual(['persist:presupuesto:alta']);
		expect(setSessionBotPaused).not.toHaveBeenCalled();
		expect(broadcast).not.toHaveBeenCalled();
		expect(res.variables).toEqual({ etapa: 'presupuesto', prioridad: 'alta' });
		expect(res.sandboxLogs).toEqual([
			'[onExit] Variables: {"etapa":"presupuesto"}',
			'[onExit] Reanudar bot',
			'[onEnter] Variables: {"prioridad":"alta"}',
			'[onEnter] Notificar (Presupuesto): Sofía pidió presupuesto (alta)',
			'[onEnter] Pausar bot (45 min)'
		]);
	});

	it('en producción dispara SSE, EventBus y pausa el bot al entrar', async () => {
		const setSessionBotPaused = vi.fn(async () => ({
			botPaused: true,
			botPausedAt: null,
			botPausedUntil: null
		}));
		const broadcast = vi.fn();
		const emit = vi.fn(async () => {});
		const updateWhere = vi.fn(async () => {});
		const fakeDb = {
			update: vi.fn(() => ({
				set: vi.fn(() => ({
					where: updateWhere
				}))
			}))
		} as any;

		const toState = makeState({
			id: 'quote_state',
			name: 'Presupuesto',
			onEnter: [
				{
					id: 'n1',
					type: 'notify',
					topicId: 'quote',
					messageTemplate: 'Nuevo presupuesto de {{customerName}}'
				},
				{ id: 'p1', type: 'pause_bot', mode: 'end_of_day' }
			]
		});

		await runStateTransitionHooks({
			fromState: null,
			toState,
			variables: {},
			ctx: {
				businessId: 'biz-1',
				channel: 'whatsapp',
				customerPhone: '5491199999999',
				customerName: 'Lucas',
				sessionChatId: 'sess-1',
				isSandbox: false,
				now: new Date(),
				db: fakeDb,
				chatService: { setSessionBotPaused, broadcast } as any,
				eventBus: { emit } as any
			},
			persistState: async () => {}
		});

		expect(broadcast).toHaveBeenCalledWith(
			'biz-1',
			expect.objectContaining({
				type: 'whatsapp:custom_notification',
				topicId: 'quote',
				topicName: 'Presupuesto',
				message: 'Nuevo presupuesto de Lucas'
			})
		);
		expect(emit).toHaveBeenCalledWith(
			'messaging.custom_notification',
			expect.objectContaining({
				businessId: 'biz-1',
				topicId: 'quote',
				message: 'Nuevo presupuesto de Lucas'
			})
		);
		expect(setSessionBotPaused).toHaveBeenCalledWith('biz-1', '5491199999999', true, 'whatsapp', {
			mode: 'end_of_day',
			durationMinutes: undefined
		});
	});

	it('ejecuta onMessage interpolando {{mensaje}} y {{nombreCliente}} en Sandbox', async () => {
		const st = makeState({
			id: 'atencion_humana',
			name: 'Atención humana',
			onMessage: [
				{
					id: 'msg1',
					type: 'notify',
					topicId: 'human-attention',
					messageTemplate: '{{nombreCliente}} escribió: {{mensaje}}'
				}
			]
		});

		const res = await runStateOnMessageHooks({
			state: st,
			variables: {},
			messageText: 'Hola, siguen ahí?',
			ctx: {
				businessId: 'biz-1',
				businessSettings: {
					notificationTopics: [
						{
							id: 'human-attention',
							name: 'Atención humana',
							color: 'rose',
							priority: 'high',
							enabled: true
						}
					]
				},
				channel: 'whatsapp',
				customerPhone: '5491112345678',
				customerName: 'Sofía',
				sessionChatId: null,
				isSandbox: true,
				now: new Date(),
				db: {} as any,
				chatService: {} as any
			}
		});

		expect(res.sandboxLogs).toEqual([
			'[onMessage] Notificar (Atención humana): Sofía escribió: Hola, siguen ahí?'
		]);
		expect(res.executedActions).toEqual(['Notificar (Atención humana)']);
	});

	it('aborta persistState si commit_draft falla y reporta executedActions en transitionActions', async () => {
		const persistState = vi.fn(async () => {});
		const fromState = makeState({ id: 'review', name: 'Revisión' });
		const toState = makeState({ id: 'done', name: 'Confirmado' });

		await expect(
			runStateTransitionHooks({
				fromState,
				toState,
				transitionActions: [{ id: 't1', type: 'commit_draft' }],
				variables: {},
				ctx: {
					businessId: 'biz-1',
					channel: 'whatsapp',
					customerPhone: '5491112345678',
					sessionChatId: null,
					isSandbox: false,
					now: new Date(),
					db: {} as any,
					chatService: {} as any
				},
				persistState
			})
		).rejects.toThrow(/borradores\/pedidos/i);

		expect(persistState).not.toHaveBeenCalled();

		const sandboxRes = await runStateTransitionHooks({
			fromState,
			toState,
			transitionActions: [
				{ id: 't1', type: 'commit_draft' },
				{ id: 't2', type: 'resume_bot' },
				{ id: 't3', type: 'reset_flow' }
			],
			variables: {},
			ctx: {
				businessId: 'biz-1',
				channel: 'whatsapp',
				customerPhone: '5491112345678',
				sessionChatId: null,
				isSandbox: true,
				now: new Date(),
				db: {} as any,
				chatService: {} as any
			},
			persistState
		});

		expect(persistState).toHaveBeenCalledTimes(1);
		expect(sandboxRes.executedActions).toEqual([
			'Crear pedido desde borrador',
			'Reanudar bot',
			'Reiniciar flujo'
		]);
		expect(sandboxRes.sandboxLogs).toEqual([
			'[transition] Crear pedido desde borrador (confirmado)',
			'[transition] Reanudar bot',
			'[transition] Reiniciar flujo (volver al inicio)'
		]);
	});

	it('ejecuta log_event interpolando variables en sandbox y en vivo', async () => {
		const fromState = makeState({ id: 'lead', name: 'Lead' });
		const toState = makeState({ id: 'qualified', name: 'Calificado' });
		const recordChatEvent = vi.fn(async (input: any) => ({ id: 'ev-1', ...input }));

		const sandboxRes = await runStateTransitionHooks({
			fromState,
			toState,
			transitionActions: [
				{
					id: 'ev_act',
					type: 'log_event',
					eventKey: 'lead_calificado',
					title: 'Lead caliente: {{nombreCliente}}',
					description: 'Presupuesto {{presupuesto}}',
					color: 'emerald'
				}
			],
			variables: { presupuesto: '50000' },
			ctx: {
				businessId: 'biz-1',
				channel: 'whatsapp',
				customerPhone: '5491199999999',
				customerName: 'Ana',
				sessionChatId: null,
				isSandbox: true,
				now: new Date('2026-12-27T12:00:00Z'),
				db: {} as any,
				chatService: { recordChatEvent } as any
			},
			persistState: async () => {}
		});

		expect(sandboxRes.sandboxLogs).toEqual([
			'[transition] Evento (Lead caliente: Ana): Presupuesto 50000'
		]);
		expect(recordChatEvent).not.toHaveBeenCalled();

		await runStateTransitionHooks({
			fromState,
			toState,
			transitionActions: [
				{
					id: 'ev_act',
					type: 'log_event',
					eventKey: 'lead_calificado',
					title: 'Lead caliente: {{nombreCliente}}',
					description: 'Presupuesto {{presupuesto}}',
					color: 'emerald'
				}
			],
			variables: { presupuesto: '50000' },
			ctx: {
				businessId: 'biz-1',
				channel: 'whatsapp',
				customerPhone: '5491199999999',
				customerName: 'Ana',
				triggerMessageId: 'msg-42',
				flowId: 'flow-1',
				flowName: 'Ventas',
				sessionChatId: 'sess-1',
				isSandbox: false,
				now: new Date('2026-12-27T12:00:00Z'),
				db: {} as any,
				chatService: { recordChatEvent } as any
			},
			persistState: async () => {}
		});

		expect(recordChatEvent).toHaveBeenCalledWith(
			expect.objectContaining({
				businessId: 'biz-1',
				sessionId: 'sess-1',
				type: 'custom_event',
				messageId: 'msg-42',
				flowId: 'flow-1',
				flowName: 'Ventas',
				title: 'Lead caliente: Ana',
				summary: 'Presupuesto 50000',
				payload: expect.objectContaining({
					eventKey: 'lead_calificado',
					color: 'emerald'
				})
			})
		);
	});

	it('commit_draft respeta orderStatus unconfirmed, paidAmountVar y fulfillmentType preorder', async () => {
		const createOrder = vi.fn(async (input: any) => ({
			id: 'ord-1',
			orderNumber: 'ORD-100',
			status: input.status,
			totalAmount: 20000,
			paidAmount: input.paidAmount ?? 0
		}));
		const broadcast = vi.fn();
		const recordChatEvent = vi.fn(async (input: any) => ({ id: 'ev-ord', ...input }));
		const updateChain = {
			set: vi.fn().mockReturnThis(),
			where: vi.fn().mockResolvedValue(undefined)
		};
		const fakeDb: any = {
			update: vi.fn(() => updateChain),
			query: {
				businesses: {
					findFirst: vi.fn(async () => ({ settings: { currencySymbol: '$' } }))
				},
				orders: {
					findFirst: vi.fn(async () => ({
						id: 'ord-1',
						orderNumber: 'ORD-100',
						status: 'unconfirmed',
						totalAmount: 20000,
						paidAmount: 7500.5
					}))
				},
				orderItems: {
					findMany: vi.fn(async () => [])
				}
			}
		};
		const fakeDraftService: any = {
			getOrCreateActiveDraft: vi.fn(async () => ({
				draft: {
					id: 'draft-1',
					payload: {
						entries: [
							{
								entityType: 'order',
								data: {
									customerName: 'Juan',
									lines: [
										{
											salesProductId: 'prod-1',
											productName: 'Torta',
											quantity: 1,
											unitPrice: 20000,
											fulfillmentType: 'immediate'
										}
									]
								}
							}
						]
					}
				}
			}))
		};
		const persistState = vi.fn(async () => {});

		const res = await runStateTransitionHooks({
			fromState: makeState({ id: 'checkout', name: 'Checkout' }),
			toState: makeState({ id: 'pending_review', name: 'Revisión' }),
			transitionActions: [
				{
					id: 'c1',
					type: 'commit_draft',
					orderStatus: 'unconfirmed',
					paidAmountVar: 'monto_sena'
				}
			],
			variables: { monto_sena: '$ 7500,50' },
			ctx: {
				businessId: 'biz-1',
				channel: 'whatsapp',
				customerPhone: '5491199999999',
				customerName: 'Juan',
				triggerMessageId: 'msg-99',
				sessionChatId: 'sess-1',
				isSandbox: false,
				now: new Date('2026-12-27T12:00:00Z'),
				db: fakeDb,
				chatService: { broadcast, recordChatEvent } as any,
				draftService: fakeDraftService,
				orderService: { createOrder } as any
			},
			persistState
		});

		expect(createOrder).toHaveBeenCalledWith(
			expect.objectContaining({
				status: 'unconfirmed',
				paidAmount: 7500.5,
				lines: [
					expect.objectContaining({
						salesProductId: 'prod-1',
						fulfillmentType: 'preorder'
					})
				]
			})
		);
		expect(broadcast).toHaveBeenCalledWith(
			'biz-1',
			expect.objectContaining({
				type: 'whatsapp:unconfirmed_order_created',
				order: expect.objectContaining({ id: 'ord-1', status: 'unconfirmed' })
			})
		);
		expect(recordChatEvent).toHaveBeenCalledWith(
			expect.objectContaining({
				type: 'order_created',
				messageId: 'msg-99',
				payload: expect.objectContaining({
					orderId: 'ord-1',
					orderNumber: 'ORD-100',
					orderStatus: 'unconfirmed',
					totalAmount: 20000,
					paidAmount: 7500.5
				})
			})
		);
		expect(res.variables.order_id).toBe('ord-1');
		expect(res.variables.order_number).toBe('ORD-100');
		expect(res.variables.order_total).toBe('20000');
		expect(res.variables.order_status).toBe('unconfirmed');
		expect(res.orderCreated).toMatchObject({
			orderId: 'ord-1',
			orderNumber: 'ORD-100',
			status: 'unconfirmed',
			alreadyBroadcasted: true
		});
	});
});
