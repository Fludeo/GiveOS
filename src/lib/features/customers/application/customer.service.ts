import {
	generateNextCustomerCode,
	normalizeCustomerPhone,
	phonesMatchCustomer,
	type CreateCustomerInput,
	type Customer,
	type CustomerWithStats,
	type UpdateCustomerInput
} from '../domain/customer.entity';
import type { ICustomerRepository } from '../domain/customer.repository';

export type CustomerNameSource =
	| 'phone_fallback'
	| 'whatsapp_profile'
	| 'order_draft'
	| 'order'
	| 'bot_tool'
	| 'manual';

function isGenericOrPhoneName(name: string, phoneNormalized: string): boolean {
	const trimmed = name.trim();
	if (!trimmed) return true;
	if (!/[a-zA-Z\u00C0-\u024F]/.test(trimmed)) return true;
	const digits = normalizeCustomerPhone(trimmed);
	if (digits && phoneNormalized && digits === phoneNormalized) return true;
	const lower = trimmed.toLowerCase();
	if (lower.startsWith('cliente whatsapp') || lower.startsWith('cliente mostrador')) {
		return true;
	}
	return false;
}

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

	async findCustomerByPhone(businessId: string, phone: string): Promise<Customer | null> {
		const phoneNormalized = normalizeCustomerPhone(phone);
		if (phoneNormalized.length < 4) return null;

		const exact = await this.customerRepo.findByNormalizedPhone(phoneNormalized, businessId);
		if (exact) return exact;

		const all = await this.customerRepo.findByBusiness(businessId);
		return (
			all.find((c) => c.phoneNormalized && phonesMatchCustomer(c.phoneNormalized, phoneNormalized)) ??
			null
		);
	}

	async upsertCustomerByPhone(input: {
		businessId: string;
		phone: string;
		name?: string | null;
		email?: string | null;
		notes?: string | null;
		overwriteName?: boolean;
		source?: string;
		nameSource?: CustomerNameSource;
	}): Promise<{ customer: Customer; created: boolean; updated: boolean } | null> {
		const cleanPhone = (input.phone ?? '').trim();
		const phoneNormalized = normalizeCustomerPhone(cleanPhone);
		if (phoneNormalized.length < 4) return null;

		const cleanName = (input.name ?? '').trim();
		const cleanEmail = input.email?.trim() || null;
		const cleanNotes = input.notes?.trim() || null;

		const existing = await this.findCustomerByPhone(input.businessId, cleanPhone);

		if (!existing) {
			const resolvedName = cleanName || cleanPhone;
			const resolvedNameSource: CustomerNameSource =
				input.nameSource ??
				(isGenericOrPhoneName(resolvedName, phoneNormalized) ? 'phone_fallback' : 'manual');

			const existingCustomers = await this.customerRepo.findByBusiness(input.businessId);
			const code = generateNextCustomerCode(existingCustomers.map((c) => c.code));

			try {
				const created = await this.customerRepo.create({
					businessId: input.businessId,
					code,
					name: resolvedName,
					phone: cleanPhone,
					phoneNormalized,
					email: cleanEmail,
					notes: cleanNotes,
					metadata: {
						...(input.source ? { source: input.source } : {}),
						nameSource: resolvedNameSource
					}
				});
				return { customer: created, created: true, updated: false };
			} catch (err) {
				const raceWinner = await this.findCustomerByPhone(input.businessId, cleanPhone);
				if (raceWinner) {
					return { customer: raceWinner, created: false, updated: false };
				}
				throw err;
			}
		}

		const existingNameSource =
			typeof existing.metadata?.nameSource === 'string'
				? (existing.metadata.nameSource as CustomerNameSource)
				: undefined;
		const incomingNameSource = input.nameSource;
		const strongSources = new Set<CustomerNameSource>([
			'order_draft',
			'order',
			'bot_tool',
			'manual'
		]);

		let willUpdateName = false;
		if (
			cleanName &&
			!isGenericOrPhoneName(cleanName, phoneNormalized) &&
			cleanName !== existing.name
		) {
			const existingIsReplaceable =
				input.overwriteName === true ||
				isGenericOrPhoneName(existing.name, existing.phoneNormalized || phoneNormalized) ||
				existingNameSource === 'phone_fallback' ||
				(existingNameSource === 'whatsapp_profile' &&
					Boolean(incomingNameSource && strongSources.has(incomingNameSource)));

			const incomingIsWeak =
				incomingNameSource === 'whatsapp_profile' || incomingNameSource === 'phone_fallback';

			if (
				existingIsReplaceable &&
				!(incomingIsWeak && existingNameSource && strongSources.has(existingNameSource))
			) {
				willUpdateName = true;
			}
		}

		const willUpdateEmail = Boolean(cleanEmail && (input.overwriteName || !existing.email) && cleanEmail !== existing.email);
		const willUpdateNotes = Boolean(cleanNotes && (input.overwriteName || !existing.notes) && cleanNotes !== existing.notes);

		if (!willUpdateName && !willUpdateEmail && !willUpdateNotes) {
			return { customer: existing, created: false, updated: false };
		}

		const nextMetadata: Record<string, unknown> = {
			...(existing.metadata ?? {}),
			...(willUpdateName && incomingNameSource ? { nameSource: incomingNameSource } : {})
		};

		const updated = await this.customerRepo.update(existing.id, input.businessId, {
			...(willUpdateName ? { name: cleanName } : {}),
			...(willUpdateEmail ? { email: cleanEmail } : {}),
			...(willUpdateNotes ? { notes: cleanNotes } : {}),
			metadata: nextMetadata
		});

		return { customer: updated ?? existing, created: false, updated: true };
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
