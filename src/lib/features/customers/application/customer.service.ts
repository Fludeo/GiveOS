import {
	generateNextCustomerCode,
	normalizeCustomerPhone,
	type CreateCustomerInput,
	type Customer,
	type CustomerWithStats,
	type UpdateCustomerInput
} from '../domain/customer.entity';
import type { ICustomerRepository } from '../domain/customer.repository';

export class CustomerService {
	constructor(private readonly customerRepo: ICustomerRepository) {}

	async listCustomers(businessId: string): Promise<Customer[]> {
		return this.customerRepo.findByBusiness(businessId);
	}

	async listCustomersWithStats(businessId: string): Promise<CustomerWithStats[]> {
		const [customers, statsMap] = await Promise.all([
			this.customerRepo.findByBusiness(businessId),
			this.customerRepo.getStatsByBusiness(businessId)
		]);

		return customers.map((customer) => {
			const stats = statsMap.get(customer.id);
			return {
				...customer,
				ordersCount: stats?.ordersCount ?? 0,
				totalSpent: stats?.totalSpent ?? 0,
				lastOrderAt: stats?.lastOrderAt ?? null
			};
		});
	}

	async searchCustomers(businessId: string, query: string, limit = 15): Promise<Customer[]> {
		return this.customerRepo.searchByBusiness(businessId, query, limit);
	}

	async getCustomerById(id: string, businessId: string): Promise<Customer | null> {
		return this.customerRepo.findById(id, businessId);
	}

	async createCustomer(input: CreateCustomerInput): Promise<Customer> {
		const name = input.name?.trim();
		if (!name) {
			throw new Error('El nombre del cliente es obligatorio.');
		}

		const phone = (input.phone ?? '').trim();
		const phoneNormalized = normalizeCustomerPhone(phone);

		if (phoneNormalized.length >= 4) {
			const existing = await this.customerRepo.findByNormalizedPhone(
				phoneNormalized,
				input.businessId
			);
			if (existing) {
				throw new Error(
					`Ya existe un cliente registrado con ese teléfono: ${existing.name} (${existing.code}).`
				);
			}
		}

		const existingCustomers = await this.customerRepo.findByBusiness(input.businessId);
		const code = generateNextCustomerCode(existingCustomers.map((c) => c.code));

		return this.customerRepo.create({
			businessId: input.businessId,
			code,
			name,
			phone,
			phoneNormalized,
			email: input.email?.trim() || null,
			notes: input.notes?.trim() || null,
			userId: input.userId ?? null,
			metadata: input.metadata ?? {}
		});
	}

	async updateCustomer(
		id: string,
		businessId: string,
		input: UpdateCustomerInput
	): Promise<Customer | null> {
		const existing = await this.customerRepo.findById(id, businessId);
		if (!existing) return null;

		const updatePayload: UpdateCustomerInput & { phoneNormalized?: string } = {};

		if (input.name !== undefined) {
			const trimmed = input.name.trim();
			if (!trimmed) {
				throw new Error('El nombre del cliente no puede quedar vacío.');
			}
			updatePayload.name = trimmed;
		}

		if (input.phone !== undefined) {
			const phone = (input.phone ?? '').trim();
			const phoneNormalized = normalizeCustomerPhone(phone);
			if (phoneNormalized.length >= 4) {
				const conflict = await this.customerRepo.findByNormalizedPhone(
					phoneNormalized,
					businessId
				);
				if (conflict && conflict.id !== id) {
					throw new Error(
						`Ya existe otro cliente con ese teléfono: ${conflict.name} (${conflict.code}).`
					);
				}
			}
			updatePayload.phone = phone;
			updatePayload.phoneNormalized = phoneNormalized;
		}

		if (input.email !== undefined) {
			updatePayload.email = input.email?.trim() || null;
		}
		if (input.notes !== undefined) {
			updatePayload.notes = input.notes?.trim() || null;
		}
		if (input.userId !== undefined) {
			updatePayload.userId = input.userId;
		}
		if (input.metadata !== undefined) {
			updatePayload.metadata = input.metadata;
		}

		return this.customerRepo.update(id, businessId, updatePayload);
	}

	async deleteCustomer(id: string, businessId: string): Promise<boolean> {
		return this.customerRepo.delete(id, businessId);
	}
}
