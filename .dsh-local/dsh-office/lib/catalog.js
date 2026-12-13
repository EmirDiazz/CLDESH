// Catálogo de las tres apps de ArtCraft que monta dsh-office: qué herramienta del agente las expone,
// qué sub-herramientas MCP se ofrecen (las de escritorio quedan afuera: no hay ventana), dónde llevan
// rutas y cuáles escriben. Es puro (sin fs ni procesos): lo usan también dsh-permission-rules y
// dsh-checkpoints para saber qué archivos toca una llamada antes de que se ejecute.

/** Comandos internos que escriben a disco cuando traen `path` (en las tres apps). */
const WRITE_COMMAND = /^file\.(save|saveAs|saveTemplate|export\w*|print\w*)$/;
const WRITE_COMMANDS = new Set(['mailings.finish']);
/** Claves cuyo valor de texto es una ruta del disco en algún comando (`path`, `dir`, `original`, `import`). */
const PATH_KEYS = new Set(['path', 'dir', 'original', 'import']);

export const APPS = Object.freeze({
  wordcraft: Object.freeze({
    id: 'wordcraft',
    tool: 'word',
    label: 'WordCraft',
    office: 'Word',
    // Lo que el panel abre con esta app y lo que `read` convierte a texto.
    previewExtensions: ['docx', 'dotx', 'doc', 'odt', 'rtf'],
    readExtensions: ['docx', 'dotx', 'doc', 'odt', 'rtf'],
    hidden: ['screenshot', 'click', 'key', 'ui_inspect', 'parity'],
    command: { execute: 'single' },
    batch: ['batch'],
    opens: { open_document: 'path' },
    saves: { save_document: 'path' },
    supportsRoots: true,
    signatures: [
      'new_document{template?: blank|sample|letter|resume|report}',
      'open_document{path, password?}',
      'save_document{path} (format from the extension: docx, pdf, odt, rtf, html, md, txt, png)',
      'get_text{}', 'inspect_document{} (blocks, styles, runs, lists, tables, sections, pages)',
      'render_page{page?, scale?} (PNG of a page, to check the layout)',
      'type_text{text, paragraphs?} (at the caret; paragraphs:true splits lines into paragraphs)',
      'select_text{text, occurrence?}',
      'execute{command, params?} (any of ~640 commands: format.bold, insert.table {rows, cols}, styles.apply, text.newParagraph, caret.docEnd…)',
      'batch{commands: [{command, params?}], keepGoing?}',
      'list_commands{query?} (ids, params)',
    ],
  }),
  gridcraft: Object.freeze({
    id: 'gridcraft',
    tool: 'excel',
    label: 'GridCraft',
    office: 'Excel',
    previewExtensions: ['xlsx', 'xlsm', 'xls', 'xlsb', 'ods'],
    // CSV y TSV se ofrecen como alternativa: la vista de texto del host sigue siendo la primera.
    alternateExtensions: ['csv', 'tsv'],
    readExtensions: ['xlsx', 'xlsm', 'xls', 'xlsb', 'ods'],
    hidden: ['screenshot'],
    command: { execute_command: 'single' },
    batch: [],
    opens: { open_workbook: 'path' },
    saves: { save_workbook: 'path' },
    // GridCraft 0.11.1 no acepta --automation-read-root/--automation-write-root: el guard de
    // dsh-office es lo único que lo confina.
    supportsRoots: false,
    // `link.open` abre el navegador del sistema; un script «trusted» saltea el aviso de la app.
    blocked: (command, params) => {
      if (command === 'link.open') return 'link.open abre el navegador del sistema; no está disponible aquí';
      if (command === 'automate.runScript' && params?.trusted === true) return 'automate.runScript con trusted:true no está disponible aquí';
      return undefined;
    },
    signatures: [
      'new_workbook{sample?: budget|sales|grades}',
      'open_workbook{path} (.xlsx .xlsm .xls .xlsb .ods .csv .tsv .json)',
      'save_workbook{path} (.xlsx default; .csv/.tsv save the active sheet; .json, .html)',
      'inspect_workbook{} (sheets, used ranges, tables, charts, names, selection)',
      'read_range{range?, sheet?, formulas?, formatted?} (default: used range)',
      'write_range{range, values: [[...]]} (strings starting with = are formulas)',
      'set_cell{cell, input}', 'get_cell{cell} (value, formula, display text, style)',
      'evaluate_formula{formula, cell?} (without changing the sheet)',
      'format_range{range, bold?, italic?, underline?, fontName?, fontSize?, fontColor?, fillColor?, numberFormat?, horizontalAlign?, wrapText?, borders?}',
      'insert_chart{range, type, title?, subtype?, at?}', 'create_table{range, style?, header?, name?}',
      'sort_range{keys: ["B desc"|{column, order}], range?, header?}',
      'filter{column, values?|custom?|top?|blanks?|clear?, range?}',
      'select{range, active?}', 'undo{steps?}', 'redo{steps?}',
      'list_functions{search?, category?}',
      'execute_command{command, params?} (any of ~340 commands: home.bold, sheet.add, data.removeDuplicates…)',
      'list_commands{search?}',
    ],
  }),
  deckcraft: Object.freeze({
    id: 'deckcraft',
    tool: 'powerpoint',
    label: 'DeckCraft',
    office: 'PowerPoint',
    previewExtensions: ['pptx', 'deckcraft'],
    readExtensions: ['pptx', 'deckcraft'],
    hidden: ['screenshot', 'call_app'],
    command: { run_command: 'single' },
    batch: ['batch'],
    opens: { open_presentation: 'path', insert_picture: 'path' },
    saves: { save_presentation: 'path', export: 'path' },
    supportsRoots: true,
    signatures: [
      'new_presentation{theme?, blank?} (themes: DeckCraft, Harbor, Ember, Meadow, Nocturne, Paper, Coral Reef, Slate)',
      'open_presentation{path}', 'save_presentation{path} (.pptx or .deckcraft)',
      'export{path, format?, slide?, all?, layout?, …} (pdf, png/jpeg, gif, outline, pptx)',
      'inspect_document{}', 'inspect_slide{index?} (shapes with ids and boxes)',
      'render_slide{slide?, scale?} (PNG, to check your work)',
      'add_slide{layout?, title?, body?} (layouts: title, titleAndContent, sectionHeader, twoContent, comparison, titleOnly, blank…)',
      'go_to_slide{index}',
      'add_shape{preset, x, y, w, h, text?, fill?, line?}', 'add_text_box{text, x, y, w, h?, size?, color?, align?}',
      'set_text{id, text}', 'insert_picture{path|data, x?, y?, w?, h?}',
      'insert_table{rows, cols, data?, x?, y?, w?, h?}', 'insert_chart{type?, categories?, series?, title?}',
      'select{ids}', 'pointer{events, mods?}', 'select_tool{tool, preset?}', 'key{key, mods?}', 'type_text{text}',
      'run_command{command, params?} (slide.new, shape.insert, text.set, design.theme, transition.set, animation.add…)',
      'batch{commands: [{command, params?}], keepGoing?}', 'list_commands{filter?}',
    ],
  }),
});

