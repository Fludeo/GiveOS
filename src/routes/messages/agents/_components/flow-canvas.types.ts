export interface TransitionBlock {
	id: string;
	when: string;
	enabled: boolean;
	mode?: 'ai' | 'deterministic' | 'manual';
	matchType?: 'exact' | 'contains' | 'regex';
	patterns?: string[];
	buttonLabel?: string;
	autoRespond?: boolean;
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
