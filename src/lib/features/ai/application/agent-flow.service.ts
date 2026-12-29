import {
	getPublishedFlowView,
	resolveManualTransitionsForState,
	type AgentFlow,
	type AgentFlowState,
	type ChatAgentFlowState
} from '../domain/agent-flow.entity';
import type {
	IAgentFlowRepository,
	UpdateAgentFlowRecord
} from '../domain/agent-flow.repository';
import { DrizzleAgentFlowRepository } from '../infrastructure/drizzle-agent-flow.repository';
import type { MessagingChannelId } from '#lib/features/messaging/domain/chat.entity';

export interface CreateAgentFlowInput {
	businessId: string;
	name: string;
	description?: string | null;
	isDefault?: boolean;
	isActive?: boolean;
	initialStateId: string;
	states: AgentFlowState[];
}

export interface UpdateAgentFlowInput {
	name?: string;
	description?: string | null;
	isDefault?: boolean;
	isActive?: boolean;
	initialStateId?: string;
	states?: AgentFlowState[];
}

export class AgentFlowService {
	constructor(
		private readonly repo: IAgentFlowRepository = new DrizzleAgentFlowRepository(),
		private readonly assertCanCreateFlow?: (
			businessId: string,
			currentCount: number
		) => Promise<void>
	) {}

	async listFlows(businessId: string): Promise<AgentFlow[]> {
		return this.repo.listByBusiness(businessId);
	}

	async getFlowById(businessId: string, id: string): Promise<AgentFlow | null> {
		return this.repo.findById(businessId, id);
	}

	async createFlow(input: CreateAgentFlowInput): Promise<AgentFlow> {
		const existing = await this.listFlows(input.businessId);
		if (this.assertCanCreateFlow) {
			await this.assertCanCreateFlow(input.businessId, existing.length);
		}
		const shouldBeDefault = Boolean(input.isDefault) || existing.length === 0;

		if (shouldBeDefault) {
			await this.repo.clearDefaultForBusiness(input.businessId);
		}

		return this.repo.create({
			businessId: input.businessId,
			name: input.name.trim(),
			description: input.description?.trim() || null,
			isDefault: shouldBeDefault,
			isActive: input.isActive ?? true,
			initialStateId: input.initialStateId,
			states: input.states,
			publishedInitialStateId: input.initialStateId,
			publishedStates: input.states,
			publishedAt: new Date()
		});
	}

	async updateFlow(
		businessId: string,
		id: string,
		input: UpdateAgentFlowInput
	): Promise<AgentFlow | null> {
		const existing = await this.getFlowById(businessId, id);
		if (!existing) return null;

		if (input.isDefault === true) {
			await this.repo.clearDefaultForBusiness(businessId);
		}

		const updateData: UpdateAgentFlowRecord = {
			updatedAt: new Date()
		};
		// Si es un flujo existente que aún no tenía snapshot publicado, congelar la versión previa en producción antes de guardar el borrador
		if (!existing.publishedStates || existing.publishedStates.length === 0) {
			updateData.publishedInitialStateId = existing.initialStateId;
			updateData.publishedStates = existing.states;
			updateData.publishedAt = existing.updatedAt ?? new Date();
		}
		if (input.name !== undefined) updateData.name = input.name.trim();
		if (input.description !== undefined) updateData.description = input.description?.trim() || null;
		if (input.isDefault !== undefined) updateData.isDefault = input.isDefault;
		if (input.isActive !== undefined) updateData.isActive = input.isActive;
		if (input.initialStateId !== undefined) updateData.initialStateId = input.initialStateId;
		if (input.states !== undefined) updateData.states = input.states;

		return this.repo.update(businessId, id, updateData);
	}

	async publishFlow(
		businessId: string,
		id: string,
		input?: UpdateAgentFlowInput
	): Promise<AgentFlow | null> {
		const existing = await this.getFlowById(businessId, id);
		if (!existing) return null;

		if (input?.isDefault === true) {
			await this.repo.clearDefaultForBusiness(businessId);
		}

		const nextStates = input?.states ?? existing.states;
		const nextInitialStateId = input?.initialStateId ?? existing.initialStateId;
		const now = new Date();

		const updateData: UpdateAgentFlowRecord = {
			initialStateId: nextInitialStateId,
			states: nextStates,
			publishedInitialStateId: nextInitialStateId,
			publishedStates: nextStates,
			publishedAt: now,
			updatedAt: now
		};
		if (input?.name !== undefined) updateData.name = input.name.trim();
		if (input?.description !== undefined) updateData.description = input.description?.trim() || null;
		if (input?.isDefault !== undefined) updateData.isDefault = input.isDefault;
		if (input?.isActive !== undefined) updateData.isActive = input.isActive;

		return this.repo.update(businessId, id, updateData);
	}

