import type {
	Customer,
	CustomerStats,
	UpdateCustomerInput
} from './customer.entity';

export interface ICustomerRepository {
	findByBusiness(businessId: string): Promise<Customer[]>;
	findById(id: string, businessId: string): Promise<Customer | null>;
	findByCode(code: string, businessId: string): Promise<Customer | null>;
	findByNormalizedPhone(phoneNormalized: string, businessId: string): Promise<Customer | null>;
	searchByBusiness(businessId: string, query: string, limit?: number): Promise<Customer[]>;
	create(input: {
		businessId: string;
		code: string;
		name: string;
		phone: string;
		phoneNormalized: string;
		email?: string | null;
		notes?: string | null;
		userId?: string | null;
		metadata?: Record<string, unknown>;
	}): Promise<Customer>;
	update(
		id: string,
		businessId: string,
		input: UpdateCustomerInput & { phoneNormalized?: string }
	): Promise<Customer | null>;
	delete(id: string, businessId: string): Promise<boolean>;
	getStatsByBusiness(businessId: string): Promise<Map<string, CustomerStats>>;
}
