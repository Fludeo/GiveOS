import { describe, expect, it, vi } from 'vitest';
import { lazy } from './lazy';

describe('lazy()', () => {
	it('memoiza la instancia y ejecuta la fábrica una sola vez', () => {
		const factory = vi.fn(() => ({ id: Math.random() }));
		const dep = lazy('testDep', factory);

		expect(dep.isResolved()).toBe(false);
		const first = dep();
		const second = dep();

		expect(first).toBe(second);
		expect(factory).toHaveBeenCalledTimes(1);
		expect(dep.isResolved()).toBe(true);
	});

	it('permite resetear la instancia para re-evaluar en tests', () => {
		let count = 0;
		const dep = lazy('resettable', () => ++count);

		expect(dep()).toBe(1);
		dep.reset();
		expect(dep.isResolved()).toBe(false);
		expect(dep()).toBe(2);
	});

	it('detecta dependencias circulares en runtime con mensaje explícito', () => {
		let getB!: () => string;
		const getA = lazy('serviceA', () => getB());
		getB = lazy('serviceB', () => getA());

		expect(() => getA()).toThrow(/Dependencia circular detectada: serviceA -> serviceB -> serviceA/);
	});
});