/** Herramienta del agente → id de app. */
export const TOOL_APPS = Object.freeze(Object.fromEntries(Object.values(APPS).map(app => [app.tool, app.id])));

const SHEET_RANGE_SUBTOOLS = new Set(['set_cell', 'get_cell', 'write_range', 'format_range', 'select', 'create_table', 'insert_chart', 'sort_range', 'filter', 'evaluate_formula']);

function qualifySheetRef(sheet, ref) {
  if (typeof sheet !== 'string' || !sheet.trim() || typeof ref !== 'string' || !ref.trim() || ref.includes('!')) return ref;
  const trimmed = sheet.trim();
  const quoted = /^[A-Za-z0-9_]+$/u.test(trimmed) ? trimmed : `'${trimmed.replace(/'/gu, "''")}'`;
  return `${quoted}!${ref.trim()}`;
}

function normalizeBatchCommands(commands) {
  if (!Array.isArray(commands)) return commands;
  return commands.map((entry) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return entry;
    if (entry.command === undefined && typeof entry.cmd === 'string') {
      const { cmd, ...rest } = entry;
      return { ...rest, command: cmd };
    }
    return entry;
  });
}

/** Normaliza alias frecuentes en las tres apps (sin mutar la entrada). */
export function normalizeOfficeArgs(app, sub, rawArgs) {
  if (!rawArgs || typeof rawArgs !== 'object' || Array.isArray(rawArgs) || !app) return rawArgs ?? {};
  const out = { ...rawArgs };
  if (sub.startsWith('open_') || sub.startsWith('save_') || sub === 'export' || sub === 'insert_picture') {
    if (out.path === undefined && typeof out.file_path === 'string') {
      out.path = out.file_path;
      delete out.file_path;
    }
    if (sub === 'insert_picture' && out.path === undefined && typeof out.file === 'string') {
      out.path = out.file;
      delete out.file;
    }
  }
  if (sub === 'list_commands') {
    if (app.id === 'wordcraft' && out.query === undefined) {
      if (typeof out.search === 'string') { out.query = out.search; delete out.search; }
      else if (typeof out.filter === 'string') { out.query = out.filter; delete out.filter; }
    } else if (app.id === 'gridcraft' && out.search === undefined) {
      if (typeof out.query === 'string') { out.search = out.query; delete out.query; }
      else if (typeof out.filter === 'string') { out.search = out.filter; delete out.filter; }
    } else if (app.id === 'deckcraft' && out.filter === undefined) {
      if (typeof out.query === 'string') { out.filter = out.query; delete out.query; }
      else if (typeof out.search === 'string') { out.filter = out.search; delete out.search; }
    }
    return out;
  }
  if (app.id === 'gridcraft') {
    if (sub === 'execute_command' && out.command === undefined && typeof out.cmd === 'string') {
      out.command = out.cmd;
      delete out.cmd;
      return out;
    }
    if (sub === 'read_range' && out.formulas === undefined && typeof out.showFormulas === 'boolean') {
      out.formulas = out.showFormulas;
      delete out.showFormulas;
      return out;
    }
    if (!SHEET_RANGE_SUBTOOLS.has(sub)) return out;
    if (typeof out.sheet === 'string') {
      if (typeof out.cell === 'string') out.cell = qualifySheetRef(out.sheet, out.cell);
      if (typeof out.range === 'string') out.range = qualifySheetRef(out.sheet, out.range);
      delete out.sheet;
    }
    if (sub === 'set_cell' && out.input === undefined) {
      if (out.value !== undefined) {
        out.input = String(out.value);
        delete out.value;
      } else if (typeof out.formula === 'string') {
        out.input = out.formula.startsWith('=') ? out.formula : `=${out.formula}`;
        delete out.formula;
      }
    } else if (sub === 'write_range' && out.values === undefined) {
      if (Array.isArray(out.data)) { out.values = out.data; delete out.data; }
      else if (Array.isArray(out.rows)) { out.values = out.rows; delete out.rows; }
    } else if (sub === 'evaluate_formula' && out.formula === undefined) {
      if (typeof out.expr === 'string') { out.formula = out.expr; delete out.expr; }
      else if (typeof out.expression === 'string') { out.formula = out.expression; delete out.expression; }
    } else if (sub === 'format_range') {
      if (out.fillColor === undefined) {
        if (typeof out.bg === 'string') { out.fillColor = out.bg; delete out.bg; }
        else if (typeof out.backgroundColor === 'string') { out.fillColor = out.backgroundColor; delete out.backgroundColor; }
      }
      if (out.fontColor === undefined && typeof out.color === 'string') {
        out.fontColor = out.color;
        delete out.color;
      }
      if (out.horizontalAlign === undefined && typeof out.align === 'string') {
        out.horizontalAlign = out.align;
        delete out.align;
      }
    }
    return out;
  }
  if (app.id === 'wordcraft') {
    if (sub === 'execute' && out.command === undefined && typeof out.cmd === 'string') {
      out.command = out.cmd;
      delete out.cmd;
    } else if (sub === 'batch' && Array.isArray(out.commands)) {
      out.commands = normalizeBatchCommands(out.commands);
    } else if (sub === 'type_text' && out.text === undefined && typeof out.content === 'string') {
      out.text = out.content;
      delete out.content;
    }
    return out;
  }
  if (app.id === 'deckcraft') {
    if (sub === 'run_command' && out.command === undefined && typeof out.cmd === 'string') {
      out.command = out.cmd;
      delete out.cmd;
    } else if (sub === 'batch' && Array.isArray(out.commands)) {
      out.commands = normalizeBatchCommands(out.commands);
    } else if ((sub === 'go_to_slide' || sub === 'inspect_slide') && out.index === undefined && out.slide !== undefined) {
      out.index = out.slide;
      delete out.slide;
    } else if (sub === 'render_slide' && out.slide === undefined && out.index !== undefined) {
      out.slide = out.index;
      delete out.index;
    } else if (sub === 'add_slide' && out.body === undefined) {
      if (typeof out.content === 'string') { out.body = out.content; delete out.content; }
      else if (typeof out.text === 'string') { out.body = out.text; delete out.text; }
    } else if (sub === 'add_text_box' && out.text === undefined && typeof out.content === 'string') {
      out.text = out.content;
      delete out.content;
    } else if (sub === 'set_text') {
      if (out.text === undefined) {
        if (typeof out.content === 'string') { out.text = out.content; delete out.content; }
        else if (out.value !== undefined) { out.text = String(out.value); delete out.value; }
      }
      if (out.id === undefined) {
        if (typeof out.shapeId === 'string') { out.id = out.shapeId; delete out.shapeId; }
        else if (typeof out.shape_id === 'string') { out.id = out.shape_id; delete out.shape_id; }
      }
    }
  }
  return out;
}

