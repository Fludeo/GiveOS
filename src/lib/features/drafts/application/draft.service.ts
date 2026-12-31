import type { AgentFlowService } from '#lib/features/ai/application/agent-flow.service';
import type { CustomerService } from '#lib/features/customers/application/customer.service';
import {
	getPhoneLastDigits,
	normalizeCustomerPhone,
	type Customer
} from '#lib/features/customers/domain/customer.entity';
import { autoLayoutStates, normalizeStates } from '#lib/features/ai/domain/agent-flow-validation';
import type { ItemService } from '#lib/features/items/application/item.service';
import type { Item, UnitOfMeasure } from '#lib/features/items/domain/item.entity';
import type { OrderService } from '#lib/features/orders/application/order.service';
import type { SalesProductWithItems } from '#lib/features/orders/domain/order.entity';
import {
	normalizeProductOptionGroups,
	resolveProductConfiguration,
	type ProductOptionGroup
} from '#lib/features/orders/domain/product-options.entity';
import type { RecipeService } from '#lib/features/recipes/application/recipe.service';
import { validateDraftEntryData } from '../domain/draft-schema-registry';
import {
	normalizeSearchText,
	searchCandidatesBulk,
	type SearchCandidate
} from '#lib/features/mcp/domain/entity-search';
import {
	createEmptyDraftSummary,
	DRAFT_ENTITY_LABELS,
	DRAFT_SCOPE_LABELS,
	getDefaultDraftTitleForScope,
	resolveDraftScopeForEntityType,
	type Draft,
	type DraftAction,
	type DraftEntityType,
	type DraftEntry,
	type DraftScope,
	type DraftSummaryStatus,
	type DraftTargetPreview
} from '../domain/draft.entity';
import type { IDraftRepository } from '../domain/draft.repository';

export interface UpsertDraftEntryInput {
	businessId: string;
	draftId?: string | null;
	sessionId?: string | null;
	scope?: DraftScope;
	entryId?: string;
	entityType: DraftEntityType;
	action?: DraftAction;
	targetId?: string | null;
	data: Record<string, any>;
	/** Si es true (por defecto), fusiona los campos con la entrada existente en vez de pisarla por completo */
	merge?: boolean;
}

export interface CommitDraftResult {
	draftId: string;
	createdItems: Array<{ id: string; code: string; name: string; replenishmentMode: string }>;
	updatedItems: Array<{ id: string; code: string; name: string }>;
	deletedItemIds: string[];
	createdRecipeLinesCount: number;
	createdSalesProducts: Array<{ id: string; code: string; name: string; salePrice: number }>;
	updatedSalesProducts: Array<{ id: string; code: string; name: string }>;
	deletedSalesProductIds: string[];
	createdOrders: Array<{ id: string; orderNumber: string; customerName: string; totalAmount: number }>;
	createdCustomers: Array<{ id: string; code: string; name: string; phone: string }>;
	updatedCustomers: Array<{ id: string; code: string; name: string; phone: string }>;
	deletedCustomerIds: string[];
	createdFlows: Array<{ id: string; name: string }>;
	updatedFlows: Array<{ id: string; name: string }>;
}

function slugifyEntryId(text: string): string {
	return text
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 40);
}

export class DraftService {
	constructor(
		private readonly draftRepo: IDraftRepository,
		private readonly itemService: ItemService,
		private readonly recipeService: RecipeService,
		private readonly orderService: OrderService,
		private readonly agentFlowService?: AgentFlowService,
		private readonly customerService?: CustomerService
	) {}

	private buildSummary(draft: Draft): DraftSummaryStatus {
		// Re-validar todas las entradas contra el schema actual de Zod
		const revalidatedEntries: DraftEntry[] = draft.payload.entries.map((entry) => {
			const validation = validateDraftEntryData(
				entry.entityType,
				entry.action,
				entry.targetId,
				entry.data
			);
			return {
				...entry,
				data: validation.normalizedData,
				isValid: validation.isValid,
				missingOrInvalidFields: validation.issues
			};
		});

		const normalizedDraft: Draft = {
			...draft,
			payload: {
				...draft.payload,
				entries: revalidatedEntries
			}
		};

		const validEntriesCount = revalidatedEntries.filter((e) => e.isValid).length;
		const invalidEntriesCount = revalidatedEntries.length - validEntriesCount;

		const pendingQuestionsSummary = revalidatedEntries
			.filter((e) => !e.isValid)
			.map((e) => ({
				entryId: e.entryId,
				entityType: e.entityType,
				action: e.action,
				label:
					e.targetPreview?.name ||
					e.data?.name ||
					e.data?.customerName ||
					e.targetId ||
					`${DRAFT_ENTITY_LABELS[e.entityType]} (${e.entryId})`,
				issues: e.missingOrInvalidFields
			}));

		return {
			draft: normalizedDraft,
			totalEntries: revalidatedEntries.length,
			validEntriesCount,
			invalidEntriesCount,
			readyToCommit: revalidatedEntries.length > 0 && invalidEntriesCount === 0,
			pendingQuestionsSummary
		};
	}

	async getOrCreateActiveDraft(
		businessId: string,
		sessionId?: string | null,
		title?: string,
		scope?: DraftScope
	): Promise<DraftSummaryStatus> {
		let draft = await this.draftRepo.findActiveByBusiness(businessId, sessionId, scope);
		if (!draft) {
			const resolvedScope: DraftScope = scope ?? 'general';
			draft = await this.draftRepo.create({
				businessId,
				sessionId: sessionId ?? null,
				scope: resolvedScope,
				title: title ?? getDefaultDraftTitleForScope(resolvedScope),
				payload: { entries: [] }
			});
		}
		return this.buildSummary(draft);
	}

	async listActiveDrafts(
		businessId: string,
		sessionId?: string | null,
		options?: { onlyNonEmpty?: boolean }
	): Promise<DraftSummaryStatus[]> {
		const active = await this.draftRepo.findActiveListByBusiness(businessId, sessionId);
		const summaries = active.map((draft) => this.buildSummary(draft));
		if (options?.onlyNonEmpty) {
			return summaries.filter((s) => s.totalEntries > 0);
		}
		return summaries;
	}

	async getDraftById(id: string, businessId: string): Promise<DraftSummaryStatus | null> {
		const draft = await this.draftRepo.findById(id, businessId);
		if (!draft) return null;
		return this.buildSummary(draft);
	}

	async upsertEntry(input: UpsertDraftEntryInput): Promise<{
		entry: DraftEntry;
		summary: DraftSummaryStatus;
	}> {
		let draft: Draft | null = null;
		if (input.draftId) {
			draft = await this.draftRepo.findById(input.draftId, input.businessId);
		}
		if (!draft) {
			const targetScope = input.scope ?? resolveDraftScopeForEntityType(input.entityType);
			const activeSummary = await this.getOrCreateActiveDraft(
				input.businessId,
				input.sessionId,
				getDefaultDraftTitleForScope(targetScope),
				targetScope
			);
			draft = activeSummary.draft;
		}

		const action: DraftAction = input.action ?? 'create';
		const rawEntryId =
			input.entryId?.trim() ||
			(input.data?.name ? `${input.entityType}:${slugifyEntryId(String(input.data.name))}` : '') ||
			(input.entityType === 'order' ? 'order:actual' : '') ||
			`${input.entityType}:${draft.payload.entries.length + 1}`;

		const existingIdx = draft.payload.entries.findIndex(
			(e) => e.entryId.toLowerCase() === rawEntryId.toLowerCase()
		);

		const shouldMerge = input.merge !== false;
		const existingEntry = existingIdx >= 0 ? draft.payload.entries[existingIdx] : null;

		const mergedData: Record<string, any> =
			shouldMerge && existingEntry
				? {
						...existingEntry.data,
						...Object.fromEntries(
							Object.entries(input.data ?? {}).filter(([, v]) => v !== undefined)
						)
					}
				: { ...(input.data ?? {}) };

		const targetId =
			input.targetId !== undefined ? input.targetId : (existingEntry?.targetId ?? null);

		const validation = validateDraftEntryData(input.entityType, action, targetId, mergedData);

		const updatedEntry: DraftEntry = {
			entryId: existingEntry ? existingEntry.entryId : rawEntryId,
			entityType: input.entityType,
			action,
			targetId,
			data: validation.normalizedData,
			isValid: validation.isValid,
			missingOrInvalidFields: validation.issues,
			updatedAt: new Date().toISOString()
		};

		const nextEntries = [...draft.payload.entries];
		if (existingIdx >= 0) {
			nextEntries[existingIdx] = updatedEntry;
		} else {
			nextEntries.push(updatedEntry);
		}

		// Red de seguridad: verificar que las referencias (productos, insumos, recetas, targetId)
		// existan en el negocio o en el mismo borrador; si no, adjuntar sugerencias parecidas.
		const validatedEntries = await this.validateReferencesForDraftEntries(
			input.businessId,
			nextEntries
		);
		const finalEntry =
			validatedEntries.find((e) => e.entryId === updatedEntry.entryId) ?? updatedEntry;

		const updatedDraft = await this.draftRepo.update(draft.id, input.businessId, {
			payload: {
				...draft.payload,
				entries: validatedEntries
			}
		});

		if (!updatedDraft) {
			throw new Error('No se pudo actualizar el borrador.');
		}

		return {
			entry: finalEntry,
			summary: this.buildSummary(updatedDraft)
		};
	}

