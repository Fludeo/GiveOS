import type { AgentFlowTransition } from '#lib/features/ai/domain/agent-flow.entity';

export interface TransitionBlock
	extends Omit<AgentFlowTransition, 'id' | 'targetType' | 'position' | 'enabled' | 'groupId'> {
	id: string;
	enabled: boolean;
	sourceStateIds: string[];
	targetType: 'state' | 'flow' | null;
	position: { x: number; y: number };
}

export interface SelectedWire {
	edgeId: string;
	kind: 'in' | 'out';
	blockId: string;
	sourceStateId?: string;
}
