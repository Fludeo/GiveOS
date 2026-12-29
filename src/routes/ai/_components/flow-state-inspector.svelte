<script lang="ts">
	import {
		AGENT_FLOW_TOOLS,
		AGENT_FLOW_TOOL_LABELS,
		type AgentFlowState,
		type AgentFlowToolId,
		type StateLifecycleAction
	} from '#lib/features/ai/domain/agent-flow.entity';
	import {
		NOTIFICATION_TOPIC_COLOR_STYLES,
		type NotificationTopic
	} from '#lib/features/notifications/domain/notification-topic.entity';
	import { Label } from '#lib/components/ui/label';
	import Bell from '@lucide/svelte/icons/bell';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import ImageIcon from '@lucide/svelte/icons/image';
	import Mic from '@lucide/svelte/icons/mic';
	import Video from '@lucide/svelte/icons/video';
	import FlowActionListEditor from './flow-action-list-editor.svelte';
	import FlowProductPicker from './flow-product-picker.svelte';
	import FlowResetPolicyEditor from './flow-reset-policy-editor.svelte';
	import FlowStateInspectorHeader from './flow-state-inspector-header.svelte';
	import FlowStateOutgoingSection from './flow-state-outgoing-section.svelte';
	import { extractDefinedVariableKeys } from './flow-canvas-operations';
	import type { TransitionBlock } from './flow-canvas.types';

	interface Props {
		businessId?: string;
		state: AgentFlowState;
		stateIdx: number;
		states: AgentFlowState[];
		initialStateId: string;
		canToggleEnabled?: boolean;
		toggleDisabledReason?: string;
		outgoingBlocks: TransitionBlock[];
		otherFlows: Array<{ id: string; name: string }>;
		salesProducts: Array<{ id: string; name: string; isActive?: boolean }>;
		notificationTopics?: NotificationTopic[];
		onTopicCreated?: (topic: NotificationTopic) => void;
		onSetInitialState: (stateId: string) => void;
		onRemoveState: (stateId: string) => void;
		onDuplicateState?: (stateId: string) => void;
		onTestFromState?: (stateId: string) => void;
		onQuickAddNextStep?: (stateId: string) => void;
		onClose: () => void;
		onToggleEnabled: (stateId: string) => void;
		onToggleTool: (stateIdx: number, toolId: AgentFlowToolId) => void;
		onToggleProduct: (stateIdx: number, productId: string) => void;
		onCreateTransition: (stateId: string) => void;
		onSelectTransitionBlock: (blockId: string) => void;
	}

	let {
		businessId = '',
		state: flowState,
		stateIdx,
		states,
		initialStateId,
		canToggleEnabled = true,
		toggleDisabledReason,
		outgoingBlocks,
		otherFlows,
		salesProducts,
		notificationTopics = [],
		onTopicCreated,
		onSetInitialState,
		onRemoveState,
		onDuplicateState,
		onTestFromState,
		onQuickAddNextStep,
		onClose,
		onToggleEnabled,
		onToggleTool,
		onToggleProduct,
		onCreateTransition,
		onSelectTransitionBlock
	}: Props = $props();

	let lifecycleTab = $state<'onEnter' | 'onExit' | 'onMessage'>('onEnter');

	const activeHookActions = $derived(
		lifecycleTab === 'onEnter'
			? (flowState.onEnter ?? [])
			: lifecycleTab === 'onExit'
				? (flowState.onExit ?? [])
				: (flowState.onMessage ?? [])
	);

	const definedFlowVariableKeys = $derived(extractDefinedVariableKeys(states));
	const aiNotificationTopics = $derived(
		notificationTopics.filter((t) => t.enabled !== false && t.allowAiTrigger === true)
	);

	function toggleAllowedNotificationTopic(topicId: string) {
		const current = flowState.allowedNotificationTopicIds ?? [];
		if (current.length === 0) {
			flowState.allowedNotificationTopicIds = [topicId];
			return;
		}
		if (current.includes(topicId)) {
			const next = current.filter((id) => id !== topicId);
			flowState.allowedNotificationTopicIds = next.length > 0 ? next : undefined;
			return;
		}
		flowState.allowedNotificationTopicIds = [...current, topicId];
	}

	function setHookActions(next: StateLifecycleAction[]) {
		if (lifecycleTab === 'onEnter') {
			flowState.onEnter = next;
		} else if (lifecycleTab === 'onExit') {
			flowState.onExit = next;
		} else {
			flowState.onMessage = next;
		}
	}
</script>

<FlowStateInspectorHeader
	{flowState}
	{initialStateId}
	canDelete={states.length > 1}
	{canToggleEnabled}
	{toggleDisabledReason}
	{onTestFromState}
	{onDuplicateState}
	{onSetInitialState}
	{onRemoveState}
	{onClose}
	{onToggleEnabled}
/>

