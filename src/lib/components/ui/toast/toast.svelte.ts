import { untrack } from 'svelte';

export type ToastVariant = 'success' | 'error' | 'warning' | 'info';

export interface ToastItem {
	id: string;
	variant: ToastVariant;
	title: string;
	description?: string;
	durationMs: number;
}

const GENERIC_FORM_TOAST_TITLES = new Set([
	'Acción completada',
	'No se pudo completar la acción'
]);

class ToastStore {
	items = $state<ToastItem[]>([]);

	add(variant: ToastVariant, title: string, description?: string, durationMs = 6000) {
		const normalizedDesc = description?.trim();
		let skippedExistingId: string | null = null;
		const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
		const item: ToastItem = { id, variant, title, description, durationMs };

		untrack(() => {
			if (normalizedDesc) {
				const sameMessage = this.items.find(
					(t) => t.variant === variant && t.description?.trim() === normalizedDesc
				);
				// Si ya hay un toast más específico con el mismo mensaje, ignorar el genérico del toaster global
				if (
					sameMessage &&
					GENERIC_FORM_TOAST_TITLES.has(title) &&
					!GENERIC_FORM_TOAST_TITLES.has(sameMessage.title)
				) {
					skippedExistingId = sameMessage.id;
					return;
				}
			}

			// Evitar duplicados (idénticos o mismo mensaje/variante) y limitar a máximo 4 en pantalla
			const filtered = this.items.filter((t) => {
				if (t.variant !== variant) return true;
				if (normalizedDesc && t.description?.trim() === normalizedDesc) return false;
				return !(t.title === title && t.description === description);
			});
			this.items = [...filtered.slice(-3), item];
		});

		if (skippedExistingId) {
			return skippedExistingId;
		}

		if (durationMs > 0 && typeof window !== 'undefined') {
			setTimeout(() => {
				this.dismiss(id);
			}, durationMs);
		}
		return id;
	}

	success(title: string, description?: string) {
		return this.add('success', title, description, 6000);
	}

	error(title: string, description?: string) {
		return this.add('error', title, description, 9000);
	}

	warning(title: string, description?: string) {
		return this.add('warning', title, description, 7500);
	}

	info(title: string, description?: string) {
		return this.add('info', title, description, 6000);
	}

	dismiss(id: string) {
		untrack(() => {
			this.items = this.items.filter((t) => t.id !== id);
		});
	}
}

export const toast = new ToastStore();
