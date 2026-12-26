<script lang="ts">
	import type {
		AgentFlowState,
		AgentFlowTransitionMatchType,
		StateLifecycleAction
	} from '#lib/features/ai/domain/agent-flow.entity';
	import { Button } from '#lib/components/ui/button';
	import { HoldConfirmButton } from '#lib/components/ui/hold-confirm-button';
	import { Label } from '#lib/components/ui/label';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import GitBranch from '@lucide/svelte/icons/git-branch';
	import Plus from '@lucide/svelte/icons/plus';
	import Power from '@lucide/svelte/icons/power';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import X from '@lucide/svelte/icons/x';
	import type { SelectedWire, TransitionBlock } from './flow-canvas.types';

	interface Props {
		selectedWire: SelectedWire | null;
		selectedBlock: TransitionBlock | null;
		canToggleBlockEnabled?: boolean;
		toggleBlockDisabledReason?: string;
		wireBlock: TransitionBlock | null;
		states: AgentFlowState[];
		otherFlows: Array<{ id: string; name: string }>;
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
	{@const wire = selectedWire}
	<div class="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
		<div class="flex items-center gap-2">
			<GitBranch class="size-4 text-destructive" />
			<h4 class="text-sm font-bold text-foreground">Conexión seleccionada</h4>
		</div>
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

	<div class="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
		<div class="rounded-lg border border-border bg-muted/25 p-3 space-y-2">
			<p class="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
				{wire.kind === 'in' ? 'Entrada a Transición' : 'Salida de Transición'}
			</p>
			<div class="flex items-center gap-2 text-xs font-semibold text-foreground">
				{#if wire.kind === 'in'}
					<span class="truncate">
						{states.find((s) => s.id === wire.sourceStateId)?.name ?? 'Estado'}
					</span>
					<ArrowRight class="size-3.5 shrink-0 text-muted-foreground" />
					<span class="truncate text-primary">Transición</span>
				{:else}
					<span class="truncate text-primary">Transición</span>
					<ArrowRight class="size-3.5 shrink-0 text-muted-foreground" />
					<span class="truncate">
						{#if wireBlock?.targetType === 'flow'}
							Flujo: {otherFlows.find((f) => f.id === wireBlock.targetId)?.name ?? 'Externo'}
						{:else}
							{states.find((s) => s.id === wireBlock?.targetId)?.name ?? 'Destino'}
						{/if}
					</span>
				{/if}
			</div>
			{#if wireBlock?.when}
				<p class="text-[11px] text-muted-foreground italic line-clamp-2">
					"{wireBlock.when}"
				</p>
			{/if}
		</div>

		<p class="text-[11px] text-muted-foreground">
			Desconectar esta línea <strong>no elimina</strong> el bloque de transición; queda suelto en el mapa para reconectarlo cuando quieras.
		</p>
	</div>

	<div class="flex items-center justify-between gap-2 border-t border-border bg-muted/20 px-4 py-3">
		<Button
			type="button"
			size="sm"
			variant="destructive"
			class="h-8 text-xs gap-1.5 cursor-pointer"
			onclick={onDisconnectWire}
		>
			<Trash2 class="size-3.5" />
			<span>Desconectar línea</span>
		</Button>
		{#if wireBlock}
			<Button
				type="button"
				size="sm"
				variant="outline"
				class="h-8 text-xs cursor-pointer"
				onclick={() => onSelectBlockFromWire(wireBlock.id)}
			>
				Editar bloque
			</Button>
		{/if}
	</div>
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
			<div class="space-y-2.5 rounded-xl border border-violet-500/30 bg-violet-500/5 p-3">
				<p class="text-[11px] text-muted-foreground">
					Esta transición <strong>no</strong> la dispara el bot: aparece como botón en el chat para que el vendedor avance la conversación manualmente.
				</p>
				<div class="space-y-1">
					<Label for="inspector-block-button-label" class="text-xs font-semibold">
						Etiqueta del botón en el chat
					</Label>
					<input
						id="inspector-block-button-label"
						type="text"
						value={block.buttonLabel ?? ''}
						oninput={(e) => {
							const val = e.currentTarget.value;
							onUpdateBlock(block.id, (b) => ({ ...b, buttonLabel: val }));
						}}
						placeholder="Ej. Aprobar cotización / Pasar a pago"
						class="flex h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs"
					/>
				</div>
				<div class="space-y-1.5">
					<Label for="inspector-block-reply-message" class="text-xs font-semibold">
						Mensaje de respuesta al tocar el botón (opcional)
					</Label>
					<textarea
						id="inspector-block-reply-message"
						rows="3"
						value={block.replyMessage ?? ''}
						oninput={(e) => {
							const val = e.currentTarget.value;
							onUpdateBlock(block.id, (b) => ({ ...b, replyMessage: val }));
						}}
						placeholder={'Ej. ¡Gracias {{nombreCliente}}! Tu pedido #{{order_number}} quedó confirmado por ${{order_total}}.'}
						class="flex w-full rounded-md border border-input bg-background px-2.5 py-2 text-xs leading-relaxed resize-y"
					></textarea>
					<div class="flex flex-wrap items-center gap-1">
						{#each [
							{ key: 'nombreCliente', label: 'Nombre' },
							{ key: 'order_number', label: 'N° pedido' },
							{ key: 'order_total', label: 'Total' },
							...(block.inputFields ?? [])
								.filter((f) => f.key.trim())
								.map((f) => ({ key: f.key.trim(), label: f.label.trim() || f.key.trim() }))
						] as chip (chip.key)}
							<button
								type="button"
								onclick={() => {
									const token = `{{${chip.key}}}`;
									onUpdateBlock(block.id, (b) => {
										const current = b.replyMessage ?? '';
										const sep = current && !current.endsWith(' ') ? ' ' : '';
										return { ...b, replyMessage: `${current}${sep}${token}` };
									});
								}}
								title={`Insertar {{${chip.key}}}`}
								class="inline-flex items-center rounded-full border border-border bg-background px-2 py-0.5 text-[10px] font-medium text-muted-foreground hover:border-primary/50 hover:text-foreground transition-colors cursor-pointer"
							>
								+{chip.label}
							</button>
						{/each}
					</div>
				</div>
				<label class="flex items-start gap-2 text-[11px] cursor-pointer">
					<input
						type="checkbox"
						checked={block.autoRespond !== false}
						onchange={(e) => {
							const checked = e.currentTarget.checked;
							onUpdateBlock(block.id, (b) => ({ ...b, autoRespond: checked }));
						}}
						class="mt-0.5 size-3.5 rounded border-input accent-primary"
					/>
					<span class="text-foreground">
						Responder automáticamente al avanzar (si el bot no está pausado)
					</span>
				</label>

				<details class="group border-t border-violet-500/20 pt-2">
					<summary class="flex items-center justify-between gap-2 cursor-pointer list-none select-none [&::-webkit-details-marker]:hidden">
						<span class="text-[11px] font-semibold text-foreground">
							Campos a completar al avanzar ({(block.inputFields ?? []).length})
						</span>
						<ChevronDown class="size-3.5 text-muted-foreground transition-transform group-open:rotate-180" />
					</summary>
					<div class="pt-2 space-y-2">
						<div class="flex justify-end">
							<Button
								type="button"
								variant="outline"
								size="sm"
								class="h-6 px-2 text-[10px] gap-1 cursor-pointer"
								onclick={() => {
									onUpdateBlock(block.id, (b) => ({
										...b,
										inputFields: [
											...(b.inputFields ?? []),
											{
												key: `campo_${(b.inputFields ?? []).length + 1}`,
												label: '',
												placeholder: '',
												required: true
											}
										]
									}));
								}}
							>
								<Plus class="size-3" />
								<span>Agregar campo</span>
							</Button>
						</div>

					{#if (block.inputFields ?? []).length > 0}
						<div class="space-y-2">
							{#each block.inputFields ?? [] as field, fi (fi)}
								<div class="rounded-lg border border-border bg-background p-2 space-y-1.5">
									<div class="flex items-center gap-1.5">
										<input
											type="text"
											value={field.key}
											oninput={(e) => {
												const val = e.currentTarget.value;
												onUpdateBlock(block.id, (b) => ({
													...b,
													inputFields: (b.inputFields ?? []).map((f, idx) =>
														idx === fi ? { ...f, key: val } : f
													)
												}));
											}}
											placeholder="Variable (ej. precio_cotizado)"
											class="h-7 flex-1 min-w-0 rounded border border-input bg-background px-2 font-mono text-[11px]"
										/>
										<Button
											type="button"
											variant="ghost"
											size="icon"
											class="size-7 shrink-0 text-destructive hover:bg-destructive/10 cursor-pointer"
											title="Eliminar campo"
											onclick={() => {
												onUpdateBlock(block.id, (b) => ({
													...b,
													inputFields: (b.inputFields ?? []).filter((_, idx) => idx !== fi)
												}));
											}}
										>
											<Trash2 class="size-3" />
										</Button>
									</div>
									<input
										type="text"
										value={field.label}
										oninput={(e) => {
											const val = e.currentTarget.value;
											onUpdateBlock(block.id, (b) => ({
												...b,
												inputFields: (b.inputFields ?? []).map((f, idx) =>
													idx === fi ? { ...f, label: val } : f
												)
											}));
										}}
										placeholder="Etiqueta visible (ej. Precio cotizado $)"
										class="h-7 w-full rounded border border-input bg-background px-2 text-[11px]"
									/>
									<input
										type="text"
										value={field.placeholder ?? ''}
										oninput={(e) => {
											const val = e.currentTarget.value;
											onUpdateBlock(block.id, (b) => ({
												...b,
												inputFields: (b.inputFields ?? []).map((f, idx) =>
													idx === fi ? { ...f, placeholder: val } : f
												)
											}));
										}}
										placeholder="Placeholder (opcional, ej. 25000)"
										class="h-7 w-full rounded border border-input bg-background px-2 text-[11px]"
									/>
									<div class="flex flex-wrap items-center gap-3 pt-0.5 text-[10px]">
										<label class="flex items-center gap-1 cursor-pointer">
											<input
												type="checkbox"
												checked={field.required === true}
												onchange={(e) => {
													const checked = e.currentTarget.checked;
													onUpdateBlock(block.id, (b) => ({
														...b,
														inputFields: (b.inputFields ?? []).map((f, idx) =>
															idx === fi ? { ...f, required: checked } : f
														)
													}));
												}}
												class="size-3 rounded border-input accent-primary"
											/>
											<span>Requerido</span>
										</label>
										<label class="flex items-center gap-1 cursor-pointer">
											<input
												type="checkbox"
												checked={field.applyToDraftUnitPrice === true}
												onchange={(e) => {
													const checked = e.currentTarget.checked;
													onUpdateBlock(block.id, (b) => ({
														...b,
														inputFields: (b.inputFields ?? []).map((f, idx) =>
															idx === fi ? { ...f, applyToDraftUnitPrice: checked } : f
														)
													}));
												}}
												class="size-3 rounded border-input accent-primary"
											/>
											<span>Aplicar como precio del borrador</span>
										</label>
									</div>
								</div>
							{/each}
						</div>
					{/if}
					</div>
				</details>

				<!-- Acciones programáticas (0 créditos IA) al presionar el botón -->
				<details class="group border-t border-sky-500/20 pt-2">
					<summary class="flex items-center justify-between gap-2 cursor-pointer list-none select-none [&::-webkit-details-marker]:hidden">
						<span class="text-[11px] font-semibold">
							Acciones al presionar ({(block.actions ?? []).length})
						</span>
						<ChevronDown class="size-3.5 text-muted-foreground transition-transform group-open:rotate-180" />
					</summary>
					<div class="pt-2 space-y-1.5">
						<div class="flex justify-end">
							<select
								aria-label="Agregar acción al botón"
								value=""
								onchange={(e) => {
									const chosen = e.currentTarget.value as StateLifecycleAction['type'] | '';
									if (!chosen) return;
									e.currentTarget.value = '';
									const id = `act_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
									let nextAction: StateLifecycleAction;
									if (chosen === 'commit_draft') {
										nextAction = { id, type: 'commit_draft' };
									} else if (chosen === 'discard_draft') {
										nextAction = { id, type: 'discard_draft' };
									} else if (chosen === 'resume_bot') {
										nextAction = { id, type: 'resume_bot' };
									} else if (chosen === 'pause_bot') {
										nextAction = { id, type: 'pause_bot', mode: 'minutes', durationMinutes: 60 };
									} else if (chosen === 'set_variables') {
										nextAction = { id, type: 'set_variables', values: { estado_manual: 'ok' } };
									} else if (chosen === 'reset_flow') {
										nextAction = { id, type: 'reset_flow' };
									} else {
										return;
									}
									onUpdateBlock(block.id, (b) => ({
										...b,
										actions: [...(b.actions ?? []), nextAction]
									}));
								}}
								class="h-6 rounded-md border border-sky-500/40 bg-background px-1.5 text-[10px] font-semibold text-sky-700 dark:text-sky-300 cursor-pointer"
							>
								<option value="">+ Agregar acción</option>
								<option value="commit_draft">Confirmar borrador</option>
								<option value="discard_draft">Descartar borrador</option>
								<option value="resume_bot">Reanudar bot</option>
								<option value="pause_bot">Pausar bot</option>
								<option value="set_variables">Guardar variables</option>
								<option value="reset_flow">Reiniciar flujo (volver al inicio)</option>
							</select>
						</div>
						<p class="text-[10px] text-muted-foreground leading-snug">
							Se ejecutan antes de pasar al siguiente estado. Si confirmar borrador falla, el estado no avanza.
						</p>
						{#if (block.actions ?? []).length > 0}
							<div class="space-y-1.5">
								{#each block.actions ?? [] as action, ai (action.id)}
									<div class="space-y-1.5 rounded-lg border border-border bg-background/80 p-2">
										<div class="flex items-center justify-between gap-1.5">
											<span class="text-[11px] font-semibold">
												{#if action.type === 'commit_draft'}
													Confirmar borrador
												{:else if action.type === 'discard_draft'}
													Descartar borrador
												{:else if action.type === 'resume_bot'}
													Reanudar bot
												{:else if action.type === 'pause_bot'}
													Pausar bot
												{:else if action.type === 'set_variables'}
													Guardar variables
												{:else if action.type === 'reset_flow'}
													Reiniciar flujo (volver al inicio)
												{:else if action.type === 'notify'}
													Notificar ({action.topicId})
												{/if}
											</span>
											<button
												type="button"
												onclick={() =>
													onUpdateBlock(block.id, (b) => ({
														...b,
														actions: (b.actions ?? []).filter((_, idx) => idx !== ai)
													}))}
												class="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive cursor-pointer"
												title="Quitar acción"
											>
												<X class="size-3" />
											</button>
										</div>
										{#if action.type === 'pause_bot'}
											<div class="flex items-center gap-1.5">
												<select
													value={action.mode}
													onchange={(e) => {
														const mode = e.currentTarget.value as 'minutes' | 'end_of_day';
														onUpdateBlock(block.id, (b) => ({
															...b,
															actions: (b.actions ?? []).map((a, idx) =>
																idx === ai && a.type === 'pause_bot'
																	? { ...a, mode, durationMinutes: mode === 'minutes' ? a.durationMinutes ?? 60 : undefined }
																	: a
															)
														}));
													}}
													class="h-7 rounded border border-input bg-background px-1.5 text-[11px]"
												>
													<option value="minutes">Minutos</option>
													<option value="end_of_day">Hasta fin del día</option>
												</select>
												{#if action.mode === 'minutes'}
													<input
														type="number"
														min="1"
														value={action.durationMinutes ?? 60}
														oninput={(e) => {
															const mins = Math.max(1, Number(e.currentTarget.value) || 60);
															onUpdateBlock(block.id, (b) => ({
																...b,
																actions: (b.actions ?? []).map((a, idx) =>
																	idx === ai && a.type === 'pause_bot' ? { ...a, durationMinutes: mins } : a
																)
															}));
														}}
														class="h-7 w-20 rounded border border-input bg-background px-2 text-[11px]"
													/>
												{/if}
											</div>
										{:else if action.type === 'set_variables'}
											<input
												type="text"
												value={Object.entries(action.values)
													.map(([k, v]) => `${k}=${v}`)
													.join(', ')}
												oninput={(e) => {
													const parsed: Record<string, string> = {};
													for (const part of e.currentTarget.value.split(',')) {
														const eqIdx = part.indexOf('=');
														if (eqIdx > 0) {
															const k = part.slice(0, eqIdx).trim();
															const v = part.slice(eqIdx + 1).trim();
															if (k) parsed[k] = v;
														}
													}
													onUpdateBlock(block.id, (b) => ({
														...b,
														actions: (b.actions ?? []).map((a, idx) =>
															idx === ai && a.type === 'set_variables' ? { ...a, values: parsed } : a
														)
													}));
												}}
												placeholder="clave=valor, otra=valor"
												class="h-7 w-full rounded border border-input bg-background px-2 font-mono text-[11px]"
											/>
										{/if}
									</div>
								{/each}
							</div>
						{/if}
					</div>
				</details>
			</div>
		{:else if block.mode === 'deterministic'}
			{@const isMediaMatch =
				block.matchType === 'media_any' ||
				block.matchType === 'media_image' ||
				block.matchType === 'media_audio' ||
				block.matchType === 'media_video'}
			<div class="space-y-2 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3">
				<div class="space-y-1">
					<Label for="inspector-block-matchtype" class="text-xs font-semibold">Coincidencia</Label>
					<select
						id="inspector-block-matchtype"
						value={block.matchType ?? 'exact'}
						onchange={(e) => {
							const mt = e.currentTarget.value as AgentFlowTransitionMatchType;
							onUpdateBlock(block.id, (b) => ({ ...b, matchType: mt }));
						}}
						class="flex h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
					>
						<option value="exact">Exacta (ej. "1", "menu")</option>
						<option value="contains">Contiene texto</option>
						<option value="regex">Expresión regular (RegEx)</option>
						<option value="media_image">Archivo multimedia: Imagen</option>
						<option value="media_any">Archivo multimedia: Cualquiera (imagen, audio o video)</option>
						<option value="media_audio">Archivo multimedia: Audio</option>
						<option value="media_video">Archivo multimedia: Video</option>
					</select>
				</div>
				{#if isMediaMatch}
					<p class="text-[11px] text-muted-foreground">
						Se dispara automáticamente (0 tokens) cuando el cliente envía este tipo de archivo, incluso sin texto.
					</p>
				{:else}
					<div class="space-y-1">
						<Label for="inspector-block-patterns" class="text-xs font-semibold">
							Patrones (separados por coma o línea)
						</Label>
						<textarea
							id="inspector-block-patterns"
							value={(block.patterns ?? []).join('\n')}
							oninput={(e) => {
								const list = e.currentTarget.value
									.split(/[\n,]/)
									.map((p) => p.trim())
									.filter(Boolean);
								onUpdateBlock(block.id, (b) => ({ ...b, patterns: list }));
							}}
							rows="3"
							class="flex w-full rounded-md border border-input bg-background px-2.5 py-1.5 font-mono text-[11px]"
							placeholder={'1\ncatalogo\nver productos'}
						></textarea>
					</div>
				{/if}
			</div>
		{/if}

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
