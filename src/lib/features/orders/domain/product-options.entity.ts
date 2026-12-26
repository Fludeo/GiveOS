export interface ProductOptionStockComponent {
	itemId: string;
	quantity: number;
}

export interface ProductOptionChoice {
	id: string;
	label: string;
	price: number;
	isDefault?: boolean;
	isActive?: boolean;
	stockComponents?: ProductOptionStockComponent[];
	directStock?: number | null;
	directCost?: number | null;
}

export interface ProductSingleSelectGroup {
	id: string;
	name: string;
	type: 'single_select';
	required: boolean;
	enabled?: boolean;
	priceMode: 'add' | 'override';
	stockMode: 'add' | 'replace';
	options: ProductOptionChoice[];
}

export interface ProductMultiSelectGroup {
	id: string;
	name: string;
	type: 'multi_select';
	required: boolean;
	enabled?: boolean;
	minSelections?: number;
	maxSelections?: number;
	options: ProductOptionChoice[];
}

export interface ProductTextInputGroup {
	id: string;
	name: string;
	type: 'text_input';
	required: boolean;
	enabled?: boolean;
	inputType?: 'text' | 'textarea' | 'number';
	placeholder?: string;
	maxLength?: number;
	priceDelta?: number;
}

export type ProductOptionGroup =
	| ProductSingleSelectGroup
	| ProductMultiSelectGroup
	| ProductTextInputGroup;

export interface OrderItemOptionSelection {
	groupId: string;
	groupName: string;
	type: ProductOptionGroup['type'];
	selectedOptions?: Array<{
		optionId: string;
		label: string;
		price: number;
		priceMode: 'add' | 'override';
	}>;
	textValue?: string;
	skipped?: boolean;
}

export interface OrderItemConfiguration {
	selections: OrderItemOptionSelection[];
	resolvedComponents: ProductOptionStockComponent[];
	priceOverride?: number | null;
	optionsPriceDelta: number;
	costOverride?: number | null;
	optionsCostDelta?: number;
	summaryText: string;
}

export interface RawOptionSelectionInput {
	groupId?: string;
	groupName?: string;
	optionIds?: string[];
	values?: string[];
	textValue?: string;
	skipped?: boolean;
}

export interface OptionGroupMatchIssue {
	groupId: string;
	groupName: string;
	kind: 'unmatched' | 'ambiguous';
	rawValue: string;
	candidates?: string[];
	availableOptions: string[];
}

export interface ResolvedProductConfigurationResult {
	configuration: OrderItemConfiguration;
	effectiveUnitPrice: number;
	effectiveUnitCost: number;
	missingRequiredGroups: string[];
	missingOptionalGroups: string[];
	optionIssues: OptionGroupMatchIssue[];
	validationErrors: string[];
}

function normalizeLabel(value: string): string {
	return value
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.trim();
}

function sanitizeStockComponents(raw: unknown): ProductOptionStockComponent[] {
	if (!Array.isArray(raw)) return [];
	const merged = new Map<string, number>();
	for (const c of raw) {
		if (!c || typeof c !== 'object') continue;
		const itemId = String((c as any).itemId || '').trim();
		const qty = Number((c as any).quantity);
		if (!itemId || !Number.isFinite(qty) || qty <= 0) continue;
		merged.set(itemId, Number(((merged.get(itemId) ?? 0) + qty).toFixed(4)));
	}
	return Array.from(merged.entries()).map(([itemId, quantity]) => ({ itemId, quantity }));
}

