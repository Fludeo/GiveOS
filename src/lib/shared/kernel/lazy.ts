export type Lazy<T> = (() => T) & {
	isResolved: () => boolean;
	reset: () => void;
};

const resolutionStack: string[] = [];

/**
 * Envuelve una fábrica en un singleton perezoso (lazy) con detección de ciclos.
 * Se evalúa una única vez al primer acceso y falla rápido si detecta A -> B -> A.
 */
export function lazy<T>(name: string, factory: () => T): Lazy<T> {
	let resolved = false;
	let instance: T;

	const getter = (() => {
		if (resolved) {
			return instance;
		}
		if (resolutionStack.includes(name)) {
			throw new Error(`[DI] Dependencia circular detectada: ${[...resolutionStack, name].join(' -> ')}`);
		}
		resolutionStack.push(name);
		try {
			instance = factory();
			resolved = true;
			return instance;
		} finally {
			resolutionStack.pop();
		}
	}) as Lazy<T>;

	getter.isResolved = () => resolved;
	getter.reset = () => {
		resolved = false;
		instance = undefined as unknown as T;
	};

	return getter;
}