	/**
	 * Revalida contra la DB + entradas de creación del propio borrador todas las referencias simbólicas
	 * (`productRef`, `componentRef`, `parentRef`, `itemRef`, `targetId`) para evitar que un borrador
	 * figure "listo para confirmar" con nombres inexistentes o ambiguos.
	 */
	private async validateReferencesForDraftEntries(
		businessId: string,
		entries: DraftEntry[]
	): Promise<DraftEntry[]> {
		const needsItems = entries.some(
			(e) =>
				(e.entityType === 'item' && (e.action === 'update' || e.action === 'delete')) ||
				(e.entityType === 'item' && Array.isArray(e.data?.ingredients) && e.data.ingredients.length > 0) ||
				e.entityType === 'recipe_line' ||
				(e.entityType === 'sales_product' &&
					((Array.isArray(e.data?.components) && e.data.components.length > 0) ||
						(Array.isArray(e.data?.optionGroups) && e.data.optionGroups.length > 0)))
		);
		const needsProducts = entries.some(
			(e) =>
				(e.entityType === 'sales_product' && (e.action === 'update' || e.action === 'delete')) ||
				(e.entityType === 'order' && Array.isArray(e.data?.lines) && e.data.lines.length > 0)
		);
		const needsCustomers =
			Boolean(this.customerService) &&
			entries.some(
				(e) =>
					(e.entityType === 'customer' && (e.action === 'update' || e.action === 'delete')) ||
					(e.entityType === 'order' && Boolean(String(e.data?.customerRef ?? '').trim()))
			);
		const needsFlows =
			Boolean(this.agentFlowService) &&
			entries.some((e) => e.entityType === 'agent_flow' && (e.action === 'update' || e.action === 'delete'));
		const needsOrders = entries.some(
			(e) => e.entityType === 'order' && (e.action === 'update' || e.action === 'delete')
		);

		if (!needsItems && !needsProducts && !needsCustomers && !needsFlows && !needsOrders) {
			return entries;
		}

		const [dbItems, dbProducts, dbCustomers, dbFlows, dbOrders] = await Promise.all([
			needsItems ? this.itemService.listItems(businessId) : Promise.resolve([]),
			needsProducts ? this.orderService.listSalesProducts(businessId) : Promise.resolve([]),
			needsCustomers && this.customerService
				? this.customerService.listCustomers(businessId)
				: Promise.resolve([]),
			needsFlows && this.agentFlowService
				? this.agentFlowService.listFlows(businessId)
				: Promise.resolve([]),
			needsOrders ? this.orderService.listOrders(businessId) : Promise.resolve([])
		]);

		// Construir candidatos (DB + creaciones dentro del mismo borrador)
		const itemCandidates: SearchCandidate[] = dbItems.map((i) => ({
			id: i.id,
			entityType: 'item',
			code: i.code,
			name: i.name
		}));
		const draftItemKeys = new Set<string>();
		for (const e of entries) {
			if (e.entityType === 'item' && e.action === 'create') {
				draftItemKeys.add(normalizeSearchText(e.entryId));
				if (e.data?.name) {
					draftItemKeys.add(normalizeSearchText(String(e.data.name)));
					itemCandidates.push({
						id: e.entryId,
						entityType: 'item',
						code: e.entryId,
						name: String(e.data.name)
					});
				}
			}
		}

		const activeDbProducts = dbProducts.filter((p) => p.isActive);
		const productCandidates: SearchCandidate[] = activeDbProducts.map((p) => ({
			id: p.id,
			entityType: 'sales_product',
			code: p.code,
			name: p.name
		}));
		const draftProductKeys = new Set<string>();
		for (const e of entries) {
			if (e.entityType === 'sales_product' && e.action === 'create') {
				draftProductKeys.add(normalizeSearchText(e.entryId));
				if (e.data?.name) {
					draftProductKeys.add(normalizeSearchText(String(e.data.name)));
					productCandidates.push({
						id: e.entryId,
						entityType: 'sales_product',
						code: e.entryId,
						name: String(e.data.name)
					});
				}
			}
		}

		const customerCandidates: SearchCandidate[] = dbCustomers.map((c) => ({
			id: c.id,
			entityType: 'customer',
			code: c.code,
			name: c.name,
			meta: {
				phone: c.phone,
				phoneNormalized: c.phoneNormalized,
				phoneLast4: getPhoneLastDigits(c.phone, 4)
			}
		}));
		const draftCustomerKeys = new Set<string>();
		for (const e of entries) {
			if (e.entityType === 'customer' && e.action === 'create') {
				draftCustomerKeys.add(normalizeSearchText(e.entryId));
				if (e.data?.name) {
					draftCustomerKeys.add(normalizeSearchText(String(e.data.name)));
					const phone = String(e.data.phone ?? '');
					customerCandidates.push({
						id: e.entryId,
						entityType: 'customer',
						code: e.entryId,
						name: String(e.data.name),
						meta: {
							phone,
							phoneNormalized: normalizeCustomerPhone(phone),
							phoneLast4: getPhoneLastDigits(phone, 4)
						}
					});
				}
			}
		}

		const matchesExact = (
			rawRef: string,
			candidates: SearchCandidate[],
			draftKeys: Set<string>,
			allowDraftKeys: boolean
		): boolean => {
			const trimmed = rawRef.trim();
			if (!trimmed) return false;
			const lower = trimmed.toLowerCase();
			const norm = normalizeSearchText(trimmed);
			if (allowDraftKeys && (draftKeys.has(norm) || draftKeys.has(lower))) return true;
			return candidates.some(
				(c) =>
					c.id.toLowerCase() === lower ||
					c.code.toLowerCase() === lower ||
					normalizeSearchText(c.name) === norm
			);
		};

		const buildNotFoundMessage = (
			ref: string,
			kindLabel: string,
			candidates: SearchCandidate[]
		): string => {
			const [res] = searchCandidatesBulk([ref], candidates, 3);
			if (res && res.matches.length > 0) {
				const suggestions = res.matches
					.map((m) => `"${m.name}" (${m.code})`)
					.join(', ');
				return `No encontré ${kindLabel} exacto "${ref}". Coincidencias parecidas: ${suggestions}.`;
			}
			return `No encontré ${kindLabel} "${ref}" en el sistema ni en el borrador. Verificá el nombre o crealo primero.`;
		};

		const resolveItemLabel = (rawRef: string): string | null => {
			const trimmed = rawRef.trim();
			if (!trimmed) return null;
			const lower = trimmed.toLowerCase();
			const norm = normalizeSearchText(trimmed);
			const dbMatch = dbItems.find(
				(i) =>
					i.id.toLowerCase() === lower ||
					i.code.toLowerCase() === lower ||
					normalizeSearchText(i.name) === norm
			);
			if (dbMatch) return dbMatch.name;
			const draftMatch = entries.find(
				(e) =>
					e.entityType === 'item' &&
					e.action === 'create' &&
					(e.entryId.toLowerCase() === lower ||
						normalizeSearchText(String(e.data?.name ?? '')) === norm)
			);
			return draftMatch?.data?.name ? String(draftMatch.data.name) : null;
		};

		return entries.map((entry) => {
			// Partimos de la validación de esquema base para no acumular errores de referencias viejos
			const schemaValidation = validateDraftEntryData(
				entry.entityType,
				entry.action,
				entry.targetId,
				entry.data
			);
			const issues = [...schemaValidation.issues];

			const dbItemCandidatesOnly = itemCandidates.filter((c) => dbItems.some((i) => i.id === c.id));
			const dbProdCandidatesOnly = productCandidates.filter((c) =>
				activeDbProducts.some((p) => p.id === c.id)
			);

			let targetPreview: DraftTargetPreview | null = null;

			if ((entry.action === 'update' || entry.action === 'delete') && entry.targetId?.trim()) {
				const rawTarget = entry.targetId.trim();
				const lowerTarget = rawTarget.toLowerCase();
				const normTarget = normalizeSearchText(rawTarget);

				if (entry.entityType === 'item') {
					const m = dbItems.find(
						(i) =>
							i.id.toLowerCase() === lowerTarget ||
							i.code.toLowerCase() === lowerTarget ||
							normalizeSearchText(i.name) === normTarget
					);
					if (m) {
						targetPreview = {
							name: m.name,
							code: m.code,
							currentValues: {
								name: m.name,
								replenishmentMode: m.replenishmentMode,
								baseUnit: m.baseUnit,
								referenceCost: m.referenceCost,
								purchaseQuantity: m.purchaseQuantity,
								yieldQuantity: m.yieldQuantity,
								currentStock: m.currentStock,
								minStock: m.minStock,
								prepTimeMinutes: m.prepTimeMinutes,
								passiveTimeMinutes: m.passiveTimeMinutes,
								lotSizingMode: m.recipeConfig?.lotSizingMode,
								batchStep: m.recipeConfig?.batchStep,
								minBatchQuantity: m.recipeConfig?.minBatchQuantity,
								isPhantom: m.recipeConfig?.isPhantom,
								shelfLifePolicy: m.recipeConfig?.shelfLifePolicy,
								shelfLifeValue: m.recipeConfig?.shelfLifeValue,
								notes: m.notes
							}
						};
					} else if (!matchesExact(entry.targetId, dbItemCandidatesOnly, new Set(), false)) {
						issues.push({
							field: 'targetId',
							message: buildNotFoundMessage(entry.targetId, 'el ítem', dbItemCandidatesOnly)
						});
					}
				} else if (entry.entityType === 'sales_product') {
					const m = dbProducts.find(
						(p) =>
							p.id.toLowerCase() === lowerTarget ||
							p.code.toLowerCase() === lowerTarget ||
							normalizeSearchText(p.name) === normTarget
					);
					if (m) {
						targetPreview = {
							name: m.name,
							code: m.code,
							currentValues: {
								name: m.name,
								salePrice: m.salePrice,
								description: m.description,
								isActive: m.isActive,
								isShortcut: m.isShortcut,
								directCost: m.directCost,
								directStock: m.directStock,
								componentsCount: m.components?.length ?? 0,
								optionGroupsCount: m.optionGroups?.length ?? 0
							}
						};
					} else if (!matchesExact(entry.targetId, dbProdCandidatesOnly, new Set(), false)) {
						issues.push({
							field: 'targetId',
							message: buildNotFoundMessage(
								entry.targetId,
								'el producto de venta',
								dbProdCandidatesOnly
							)
						});
					}
				} else if (entry.entityType === 'customer' && needsCustomers) {
					const m = dbCustomers.find(
						(c) =>
							c.id.toLowerCase() === lowerTarget ||
							c.code.toLowerCase() === lowerTarget ||
							normalizeSearchText(c.name) === normTarget
					);
					if (m) {
						targetPreview = {
							name: m.name,
							code: m.code,
							currentValues: {
								name: m.name,
								phone: m.phone,
								email: m.email,
								notes: m.notes
							}
						};
					} else {
						const dbCustCandidatesOnly = customerCandidates.filter((c) =>
							dbCustomers.some((cust) => cust.id === c.id)
						);
						if (!matchesExact(entry.targetId, dbCustCandidatesOnly, new Set(), false)) {
							issues.push({
								field: 'targetId',
								message: buildNotFoundMessage(
									entry.targetId,
									'el cliente',
									dbCustCandidatesOnly
								)
							});
						}
					}
				} else if (entry.entityType === 'agent_flow' && needsFlows) {
					const m = dbFlows.find(
						(f) =>
							f.id.toLowerCase() === lowerTarget ||
							normalizeSearchText(f.name) === normTarget
					);
					if (m) {
						targetPreview = {
							name: m.name,
							currentValues: {
								name: m.name,
								description: m.description,
								statesCount: m.states.length
							}
						};
					}
				} else if (entry.entityType === 'order' && needsOrders) {
					const m = dbOrders.find(
						(o) =>
							o.id.toLowerCase() === lowerTarget ||
							o.orderNumber.toLowerCase() === lowerTarget ||
							normalizeSearchText(o.customerName) === normTarget
					);
					if (m) {
						targetPreview = {
							name: m.customerName,
							code: m.orderNumber,
							currentValues: {
								customerName: m.customerName,
								customerPhone: m.customerPhone,
								deliveryDate: m.deliveryDate ? new Date(m.deliveryDate).toISOString() : null,
								paymentStatus: m.paymentStatus,
								paidAmount: m.paidAmount,
								totalAmount: m.totalAmount,
								status: m.status,
								notes: m.notes
							}
						};
					}
				}
			}

			if (entry.entityType === 'order' && needsCustomers && entry.data?.customerRef) {
				const ref = String(entry.data.customerRef).trim();
				const matchedByIdCodeName = matchesExact(ref, customerCandidates, draftCustomerKeys, true);
				if (!matchedByIdCodeName) {
					const [searchRes] = searchCandidatesBulk([ref], customerCandidates, 4);
					if (!searchRes || searchRes.confidence === 'none') {
						issues.push({
							field: 'customerRef',
							message: `No encontré al cliente "${ref}". Podés crearlo en el borrador o dejar solo el nombre sin asociar.`
						});
					} else if (searchRes.confidence === 'ambiguous') {
						const opts = searchRes.matches
							.map((m) =>
								m.meta?.phoneLast4 ? `"${m.name}" (tel. ...${m.meta.phoneLast4})` : `"${m.name}" (${m.code})`
							)
							.join(', ');
						issues.push({
							field: 'customerRef',
							message: `Hay varios clientes parecidos para "${ref}": ${opts}. Indicá las últimas cifras del teléfono o el código exacto.`
						});
					}
				}
			}

			if (entry.entityType === 'order' && Array.isArray(entry.data?.lines)) {
				entry.data.lines.forEach((line: any, idx: number) => {
					const ref = String(line?.productRef ?? '').trim();
					if (ref && !matchesExact(ref, productCandidates, draftProductKeys, true)) {
						issues.push({
							field: `lines.${idx}.productRef`,
							message: buildNotFoundMessage(ref, 'el producto', productCandidates)
						});
					} else if (ref) {
						const normRef = normalizeSearchText(ref);
						const lowerRef = ref.toLowerCase();
						const matchedProduct = activeDbProducts.find(
							(p) =>
								p.id.toLowerCase() === lowerRef ||
								p.code.toLowerCase() === lowerRef ||
								normalizeSearchText(p.name) === normRef
						);
						if (matchedProduct && (matchedProduct.optionGroups?.length ?? 0) > 0) {
							const configRes = resolveProductConfiguration(
								matchedProduct,
								Array.isArray(line.selectedOptions) ? line.selectedOptions : []
							);
							if (configRes.validationErrors.length > 0) {
								issues.push({
									field: `lines.${idx}.selectedOptions`,
									message: configRes.validationErrors.join(' ')
								});
							}
						}
					}
				});
			}

			if (entry.entityType === 'item' && Array.isArray(entry.data?.ingredients)) {
				entry.data.ingredients.forEach((ing: any, idx: number) => {
					const ref = String(ing?.componentRef ?? '').trim();
					if (ref && !matchesExact(ref, itemCandidates, draftItemKeys, true)) {
						issues.push({
							field: `ingredients.${idx}.componentRef`,
							message: buildNotFoundMessage(ref, 'el ingrediente', itemCandidates)
						});
					}
				});
			}

			if (entry.entityType === 'recipe_line' && entry.action === 'create') {
				const parentRef = String(entry.data?.parentRef ?? '').trim();
				if (parentRef && !matchesExact(parentRef, itemCandidates, draftItemKeys, true)) {
					issues.push({
						field: 'parentRef',
						message: buildNotFoundMessage(parentRef, 'la elaboración', itemCandidates)
					});
				}
				const compRef = String(entry.data?.componentRef ?? '').trim();
				if (compRef && !matchesExact(compRef, itemCandidates, draftItemKeys, true)) {
					issues.push({
						field: 'componentRef',
						message: buildNotFoundMessage(compRef, 'el ingrediente', itemCandidates)
					});
				}
				const resolvedParentName = resolveItemLabel(parentRef);
				const resolvedCompName = resolveItemLabel(compRef);
				if (resolvedParentName || resolvedCompName) {
					targetPreview = {
						name: `${resolvedParentName || parentRef || 'Elaboración'} ← ${resolvedCompName || compRef || 'Ingrediente'}`,
						currentValues: {
							parentName: resolvedParentName || parentRef,
							componentName: resolvedCompName || compRef
						}
					};
				}
			}

			if (entry.entityType === 'sales_product' && Array.isArray(entry.data?.components)) {
				entry.data.components.forEach((comp: any, idx: number) => {
					const ref = String(comp?.itemRef ?? '').trim();
					if (ref && !matchesExact(ref, itemCandidates, draftItemKeys, true)) {
						issues.push({
							field: `components.${idx}.itemRef`,
							message: buildNotFoundMessage(ref, 'el ítem vinculado', itemCandidates)
						});
					}
				});
			}
			if (entry.entityType === 'sales_product' && Array.isArray(entry.data?.optionGroups)) {
				entry.data.optionGroups.forEach((grp: any, gIdx: number) => {
					if (!Array.isArray(grp?.options)) return;
					grp.options.forEach((opt: any, oIdx: number) => {
						if (!Array.isArray(opt?.stockComponents)) return;
						opt.stockComponents.forEach((comp: any, cIdx: number) => {
							const ref = String(comp?.itemRef ?? '').trim();
							if (ref && !matchesExact(ref, itemCandidates, draftItemKeys, true)) {
								issues.push({
									field: `optionGroups.${gIdx}.options.${oIdx}.stockComponents.${cIdx}.itemRef`,
									message: buildNotFoundMessage(ref, 'el ítem vinculado en opción', itemCandidates)
								});
							}
						});
					});
				});
			}

			return {
				...entry,
				...(targetPreview ? { targetPreview } : {}),
				data: schemaValidation.normalizedData,
				isValid: issues.length === 0,
				missingOrInvalidFields: issues
			};
		});
	}