	async discardDraft(businessId: string, id: string): Promise<AgentFlow | null> {
		const existing = await this.getFlowById(businessId, id);
		if (!existing || !existing.publishedStates || existing.publishedStates.length === 0) {
			return existing;
		}

		return this.repo.update(businessId, id, {
			initialStateId: existing.publishedInitialStateId || existing.initialStateId,
			states: existing.publishedStates,
			updatedAt: new Date()
		});
	}

	async deleteFlow(businessId: string, id: string): Promise<boolean> {
		return this.repo.delete(businessId, id);
	}

	async duplicateFlow(businessId: string, id: string): Promise<AgentFlow | null> {
		const source = await this.getFlowById(businessId, id);
		if (!source) return null;

		const existing = await this.listFlows(businessId);
		const existingNames = new Set(existing.map((f) => f.name.trim().toLowerCase()));

		let candidateName = `${source.name} (Copia)`;
		if (existingNames.has(candidateName.toLowerCase())) {
			let counter = 2;
			while (existingNames.has(`${source.name} (Copia ${counter})`.toLowerCase())) {
				counter++;
			}
			candidateName = `${source.name} (Copia ${counter})`;
		}

		return this.createFlow({
			businessId,
			name: candidateName,
			description: source.description,
			isDefault: false,
			isActive: source.isActive,
			initialStateId: source.initialStateId,
			states: structuredClone(source.states)
		});
	}

	async getSessionFlowState(
		businessId: string,
		channel: MessagingChannelId,
		customerPhone: string
	): Promise<{ chatSessionId: string; state: ChatAgentFlowState | null } | null> {
		return this.repo.findSessionFlowState(businessId, channel, customerPhone);
	}

	async listSessionFlowStates(businessId: string): Promise<
		Array<{
			phone: string;
			channel: MessagingChannelId;
			flowId: string;
			flowName: string;
			stateId: string;
			stateName: string;
			updatedAt?: string;
			manualTransitions?: ReturnType<typeof resolveManualTransitionsForState>;
			trace?: ChatAgentFlowState['trace'];
		}>
	> {
		const [sessions, flows] = await Promise.all([
			this.repo.listSessionFlowStatesByBusiness(businessId),
			this.listFlows(businessId)
		]);

		const flowById = new Map(flows.map((f) => [f.id, f]));
		const publishedFlows = flows.map((f) => getPublishedFlowView(f));
		const publishedFlowById = new Map(publishedFlows.map((f) => [f.id, f]));
		const results: Array<{
			phone: string;
			channel: MessagingChannelId;
			flowId: string;
			flowName: string;
			stateId: string;
			stateName: string;
			updatedAt?: string;
			manualTransitions?: ReturnType<typeof resolveManualTransitionsForState>;
			trace?: ChatAgentFlowState['trace'];
		}> = [];

		for (const s of sessions) {
			const st = s.agentFlowState;
			if (!st?.activeFlowId || !st?.currentStateId) continue;
			const flow = publishedFlowById.get(st.activeFlowId) ?? flowById.get(st.activeFlowId);
			if (!flow) continue;
			const state = flow.states.find((x) => x.id === st.currentStateId);
			if (!state) continue;
			const manualTransitions = resolveManualTransitionsForState(flow, state, publishedFlows);
			results.push({
				phone: s.customerPhone,
				channel: s.channel as MessagingChannelId,
				flowId: flow.id,
				flowName: flow.name,
				stateId: state.id,
				stateName: state.name,
				updatedAt: st.updatedAt,
				...(manualTransitions.length > 0 ? { manualTransitions } : {}),
				...(st.trace && st.trace.length > 0 ? { trace: st.trace } : {})
			});
		}

		return results;
	}

	async saveSessionFlowState(
		businessId: string,
		channel: MessagingChannelId,
		customerPhone: string,
		nextState: ChatAgentFlowState | null
	): Promise<void> {
		await this.repo.saveSessionFlowState(businessId, channel, customerPhone, nextState);
	}
}
