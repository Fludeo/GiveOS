<script lang="ts">
	import { enhance } from '$app/forms';
	import type { AgentFlowState } from '#lib/features/ai/domain/agent-flow.entity';
	import { Card, CardContent, CardHeader, CardTitle } from '#lib/components/ui/card';
	import { Button } from '#lib/components/ui/button';
	import { HoldConfirmButton } from '#lib/components/ui/hold-confirm-button';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import Bot from '@lucide/svelte/icons/bot';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import X from '@lucide/svelte/icons/x';

	interface Props {
		businessId: string;
		flowId: string;
		draftName: string;
		draftDescription: string;
		draftIsDefault: boolean;
		draftInitialStateId: string;
		draftStates: AgentFlowState[];
		hasSavedDraftPendingPublish: boolean;
		isDeletingFlow: boolean;
		onClose: () => void;
		onDeleted: () => void | Promise<void>;
	}

	let {
		businessId,
		flowId,
		draftName = $bindable(),
		draftDescription = $bindable(),
		draftIsDefault = $bindable(),
		draftInitialStateId = $bindable(),
		draftStates,
		hasSavedDraftPendingPublish,
		isDeletingFlow = $bindable(),
		onClose,
		onDeleted
	}: Props = $props();
</script>

<Card class="border-border shadow-xs shrink-0 max-h-[50dvh] overflow-y-auto">
	<CardHeader class="p-4 pb-3 border-b border-border/60">
		<div class="flex flex-wrap items-center justify-between gap-2">
			<div class="flex items-center gap-2">
				<Bot class="size-4.5 text-primary" />
				<CardTitle class="text-sm sm:text-base font-bold">Configuración del Flujo</CardTitle>
			</div>
			<div class="flex flex-wrap items-center gap-2">
				<label class="inline-flex items-center gap-1.5 rounded-lg border border-border bg-muted/20 px-2.5 py-1.5 text-xs font-medium cursor-pointer">
					<input
						type="checkbox"
						bind:checked={draftIsDefault}
						class="size-4 accent-amber-500"
					/>
					<span>Flujo inicial</span>
				</label>
				<Button
					type="button"
					variant="ghost"
					size="icon"
					class="size-8"
					onclick={onClose}
					aria-label="Cerrar configuración"
				>
					<X class="size-4" />
				</Button>
			</div>
		</div>
	</CardHeader>
	<CardContent class="p-4 space-y-4">
		<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
			<div class="space-y-1.5">
				<Label for="flow-name" class="text-xs font-semibold">Nombre del flujo</Label>
				<Input
					id="flow-name"
					bind:value={draftName}
					class="h-10 sm:h-9 text-base sm:text-sm font-medium"
					required
				/>
			</div>
			<div class="space-y-1.5">
				<Label for="flow-initial-state" class="text-xs font-semibold">Estado inicial</Label>
				<select
					id="flow-initial-state"
					bind:value={draftInitialStateId}
					class="flex h-10 sm:h-9 w-full rounded-md border border-input bg-background px-2.5 text-base sm:text-xs shadow-2xs"
				>
					{#each draftStates as st (st.id)}
						<option value={st.id}>{st.name}</option>
					{/each}
				</select>
			</div>
			<div class="sm:col-span-2 space-y-1.5">
				<Label for="flow-desc" class="text-xs font-semibold">Descripción (opcional)</Label>
				<Input
					id="flow-desc"
					bind:value={draftDescription}
					placeholder="Ej. Flujo principal para pedidos estándar y consultas"
					class="h-10 sm:h-9 text-base sm:text-xs"
				/>
			</div>
		</div>

		<!-- Acciones del flujo (duplicar solo está disponible desde la vista de tarjetas) -->
		<div class="flex flex-wrap items-center justify-end gap-2 border-t border-border/60 pt-3">
			{#if hasSavedDraftPendingPublish}
				<form method="POST" action="?/discardDraft" use:enhance>
					<input type="hidden" name="businessId" value={businessId} />
					<input type="hidden" name="flowId" value={flowId} />
					<HoldConfirmButton
						submit
						variant="ghost"
						size="sm"
						durationMs={1000}
						hintLabel="Mantené..."
						class="h-9 sm:h-8 text-xs text-muted-foreground hover:text-destructive gap-1.5"
						title="Mantené presionado para descartar el borrador"
					>
						<RotateCcw class="size-3.5" />
						<span>Descartar borrador</span>
					</HoldConfirmButton>
				</form>
			{/if}

			<form
				method="POST"
				action="?/deleteFlow"
				use:enhance={() => {
					isDeletingFlow = true;
					return async ({ result, update }) => {
						await update();
						isDeletingFlow = false;
						if (result.type === 'success') {
							onClose();
							await onDeleted();
						}
					};
				}}
			>
				<input type="hidden" name="businessId" value={businessId} />
				<input type="hidden" name="flowId" value={flowId} />
				<HoldConfirmButton
					submit
					variant="ghost"
					size="sm"
					disabled={isDeletingFlow}
					loading={isDeletingFlow}
					class="h-9 sm:h-8 text-xs gap-1.5"
					title="Mantené presionado para eliminar este flujo y sus estados"
				>
					<Trash2 class="size-3.5" />
					<span>{isDeletingFlow ? 'Eliminando...' : 'Eliminar flujo'}</span>
				</HoldConfirmButton>
			</form>
		</div>
	</CardContent>
</Card>
