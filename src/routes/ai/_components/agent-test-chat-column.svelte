<script lang="ts">
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import Bot from '@lucide/svelte/icons/bot';
	import Send from '@lucide/svelte/icons/send';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import ImageIcon from '@lucide/svelte/icons/image';
	import Mic from '@lucide/svelte/icons/mic';
	import Video from '@lucide/svelte/icons/video';
	import { renderSimpleMarkdown } from '#lib/utils/simple-markdown';
	import type { TestChatMessageItem, TestMediaOverride } from './agent-test-helpers';

	let {
		mobileActive,
		messages,
		inputText = $bindable(),
		isSending,
		onSendMessage
	}: {
		mobileActive: boolean;
		messages: TestChatMessageItem[];
		inputText: string;
		isSending: boolean;
		onSendMessage: (overrideMedia?: TestMediaOverride) => void;
	} = $props();
</script>

<!-- Columna Izquierda: Chat -->
<div class="{mobileActive ? 'flex' : 'hidden lg:flex'} flex-1 lg:col-span-7 flex-col min-h-0">
	<!-- Conversación -->
	<div class="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3 bg-muted/10">
		{#if messages.length === 0}
			<div class="flex flex-col items-center justify-center h-full text-center py-10 space-y-2">
				<Bot class="size-8 text-muted-foreground/50" />
				<p class="text-xs font-semibold text-foreground">Envía un mensaje para probar tu agente</p>
				<p class="text-[11px] text-muted-foreground max-w-xs">
					Ej: "Hola, ¿qué tortas tienen?" o "Quiero encargar 1 torta para el sábado".
				</p>
			</div>
		{:else}
			{#each messages as msg (msg.id)}
				<div class="flex flex-col {msg.role === 'user' ? 'items-end' : 'items-start'} space-y-1">
					<div
						class="max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed {msg.role === 'user'
							? 'bg-primary text-primary-foreground rounded-br-sm whitespace-pre-wrap'
							: 'border border-border bg-card text-foreground rounded-bl-sm shadow-2xs break-words [&_strong]:font-bold [&_ul]:my-1 [&_ol]:my-1 [&_p]:mb-1.5 [&_p:last-child]:mb-0'}"
					>
						{#if msg.role === 'assistant'}
							{@html renderSimpleMarkdown(msg.text)}
						{:else}
							{msg.text}
						{/if}
					</div>

					{#if msg.role === 'assistant'}
						<div class="flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground px-1">
							{#if msg.toolExecuted}
								<span class="rounded bg-secondary/15 px-1.5 py-0.5 font-mono font-semibold text-secondary">
									tool: {msg.toolExecuted}
								</span>
							{/if}
							{#if msg.flowTrace?.transitionedTo}
								<span class="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-0.5 font-medium text-amber-700 dark:text-amber-300">
									{msg.flowTrace.stateName}
									<ArrowRight class="size-2.5" />
									{msg.flowTrace.transitionedTo.stateName}
								</span>
							{/if}
							{#if msg.usage}
								<span class="font-mono">
									in:{msg.usage.uncachedInputTokens} cache:{msg.usage.cachedTokens} out:{msg.usage.outputTokens}
								</span>
							{/if}
							{#if msg.durationMs}
								<span class="font-mono">· {msg.durationMs}ms</span>
							{/if}
						</div>
					{/if}
					{#if msg.flowTrace?.lifecycleLogs && msg.flowTrace.lifecycleLogs.length > 0}
						<div class="mt-1 space-y-0.5 rounded-lg border border-indigo-500/25 bg-indigo-500/5 px-2.5 py-1.5 text-[10px] text-indigo-700 dark:text-indigo-300">
							{#each msg.flowTrace.lifecycleLogs as log, idx (idx)}
								<div class="font-mono">{log}</div>
							{/each}
						</div>
					{/if}
				</div>
			{/each}
		{/if}

		{#if isSending}
			<div class="flex items-start">
				<div class="rounded-2xl border border-border bg-card px-3.5 py-2 text-xs text-muted-foreground">
					Pensando...
				</div>
			</div>
		{/if}
	</div>

	<!-- Input responsivo sin desborde en 360px -->
	<div class="border-t border-border bg-card p-3 sm:p-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] space-y-2">
		<div class="flex items-center gap-1.5 overflow-x-auto">
			<span class="text-[10px] font-semibold text-muted-foreground shrink-0">Simular adjunto:</span>
			<Button
				type="button"
				variant="outline"
				size="sm"
				class="h-7 px-2 text-[11px] gap-1 shrink-0 text-muted-foreground hover:text-foreground cursor-pointer"
				disabled={isSending}
				onclick={() => onSendMessage({ imageCount: 1 })}
			>
				<ImageIcon class="size-3.5" />
				<span>Imagen</span>
			</Button>
			<Button
				type="button"
				variant="outline"
				size="sm"
				class="h-7 px-2 text-[11px] gap-1 shrink-0 text-muted-foreground hover:text-foreground cursor-pointer"
				disabled={isSending}
				onclick={() => onSendMessage({ audioCount: 1 })}
			>
				<Mic class="size-3.5" />
				<span>Audio</span>
			</Button>
			<Button
				type="button"
				variant="outline"
				size="sm"
				class="h-7 px-2 text-[11px] gap-1 shrink-0 text-muted-foreground hover:text-foreground cursor-pointer"
				disabled={isSending}
				onclick={() => onSendMessage({ videoCount: 1 })}
			>
				<Video class="size-3.5" />
				<span>Video</span>
			</Button>
		</div>

		<form
			onsubmit={(e) => {
				e.preventDefault();
				onSendMessage();
			}}
			class="flex items-center gap-2"
		>
			<Input
				bind:value={inputText}
				placeholder="Escribe un mensaje de prueba..."
				enterkeyhint="send"
				class="h-11 sm:h-10 text-base sm:text-xs flex-1"
				disabled={isSending}
			/>
			<Button type="submit" size="sm" class="h-11 sm:h-10 px-4 gap-1.5 shrink-0 cursor-pointer" disabled={isSending || !inputText.trim()} aria-label="Enviar">
				<Send class="size-4 sm:size-3.5" />
				<span class="hidden sm:inline">Enviar</span>
			</Button>
		</form>
	</div>
</div>
