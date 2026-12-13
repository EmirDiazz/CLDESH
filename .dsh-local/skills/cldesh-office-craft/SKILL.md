---
name: cldesh-office-craft
description: Guia practica para crear, editar y verificar documentos locales de Word, Excel y PowerPoint con word, excel y powerpoint, y visualizaciones interactivas en el chat con show_widget en CLDESH.
---

# Artesania de Office y visualizaciones en CLDESH

Usa esta guia cuando edites archivos locales `.docx`, `.xlsx`, `.pptx` o generes diagramas, tablas y paneles interactivos con `show_widget`.

## 1. Reglas comunes de Office (`word`, `excel`, `powerpoint`)

- Lee primero el archivo existente con `read` (en `.docx` devuelve resumen de paginas, palabras, parrafos y comentarios con `--markup`, en `.xlsx` tablas por hoja y en `.pptx` esquema y notas), luego abre el archivo en su motor (`word`, `excel` o `powerpoint`).
- Usa siempre estas herramientas en lugar de scripts externos que reconstruyen el archivo y pierden estilos, graficos o metadatos.
- Consulta `help` (`help{tool:"nombre"}`) para argumentos exactos y `list_commands` (`query`, `search` o `filter` funcionan en las tres apps) antes de adivinar un comando. Tambien aceptan `file_path` como alias de `path` al abrir, guardar, exportar o insertar imagenes.
- Cada aplicacion mantiene un solo documento abierto por chat: guarda en una ruta explicita antes de abrir otro archivo. El panel derecho muestra cambios en vivo por celda, parrafo o diapositiva y ofrece el boton `Guardar` (`Ctrl+S`). Si el motor informa reinicio o perdida del documento, reabre la version guardada e informa cualquier cambio no guardado.
- Verifica siempre el resultado real antes de cerrar y llama a `present` con la ruta final del archivo guardado.

## 2. Word (`word`)

- Las paginas de `render_page{page, scale}` son **base 1** (`page: 1` es la primera).
- `execute` acepta `command` (o `cmd`) y `type_text` acepta `text` (o `content`) con `paragraphs: true` para saltos de parrafo reales.
- Verifica diseno, saltos de pagina, encabezados y tablas con `render_page` cuando el modelo acepte imagenes; extraer texto no garantiza buen diseno.
- Manten jerarquia tipografica clara (titulos consistentes, margenes equilibrados y tablas legibles sin filas partidas innecesariamente).

## 3. Excel (`excel`)

- Usa rangos calificados (`'Hoja 2'!A1:C10`) para editar otra hoja con `set_cell`, `write_range`, `format_range`, `create_table`, `insert_chart`, `sort_range` o `filter`, y pasa `sheet` en `read_range{range, sheet, formulas, formatted}`.
- `write_range` espera una matriz 2D (`values`, `data` o `rows`); `set_cell` acepta `input`, `value` o `formula`; `format_range` acepta `bg`/`backgroundColor`, `color` y `align`; `execute_command` acepta `cmd`.
- Verifica siempre **ambos**: formulas con `read_range{formulas: true}` y valores calculados reales con `get_cell` o `read_range` (comprueba que no haya `#REF!`, `#NAME?`, `#VALUE!`, `#DIV/0!` ni formulas escritas como texto).
- Aplica formato numerico, alineacion y ancho de columnas antes de guardar y presentar.

## 4. PowerPoint (`powerpoint`)

- Los indices de diapositivas son **base 0** (`go_to_slide{index: 0}`, `inspect_slide{index: 0}`, `render_slide{slide: 0}`; tambien se acepta `slide` o `index`).
- Inspecciona las dimensiones de la diapositiva antes de ubicar formas, cuadros de texto o graficos para evitar cortes y superposiciones.
- Agrupa ediciones repetitivas con `batch{commands: [{command, params}], keepGoing}` cuando convenga. `add_slide` acepta `body`, `content` o `text`; `set_text` acepta `id`/`shapeId`/`shape_id` y `text`/`content`/`value`.
- Renderiza cada diapositiva modificada con `render_slide{slide, scale}` si el modelo acepta imagenes para comprobar contraste, margenes y legibilidad.

## 5. Visualizaciones en el chat (`show_widget`)

Usa `show_widget` para graficos, diagramas SVG/HTML, comparativas, calculadoras y tablas visuales intercaladas entre parrafos del chat.

- **Tema automatico (claro y oscuro):** usa fondo transparente en el contenedor raiz y emplea los 12 tokens CSS del host:
  `--w-fg`, `--w-muted`, `--w-border`, `--w-surface`, `--w-accent`, `--w-font`, `--w-subtle`, `--w-hover`, `--w-danger`, `--w-link`, `--w-mono`, `--w-on-accent`.
- **Clases listas del host:** reutiliza `.w-grid-2`, `.w-card`, `.w-kpi`, `.w-eyebrow`, `.w-title`, `.w-btn-primary`, `.w-kpi-value`, `.w-kpi-label`, `.w-caption`.
- **Comparativas lado a lado:** pasa `layout: "2up"` (o usa `.w-grid-2` en un solo `show_widget`) en vez de apilar dos widgets separados; en pantallas angostas colapsa solo a una columna.
- **Interactividad con contexto:** en controles interactivos llama `setWidgetContext(valor)` para guardar la eleccion del usuario y leela luego con `read_widget_context`. Usa `sendPrompt(texto)` solo para sugerir un mensaje al composer (no envia automaticamente).
- **Aislamiento y sintesis:** el iframe no tiene red; no cargues fuentes ni scripts por CDN. El widget queda visible con descarga SVG/PNG/HTML, asi que nunca repitas su contenido en texto despues.
