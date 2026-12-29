<script lang="ts">
	import type { StateLifecycleAction } from '#lib/features/ai/domain/agent-flow.entity';
	import {
		CHAT_EVENT_COLORS,
		CHAT_EVENT_COLOR_STYLES,
		type ChatEventColor
	} from '#lib/features/messaging/domain/chat-event.entity';
	import { Input } from '#lib/components/ui/input';
	import FlowActionVariableChips from './flow-action-variable-chips.svelte';

	type LogEventAction = Extract<StateLifecycleAction, { type: 'log_event' }>;

	let {
		action,
		definedVariableKeys = [],
		includeMessageVariable = false,
		onUpdate,
		onAppendVariable
	}: {
		action: LogEventAction;
		definedVariableKeys?: string[];
		includeMessageVariable?: boolean;
		onUpdate: (patch: Partial<LogEventAction>) => void;
		onAppendVariable: (varKey: string) => void;
	} = $props();

	const activeColor = $derived<ChatEventColor>(action.color ?? 'indigo');
</script>

<div class="space-y-1.5">
	<Input
		value={action.title}
		oninput={(e) => onUpdate({ title: e.currentTarget.value })}
		placeholder={'Título (ej. Lead calificado: {{nombreCliente}})'}
		class="h-7 text-[11px]"
	/>
	<FlowActionVariableChips
		{includeMessageVariable}
		{definedVariableKeys}
		onInsert={onAppendVariable}
	/>
	<Input
		value={action.description ?? ''}
		oninput={(e) => onUpdate({ description: e.currentTarget.value })}
		placeholder={'Descripción opcional (soporta {{variables}})'}
		class="h-7 text-[11px]"
	/>
	<Input
		value={action.eventKey ?? ''}
		oninput={(e) => onUpdate({ eventKey: e.currentTarget.value })}
		placeholder="Clave técnica opcional (ej. lead_caliente)"
		class="h-7 text-[11px] font-mono"
	/>
	<div class="flex items-center gap-1.5 pt-0.5">
		<span class="text-[10px] text-muted-foreground">Color:</span>
		{#each CHAT_EVENT_COLORS as c (c)}
			<button
				type="button"
				onclick={() => onUpdate({ color: c })}
				aria-label={CHAT_EVENT_COLOR_STYLES[c].label}
				title={CHAT_EVENT_COLOR_STYLES[c].label}
				class="size-3.5 rounded-full cursor-pointer {CHAT_EVENT_COLOR_STYLES[c].dot} {activeColor === c
					? 'ring-2 ring-offset-1 ring-foreground'
					: 'opacity-55 hover:opacity-90'}"
			></button>
		{/each}
	</div>
</div>
