<script lang="ts">
	import type { DaySchedule } from '#lib/features/businesses/domain/business.entity';
	import { ModalShell } from '#lib/components/ui/modal-shell';
	import { Button } from '#lib/components/ui/button';
	import { Badge } from '#lib/components/ui/badge';
	import Clock from '@lucide/svelte/icons/clock';
	import X from '@lucide/svelte/icons/x';
	import type { StoreOpenStatus } from './store-types';

	let {
		open,
		schedule,
		openStatus,
		onClose
	}: {
		open: boolean;
		schedule: DaySchedule[];
		openStatus: StoreOpenStatus;
		onClose: () => void;
	} = $props();
</script>

<!-- Modal de Horarios de Atención -->
<ModalShell
	open={open && schedule.length > 0}
	{onClose}
	size="md"
	labelledBy="store-schedule-modal-title"
	closeLabel="Cerrar horarios"
	panelClass="pb-[env(safe-area-inset-bottom)] sm:pb-0"
>
	{#snippet header()}
		<div class="flex items-start justify-between gap-4 border-b border-border p-5">
			<div class="space-y-1.5">
				<div class="flex items-center gap-2">
					{#if openStatus.isOpen}
						<span
							class="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300"
						>
							<span class="size-2 rounded-full bg-emerald-500 animate-pulse"></span>
							<span>
								Abierto ahora
								{#if openStatus.activeBlock?.close}
									· hasta {openStatus.activeBlock.close}
								{/if}
							</span>
						</span>
					{:else}
						<Badge variant="outline" class="gap-1.5 text-[11px] text-muted-foreground">
							<Clock class="size-3" />
							<span>Cerrado ahora</span>
						</Badge>
					{/if}
				</div>
				<h2 id="store-schedule-modal-title" class="text-lg font-bold text-foreground">
					Horarios de atención
				</h2>
			</div>

			<Button
				type="button"
				size="icon"
				variant="ghost"
				class="size-8 text-muted-foreground hover:text-foreground cursor-pointer"
				onclick={onClose}
				aria-label="Cerrar"
			>
				<X class="size-4" />
			</Button>
		</div>
	{/snippet}

	<div class="overflow-y-auto p-5">
		<div class="divide-y divide-border rounded-xl border border-border bg-background">
			{#each schedule as day (day.day)}
				{@const isToday = day.day === openStatus.todayKey}
				<div
					class="flex items-center justify-between gap-4 px-4 py-3 text-sm {isToday
						? 'bg-primary/5 font-semibold'
						: ''}"
				>
					<div class="flex items-center gap-2">
						<span class={day.enabled ? 'text-foreground' : 'text-muted-foreground'}>
							{day.label}
						</span>
						{#if isToday}
							<Badge variant="secondary" class="px-1.5 py-0 text-[10px]">Hoy</Badge>
						{/if}
					</div>

					{#if day.enabled && day.blocks.length > 0}
						<div class="flex flex-wrap justify-end gap-1.5 font-mono text-xs text-foreground">
							{#each day.blocks as block, idx (idx)}
								<span class="rounded-md bg-muted/60 px-2 py-0.5">
									{block.open} – {block.close}
								</span>
							{/each}
						</div>
					{:else}
						<span class="text-xs italic text-muted-foreground">Cerrado</span>
					{/if}
				</div>
			{/each}
		</div>
	</div>

	{#snippet footer()}
		<div class="flex justify-end border-t border-border bg-muted/20 px-5 py-3">
			<Button type="button" size="sm" class="cursor-pointer" onclick={onClose}>
				Cerrar
			</Button>
		</div>
	{/snippet}
</ModalShell>
