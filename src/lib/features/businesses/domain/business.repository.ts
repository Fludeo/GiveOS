import type {
	Business,
	CreateBusinessForUserInput,
	UpdateBusinessInput,
	UserBusinessMembership
} from './business.entity';

export interface IBusinessRepository {
	findBusinessesByUserId(userId: string): Promise<UserBusinessMembership[]>;
	findById(businessId: string): Promise<Business | null>;
	findByIdForUser(businessId: string, userId: string): Promise<UserBusinessMembership | null>;
	findBySlug(slug: string): Promise<Business | null>;
	createForUser(input: CreateBusinessForUserInput): Promise<UserBusinessMembership>;
	update(businessId: string, input: UpdateBusinessInput): Promise<Business | null>;
}