function sanitizeChoices(raw: unknown, groupIdx: number): ProductOptionChoice[] {
	if (!Array.isArray(raw)) return [];
	const choices: ProductOptionChoice[] = [];
	raw.forEach((opt: any, optIdx: number) => {
		if (!opt || typeof opt !== 'object') return;
		const label = String(opt.label || '').trim();
		if (!label) return;
		const id = String(opt.id || `opt_${groupIdx}_${optIdx + 1}`).trim();
		const rawPrice = Number(opt.price);
		const price = Number.isFinite(rawPrice) ? Math.max(0, rawPrice) : 0;
		const stockComponents = sanitizeStockComponents(opt.stockComponents);
		const rawDirectStock = opt.directStock;
		const directStock =
			stockComponents.length === 0 &&
			typeof rawDirectStock === 'number' &&
			Number.isFinite(rawDirectStock)
				? Math.max(0, rawDirectStock)
				: null;
		const rawDirectCost = opt.directCost !== null && opt.directCost !== undefined && opt.directCost !== ''
			? Number(opt.directCost)
			: NaN;
		const directCost =
			Number.isFinite(rawDirectCost) && rawDirectCost >= 0 ? rawDirectCost : null;

		choices.push({
			id,
			label: label.slice(0, 80),
			price,
			...(opt.isDefault === true ? { isDefault: true } : {}),
			...(opt.isActive === false ? { isActive: false } : { isActive: true }),
			...(stockComponents.length > 0 ? { stockComponents } : {}),
			...(directStock !== null ? { directStock } : {}),
			...(directCost !== null ? { directCost } : {})
		});
	});
	return choices;
}

/**
 * Normaliza los grupos de opciones de un producto, garantizando:
 * - Como máximo 1 grupo `single_select` con `priceMode: 'override'`.
 * - Como máximo 1 grupo `single_select` con `stockMode: 'replace'`.
 */
export function normalizeProductOptionGroups(raw: unknown): ProductOptionGroup[] {
	if (!Array.isArray(raw)) return [];
	const groups: ProductOptionGroup[] = [];
	let hasPriceOverride = false;
	let hasStockReplace = false;

	raw.forEach((g: any, idx: number) => {
		if (!g || typeof g !== 'object') return;
		const name = String(g.name || '').trim();
		if (!name) return;
		const id = String(g.id || `grp_${idx + 1}`).trim();
		const required = g.required === true;
		const enabled = g.enabled !== false;

		if (g.type === 'single_select') {
			let priceMode: 'add' | 'override' = g.priceMode === 'override' ? 'override' : 'add';
			if (priceMode === 'override') {
				if (hasPriceOverride) priceMode = 'add';
				else hasPriceOverride = true;
			}
			let stockMode: 'add' | 'replace' = g.stockMode === 'replace' ? 'replace' : 'add';
			if (stockMode === 'replace') {
				if (hasStockReplace) stockMode = 'add';
				else hasStockReplace = true;
			}
			const options = sanitizeChoices(g.options, idx);
			groups.push({
				id,
				name: name.slice(0, 80),
				type: 'single_select',
				required,
				enabled,
				priceMode,
				stockMode,
				options
			});
		} else if (g.type === 'multi_select') {
			const rawMin = Number(g.minSelections);
			const rawMax = Number(g.maxSelections);
			const minSelections =
				Number.isFinite(rawMin) && rawMin >= 0 ? Math.floor(rawMin) : undefined;
			const maxSelections =
				Number.isFinite(rawMax) && rawMax >= 1
					? Math.max(minSelections ?? 1, Math.floor(rawMax))
					: undefined;
			const options = sanitizeChoices(g.options, idx);
			groups.push({
				id,
				name: name.slice(0, 80),
				type: 'multi_select',
				required,
				enabled,
				...(minSelections !== undefined ? { minSelections } : {}),
				...(maxSelections !== undefined ? { maxSelections } : {}),
				options
			});
		} else if (g.type === 'text_input') {
			const inputType =
				g.inputType === 'textarea' || g.inputType === 'number' ? g.inputType : 'text';
			const placeholder =
				typeof g.placeholder === 'string' && g.placeholder.trim()
					? g.placeholder.trim().slice(0, 120)
					: undefined;
			const rawMaxLen = Number(g.maxLength);
			const maxLength =
				Number.isFinite(rawMaxLen) && rawMaxLen >= 1 ? Math.floor(rawMaxLen) : undefined;
			const rawDelta = Number(g.priceDelta);
			const priceDelta = Number.isFinite(rawDelta) && rawDelta > 0 ? rawDelta : 0;

			groups.push({
				id,
				name: name.slice(0, 80),
				type: 'text_input',
				required,
				enabled,
				inputType,
				...(placeholder ? { placeholder } : {}),
				...(maxLength !== undefined ? { maxLength } : {}),
				...(priceDelta > 0 ? { priceDelta } : {})
			});
		}
	});

	return groups;
}

