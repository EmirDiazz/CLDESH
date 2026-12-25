// `multi_edit`: varios reemplazos en un archivo con una sola llamada (MultiEdit de Claude Code,
// apply_patch de Codex). Simula todos los cambios en memoria y, si uno no aplica, no escribe nada.
// Después escribe el resultado con UNA llamada al `edit` del host (old_string = el texto entero que se
// leyó), así que es todo o nada: o queda el archivo nuevo o queda el de antes. El host conserva sus
// reglas: sandbox, "leer antes de editar", rechazo si el archivo cambió y finales de línea originales.
// Antes aplicaba cada reemplazo con su propio `edit`: si el 3 de 5 fallaba, quedaban 2 escritos.
// Permisos y checkpoints la tratan como `edit` (dsh-permission-rules RULE_ALIASES, dsh-checkpoints MUTATORS).
import fs from 'node:fs/promises';
import path from 'node:path';
import { BINARY_EXCERPT, MAX_EXCERPT_CHARS, ambiguousHint, currentFileExcerpt, notFoundHint, notReadHint, staleHint } from './edit-hints.js';
import { sessionCwd } from './session-cwd.js';

export const MULTI_EDIT_TOOL = 'multi_edit';
export const MAX_EDITS = 50;

/** Como el `edit` del host (dsh-fs-local): el texto se compara con finales de línea LF. */
export function normalizeEol(text) {
  return text.replaceAll('\r\n', '\n');
}

export function occurrences(text, needle) {
  if (needle === '') return 0;
  let count = 0;
  for (let i = text.indexOf(needle); i !== -1; i = text.indexOf(needle, i + needle.length)) count += 1;
  return count;
}

/** Valida la forma de los argumentos. Devuelve el mensaje de error o undefined. */
export function checkMultiEditArgs(args) {
  if (!args || typeof args !== 'object') return 'faltan los argumentos (forma: edits: [{old_string: "...", new_string: "..."}])';
  if (typeof args.file_path !== 'string' || args.file_path.trim() === '' || args.file_path.includes('\0')) return '`file_path` es obligatorio (forma: edits: [{old_string: "...", new_string: "..."}])';
  if (!Array.isArray(args.edits) || args.edits.length === 0) return '`edits` necesita al menos un reemplazo (forma: edits: [{old_string: "...", new_string: "..."}])';
  if (args.edits.length > MAX_EDITS) return `como mucho ${MAX_EDITS} reemplazos por llamada`;
  for (const [i, edit] of args.edits.entries()) {
    const n = i + 1;
    if (!edit || typeof edit !== 'object') return `reemplazo ${n}: no es un objeto (forma: edits: [{old_string: "...", new_string: "..."}])`;
    if (typeof edit.old_string !== 'string' || edit.old_string === '') return `reemplazo ${n}: \`old_string\` no puede estar vacío (forma: edits: [{old_string: "...", new_string: "..."}])`;
    if (typeof edit.new_string !== 'string') return `reemplazo ${n}: falta \`new_string\` (forma: edits: [{old_string: "...", new_string: "..."}])`;
    if (edit.old_string === edit.new_string) return `reemplazo ${n}: \`new_string\` es igual a \`old_string\` ("" borra); \`new_string\` tiene que ser distinto`;
    if (edit.replace_all !== undefined && typeof edit.replace_all !== 'boolean') return `reemplazo ${n}: \`replace_all\` debe ser true o false`;
  }
  return undefined;
}

/**
 * Simula los reemplazos en orden, cada uno sobre el resultado del anterior (misma regla que `edit`:
 * old_string único salvo replace_all). Lanza con el número del reemplazo que no aplica.
 */
export function planMultiEdit(content, edits) {
  return planMultiEditDetailed(content, edits).text;
}

