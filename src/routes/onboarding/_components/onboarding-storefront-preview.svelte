<script lang="ts">
	import { Badge } from '#lib/components/ui/badge';
	import Clock from '@lucide/svelte/icons/clock';
	import MessageCircle from '@lucide/svelte/icons/message-circle';
	import Globe from '@lucide/svelte/icons/globe';

	let {
		name,
		slug,
		description,
		whatsapp,
		previewInitials,
		isOpen,
		schedulePreview,
		canProceedStep1
	}: {
		name: string;
		slug: string;
		description: string;
		whatsapp: string;
		previewInitials: string;
		isOpen: boolean;
		schedulePreview: string;
		canProceedStep1: boolean;
	} = $props();
</script>

<!-- Columna Derecha (Desktop lg+): Vista Previa en Vivo de su Tienda Pública -->
<aside class="hidden lg:col-span-5 lg:block">
	<div class="sticky top-24 space-y-4">
		<div class="flex items-center justify-between px-1">
			<span class="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
				<Globe class="size-3.5 text-primary" />
				<span>Vista previa en vivo</span>
			</span>
			<Badge variant="outline" class="font-mono text-[11px]">
				{slug.trim() ? `${slug.trim()}.giveo.net` : 'tu-tienda.giveo.net'}
			</Badge>
		</div>

		<!-- Marco tipo navegador -->
		<div class="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
			<div class="flex items-center gap-2 border-b border-border bg-muted/40 px-4 py-2.5">
				<div class="flex items-center gap-1.5">
					<span class="size-2.5 rounded-full bg-border"></span>
					<span class="size-2.5 rounded-full bg-border"></span>
					<span class="size-2.5 rounded-full bg-border"></span>
				</div>
				<div
					class="flex-1 truncate rounded-md border border-border/70 bg-background px-2.5 py-1 text-center font-mono text-[11px] text-muted-foreground"
				>
					https://{slug.trim() || 'tu-tienda'}.giveo.net
				</div>
			</div>

			<div class="space-y-5 p-6">
				<div class="flex items-start gap-3.5">
					<div
						class="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-base font-bold text-primary ring-1 ring-primary/20"
					>
						{previewInitials}
					</div>
					<div class="min-w-0 space-y-1.5">
						<h2 class="truncate text-lg font-bold tracking-tight text-foreground">
							{name.trim() || 'Nombre de tu negocio'}
						</h2>
						<div>
							{#if isOpen}
								<Badge variant="secondary" class="gap-1.5 text-[11px]">
									<span class="size-1.5 rounded-full bg-primary"></span>
									<span>Abierto ahora</span>
								</Badge>
							{:else}
								<Badge variant="outline" class="gap-1.5 text-[11px] text-muted-foreground">
									<Clock class="size-3" />
									<span>Cerrado ahora</span>
								</Badge>
							{/if}
						</div>
					</div>
				</div>

				<p class="text-xs leading-relaxed text-muted-foreground">
					{description.trim() ||
						'Aquí aparecerá la descripción de tus productos, especialidad o servicios.'}
				</p>

				<div class="flex items-center gap-2">
					<div
						class="inline-flex h-9 flex-1 items-center justify-center gap-2 rounded-md bg-primary px-3 text-xs font-semibold text-primary-foreground"
					>
						<MessageCircle class="size-3.5" />
						<span>Escribir por WhatsApp</span>
					</div>
					<div
						class="inline-flex h-9 items-center justify-center gap-1.5 rounded-md border border-border bg-background px-3 text-xs font-medium text-foreground"
					>
						<Clock class="size-3.5 text-muted-foreground" />
						<span>Horarios</span>
					</div>
				</div>

				<div class="space-y-2 rounded-xl border border-border bg-muted/20 p-3.5">
					<p class="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
						Resumen de horarios
					</p>
					<p class="text-xs leading-relaxed text-foreground">
						{schedulePreview}
					</p>
					{#if whatsapp.trim()}
						<p class="pt-1 text-[11px] text-muted-foreground font-mono">
							WhatsApp: {whatsapp.trim()}
						</p>
					{/if}
				</div>
			</div>
		</div>

		<p class="px-1 text-xs text-muted-foreground">
			{#if canProceedStep1}
				Todo se ve genial. Al finalizar podrás cargar tus productos y compartir este enlace con tus clientes.
			{:else}
				Completa los datos a la izquierda para ver cómo lucirá la página pública de tu tienda.
			{/if}
		</p>
	</div>
</aside>
