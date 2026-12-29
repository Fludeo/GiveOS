<script lang="ts">
	import type { StateLifecycleAction } from '#lib/features/ai/domain/agent-flow.entity';
	import {
		AGENT_FLOW_LIFECYCLE_ACTION_LABELS,
		type AgentFlowLifecycleActionType
	} from '#lib/features/ai/domain/agent-flow.schema';
	import type { NotificationTopic } from '#lib/features/notifications/domain/notification-topic.entity';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import Activity from '@lucide/svelte/icons/activity';
	import Bell from '@lucide/svelte/icons/bell';
	import Check from '@lucide/svelte/icons/check';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Hand from '@lucide/svelte/icons/hand';
	import Play from '@lucide/svelte/icons/play';
	import Plus from '@lucide/svelte/icons/plus';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Variable from '@lucide/svelte/icons/variable';
	import FlowNotifyActionFields from './flow-notify-action-fields.svelte';
	import FlowLogEventActionFields from './flow-log-event-action-fields.svelte';

	interface Props {
		actions: StateLifecycleAction[];
		allowedTypes: AgentFlowLifecycleActionType[];
		onChange: (next: StateLifecycleAction[]) => void;
		emptyText?: string;
		helperText?: string;
		businessId?: string;
		notificationTopics?: NotificationTopic[];
		onTopicCreated?: (topic: NotificationTopic) => void;
		definedVariableKeys?: string[];
		variableLabels?: Record<string, string>;
		includeMessageVariable?: boolean;
	}

	let {
		actions,
		allowedTypes,
		onChange,
		emptyText = 'Sin acciones configuradas.',
		helperText = '',
		businessId = '',
		notificationTopics = [],
		onTopicCreated,
		definedVariableKeys = [],
		variableLabels = {},
		includeMessageVariable = false
	}: Props = $props();

	let showAddActionMenu = $state(false);

	function createDefaultAction(type: AgentFlowLifecycleActionType): StateLifecycleAction {
		const id = `act_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
		if (type === 'notify') {
			const firstTopic = notificationTopics.find((t) => t.enabled) ?? notificationTopics[0];
			return {
				id,
				type: 'notify',
				topicId: firstTopic?.id ?? 'human_attention',
				messageTemplate: ''
			};
		}
		if (type === 'pause_bot') {
			return { id, type: 'pause_bot', mode: 'end_of_day' };
		}
		if (type === 'resume_bot') {
			return { id, type: 'resume_bot' };
		}
		if (type === 'set_variables') {
			return { id, type: 'set_variables', values: { '': '' } };
		}
		if (type === 'commit_draft') {
			return { id, type: 'commit_draft', orderStatus: 'pending' };
		}
		if (type === 'reset_flow') {
			return { id, type: 'reset_flow' };
		}
		if (type === 'log_event') {
			return {
				id,
				type: 'log_event',
				title: '',
				description: '',
				eventKey: '',
				color: 'indigo'
			};
		}
		return { id, type: 'discard_draft' };
	}

	function addAction(type: AgentFlowLifecycleActionType) {
		showAddActionMenu = false;
		onChange([...actions, createDefaultAction(type)]);
	}

	function updateAction(
		actionId: string,
		updater: (act: StateLifecycleAction) => StateLifecycleAction
	) {
		onChange(actions.map((a) => (a.id === actionId ? updater(a) : a)));
	}

	function removeAction(actionId: string) {
		onChange(actions.filter((a) => a.id !== actionId));
	}

	function appendTemplateVariable(actionId: string, varKey: string) {
		const token = `{{${varKey}}}`;
		updateAction(actionId, (prev) => {
			if (prev.type === 'notify') {
				const current = prev.messageTemplate ?? '';
				const needsSpace = current.length > 0 && !/\s$/.test(current);
				return { ...prev, messageTemplate: `${current}${needsSpace ? ' ' : ''}${token}` };
			}
			if (prev.type === 'log_event') {
				const current = prev.title ?? '';
				const needsSpace = current.length > 0 && !/\s$/.test(current);
				return { ...prev, title: `${current}${needsSpace ? ' ' : ''}${token}` };
			}
			return prev;
		});
	}
</script>

<div class="space-y-2">
	{#if helperText}
		<p class="text-[10px] text-muted-foreground leading-snug">{helperText}</p>
	{/if}

	{#if actions.length === 0}
		<p class="text-[11px] text-muted-foreground">{emptyText}</p>
	{:else}
		<div class="space-y-2">
			{#each actions as act (act.id)}
				<div class="rounded-lg border border-border bg-background p-2.5 space-y-2">
					<div class="flex items-center justify-between gap-2">
						<span class="text-[11px] font-semibold text-foreground">
							{AGENT_FLOW_LIFECYCLE_ACTION_LABELS[act.type]}
						</span>
						<div class="flex items-center gap-1.5">
							<label class="flex items-center gap-1 text-[10px] text-muted-foreground cursor-pointer">
								<input
									type="checkbox"
									checked={act.enabled !== false}
									onchange={(e) =>
										updateAction(act.id, (prev) => ({
											...prev,
											enabled: e.currentTarget.checked
										}))}
									class="size-3 accent-primary"
								/>
								<span>Activa</span>
							</label>
							<button
								type="button"
								onclick={() => removeAction(act.id)}
								class="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive cursor-pointer"
								title="Eliminar acción"
							>
								<Trash2 class="size-3" />
							</button>
						</div>
					</div>

					{#if act.type === 'notify'}
						<FlowNotifyActionFields
							action={act}
							{businessId}
							{notificationTopics}
							{definedVariableKeys}
							{includeMessageVariable}
							{onTopicCreated}
							onUpdate={(patch) =>
								updateAction(act.id, (prev) =>
									prev.type === 'notify' ? { ...prev, ...patch } : prev
								)}
							onAppendVariable={(varKey) => appendTemplateVariable(act.id, varKey)}
						/>
					{:else if act.type === 'pause_bot'}
						<div class="flex items-center gap-2">
							<select
								value={act.mode}
								onchange={(e) =>
									updateAction(act.id, (prev) =>
										prev.type === 'pause_bot'
											? {
													...prev,
													mode: e.currentTarget.value === 'minutes' ? 'minutes' : 'end_of_day',
													...(e.currentTarget.value === 'minutes'
														? { durationMinutes: prev.durationMinutes ?? 30 }
														: {})
												}
											: prev
									)}
								class="h-7 flex-1 rounded-md border border-input bg-background px-2 text-[11px]"
							>
								<option value="end_of_day">Hasta fin del día (23:59)</option>
								<option value="minutes">Por minutos</option>
							</select>
							{#if act.mode === 'minutes'}
								<Input
									type="number"
									min="1"
									max="240"
									value={String(act.durationMinutes ?? 30)}
									oninput={(e) => {
										const mins = Math.max(1, Number(e.currentTarget.value) || 30);
										updateAction(act.id, (prev) =>
											prev.type === 'pause_bot' ? { ...prev, durationMinutes: mins } : prev
										);
									}}
									class="h-7 w-20 text-[11px] font-mono"
								/>
							{/if}
						</div>
					{:else if act.type === 'set_variables'}
						<div class="space-y-1.5">
							{#each Object.entries(act.values) as [k, v], idx (idx)}
								<div class="flex items-center gap-1">
									<Input
										value={k}
										oninput={(e) => {
											const nextKey = e.currentTarget.value;
											updateAction(act.id, (prev) => {
												if (prev.type !== 'set_variables') return prev;
												const entries = Object.entries(prev.values);
												entries[idx] = [nextKey, v];
												return { ...prev, values: Object.fromEntries(entries) };
											});
										}}
										placeholder="clave"
										class="h-7 text-[11px] font-mono"
									/>
									<Input
										value={v}
										oninput={(e) => {
											const nextVal = e.currentTarget.value;
											updateAction(act.id, (prev) => {
												if (prev.type !== 'set_variables') return prev;
												const entries = Object.entries(prev.values);
												entries[idx] = [k, nextVal];
												return { ...prev, values: Object.fromEntries(entries) };
											});
										}}
										placeholder="valor"
										class="h-7 text-[11px]"
									/>
									<button
										type="button"
										onclick={() =>
											updateAction(act.id, (prev) => {
												if (prev.type !== 'set_variables') return prev;
												const entries = Object.entries(prev.values).filter((_, i) => i !== idx);
												return { ...prev, values: Object.fromEntries(entries) };
											})}
										class="shrink-0 rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive cursor-pointer"
										title="Quitar variable"
									>
										<Trash2 class="size-3" />
									</button>
								</div>
							{/each}
							<button
								type="button"
								onclick={() =>
									updateAction(act.id, (prev) =>
										prev.type === 'set_variables'
											? {
													...prev,
													values: {
														...prev.values,
														[`var_${Object.keys(prev.values).length + 1}`]: ''
													}
												}
											: prev
									)}
								class="text-[11px] text-primary hover:underline cursor-pointer"
							>
								+ Agregar variable
							</button>
						</div>
					{:else if act.type === 'resume_bot'}
						<p class="text-[10px] text-muted-foreground">
							Reactiva las respuestas automáticas del bot en este chat.
						</p>
					{:else if act.type === 'discard_draft'}
						<p class="text-[10px] text-muted-foreground">
							Descarta el borrador de pedido activo sin pausar el bot.
						</p>
					{:else if act.type === 'commit_draft'}
						{@const currentPaidVar = act.paidAmountVar?.trim() ?? ''}
						<div class="space-y-2">
							<p class="text-[10px] text-muted-foreground leading-snug">
								Crea el pedido desde el borrador activo antes de avanzar. Si falla, el estado no cambia.
							</p>
							<div class="space-y-1">
								<select
									value={act.orderStatus ?? 'pending'}
									onchange={(e) => {
										const nextStatus =
											e.currentTarget.value === 'unconfirmed' ? 'unconfirmed' : 'pending';
										updateAction(act.id, (prev) =>
											prev.type === 'commit_draft' ? { ...prev, orderStatus: nextStatus } : prev
										);
									}}
									class="h-7 w-full rounded-md border border-input bg-background px-2 text-[11px] text-foreground"
								>
									<option value="pending">Confirmado / En producción</option>
									<option value="unconfirmed">Por confirmar pago en chat</option>
								</select>
								<p class="text-[10px] text-muted-foreground leading-snug">
									{(act.orderStatus ?? 'pending') === 'unconfirmed'
										? 'Crea la orden pendiente de verificación de pago (aún sin confirmar para producción).'
										: 'Crea la orden ya confirmada y lista para producción y planificación (MRP).'}
								</p>
							</div>
							<div class="space-y-1">
								<label for="commit-paid-var-{act.id}" class="block text-[10px] font-medium text-muted-foreground">
									Seña / pago a registrar
								</label>
								<select
									id="commit-paid-var-{act.id}"
									value={currentPaidVar}
									onchange={(e) => {
										const nextVar = e.currentTarget.value.trim();
										updateAction(act.id, (prev) =>
											prev.type === 'commit_draft'
												? { ...prev, paidAmountVar: nextVar || undefined }
												: prev
										);
									}}
									class="h-7 w-full rounded-md border border-input bg-background px-2 text-[11px] text-foreground"
								>
									<option value="">Sin registrar pago ($0)</option>
									{#each definedVariableKeys as varKey (varKey)}
										<option value={varKey}>
											{variableLabels[varKey] ? `${variableLabels[varKey]} (${varKey})` : varKey}
										</option>
									{/each}
									{#if currentPaidVar && !definedVariableKeys.includes(currentPaidVar)}
										<option value={currentPaidVar}>{currentPaidVar} (variable externa)</option>
									{/if}
								</select>
							</div>
						</div>
					{:else if act.type === 'log_event'}
						<FlowLogEventActionFields
							action={act}
							{definedVariableKeys}
							{includeMessageVariable}
							onUpdate={(patch) =>
								updateAction(act.id, (prev) =>
									prev.type === 'log_event' ? { ...prev, ...patch } : prev
								)}
							onAppendVariable={(varKey) => appendTemplateVariable(act.id, varKey)}
						/>
					{:else if act.type === 'reset_flow'}
						<p class="text-[10px] text-muted-foreground">
							Limpia el estado actual y devuelve la conversación al inicio del flujo.
						</p>
					{/if}
				</div>
			{/each}
		</div>
	{/if}

	<div class="relative">
		<Button
			type="button"
			size="sm"
			variant="outline"
			class="h-7 w-full justify-between text-[11px] cursor-pointer"
			onclick={() => (showAddActionMenu = !showAddActionMenu)}
		>
			<span class="inline-flex items-center gap-1">
				<Plus class="size-3" />
				<span>Agregar acción</span>
			</span>
			<ChevronDown class="size-3 opacity-70" />
		</Button>

		{#if showAddActionMenu}
			<div class="mt-1 rounded-lg border border-border bg-card p-1 shadow-md space-y-0.5">
				{#each allowedTypes as type (type)}
					<button
						type="button"
						onclick={() => addAction(type)}
						class="w-full text-left rounded px-2 py-1.5 text-[11px] hover:bg-muted cursor-pointer flex items-center gap-1.5"
					>
						{#if type === 'notify'}
							<Bell class="size-3 text-indigo-500" />
						{:else if type === 'log_event'}
							<Activity class="size-3 text-violet-500" />
						{:else if type === 'pause_bot'}
							<Hand class="size-3 text-amber-500" />
						{:else if type === 'resume_bot'}
							<Play class="size-3 text-emerald-500" />
						{:else if type === 'set_variables'}
							<Variable class="size-3 text-sky-500" />
						{:else if type === 'commit_draft'}
							<Check class="size-3 text-emerald-600" />
						{:else if type === 'reset_flow'}
							<RefreshCw class="size-3 text-amber-600" />
						{:else}
							<Trash2 class="size-3 text-rose-500" />
						{/if}
						<span>{AGENT_FLOW_LIFECYCLE_ACTION_LABELS[type]}</span>
					</button>
				{/each}
			</div>
		{/if}
	</div>
</div>
