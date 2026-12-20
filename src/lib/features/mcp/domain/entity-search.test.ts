import { describe, expect, it } from 'vitest';
import { searchCandidatesBulk, type SearchCandidate } from './entity-search';

const customerCandidates: SearchCandidate[] = [
	{
		id: 'c1',
		entityType: 'customer',
		code: 'CLI-001',
		name: 'Juan Pérez',
		meta: { phone: '+54 9 11 4567-3456', phoneNormalized: '5491145673456', phoneLast4: '3456' }
	},
	{
		id: 'c2',
		entityType: 'customer',
		code: 'CLI-002',
		name: 'Juan Gómez',
		meta: { phone: '+54 9 11 5555-7890', phoneNormalized: '5491155557890', phoneLast4: '7890' }
	},
	{
		id: 'c3',
		entityType: 'customer',
		code: 'CLI-003',
		name: 'María López',
		meta: { phone: '+54 9 11 2233-4455', phoneNormalized: '5491122334455', phoneLast4: '4455' }
	}
];

describe('entity-search customer support', () => {
	it('finds customer by last 4 digits of phone', () => {
		const [res] = searchCandidatesBulk(['3456'], customerCandidates);
		expect(res.confidence).toBe('high');
		expect(res.matches[0]?.code).toBe('CLI-001');
	});

	it('disambiguates multiple similar names when digits are provided', () => {
		const [ambiguous] = searchCandidatesBulk(['Juan'], customerCandidates);
		expect(ambiguous.confidence).toBe('ambiguous');
		expect(ambiguous.matches.length).toBeGreaterThanOrEqual(2);

		const [resolved] = searchCandidatesBulk(['Juan 7890'], customerCandidates);
		expect(resolved.confidence).toBe('high');
		expect(resolved.matches[0]?.code).toBe('CLI-002');
	});
});
