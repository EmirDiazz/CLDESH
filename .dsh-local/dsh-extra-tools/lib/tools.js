import { buildDesktopTools } from './desktop.js';
import { applyCellEdit, parseNotebook, planModeMessage, serializeNotebook, validateArgs } from './notebook.js';
import { projectedCwd } from './session-cwd.js';
import { executionMeta } from './tool-gaps-capture.js';
import { KINDS, LABELS, normalizeGapKind, sharedToolGapStore } from './tool-gaps.js';

const textOutput = { schema: { type: 'string' }, render: (_a, value) => [{ type: 'text', text: String(value) }] };

/** Tope del `.ipynb` que `notebook_edit` acepta leer y reescribir entero. */
export const NOTEBOOK_MAX_BYTES = 8 * 1024 * 1024;

/**
 * Mensaje legible en español cuando el host lanza `ENOENT` al cargar una skill cuyo archivo
 * desapareció en caliente: en vez de un stacktrace crudo, sugiere `/skills`.
 */
export function skillNotFoundMessage(skillName) {
  const name = typeof skillName === 'string' && skillName.trim() ? skillName.trim() : 'esa';
  return `La skill «${name}» no se pudo cargar: su archivo desapareció (ENOENT). Revisa /skills para ver las skills disponibles y cargar otra.`;
}

/**
 * Envuelve la definición `skill` del host: si su `execute` lanza `ENOENT` (archivo desaparecido en
 * caliente), devuelve un error legible en español conservando el código. No-op para otras herramientas.
 */
export function wrapSkillDefinition(def) {
  if (!def || def.name !== 'skill' || typeof def.execute !== 'function') return def;
  const hostExecute = def.execute;
  def.execute = async function(args, exec) {
    try {
      return await hostExecute.call(this, args, exec);
    } catch (error) {
      if (error?.code !== 'ENOENT' && !/ENOENT/u.test(String(error?.message ?? ''))) throw error;
      const better = new Error(skillNotFoundMessage(args?.name ?? args?.skill ?? args?.id));
      if (error?.code !== undefined) Object.assign(better, { code: error.code });
      else Object.assign(better, { code: 'ENOENT' });
      throw better;
    }
  };
  return def;
}

const GAP_KINDS = ['missing', 'broken', 'unclear', 'slow', 'blocked', 'wanted'];
const LIST_GAP_KINDS = [...new Set([...KINDS, ...GAP_KINDS])];

