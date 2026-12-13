// Funciones puras para editar celdas de un .ipynb (sin E/S).
import { randomUUID } from 'node:crypto';

export const EDIT_MODES = ['replace', 'insert', 'delete'];
export const CELL_TYPES = ['code', 'markdown', 'raw'];

export function parseNotebook(text) {
  let nb;
  try { nb = JSON.parse(text); } catch (e) { throw new Error(`El archivo no es JSON válido: ${e.message}`, { cause: e }); }
  if (!nb || typeof nb !== 'object' || Array.isArray(nb) || !Array.isArray(nb.cells)) throw new Error('El archivo no es un cuaderno .ipynb válido (falta "cells").');
  return nb;
}

// El formato ipynb guarda el código como lista de líneas conservando el salto final de cada una.
export function toSourceLines(text) {
  if (text === '') return [];
  return text.split(/(?<=\n)/);
}

/** Valida los argumentos de notebook_edit sin tocar el archivo (la herramienta la llama antes de leerlo). */
export function validateArgs(args) {
  if (typeof args?.path !== 'string' || args.path.trim() === '') throw new Error('path debe ser una ruta no vacía.');
  if (args.edit_mode !== undefined && !EDIT_MODES.includes(args.edit_mode)) throw new Error(`edit_mode debe ser uno de: ${EDIT_MODES.join(', ')}.`);
  if (args.cell_id !== undefined && (typeof args.cell_id !== 'string' || args.cell_id.trim() === '')) throw new Error('cell_id debe ser el id de una celda (lo muestra read como id:…).');
  if (args.cell_id !== undefined && args.cell_index !== undefined) throw new Error('usa cell_index o cell_id, no los dos.');
  if (args.cell_id === undefined && (!Number.isInteger(args.cell_index) || args.cell_index < 0)) throw new Error('cell_index debe ser un entero mayor o igual que 0 (o pasa cell_id).');
  if (args.cell_type !== undefined && !CELL_TYPES.includes(args.cell_type)) throw new Error(`cell_type debe ser uno de: ${CELL_TYPES.join(', ')}.`);
  if (args.edit_mode !== 'delete' && typeof args.new_source !== 'string') throw new Error('new_source es obligatorio (texto) en los modos replace e insert.');
  if (args.edit_mode === 'insert' && args.cell_type === undefined) throw new Error('cell_type es obligatorio en el modo insert.');
}

/** Id de celda de nbformat 4.5: 8 caracteres [a-f0-9]. */
export function randomCellId() {
  return randomUUID().replace(/-/gu, '').slice(0, 8);
}

function newCell(type, source, nbformatMinor, takenIds, newId) {
  const cell = { cell_type: type, metadata: {}, source: toSourceLines(source) };
  if (type === 'code') { cell.execution_count = null; cell.outputs = []; }
  if (nbformatMinor >= 5) {
    // Jupyter rechaza un cuaderno con ids repetidos: se sortea hasta uno que no tenga otra celda.
    let id = newId();
    for (let tries = 0; takenIds.has(id) && tries < 100; tries += 1) id = newId();
    if (takenIds.has(id)) throw new Error('No se pudo generar un id de celda que no se repita.');
    cell.id = id;
  }
  return cell;
}

// Devuelve { notebook, summary } sin mutar la entrada. insert: cell_index = posición (0..len); replace/delete: 0..len-1.
// `newId` solo se cambia en pruebas (para forzar una colisión).
export function applyCellEdit(notebook, args, { newId = randomCellId } = {}) {
  validateArgs(args);
  const cells = notebook.cells.map(c => structuredClone(c));
  const n = cells.length;
  const mode = args.edit_mode ?? 'replace';
  let i = args.cell_index;
  if (args.cell_id !== undefined) {
    // Como NotebookEdit de Claude Code: con cell_id, insert pone la celda nueva DESPUÉS de esa.
    const found = cells.findIndex((c) => c?.id === args.cell_id);
    if (found === -1) {
      const ids = cells.map((c) => c?.id).filter((id) => typeof id === 'string');
      throw new Error(`No hay una celda con id "${args.cell_id}"${ids.length ? `; ids: ${ids.slice(0, 20).join(', ')}` : ' (este cuaderno no tiene ids: usa cell_index)'}.`);
    }
    i = mode === 'insert' ? found + 1 : found;
  }
  let summary;
  if (mode === 'insert') {
    if (i > n) throw new Error(`cell_index ${i} fuera de rango para insertar (el cuaderno tiene ${n} celdas; válido 0-${n}).`);
    const takenIds = new Set(cells.map((c) => c.id).filter((id) => typeof id === 'string'));
    cells.splice(i, 0, newCell(args.cell_type, args.new_source, notebook.nbformat_minor ?? 0, takenIds, newId));
    summary = `Celda ${args.cell_type} insertada en la posición ${i}${cells[i].id ? ` (id:${cells[i].id})` : ''}. Total: ${cells.length} celdas.`;
  } else {
    if (i >= n) throw new Error(`cell_index ${i} fuera de rango (el cuaderno tiene ${n} celdas${n ? `; válido 0-${n - 1}` : ''}).`);
    if (mode === 'delete') {
      cells.splice(i, 1);
      summary = `Celda ${i} eliminada. Total: ${cells.length} celdas.`;
    } else {
      const cell = cells[i];
      const type = args.cell_type ?? cell.cell_type;
      cell.source = toSourceLines(args.new_source);
      if (type !== cell.cell_type) {
        cell.cell_type = type;
        if (type === 'code') { cell.execution_count = null; cell.outputs = []; } else { delete cell.execution_count; delete cell.outputs; }
      } else if (type === 'code') { cell.execution_count = null; cell.outputs = []; }
      summary = `Celda ${i} reemplazada (${type}).`;
    }
  }
  return { notebook: { ...notebook, cells }, summary };
}

export function serializeNotebook(notebook) {
  return `${JSON.stringify(notebook, null, 1)}\n`;
}

export function planModeMessage(outcome) {
  switch (outcome) {
    case 'committed': return 'Modo plan activado. Investiga y diseña el plan; al terminar, presenta el plan completo con exit_plan_mode para que el usuario lo revise.';
    case 'queued': return 'Entrando en modo plan (se aplica desde el siguiente paso). Cuando se aplique, investiga sin modificar nada y presenta el plan con exit_plan_mode.';
    case 'cancelled': return 'La salida pendiente del modo plan se canceló; el modo plan sigue activo.';
    case 'noop': return 'El modo plan ya estaba activo (o pendiente de activarse). Presenta tu plan con exit_plan_mode cuando esté listo.';
    default: return `Modo plan: ${String(outcome)}.`;
  }
}
