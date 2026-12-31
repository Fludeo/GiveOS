<script lang="ts">
	import { Button } from '#lib/components/ui/button';
	import Bot from '@lucide/svelte/icons/bot';
	import CheckCheck from '@lucide/svelte/icons/check-check';
	import FilePenLine from '@lucide/svelte/icons/file-pen-line';
	import MessageSquare from '@lucide/svelte/icons/message-square';
	import ReceiptText from '@lucide/svelte/icons/receipt-text';
	import { formatCurrency } from '#lib/utils/format-currency';
	import { formatFullDateTime, formatSmartDate } from '#lib/utils/format-date';
	import { renderSimpleMarkdown } from '#lib/utils/simple-markdown';
	import { extractDraftLineDisplay } from '#lib/features/drafts/domain/draft-display';
	import type { ChatOrderDraftSummary } from '#lib/features/messaging/domain/chat.entity';
	import type { WhatsAppMessage } from '#lib/features/integrations/whatsapp/domain/whatsapp.entity';
	import {
		formatPhoneNumber,
		formatTime,
		getLocalDayKey,
		getMessageAttachments,
		isAttachmentPlaceholderOnly,
		resolveMediaUrl,
		type Conversation
	} from './chat-workspace.helpers';

	let {
		activeConversation,
		activeDraft,
		currencySymbol = '$',
		highlightedMessageId,
		scrollContainer = $bindable<HTMLDivElement | null>(null),
		onOpenOrderPanel,
		onMarkAsRead
	}: {
		activeConversation: Conversation;
		activeDraft: ChatOrderDraftSummary | null;
		currencySymbol?: string;
		highlightedMessageId: string | null;
		scrollContainer: HTMLDivElement | null;
		onOpenOrderPanel: () => void;
		onMarkAsRead: (msg: WhatsAppMessage) => void;
	} = $props();

	let failedMediaUrls = $state<Record<string, boolean>>({});
</script>