export function appOfTool(name) {
  return typeof name === 'string' && Object.hasOwn(TOOL_APPS, name) ? APPS[TOOL_APPS[name]] : undefined;
}

export function isWriteCommand(command) {
  return typeof command === 'string' && (WRITE_COMMAND.test(command) || WRITE_COMMANDS.has(command));
}

/** Rutas de texto bajo claves de ruta, en cualquier nivel (`insert.photoAlbum` las anida en arreglos). */
export function pathValues(value, out = [], depth = 0) {
  if (depth > 12 || value === null || typeof value !== 'object') return out;
  if (Array.isArray(value)) {
    for (const item of value) pathValues(item, out, depth + 1);
    return out;
  }
  for (const [key, inner] of Object.entries(value)) {
    if (PATH_KEYS.has(key) && typeof inner === 'string') out.push(inner);
    else pathValues(inner, out, depth + 1);
  }
  return out;
}

/** Comandos que trae una llamada genérica o un lote, como pares { command, params }. */
function commandsOf(app, sub, args) {
  if (app.command[sub]) return [{ command: args?.command, params: args?.params }];
  if (app.batch.includes(sub)) {
    const list = Array.isArray(args?.commands) ? args.commands : [];
    return list.map(entry => (typeof entry === 'string' ? { command: entry, params: undefined } : { command: entry?.command, params: entry?.params }));
  }
  return [];
}