// Construye las definiciones de herramienta. defineTool se inyecta para poder probar sin el host.
export function buildTools(ctx, defineTool) {
  const enterPlan = defineTool({
    name: 'enter_plan_mode',
    description: 'Entra en modo plan: a partir del siguiente paso solo debes investigar y planificar, sin modificar archivos. Úsalo antes de tareas grandes o ambiguas. Al terminar, presenta el plan completo con exit_plan_mode.',
    parameters: {},
    output: textOutput,
    async execute(_args, exec) {
      const agent = exec.agent;
      if (!agent) throw new Error('enter_plan_mode requiere un agente que llama (no hay sesión que cambiar).');
      const planMode = ctx.get?.('planMode');
      if (!planMode || typeof planMode.set !== 'function') throw new Error('El servicio de modo plan no está disponible; pide al usuario que ejecute /plan.');
      return planModeMessage(planMode.set(agent, true));
    },
  });

  const notebookEdit = defineTool({
    name: 'notebook_edit',
    description: 'Edit one cell of a Jupyter notebook (.ipynb); read it first (read shows "--- cell N [type] id:… ---"). '
      + 'edit_mode replace (default) sets the source of the cell, insert adds a new cell (needs cell_type), delete removes it. '
      + 'Pick the cell by cell_index (0-based; for insert, the new position) or by cell_id (for insert, the new cell goes after it).',
    parameters: {
      path: { type: 'string', required: true, description: 'The .ipynb file.' },
      cell_index: { type: 'integer', description: '0-based cell index.' },
      cell_id: { type: 'string', description: 'Cell id instead of cell_index.' },
      new_source: { type: 'string', description: 'New cell source (replace and insert).' },
      cell_type: { type: 'string', enum: ['code', 'markdown', 'raw'], description: 'Needed for insert; optional for replace.' },
      edit_mode: { type: 'string', enum: ['replace', 'insert', 'delete'] },
    },
    output: textOutput,
    async execute(args, exec) {
      if (typeof args.path !== 'string' || args.path.trim() === '') throw new Error('path debe ser una ruta no vacía.');
      if (!/\.ipynb$/i.test(args.path)) throw new Error('notebook_edit solo edita archivos .ipynb.');
      // Los argumentos se validan antes de leer: un cell_index negativo decía «No existe el cuaderno».
      validateArgs(args);
      // Igual que el `write` del host: con un sistema de archivos que confina, la escritura lleva la
      // política del sandbox de la sesión. Sin ella el proveedor niega por defecto y notebook_edit fallaba
      // siempre en «escritura en el espacio de trabajo» (visto en vivo el 24/10/2026; write sí podía).
      const policy = ctx.fs.sandboxMode === undefined ? undefined : ctx.get?.('sandboxPolicy')?.resolve({ ...(exec.agent ? { session: exec.agent.session } : {}) });
      // Ruta relativa contra el directorio vigente del chat, como `read` (tras `working_directory cd sub`,
      // read leía sub/x.ipynb y notebook_edit editaba <raíz>/x.ipynb).
      // Sin proyector se mantiene el orden anterior: raíz de la política y, si no hay, la cabecera.
      const cwd = projectedCwd(ctx, exec) ?? policy?.workspaceRoot ?? exec.agent?.session?.header?.cwd;
      const target = await ctx.fs.resolve(args.path, { ...(cwd === undefined ? {} : { cwd }), signal: exec.signal });
      const info = await ctx.fs.stat(target, exec.signal);
      if (info === undefined) throw new Error(`No existe el cuaderno "${target.displayPath}".`);
      if (info.type !== 'file') throw new Error(`"${target.displayPath}" no es un archivo regular.`);
      // Un cuaderno con imágenes en base64 se leía y se reescribía entero dos veces: el tope evita
      // cargar cientos de MB en memoria para cambiar una celda.
      if (Number.isSafeInteger(info.size) && info.size > NOTEBOOK_MAX_BYTES) {
        throw new Error(`"${target.displayPath}" pesa ${Math.round(info.size / 1024 / 1024)} MB y el tope para editar un cuaderno es ${Math.round(NOTEBOOK_MAX_BYTES / 1024 / 1024)} MB: quita las salidas grandes antes de editarlo.`);
      }
      const text = await ctx.fs.readText(target, exec.signal);
      ctx.emit('fs/observed', target, { kind: 'present', version: info.version }, exec);
      const { notebook, summary } = applyCellEdit(parseNotebook(text), args);
      const intent = await ctx.waterfall('fs/write-intent', target, exec, () => undefined);
      const outcome = await ctx.fs.writeText(target, serializeNotebook(notebook), intent, exec.signal, policy);
      ctx.emit('fs/observed', target, { kind: 'present', version: outcome.version }, exec);
      return `${summary} (${target.displayPath})`;
    },
  });
  // Carencias de herramientas (DOC-CARENCIAS-HERRAMIENTAS.md). El almacén se resuelve en cada llamada: un
  // servicio `toolGaps`, si alguien lo publica, y si no la instancia compartida de este proceso (una por
  // home), que es la misma que llenan la captura automática y el panel.
  const gapStore = () => {
    try {
      const shared = ctx.get?.('toolGaps');
      if (shared && typeof shared.record === 'function') return shared;
    } catch { /* sin servicio */ }
    return sharedToolGapStore({ logger: ctx.logger });
  };

  const reportToolGap = defineTool({
    name: 'report_tool_gap',
    description: 'Registra una carencia de herramientas para que la persona mejore el arnés. Úsala cuando '
      + 'falta una herramienta para la tarea (missing), la que existe falla o da un resultado inservible (broken), '
      + 'su descripción o su error no te dicen qué corregir (unclear), tarda demasiado (slow), un permiso o el '
      + 'sandbox te frenan (blocked), o cuando quieres pedir algo concreto que habría servido (wanted). '
      + 'No es para errores de tu propio código ni del proyecto, ni para fallos de otro modelo. Queda en el equipo y '
      + 'la persona lo lee cuando quiere: no la interrumpe, no pausa la tarea y no cambia el resultado.',
    parameters: {
      kind: { type: 'string', enum: GAP_KINDS, required: true, description: 'Qué tipo de carencia es.' },
      tool: { type: 'string', description: 'Herramienta implicada, si la hay (por ejemplo grep o pwsh).' },
      summary: { type: 'string', required: true, description: 'Una línea: qué no pudiste hacer.' },
      detail: { type: 'string', description: 'Contexto: qué intentaste y qué mensaje viste. No pegues claves ni rutas privadas.' },
      wanted: { type: 'string', description: 'Qué habría hecho falta.' },
      severity: { type: 'string', enum: ['low', 'medium', 'high'], description: 'Cuánto te frenó; por defecto media.' },
    },
    output: textOutput,
    async execute(args, exec) {
      const kind = typeof args.kind === 'string' ? args.kind.trim().toLowerCase() : '';
      if (!GAP_KINDS.includes(kind)) throw new Error(`kind debe ser uno de: ${GAP_KINDS.join(', ')}.`);
      if (typeof args.summary !== 'string' || args.summary.trim() === '') throw new Error('summary es obligatorio: una línea con lo que no pudiste hacer.');
      let store;
      try {
        store = gapStore();
      } catch (error) {
        throw new Error(`No se pudo abrir el registro de carencias (${error?.message ?? error}). Cuéntaselo a la persona en el chat.`, { cause: error });
      }
      const outcome = await store.record({
        source: 'agent',
        kind,
        summary: args.summary,
        ...(typeof args.tool === 'string' && args.tool.trim() !== '' ? { tool: args.tool } : {}),
        ...(typeof args.detail === 'string' ? { detail: args.detail } : {}),
        ...(typeof args.wanted === 'string' ? { wanted: args.wanted } : {}),
        ...(typeof args.severity === 'string' ? { severity: args.severity } : {}),
        ...executionMeta(exec),
      });
      const { entry, duplicate } = outcome;
      return duplicate
        ? `Anotado en la carencia ${entry.id} (ya había una parecida: van ${entry.count}).`
        : `Carencia registrada con el id ${entry.id}. La persona la ve en el panel «Carencias» y con /gaps.`;
    },
  });

  /**
   * Leer el registro de carencias. Sin esto el agente solo podía escribir: cuando la persona preguntaba
   * «¿qué falló con grep?» había que adivinar el JSONL, leerlo y reimplementar la fusión por id.
   */
  const listToolGaps = defineTool({
    name: 'list_tool_gaps',
    description: 'Lee el registro de carencias de herramientas que la persona revisa en el panel «Carencias» y con /gaps. '
      + 'Sirve para responder qué falló, qué faltó o qué se pidió sobre una herramienta, sin adivinar archivos. '
      + 'Es diagnóstico: no cambia nada, no resuelve carencias y no prueba que el problema siga.',
    parameters: {
      tool: { type: 'string', description: 'Filtra por herramienta (por ejemplo grep o pwsh).' },
      kind: { type: 'string', enum: LIST_GAP_KINDS, description: 'Filtra por tipo. broken equivale a failure y wanted a custom.' },
      query: { type: 'string', description: 'Texto libre: busca en resumen, detalle y pedido.' },
      open_only: { type: 'boolean', description: 'Solo las que siguen abiertas (por defecto sí).' },
      limit: { type: 'integer', description: 'Cuántas devolver; por defecto 20, máximo 200.' },
    },
    output: textOutput,
    async execute(args, exec) {
      const kind = args.kind === undefined ? undefined : String(args.kind).trim().toLowerCase();
      if (kind !== undefined && !LIST_GAP_KINDS.includes(kind)) throw new Error(`kind debe ser uno de: ${LIST_GAP_KINDS.join(', ')}.`);
      const limit = args.limit === undefined ? 20 : Number(args.limit);
      if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw new Error('limit debe ser un entero entre 1 y 200.');
      let store;
      try {
        store = gapStore();
      } catch (error) {
        throw new Error(`No se pudo abrir el registro de carencias (${error?.message ?? error}).`, { cause: error });
      }
      const open = args.open_only !== false;
      const entries = await store.list({
        ...(typeof args.tool === 'string' && args.tool.trim() !== '' ? { tool: args.tool.trim() } : {}),
        ...(kind === undefined ? {} : { kind: normalizeGapKind(kind) }),
        ...(typeof args.query === 'string' && args.query.trim() !== '' ? { query: args.query.trim() } : {}),
        ...(open ? { open: true } : {}),
        limit,
      });
      const summary = await store.stats();
      if (!Array.isArray(entries) || entries.length === 0) {
        return `Sin carencias ${open ? 'abiertas' : 'registradas'} con ese filtro.`
          + ` En total hay ${summary.open} abiertas de ${summary.total} entradas.`;
      }
      const lines = entries.map((entry) => {
        const label = LABELS[entry.kind] ?? entry.kind;
        const tool = entry.tool ? ` ${entry.tool}` : '';
        const times = Number(entry.count) > 1 ? ` ×${entry.count}` : '';
        const when = String(entry.lastAt ?? entry.at ?? '').slice(0, 10);
        return `${entry.id} ·${tool} ${label}${times} · ${entry.summary} · ${when}`;
      });
      return [
        `${entries.length} de ${summary.open} abiertas (entradas totales: ${summary.total}).`,
        ...lines,
        'Es diagnóstico de la persona: se ve en el panel «Carencias» y con /gaps.',
      ].join('\n');
    },
  });

  return [enterPlan, notebookEdit, reportToolGap, listToolGaps, ...buildDesktopTools(defineTool)];
}
