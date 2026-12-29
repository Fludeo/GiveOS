<script lang="ts">
	import type { DaySchedule } from '#lib/features/businesses/domain/business.entity';
	import { Button } from '#lib/components/ui/button';
	import { toast } from '#lib/components/ui/toast/toast.svelte';
	import Copy from '@lucide/svelte/icons/copy';
	import Plus from '@lucide/svelte/icons/plus';
	import Trash2 from '@lucide/svelte/icons/trash-2';

	let {
		weeklySchedule = $bindable<DaySchedule[]>([]),
		visible
	}: {
		weeklySchedule?: DaySchedule[];
		visible: boolean;
	} = $props();

	function toggleDay(dayIndex: number) {
		const target = weeklySchedule[dayIndex];
		target.enabled = !target.enabled;
		if (target.enabled && target.blocks.length === 0) {
			target.blocks = [{ open: '09:00', close: '18:00' }];
		}
	}

	function addBlock(dayIndex: number) {
		const target = weeklySchedule[dayIndex];
		const lastBlock = target.blocks[target.blocks.length - 1];
		const defaultOpen = lastBlock ? '16:00' : '09:00';
		const defaultClose = lastBlock ? '20:00' : '13:00';
		target.blocks.push({ open: defaultOpen, close: defaultClose });
	}

	function removeBlock(dayIndex: number, blockIndex: number) {
		const target = weeklySchedule[dayIndex];
		if (target.blocks.length <= 1) {
			target.enabled = false;
			return;
		}
		target.blocks.splice(blockIndex, 1);
	}

	function copyMondayToWeekdays() {
		const monday = weeklySchedule[0];
		for (let i = 1; i <= 4; i++) {
			weeklySchedule[i].enabled = monday.enabled;
			weeklySchedule[i].blocks = monday.blocks.map((b) => ({
				open: b.open,
				close: b.close
			}));
		}
		toast.info(
			'Horarios replicados',
			'Se copiaron los bloques del Lunes a Martes, Miércoles, Jueves y Viernes. Recuerda guardar la configuración.'
		);
	}

	function applySchedulePreset(preset: 'weekdays' | 'mon_sat') {
		for (let i = 0; i < weeklySchedule.length; i++) {
			const isOpen = preset === 'weekdays' ? i < 5 : i < 6;
			weeklySchedule[i].enabled = isOpen;
			weeklySchedule[i].blocks = isOpen
				? [{ open: '09:00', close: preset === 'weekdays' ? '18:00' : '19:00' }]
				: [];
		}
		toast.info(
			'Plantilla aplicada',
			preset === 'weekdays'
				? 'Horario Lun–Vie 09:00 a 18:00 aplicado. Recuerda guardar los cambios.'
				: 'Horario Lun–Sáb 09:00 a 19:00 aplicado. Recuerda guardar los cambios.'
		);
	}
</script>

<!-- PESTAÑA 2: BLOQUES HORARIOS POR DÍA -->
<div class={visible ? 'space-y-4' : 'hidden'}>
	<div class="flex flex-wrap items-center justify-between gap-2">
		<div class="flex flex-wrap items-center gap-1.5">
			<Button
				type="button"
				variant="outline"
				size="sm"
				class="h-8 text-xs cursor-pointer"
				onclick={() => applySchedulePreset('weekdays')}
			>
				Lun–Vie 9–18
			</Button>
			<Button
				type="button"
				variant="outline"
				size="sm"
				class="h-8 text-xs cursor-pointer"
				onclick={() => applySchedulePreset('mon_sat')}
			>
				Lun–Sáb 9–19
			</Button>
		</div>
		<Button
			type="button"
			variant="outline"
			size="sm"
			class="h-8 text-xs gap-1.5 cursor-pointer"
			onclick={copyMondayToWeekdays}
		>
			<Copy class="size-3.5" />
			<span>Copiar Lunes a Lun–Vie</span>
		</Button>
	</div>

	<div class="divide-y divide-border rounded-xl border border-border bg-background">
		{#each weeklySchedule as dayItem, dayIdx (dayItem.day)}
			<div class="flex flex-col gap-3 p-3.5 sm:p-4 sm:flex-row sm:items-start sm:justify-between">
				<div class="flex items-center justify-between gap-3 sm:w-44 sm:justify-start sm:pt-1.5">
					<div class="flex items-center gap-2.5">
						<button
							type="button"
							role="switch"
							aria-label="Alternar atención el día {dayItem.label}"
							aria-checked={dayItem.enabled}
							onclick={() => toggleDay(dayIdx)}
							class="relative inline-flex h-6 w-11 sm:h-5 sm:w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors {dayItem.enabled
								? 'bg-primary'
								: 'bg-muted-foreground/30'}"
						>
							<span
								class="inline-block size-4 sm:size-3.5 transform rounded-full bg-background transition-transform {dayItem.enabled
									? 'translate-x-5.5 sm:translate-x-4'
									: 'translate-x-1'}"
							></span>
						</button>
						<span class="text-sm font-medium {dayItem.enabled ? 'text-foreground' : 'text-muted-foreground'}">
							{dayItem.label}
						</span>
					</div>

					{#if !dayItem.enabled}
						<span class="text-xs italic text-muted-foreground sm:hidden">Cerrado</span>
					{/if}
				</div>

				{#if dayItem.enabled}
					<div class="flex flex-1 flex-col gap-2.5">
						{#each dayItem.blocks as block, blockIdx (blockIdx)}
							<div class="flex flex-wrap items-center gap-2">
								<input
									type="time"
									aria-label="{dayItem.label} bloque {blockIdx + 1} apertura"
									bind:value={block.open}
									class="flex h-10 sm:h-9 rounded-md border border-input bg-background px-2.5 py-1 font-mono text-base sm:text-xs shadow-xs"
								/>
								<span class="text-xs text-muted-foreground">a</span>
								<input
									type="time"
									aria-label="{dayItem.label} bloque {blockIdx + 1} cierre"
									bind:value={block.close}
									class="flex h-10 sm:h-9 rounded-md border border-input bg-background px-2.5 py-1 font-mono text-base sm:text-xs shadow-xs"
								/>

								<Button
									type="button"
									variant="ghost"
									size="icon"
									class="size-9 sm:size-8 text-muted-foreground hover:text-destructive cursor-pointer"
									onclick={() => removeBlock(dayIdx, blockIdx)}
								>
									<Trash2 class="size-4 sm:size-3.5" />
								</Button>

								{#if blockIdx === dayItem.blocks.length - 1}
									<Button
										type="button"
										variant="outline"
										size="sm"
										class="h-9 sm:h-8 px-2.5 text-xs cursor-pointer"
										onclick={() => addBlock(dayIdx)}
									>
										<Plus class="size-3.5" />
										<span>Bloque</span>
									</Button>
								{/if}
							</div>
						{/each}
					</div>
				{:else}
					<div class="hidden sm:flex flex-1 items-center justify-between pt-1">
						<span class="text-xs italic text-muted-foreground">Cerrado</span>
						<Button
							type="button"
							variant="ghost"
							size="sm"
							class="h-7 px-2.5 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
							onclick={() => toggleDay(dayIdx)}
						>
							<Plus class="size-3" />
							<span>Habilitar día</span>
						</Button>
					</div>
				{/if}
			</div>
		{/each}
	</div>
</div>
