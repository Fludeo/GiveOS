import type {
	AgentFlowManualInputField,
	AgentFlowTransitionMatchType,
	StateLifecycleAction
} from '#lib/features/ai/domain/agent-flow.entity';

export interface TransitionBlock {
	id: string;
	when: string;
	enabled: boolean;
	mode?: 'ai' | 'deterministic' | 'manual';
	matchType?: AgentFlowTransitionMatchType;
	patterns?: string[];
	buttonLabel?: string;
	autoRespond?: boolean;
	replyMessage?: string;
	inputFields?: AgentFlowManualInputField[];
	actions?: StateLifecycleAction[];
	sourceStateIds: string[];
	targetType: 'state' | 'flow' | null;
	targetId: string;
	position: { x: number; y: number };
}

export interface SelectedWire {
	edgeId: string;
	kind: 'in' | 'out';
	blockId: string;
	sourceStateId?: string;
}
