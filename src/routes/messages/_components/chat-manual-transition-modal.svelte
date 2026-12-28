<script lang="ts">
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { ModalShell } from '#lib/components/ui/modal-shell';
	import Loader2 from '@lucide/svelte/icons/loader-2';
	import X from '@lucide/svelte/icons/x';
	import type { ChatFlowManualTransition } from '#lib/features/messaging/domain/chat.entity';

	let {
		pendingManualTransition = $bindable<ChatFlowManualTransition | null>(null),
		manualTransitionValues = $bindable<Record<string, string>>({}),
		isAdvancingFlow,
		onConfirm
	}: {
		pendingManualTransition: ChatFlowManualTransition | null;
		manualTransitionValues: Record<string, string>;
		isAdvancingFlow: string | null;
		onConfirm: (transitionId: string, values: Record<string, string>) => Promise<boolean>;
	} = $props();
</script>

<ModalShell
	open={Boolean(pendingManualTransition)}
	onClose={() => (pendingManualTransition = null)}
	closeDisabled={isAdvancingFlow !== null}
	size="md"
	panelClass="shadow-xl"
>
	{#if pendingManualTransition}
		<form
			onsubmit={async (e) => {
				e.preventDefault();
				if (!pendingManualTransition) return;
				const ok = await onConfirm(pendingManualTransition.id, manualTransitionValues);
				if (ok) {
					pendingManualTransition = null;
					manualTransitionValues = {};
				}
			}}
			class="flex min-h-0 flex-1 flex-col"
		>
			<div class="flex items-center justify-between gap-2 border-b border-border px-5 py-4">
				<div>
					<h3 class="text-sm font-bold text-foreground">{pendingManualTransition.label}</h3>
					<p class="text-[11px] text-muted-foreground">
						Avanzar a: <strong>{pendingManualTransition.targetName}</strong>
					</p>
				</div>
				<Button
					type="button"
					variant="ghost"
					size="icon"
					class="size-9 sm:size-8"
					disabled={isAdvancingFlow !== null}
					onclick={() => (pendingManualTransition = null)}
					aria-label="Cerrar"
				>
					<X class="size-4" />
				</Button>
			</div>

			<div class="flex-1 overflow-y-auto p-5 space-y-3">
				{#each pendingManualTransition.inputFields ?? [] as field (field.key)}
					<div class="space-y-1">
						<label
							for={`manual-field-${field.key}`}
							class="block text-xs font-semibold text-foreground"
						>
							{field.label}{field.required ? ' *' : ''}
						</label>
						<Input
							id={`manual-field-${field.key}`}
							type={field.applyToDraftUnitPrice ? 'number' : 'text'}
							step={field.applyToDraftUnitPrice ? 'any' : undefined}
							min={field.applyToDraftUnitPrice ? '0' : undefined}
							required={field.required === true}
							placeholder={field.placeholder ?? ''}
							value={manualTransitionValues[field.key] ?? ''}
							oninput={(e) => {
								manualTransitionValues = {
									...manualTransitionValues,
									[field.key]: e.currentTarget.value
								};
							}}
						/>
						{#if field.applyToDraftUnitPrice}
							<p class="text-[10px] text-muted-foreground">
								Este valor actualizará y bloqueará el precio unitario en el borrador del pedido.
							</p>
						{/if}
					</div>
				{/each}
			</div>

			<div class="flex items-center justify-end gap-2 border-t border-border bg-muted/20 px-5 pt-3.5 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:py-3.5">
				<Button
					type="button"
					variant="outline"
					size="sm"
					class="h-10 sm:h-8"
					disabled={isAdvancingFlow !== null}
					onclick={() => (pendingManualTransition = null)}
				>
					Cancelar
				</Button>
				<Button
					type="submit"
					size="sm"
					disabled={isAdvancingFlow !== null}
					class="h-10 sm:h-8 bg-violet-600 hover:bg-violet-700 text-white"
				>
					{#if isAdvancingFlow === pendingManualTransition.id}
						<Loader2 class="size-3.5 mr-1.5 animate-spin" />
					{/if}
					Confirmar y avanzar
				</Button>
			</div>
		</form>
	{/if}
</ModalShell>