/** Igual que planMultiEdit, más el total de apariciones reemplazadas. Compara con finales LF, como el host. */
export function planMultiEditDetailed(content, edits) {
  let text = normalizeEol(content);
  let replacements = 0;
  for (const [i, raw] of edits.entries()) {
    const edit = { ...raw, old_string: normalizeEol(raw.old_string), new_string: normalizeEol(raw.new_string) };
    const parts = edit.replace_all && edit.old_string !== '' ? text.split(edit.old_string) : undefined;
    const found = parts ? parts.length - 1 : occurrences(text, edit.old_string);
    if (found === 0) {
      const hint = notFoundHint(text, edit.old_string);
      throw new Error(`reemplazo ${i + 1}: \`old_string\` no aparece en el archivo${i > 0 ? ' (después de aplicar los anteriores)' : ''}${hint ? `. ${hint.replace(/\.$/u, '')}` : ''}`);
    }
    // La frase del rechazo queda igual (el registro de carencias agrupa por ese texto); los renglones de
    // cada aparición van debajo, en sus propias líneas.
    if (found > 1 && !edit.replace_all) {
      const hint = ambiguousHint(text, edit.old_string, { count: false });
      throw new Error(`reemplazo ${i + 1}: \`old_string\` aparece ${found} veces; agrega contexto para que sea único o usa replace_all${hint ? `.\n${hint}` : ''}`);
    }
    replacements += edit.replace_all ? found : 1;
    text = parts ? parts.join(edit.new_string) : text.replace(edit.old_string, () => edit.new_string);
  }
  return { text, replacements };
}

/** Ruta absoluta: absoluta tal cual, relativa contra el directorio vigente de la sesión (working_directory). */
export function resolveSessionPath(filePath, exec, ctx) {
  if (path.isAbsolute(filePath)) return path.normalize(filePath);
  const cwd = sessionCwd(ctx, exec);
  if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) throw new Error('no se pudo resolver el directorio del archivo');
  return path.resolve(cwd, filePath);
}

export const MULTI_EDIT_DESCRIPTION = 'Several exact-text replacements to ONE file in one call; prefer it over repeated edit calls. '
  + 'Each item follows the edit rules (read the file first; exact text, unique unless replace_all) and applies to the result of the previous one. '
  + 'All or nothing: if any item does not apply, the file is left unchanged.';

/**
 * Definición de `multi_edit` sobre el `edit` del host.
 * @param {any} editDef
 * @param {any} define
 * @param {{ ctx?: any, readFile?: (file: string, exec?: any) => Promise<string> }} [options]
 */
