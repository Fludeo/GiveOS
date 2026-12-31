---
name: giveos-ui-polish
description: Especialista en UI/UX de GiveOS con Svelte 5, Tailwind CSS v4 y shadcn-svelte. Activar al crear, auditar, modularizar o pulir vistas, modales, formularios y componentes de interfaz en GiveOS siguiendo DESIGN.md.
---

# GiveOS UI Polish Specialist

Reglas operativas para construir, auditar y pulir interfaces en **GiveOS** (Svelte 5 + Tailwind CSS v4 + shadcn-svelte), complementando `DESIGN.md` y el skill `shadcn` del repositorio.

## Sistema de diseño y contraste

- Consultar `DESIGN.md` y seguir los patrones del skill `.agents/skills/shadcn/`.
- Usar tokens semánticos definidos en `src/routes/layout.css`: `background`, `foreground`, `card`, `popover`, `muted`, `border`, `input`, `ring`, `primary`, `secondary`, `tertiary`, `accent`, `success`, `warning`, `info`, `destructive` (y sus pares `*-foreground`).
- Verificar **contraste WCAG AA** tanto en modo claro como en modo oscuro:
  - Evitar texto oscuro sobre fondos oscuros en `.dark` (ej. revisar siempre `text-tertiary-foreground` sobre fondos translúcidos en dark mode).
  - Evitar texto blanco sobre fondos amarillos/ámbar claros (`warning`, `tertiary`).
- Reservar un único rol claro por variante de acción (CTA principal con `variant="default"`, evitando mezclar `tertiary` y `default` para la misma acción entre pantallas).

## Primitivos reutilizables (`src/lib/components/ui/`)

Reutilizar siempre los componentes base antes de crear marcado crudo:

- `Button`, `Badge`, `Card`, `Input`, `Select`, `Textarea`, `Label`, `Switch`
- `ModalShell` (incluye focus trap, restauración de foco y bottom-sheet móvil)
- `ActionMenu` y `HoldConfirmButton`
- `Skeleton` y `EmptyState`
- `DatePicker`, `TablePagination`, `toast` / `toaster`

## Interacciones y confirmaciones

- **Destructivo simple**: usar siempre `<HoldConfirmButton>` o `ActionMenuItem` con `holdToConfirm: true`.
- **Prohibido** `window.confirm()`, `confirm()` o `alert()` nativos, o modales genéricos de solo *"¿Estás seguro?"*.
- Usar modal de confirmación solo cuando haya decisiones adicionales (inputs, checkboxes) o efectos operativos/contables complejos que conviene resumir antes de ejecutar.

## Mobile-first y anti-zoom iOS

- En `<input>`, `<select>` y `<textarea>` visibles en móvil, usar `text-base sm:text-sm` (o `text-base sm:text-xs` en inspectores densos de escritorio) para evitar auto-zoom en Safari iOS.
- Alturas táctiles en móvil: `h-10` / `h-11` (`sm:h-9` o `sm:h-8` en desktop) y botones de ícono `size-9 sm:size-8` / `size-10 sm:size-8`.
- Respetar áreas seguras con `env(safe-area-inset-top)` y `env(safe-area-inset-bottom)` en barras fijas, toasts y footers de modales.
- En barras de pestañas móviles, evitar grillas comprimidas (`grid-cols-5` en pantallas angostas); usar `grid-cols-3` o scroll/menú adecuado.

## Formateadores y estado en URL

- **Fechas**: usar `#lib/utils/format-date` (`formatSmartDate`, `formatSmartDateTime`, `formatConversationTime`, `formatFullDateTime` en `title`). Prohibido `toLocaleString()` crudo o `new Date('YYYY-MM-DD')` directo.
- **Moneda**: usar `#lib/utils/format-currency` pasando `activeBusiness.settings?.currencySymbol || '$'` en lugar de hardcodear `$`.
- **Números alineados**: usar `tabular-nums` en KPIs, precios y totales.
- **Filtros/búsquedas/tabs**: persistir con `#lib/utils/url-params` (`readUrlParam`, `syncUrlParams`).

## Accesibilidad y modularización

- Agregar `aria-label` a todo botón de solo ícono.
- Usar elementos semánticos (`<button>`, `<a>`) en lugar de `<div>`/`<span>` clickeables.
- Importar íconos directamente desde `@lucide/svelte/icons/<icono>`.
- Evitar componentes monolíticos (>400–500 líneas); extraer subcomponentes cohesivos en `_components/`.

## Verificación requerida

- `npm run check` (0 errores y 0 advertencias)
- `npm run build` (build de producción limpio)
