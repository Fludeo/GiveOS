import { describe, expect, it } from 'vitest';
import type { AgentFlow, AgentFlowState, ChatAgentFlowState } from '../domain/agent-flow.entity';
import type {
	ChatSessionFlowRow,
	CreateAgentFlowRecord,
	IAgentFlowRepository,
	UpdateAgentFlowRecord
} from '../domain/agent-flow.repository';
import { AgentFlowService } from './agent-flow.service';

function makeState(id: string, name: string): AgentFlowState {
	return {
		id,
		name,
		objective: `Objetivo para ${name}`,
		enabled: true,
		catalogMode: 'all',
		allowedProductIds: [],
		allowedTools: [],
		transitions: []
	};
}

function createInMemoryAgentFlowRepo(initial: {
	flows?: AgentFlow[];
	sessions?: ChatSessionFlowRow[];
} = {}): IAgentFlowRepository {
	const flows = new Map<string, AgentFlow>((initial.flows ?? []).map((f) => [f.id, { ...f }]));
	const sessions: ChatSessionFlowRow[] = [...(initial.sessions ?? [])];
	let seq = 1;

	return {
		async listByBusiness(businessId) {
			return [...flows.values()].filter((f) => f.businessId === businessId);
		},
		async findById(businessId, id) {
			const f = flows.get(id);
			return f && f.businessId === businessId ? { ...f } : null;
		},
		async clearDefaultForBusiness(businessId) {
			for (const [id, f] of flows.entries()) {
				if (f.businessId === businessId && f.isDefault) {
					flows.set(id, { ...f, isDefault: false });
				}
			}
		},
		async create(record: CreateAgentFlowRecord) {
			const now = new Date();
			const created: AgentFlow = {
				id: `flow-${seq++}`,
				businessId: record.businessId,
				name: record.name,
				description: record.description,
				isDefault: record.isDefault,
				isActive: record.isActive,
				initialStateId: record.initialStateId,
				states: structuredClone(record.states),
				publishedInitialStateId: record.publishedInitialStateId,
				publishedStates: structuredClone(record.publishedStates),
				publishedAt: record.publishedAt,
				createdAt: now,
				updatedAt: now
			};
			flows.set(created.id, created);
			return { ...created };
		},
		async update(businessId, id, data: UpdateAgentFlowRecord) {
			const existing = flows.get(id);
			if (!existing || existing.businessId !== businessId) return null;
			const updated: AgentFlow = {
				...existing,
				...data,
				states: data.states ? structuredClone(data.states) : existing.states,
				publishedStates: data.publishedStates
					? structuredClone(data.publishedStates)
					: existing.publishedStates
			};
			flows.set(id, updated);
			return { ...updated };
		},
		async delete(businessId, id) {
			const existing = flows.get(id);
			if (!existing || existing.businessId !== businessId) return false;
			flows.delete(id);
			return true;
		},
		async findSessionFlowState(businessId, channel, customerPhone) {
			const found = sessions.find(
				(s) => s.channel === channel && s.customerPhone === customerPhone
			);
			void businessId;
			return found ? { chatSessionId: found.id, state: found.agentFlowState } : null;
		},
		async listSessionFlowStatesByBusiness() {
			return [...sessions];
		},
		async saveSessionFlowState(_businessId, channel, customerPhone, nextState: ChatAgentFlowState | null) {
			const found = sessions.find(
				(s) => s.channel === channel && s.customerPhone === customerPhone
			);
			if (found) {
				found.agentFlowState = nextState;
			} else {
				sessions.push({
					id: `sess-${seq++}`,
					customerPhone,
					channel,
					agentFlowState: nextState
				});
			}
		}
	};
}

describe('AgentFlowService (decoupled via IAgentFlowRepository)', () => {
	it('sets the first flow of a business as default and initializes publishedStates', async () => {
		const repo = createInMemoryAgentFlowRepo();
		const service = new AgentFlowService(repo);
		const s1 = makeState('welcome', 'Bienvenida');

		const created = await service.createFlow({
			businessId: 'biz-1',
			name: '  Flujo Ventas  ',
			initialStateId: 'welcome',
			states: [s1]
		});

		expect(created.name).toBe('Flujo Ventas');
		expect(created.isDefault).toBe(true);
		expect(created.publishedInitialStateId).toBe('welcome');
		expect(created.publishedStates).toHaveLength(1);
	});

	it('freezes previous states into publishedStates on draft update and restores them on discardDraft', async () => {
		const legacyFlow: AgentFlow = {
			id: 'flow-legacy',
			businessId: 'biz-1',
			name: 'Legacy',
			description: null,
			isDefault: true,
			isActive: true,
			initialStateId: 's1',
			states: [makeState('s1', 'Estado Producción')],
			publishedInitialStateId: null,
			publishedStates: null,
			publishedAt: null,
			createdAt: new Date('2026-01-01T00:00:00Z'),
			updatedAt: new Date('2026-01-01T00:00:00Z')
		};
		const repo = createInMemoryAgentFlowRepo({ flows: [legacyFlow] });
		const service = new AgentFlowService(repo);

		const drafted = await service.updateFlow('biz-1', 'flow-legacy', {
			initialStateId: 's2',
			states: [makeState('s2', 'Estado Borrador')]
		});

		expect(drafted?.states[0].id).toBe('s2');
		expect(drafted?.publishedStates?.[0].id).toBe('s1');
		expect(drafted?.publishedInitialStateId).toBe('s1');

		const restored = await service.discardDraft('biz-1', 'flow-legacy');
		expect(restored?.initialStateId).toBe('s1');
		expect(restored?.states[0].id).toBe('s1');
	});

	it('resolves active session state name from publishedStates when removed from draft states', async () => {
		const flow: AgentFlow = {
			id: 'flow-1',
			businessId: 'biz-1',
			name: 'Ventas',
			description: null,
			isDefault: true,
			isActive: true,
			initialStateId: 'new-draft-state',
			states: [makeState('new-draft-state', 'Borrador Nuevo')],
			publishedInitialStateId: 'prod-state',
			publishedStates: [makeState('prod-state', 'Confirmación de Pago')],
			publishedAt: new Date(),
			createdAt: new Date(),
			updatedAt: new Date()
		};
		const repo = createInMemoryAgentFlowRepo({
			flows: [flow],
			sessions: [
				{
					id: 'sess-1',
					customerPhone: '5491100001111',
					channel: 'whatsapp',
					agentFlowState: {
						activeFlowId: 'flow-1',
						currentStateId: 'prod-state',
						variables: {},
						updatedAt: '2026-05-01T12:00:00Z'
					}
				}
			]
		});
		const service = new AgentFlowService(repo);

		const states = await service.listSessionFlowStates('biz-1');

		expect(states).toEqual([
			{
				phone: '5491100001111',
				channel: 'whatsapp',
				flowId: 'flow-1',
				flowName: 'Ventas',
				stateId: 'prod-state',
				stateName: 'Confirmación de Pago',
				updatedAt: '2026-05-01T12:00:00Z'
			}
		]);
	});
});
