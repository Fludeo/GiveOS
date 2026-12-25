# Sistema de Diseño y Guía de Arquitectura de UI — GiveOS (Cakes)

Documento normativo de arquitectura de interfaz de usuario y patrones de diseño para el proyecto **GiveOS / Cakes**. Este documento detalla la abstracción del sistema basada en el estándar **shadcn-svelte** adaptado a **Svelte 5** y **Tailwind CSS v4**, permitiendo cambios globales de tema o marca sin alterar la lógica de los componentes ni de las vistas.

---

## 1. Filosofía de Abstracción y Arquitectura shadcn

- **Patrón shadcn (Component Ownership):** El proyecto sigue el paradigma de diseño de **shadcn / shadcn-svelte**, donde los componentes de UI no se instalan como una librería de dependencias de caja negra, sino que residen directamente en el código fuente (`src/lib/components/ui/`), dándonos control total sobre la estructura, accesibilidad y personalización.
- **Configuración (`components.json`):** Los alias, convenciones y rutas del sistema respetan la especificación oficial de shadcn:
  - Componentes UI: `#lib/components/ui`
  - Utilidades: `#lib/utils`
  - Estilos base: `src/routes/layout.css`
- **Skill de Shadcn Instalado en el Repositorio:** El proyecto cuenta con un skill especializado de **shadcn** ubicado en [`.agents/skills/shadcn/`](file:///c:/Users/noah1/OneDrive/Documentos/GitHub/cakes/.agents/skills/shadcn/). Este skill asiste tanto a los desarrolladores como a los agentes de IA en:
  - Búsqueda, instalación y composición de nuevos componentes siguiendo la arquitectura existente.
  - Reglas de composición, formularios, iconografía y adaptación entre Radix y Base UI.
  - Generación de estados, matrices de diseño y consistencia con las guías de estilo oficiales.
- **Desacoplamiento Absoluto de Colores:** Ningún componente ni vista utiliza colores fijos o nombres de paletas físicas (prohibido `bg-[#...]` o clases fijas como `text-blue-600` para elementos de diseño). Todo se construye sobre los **tokens semánticos de shadcn** mapeados a variables CSS (`var(--...)`) y al motor de Tailwind.
- **Motor de Variantes (`tailwind-variants`):** Cada componente shadcn define sus variantes estructurales y visuales usando `tv(...)`, asegurando contratos de props tipados (`variant`, `size`, etc.).
- **Unión Segura de Clases:** Toda combinación de estilos pasa por la utilidad `cn(...)` (`clsx` + `tailwind-merge`), estándar de shadcn para evitar conflictos en cascada.
- **Theming Dinámico:** Cambiar el tema completo (Light/Dark u otro esquema de marca) consiste únicamente en intercambiar las variables CSS en `:root` y `.dark` o alternar la clase `.dark` en el elemento raíz del DOM.

---

## 2. Abstracción de Tokens Semánticos (CSS Variables + `@theme`)

El sistema abstrae los valores de color en roles funcionales dentro de `layout.css` bajo directivas de Tailwind CSS v4:

### 2.1 Tokens Principales y su Rol
- `--background` / `--foreground`: Base de la vista y texto principal estándar.
- `--primary` / `--primary-foreground`: Acciones de máxima jerarquía, foco principal, botones de acción primaria (CTA).
- `--secondary` / `--secondary-foreground`: Acciones complementarias y navegación de soporte.
- `--tertiary` / `--tertiary-foreground`: Acentos de categoría, atención secundaria y elementos destacados específicos.
- `--accent` / `--accent-foreground`: Píldoras de estado dinámico o realces visuales frescos.
- `--muted` / `--muted-foreground`: Fondos tenues (filas alternadas, tarjetas deshabilitadas) y texto descriptivo secundario / placeholders.
- `--card` / `--card-foreground`: Superficies elevadas (tarjetas, paneles, contenedores de contenido).
- `--popover` / `--popover-foreground`: Elementos flotantes como desplegables, tooltips y modales.
- `--border` / `--input`: Delimitación estructural de contenedores, divisores y bordes de campos de entrada.
- `--destructive` / `--destructive-foreground`: Acciones críticas irreversibles y estados de error.
- `--ring`: Indicador de foco accesible (`focus-visible`).
- `--radius`: Redondeo base proporcional para la curvatura de botones, inputs y tarjetas.

---

## 3. Arquitectura de Componentes shadcn (`#lib/components/ui`)

El proyecto sigue la convención de componentes atómicos de **shadcn**, organizados de forma modular e independiente de la lógica del negocio:

```text
src/lib/components/ui/
├── action-menu/
│   ├── action-menu.svelte  # Menú desplegable de acciones con soporte holdToConfirm
│   ├── types.ts
│   └── index.ts
├── button/
│   ├── button.svelte    # Componente con variantes y slot/render snippet
│   └── index.ts         # Exportación pública y tipado de variantes
├── hold-confirm-button/
│   ├── hold-confirm-button.svelte # Botón de confirmación por hold (barra de progreso)
│   └── index.ts
├── card/
│   ├── card.svelte      # Contenedor raíz
│   ├── card-header.svelte
│   ├── card-title.svelte
│   ├── card-description.svelte
│   ├── card-content.svelte
│   └── index.ts         # Exportación como namespace (Card.Root, Card.Header...)
├── badge/
│   ├── badge.svelte
│   └── index.ts
├── calendar/
│   ├── calendar.svelte
│   ├── calendar-header.svelte
│   ├── calendar-heading.svelte
│   ├── calendar-prev-button.svelte
│   ├── calendar-next-button.svelte
│   ├── calendar-grid.svelte
│   ├── calendar-grid-head.svelte
│   ├── calendar-grid-row.svelte
│   ├── calendar-head-cell.svelte
│   ├── calendar-grid-body.svelte
│   ├── calendar-cell.svelte
│   ├── calendar-day.svelte
│   └── index.ts
├── popover/
│   ├── popover-content.svelte
│   ├── popover.variants.ts
│   └── index.ts
├── date-picker/
│   ├── date-picker.svelte
│   └── index.ts
├── input/
│   ├── input.svelte
│   └── index.ts
├── label/
│   ├── label.svelte
│   └── index.ts
├── pagination/
│   └── table-pagination.svelte
└── toast/
    ├── toast.svelte.ts  # Estado reactivo global con Runas Svelte 5
    └── toaster.svelte   # Contenedor de visualización
```

### 3.1 Patrón de Implementación shadcn (con Svelte 5)
Cada componente primitivo adopta la estructura clásica de shadcn adaptada a Svelte 5 con runas y separación de módulos:

```svelte
<script lang="ts" module>
  import { tv, type VariantProps } from 'tailwind-variants';

  export const componentVariants = tv({
    base: 'clases-base-compartidas focus-visible:ring-ring',
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:bg-primary/90',
        secondary: 'bg-secondary text-secondary-foreground hover:bg-secondary/80',
        outline: 'border border-input bg-background hover:bg-muted text-foreground',
        ghost: 'hover:bg-primary/10 hover:text-primary',
        destructive: 'bg-destructive text-destructive-foreground hover:bg-destructive/90',
        muted: 'bg-muted text-muted-foreground'
      },
      size: {
        sm: 'h-8 px-3 text-xs',
        default: 'h-9 px-4 py-2 text-sm',
        lg: 'h-10 px-8 text-base'
      }
    },
    defaultVariants: {
      variant: 'default',
      size: 'default'
    }
  });

  export type ComponentVariant = VariantProps<typeof componentVariants>['variant'];
  export type ComponentSize = VariantProps<typeof componentVariants>['size'];
</script>

<script lang="ts">
  import { cn } from '#lib/utils';
  let { class: className, variant = 'default', size = 'default', children, ...restProps } = $props();
</script>

<button class={cn(componentVariants({ variant, size }), className)} {...restProps}>
  {@render children?.()}
</button>
```

---

## 4. Patrones de Layout Estructural

### 4.1 Shell de Aplicación (`app-shell.svelte`)
- **División Responsiva:** Barra lateral de navegación (`Sidebar`) colapsable + barra superior de contexto (`Top Header`) con estado operacional + área principal (`main`) de scroll independiente.
- **Jerarquía de Superficies:** 
  - Fondo general: `bg-background`
  - Paneles de navegación y tarjetas: `bg-card` con bordes sutiles `border-border`
  - Estado de selección/activo en menús: `bg-primary/10 text-primary`

### 4.2 Composición de Pantallas
- **Cabecera de Página:** Título de nivel 1 con descripción opcional y ranura de acciones (`headerActions`) a la derecha.
- **Secciones:** Organizadas en tarjetas semánticas (`<Card.Root>`) o rejillas responsivas (`grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4`).
- **Tablas y Listados:** Encabezados muted (`bg-muted/50 text-muted-foreground`), filas con hover interactivo (`hover:bg-muted/40 transition-colors`), y paginación desacoplada al pie (`TablePagination`).

---

## 5. Reglas de Implementación para Nuevas Funcionalidades

1. **Tokens siempre:** Utilizar clases semánticas (`text-foreground`, `text-muted-foreground`, `bg-card`, `border-border`, `bg-primary`, etc.) en lugar de paletas fijas de Tailwind.
2. **Iconos Lucide:** Importar siempre directamente desde `@lucide/svelte/icons/<icono>` para facilitar el tree-shaking óptimo.
3. **Manejo de Formularios:** Usar siempre pares `<Label>` e `<Input>` / selectores con estilos coherentes basados en tokens de `--input` y foco `--ring`.
4. **Interactividad y Modales:** Mantener el estado en runas de Svelte 5 (`$state(...)`), separando la vista en componentes modales independientes ubicados en carpetas `_components/modals/`.
5. **Catálogo de Referencia:** Cualquier nuevo componente base o variación debe reflejarse en la ruta [`/ui-design`](file:///c:/Users/noah1/OneDrive/Documentos/GitHub/cakes/src/routes/ui-design/+page.svelte) como playground de verificación.
6. **Confirmación por Hold (Estándar Destructivo):**
   - Toda acción de eliminación o cancelación simple **debe** usar `<HoldConfirmButton>` (de `#lib/components/ui/hold-confirm-button`) o `ActionMenuItem` con `holdToConfirm: true`, manteniendo presionado ~1.2s hasta completar la barra de progreso.
   - **Prohibido** usar `window.confirm()`, `confirm()` nativo o modales genéricos de solo *"¿Estás seguro?"*.
   - **Cuándo sí usar modal de confirmación:** exclusivamente cuando la acción requiera decisiones adicionales del usuario (ej. checkboxes u opciones como descartar stock elaborado al cancelar un pedido) o necesite advertir sobre efectos secundarios operativos/contables complejos (ej. revertir un lote restaurando insumos y recalculando costo promedio, o desvincular WhatsApp Business).
7. **Fechas Amigables y Contextuales (`#lib/utils/format-date`):**
   - **Nunca** mostrar fechas crudas ISO ni repetir el año en curso en tablas, tarjetas, pedidos o chats.
   - Usar siempre los helpers centralizados de `src/lib/utils/format-date.ts`:
     - `formatSmartDate(input)` → `Hoy`, `Mañana`, `Ayer`, `Vie 28 dic`, `14 dic` (incluye el año solo si difiere del año actual, ej. `14 dic 2025`).
     - `formatSmartDateTime(input)` → `Hoy 14:30`, `Ayer 09:15`, `14 dic 10:00` (o con año si es distinto).
     - `formatConversationTime(input)` → `14:30` (hoy), `Ayer`, `Vie` (últimos 6 días), `14 dic` (mismo año), `14/12/25` (otro año).
     - `formatFullDate(input)` / `formatFullDateTime(input)` → reservar para atributos `title` (tooltip nativo) o encabezados legales/contables donde el año completo aporta auditoría.
   - Evitar `new Date('YYYY-MM-DD')` directo en componentes (interpreta UTC y desplaza un día en zonas horarias negativas); las utilidades parsean fechas sin hora como hora local segura.
8. **Filtros, Búsquedas y Tabs Persistidos en URL (`#lib/utils/url-params`):**
   - Todo filtro, pestaña activa, búsqueda y paginación relevante de una pantalla debe leerse al iniciar con `readUrlParam(...)` y sincronizarse con `syncUrlParams(...)` (`replaceState` silencioso omitiendo valores por defecto).
   - Al recargar la página o ejecutar `enhance` / `invalidateAll()`, la vista conserva exactamente el filtro, búsqueda y página donde estaba el usuario.
   - En pantallas con paginación sincronizada a URL, evitar resetear `page = 1` durante la hidratación inicial (usar un flag `initialized` antes de aplicar resets por cambio de filtro).
9. **Estándares Mobile-First y Ergonomía Táctil:**
   - **Zona del pulgar y targets táctiles:** controles interactivos y campos principales en móvil con altura mínima de `h-10` / `h-11` (`sm:h-9` en desktop) y botones de ícono de `size-9 sm:size-8` o `size-10 sm:size-9`.
   - **Anti-Zoom iOS/Safari:** todo `<input>`, `<select>` y `<textarea>` visible en móvil usa `text-base sm:text-sm` (`16px` en mobile) para evitar el zoom automático del navegador al enfocar.
   - **Modales tipo Bottom-Sheet:** en móvil (`< sm`), alinear modales abajo (`items-end sm:items-center p-0 sm:p-4`, `rounded-t-2xl sm:rounded-2xl`), soportar cierre tocando el backdrop (`<button class="fixed inset-0" ...>`), usar scroll interno único (`max-h-[90dvh] flex flex-col` + `min-h-0 flex-1 overflow-y-auto`) y respetar el área segura inferior (`pb-[calc(0.75rem+env(safe-area-inset-bottom))]`).
   - **Divulgación progresiva y cero trampas de scroll:** ocultar campos avanzados u opcionales tras disclosures, evitar contenedores con `max-h-* overflow-y-auto` anidados dentro de páginas o modales móviles, y evitar saltar entre múltiples modales para completar una misma tarea.
   - **Navegación Inferior Dinámica (`AppShell`):** el Bottom Dock móvil respeta los permisos del usuario y prioriza sus accesos operativos más frecuentes, con `hideMobileHeader` disponible para pantallas inmersivas (como chats abiertos).