function findMatchingInput(
	group: ProductOptionGroup,
	rawSelections: RawOptionSelectionInput[]
): RawOptionSelectionInput | undefined {
	const byId = rawSelections.find((s) => s.groupId && s.groupId === group.id);
	if (byId) return byId;
	const targetNorm = normalizeLabel(group.name);
	return rawSelections.find((s) => {
		if (!s.groupName) return false;
		const norm = normalizeLabel(s.groupName);
		return norm === targetNorm || norm.includes(targetNorm) || targetNorm.includes(norm);
	});
}

function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchChoicesForGroup(
	options: ProductOptionChoice[],
	input?: RawOptionSelectionInput
): {
	matched: ProductOptionChoice[];
	issues: Array<{ kind: 'unmatched' | 'ambiguous'; rawValue: string; candidates?: string[] }>;
} {
	const activeOpts = options.filter((o) => o.isActive !== false);
	if (!input) return { matched: [], issues: [] };

	const matched: ProductOptionChoice[] = [];
	const issues: Array<{ kind: 'unmatched' | 'ambiguous'; rawValue: string; candidates?: string[] }> =
		[];
	const seen = new Set<string>();

	const pushChoice = (opt: ProductOptionChoice) => {
		if (!seen.has(opt.id)) {
			seen.add(opt.id);
			matched.push(opt);
		}
	};

	for (const id of input.optionIds ?? []) {
		const found = activeOpts.find((o) => o.id === id);
		if (found) pushChoice(found);
	}

	for (const rawVal of input.values ?? []) {
		const valNorm = normalizeLabel(rawVal);
		if (!valNorm) continue;

		// Nivel 1: Exacto por ID o label normalizado
		const exact =
			activeOpts.find((o) => o.id === rawVal) ??
			activeOpts.find((o) => normalizeLabel(o.label) === valNorm);
		if (exact) {
			pushChoice(exact);
			continue;
		}

		// Nivel 2: Coincidencia por palabra/número completo (ej. "10" -> "10 porciones", sin matchear "100")
		const valTokenRegex = new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(valNorm)}(?:$|[^a-z0-9])`);
		const tokenMatches = activeOpts.filter((o) => {
			const lbl = normalizeLabel(o.label);
			if (valTokenRegex.test(lbl)) return true;
			const lblTokenRegex = new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(lbl)}(?:$|[^a-z0-9])`);
			return lblTokenRegex.test(valNorm);
		});
		if (tokenMatches.length === 1) {
			pushChoice(tokenMatches[0]);
			continue;
		}
		if (tokenMatches.length > 1) {
			issues.push({
				kind: 'ambiguous',
				rawValue: rawVal,
				candidates: tokenMatches.map((o) => o.label)
			});
			continue;
		}

		// Nivel 3: Substring no numérico (mínimo 3 caracteres)
		if (!/^\d+$/.test(valNorm) && valNorm.length >= 3) {
			const subMatches = activeOpts.filter((o) => {
				const lbl = normalizeLabel(o.label);
				return lbl.includes(valNorm) || valNorm.includes(lbl);
			});
			if (subMatches.length === 1) {
				pushChoice(subMatches[0]);
				continue;
			}
			if (subMatches.length > 1) {
				issues.push({
					kind: 'ambiguous',
					rawValue: rawVal,
					candidates: subMatches.map((o) => o.label)
				});
				continue;
			}
		}

		issues.push({ kind: 'unmatched', rawValue: rawVal });
	}

	return { matched, issues };
}

const OPTIONAL_DECLINE_REGEX =
	/^(no|no gracias|nada|ninguno|ninguna|ningun|sin|sin extras|sin adicionales|sin toppings|sin dedicatoria|sin opciones|omitir|no quiero|no deseo|ningun extra|sin nada)$/;

