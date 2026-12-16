import type { AgentFlow, AgentFlowState, ChatAgentFlowState } from './agent-flow.entity';
import type { MessagingChannelId } from '#lib/features/messaging/domain/chat.entity';

export interface CreateAgentFlowRecord {
	businessId: string;
	name: string;
	description: string | null;
	isDefault: boolean;
	isActive: boolean;
	initialStateId: string;
	states: AgentFlowState[];
	publishedInitialStateId: string;
	publishedStates: AgentFlowState[];
	publishedAt: Date;
}

export interface UpdateAgentFlowRecord {
	name?: string;
	description?: string | null;
	isDefault?: boolean;
	isActive?: boolean;
	initialStateId?: string;
	states?: AgentFlowState[];
	publishedInitialStateId?: string;
	publishedStates?: AgentFlowState[];
	publishedAt?: Date;
	updatedAt: Date;
}

export interface ChatSessionFlowRow {
	id: string;
	customerPhone: string;
	channel: string;
	agentFlowState: ChatAgentFlowState | null;
}

export interface IAgentFlowRepository {
	listByBusiness(businessId: string): Promise<AgentFlow[]>;
	findById(businessId: string, id: string): Promise<AgentFlow | null>;
	clearDefaultForBusiness(businessId: string): Promise<void>;
	create(record: CreateAgentFlowRecord): Promise<AgentFlow>;
	update(businessId: string, id: string, data: UpdateAgentFlowRecord): Promise<AgentFlow | null>;
	delete(businessId: string, id: string): Promise<boolean>;
	findSessionFlowState(
		businessId: string,
		channel: MessagingChannelId,
		customerPhone: string
	): Promise<{ chatSessionId: string; state: ChatAgentFlowState | null } | null>;
	listSessionFlowStatesByBusiness(businessId: string): Promise<ChatSessionFlowRow[]>;
	saveSessionFlowState(
		businessId: string,
		channel: MessagingChannelId,
		customerPhone: string,
		nextState: ChatAgentFlowState | null
	): Promise<void>;
}
