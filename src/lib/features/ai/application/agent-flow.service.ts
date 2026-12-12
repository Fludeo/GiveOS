import { and, asc, desc, eq } from 'drizzle-orm';
import { getDb } from '#lib/server/db/index';
import { agentFlows, chatSessions } from '#lib/server/db/schema';
import {
	createDefaultSalesFlowTemplate,
	type AgentFlow,
	type AgentFlowState,
	type ChatAgentFlowState
} from '../domain/agent-flow.entity';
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
	async listFlows(businessId: string): Promise<AgentFlow[]> {
		const db = getDb();
		const rows = await db
			.select()
			.from(agentFlows)
			.where(eq(agentFlows.businessId, businessId))
			.orderBy(desc(agentFlows.isDefault), asc(agentFlows.createdAt));
		return rows as AgentFlow[];
	}

	async getFlowById(businessId: string, id: string): Promise<AgentFlow | null> {
		const db = getDb();
		const [row] = await db
			.select()
			.from(agentFlows)
			.where(and(eq(agentFlows.id, id), eq(agentFlows.businessId, businessId)))
			.limit(1);
		return (row as AgentFlow | undefined) ?? null;
	}

	async createFlow(input: CreateAgentFlowInput): Promise<AgentFlow> {
		const db = getDb();
		const existing = await this.listFlows(input.businessId);
		const shouldBeDefault = Boolean(input.isDefault) || existing.length === 0;

		if (shouldBeDefault) {
			await db
				.update(agentFlows)
				.set({ isDefault: false, updatedAt: new Date() })
				.where(eq(agentFlows.businessId, input.businessId));
		}

		const [created] = await db
			.insert(agentFlows)
			.values({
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
			})
			.returning();

		return created as AgentFlow;
	}

	async createFromDefaultTemplate(businessId: string): Promise<AgentFlow> {
		const tpl = createDefaultSalesFlowTemplate();
		return this.createFlow({
			businessId,
			name: tpl.name,
			description: tpl.description,
			isDefault: true,
			isActive: true,
			initialStateId: tpl.initialStateId,
			states: tpl.states
		});
	}

	async updateFlow(
		businessId: string,
		id: string,
		input: UpdateAgentFlowInput
	): Promise<AgentFlow | null> {
		const db = getDb();
		const existing = await this.getFlowById(businessId, id);
		if (!existing) return null;

		if (input.isDefault === true) {
			await db
				.update(agentFlows)
				.set({ isDefault: false, updatedAt: new Date() })
				.where(eq(agentFlows.businessId, businessId));
		}

		const updateData: Partial<typeof agentFlows.$inferInsert> = {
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

		const [updated] = await db
			.update(agentFlows)
			.set(updateData)
			.where(and(eq(agentFlows.id, id), eq(agentFlows.businessId, businessId)))
			.returning();

		return (updated as AgentFlow | undefined) ?? null;
	}

	async publishFlow(
		businessId: string,
		id: string,
		input?: UpdateAgentFlowInput
	): Promise<AgentFlow | null> {
		const existing = await this.getFlowById(businessId, id);
		if (!existing) return null;

		const db = getDb();
		if (input?.isDefault === true) {
			await db
				.update(agentFlows)
				.set({ isDefault: false, updatedAt: new Date() })
				.where(eq(agentFlows.businessId, businessId));
		}

		const nextStates = input?.states ?? existing.states;
		const nextInitialStateId = input?.initialStateId ?? existing.initialStateId;
		const now = new Date();

		const updateData: Partial<typeof agentFlows.$inferInsert> = {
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

		const [published] = await db
			.update(agentFlows)
			.set(updateData)
			.where(and(eq(agentFlows.id, id), eq(agentFlows.businessId, businessId)))
			.returning();

		return (published as AgentFlow | undefined) ?? null;
	}

	async discardDraft(businessId: string, id: string): Promise<AgentFlow | null> {
		const existing = await this.getFlowById(businessId, id);
		if (!existing || !existing.publishedStates || existing.publishedStates.length === 0) {
			return existing;
		}

		const db = getDb();
		const [restored] = await db
			.update(agentFlows)
			.set({
				initialStateId: existing.publishedInitialStateId || existing.initialStateId,
				states: existing.publishedStates,
				updatedAt: new Date()
			})
			.where(and(eq(agentFlows.id, id), eq(agentFlows.businessId, businessId)))
			.returning();

		return (restored as AgentFlow | undefined) ?? null;
	}

	async deleteFlow(businessId: string, id: string): Promise<boolean> {
		const db = getDb();
		const deleted = await db
			.delete(agentFlows)
			.where(and(eq(agentFlows.id, id), eq(agentFlows.businessId, businessId)))
			.returning();
		return deleted.length > 0;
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
		const db = getDb();
		const [session] = await db
			.select({
				id: chatSessions.id,
				agentFlowState: chatSessions.agentFlowState
			})
			.from(chatSessions)
			.where(
				and(
					eq(chatSessions.businessId, businessId),
					eq(chatSessions.customerPhone, customerPhone),
					eq(chatSessions.channel, channel)
				)
			)
			.limit(1);

		if (!session) return null;
		return {
			chatSessionId: session.id,
			state: session.agentFlowState ?? null
		};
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
		}>
	> {
		const db = getDb();
		const [sessions, flows] = await Promise.all([
			db
				.select({
					customerPhone: chatSessions.customerPhone,
					channel: chatSessions.channel,
					agentFlowState: chatSessions.agentFlowState
				})
				.from(chatSessions)
				.where(eq(chatSessions.businessId, businessId)),
			this.listFlows(businessId)
		]);

		const flowById = new Map(flows.map((f) => [f.id, f]));
		const results: Array<{
			phone: string;
			channel: MessagingChannelId;
			flowId: string;
			flowName: string;
			stateId: string;
			stateName: string;
			updatedAt?: string;
		}> = [];

		for (const s of sessions) {
			const st = s.agentFlowState;
			if (!st?.activeFlowId || !st?.currentStateId) continue;
			const flow = flowById.get(st.activeFlowId);
			if (!flow) continue;
			const state =
				flow.states.find((x) => x.id === st.currentStateId) ??
				flow.publishedSnapshot?.states.find((x) => x.id === st.currentStateId);
			if (!state) continue;
			results.push({
				phone: s.customerPhone,
				channel: s.channel as MessagingChannelId,
				flowId: flow.id,
				flowName: flow.name,
				stateId: state.id,
				stateName: state.name,
				updatedAt: st.updatedAt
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
		const db = getDb();
		await db
			.update(chatSessions)
			.set({
				agentFlowState: nextState,
				updatedAt: new Date()
			})
			.where(
				and(
					eq(chatSessions.businessId, businessId),
					eq(chatSessions.customerPhone, customerPhone),
					eq(chatSessions.channel, channel)
				)
			);
	}
}
