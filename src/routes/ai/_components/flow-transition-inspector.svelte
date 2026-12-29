<script lang="ts">
	import type { AgentFlowState } from '#lib/features/ai/domain/agent-flow.entity';
	import type { NotificationTopic } from '#lib/features/notifications/domain/notification-topic.entity';
	import { Button } from '#lib/components/ui/button';
	import { HoldConfirmButton } from '#lib/components/ui/hold-confirm-button';
	import { Label } from '#lib/components/ui/label';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import GitBranch from '@lucide/svelte/icons/git-branch';
	import Power from '@lucide/svelte/icons/power';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import X from '@lucide/svelte/icons/x';
	import FlowActionListEditor from './flow-action-list-editor.svelte';
	import FlowWireInspector from './flow-wire-inspector.svelte';
	import FlowTransitionManualFields from './flow-transition-manual-fields.svelte';
	import FlowTransitionDeterministicFields from './flow-transition-deterministic-fields.svelte';
	import type { SelectedWire, TransitionBlock } from './flow-canvas.types';

	interface Props {
		selectedWire: SelectedWire | null;
		selectedBlock: TransitionBlock | null;
		canToggleBlockEnabled?: boolean;
		toggleBlockDisabledReason?: string;
		wireBlock: TransitionBlock | null;
		states: AgentFlowState[];
		otherFlows: Array<{ id: string; name: string }>;
		businessId?: string;
		notificationTopics?: NotificationTopic[];
		onTopicCreated?: (topic: NotificationTopic) => void;
		definedVariableKeys?: string[];
		onClose: () => void;
		onDisconnectWire: () => void;
		onSelectBlockFromWire: (blockId: string) => void;
		onDeleteBlock: (blockId: string) => void;
		onToggleBlockEnabled: (blockId: string) => void;
		onUpdateBlock: (blockId: string, updater: (b: TransitionBlock) => TransitionBlock) => void;
		onToggleBlockSource: (blockId: string, stateId: string) => void;
		onSetBlockTargetEncoded: (blockId: string, encoded: string) => void;
	}

	let {
		selectedWire,
		selectedBlock,
		canToggleBlockEnabled = true,
		toggleBlockDisabledReason,
		wireBlock,
		states,
		otherFlows,
		businessId = '',
		notificationTopics = [],
		onTopicCreated,
		definedVariableKeys = [],
		onClose,
		onDisconnectWire,
		onSelectBlockFromWire,
		onDeleteBlock,
		onToggleBlockEnabled,
		onUpdateBlock,
		onToggleBlockSource,
		onSetBlockTargetEncoded
	}: Props = $props();

	function encodeTarget(targetType: 'state' | 'flow' | null, targetId: string): string {
		if (!targetType || !targetId) return '';
		return `${targetType}:${targetId}`;
	}
</script>

