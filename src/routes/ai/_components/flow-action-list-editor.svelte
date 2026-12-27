<script lang="ts">
	import type { StateLifecycleAction } from '#lib/features/ai/domain/agent-flow.entity';
	import {
		AGENT_FLOW_LIFECYCLE_ACTION_LABELS,
		type AgentFlowLifecycleActionType
	} from '#lib/features/ai/domain/agent-flow.schema';
	import {
		NOTIFICATION_TOPIC_COLORS,
		NOTIFICATION_TOPIC_COLOR_STYLES,
		type NotificationTopic,
		type NotificationTopicColor
	} from '#lib/features/notifications/domain/notification-topic.entity';
	import {
		CHAT_EVENT_COLORS,
		CHAT_EVENT_COLOR_STYLES,
		type ChatEventColor
	} from '#lib/features/messaging/domain/chat-event.entity';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { toast } from '#lib/components/ui/toast';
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
		includeMessageVariable = false
	}: Props = $props();

	let showAddActionMenu = $state(false);
	let showQuickTopicForId = $state<string | null>(null);
	let quickTopicName = $state('');
	let quickTopicColor = $state<NotificationTopicColor>('indigo');
	let isCreatingTopic = $state(false);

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
		if (showQuickTopicForId === actionId) {
			showQuickTopicForId = null;
		}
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

	async function handleQuickCreateTopic(targetActionId: string) {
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
				throw new Error(result.error || 'No se pudo crear la categoría.');
			}
			onTopicCreated?.(result.topic);
			updateAction(targetActionId, (a) =>
				a.type === 'notify' ? { ...a, topicId: result.topic.id } : a
			);
			quickTopicName = '';
			showQuickTopicForId = null;
			toast.success('Categoría creada', `"${result.topic.name}" quedó lista para usar.`);
		} catch (err: any) {
			toast.error('Error', err?.message || 'No se pudo crear la categoría.');
		} finally {
			isCreatingTopic = false;
		}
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
						<div class="space-y-1.5">
							<div class="flex items-center gap-1.5">
								<select
									value={act.topicId}
									onchange={(e) =>
										updateAction(act.id, (prev) =>
											prev.type === 'notify'
												? { ...prev, topicId: e.currentTarget.value }
												: prev
										)}
									class="h-7 flex-1 rounded-md border border-input bg-background px-2 text-[11px] text-foreground"
								>
									{#if notificationTopics.length === 0}
										<option value={act.topicId}>{act.topicId}</option>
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
										title="Crear categoría nueva"
										onclick={() =>
											(showQuickTopicForId = showQuickTopicForId === act.id ? null : act.id)}
									>
										<Plus class="size-3.5" />
									</Button>
								{/if}
							</div>

							{#if showQuickTopicForId === act.id}
								<div class="rounded-md border border-dashed border-border bg-muted/30 p-2 space-y-1.5">
									<div class="flex items-center gap-1.5">
										<Input
											bind:value={quickTopicName}
											placeholder="Nueva categoría..."
											class="h-7 text-[11px] flex-1"
										/>
										<Button
											type="button"
											size="sm"
											disabled={isCreatingTopic || !quickTopicName.trim()}
											onclick={() => handleQuickCreateTopic(act.id)}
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
								value={act.messageTemplate ?? ''}
								oninput={(e) =>
									updateAction(act.id, (prev) =>
										prev.type === 'notify'
											? { ...prev, messageTemplate: e.currentTarget.value }
											: prev
									)}
								placeholder={'Mensaje opcional (ej. {{nombreCliente}} pidió presupuesto)'}
								class="h-7 text-[11px]"
							/>
							<div class="space-y-1">
								<div class="flex flex-wrap items-center gap-1">
									<button
										type="button"
										onclick={() => appendTemplateVariable(act.id, 'nombreCliente')}
										class="rounded border border-border bg-muted/40 px-1.5 py-0.5 text-[10px] font-medium text-foreground hover:bg-muted cursor-pointer"
									>
										+ Nombre del cliente
									</button>
									<button
										type="button"
										onclick={() => appendTemplateVariable(act.id, 'telefonoCliente')}
										class="rounded border border-border bg-muted/40 px-1.5 py-0.5 text-[10px] font-medium text-foreground hover:bg-muted cursor-pointer"
									>
										+ Teléfono
									</button>
									{#if includeMessageVariable}
										<button
											type="button"
											onclick={() => appendTemplateVariable(act.id, 'mensaje')}
											class="rounded border border-border bg-muted/40 px-1.5 py-0.5 text-[10px] font-medium text-foreground hover:bg-muted cursor-pointer"
										>
											+ Mensaje
										</button>
									{/if}
									{#each definedVariableKeys as varKey (varKey)}
										<button
											type="button"
											onclick={() => appendTemplateVariable(act.id, varKey)}
											class="rounded border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary hover:bg-primary/20 cursor-pointer"
										>
											+ {varKey}
										</button>
									{/each}
								</div>
								<p class="text-[10px] text-muted-foreground">
									Clic para insertar variables en el mensaje.
								</p>
							</div>
						</div>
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
						<div class="space-y-1.5">
							<p class="text-[10px] text-muted-foreground leading-snug">
								Crea el pedido desde el borrador activo antes de avanzar. Si falla, el estado no cambia.
							</p>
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
							<div class="space-y-1">
								<Input
									value={act.paidAmountVar ?? ''}
									oninput={(e) =>
										updateAction(act.id, (prev) =>
											prev.type === 'commit_draft'
												? { ...prev, paidAmountVar: e.currentTarget.value }
												: prev
										)}
									placeholder="Variable de seña/pago opcional (ej. sena)"
									class="h-7 text-[11px] font-mono"
								/>
								{#if definedVariableKeys.length > 0}
									<div class="flex flex-wrap items-center gap-1">
										{#each definedVariableKeys as varKey (varKey)}
											<button
												type="button"
												onclick={() =>
													updateAction(act.id, (prev) =>
														prev.type === 'commit_draft'
															? { ...prev, paidAmountVar: varKey }
															: prev
													)}
												class="rounded border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary hover:bg-primary/20 cursor-pointer"
											>
												{varKey}
											</button>
										{/each}
									</div>
								{/if}
							</div>
						</div>
					{:else if act.type === 'log_event'}
						{@const activeColor: ChatEventColor = act.color ?? 'indigo'}
						<div class="space-y-1.5">
							<Input
								value={act.title}
								oninput={(e) =>
									updateAction(act.id, (prev) =>
										prev.type === 'log_event' ? { ...prev, title: e.currentTarget.value } : prev
									)}
								placeholder={'Título (ej. Lead calificado: {{nombreCliente}})'}
								class="h-7 text-[11px]"
							/>
							<div class="flex flex-wrap items-center gap-1">
								<button
									type="button"
									onclick={() => appendTemplateVariable(act.id, 'nombreCliente')}
									class="rounded border border-border bg-muted/40 px-1.5 py-0.5 text-[10px] font-medium text-foreground hover:bg-muted cursor-pointer"
								>
									+ Nombre
								</button>
								<button
									type="button"
									onclick={() => appendTemplateVariable(act.id, 'telefonoCliente')}
									class="rounded border border-border bg-muted/40 px-1.5 py-0.5 text-[10px] font-medium text-foreground hover:bg-muted cursor-pointer"
								>
									+ Teléfono
								</button>
								{#if includeMessageVariable}
									<button
										type="button"
										onclick={() => appendTemplateVariable(act.id, 'mensaje')}
										class="rounded border border-border bg-muted/40 px-1.5 py-0.5 text-[10px] font-medium text-foreground hover:bg-muted cursor-pointer"
									>
										+ Mensaje
									</button>
								{/if}
								{#each definedVariableKeys as varKey (varKey)}
									<button
										type="button"
										onclick={() => appendTemplateVariable(act.id, varKey)}
										class="rounded border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary hover:bg-primary/20 cursor-pointer"
									>
										+ {varKey}
									</button>
								{/each}
							</div>
							<Input
								value={act.description ?? ''}
								oninput={(e) =>
									updateAction(act.id, (prev) =>
										prev.type === 'log_event'
											? { ...prev, description: e.currentTarget.value }
											: prev
									)}
								placeholder={'Descripción opcional (soporta {{variables}})'}
								class="h-7 text-[11px]"
							/>
							<Input
								value={act.eventKey ?? ''}
								oninput={(e) =>
									updateAction(act.id, (prev) =>
										prev.type === 'log_event'
											? { ...prev, eventKey: e.currentTarget.value }
											: prev
									)}
								placeholder="Clave técnica opcional (ej. lead_caliente)"
								class="h-7 text-[11px] font-mono"
							/>
							<div class="flex items-center gap-1.5 pt-0.5">
								<span class="text-[10px] text-muted-foreground">Color:</span>
								{#each CHAT_EVENT_COLORS as c (c)}
									<button
										type="button"
										onclick={() =>
											updateAction(act.id, (prev) =>
												prev.type === 'log_event' ? { ...prev, color: c } : prev
											)}
										aria-label={CHAT_EVENT_COLOR_STYLES[c].label}
										title={CHAT_EVENT_COLOR_STYLES[c].label}
										class="size-3.5 rounded-full cursor-pointer {CHAT_EVENT_COLOR_STYLES[c].dot} {activeColor === c
											? 'ring-2 ring-offset-1 ring-foreground'
											: 'opacity-55 hover:opacity-90'}"
									></button>
								{/each}
							</div>
						</div>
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