	async removeEntry(
		businessId: string,
		entryId: string,
		draftId?: string | null,
		sessionId?: string | null,
		scope?: DraftScope
	): Promise<DraftSummaryStatus> {
		let draft: Draft | null = null;
		if (draftId) {
			draft = await this.draftRepo.findById(draftId, businessId);
		}
		if (!draft && scope) {
			draft = await this.draftRepo.findActiveByBusiness(businessId, sessionId, scope);
		}
		if (!draft) {
			const activeList = await this.draftRepo.findActiveListByBusiness(businessId, sessionId);
			const normalizedEntryId = entryId.trim().toLowerCase();
			draft =
				activeList.find((candidate) =>
					candidate.payload.entries.some((e) => e.entryId.toLowerCase() === normalizedEntryId)
				) ?? null;
		}
		if (!draft) {
			draft = await this.draftRepo.findActiveByBusiness(businessId, sessionId);
		}
		if (!draft) {
			throw new Error('No hay un borrador activo.');
		}

		const nextEntries = draft.payload.entries.filter(
			(e) => e.entryId.toLowerCase() !== entryId.trim().toLowerCase()
		);

		const updated = await this.draftRepo.update(draft.id, businessId, {
			payload: {
				...draft.payload,
				entries: nextEntries
			}
		});

		if (!updated) {
			throw new Error('No se pudo eliminar la entrada del borrador.');
		}

		return this.buildSummary(updated);
	}