function isOptionalDeclineInput(
	input: RawOptionSelectionInput | undefined,
	activeOpts?: ProductOptionChoice[]
): boolean {
	if (!input) return false;
	if (input.optionIds && input.optionIds.length > 0) return false;
	const vals = (input.values ?? []).map((v) => v.trim()).filter(Boolean);
	const raw = vals.length === 1 ? vals[0] : vals.length === 0 ? (input.textValue ?? '').trim() : '';
	if (!raw) return false;
	const norm = normalizeLabel(raw);
	if (!norm || !OPTIONAL_DECLINE_REGEX.test(norm)) return false;
	if (activeOpts && activeOpts.some((o) => normalizeLabel(o.label) === norm)) {
		return false;
	}
	return true;
}

export function resolveProductConfiguration(
	product: {
		salePrice: number;
		directCost?: number | null;
		estimatedRecipeCost?: number;
		components: Array<{ itemId: string; quantity: number }>;
		optionGroups?: ProductOptionGroup[];
	},
	rawSelections: RawOptionSelectionInput[] = [],
	options?: { applyDefaults?: boolean }
): ResolvedProductConfigurationResult {
	const applyDefaults = options?.applyDefaults !== false;
	const groups = (product.optionGroups ?? []).filter((g) => g.enabled !== false);
	const selections: OrderItemOptionSelection[] = [];
	const missingRequiredGroups: string[] = [];
	const missingOptionalGroups: string[] = [];
	const optionIssues: OptionGroupMatchIssue[] = [];
	const validationErrors: string[] = [];

	let priceOverride: number | null = null;
	let optionsPriceDelta = 0;
	let costOverride: number | null = null;
	let optionsCostDelta = 0;
	let replacedBaseComponents: ProductOptionStockComponent[] | null = null;
	const additiveComponents: ProductOptionStockComponent[] = [];
	const summaryParts: string[] = [];

	for (const group of groups) {
		const input = findMatchingInput(group, rawSelections);

		if (group.type === 'single_select') {
			const activeOpts = group.options.filter((o) => o.isActive !== false);
			if (!group.required && (input?.skipped === true || isOptionalDeclineInput(input, activeOpts))) {
				selections.push({
					groupId: group.id,
					groupName: group.name,
					type: 'single_select',
					skipped: true
				});
				continue;
			}

			const matchRes = matchChoicesForGroup(group.options, input);
			let chosen = matchRes.matched.slice(0, 1);

			for (const issue of matchRes.issues) {
				optionIssues.push({
					groupId: group.id,
					groupName: group.name,
					kind: issue.kind,
					rawValue: issue.rawValue,
					...(issue.candidates ? { candidates: issue.candidates } : {}),
					availableOptions: activeOpts.map((o) => o.label)
				});
				validationErrors.push(
					issue.kind === 'ambiguous'
						? `La respuesta "${issue.rawValue}" es ambigua para "${group.name}".`
						: `La opción "${issue.rawValue}" no existe en "${group.name}".`
				);
			}

			if (chosen.length === 0 && !input && applyDefaults) {
				const def = activeOpts.find((o) => o.isDefault);
				if (def) chosen = [def];
			}

			if (chosen.length === 0) {
				if (group.required) {
					missingRequiredGroups.push(group.name);
					validationErrors.push(`Falta elegir una opción en "${group.name}".`);
				} else if (activeOpts.length > 0) {
					missingOptionalGroups.push(group.name);
				}
				continue;
			}

			const opt = chosen[0];
			if (group.priceMode === 'override') {
				priceOverride = opt.price;
			} else {
				optionsPriceDelta += opt.price;
			}

			if (group.stockMode === 'replace' && opt.stockComponents && opt.stockComponents.length > 0) {
				replacedBaseComponents = opt.stockComponents;
			} else if (opt.stockComponents && opt.stockComponents.length > 0) {
				additiveComponents.push(...opt.stockComponents);
			} else if (typeof opt.directCost === 'number' && opt.directCost >= 0) {
				if (group.priceMode === 'override' || group.stockMode === 'replace') {
					costOverride = opt.directCost;
				} else {
					optionsCostDelta += opt.directCost;
				}
			}

			selections.push({
				groupId: group.id,
				groupName: group.name,
				type: 'single_select',
				selectedOptions: [
					{
						optionId: opt.id,
						label: opt.label,
						price: opt.price,
						priceMode: group.priceMode
					}
				]
			});
			summaryParts.push(`${group.name}: ${opt.label}`);
		} else if (group.type === 'multi_select') {
			const activeOpts = group.options.filter((o) => o.isActive !== false);
			if (!group.required && (input?.skipped === true || isOptionalDeclineInput(input, activeOpts))) {
				selections.push({
					groupId: group.id,
					groupName: group.name,
					type: 'multi_select',
					skipped: true
				});
				continue;
			}

			const matchRes = matchChoicesForGroup(group.options, input);
			let chosen = matchRes.matched;

			for (const issue of matchRes.issues) {
				optionIssues.push({
					groupId: group.id,
					groupName: group.name,
					kind: issue.kind,
					rawValue: issue.rawValue,
					...(issue.candidates ? { candidates: issue.candidates } : {}),
					availableOptions: activeOpts.map((o) => o.label)
				});
				validationErrors.push(
					issue.kind === 'ambiguous'
						? `La respuesta "${issue.rawValue}" es ambigua para "${group.name}".`
						: `La opción "${issue.rawValue}" no existe en "${group.name}".`
				);
			}

			if (chosen.length === 0 && !input && applyDefaults) {
				chosen = activeOpts.filter((o) => o.isDefault);
			}

			const minReq = Math.max(group.required ? 1 : 0, group.minSelections ?? 0);
			if (chosen.length < minReq) {
				missingRequiredGroups.push(group.name);
				validationErrors.push(
					`En "${group.name}" debes elegir al menos ${minReq} opción(es).`
				);
			}
			if (group.maxSelections !== undefined && chosen.length > group.maxSelections) {
				validationErrors.push(
					`En "${group.name}" puedes elegir como máximo ${group.maxSelections} opción(es).`
				);
				chosen = chosen.slice(0, group.maxSelections);
			}

			if (chosen.length === 0) {
				if (!group.required && minReq === 0 && activeOpts.length > 0) {
					missingOptionalGroups.push(group.name);
				}
				continue;
			}

			for (const opt of chosen) {
				optionsPriceDelta += opt.price;
				if (opt.stockComponents && opt.stockComponents.length > 0) {
					additiveComponents.push(...opt.stockComponents);
				} else if (typeof opt.directCost === 'number' && opt.directCost >= 0) {
					optionsCostDelta += opt.directCost;
				}
			}

			selections.push({
				groupId: group.id,
				groupName: group.name,
				type: 'multi_select',
				selectedOptions: chosen.map((opt) => ({
					optionId: opt.id,
					label: opt.label,
					price: opt.price,
					priceMode: 'add'
				}))
			});
			summaryParts.push(`${group.name}: ${chosen.map((o) => o.label).join(', ')}`);
		} else if (group.type === 'text_input') {
			if (!group.required && (input?.skipped === true || isOptionalDeclineInput(input))) {
				selections.push({
					groupId: group.id,
					groupName: group.name,
					type: 'text_input',
					skipped: true
				});
				continue;
			}

			const rawText = (input?.textValue ?? input?.values?.[0] ?? '').trim();
			const finalText =
				group.maxLength && rawText.length > group.maxLength
					? rawText.slice(0, group.maxLength)
					: rawText;

			if (!finalText) {
				if (group.required) {
					missingRequiredGroups.push(group.name);
					validationErrors.push(`Falta completar "${group.name}".`);
				} else {
					missingOptionalGroups.push(group.name);
				}
				continue;
			}

			if (group.priceDelta && group.priceDelta > 0) {
				optionsPriceDelta += group.priceDelta;
			}

			selections.push({
				groupId: group.id,
				groupName: group.name,
				type: 'text_input',
				textValue: finalText
			});
			summaryParts.push(`${group.name}: ${finalText}`);
		}
	}

	const baseComponents = replacedBaseComponents ?? product.components ?? [];
	const mergedComponentsMap = new Map<string, number>();
	for (const comp of [...baseComponents, ...additiveComponents]) {
		if (!comp.itemId || comp.quantity <= 0) continue;
		mergedComponentsMap.set(
			comp.itemId,
			Number(((mergedComponentsMap.get(comp.itemId) ?? 0) + comp.quantity).toFixed(4))
		);
	}

	const resolvedComponents = Array.from(mergedComponentsMap.entries()).map(([itemId, quantity]) => ({
		itemId,
		quantity
	}));

	const effectiveUnitPrice = Math.max(
		0,
		Number(((priceOverride ?? product.salePrice) + optionsPriceDelta).toFixed(2))
	);
	const baseCost = product.estimatedRecipeCost ?? product.directCost ?? 0;
	const effectiveUnitCost = Math.max(
		0,
		Number(((costOverride ?? baseCost) + optionsCostDelta).toFixed(2))
	);

	return {
		configuration: {
			selections,
			resolvedComponents,
			priceOverride,
			optionsPriceDelta,
			costOverride,
			optionsCostDelta,
			summaryText: summaryParts.join(' · ')
		},
		effectiveUnitPrice,
		effectiveUnitCost,
		missingRequiredGroups,
		missingOptionalGroups,
		optionIssues,
		validationErrors
	};
}

