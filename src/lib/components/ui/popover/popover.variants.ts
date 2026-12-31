import { tv, type VariantProps } from 'tailwind-variants';

export const popoverVariants = tv({
	base: 'z-50 w-72 rounded-md border border-border bg-popover p-4 text-popover-foreground shadow-md outline-none animate-popover'
});

export type PopoverVariants = VariantProps<typeof popoverVariants>;
