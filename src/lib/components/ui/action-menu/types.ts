import type { Component } from 'svelte';

export interface ActionMenuItem {
	label: string;
	icon?: Component<{ class?: string }>;
	onclick?: () => void;
	href?: string;
	form?: {
		action: string;
		fields: Record<string, string>;
	};
	variant?: 'default' | 'primary' | 'warning' | 'destructive';
	disabled?: boolean;
	hidden?: boolean;
	separatorBefore?: boolean;
	title?: string;
}