/**
 * Qué archivos lee y escribe una llamada, sin tocar el disco.
 * @returns {{ reads: string[], writes: string[], problems: string[] }} rutas tal como las escribió el
 *   modelo; `problems` explica lo que no se puede ejecutar (comando bloqueado, guardado sin ruta).
 */
export function analyzeCall(app, sub, args = {}) {
  const reads = [];
  const writes = [];
  const problems = [];
  const safeArgs = args && typeof args === 'object' && !Array.isArray(args) ? args : {};
  if (Object.hasOwn(app.saves, sub)) {
    const target = safeArgs[app.saves[sub]];
    if (typeof target === 'string' && target.trim()) writes.push(target);
    else problems.push(`${sub} necesita args.${app.saves[sub]}: la ruta del archivo que hay que escribir (relativa al espacio de trabajo)`);
  } else if (Object.hasOwn(app.opens, sub)) {
    const source = safeArgs[app.opens[sub]];
    if (typeof source === 'string' && source.trim()) reads.push(source);
  }
  for (const { command, params } of commandsOf(app, sub, safeArgs)) {
    if (typeof command !== 'string' || !command) continue;
    const reason = app.blocked?.(command, params);
    if (reason) problems.push(reason);
    const paths = pathValues(params);
    if (isWriteCommand(command)) {
      // Un guardado sin ruta escribe en «el archivo actual», que no se puede revisar antes: se pide explícita.
      if (!paths.length && /^file\.(save|saveAs)$/.test(command)) problems.push(`${command} necesita params.path: la ruta del archivo que hay que escribir (relativa al espacio de trabajo)`);
      writes.push(...paths);
    } else {
      reads.push(...paths);
    }
  }
  return { reads, writes, problems };
}
