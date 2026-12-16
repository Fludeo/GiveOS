export interface TransitionBlock {
	id: string;
	when: string;
	enabled: boolean;
	mode?: 'ai' | 'deterministic';
	matchType?: 'exact' | 'contains' | 'regex';
	patterns?: string[];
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
