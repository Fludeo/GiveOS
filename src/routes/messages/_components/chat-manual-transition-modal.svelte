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
		onConfirm: (transitionId: string, values?: Record<string, string>) => Promise<boolean>;
	} = $props();

	const hasInputFields = $derived(Boolean(pendingManualTransition?.inputFields?.length));
	const activeActions = $derived(
		(pendingManualTransition?.actions ?? []).filter((a) => a.enabled !== false)
	);
	const hasCommitDraft = $derived(activeActions.some((a) => a.type === 'commit_draft'));
	const hasDiscardDraft = $derived(activeActions.some((a) => a.type === 'discard_draft'));
	const hasResetFlow = $derived(activeActions.some((a) => a.type === 'reset_flow'));

	const ACTION_SUMMARIES: Record<string, string> = {
		commit_draft: 'Confirmará el borrador actual como pedido.',
		discard_draft: 'Descartará el borrador de pedido activo.',
		resume_bot: 'Reanudará el bot automático en este chat.',
		pause_bot: 'Pausará el bot automático en este chat.',
		notify: 'Enviará una notificación al equipo.',
		log_event: 'Registrará un evento en el historial del chat.'
	};

	const effectSummary = $derived.by(() => {
		const tr = pendingManualTransition;
		if (!tr || hasInputFields) return [] as string[];
		const items: string[] = [];
		if (hasResetFlow) {
			items.push('Reiniciará el flujo al estado inicial.');
		} else if (tr.targetType === 'flow') {
			items.push(`Pasará la conversación al flujo "${tr.targetName}".`);
		} else {
			items.push(`Avanzará el estado a "${tr.targetName}".`);
		}
		const seenTypes = new Set<string>();
		for (const action of activeActions) {
			if (action.type === 'reset_flow' || seenTypes.has(action.type)) continue;
			const desc = ACTION_SUMMARIES[action.type];
			if (desc) {
				seenTypes.add(action.type);
				items.push(desc);
			}
		}
		if (tr.hasReplyMessage) {
			items.push('Enviará el mensaje de respuesta configurado al cliente.');
		} else if (!hasResetFlow && tr.autoRespond) {
			items.push('El bot responderá automáticamente si no está pausado.');
		}
		return items;
	});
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
				const ok = await onConfirm(
					pendingManualTransition.id,
					hasInputFields ? manualTransitionValues : undefined
				);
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
						{#if hasResetFlow}
							Reiniciar flujo al estado inicial
						{:else if pendingManualTransition.targetType === 'flow'}
							Pasar al flujo: <strong>{pendingManualTransition.targetName}</strong>
						{:else}
							Avanzar a: <strong>{pendingManualTransition.targetName}</strong>
						{/if}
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
				{#if hasInputFields}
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
				{:else}
					<p class="text-xs text-foreground">
						¿Confirmás ejecutar esta acción en este chat?
					</p>
					{#if effectSummary.length > 0}
						<ul
							class="rounded-lg border border-border bg-muted/30 p-3 space-y-1.5 text-xs text-muted-foreground list-disc pl-6"
						>
							{#each effectSummary as item (item)}
								<li>{item}</li>
							{/each}
						</ul>
					{/if}
				{/if}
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
					class="h-10 sm:h-8 {hasCommitDraft
						? 'bg-emerald-600 hover:bg-emerald-700 text-white'
						: hasDiscardDraft
							? 'bg-destructive hover:bg-destructive/90 text-destructive-foreground'
							: 'bg-violet-600 hover:bg-violet-700 text-white'}"
				>
					{#if isAdvancingFlow === pendingManualTransition.id}
						<Loader2 class="size-3.5 mr-1.5 animate-spin" />
					{/if}
					{hasInputFields ? 'Confirmar y avanzar' : 'Confirmar'}
				</Button>
			</div>
		</form>
	{/if}
</ModalShell>