/**
 * Formatea un grupo de opciones en Markdown estandarizado (una opción por línea) para el bot.
 */
export function formatOptionGroupForBot(group: ProductOptionGroup, currency = '$'): string {
	if (group.type === 'single_select') {
		const header = `**${group.name}** (${group.required ? 'requerido, elegí 1' : 'opcional, elegí 1'}):`;
		const lines = group.options
			.filter((o) => o.isActive !== false)
			.map((o) => {
				if (group.priceMode === 'override') {
					return `- ${o.label} — ${currency}${o.price.toLocaleString('es-AR')}`;
				}
				return `- ${o.label}${o.price > 0 ? ` (+${currency}${o.price.toLocaleString('es-AR')})` : ' (incluido)'}`;
			});
		return [header, ...lines].join('\n');
	}

	if (group.type === 'multi_select') {
		const parts: string[] = [group.required ? 'requerido' : 'opcional'];
		if (group.minSelections !== undefined && group.minSelections > 0) {
			parts.push(`mín. ${group.minSelections}`);
		}
		if (group.maxSelections !== undefined && group.maxSelections > 0) {
			parts.push(`máx. ${group.maxSelections}`);
		}
		const header = `**${group.name}** (${parts.join(', ')}):`;
		const lines = group.options
			.filter((o) => o.isActive !== false)
			.map(
				(o) =>
					`- ${o.label}${o.price > 0 ? ` (+${currency}${o.price.toLocaleString('es-AR')})` : ' (incluido)'}`
			);
		return [header, ...lines].join('\n');
	}

	const header = `**${group.name}** (${group.required ? 'requerido' : 'opcional'}):`;
	const detail = `- Indicá el texto deseado${group.placeholder ? ` (ej. ${group.placeholder})` : ''}${group.priceDelta && group.priceDelta > 0 ? ` (+${currency}${group.priceDelta.toLocaleString('es-AR')})` : ''}`;
	return `${header}\n${detail}`;
}

