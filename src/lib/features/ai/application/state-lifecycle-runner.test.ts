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
			'Confirmar borrador',
			'Reanudar bot',
			'Reiniciar flujo'
		]);
		expect(sandboxRes.sandboxLogs).toEqual([
			'[transition] Confirmar borrador de pedido',
			'[transition] Reanudar bot',
			'[transition] Reiniciar flujo (volver al inicio)'
		]);
	});
});
