<script lang="ts">
	import type { AgentFlowTransitionMatchType } from '#lib/features/ai/domain/agent-flow.entity';
	import { Label } from '#lib/components/ui/label';
	import type { TransitionBlock } from './flow-canvas.types';

	let {
		block,
		onUpdate
	}: {
		block: TransitionBlock;
		onUpdate: (updater: (b: TransitionBlock) => TransitionBlock) => void;
	} = $props();

	const isMediaMatch = $derived(
		block.matchType === 'media_any' ||
			block.matchType === 'media_image' ||
			block.matchType === 'media_audio' ||
			block.matchType === 'media_video'
	);
</script>

<div class="space-y-2 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3">
	<div class="space-y-1">
		<Label for="inspector-block-matchtype" class="text-xs font-semibold">Coincidencia</Label>
		<select
			id="inspector-block-matchtype"
			value={block.matchType ?? 'exact'}
			onchange={(e) => {
				const mt = e.currentTarget.value as AgentFlowTransitionMatchType;
				onUpdate((b) => ({ ...b, matchType: mt }));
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
					onUpdate((b) => ({ ...b, patterns: list }));
				}}
				rows="3"
				class="flex w-full rounded-md border border-input bg-background px-2.5 py-1.5 font-mono text-[11px]"
				placeholder={'1\ncatalogo\nver productos'}
			></textarea>
		</div>
	{/if}
</div>
