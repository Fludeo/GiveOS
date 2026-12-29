<script lang="ts">
	import type { StateLifecycleAction } from '#lib/features/ai/domain/agent-flow.entity';
	import {
		NOTIFICATION_TOPIC_COLORS,
		NOTIFICATION_TOPIC_COLOR_STYLES,
		type NotificationTopic,
		type NotificationTopicColor
	} from '#lib/features/notifications/domain/notification-topic.entity';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { toast } from '#lib/components/ui/toast';
	import Plus from '@lucide/svelte/icons/plus';
	import FlowActionVariableChips from './flow-action-variable-chips.svelte';

	type NotifyAction = Extract<StateLifecycleAction, { type: 'notify' }>;

	let {
		action,
		businessId = '',
		notificationTopics = [],
		definedVariableKeys = [],
		includeMessageVariable = false,
		onTopicCreated,
		onUpdate,
		onAppendVariable
	}: {
		action: NotifyAction;
		businessId?: string;
		notificationTopics?: NotificationTopic[];
		definedVariableKeys?: string[];
		includeMessageVariable?: boolean;
		onTopicCreated?: (topic: NotificationTopic) => void;
		onUpdate: (patch: Partial<NotifyAction>) => void;
		onAppendVariable: (varKey: string) => void;
	} = $props();

	let showQuickTopic = $state(false);
	let quickTopicName = $state('');
	let quickTopicColor = $state<NotificationTopicColor>('indigo');
	let isCreatingTopic = $state(false);

	async function handleQuickCreateTopic() {
		const name = quickTopicName.trim();
		if (!name || !businessId || isCreatingTopic) return;
		isCreatingTopic = true;
		try {
			const res = await fetch('/api/notifications/topics', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					businessId,
					name,
					color: quickTopicColor,
					priority: 'normal'
				})
			});
			const result = await res.json();
			if (!res.ok || !result.success || !result.topic) {
				throw new Error(result.error || 'No se pudo crear la notificación.');
			}
			onTopicCreated?.(result.topic);
			onUpdate({ topicId: result.topic.id });
			quickTopicName = '';
			showQuickTopic = false;
			toast.success('Notificación creada', `"${result.topic.name}" quedó lista para usar.`);
		} catch (err: any) {
			toast.error('Error', err?.message || 'No se pudo crear la notificación.');
		} finally {
			isCreatingTopic = false;
		}
	}
</script>

<div class="space-y-1.5">
	<div class="flex items-center gap-1.5">
		<select
			value={action.topicId}
			onchange={(e) => onUpdate({ topicId: e.currentTarget.value })}
			class="h-7 flex-1 rounded-md border border-input bg-background px-2 text-[11px] text-foreground"
		>
			{#if notificationTopics.length === 0}
				<option value={action.topicId}>{action.topicId}</option>
			{:else}
				{#each notificationTopics as t (t.id)}
					<option value={t.id}>{t.name}{t.enabled ? '' : ' (desactivada)'}</option>
				{/each}
			{/if}
		</select>
		{#if businessId}
			<Button
				type="button"
				size="sm"
				variant="outline"
				class="h-7 w-7 p-0 shrink-0 cursor-pointer"
				title="Crear notificación nueva"
				onclick={() => (showQuickTopic = !showQuickTopic)}
			>
				<Plus class="size-3.5" />
			</Button>
		{/if}
	</div>

	{#if showQuickTopic}
		<div class="rounded-md border border-dashed border-border bg-muted/30 p-2 space-y-1.5">
			<div class="flex items-center gap-1.5">
				<Input
					bind:value={quickTopicName}
					placeholder="Nueva notificación..."
					class="h-7 text-[11px] flex-1"
				/>
				<Button
					type="button"
					size="sm"
					disabled={isCreatingTopic || !quickTopicName.trim()}
					onclick={handleQuickCreateTopic}
					class="h-7 px-2 text-[11px] cursor-pointer"
				>
					Crear
				</Button>
			</div>
			<div class="flex items-center gap-1">
				{#each NOTIFICATION_TOPIC_COLORS as c (c)}
					<button
						type="button"
						onclick={() => (quickTopicColor = c)}
						aria-label={NOTIFICATION_TOPIC_COLOR_STYLES[c].label}
						title={NOTIFICATION_TOPIC_COLOR_STYLES[c].label}
						class="size-3.5 rounded-full cursor-pointer {NOTIFICATION_TOPIC_COLOR_STYLES[c].dot} {quickTopicColor === c
							? 'ring-2 ring-offset-1 ring-foreground'
							: 'opacity-60'}"
					></button>
				{/each}
			</div>
		</div>
	{/if}

	<Input
		value={action.messageTemplate ?? ''}
		oninput={(e) => onUpdate({ messageTemplate: e.currentTarget.value })}
		placeholder={'Mensaje opcional (ej. {{nombreCliente}} pidió presupuesto)'}
		class="h-7 text-[11px]"
	/>
	<div class="space-y-1">
		<FlowActionVariableChips
			nameChipLabel="+ Nombre del cliente"
			{includeMessageVariable}
			{definedVariableKeys}
			onInsert={onAppendVariable}
		/>
		<p class="text-[10px] text-muted-foreground">
			Clic para insertar variables en el mensaje.
		</p>
	</div>
</div>