	async clearDraft(
		businessId: string,
		draftId?: string | null,
		sessionId?: string | null,
		scope?: DraftScope
	): Promise<DraftSummaryStatus> {
		let draft: Draft | null = null;
		if (draftId) {
			draft = await this.draftRepo.findById(draftId, businessId);
		}
		if (!draft && scope) {
			draft = await this.draftRepo.findActiveByBusiness(businessId, sessionId, scope);
		}
		if (!draft) {
			const activeList = await this.draftRepo.findActiveListByBusiness(businessId, sessionId);
			draft =
				activeList.find((candidate) => candidate.payload.entries.length > 0) ??
				(await this.draftRepo.findActiveByBusiness(businessId, sessionId));
		}
		if (!draft) {
			return createEmptyDraftSummary(businessId, sessionId, scope ?? 'general');
		}

		const updated = await this.draftRepo.update(draft.id, businessId, {
			payload: {
				...draft.payload,
				entries: []
			}
		});

		if (!updated) {
			throw new Error('No se pudo vaciar el borrador.');
		}

		return this.buildSummary(updated);
	}

	/**
	 * Confirma y persiste todas las operaciones del borrador en las tablas reales de GiveOS,
	 * resolviendo referencias simbólicas entre insumos, elaboraciones, productos de venta y órdenes.
	 */
	async commitDraft(
		businessId: string,
		draftId?: string | null,
		sessionId?: string | null,
		scope?: DraftScope
	): Promise<CommitDraftResult> {
		let draft: Draft | null = null;
		if (draftId) {
			draft = await this.draftRepo.findById(draftId, businessId);
		}
		if (!draft && scope) {
			draft = await this.draftRepo.findActiveByBusiness(businessId, sessionId, scope);
		}
		if (!draft && !draftId && !scope) {
			const activeNonEmpty = (
				await this.draftRepo.findActiveListByBusiness(businessId, sessionId)
			).filter((candidate) => candidate.payload.entries.length > 0);
			if (activeNonEmpty.length === 1) {
				draft = activeNonEmpty[0];
			} else if (activeNonEmpty.length > 1) {
				const labels = activeNonEmpty
					.map((d) => `${DRAFT_SCOPE_LABELS[d.scope]} [scope="${d.scope}"] (${d.payload.entries.length})`)
					.join(', ');
				throw new Error(
					`Tenés varios borradores activos pendientes (${labels}). Indicá cuál querés confirmar con el parámetro scope.`
				);
			} else {
				throw new Error('El borrador está vacío. Agrega al menos una entidad antes de confirmar.');
			}
		}
		if (!draft) {
			throw new Error('No se encontró un borrador activo para confirmar.');
		}

		const summary = this.buildSummary(draft);
		if (summary.totalEntries === 0) {
			throw new Error('El borrador está vacío. Agrega al menos una entidad antes de confirmar.');
		}

		if (!summary.readyToCommit) {
			const details = summary.pendingQuestionsSummary
				.map(
					(p) =>
						`- ${p.label}: ${p.issues.map((i) => `${i.field} (${i.message})`).join(', ')}`
				)
				.join('\n');
			throw new Error(
				`El borrador aún tiene datos incompletos o pendientes de confirmar:\n${details}`
			);
		}

		const entries = summary.draft.payload.entries;

		// Cargar estado actual del negocio para resolver referencias por ID, código o nombre
		const [existingItems, existingSalesProducts, existingCustomers] = await Promise.all([
			this.itemService.listItems(businessId),
			this.orderService.listSalesProducts(businessId),
			this.customerService ? this.customerService.listCustomers(businessId) : Promise.resolve([])
		]);

		const itemRefMap = new Map<string, Item>();
		const registerItemRef = (item: Item, alias?: string) => {
			itemRefMap.set(item.id.toLowerCase(), item);
			itemRefMap.set(item.code.toLowerCase(), item);
			itemRefMap.set(item.name.trim().toLowerCase(), item);
			itemRefMap.set(`item:${slugifyEntryId(item.name)}`, item);
			itemRefMap.set(slugifyEntryId(item.name), item);
			if (alias) {
				itemRefMap.set(alias.trim().toLowerCase(), item);
			}
		};

		for (const item of existingItems) {
			registerItemRef(item);
		}

		const productRefMap = new Map<
			string,
			| SalesProductWithItems
			| {
					id: string;
					code: string;
					name: string;
					salePrice: number;
					directCost?: number | null;
					components?: Array<{ itemId: string; quantity: number }>;
					optionGroups?: ProductOptionGroup[] | null;
			  }
		>();
		const registerProductRef = (
			prod: {
				id: string;
				code: string;
				name: string;
				salePrice: number;
				directCost?: number | null;
				components?: Array<{ itemId: string; quantity: number }>;
				optionGroups?: ProductOptionGroup[] | null;
			},
			alias?: string
		) => {
			productRefMap.set(prod.id.toLowerCase(), prod);
			productRefMap.set(prod.code.toLowerCase(), prod);
			productRefMap.set(prod.name.trim().toLowerCase(), prod);
			productRefMap.set(`sales_product:${slugifyEntryId(prod.name)}`, prod);
			productRefMap.set(slugifyEntryId(prod.name), prod);
			if (alias) {
				productRefMap.set(alias.trim().toLowerCase(), prod);
			}
		};

		for (const prod of existingSalesProducts) {
			registerProductRef(prod);
		}

		const resolveItem = (ref: string): Item => {
			const key = ref.trim().toLowerCase();
			const found = itemRefMap.get(key) ?? itemRefMap.get(slugifyEntryId(key));
			if (!found) {
				throw new Error(
					`No se encontró el ítem o insumo referenciado como "${ref}". Asegúrate de incluirlo en el borrador o que exista en el inventario.`
				);
			}
			return found;
		};

		const resolveSalesProduct = (ref: string) => {
			const key = ref.trim().toLowerCase();
			const found = productRefMap.get(key) ?? productRefMap.get(slugifyEntryId(key));
			if (!found) {
				throw new Error(
					`No se encontró el producto de venta referenciado como "${ref}".`
				);
			}
			return found;
		};

		const result: CommitDraftResult = {
			draftId: draft.id,
			createdItems: [],
			updatedItems: [],
			deletedItemIds: [],
			createdRecipeLinesCount: 0,
			createdSalesProducts: [],
			updatedSalesProducts: [],
			deletedSalesProductIds: [],
			createdOrders: [],
			createdCustomers: [],
			updatedCustomers: [],
			deletedCustomerIds: [],
			createdFlows: [],
			updatedFlows: []
		};

		const customerRefMap = new Map<string, Customer>();
		const registerCustomerRef = (customer: Customer, alias?: string) => {
			customerRefMap.set(customer.id.toLowerCase(), customer);
			customerRefMap.set(customer.code.toLowerCase(), customer);
			customerRefMap.set(customer.name.trim().toLowerCase(), customer);
			customerRefMap.set(slugifyEntryId(customer.name), customer);
			if (customer.phoneNormalized) {
				customerRefMap.set(customer.phoneNormalized, customer);
			}
			if (alias) {
				customerRefMap.set(alias.trim().toLowerCase(), customer);
			}
		};
		for (const cust of existingCustomers) {
			registerCustomerRef(cust);
		}

		// 0. Crear, actualizar y eliminar Clientes (customer) antes de crear órdenes
		const customerEntries = entries.filter((e) => e.entityType === 'customer');
		if (customerEntries.length > 0 && this.customerService) {
			for (const entry of customerEntries) {
				if (entry.action === 'create') {
					const d = entry.data;
					const phoneNorm = normalizeCustomerPhone(d.phone);
					const existingByPhone =
						phoneNorm.length >= 4
							? existingCustomers.find((c) => c.phoneNormalized === phoneNorm)
							: undefined;
					if (existingByPhone) {
						const updated = await this.customerService.updateCustomer(
							existingByPhone.id,
							businessId,
							{
								name: d.name,
								phone: d.phone,
								email: d.email ?? existingByPhone.email,
								notes: d.notes ?? existingByPhone.notes
							}
						);
						if (updated) {
							registerCustomerRef(updated, entry.entryId);
							result.updatedCustomers.push({
								id: updated.id,
								code: updated.code,
								name: updated.name,
								phone: updated.phone
							});
						}
					} else {
						const created = await this.customerService.createCustomer({
							businessId,
							name: d.name,
							phone: d.phone,
							email: d.email ?? null,
							notes: d.notes ?? null
						});
						registerCustomerRef(created, entry.entryId);
						result.createdCustomers.push({
							id: created.id,
							code: created.code,
							name: created.name,
							phone: created.phone
						});
					}
				} else if (entry.action === 'update' && entry.targetId) {
					const target = customerRefMap.get(entry.targetId.trim().toLowerCase());
					if (!target) {
						throw new Error(`No se encontró el cliente "${entry.targetId}" para actualizar.`);
					}
					const updated = await this.customerService.updateCustomer(target.id, businessId, {
						name: entry.data?.name,
						phone: entry.data?.phone,
						email: entry.data?.email,
						notes: entry.data?.notes
					});
					if (updated) {
						registerCustomerRef(updated, entry.entryId);
						result.updatedCustomers.push({
							id: updated.id,
							code: updated.code,
							name: updated.name,
							phone: updated.phone
						});
					}
				} else if (entry.action === 'delete' && entry.targetId) {
					const target = customerRefMap.get(entry.targetId.trim().toLowerCase());
					if (target) {
						const ok = await this.customerService.deleteCustomer(target.id, businessId);
						if (ok) {
							result.deletedCustomerIds.push(target.id);
						}
					}
				}
			}
		}

		const resolveCustomerForOrder = (ref: string): Customer | null => {
			const trimmed = ref.trim();
			if (!trimmed) return null;
			const direct =
				customerRefMap.get(trimmed.toLowerCase()) ??
				customerRefMap.get(slugifyEntryId(trimmed)) ??
				customerRefMap.get(normalizeCustomerPhone(trimmed));
			if (direct) return direct;

			const allCustomers = Array.from(new Set(customerRefMap.values()));
			const candidates: SearchCandidate[] = allCustomers.map((c) => ({
				id: c.id,
				entityType: 'customer',
				code: c.code,
				name: c.name,
				meta: {
					phone: c.phone,
					phoneNormalized: c.phoneNormalized,
					phoneLast4: getPhoneLastDigits(c.phone, 4)
				}
			}));
			const [res] = searchCandidatesBulk([trimmed], candidates, 2);
			if (res && (res.confidence === 'exact' || res.confidence === 'high') && res.matches[0]) {
				return customerRefMap.get(res.matches[0].code.toLowerCase()) ?? null;
			}
			return null;
		};

		// 1. Crear y actualizar Artículos (primero 'buy' y luego 'both'/'make' para permitir referencias en cadena)
		const itemEntries = entries.filter(
			(e) => e.entityType === 'item' && (e.action === 'create' || e.action === 'update')
		);
		const sortedItemEntries = [...itemEntries].sort((a, b) => {
			if (a.data?.replenishmentMode === 'buy' && b.data?.replenishmentMode !== 'buy') return -1;
			if (a.data?.replenishmentMode !== 'buy' && b.data?.replenishmentMode === 'buy') return 1;
			return 0;
		});

		const inlineRecipeQueue: Array<{
			parentItemId: string;
			componentRef: string;
			quantity: number;
			unit: UnitOfMeasure;
			notes?: string | null;
		}> = [];

		for (const entry of sortedItemEntries) {
			if (entry.action === 'create') {
				const d = entry.data;
				// Si ya existe un ítem con exactamente el mismo nombre, lo actualizamos (upsert amigable)
				const existingByName = itemRefMap.get(String(d.name).trim().toLowerCase());
				if (existingByName) {
					const effectiveMode = d.replenishmentMode ?? existingByName.replenishmentMode;
					const hasRecipeFields =
						d.yieldQuantity !== undefined ||
						d.lotSizingMode !== undefined ||
						d.batchStep !== undefined ||
						d.minBatchQuantity !== undefined ||
						d.isPhantom !== undefined ||
						d.batchMode !== undefined ||
						d.shelfLifePolicy !== undefined ||
						d.shelfLifeValue !== undefined ||
						d.prepTimeMinutes !== undefined ||
						d.passiveTimeMinutes !== undefined;
					const nextYield =
						d.yieldQuantity !== undefined && Number(d.yieldQuantity) > 0
							? Number(d.yieldQuantity)
							: existingByName.yieldQuantity > 0
								? existingByName.yieldQuantity
								: 1;
					const resolvedLotSizingMode =
						d.lotSizingMode ??
						(d.batchMode !== undefined
							? d.batchMode === 'divisible'
								? 'exact'
								: 'batch_multiple'
							: existingByName.recipeConfig?.lotSizingMode ??
								(existingByName.recipeConfig?.isScalable ? 'exact' : 'batch_multiple'));
					const nextIsPhantom =
						d.isPhantom !== undefined
							? Boolean(d.isPhantom)
							: Boolean(existingByName.recipeConfig?.isPhantom);
					const nextShelfLifePolicy = nextIsPhantom
						? 'none'
						: ((d.shelfLifePolicy ?? existingByName.recipeConfig?.shelfLifePolicy ?? 'none') as
								| 'immediate'
								| 'hours'
								| 'end_of_day'
								| 'days'
								| 'none');
					const rawShelfVal =
						d.shelfLifeValue !== undefined
							? d.shelfLifeValue
							: (existingByName.recipeConfig?.shelfLifeValue ?? null);
					const nextShelfLifeValue =
						(nextShelfLifePolicy === 'hours' || nextShelfLifePolicy === 'days') &&
						Number(rawShelfVal) > 0
							? Number(rawShelfVal)
							: null;
					const nextIsDivisible = resolvedLotSizingMode === 'exact';
					const nextBatchMode = nextIsDivisible ? ('divisible' as const) : ('fixed_batch' as const);

					const updated = await this.itemService.updateItem(existingByName.id, businessId, {
						name: d.name,
						replenishmentMode: effectiveMode,
						baseUnit: d.baseUnit,
						referenceCost: d.referenceCost ?? existingByName.referenceCost,
						purchaseQuantity: d.purchaseQuantity ?? existingByName.purchaseQuantity,
						yieldQuantity: nextYield,
						currentStock:
							nextIsPhantom || nextShelfLifePolicy === 'immediate'
								? 0
								: (d.currentStock ?? existingByName.currentStock),
						minStock:
							nextIsPhantom || nextShelfLifePolicy === 'immediate'
								? 0
								: (d.minStock ?? existingByName.minStock),
						prepTimeMinutes: d.prepTimeMinutes ?? existingByName.prepTimeMinutes,
						passiveTimeMinutes: d.passiveTimeMinutes ?? existingByName.passiveTimeMinutes,
						isPrepTimeScalable: nextIsDivisible,
						...(hasRecipeFields && effectiveMode !== 'buy'
							? {
									recipeConfig: {
										yieldQuantity: nextYield,
										activeTimeMinutes:
											d.prepTimeMinutes !== undefined
												? Math.max(0, Number(d.prepTimeMinutes))
												: (existingByName.recipeConfig?.activeTimeMinutes ??
													existingByName.prepTimeMinutes ??
													0),
										passiveTimeMinutes:
											d.passiveTimeMinutes !== undefined
												? Math.max(0, Number(d.passiveTimeMinutes))
												: (existingByName.recipeConfig?.passiveTimeMinutes ??
													existingByName.passiveTimeMinutes ??
													0),
										lotSizingMode: resolvedLotSizingMode,
										batchStep:
											d.batchStep !== undefined
												? d.batchStep
												: (existingByName.recipeConfig?.batchStep ?? null),
										minBatchQuantity:
											d.minBatchQuantity !== undefined
												? d.minBatchQuantity
												: (existingByName.recipeConfig?.minBatchQuantity ?? null),
										isPhantom: nextIsPhantom,
										batchMode: nextBatchMode,
										isScalable: nextIsDivisible,
										shelfLifePolicy: nextShelfLifePolicy,
										shelfLifeValue: nextShelfLifeValue,
										operationalCosts: existingByName.recipeConfig?.operationalCosts ?? [],
										notes: d.notes ?? existingByName.notes
									}
								}
							: {}),
						notes: d.notes ?? existingByName.notes
					});
					registerItemRef(updated, entry.entryId);
					result.updatedItems.push({ id: updated.id, code: updated.code, name: updated.name });

					if (Array.isArray(d.ingredients)) {
						for (const ing of d.ingredients) {
							inlineRecipeQueue.push({
								parentItemId: updated.id,
								componentRef: ing.componentRef,
								quantity: Number(ing.quantity),
								unit: ing.unit as UnitOfMeasure,
								notes: ing.notes ?? null
							});
						}
					}
				} else {
					const yieldQty = Number(d.yieldQuantity ?? 1) > 0 ? Number(d.yieldQuantity ?? 1) : 1;
					const activeMins = Math.max(0, Number(d.prepTimeMinutes ?? 0));
					const passiveMins = Math.max(0, Number(d.passiveTimeMinutes ?? 0));
					const isPhantom = Boolean(d.isPhantom);
					const resolvedLotSizingMode =
						d.lotSizingMode ?? (d.batchMode === 'divisible' ? 'exact' : 'batch_multiple');
					const isDivisible = resolvedLotSizingMode === 'exact';
					const batchMode = isDivisible ? ('divisible' as const) : ('fixed_batch' as const);
					const shelfLifePolicy = (isPhantom ? 'none' : (d.shelfLifePolicy ?? 'none')) as
						| 'immediate'
						| 'hours'
						| 'end_of_day'
						| 'days'
						| 'none';
					const shelfLifeValue =
						(shelfLifePolicy === 'hours' || shelfLifePolicy === 'days') &&
						Number(d.shelfLifeValue) > 0
							? Number(d.shelfLifeValue)
							: null;

					const created = await this.itemService.createItem({
						businessId,
						name: d.name,
						replenishmentMode: d.replenishmentMode ?? 'buy',
						baseUnit: d.baseUnit,
						referenceCost: Number(d.referenceCost ?? 0),
						purchaseQuantity: Number(d.purchaseQuantity ?? 1),
						yieldQuantity: yieldQty,
						currentStock:
							shelfLifePolicy === 'immediate' || isPhantom
								? 0
								: Number(d.currentStock ?? 0),
						minStock:
							shelfLifePolicy === 'immediate' || isPhantom
								? 0
								: Number(d.minStock ?? 0),
						prepTimeMinutes: activeMins,
						passiveTimeMinutes: passiveMins,
						isPrepTimeScalable: isDivisible,
						recipeConfig:
							d.replenishmentMode === 'make' || d.replenishmentMode === 'both'
								? {
										yieldQuantity: yieldQty,
										activeTimeMinutes: activeMins,
										passiveTimeMinutes: passiveMins,
										lotSizingMode: resolvedLotSizingMode,
										batchStep: d.batchStep ?? null,
										minBatchQuantity: d.minBatchQuantity ?? null,
										isPhantom,
										batchMode,
										isScalable: isDivisible,
										shelfLifePolicy,
										shelfLifeValue,
										operationalCosts: [],
										notes: d.notes ?? null
									}
								: null,
						notes: d.notes ?? null
					});
					registerItemRef(created, entry.entryId);
					result.createdItems.push({
						id: created.id,
						code: created.code,
						name: created.name,
						replenishmentMode: created.replenishmentMode
					});

					if (Array.isArray(d.ingredients)) {
						for (const ing of d.ingredients) {
							inlineRecipeQueue.push({
								parentItemId: created.id,
								componentRef: ing.componentRef,
								quantity: Number(ing.quantity),
								unit: ing.unit as UnitOfMeasure,
								notes: ing.notes ?? null
							});
						}
					}
				}
			} else if (entry.action === 'update' && entry.targetId) {
				const target = resolveItem(entry.targetId);
				const {
					ingredients,
					batchMode,
					lotSizingMode,
					batchStep,
					minBatchQuantity,
					isPhantom,
					shelfLifePolicy,
					shelfLifeValue,
					prepTimeMinutes,
					passiveTimeMinutes,
					...itemFields
				} = entry.data || {};

				const effectiveMode = itemFields.replenishmentMode ?? target.replenishmentMode;
				const hasRecipeConfigUpdate =
					batchMode !== undefined ||
					lotSizingMode !== undefined ||
					batchStep !== undefined ||
					minBatchQuantity !== undefined ||
					isPhantom !== undefined ||
					shelfLifePolicy !== undefined ||
					shelfLifeValue !== undefined ||
					prepTimeMinutes !== undefined ||
					passiveTimeMinutes !== undefined ||
					itemFields.yieldQuantity !== undefined;

				const updatePayload: Record<string, any> = { ...itemFields };
				if (hasRecipeConfigUpdate && effectiveMode !== 'buy') {
					const nextYield =
						itemFields.yieldQuantity !== undefined && Number(itemFields.yieldQuantity) > 0
							? Number(itemFields.yieldQuantity)
							: target.yieldQuantity > 0
								? target.yieldQuantity
								: 1;
					const nextLotSizingMode =
						lotSizingMode ??
						(batchMode === 'divisible'
							? 'exact'
							: batchMode === 'fixed_batch'
								? 'batch_multiple'
								: (target.recipeConfig?.lotSizingMode ??
									(target.recipeConfig?.isScalable ? 'exact' : 'batch_multiple')));
					const nextIsDivisible = nextLotSizingMode === 'exact';
					const nextBatchMode = nextIsDivisible ? ('divisible' as const) : ('fixed_batch' as const);
					const nextIsPhantom =
						isPhantom !== undefined
							? Boolean(isPhantom)
							: Boolean(target.recipeConfig?.isPhantom);
					const nextShelfLifePolicy = nextIsPhantom
						? 'none'
						: shelfLifePolicy !== undefined
							? shelfLifePolicy
							: (target.recipeConfig?.shelfLifePolicy ?? 'none');
					const rawShelfVal =
						shelfLifeValue !== undefined
							? shelfLifeValue
							: (target.recipeConfig?.shelfLifeValue ?? null);
					const nextShelfLifeValue =
						(nextShelfLifePolicy === 'hours' || nextShelfLifePolicy === 'days') &&
						Number(rawShelfVal) > 0
							? Number(rawShelfVal)
							: null;

					if (nextIsPhantom || nextShelfLifePolicy === 'immediate') {
						updatePayload.minStock = 0;
					}
					updatePayload.isPrepTimeScalable = nextIsDivisible;

					updatePayload.recipeConfig = {
						yieldQuantity: nextYield,
						activeTimeMinutes:
							prepTimeMinutes !== undefined
								? Math.max(0, Number(prepTimeMinutes))
								: target.recipeConfig?.activeTimeMinutes ?? target.prepTimeMinutes ?? 0,
						passiveTimeMinutes:
							passiveTimeMinutes !== undefined
								? Math.max(0, Number(passiveTimeMinutes))
								: target.recipeConfig?.passiveTimeMinutes ?? target.passiveTimeMinutes ?? 0,
						lotSizingMode: nextLotSizingMode,
						batchStep:
							batchStep !== undefined
								? batchStep
								: (target.recipeConfig?.batchStep ?? null),
						minBatchQuantity:
							minBatchQuantity !== undefined
								? minBatchQuantity
								: (target.recipeConfig?.minBatchQuantity ?? null),
						isPhantom: nextIsPhantom,
						batchMode: nextBatchMode,
						isScalable: nextIsDivisible,
						shelfLifePolicy: nextShelfLifePolicy,
						shelfLifeValue: nextShelfLifeValue,
						operationalCosts: target.recipeConfig?.operationalCosts ?? [],
						notes: itemFields.notes !== undefined ? itemFields.notes : target.notes
					};
				}

				let currentItem = target;
				if (Object.keys(updatePayload).length > 0) {
					currentItem = await this.itemService.updateItem(target.id, businessId, updatePayload);
				}
				registerItemRef(currentItem, entry.entryId);
				result.updatedItems.push({
					id: currentItem.id,
					code: currentItem.code,
					name: currentItem.name
				});

				if (Array.isArray(ingredients)) {
					for (const ing of ingredients) {
						inlineRecipeQueue.push({
							parentItemId: currentItem.id,
							componentRef: ing.componentRef,
							quantity: Number(ing.quantity),
							unit: ing.unit as UnitOfMeasure,
							notes: ing.notes ?? null
						});
					}
				}
			}
		}

		// 2. Procesar ingredientes inline de elaboraciones + entradas recipe_line
		for (const inlineLine of inlineRecipeQueue) {
			const component = resolveItem(inlineLine.componentRef);
			await this.recipeService.addLine(businessId, {
				parentItemId: inlineLine.parentItemId,
				componentItemId: component.id,
				quantity: inlineLine.quantity,
				unit: inlineLine.unit,
				notes: inlineLine.notes
			});
			result.createdRecipeLinesCount++;
		}

		const recipeLineEntries = entries.filter((e) => e.entityType === 'recipe_line');
		for (const entry of recipeLineEntries) {
			if (entry.action === 'create') {
				const parent = resolveItem(entry.data.parentRef);
				const component = resolveItem(entry.data.componentRef);
				await this.recipeService.addLine(businessId, {
					parentItemId: parent.id,
					componentItemId: component.id,
					quantity: Number(entry.data.quantity),
					unit: entry.data.unit as UnitOfMeasure,
					notes: entry.data.notes ?? null
				});
				result.createdRecipeLinesCount++;
			} else if (entry.action === 'update' && entry.targetId) {
				await this.recipeService.updateLine(businessId, entry.targetId, entry.data);
			} else if (entry.action === 'delete' && entry.targetId) {
				await this.recipeService.removeLine(businessId, entry.targetId);
			}
		}

		// 3. Crear / actualizar Productos de Venta (sales_product)
		const resolveDraftOptionGroups = (rawGroups: unknown): ProductOptionGroup[] => {
			if (!Array.isArray(rawGroups)) return [];
			const mapped = rawGroups.map((grp: any) => {
				if (!grp || typeof grp !== 'object') return grp;
				if (!Array.isArray(grp.options)) return grp;
				return {
					...grp,
					options: grp.options.map((opt: any) => {
						if (!opt || typeof opt !== 'object') return opt;
						const rawComps = Array.isArray(opt.stockComponents) ? opt.stockComponents : [];
						const stockComponents = rawComps.map((c: any) => ({
							itemId: c.itemRef ? resolveItem(c.itemRef).id : String(c.itemId || '').trim(),
							quantity: Number(c.quantity ?? 1)
						}));
						return {
							...opt,
							...(stockComponents.length > 0 ? { stockComponents } : {})
						};
					})
				};
			});
			return normalizeProductOptionGroups(mapped);
		};

		const salesProductEntries = entries.filter(
			(e) => e.entityType === 'sales_product' && (e.action === 'create' || e.action === 'update')
		);
		for (const entry of salesProductEntries) {
			if (entry.action === 'create') {
				const d = entry.data;
				const resolvedComponents = (d.components ?? []).map((comp: any) => {
					const item = resolveItem(comp.itemRef);
					return {
						itemId: item.id,
						quantity: Number(comp.quantity ?? 1)
					};
				});
				const created = await this.orderService.createSalesProduct({
					businessId,
					name: d.name,
					salePrice: Number(d.salePrice),
					description: d.description ?? null,
					isShortcut: Boolean(d.isShortcut),
					directCost: d.directCost ?? null,
					directStock: d.directStock ?? null,
					optionGroups: Array.isArray(d.optionGroups)
						? resolveDraftOptionGroups(d.optionGroups)
						: [],
					components: resolvedComponents
				});
				registerProductRef(created, entry.entryId);
				result.createdSalesProducts.push({
					id: created.id,
					code: created.code,
					name: created.name,
					salePrice: created.salePrice
				});
			} else if (entry.action === 'update' && entry.targetId) {
				const target = resolveSalesProduct(entry.targetId);
				const d = entry.data;
				const resolvedComponents = Array.isArray(d.components)
					? d.components.map((comp: any) => ({
							itemId: resolveItem(comp.itemRef).id,
							quantity: Number(comp.quantity ?? 1)
						}))
					: undefined;
				const resolvedOptionGroups =
					d.optionGroups !== undefined ? resolveDraftOptionGroups(d.optionGroups) : undefined;
				const updated = await this.orderService.updateSalesProduct(target.id, businessId, {
					...d,
					...(resolvedOptionGroups !== undefined ? { optionGroups: resolvedOptionGroups } : {}),
					components: resolvedComponents
				});
				registerProductRef(updated, entry.entryId);
				result.updatedSalesProducts.push({
					id: updated.id,
					code: updated.code,
					name: updated.name
				});
			}
		}

		// 4. Crear Órdenes / Pedidos (order)
		const orderEntries = entries.filter(
			(e) => e.entityType === 'order' && e.action === 'create'
		);
		for (const entry of orderEntries) {
			const d = entry.data;
			const resolvedLines = (d.lines ?? []).map((line: any) => {
				const prod = resolveSalesProduct(line.productRef);
				let configuration = null;
				let resolvedUnitPrice = Number(prod.salePrice);

				const prodOptionGroups =
					'optionGroups' in prod && Array.isArray(prod.optionGroups) ? prod.optionGroups : [];
				if (prodOptionGroups.length > 0 || Array.isArray(line.selectedOptions)) {
					const configRes = resolveProductConfiguration(
						{
							salePrice: prod.salePrice,
							directCost: 'directCost' in prod ? prod.directCost : null,
							estimatedRecipeCost:
								'estimatedRecipeCost' in prod && typeof prod.estimatedRecipeCost === 'number'
									? prod.estimatedRecipeCost
									: undefined,
							components:
								'components' in prod && Array.isArray(prod.components)
									? prod.components
									: [],
							optionGroups: prodOptionGroups
						},
						Array.isArray(line.selectedOptions) ? line.selectedOptions : []
					);
					if (configRes.validationErrors.length > 0) {
						throw new Error(
							`Faltan opciones requeridas para "${prod.name}": ${configRes.validationErrors.join(' ')}`
						);
					}
					configuration = configRes.configuration;
					resolvedUnitPrice = configRes.effectiveUnitPrice;
				}

				return {
					salesProductId: prod.id,
					quantity: Number(line.quantity),
					unitPrice:
						line.unitPrice !== undefined && line.unitPrice !== null
							? Number(line.unitPrice)
							: resolvedUnitPrice,
					fulfillmentType: line.fulfillmentType ?? 'preorder',
					notes: line.notes ?? null,
					configuration
				};
			});

			let parsedDeliveryDate: Date | null = null;
			if (d.deliveryDate) {
				const normalized =
					typeof d.deliveryDate === 'string' ? d.deliveryDate.trim().replace(' ', 'T') : d.deliveryDate;
				const candidate = new Date(normalized);
				if (!isNaN(candidate.getTime())) {
					parsedDeliveryDate = candidate;
				}
			}

			let resolvedCustomerId: string | null = null;
			let resolvedCustomerName: string = d.customerName?.trim() || 'Cliente Mostrador';
			let resolvedCustomerPhone: string | null = d.customerPhone?.trim() || null;

			if (d.customerRef && String(d.customerRef).trim()) {
				const matchedCustomer = resolveCustomerForOrder(String(d.customerRef));
				if (matchedCustomer) {
					resolvedCustomerId = matchedCustomer.id;
					if (
						!d.customerName?.trim() ||
						d.customerName.trim().toLowerCase() === 'cliente mostrador'
					) {
						resolvedCustomerName = matchedCustomer.name;
					}
					if (!resolvedCustomerPhone && matchedCustomer.phone) {
						resolvedCustomerPhone = matchedCustomer.phone;
					}
				}
			}

			const createdOrder = await this.orderService.createOrder({
				businessId,
				customerId: resolvedCustomerId,
				customerName: resolvedCustomerName,
				customerPhone: resolvedCustomerPhone,
				paymentStatus: d.paymentStatus ?? 'pending',
				paidAmount: Number(d.paidAmount ?? 0),
				deliveryDate: parsedDeliveryDate,
				notes: d.notes ?? null,
				status: d.status ?? 'pending',
				lines: resolvedLines
			});

			result.createdOrders.push({
				id: createdOrder.id,
				orderNumber: createdOrder.orderNumber,
				customerName: createdOrder.customerName,
				totalAmount: createdOrder.totalAmount
			});
		}

		// 5. Crear y actualizar Flujos del Bot (agent_flow)
		const flowEntries = entries.filter(
			(e) => e.entityType === 'agent_flow' && (e.action === 'create' || e.action === 'update')
		);
		if (flowEntries.length > 0) {
			if (!this.agentFlowService) {
				throw new Error('AgentFlowService no está configurado en DraftService.');
			}
			for (const entry of flowEntries) {
				const d = entry.data;
				if (entry.action === 'create') {
					const states = autoLayoutStates(normalizeStates(d.states), d.initialStateId);
					const createdFlow = await this.agentFlowService.createFlow({
						businessId,
						name: d.name,
						description: d.description ?? null,
						isActive: false,
						initialStateId: d.initialStateId,
						states
					});
					result.createdFlows.push({ id: createdFlow.id, name: createdFlow.name });
				} else if (entry.action === 'update' && entry.targetId) {
					const existing = await this.agentFlowService.getFlowById(businessId, entry.targetId);
					if (!existing) {
						throw new Error(`No se encontró el flujo "${entry.targetId}" para actualizar.`);
					}
					const initialStateId = d.initialStateId ?? existing.initialStateId;
					const states = autoLayoutStates(
						d.states ? normalizeStates(d.states) : existing.states,
						initialStateId
					);
					const updatedFlow = await this.agentFlowService.updateFlow(businessId, existing.id, {
						name: d.name,
						description: d.description,
						initialStateId,
						states
					});
					if (updatedFlow) {
						result.updatedFlows.push({ id: updatedFlow.id, name: updatedFlow.name });
					}
				}
			}
		}

		// 6. Ejecutar eliminaciones en orden inverso de dependencia (sales_product -> item)
		const deleteProductEntries = entries.filter(
			(e) => e.entityType === 'sales_product' && e.action === 'delete' && e.targetId
		);
		for (const entry of deleteProductEntries) {
			const target = resolveSalesProduct(entry.targetId!);
			await this.orderService.deleteSalesProduct(target.id, businessId);
			result.deletedSalesProductIds.push(target.id);
		}

		const deleteItemEntries = entries.filter(
			(e) => e.entityType === 'item' && e.action === 'delete' && e.targetId
		);
		for (const entry of deleteItemEntries) {
			const target = resolveItem(entry.targetId!);
			await this.itemService.deleteItem(target.id, businessId);
			result.deletedItemIds.push(target.id);
		}

		// Marcar borrador como confirmado (committed)
		await this.draftRepo.update(draft.id, businessId, {
			status: 'committed'
		});

		return result;
	}
}
