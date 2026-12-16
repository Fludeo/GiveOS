import { and, asc, desc, eq } from 'drizzle-orm';
import { getDb, type AppDb } from '#lib/server/db/index';
import { agentFlows, chatSessions } from '#lib/server/db/schema';
import type { AgentFlow, ChatAgentFlowState } from '../domain/agent-flow.entity';
import type {
	ChatSessionFlowRow,
	CreateAgentFlowRecord,
	IAgentFlowRepository,
	UpdateAgentFlowRecord
} from '../domain/agent-flow.repository';
import type { MessagingChannelId } from '#lib/features/messaging/domain/chat.entity';

export class DrizzleAgentFlowRepository implements IAgentFlowRepository {
	constructor(private readonly dbProvider: () => AppDb = getDb) {}

	private get db(): AppDb {
		return this.dbProvider();
	}

	async listByBusiness(businessId: string): Promise<AgentFlow[]> {
		const rows = await this.db
			.select()
			.from(agentFlows)
			.where(eq(agentFlows.businessId, businessId))
			.orderBy(desc(agentFlows.isDefault), asc(agentFlows.createdAt));
		return rows as AgentFlow[];
	}

	async findById(businessId: string, id: string): Promise<AgentFlow | null> {
		const [row] = await this.db
			.select()
			.from(agentFlows)
			.where(and(eq(agentFlows.id, id), eq(agentFlows.businessId, businessId)))
			.limit(1);
		return (row as AgentFlow | undefined) ?? null;
	}

	async clearDefaultForBusiness(businessId: string): Promise<void> {
		await this.db
			.update(agentFlows)
			.set({ isDefault: false, updatedAt: new Date() })
			.where(eq(agentFlows.businessId, businessId));
	}

	async create(record: CreateAgentFlowRecord): Promise<AgentFlow> {
		const [created] = await this.db.insert(agentFlows).values(record).returning();
		return created as AgentFlow;
	}

	async update(
		businessId: string,
		id: string,
		data: UpdateAgentFlowRecord
	): Promise<AgentFlow | null> {
		const [updated] = await this.db
			.update(agentFlows)
			.set(data)
			.where(and(eq(agentFlows.id, id), eq(agentFlows.businessId, businessId)))
			.returning();
		return (updated as AgentFlow | undefined) ?? null;
	}

	async delete(businessId: string, id: string): Promise<boolean> {
		const deleted = await this.db
			.delete(agentFlows)
			.where(and(eq(agentFlows.id, id), eq(agentFlows.businessId, businessId)))
			.returning();
		return deleted.length > 0;
	}

	async findSessionFlowState(
		businessId: string,
		channel: MessagingChannelId,
		customerPhone: string
	): Promise<{ chatSessionId: string; state: ChatAgentFlowState | null } | null> {
		const [session] = await this.db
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

	async listSessionFlowStatesByBusiness(businessId: string): Promise<ChatSessionFlowRow[]> {
		const rows = await this.db
			.select({
				id: chatSessions.id,
				customerPhone: chatSessions.customerPhone,
				channel: chatSessions.channel,
				agentFlowState: chatSessions.agentFlowState
			})
			.from(chatSessions)
			.where(eq(chatSessions.businessId, businessId));

		return rows.map((r) => ({
			id: r.id,
			customerPhone: r.customerPhone,
			channel: r.channel,
			agentFlowState: r.agentFlowState ?? null
		}));
	}

	async saveSessionFlowState(
		businessId: string,
		channel: MessagingChannelId,
		customerPhone: string,
		nextState: ChatAgentFlowState | null
	): Promise<void> {
		await this.db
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