/**
 * Formatea todos los grupos habilitados de un producto en Markdown estandarizado.
 */
export function formatProductOptionsForBot(
	groups: ProductOptionGroup[],
	currency = '$'
): string {
	return groups
		.filter((g) => g.enabled !== false)
		.map((g) => formatOptionGroupForBot(g, currency))
		.join('\n');
}

export interface VariantDirectStockTarget {
	groupId: string;
	groupName: string;
	optionId: string;
	label: string;
	directStock: number;
}

function hasChoiceDirectStock(opt: ProductOptionChoice): boolean {
	return (
		(!opt.stockComponents || opt.stockComponents.length === 0) &&
		typeof opt.directStock === 'number' &&
		Number.isFinite(opt.directStock)
	);
}

/**
 * Indica si al menos una opción activa en los grupos habilitados controla stock directo propio.
 */
export function hasVariantDirectStockTracking(
	product: { optionGroups?: ProductOptionGroup[] | null } | null | undefined
): boolean {
	const groups = product?.optionGroups ?? [];
	for (const group of groups) {
		if (group.enabled === false || group.type === 'text_input') continue;
		for (const opt of group.options) {
			if (opt.isActive === false) continue;
			if (hasChoiceDirectStock(opt)) return true;
		}
	}
	return false;
}

