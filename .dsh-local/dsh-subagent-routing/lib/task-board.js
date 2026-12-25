import { rootOf } from './delete-route.js';

// Tablero de tareas con dependencias que comparten el padre y sus subagentes (`task_board`).

/**
 * Dependency-aware task board shared by parent, child subagents, and all three providers (F4).
 */
/** Estado interno del tablero en palabras: `pending`, `in_progress` y `completed` no van a la vista. */
export const TASK_STATUS_TEXT = { pending: 'pendiente', in_progress: 'en curso', completed: 'hecha' };

/** Estados que exigen las dependencias ya terminadas. */
const BLOCKING_STATES = new Set(['in_progress', 'completed']);
/** Tablero vacío de solo lectura: consultar una sesión sin tareas no asigna una entrada. */
const NO_BOARD = new Map();

function statusText(status) {
  return TASK_STATUS_TEXT[status] ?? String(status ?? '');
}

export function createTaskBoardStore() {
  const boards = new Map();
  const keyOf = (rootSessionId) => rootSessionId ?? 'default';

  /** Lee sin crear: `list`, `format`, `get` y un `update` fallido no abren tablero. */
  function boardOf(rootSessionId) {
    return boards.get(keyOf(rootSessionId)) ?? NO_BOARD;
  }

  /** Único punto que crea la entrada, y sólo cuando la tarea va a guardarse de verdad. */
  function put(rootSessionId, id, task) {
    const key = keyOf(rootSessionId);
    let board = boards.get(key);
    if (!board) {
      board = new Map();
      boards.set(key, board);
    }
    board.set(id, task);
  }

  function unresolvedDependencies(board, dependsOn = []) {
    return dependsOn.filter((depId) => board.get(depId)?.status !== 'completed');
  }

  /**
   * Primera `task-N` libre: con ids manuales `task-N`, `size + 1` chocaba con uno ya creado.
   */
  function nextId(board) {
    let n = board.size + 1;
    while (board.has(`task-${n}`)) n += 1;
    return `task-${n}`;
  }

  /** Dependencias imposibles (inexistentes, a sí misma o en ciclo) dejaban la tarea bloqueada para siempre. */
  function checkDependencies(board, id, dependsOn) {
    if (dependsOn.includes(id)) throw new Error(`La tarea "${id}" no puede depender de sí misma.`);
    const missing = dependsOn.filter((dep) => !board.has(dep));
    if (missing.length) throw new Error(`No existe la tarea de la que depende "${id}": ${missing.join(', ')}. Crea primero esas tareas (con la acción list ves los ids).`);
    const seen = new Set();
    const stack = [...dependsOn];
    while (stack.length) {
      const current = stack.pop();
      if (current === id) throw new Error(`Las dependencias de "${id}" forman un ciclo; quita una de ellas.`);
      if (seen.has(current)) continue;
      seen.add(current);
      stack.push(...(board.get(current)?.dependsOn ?? []));
    }
  }

  /**
   * Única puerta para cambiar de estado: `create` y `update` pasan por aquí, así que la regla no puede
   * divergir entre las dos acciones. Comprueba que las dependencias estén terminadas antes de ponerse
   * en curso o darse por hecha, y que no se reabra una tarea hecha mientras un dependiente sigue en
   * curso o ya está hecho: eso dejaría al dependiente apoyado en una tarea que volvió atrás.
   */
  function assertTransition(board, { id, dependsOn, from, to }) {
    if (!to) return;
    if (BLOCKING_STATES.has(to)) {
      const unresolved = unresolvedDependencies(board, dependsOn);
      if (unresolved.length > 0) {
        throw new Error(`No se puede poner la tarea "${id}" en ${statusText(to)}: faltan dependencias sin terminar (${unresolved.join(', ')}).`);
      }
    }
    if (from !== 'completed' || to === 'completed') return;
    const dependents = [...board.values()]
      .filter((task) => task.id !== id && BLOCKING_STATES.has(task.status) && (task.dependsOn ?? []).includes(id))
      .map((task) => task.id);
    if (dependents.length === 0) return;
    throw new Error(`No se puede reabrir la tarea "${id}" (${statusText(to)}): todavía tiene dependientes en curso o hechos (${dependents.join(', ')}). Pasa esas tareas a pendientes o quítales la dependencia antes de reabrir.`);
  }

  function execute(rootSessionId, action, payload = {}) {
    const board = boardOf(rootSessionId);
    switch (action) {
      case 'create': {
        const id = payload.id ? String(payload.id) : nextId(board);
        // Un título de solo espacios pasaba la validación y creaba una tarea sin nombre visible.
        const title = typeof payload.title === 'string' ? payload.title.trim() : '';
        if (!title) {
          throw new Error('Para crear una tarea hace falta un `title` no vacío.');
        }
        if (board.has(id)) throw new Error(`Ya existe una tarea con el id "${id}"; usa la acción update para cambiarla o elige otro id.`);
        const dependsOn = Array.isArray(payload.depends_on) ? [...new Set(payload.depends_on.map(String))] : [];
        checkDependencies(board, id, dependsOn);
        const status = payload.status ?? 'pending';
        assertTransition(board, { id, dependsOn, from: undefined, to: status });
        const task = {
          id,
          title,
          status,
          owner: payload.owner ?? null,
          provider: payload.provider ?? 'dsh',
          dependsOn,
          files: Array.isArray(payload.files) ? payload.files.map(String) : [],
          notes: payload.notes ?? '',
          updatedAt: Date.now(),
        };
        put(rootSessionId, id, task);
        return { task: structuredClone(task), tasks: list(rootSessionId) };
      }
      case 'update': {
        if (!payload.id) throw new Error('Para actualizar una tarea hace falta `id` (con la acción list ves los ids).');
        const id = String(payload.id);
        const existing = board.get(id);
        if (!existing) throw new Error(`No hay ninguna tarea "${id}" en el tablero.`);
        // Un título vacío o de solo espacios no se actualiza: dejaba la tarea sin nombre visible.
        const nextTitle = payload.title === undefined ? existing.title : (typeof payload.title === 'string' ? payload.title.trim() : '');
        if (!nextTitle) {
          throw new Error('Para actualizar el título de una tarea hace falta un `title` no vacío.');
        }
        const nextStatus = payload.status ?? existing.status;
        const nextDeps = Array.isArray(payload.depends_on) ? [...new Set(payload.depends_on.map(String))] : existing.dependsOn;
        if (Array.isArray(payload.depends_on)) checkDependencies(board, id, nextDeps);
        assertTransition(board, { id, dependsOn: nextDeps, from: existing.status, to: nextStatus });
        const updated = {
          ...existing,
          ...(payload.title !== undefined ? { title: nextTitle } : {}),
          status: nextStatus,
          ...(payload.owner !== undefined ? { owner: payload.owner } : {}),
          ...(payload.provider !== undefined ? { provider: payload.provider } : {}),
          dependsOn: nextDeps,
          ...(Array.isArray(payload.files) ? { files: payload.files.map(String) } : {}),
          ...(payload.notes !== undefined ? { notes: String(payload.notes) } : {}),
          updatedAt: Date.now(),
        };
        put(rootSessionId, id, updated);
        return { task: structuredClone(updated), tasks: list(rootSessionId) };
      }
      case 'get': {
        if (!payload.id) throw new Error('Para consultar una tarea hace falta `id` (con la acción list ves los ids).');
        const id = String(payload.id);
        const existing = board.get(id);
        if (!existing) throw new Error(`No hay ninguna tarea "${id}" en el tablero.`);
        return {
          task: {
            ...structuredClone(existing),
            blockedBy: unresolvedDependencies(board, existing.dependsOn),
          },
        };
      }
      case 'clear': {
        // Se elimina la entrada, no sólo sus tareas: si no, el tablero vaciado quedaba en memoria.
        boards.delete(keyOf(rootSessionId));
        return { tasks: [] };
      }
      case 'list':
      default:
        return { tasks: list(rootSessionId) };
    }
  }

  function list(rootSessionId) {
    const board = boardOf(rootSessionId);
    return [...board.values()].map((t) => ({
      ...structuredClone(t),
      blockedBy: unresolvedDependencies(board, t.dependsOn),
    }));
  }

  /**
   * `/tasks` se lee en la vista: el estado va en palabras y ningún id crudo queda a la vista (ni el de la
   * tarea ni el de sus dependencias, que se nombran por su título).
   */
  function format(rootSessionId) {
    const board = boardOf(rootSessionId);
    if (!board.size) return 'Tablero de tareas vacío.';
    const titleOf = (id) => board.get(id)?.title ?? 'una tarea que ya no está';
    return Array.from(board.values(), (t) => {
      const blockedBy = unresolvedDependencies(board, t.dependsOn);
      const deps = t.dependsOn.length
        ? ` [depende de: ${t.dependsOn.map(titleOf).join(', ')}${blockedBy.length ? ` · bloqueada por: ${blockedBy.map(titleOf).join(', ')}` : ''}]`
        : '';
      const owner = t.owner ? ` (@${t.owner}/${t.provider})` : ` (${t.provider})`;
      return `- [${statusText(t.status)}] ${t.title}${owner}${deps}`;
    }).join('\n');
  }

  /** Olvida el tablero de una sesión (cerrada o desechada). Devuelve si había algo que olvidar. */
  function forget(rootSessionId) {
    return boards.delete(keyOf(rootSessionId));
  }

  /** Tamaño del estado retenido: sirve para probar la poda sin mirar dentro del `Map`. */
  function metrics() {
    let tasks = 0;
    for (const board of boards.values()) tasks += board.size;
    return { boards: boards.size, tasks };
  }

  return { execute, list, format, forget, metrics };
}

/** Tablero por despliegue: la clave es la raíz del contexto (ver `taskBoardFor`). */
const storesByDeployment = new WeakMap();

/**
 * Tablero COMPARTIDO por todas las copias del plugin de un mismo despliegue. El preset monta una copia
 * por agente, así que un `createTaskBoardStore()` dentro de `apply()` daba a cada agente su propio
 * tablero y lo que creaba un subagente no lo veía el padre. La clave es la raíz del despliegue
 * (`ctx.root`), igual que el lease de `delete-route.js`: dos copias de la misma raíz comparten store y
 * dos despliegues en el mismo proceso no se pisan. Sin raíz utilizable, cada llamada recibe su store.
 * @param {any} ctx
 */
export function taskBoardFor(ctx) {
  const root = rootOf(ctx);
  if (!root || (typeof root !== 'object' && typeof root !== 'function')) return createTaskBoardStore();
  let store = storesByDeployment.get(root);
  if (!store) {
    store = createTaskBoardStore();
    storesByDeployment.set(root, store);
  }
  return store;
}
