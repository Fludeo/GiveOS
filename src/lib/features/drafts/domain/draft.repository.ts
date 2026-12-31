import type { Draft, DraftPayload, DraftScope, DraftStatus } from './draft.entity';

export interface CreateDraftInput {
	businessId: string;
	sessionId?: string | null;
	scope?: DraftScope;
	title?: string;
	payload?: DraftPayload;
}

export interface UpdateDraftInput {
	scope?: DraftScope;
	title?: string;
	status?: DraftStatus;
	payload?: DraftPayload;
}

export interface IDraftRepository {
	findById(id: string, businessId: string): Promise<Draft | null>;
	findActiveByBusiness(
		businessId: string,
		sessionId?: string | null,
		scope?: DraftScope
	): Promise<Draft | null>;
	findActiveListByBusiness(businessId: string, sessionId?: string | null): Promise<Draft[]>;
	findAllByBusiness(businessId: string, status?: DraftStatus): Promise<Draft[]>;
	create(input: CreateDraftInput): Promise<Draft>;
	update(id: string, businessId: string, input: UpdateDraftInput): Promise<Draft | null>;
	delete(id: string, businessId: string): Promise<boolean>;
}