<!-- Resumen de Borrador en curso fijado arriba del hilo -->
{#if activeDraft}
	<div class="shrink-0 border-b border-primary/25 bg-primary/5 px-3.5 py-2.5 text-xs">
		<div class="flex flex-wrap items-start justify-between gap-2">
			<div class="min-w-0 flex-1 space-y-1">
				<div class="flex items-center gap-2">
					<FilePenLine class="size-3.5 text-primary shrink-0" />
					<span class="font-bold text-foreground">Borrador en curso</span>
					<span class="tabular-nums font-bold text-foreground">
						{formatCurrency(activeDraft.estimatedTotal, currencySymbol)}
					</span>
				</div>
				{#if activeDraft.items.length > 0}
					<div class="text-[11px] text-foreground/90 flex flex-wrap gap-x-3 gap-y-0.5">
						{#each activeDraft.items as item}
							{@const lineDisplay = extractDraftLineDisplay(item)}
							<div class="inline-flex flex-wrap items-baseline gap-x-1.5">
								<span>· {item.quantity}× {item.productName}</span>
								{#if lineDisplay.optionsSummary}
									<span class="text-[10px] text-primary/90">({lineDisplay.optionsSummary})</span>
								{/if}
								{#if lineDisplay.notes}
									<span class="text-[10px] text-muted-foreground italic">· {lineDisplay.notes}</span>
								{/if}
							</div>
						{/each}
					</div>
				{/if}
				{#if activeDraft.missingFields.length > 0}
					<p class="text-[11px] text-amber-700 dark:text-amber-300">
						Falta: {activeDraft.missingFields.join(', ')}
					</p>
				{:else}
					<p class="text-[11px] text-emerald-700 dark:text-emerald-400">
						Datos completos · esperando comprobante o confirmación manual
					</p>
				{/if}
			</div>
			<Button
				type="button"
				size="sm"
				variant="outline"
				class="h-8 sm:h-7 px-2.5 text-xs sm:text-[11px] font-semibold cursor-pointer shrink-0"
				onclick={onOpenOrderPanel}
			>
				Editar borrador
			</Button>
		</div>
	</div>
{/if}

<!-- Área de Mensajes del Chat con Scroll (flex-1 min-h-0 overflow-y-auto) -->
<div
	bind:this={scrollContainer}
	class="flex-1 min-h-0 overflow-y-auto p-4 space-y-3 bg-muted/5 flex flex-col"
>
	{#if activeConversation.messages.length === 0}
		<div class="flex flex-1 flex-col items-center justify-center py-12 text-center space-y-2 text-muted-foreground">
			<div class="flex size-12 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
				<MessageSquare class="size-6" />
			</div>
			<p class="text-sm font-semibold text-foreground">
				Nuevo chat con {activeConversation.contactName}
			</p>
			<p class="text-xs max-w-xs">
				Aún no hay mensajes con este número ({formatPhoneNumber(activeConversation.phone)}). Escribe abajo para iniciar la conversación.
			</p>
		</div>
	{/if}
	{#each activeConversation.messages as msg, i (`${msg.id}_${i}`)}
		{@const showDayDivider =
			i === 0 ||
			getLocalDayKey(activeConversation.messages[i - 1].timestamp) !==
				getLocalDayKey(msg.timestamp)}
		{#if showDayDivider}
			<div class="flex justify-center py-1">
				<span
					class="rounded-full border border-border/60 bg-background/90 px-3 py-0.5 text-[10px] font-semibold text-muted-foreground shadow-2xs"
					title={formatFullDateTime(msg.timestamp)}
				>
					{formatSmartDate(msg.timestamp)}
				</span>
			</div>
		{/if}
		{@const attachments = getMessageAttachments(msg)}
		{@const hasImageAttachment = attachments.some((a) => a.type === 'image' || a.type === 'sticker')}
		<div
			data-message-id={msg.id}
			class="flex flex-col {msg.fromMe ? 'items-end' : 'items-start'}"
		>
			<div
				class="max-w-[85%] sm:max-w-lg lg:max-w-xl rounded-2xl text-xs shadow-2xs relative group overflow-hidden transition-all duration-300 {highlightedMessageId === msg.id
					? 'ring-2 ring-primary ring-offset-2 ring-offset-background'
					: ''} {hasImageAttachment
					? 'p-0'
					: 'p-3 space-y-1.5'} {msg.fromMe
					? msg.isBot
						? 'bg-zinc-900 text-zinc-50 dark:bg-zinc-800 dark:border dark:border-zinc-700 dark:text-zinc-100 rounded-tr-xs'
						: 'border border-yellow-400 bg-background/80 text-foreground dark:border-yellow-400/80 rounded-tr-xs'
					: 'bg-card border border-border text-foreground rounded-tl-xs'}"
			>
				{#if msg.fromMe}
					<div class="flex items-center gap-1.5 text-[10px] font-semibold {hasImageAttachment ? 'px-3 pt-2 pb-1' : ''} {msg.isBot ? 'text-zinc-300' : 'text-muted-foreground'}">
						{#if msg.isBot}
							<Bot class="size-3 text-tertiary" />
							<span>Bot IA</span>
						{:else}
							<span>
								{msg.senderName && msg.senderName !== 'Yo (GiveOS)'
									? msg.senderName
									: 'Equipo'}
							</span>
						{/if}
					</div>
				{/if}

				{#if attachments.length > 0}
					<div class="flex flex-col {hasImageAttachment ? 'gap-0.5' : 'gap-1.5 mb-1.5'}">
						{#each attachments as att, attIdx (`${msg.id}-att-${attIdx}`)}
							{@const proxyUrl = resolveMediaUrl(att.url)}
							{#if att.type === 'image' || att.type === 'sticker'}
								{#if failedMediaUrls[att.url]}
									<div
										class="px-3 py-2 bg-muted/40 text-[11px] text-muted-foreground"
									>
										Imagen expirada o no disponible
									</div>
								{:else}
									<a
										href={proxyUrl}
										target="_blank"
										rel="noopener noreferrer"
										class="block overflow-hidden"
										title="Abrir imagen en tamaño completo"
									>
										<img
											src={proxyUrl}
											alt={att.filename || 'Imagen'}
											class="block max-w-[260px] max-h-[280px] w-full object-cover"
											loading="lazy"
											onerror={() => {
												failedMediaUrls = { ...failedMediaUrls, [att.url]: true };
											}}
										/>
									</a>
								{/if}
							{:else if att.type === 'audio'}
								<audio controls preload="metadata" src={proxyUrl} class="max-w-[240px] h-9">
									Tu navegador no soporta audio.
								</audio>
							{:else if att.type === 'video'}
								<video
									controls
									preload="metadata"
									src={proxyUrl}
									class="max-w-[260px] max-h-[240px] rounded-lg"
								>
									<track kind="captions" />
								</video>
							{:else}
								<a
									href={proxyUrl}
									target="_blank"
									rel="noopener noreferrer"
									class="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-border/60 bg-background/60 text-xs font-medium hover:bg-background transition-colors truncate max-w-[240px]"
								>
									<ReceiptText class="size-3.5 shrink-0" />
									<span class="truncate">{att.filename || 'Abrir archivo'}</span>
								</a>
							{/if}
						{/each}
					</div>
				{/if}

				{#if !isAttachmentPlaceholderOnly(msg.text, attachments)}
					{#if msg.key?.isAudioTranscript}
						<div class="text-xs text-muted-foreground italic leading-relaxed select-text break-words pt-0.5 {hasImageAttachment ? 'px-3 pt-1.5' : ''}">
							<span class="not-italic font-medium text-[10px] uppercase tracking-wide opacity-75 mr-1">Transcripción:</span>{msg.text}
						</div>
					{:else}
						<div class="leading-relaxed select-text break-words [&_strong]:font-bold [&_ul]:my-1 [&_ol]:my-1 [&_p]:mb-1.5 [&_p:last-child]:mb-0 {hasImageAttachment ? 'px-3 pt-1.5' : ''}">
							{@html renderSimpleMarkdown(msg.text)}
						</div>
					{/if}
				{/if}

				<div
					class="flex items-center justify-end gap-1.5 text-[10px] {hasImageAttachment ? 'px-3 py-1.5' : 'pt-0.5'} {msg.fromMe
						? msg.isBot
							? 'text-zinc-400'
							: 'text-tertiary-foreground/75'
						: 'text-muted-foreground'}"
				>
					<span title={formatFullDateTime(msg.timestamp)}>{formatTime(msg.timestamp)}</span>
					{#if msg.fromMe}
						<CheckCheck class="size-3.5 {msg.isBot ? 'text-zinc-400' : 'text-tertiary-foreground/80'}" />
					{:else if !msg.isRead}
						<button
							type="button"
							class="opacity-0 group-hover:opacity-100 hover:underline cursor-pointer text-success dark:text-success/90"
							onclick={() => onMarkAsRead(msg)}
						>
							Leído
						</button>
					{/if}
				</div>
			</div>
		</div>
	{/each}
</div>
