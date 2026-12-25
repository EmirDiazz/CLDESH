// Herramientas drive_* para el modelo. Descripciones en inglés (como el resto de herramientas del perfil);
// títulos de las tarjetas en español.
import path from 'node:path';
import { copyDriveFile, describeRoots, infoOf, listFolder, mkdirDriveFolder, readDriveFile, searchDrive, writeDriveFile } from './ops.js';

const OUTPUT = Object.freeze({
  schema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      text: { type: 'string', required: true },
      data: { type: 'json' },
    },
  },
  render: (_args, value) => [{ type: 'text', text: value.text }],
});

const ROOTS_HINT = 'Paths are absolute and must be inside a detected Google Drive root (call drive_list without path to see them, e.g. G:\\Mi unidad\\...).';

const fmtSize = (n) => (typeof n !== 'number' ? '' : n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${(n / 1024).toFixed(1)} KB` : n < 1024 ** 3 ? `${(n / 1024 ** 2).toFixed(1)} MB` : `${(n / 1024 ** 3).toFixed(2)} GB`);
const json = (value) => JSON.parse(JSON.stringify(value));
const short = (value) => (typeof value === 'string' ? (value.length > 60 ? `…${value.slice(-58)}` : value) : '');

function rootsText(roots) {
  if (!roots.length) return 'No Google Drive roots were detected. The user can add folders in Ajustes → Plugins → dsh-drive (roots), or check that Google Drive for desktop is running.';
  return ['Google Drive roots:', ...describeRoots(roots).map((r) => `- ${r.path}${r.account ? ` (${r.account})` : ''}${r.folders.length ? `: ${r.folders.join(', ')}` : ''}${r.source === 'configured' ? ' [from settings]' : ''}`)].join('\n');
}

/**
 * @param {{ define: Function, roots: () => Promise<any[]>, limits: object, writes?: boolean, fs?: any, extractors?: any, readFilter?: (exec?: any) => (filePath: string) => string | undefined }} options
 */
export function buildDriveTools({ define, roots, limits, writes = false, fs, extractors, readFilter }) {
  const opts = { limits, ...(fs ? { fs } : {}) };
  const filterForCall = (exec) => (typeof readFilter === 'function' ? readFilter(exec) : undefined);
  const tools = [
    define({
      name: 'drive_list',
      description: `List the user's Google Drive (Google Drive for desktop, mounted as local drives). Without path: the detected Drive roots and their accounts. With path: the entries of that folder, folders first, paginated with offset/limit. ${ROOTS_HINT} Files ending in .gdoc/.gsheet/.gslides are shortcuts to online Google documents, not their content.`,
      parameters: {
        path: { type: 'string', description: 'Absolute folder inside a Drive root. Omit to list the roots.' },
        offset: { type: 'integer', description: 'Entries to skip (from nextOffset).' },
        limit: { type: 'integer', description: `Entries per page (max ${limits.listMax}).` },
      },
      output: OUTPUT,
      isConcurrencySafe: () => true,
      async execute(args, exec) {
        const found = await roots();
        if (!args.path) return { text: rootsText(found), data: json({ roots: describeRoots(found) }) };
        const page = await listFolder(found, args.path, { ...opts, offset: args.offset, limit: args.limit, signal: exec?.signal, readDecision: filterForCall(exec) });
        const lines = page.entries.map((e) => `${e.kind === 'dir' ? '[dir] ' : e.kind === 'google-shortcut' ? '[google] ' : e.kind === 'link' ? '[link] ' : ''}${e.name}${e.size !== undefined ? `  ${fmtSize(e.size)}` : ''}${e.modified ? `  ${e.modified.slice(0, 16).replace('T', ' ')}` : ''}`);
        const more = page.nextOffset !== undefined ? `\n[${page.total - page.nextOffset} more; call again with offset ${page.nextOffset}]` : '';
        return { text: `${page.path} (${page.total} entries${page.offset ? `, from ${page.offset}` : ''})\n${lines.join('\n') || '(empty)'}${more}`, data: json(page) };
      },
      presentCall: (args) => ({ card: 'generic', title: args?.path ? `Drive · listar ${short(args.path)}` : 'Drive · unidades', kind: 'read' }),
    }),
    define({
      name: 'drive_search',
      description: `Find files in the user's Google Drive by name (substring, or a glob like *.pdf or acta*2026*) and optionally by text inside text files (content, case-insensitive). Searches path, or every Drive root when omitted. Bounded: at most ${limits.searchMaxResults} results, ${limits.searchMaxDirs} folders, ${limits.searchSeconds} s, and for content ${limits.contentMaxFiles} files of up to ${fmtSize(limits.contentMaxBytes)}; it does not follow links. Content search reads files, which makes Drive download online-only ones: narrow path and pattern first. Office/PDF content is not searched (use drive_read). ${ROOTS_HINT}`,
      parameters: {
        path: { type: 'string', description: 'Absolute folder to search in. Omit for all Drive roots.' },
        pattern: { type: 'string', description: 'Name filter: plain text (substring) or glob with * and ?.' },
        content: { type: 'string', description: 'Optional text that must appear in the file (text files only).' },
        max_results: { type: 'integer', description: `Max results (default ${limits.searchDefaultResults}, max ${limits.searchMaxResults}).` },
      },
      output: OUTPUT,
      isConcurrencySafe: () => true,
      async execute(args, exec) {
        const found = await roots();
        const out = await searchDrive(found, { ...opts, path: args.path, pattern: args.pattern, content: args.content, maxResults: args.max_results, signal: exec?.signal, readDecision: filterForCall(exec) });
        const lines = out.results.map((r) => `${r.kind === 'dir' ? '[dir] ' : r.kind === 'google-shortcut' ? '[google] ' : ''}${r.path}${r.line ? `:${r.line}: ${r.text}` : ''}`);
        const stop = out.stoppedBy?.length ? `\n[stopped by limit: ${out.stoppedBy.join(', ')}; narrow path or pattern for more]` : '';
        // `out.folders` es carpetas escaneadas, no cuántas se encontraron: contar las devueltas por tipo.
        const dirsFound = out.results.filter((r) => r.kind === 'dir').length;
        const filesFound = out.results.length - dirsFound;
        const content = out.contentFilesRead !== undefined ? `, ${out.contentFilesRead} files read${out.skippedLarge ? `, ${out.skippedLarge} too large` : ''}${out.skippedBinary ? `, ${out.skippedBinary} binary` : ''}` : '';
        const skipped = out.skippedOfficeOrPdf ? `\n[Skipped ${out.skippedOfficeOrPdf} Office/PDF files in content search; use drive_read to read them individually.]` : '';
        return { text: `${out.results.length} result${out.results.length === 1 ? '' : 's'} (${out.folders} folders scanned${content}, ${dirsFound} dirs, ${filesFound} files)\n${lines.join('\n') || '(nothing found)'}${skipped}${stop}`, data: json(out) };
      },
      presentCall: (args) => ({ card: 'generic', title: `Drive · buscar ${args?.pattern ?? ''}${args?.content ? ` «${String(args.content).slice(0, 30)}»` : ''}`.trim(), kind: 'search' }),
    }),
    define({
      name: 'drive_read',
      description: `Read a file from the user's Google Drive as text, with line numbers. Text files up to ${fmtSize(limits.readMaxBytes)}; Word/Excel/PowerPoint through the Office readers and PDF through pdftotext (pages like "1-5"), up to ${fmtSize(limits.documentMaxBytes)}. Page long files with offset/limit (max ${limits.readMaxLines} lines). .gdoc/.gsheet/.gslides are shortcuts: they return a link to the online document, never its content. ${ROOTS_HINT}`,
      parameters: {
        path: { type: 'string', required: true, description: 'Absolute file path inside a Drive root.' },
        offset: { type: 'integer', description: '1-based first line.' },
        limit: { type: 'integer', description: `Lines to return (max ${limits.readMaxLines}).` },
        pages: { type: 'string', description: 'PDF only: page range such as "3" or "1-5".' },
      },
      output: OUTPUT,
      isConcurrencySafe: () => true,
      async execute(args, exec) {
        const found = await roots();
        let out;
        try {
          out = await readDriveFile(found, args.path, { ...opts, ...(extractors ? { extractors } : {}), offset: args.offset, limit: args.limit, pages: args.pages, signal: exec?.signal });
        } catch (error) {
          if (error?.name === 'DrivePathError' && /outside the Google Drive roots/u.test(String(error?.message ?? ''))) {
            const better = new Error(`${error.message}. Use drive_list without path to see the Drive roots, or read with the file's workspace path if it is an attachment/chat file (PDFs included).`, { cause: error });
            if (error.code !== undefined) better.code = error.code;
            better.name = error.name;
            throw better;
          }
          throw error;
        }
        if (out.format === 'google-shortcut') return { text: out.notice, data: json({ path: out.path, format: out.format, shortcut: out.shortcut }) };
        const body = out.lines.map((line, i) => `${out.offset + i}: ${line}`).join('\n');
        const end = out.offset + out.lines.length - 1;
        const more = end < out.totalLines ? `\n[lines ${out.offset}-${end} of ${out.totalLines}; continue with offset ${end + 1}]` : '';
        return { text: `${body || '(empty)'}${more}`, data: json({ path: out.path, format: out.format, offset: out.offset, totalLines: out.totalLines }) };
      },
      presentCall: (args) => ({ card: 'generic', title: `Drive · leer ${short(args?.path) || path.basename(String(args?.path ?? ''))}`, kind: 'read' }),
    }),
    define({
      name: 'drive_info',
      description: `Size, dates and kind of a file or folder in the user's Google Drive. For .gdoc/.gsheet/.gslides (Google shortcuts) it says so and gives the online link: those files hold a pointer, not the document. ${ROOTS_HINT}`,
      parameters: {
        path: { type: 'string', required: true, description: 'Absolute path inside a Drive root.' },
      },
      output: OUTPUT,
      isConcurrencySafe: () => true,
      async execute(args) {
        const found = await roots();
        const out = await infoOf(found, args.path, opts);
        const lines = [`${out.path}`, `kind: ${out.kind}`, `size: ${fmtSize(out.size)} (${out.size} bytes)`, `modified: ${out.modified}`, `created: ${out.created}`, `root: ${out.root}`];
        if (out.note) lines.push(out.note);
        return { text: lines.join('\n'), data: json(out) };
      },
      presentCall: (args) => ({ card: 'generic', title: `Drive · info ${short(args?.path)}`, kind: 'read' }),
    }),
  ];
  if (writes) {
    tools.push(define({
      name: 'drive_write',
      description: `Write a text file into the user's Google Drive (it syncs to the cloud). Every call asks the user to confirm and honors the permission rules. Does not replace an existing file unless overwrite is true; the folder must exist; up to ${fmtSize(limits.writeMaxBytes)}. Cannot write .gdoc/.gsheet shortcuts. ${ROOTS_HINT}`,
      parameters: {
        path: { type: 'string', required: true, description: 'Absolute file path inside a Drive root.' },
        content: { type: 'string', required: true, description: 'Full text content (UTF-8).' },
        overwrite: { type: 'boolean', description: 'Replace the file if it exists (default false).' },
      },
      output: OUTPUT,
      async execute(args) {
        const found = await roots();
        const out = await writeDriveFile(found, args.path, args.content, { ...opts, overwrite: args.overwrite === true });
        return { text: `${out.replaced ? 'Replaced' : 'Created'} ${out.path} (${fmtSize(out.bytes)}). Google Drive syncs it to the cloud.`, data: json(out) };
      },
      presentCall: (args) => ({ card: 'generic', title: `Drive · escribir ${short(args?.path)}`, kind: 'edit' }),
    }));
    tools.push(define({
      name: 'drive_mkdir',
      description: `Create one folder in Google Drive. Requires user confirmation and honors write rules. The parent folder must already exist. ${ROOTS_HINT}`,
      parameters: {
        path: { type: 'string', required: true, description: 'Absolute path of the new folder.' },
      },
      output: OUTPUT,
      async execute(args) {
        const out = await mkdirDriveFolder(await roots(), args.path, opts);
        return { text: `Created folder ${out.path}.`, data: json(out) };
      },
      presentCall: (args) => ({ card: 'generic', title: `Drive · crear carpeta ${short(args?.path)}`, kind: 'edit' }),
    }));
    tools.push(define({
      name: 'drive_copy',
      description: `Copy one file between the user's Google Drive and the chat folder, or inside Drive. Every call asks the user to confirm and honors the permission rules (read for the source, write for the destination). Destination is a full file path; no overwrite unless overwrite is true; up to ${fmtSize(limits.copyMaxBytes)}. Google shortcuts (.gdoc…) cannot be copied: export them from Google first. ${ROOTS_HINT}`,
      parameters: {
        source: { type: 'string', required: true, description: 'Absolute source file (Drive or chat folder).' },
        destination: { type: 'string', required: true, description: 'Absolute destination file (Drive or chat folder).' },
        overwrite: { type: 'boolean', description: 'Replace the destination if it exists (default false).' },
      },
      output: OUTPUT,
      async execute(args, exec) {
        const found = await roots();
        const out = await copyDriveFile(found, exec?.agent?.session?.header?.cwd, args.source, args.destination, { ...opts, overwrite: args.overwrite === true });
        return { text: `Copied ${out.source} → ${out.destination} (${fmtSize(out.bytes)})${out.replaced ? ', replacing the previous file' : ''}.`, data: json(out) };
      },
      presentCall: (args) => ({ card: 'generic', title: `Drive · copiar ${path.basename(String(args?.source ?? ''))}`, kind: 'edit' }),
    }));
  }
  return tools;
}