export function buildMultiEditDefinition(editDef, define, { ctx, readFile } = {}) {
  // Lee mediante `ctx.fs` para permanecer confinado al sandbox del host.
  const read = readFile ?? (typeof ctx?.fs?.readText === 'function'
    ? async (file, exec) => {
      const cwd = sessionCwd(ctx, exec);
      const target = await ctx.fs.resolve(file, { ...(cwd === undefined ? {} : { cwd }), signal: exec?.signal });
      return ctx.fs.readText(target, exec?.signal);
    }
    : (file) => fs.readFile(file, 'utf8'));
  return define({
    name: MULTI_EDIT_TOOL,
    description: MULTI_EDIT_DESCRIPTION,
    parameters: {
      file_path: { type: 'string', required: true, description: 'Absolute or workspace-relative path.' },
      edits: {
        type: 'array',
        required: true,
        description: `1–${MAX_EDITS} replacements, in order.`,
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            old_string: { type: 'string', required: true, description: 'Exact text; unique unless replace_all.' },
            new_string: { type: 'string', required: true, description: 'Replacement; "" deletes.' },
            replace_all: { type: 'boolean', description: 'Change every occurrence.' },
          },
        },
      },
      ifStale: { type: 'string', enum: ['apply'], description: 'apply: go ahead if the file changed.' },
      ifNotRead: { type: 'string', enum: ['apply'], description: 'apply: read it first.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          path: { type: 'string', required: true },
          edits: { type: 'integer', required: true },
          replacements: { type: 'integer' },
          before: { type: 'string', required: true },
          after: { type: 'string', required: true },
        },
      },
      render: (_args, value) => {
        const extra = Number.isInteger(value.replacements) && value.replacements !== value.edits ? ` (${value.replacements} replacements)` : '';
        const noop = value.before === value.after ? ' The edits cancel out: the file is unchanged.' : '';
        return [{ type: 'text', text: `Applied ${value.edits} edit${value.edits === 1 ? '' : 's'}${extra} to ${value.path}.${noop}` }];
      },
    },
    async execute(args, exec) {
      const problem = checkMultiEditArgs(args);
      if (problem) throw new Error(`multi_edit: ${problem}`);
      const target = resolveSessionPath(args.file_path, exec, ctx);
      const rethrow = (message, error) => Object.assign(new Error(message, { cause: error }), error?.code === undefined ? {} : { code: error.code });
      let content;
      try { content = await read(target, exec); } catch (error) {
        if (error?.code === 'FS_NOT_TEXT' || /invalid UTF-8|binary file/u.test(String(error?.message ?? ''))) {
          throw rethrow(`multi_edit: no pude leer ${args.file_path} (${error?.code ?? 'FS_NOT_TEXT'}). ${BINARY_EXCERPT}`, error);
        }
        if (error?.code === 'FS_NOT_FOUND' || error?.code === 'ENOENT' || /not found/u.test(String(error?.message ?? ''))) {
          throw rethrow(`multi_edit: no pude leer ${args.file_path} (${error?.code ?? 'FS_NOT_FOUND'}). El archivo no existe: créalo con write (edit/multi_edit no crean).`, error);
        }
        throw new Error(`multi_edit: no pude leer ${args.file_path} (${error?.code ?? error?.message ?? 'error'})`, { cause: error });
      }
      let plan;
      try { plan = planMultiEditDetailed(content, args.edits); } catch (error) {
        const [lead, ...rest] = String(error?.message ?? error).split('\n');
        throw new Error(`multi_edit: ${lead.replace(/\.$/u, '')}. No se cambió nada.${rest.length === 0 ? '' : `\n${rest.join('\n')}`}`, { cause: error });
      }
      const original = normalizeEol(content);
      if (plan.text === original) return { path: target, edits: args.edits.length, replacements: plan.replacements, before: original, after: original };
      // El reintento lo hace el `edit` envuelto: `original` es el texto recién leído, así que un cambio posterior no coincide.
      const consent = {
        ...(args.ifStale === undefined ? {} : { ifStale: args.ifStale }),
        ...(args.ifNotRead === undefined ? {} : { ifNotRead: args.ifNotRead }),
      };
      let result;
      try {
        result = await editDef.execute({ file_path: args.file_path, old_string: original, new_string: plan.text, replace_all: false, ...consent }, exec);
      } catch (error) {
        const code = error?.code;
        const unread = code === 'FS_NOT_OBSERVED' || /has not been read/u.test(String(error?.message));
        const changed = code === 'FS_EDIT_NOT_FOUND' || code === 'FS_AMBIGUOUS_EDIT' || /old_string was not found|matched \d+ times/u.test(String(error?.message));
        if (unread) {
          const room = Math.max(400, MAX_EXCERPT_CHARS - notReadHint(args.file_path).length - 200);
          const excerpt = currentFileExcerpt(content, args.edits[0].old_string, { maxChars: room }).text;
          throw rethrow(`multi_edit: ${error.message}\n${notReadHint(args.file_path, excerpt)}\nNo se cambió nada.`, error);
        }
        if (code === 'FS_STALE_VERSION' || /changed since it was read/u.test(String(error?.message))) {
          throw rethrow(`multi_edit: ${error.message}\n${staleHint(args.file_path)} No se cambió nada.`, error);
        }
        const reason = changed ? 'el archivo cambió mientras se preparaban los reemplazos; vuelve a leerlo' : String(error?.message ?? error).split('\n')[0];
        throw rethrow(`multi_edit: ${reason}. No se cambió nada.`, error);
      }
      return { path: target, edits: args.edits.length, replacements: plan.replacements, before: result?.before ?? original, after: result?.after ?? plan.text };
    },
    presentCall(args) {
      const edits = Array.isArray(args?.edits) ? args.edits : [];
      return {
        card: 'diff',
        title: `Edit ${args?.file_path ?? ''} (${edits.length})`,
        diffs: edits.map((edit) => ({ path: args.file_path, oldText: edit?.old_string || null, newText: edit?.new_string ?? '' })),
        locations: [{ path: args?.file_path }],
      };
    },
  });
}
