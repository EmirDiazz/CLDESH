// Trampas de Windows PowerShell 5.1 y del sandbox que un agente no ve hasta que ya rompieron algo.
// - Lee los .ps1 sin BOM como ANSI: un script en UTF-8 con «Período» escribe «PerÃ­odo» en todo lo que
//   genera (visto el 01/11/2026: nueve informes con mojibake que solo detectó un test del repo).
// - El sandbox no deja abrir tuberías a los hijos: `spawn EPERM`, y el agente lo tomaba por un fallo del repo.
import fs from 'node:fs';
import path from 'node:path';

const UTF8_BOM = '﻿';
const POWERSHELL_SCRIPT = /\.ps[md]?1$/iu;
const SCRIPT_IN_COMMAND = /(?:^|[\s'"&(=])((?:[A-Za-z]:)?[^\s'"&|;()<>]*\.ps[md]?1)(?=$|[\s'"|;)])/giu;
const EPERM_PIPE = /\bspawn(?:Sync)?\b[^\n]*\bEPERM\b|\bEPERM\b[^\n]*\b(?:spawn|pipe)\b/iu;
const strictUtf8 = new TextDecoder('utf-8', { fatal: true });

/** El contenido con BOM si es un script de PowerShell con caracteres fuera de ASCII; si no, igual. */
export function withPowerShellBom(filePath, content) {
  if (typeof filePath !== 'string' || typeof content !== 'string' || !POWERSHELL_SCRIPT.test(filePath)) return content;
  if (content.startsWith(UTF8_BOM) || !/[^\x00-\x7F]/u.test(content)) return content;
  return UTF8_BOM + content;
}

/** UTF-8 válido, con algo fuera de ASCII y sin BOM: justo lo que Windows PowerShell 5.1 lee mal. */
export function misreadAsAnsi(bytes) {
  if (!bytes || bytes.length === 0) return false;
  if (bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) return false;
  if (!bytes.some((byte) => byte >= 0x80)) return false;
  try {
    strictUtf8.decode(bytes);
    return true;
  } catch {
    return false;
  }
}

/** Lo que va antes del script en su sentencia: vacío, `&`, `.`, `-File` o `powershell`/`pwsh` lo ejecutan. */
const RUNS_SCRIPT = /^(?:|&|\.|.*\s-File|(?:.*[\\/])?(?:powershell|pwsh)(?:\.exe)?(?:\s+-(?!File\b)\S+)*)$/iu;

function invokes(command, index) {
  const statement = command.slice(0, index).split(/[;\n]|&&|\|\|?/u).pop();
  return RUNS_SCRIPT.test(statement.trim().replace(/["']$/u, '').trim());
}

/** Scripts .ps1 que el comando ejecuta, existen y PowerShell 5.1 leería mal. Rutas relativas contra `cwd`. */
/** @param {string} command @param {string | undefined} cwd @param {(file: string) => Uint8Array} [readFile] */
export function scriptsMissingBom(command, cwd, readFile = fs.readFileSync) {
  const found = [];
  const text = String(command);
  for (const match of text.matchAll(SCRIPT_IN_COMMAND)) {
    const named = match[1];
    if (!invokes(text, match.index + match[0].indexOf(named))) continue;
    const full = path.isAbsolute(named) || typeof cwd !== 'string' ? named : path.resolve(cwd, named);
    let bytes;
    try { bytes = readFile(full); } catch { continue; }
    if (misreadAsAnsi(bytes) && !found.includes(named)) found.push(named);
  }
  return found;
}

export function missingBomMessage(scripts) {
  const list = scripts.join(', ');
  return `Not run: ${list} ${scripts.length === 1 ? 'is' : 'are'} UTF-8 without a BOM, and Windows PowerShell 5.1 would read `
    + 'it as ANSI, so every accented character it prints or writes comes out as mojibake ("Ã­" for "í"). '
    + 'Rewrite the script with the write tool (it adds the BOM to .ps1 files) and run the command again.';
}

/** Salida con una línea final que explica el EPERM del sandbox y cómo pedir el permiso; igual si no aparece. */
export function withEpermHint(output, modes) {
  if (typeof output !== 'string' || !Array.isArray(modes) || modes.length === 0 || !EPERM_PIPE.test(output)) return output;
  return `${output}\n[sandbox: this EPERM is the Windows sandbox blocking piped child processes, not a bug in the project. `
    + `Retry this exact command once with sandbox_permissions (the narrowest of: ${modes.join(', ')}) and a one-sentence justification; the user approves it.]`;
}