<div class="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
	{#if !canToggleEnabled && toggleDisabledReason}
		<p class="text-[11px] text-muted-foreground px-1">
			{toggleDisabledReason}
		</p>
	{/if}

	<FlowResetPolicyEditor {flowState} />

	<!-- Adjuntos permitidos en este estado -->
	<details class="group rounded-xl border border-border bg-muted/15 p-3">
		<summary class="flex items-center justify-between gap-2 cursor-pointer list-none select-none [&::-webkit-details-marker]:hidden">
			<span class="text-xs font-semibold text-foreground">Adjuntos permitidos</span>
			<ChevronDown class="size-3.5 text-muted-foreground transition-transform group-open:rotate-180" />
		</summary>
		<div class="pt-2 space-y-2">
			<div class="grid grid-cols-3 gap-1.5">
				<button
					type="button"
					onclick={() => (flowState.allowImages = flowState.allowImages === false ? true : false)}
					aria-label="Permitir imágenes en este estado"
					aria-pressed={flowState.allowImages !== false}
					class="flex items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors cursor-pointer {flowState.allowImages !== false
						? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
						: 'border-border bg-background text-muted-foreground opacity-60 hover:opacity-100'}"
				>
					<ImageIcon class="size-3.5 shrink-0" />
					<span>Imágenes</span>
				</button>
				<button
					type="button"
					onclick={() => (flowState.allowAudio = flowState.allowAudio === false ? true : false)}
					aria-label="Permitir audios en este estado"
					aria-pressed={flowState.allowAudio !== false}
					class="flex items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors cursor-pointer {flowState.allowAudio !== false
						? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
						: 'border-border bg-background text-muted-foreground opacity-60 hover:opacity-100'}"
				>
					<Mic class="size-3.5 shrink-0" />
					<span>Audio</span>
				</button>
				<button
					type="button"
					onclick={() => (flowState.allowVideo = flowState.allowVideo === false ? true : false)}
					aria-label="Permitir videos en este estado"
					aria-pressed={flowState.allowVideo !== false}
					class="flex items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors cursor-pointer {flowState.allowVideo !== false
						? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
						: 'border-border bg-background text-muted-foreground opacity-60 hover:opacity-100'}"
				>
					<Video class="size-3.5 shrink-0" />
					<span>Video</span>
				</button>
			</div>
		</div>
	</details>

	{#if flowState.mode === 'static'}
		<div class="space-y-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3">
			<div class="space-y-1">
				<Label class="text-xs font-semibold">Mensaje fijo</Label>
				<textarea
					bind:value={flowState.staticMessage}
					rows="4"
					class="flex w-full rounded-md border border-input bg-background px-3 py-2 text-xs shadow-2xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
					placeholder="Ej. ¡Hola! Elegí una opción: 1. Ver catálogo, 2. Hacer un pedido, 3. Hablar con un humano"
				></textarea>
			</div>
			<div class="space-y-1">
				<Label class="text-xs font-semibold">Mensaje si no coincide ninguna regla (opcional)</Label>
				<textarea
					bind:value={flowState.fallbackMessage}
					rows="2"
					class="flex w-full rounded-md border border-input bg-background px-3 py-2 text-xs shadow-2xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
					placeholder="Ej. Por favor respondé 1, 2 o 3."
				></textarea>
			</div>
		</div>
	{:else}
		<div class="space-y-1.5">
			<Label class="text-xs font-semibold">Objetivo del estado (instrucción)</Label>
			<textarea
				bind:value={flowState.objective}
				rows="3"
				class="flex w-full rounded-md border border-input bg-background px-3 py-2 text-xs shadow-2xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
				placeholder="Describe qué debe lograr o preguntar el bot en este paso..."
			></textarea>
		</div>

		<FlowProductPicker {flowState} {stateIdx} {salesProducts} {onToggleProduct} />

		<details class="group rounded-xl border border-border bg-muted/15 p-3">
			<summary class="flex items-center justify-between gap-2 cursor-pointer list-none select-none [&::-webkit-details-marker]:hidden">
				<span class="font-semibold text-foreground">Herramientas ({flowState.allowedTools.length})</span>
				<ChevronDown class="size-3.5 text-muted-foreground transition-transform group-open:rotate-180" />
			</summary>
			<div class="pt-2 flex flex-wrap gap-1.5">
				{#each AGENT_FLOW_TOOLS as toolId (toolId)}
					{@const checked = flowState.allowedTools.includes(toolId)}
					<button
						type="button"
						onclick={() => onToggleTool(stateIdx, toolId)}
						class="rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer {checked
							? 'border-secondary bg-secondary/15 text-secondary font-semibold'
							: 'border-border bg-card text-muted-foreground hover:text-foreground'}"
					>
						{AGENT_FLOW_TOOL_LABELS[toolId]}
					</button>
				{/each}
			</div>

			{#if flowState.allowedTools.includes('send_custom_notification')}
				<div class="mt-2.5 space-y-2 rounded-lg border border-border/80 bg-background/60 p-2.5">
					<p class="text-[11px] font-semibold text-foreground">
						Notificaciones permitidas para la IA
					</p>
					{#if aiNotificationTopics.length === 0}
						<p class="text-[11px] text-amber-700 dark:text-amber-300 leading-snug">
							No hay notificaciones con IA habilitada. Activalas con el check ✨ IA en Config del Bot.
						</p>
					{:else}
						{@const isAllAllowed = !flowState.allowedNotificationTopicIds?.length}
						<div class="flex flex-wrap gap-1.5">
							<button
								type="button"
								onclick={() => (flowState.allowedNotificationTopicIds = undefined)}
								class="rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer {isAllAllowed
									? 'border-primary bg-primary/15 text-primary font-semibold'
									: 'border-border bg-card text-muted-foreground hover:text-foreground'}"
							>
								Todas
							</button>
							{#each aiNotificationTopics as topic (topic.id)}
								{@const selected =
									!isAllAllowed && (flowState.allowedNotificationTopicIds ?? []).includes(topic.id)}
								{@const dotClass = NOTIFICATION_TOPIC_COLOR_STYLES[topic.color].dot}
								<button
									type="button"
									onclick={() => toggleAllowedNotificationTopic(topic.id)}
									class="inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer {selected
										? 'border-primary bg-primary/15 text-primary font-semibold'
										: 'border-border bg-card text-muted-foreground hover:text-foreground'}"
								>
									<span class="size-1.5 rounded-full shrink-0 {dotClass}"></span>
									<span>{topic.name}</span>
								</button>
							{/each}
						</div>
					{/if}
				</div>
			{/if}
		</details>
	{/if}

	<!-- Acciones automáticas (onEnter / onExit / onMessage) -->
	<details class="group rounded-xl border border-border bg-muted/15 p-3">
		<summary class="flex items-center justify-between gap-2 cursor-pointer list-none select-none [&::-webkit-details-marker]:hidden">
			<div class="flex items-center gap-1.5">
				<Bell class="size-3.5 text-primary" />
				<span class="font-semibold text-foreground">
					Acciones automáticas ({(flowState.onEnter?.length ?? 0) + (flowState.onExit?.length ?? 0) + (flowState.onMessage?.length ?? 0)})
				</span>
			</div>
			<ChevronDown class="size-3.5 text-muted-foreground transition-transform group-open:rotate-180" />
		</summary>
		<div class="pt-2.5 space-y-2.5">
			<div class="flex flex-wrap items-center justify-between gap-2">
				<div class="inline-flex flex-wrap rounded-lg border border-border bg-background p-0.5 text-[11px]">
					<button
						type="button"
						onclick={() => (lifecycleTab = 'onEnter')}
						class="rounded-md px-2 py-0.5 font-medium cursor-pointer {lifecycleTab === 'onEnter'
							? 'bg-primary text-primary-foreground'
							: 'text-muted-foreground hover:text-foreground'}"
					>
						Al entrar ({flowState.onEnter?.length ?? 0})
					</button>
					<button
						type="button"
						onclick={() => (lifecycleTab = 'onExit')}
						class="rounded-md px-2 py-0.5 font-medium cursor-pointer {lifecycleTab === 'onExit'
							? 'bg-primary text-primary-foreground'
							: 'text-muted-foreground hover:text-foreground'}"
					>
						Al salir ({flowState.onExit?.length ?? 0})
					</button>
					<button
						type="button"
						onclick={() => (lifecycleTab = 'onMessage')}
						class="rounded-md px-2 py-0.5 font-medium cursor-pointer {lifecycleTab === 'onMessage'
							? 'bg-primary text-primary-foreground'
							: 'text-muted-foreground hover:text-foreground'}"
					>
						Al recibir mensaje ({flowState.onMessage?.length ?? 0})
					</button>
				</div>
			</div>

			{#if lifecycleTab === 'onMessage'}
				<p class="text-[11px] text-muted-foreground">
					Se ejecuta cada vez que el cliente escribe mientras está en este estado, incluso si el bot está pausado.
				</p>
			{/if}

			<FlowActionListEditor
				actions={activeHookActions}
				allowedTypes={[
					'notify',
					'log_event',
					'pause_bot',
					'resume_bot',
					'set_variables',
					'commit_draft',
					'discard_draft'
				]}
				onChange={setHookActions}
				emptyText={`Sin acciones ${
					lifecycleTab === 'onEnter'
						? 'al entrar a'
						: lifecycleTab === 'onExit'
							? 'al salir de'
							: 'al recibir mensaje en'
				} este estado.`}
				{businessId}
				{notificationTopics}
				{onTopicCreated}
				definedVariableKeys={definedFlowVariableKeys}
				includeMessageVariable={lifecycleTab === 'onMessage'}
			/>
		</div>
	</details>

	<FlowStateOutgoingSection
		flowStateId={flowState.id}
		{outgoingBlocks}
		{states}
		{otherFlows}
		{onQuickAddNextStep}
		{onCreateTransition}
		{onSelectTransitionBlock}
	/>
</div>
