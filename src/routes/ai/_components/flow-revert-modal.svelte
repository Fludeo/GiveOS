<script lang="ts">
	import { enhance } from '$app/forms';
	import { Button } from '#lib/components/ui/button';
	import { ModalShell } from '#lib/components/ui/modal-shell';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import X from '@lucide/svelte/icons/x';

	interface Props {
		open: boolean;
		businessId: string;
		flowId: string;
		flowName: string;
		isReverting: boolean;
		onBeforeSubmit: () => void;
		onClose: () => void;
	}

	let {
		open,
		businessId,
		flowId,
		flowName,
		isReverting = $bindable(),
		onBeforeSubmit,
		onClose
	}: Props = $props();
</script>

<ModalShell
	{open}
	{onClose}
	closeDisabled={isReverting}
	size="md"
	ariaLabel="Confirmar volver a la versión publicada"
	panelClass="shadow-xl"
>
	<div class="overflow-y-auto p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5 space-y-4">
		<div class="flex items-start justify-between gap-2">
			<div class="flex items-center gap-2">
				<div class="flex size-8 items-center justify-center rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400">
					<RotateCcw class="size-4" />
				</div>
				<div>
					<h3 class="text-sm font-bold text-foreground">¿Volver a la versión publicada?</h3>
					<p class="text-[11px] text-muted-foreground">
						Flujo "{flowName}"
					</p>
				</div>
			</div>
			<Button
				type="button"
				size="icon"
				variant="ghost"
				class="size-8 text-muted-foreground hover:text-foreground cursor-pointer"
				onclick={onClose}
				aria-label="Cerrar"
			>
				<X class="size-4" />
			</Button>
		</div>

		<p class="text-xs text-muted-foreground leading-relaxed">
			Se descartarán todos los cambios del borrador actual y el editor volverá exactamente a la última versión publicada en producción. Esta acción no se puede deshacer.
		</p>

		<form
			method="POST"
			action="?/discardDraft"
			use:enhance={() => {
				onBeforeSubmit();
				isReverting = true;
				return async ({ update }) => {
					await update();
					isReverting = false;
					onClose();
				};
			}}
			class="flex items-center justify-end gap-2 pt-1"
		>
			<input type="hidden" name="businessId" value={businessId} />
			<input type="hidden" name="flowId" value={flowId} />
			<Button
				type="button"
				variant="outline"
				size="sm"
				class="h-10 sm:h-8 text-xs cursor-pointer"
				disabled={isReverting}
				onclick={onClose}
			>
				Cancelar
			</Button>
			<Button
				type="submit"
				size="sm"
				variant="destructive"
				disabled={isReverting}
				class="h-10 sm:h-8 gap-1.5 text-xs font-semibold cursor-pointer"
			>
				<RotateCcw class="size-3.5" />
				<span>{isReverting ? 'Restaurando...' : 'Sí, volver al publicado'}</span>
			</Button>
		</form>
	</div>
</ModalShell>
