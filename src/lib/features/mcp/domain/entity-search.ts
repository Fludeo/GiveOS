export type SearchableEntityType = 'item' | 'sales_product' | 'order' | 'customer';

export type SearchConfidence = 'exact' | 'high' | 'ambiguous' | 'none';

export interface SearchCandidate {
	id: string;
	entityType: SearchableEntityType;
	code: string;
	name: string;
	/** Metadatos compactos útiles para el agente sin inflar tokens */
	meta?: Record<string, string | number | boolean | null | undefined>;
}

export interface SearchMatch {
	entityType: SearchableEntityType;
	code: string;
	name: string;
	score: number;
	meta?: Record<string, string | number | boolean | null | undefined>;
}

export interface BulkSearchQueryResult {
	query: string;
	confidence: SearchConfidence;
	matches: SearchMatch[];
}

/**
 * Normaliza texto para comparación insensible a mayúsculas, tildes y puntuación.
 */
export function normalizeSearchText(text: string): string {
	return text
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/[^a-z0-9\s]/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

function getBigrams(str: string): Set<string> {
	const set = new Set<string>();
	const compact = str.replace(/\s+/g, '');
	if (compact.length < 2) {
		if (compact.length === 1) set.add(compact);
		return set;
	}
	for (let i = 0; i < compact.length - 1; i++) {
		set.add(compact.slice(i, i + 2));
	}
	return set;
}

function diceSimilarity(a: string, b: string): number {
	if (!a || !b) return 0;
	if (a === b) return 1;
	const bigramsA = getBigrams(a);
	const bigramsB = getBigrams(b);
	if (bigramsA.size === 0 || bigramsB.size === 0) return 0;
	let intersection = 0;
	for (const bg of bigramsA) {
		if (bigramsB.has(bg)) intersection++;
	}
	return (2 * intersection) / (bigramsA.size + bigramsB.size);
}

/**
 * Calcula un puntaje [0..1] entre una consulta del usuario y un candidato (id, código o nombre).
 */
export function scoreCandidate(rawQuery: string, candidate: SearchCandidate): number {
	const qTrim = rawQuery.trim();
	if (!qTrim) return 0;

	// Coincidencia exacta por ID o código
	if (
		candidate.id.toLowerCase() === qTrim.toLowerCase() ||
		candidate.code.toLowerCase() === qTrim.toLowerCase()
	) {
		return 1;
	}

	// Coincidencia por teléfono cuando el candidato tiene phoneNormalized / phone
	const candidatePhoneDigits = String(
		candidate.meta?.phoneNormalized ?? candidate.meta?.phone ?? ''
	).replace(/\D/g, '');
	const queryDigits = qTrim.replace(/\D/g, '');
	let phoneScore = 0;
	if (candidatePhoneDigits && queryDigits.length >= 3) {
		if (candidatePhoneDigits === queryDigits) {
			phoneScore = 1;
		} else if (candidatePhoneDigits.endsWith(queryDigits)) {
			phoneScore = 0.95;
		} else if (candidatePhoneDigits.includes(queryDigits)) {
			phoneScore = 0.88;
		}
	}

	const qTextOnly = qTrim.replace(/\d+/g, ' ').trim();
	if (phoneScore > 0 && !qTextOnly) {
		return phoneScore;
	}

	const q = normalizeSearchText(qTrim);
	const name = normalizeSearchText(candidate.name);
	const code = normalizeSearchText(candidate.code);

	if (!q || !name) return 0;
	if (q === name || q === code) return 1;

	// Prefijo o subcadena directa
	if (name.startsWith(q)) {
		const coverage = Math.min(1, q.length / name.length);
		return Number((0.86 + coverage * 0.1).toFixed(3));
	}
	if (name.includes(q)) {
		const coverage = Math.min(1, q.length / name.length);
		return Number((0.76 + coverage * 0.12).toFixed(3));
	}
	if (q.includes(name) && name.length >= 3) {
		const coverage = Math.min(1, name.length / q.length);
		return Number((0.72 + coverage * 0.14).toFixed(3));
	}

	// Coincidencia por tokens (soporta palabras parciales y errores de tipeo por palabra)
	const qTokens = q.split(' ').filter((t) => t.length >= 2);
	const nameTokens = name.split(' ').filter((t) => t.length >= 2);

	let tokenScore = 0;
	if (qTokens.length > 0 && nameTokens.length > 0) {
		let matchedSum = 0;
		for (const qt of qTokens) {
			let bestForToken = 0;
			for (const nt of nameTokens) {
				if (nt === qt) {
					bestForToken = 1;
					break;
				}
				if (nt.startsWith(qt) || qt.startsWith(nt)) {
					bestForToken = Math.max(bestForToken, 0.85);
				} else {
					const sim = diceSimilarity(qt, nt);
					if (sim >= 0.55) {
						bestForToken = Math.max(bestForToken, sim * 0.85);
					}
				}
			}
			matchedSum += bestForToken;
		}
		const queryRecall = matchedSum / qTokens.length;
		const lengthPenalty = Math.min(1, qTokens.length / Math.max(1, nameTokens.length));
		tokenScore = queryRecall * (0.78 + 0.12 * lengthPenalty);
	}

	// Similitud global de bigramas (captura typos en palabras pegadas)
	const globalDice = diceSimilarity(q, name) * 0.85;
	const textScore = Number(Math.max(tokenScore, globalDice).toFixed(3));

	if (phoneScore > 0) {
		// Si la consulta mezcla nombre y dígitos (ej. "Juan 3456"), combinar ambos
		const qTextNorm = normalizeSearchText(qTextOnly);
		if (qTextNorm) {
			const nameOnlyScore = scoreCandidate(qTextNorm, candidate);
			if (nameOnlyScore >= 0.45) {
				return Number(Math.min(1, 0.55 * nameOnlyScore + 0.45 * phoneScore + 0.05).toFixed(3));
			}
		}
		return phoneScore;
	}

	return textScore;
}

const MIN_MATCH_SCORE = 0.42;

/**
 * Ejecuta búsqueda fuzzy en lote para múltiples consultas contra una lista de candidatos.
 * Clasifica cada consulta en: 'exact', 'high', 'ambiguous' o 'none'.
 */
export function searchCandidatesBulk(
	queries: string[],
	candidates: SearchCandidate[],
	limitPerQuery: number = 5
): BulkSearchQueryResult[] {
	const safeLimit = Math.max(1, Math.min(10, Math.floor(limitPerQuery || 5)));

	return queries.map((rawQuery) => {
		const query = String(rawQuery ?? '').trim();
		if (!query) {
			return { query: '', confidence: 'none', matches: [] };
		}

		const scored: SearchMatch[] = [];
		for (const cand of candidates) {
			const score = scoreCandidate(query, cand);
			if (score >= MIN_MATCH_SCORE) {
				scored.push({
					entityType: cand.entityType,
					code: cand.code,
					name: cand.name,
					score,
					...(cand.meta ? { meta: cand.meta } : {})
				});
			}
		}

		scored.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
		const matches = scored.slice(0, safeLimit);

		if (matches.length === 0) {
			return { query, confidence: 'none', matches: [] };
		}

		const top = matches[0];
		const second = matches[1];

		let confidence: SearchConfidence;
		if (top.score >= 0.99 && (!second || second.score < 0.99)) {
			confidence = 'exact';
		} else if (top.score >= 0.78 && (!second || top.score - second.score >= 0.14)) {
			confidence = 'high';
		} else {
			confidence = 'ambiguous';
		}

		return { query, confidence, matches };
	});
}
