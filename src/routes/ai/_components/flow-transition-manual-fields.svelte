<script lang="ts">
	import { Button } from '#lib/components/ui/button';
	import { Label } from '#lib/components/ui/label';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Plus from '@lucide/svelte/icons/plus';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import type { TransitionBlock } from './flow-canvas.types';

	let {
		block,
		onUpdate
	}: {
		block: TransitionBlock;
		onUpdate: (updater: (b: TransitionBlock) => TransitionBlock) => void;
	} = $props();

	const hasReplyMsg = $derived(Boolean(block.replyMessage?.trim()));
	const hasInputFields = $derived((block.inputFields ?? []).length > 0);
	const hasResetAction = $derived(
		(block.actions ?? []).some((a) => a.enabled !== false && a.type === 'reset_flow')
	);
	const autoRespondOverridden = $derived(hasReplyMsg || hasResetAction);
</script>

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
				onUpdate((b) => ({ ...b, buttonLabel: val }));
			}}
			placeholder="Ej. Aprobar cotización / Pasar a pago"
			class="flex h-9 sm:h-8 w-full rounded-md border border-input bg-background px-2.5 text-base sm:text-xs"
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
				onUpdate((b) => ({ ...b, replyMessage: val }));
			}}
			placeholder={'Ej. ¡Gracias {{nombreCliente}}! Tu pedido #{{order_number}} quedó confirmado por ${{order_total}}.'}
			class="flex w-full rounded-md border border-input bg-background px-2.5 py-2 text-base sm:text-xs leading-relaxed resize-y"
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
						onUpdate((b) => {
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
	<div class="space-y-1">
		<label
			class="flex items-start gap-2 text-[11px] {autoRespondOverridden
				? 'opacity-55 cursor-not-allowed'
				: 'cursor-pointer'}"
		>
			<input
				type="checkbox"
				disabled={autoRespondOverridden}
				checked={!autoRespondOverridden && block.autoRespond !== false}
				onchange={(e) => {
					const checked = e.currentTarget.checked;
					onUpdate((b) => ({ ...b, autoRespond: checked }));
				}}
				class="mt-0.5 size-3.5 rounded border-input accent-primary"
			/>
			<span class="text-foreground">
				Responder automáticamente al avanzar (si el bot no está pausado)
			</span>
		</label>
		{#if hasReplyMsg}
			<p class="pl-5 text-[10px] text-muted-foreground leading-snug">
				Se enviará el mensaje de respuesta fijo de arriba en lugar de la respuesta automática del estado destino.
			</p>
		{:else if hasResetAction}
			<p class="pl-5 text-[10px] text-muted-foreground leading-snug">
				Desactivado porque el botón reinicia el flujo al inicio (podés usar el mensaje fijo de arriba si querés avisar al cliente).
			</p>
		{/if}
	</div>

	<div class="space-y-1">
		<label
			class="flex items-start gap-2 text-[11px] {hasInputFields
				? 'opacity-55 cursor-not-allowed'
				: 'cursor-pointer'}"
		>
			<input
				type="checkbox"
				disabled={hasInputFields}
				checked={hasInputFields || block.requireConfirmation !== false}
				onchange={(e) => {
					const checked = e.currentTarget.checked;
					onUpdate((b) => ({ ...b, requireConfirmation: checked }));
				}}
				class="mt-0.5 size-3.5 rounded border-input accent-primary"
			/>
			<span class="text-foreground">
				Pedir confirmación en un modal antes de ejecutar
			</span>
		</label>
		{#if hasInputFields}
			<p class="pl-5 text-[10px] text-muted-foreground leading-snug">
				Ya se abre un modal porque este botón pide campos al operador (no se pide una segunda confirmación).
			</p>
		{:else if block.requireConfirmation === false}
			<p class="pl-5 text-[10px] text-muted-foreground leading-snug">
				Se ejecutará inmediatamente al primer clic sin pedir confirmación.
			</p>
		{/if}
	</div>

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
						onUpdate((b) => ({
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
										onUpdate((b) => ({
											...b,
											inputFields: (b.inputFields ?? []).map((f, idx) =>
												idx === fi ? { ...f, key: val } : f
											)
										}));
									}}
									placeholder="Variable (ej. precio_cotizado)"
									class="h-9 sm:h-7 flex-1 min-w-0 rounded border border-input bg-background px-2 font-mono text-base sm:text-[11px]"
								/>
								<Button
									type="button"
									variant="ghost"
									size="icon"
									class="size-7 shrink-0 text-destructive hover:bg-destructive/10 cursor-pointer"
									title="Eliminar campo"
									onclick={() => {
										onUpdate((b) => ({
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
									onUpdate((b) => ({
										...b,
										inputFields: (b.inputFields ?? []).map((f, idx) =>
											idx === fi ? { ...f, label: val } : f
										)
									}));
								}}
								placeholder="Etiqueta visible (ej. Precio cotizado $)"
								class="h-9 sm:h-7 w-full rounded border border-input bg-background px-2 text-base sm:text-[11px]"
							/>
							<input
								type="text"
								value={field.placeholder ?? ''}
								oninput={(e) => {
									const val = e.currentTarget.value;
									onUpdate((b) => ({
										...b,
										inputFields: (b.inputFields ?? []).map((f, idx) =>
											idx === fi ? { ...f, placeholder: val } : f
										)
									}));
								}}
								placeholder="Placeholder (opcional, ej. 25000)"
								class="h-9 sm:h-7 w-full rounded border border-input bg-background px-2 text-base sm:text-[11px]"
							/>
							<div class="flex flex-wrap items-center gap-3 pt-0.5 text-[10px]">
								<label class="flex items-center gap-1 cursor-pointer">
									<input
										type="checkbox"
										checked={field.required === true}
										onchange={(e) => {
											const checked = e.currentTarget.checked;
											onUpdate((b) => ({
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
							</div>
						</div>
					{/each}
				</div>
			{/if}
		</div>
	</details>
</div>