/**
 * Resume el stock disponible agregado entre las variantes/opciones con stock directo.
 * Por cada grupo habilitado que tenga opciones con stock directo, suma el stock de sus opciones activas,
 * y devuelve el mínimo entre esos grupos (cuello de botella entre grupos independientes).
 */
export function getVariantDirectStockSummary(
	optionGroups: ProductOptionGroup[] | null | undefined
): number {
	if (!optionGroups || optionGroups.length === 0) return 0;
	let minGroupTotal = Infinity;
	let trackedGroups = 0;

	for (const group of optionGroups) {
		if (group.enabled === false || group.type === 'text_input') continue;
		let groupSum = 0;
		let hasTrackedOption = false;
		for (const opt of group.options) {
			if (opt.isActive === false) continue;
			if (!hasChoiceDirectStock(opt)) continue;
			hasTrackedOption = true;
			groupSum += Math.max(0, opt.directStock!);
		}
		if (hasTrackedOption) {
			trackedGroups++;
			if (groupSum < minGroupTotal) minGroupTotal = groupSum;
		}
	}

	if (trackedGroups === 0 || minGroupTotal === Infinity) return 0;
	return Math.max(0, Number(minGroupTotal.toFixed(4)));
}

/**
 * Obtiene las opciones seleccionadas en `configuration` que controlan stock directo propio.
 */
export function getSelectedOptionDirectStockTargets(
	optionGroups: ProductOptionGroup[] | null | undefined,
	configuration: OrderItemConfiguration | null | undefined
): VariantDirectStockTarget[] {
	if (!optionGroups || optionGroups.length === 0) return [];
	const selections = configuration?.selections ?? [];
	if (selections.length === 0) return [];

	const targets: VariantDirectStockTarget[] = [];
	for (const sel of selections) {
		if (sel.type === 'text_input' || !sel.selectedOptions?.length) continue;
		const group = optionGroups.find((g) => g.id === sel.groupId);
		if (!group || group.type === 'text_input') continue;

		for (const chosen of sel.selectedOptions) {
			const opt = group.options.find((o) => o.id === chosen.optionId);
			if (!opt || !hasChoiceDirectStock(opt)) continue;
			targets.push({
				groupId: group.id,
				groupName: group.name,
				optionId: opt.id,
				label: opt.label,
				directStock: Math.max(0, opt.directStock!)
			});
		}
	}
	return targets;
}

/**
 * Aplica un delta (+/-) al `directStock` de las opciones indicadas de forma inmutable.
 */
export function applyOptionDirectStockDelta(
	optionGroups: ProductOptionGroup[] | null | undefined,
	targets: Array<{ groupId: string; optionId: string }>,
	delta: number
): { nextOptionGroups: ProductOptionGroup[]; changed: boolean } {
	if (!optionGroups || optionGroups.length === 0 || targets.length === 0 || delta === 0) {
		return { nextOptionGroups: optionGroups ? [...optionGroups] : [], changed: false };
	}

	const targetKeys = new Set(targets.map((t) => `${t.groupId}:${t.optionId}`));
	let changed = false;

	const nextOptionGroups = optionGroups.map((group) => {
		if (group.type === 'text_input') return group;
		let groupChanged = false;
		const nextOptions = group.options.map((opt) => {
			if (!targetKeys.has(`${group.id}:${opt.id}`) || !hasChoiceDirectStock(opt)) {
				return opt;
			}
			groupChanged = true;
			changed = true;
			return {
				...opt,
				directStock: Math.max(0, Number((opt.directStock! + delta).toFixed(4)))
			};
		});
		return groupChanged ? { ...group, options: nextOptions } : group;
	});

	return { nextOptionGroups, changed };
}