{#if selectedWire}
	<FlowWireInspector
		wire={selectedWire}
		{wireBlock}
		{states}
		{otherFlows}
		{onClose}
		{onDisconnectWire}
		{onSelectBlockFromWire}
	/>
{:else if selectedBlock}
	{@const block = selectedBlock}
	<div class="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
		<div class="flex items-center gap-2">
			<GitBranch class="size-4 text-primary" />
			<h4 class="text-sm font-bold text-foreground">Bloque de Transición</h4>
		</div>
		<div class="flex items-center gap-1">
			<HoldConfirmButton
				size="icon"
				variant="subtle"
				durationMs={1000}
				class="size-7"
				title="Mantené presionado para eliminar transición"
				aria-label="Eliminar transición"
				onConfirm={() => onDeleteBlock(block.id)}
			>
				<Trash2 class="size-3.5" />
			</HoldConfirmButton>
			<Button
				type="button"
				size="icon"
				variant="ghost"
				class="size-7 text-muted-foreground hover:text-foreground cursor-pointer"
				onclick={onClose}
			>
				<X class="size-4" />
			</Button>
		</div>
	</div>

	<div class="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
		<div class="flex items-center justify-between gap-2 rounded-xl border p-2.5 {block.enabled
			? 'border-emerald-500/30 bg-emerald-500/5'
			: 'border-dashed border-muted-foreground/50 bg-muted/30'}">
			<div class="min-w-0">
				<span class="block text-xs font-semibold text-foreground">
					{block.enabled ? 'Transición activa' : 'Transición deshabilitada'}
				</span>
				<span class="block text-[10px] text-muted-foreground">
					{block.enabled
						? 'Se evalúa y envía al bot cuando corresponde.'
						: 'Ignorada por completo: no se evalúa ni se envía al prompt.'}
				</span>
			</div>
			<button
				type="button"
				disabled={!canToggleBlockEnabled}
				onclick={() => {
					if (canToggleBlockEnabled) onToggleBlockEnabled(block.id);
				}}
				title={!canToggleBlockEnabled ? toggleBlockDisabledReason : undefined}
				class="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-semibold transition-colors {!canToggleBlockEnabled
					? 'border-border bg-muted text-muted-foreground opacity-50 cursor-not-allowed'
					: block.enabled
						? 'border-emerald-500/50 bg-emerald-600 text-white hover:opacity-90 cursor-pointer'
						: 'border-border bg-background text-muted-foreground hover:text-foreground cursor-pointer'}"
			>
				<Power class="size-3" />
				<span>{block.enabled ? 'Activa' : 'Inactiva'}</span>
			</button>
		</div>

		{#if !canToggleBlockEnabled && toggleBlockDisabledReason}
			<p class="text-[11px] text-muted-foreground px-1">
				{toggleBlockDisabledReason}
			</p>
		{/if}

		<div class="space-y-1.5">
			<Label class="text-xs font-semibold">Tipo de transición</Label>
			<div class="inline-flex w-full rounded-lg border border-border bg-background p-0.5 gap-0.5">
				<button
					type="button"
					onclick={() =>
						onUpdateBlock(block.id, (b) => ({
							...b,
							mode: 'ai',
							matchType: undefined,
							patterns: undefined,
							buttonLabel: undefined,
							autoRespond: undefined
						}))}
					class="flex-1 rounded-md py-1 text-[11px] font-semibold transition-colors cursor-pointer {block.mode !== 'deterministic' && block.mode !== 'manual'
						? 'bg-primary text-primary-foreground'
						: 'text-muted-foreground hover:text-foreground'}"
				>
					IA
				</button>
				<button
					type="button"
					onclick={() =>
						onUpdateBlock(block.id, (b) => ({
							...b,
							mode: 'deterministic',
							matchType: b.matchType ?? 'exact',
							patterns: b.patterns ?? [],
							buttonLabel: undefined,
							autoRespond: undefined
						}))}
					class="flex-1 rounded-md py-1 text-[11px] font-semibold transition-colors cursor-pointer {block.mode === 'deterministic'
						? 'bg-emerald-600 text-white'
						: 'text-muted-foreground hover:text-foreground'}"
				>
					Determinista
				</button>
				<button
					type="button"
					onclick={() =>
						onUpdateBlock(block.id, (b) => ({
							...b,
							mode: 'manual',
							matchType: undefined,
							patterns: undefined,
							buttonLabel: b.buttonLabel ?? '',
							autoRespond: b.autoRespond !== false
						}))}
					class="flex-1 rounded-md py-1 text-[11px] font-semibold transition-colors cursor-pointer {block.mode === 'manual'
						? 'bg-violet-600 text-white'
						: 'text-muted-foreground hover:text-foreground'}"
				>
					Manual
				</button>
			</div>
		</div>

		{#if block.mode === 'manual'}
			<FlowTransitionManualFields
				{block}
				onUpdate={(updater) => onUpdateBlock(block.id, updater)}
			/>
		{:else if block.mode === 'deterministic'}
			<FlowTransitionDeterministicFields
				{block}
				onUpdate={(updater) => onUpdateBlock(block.id, updater)}
			/>
		{/if}

		<!-- Acciones programáticas al disparar la transición (disponibles en IA, Determinista y Manual) -->
		<details class="group rounded-xl border border-sky-500/30 bg-sky-500/5 p-3">
			<summary class="flex items-center justify-between gap-2 cursor-pointer list-none select-none [&::-webkit-details-marker]:hidden">
				<span class="text-[11px] font-semibold text-foreground">
					Acciones al disparar ({(block.actions ?? []).length})
				</span>
				<ChevronDown class="size-3.5 text-muted-foreground transition-transform group-open:rotate-180" />
			</summary>
			<div class="pt-2">
				<FlowActionListEditor
					actions={block.actions ?? []}
					allowedTypes={[
						'commit_draft',
						'discard_draft',
						'log_event',
						'notify',
						'pause_bot',
						'resume_bot',
						'set_variables',
						'reset_flow'
					]}
					onChange={(next) => onUpdateBlock(block.id, (b) => ({ ...b, actions: next }))}
					emptyText="Sin acciones al disparar esta transición."
					helperText="Se ejecutan antes de pasar al siguiente estado. Si crear pedido falla, la transición no avanza."
					{businessId}
					{notificationTopics}
					{onTopicCreated}
					definedVariableKeys={Array.from(
						new Set([
							...definedVariableKeys,
							...(block.inputFields ?? []).map((f) => f.key.trim()).filter(Boolean)
						])
					)}
					includeMessageVariable={block.mode !== 'manual'}
				/>
			</div>
		</details>

		<div class="space-y-1.5">
			<Label for="inspector-block-when" class="text-xs font-semibold">
				{block.mode === 'deterministic'
					? 'Etiqueta / descripción de la regla'
					: block.mode === 'manual'
						? 'Descripción interna (opcional si pusiste etiqueta)'
						: 'Condición para disparar la transición'}
			</Label>
			<textarea
				id="inspector-block-when"
				value={block.when}
				oninput={(e) => {
					const val = e.currentTarget.value;
					onUpdateBlock(block.id, (b) => ({ ...b, when: val }));
				}}
				rows="3"
				class="flex w-full rounded-md border border-input bg-background px-3 py-2 text-xs shadow-2xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
				placeholder="Ej. Cuando el cliente confirma productos y quiere pasar al pago."
			></textarea>
		</div>

		<details class="group rounded-xl border border-border bg-muted/20 p-3">
			<summary class="flex items-center justify-between gap-2 cursor-pointer list-none select-none [&::-webkit-details-marker]:hidden">
				<span class="font-semibold text-foreground">
					Estados de origen ({block.sourceStateIds.length})
				</span>
				<ChevronDown class="size-3.5 text-muted-foreground transition-transform group-open:rotate-180" />
			</summary>
			<div class="pt-2 space-y-2">
				<p class="text-[11px] text-muted-foreground">
					Puedes conectar 1 o varios estados a esta transición (también arrastrando en el mapa).
				</p>
				<div class="flex flex-wrap gap-1.5 pt-1">
					{#each states as st (st.id)}
						{@const connected = block.sourceStateIds.includes(st.id)}
						<button
							type="button"
							onclick={() => onToggleBlockSource(block.id, st.id)}
							class="rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer {connected
								? 'border-primary bg-primary/10 text-primary font-semibold'
								: 'border-border bg-card text-muted-foreground hover:text-foreground'} {!st.enabled
								? 'opacity-60 line-through'
								: ''}"
						>
							{st.name}{st.enabled ? '' : ' (off)'}
						</button>
					{/each}
				</div>
			</div>
		</details>

		<div class="space-y-1.5">
			<Label for="inspector-block-target" class="text-xs font-semibold">Destino</Label>
			<select
				id="inspector-block-target"
				value={encodeTarget(block.targetType, block.targetId)}
				onchange={(e) => onSetBlockTargetEncoded(block.id, e.currentTarget.value)}
				class="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-xs shadow-2xs"
			>
				<option value="">Sin destino (sin conectar)</option>
				<optgroup label="Estados de este flujo">
					{#each states as destState (destState.id)}
						<option value={encodeTarget('state', destState.id)}>
							Ir a: {destState.name}{destState.enabled ? '' : ' (Deshabilitado)'}
						</option>
					{/each}
				</optgroup>
				{#if otherFlows.length > 0}
					<optgroup label="Saltar a otro flujo">
						{#each otherFlows as otherFlow (otherFlow.id)}
							<option value={encodeTarget('flow', otherFlow.id)}>
								Flujo: {otherFlow.name}
							</option>
						{/each}
					</optgroup>
				{/if}
			</select>
		</div>
	</div>

	<div class="flex items-center justify-between gap-2 border-t border-border bg-muted/20 px-4 py-3">
		<HoldConfirmButton
			size="sm"
			variant="ghost"
			durationMs={1000}
			class="h-8 text-xs gap-1"
			title="Mantené presionado para eliminar este bloque"
			onConfirm={() => onDeleteBlock(block.id)}
		>
			<Trash2 class="size-3.5" />
			<span>Eliminar bloque</span>
		</HoldConfirmButton>
		<Button type="button" size="sm" variant="outline" class="h-8 text-xs cursor-pointer" onclick={onClose}>
			Listo
		</Button>
	</div>
{/if}
