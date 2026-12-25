// dsh_context_read y dsh_context_write: el archivo compartido <proyecto>/.agents/dsh-handoff.md.
import { MAX_HANDOFF_ENTRY_CHARS, readHandoff, readHandoffSection, tailHandoff, writeHandoff } from '../context.mjs';
import { fail, ok } from '../mcp-result.mjs';

/** @param {import('./deps.mjs').BridgeDeps} deps */
export function contextHandlers({ pickCwd, rememberProject, declaredIdentity }) {
  return {
    dsh_context_read(args) {
      const project = pickCwd(args);
      const h = readHandoff(project);
      rememberProject(args, project);
      if (!h.exists) return ok(`No hay contexto compartido todavía (${h.file}). En DSH, /agy lo crea; tú puedes empezarlo con dsh_context_write.`);
      let body = h.content.trim();
      if (args.section !== undefined) {
        const section = readHandoffSection(body, args.section);
        if (section === undefined) return ok(`No hay una sección «${args.section}» en ${h.file}. Lee el archivo entero sin section, o créala con dsh_context_write mode "section".`, { file: h.file, section: args.section, found: false });
        body = section;
      }
      if (args.max_chars !== undefined) body = tailHandoff(body, args.max_chars);
      return ok(`${body}\n\nArchivo: ${h.file} · actualizado ${h.updatedAt}`);
    },
    dsh_context_write(args) {
      const mode = args.mode === 'replace' ? 'replace' : args.mode === 'section' ? 'section' : 'append';
      if (mode === 'section' && typeof args.section !== 'string') return fail('mode "section" necesita section (título de la sección, sin «##»). Qué hacer: vuelve a llamar con section, por ejemplo «Pendientes».');
      if (mode !== 'section' && args.section !== undefined) return fail('section solo se usa con mode "section". Qué hacer: quita section o usa mode "section".');
      const project = pickCwd(args);
      const caller = declaredIdentity(args);
      const name = caller.app || caller.client || caller.agent;
      const author = name ? `Agente externo · ${name}` : 'Agente externo';
      const r = writeHandoff(project, args.content, { append: mode === 'append', ...(mode === 'section' ? { section: args.section } : {}), author, maxEntryChars: MAX_HANDOFF_ENTRY_CHARS });
      rememberProject(args, project);
      const where = r.section ? ` · sección «${r.section}» ${r.created ? 'creada' : 'reemplazada'}` : '';
      return ok(`Contexto guardado (${mode}) en ${r.file}${where} · ${r.chars} caracteres${r.clamped ? ' · se recortaron las entradas más viejas para respetar el tope' : ''}.`);
    },
  };
}
