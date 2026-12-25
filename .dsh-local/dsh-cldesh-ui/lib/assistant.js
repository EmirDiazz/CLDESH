// Asistente del agente principal (/asistente): copiloto de sesión y ayuda puntual apoyada en subagentes.
// Solo actúa sobre sesiones raíz: nunca se auto-inyecta en subagentes para evitar recursión.
import { readModelSelection } from '../../dsh-subagent-routing/lib/model-selection-compat.js';

export const ASSISTANT_PLUGIN = 'asistente';
export const MAX_ASSISTANT_INSTRUCTIONS = 600;
export const MAX_ASSISTANT_ROUTE = 120;

export const ASSISTANT_ROLES = Object.freeze({
  copiloto: Object.freeze({
    label: 'Copiloto',
    aliases: ['copilot', 'general', 'default', 'predeterminado'],
    summary: 'segundo par de ojos para explorar contexto, contrastar decisiones y revisar antes de cerrar',
    guidance: 'Usa al asistente como segundo par de ojos: delega exploración amplia, contraste de decisiones de diseño y una revisión rápida antes de cerrar cambios importantes.',
  }),
  revisor: Object.freeze({
    label: 'Revisor',
    aliases: ['reviewer', 'review', 'auditor'],
    summary: 'revisa cambios buscando bugs, seguridad y regresiones sin editar archivos',
    guidance: 'Usa al asistente como revisor en solo lectura: antes de dar por terminados los cambios, pídele revisar el diff buscando bugs, casos borde, seguridad y regresiones sin editar archivos.',
  }),
  investigador: Object.freeze({
    label: 'Investigador',
    aliases: ['researcher', 'research', 'explorador'],
    summary: 'lee código, busca referencias y arma contexto sin llenar la ventana principal',
    guidance: 'Usa al asistente como investigador en solo lectura: delega búsquedas extensas, lectura de múltiples archivos y mapeo de dependencias para mantener limpia tu ventana principal.',
  }),
  verificador: Object.freeze({
    label: 'Verificador',
    aliases: ['verifier', 'qa', 'tester', 'pruebas'],
    summary: 'ejecuta pruebas, valida flujos y confirma que el resultado funciona de verdad',
    guidance: 'Usa al asistente como verificador: pídele ejecutar las pruebas relevantes, comprobar compilación/tipos y confirmar casos límite antes de declarar la tarea completa.',
  }),
});

export const ASSISTANT_USAGE = [
  'Uso de /asistente:',
  '  /asistente                      Ver estado actual y rutas habilitadas',
  '  /asistente on [rol] [nota]      Activar el asistente en esta sesión (roles: copiloto, revisor, investigador, verificador)',
  '  /asistente modo <rol>           Cambiar el rol del asistente',
  '  /asistente modelo <ruta|auto>   Fijar una ruta preferida habilitada (o auto)',
  '  /asistente <tarea>              Pedir ayuda puntual al asistente ahora mismo',
  '  /asistente off                  Desactivar el asistente en esta sesión',
].join('\n');

/** Resuelve un nombre o alias de rol; devuelve la clave canónica o undefined. */
export function resolveAssistantRole(input) {
  const token = String(input ?? '').trim().toLowerCase();
  if (!token) return undefined;
  for (const [key, role] of Object.entries(ASSISTANT_ROLES)) {
    if (key === token || role.aliases.includes(token)) return key;
  }
  return undefined;
}

/**
 * Parsea los argumentos de `/asistente`.
 * @param {string} rawInput
 * @returns {
 *   | { kind: 'status' }
 *   | { kind: 'help' }
 *   | { kind: 'off' }
 *   | { kind: 'on', role?: string, instructions: string }
 *   | { kind: 'mode', role: string }
 *   | { kind: 'route', route: string | null }
 *   | { kind: 'ask', task: string }
 *   | { kind: 'error', text: string }
 * }
 */
export function parseAssistantArgs(rawInput) {
  const text = String(rawInput ?? '').trim();
  if (!text) return { kind: 'status' };
  const [firstRaw, ...restTokens] = text.split(/\s+/u);
  const first = firstRaw.toLowerCase();
  const rest = text.slice(firstRaw.length).trim();

  if (first === 'estado' || first === 'status') {
    if (rest) return { kind: 'error', text: `«/asistente ${first}» no lleva argumentos.\n${ASSISTANT_USAGE}` };
    return { kind: 'status' };
  }
  if (first === 'ayuda' || first === 'help' || first === '-h' || first === '--help') {
    return { kind: 'help' };
  }
  if (first === 'off' || first === 'desactivar' || first === 'apagar' || first === 'stop') {
    if (rest) return { kind: 'error', text: `«/asistente ${first}» no lleva argumentos.\n${ASSISTANT_USAGE}` };
    return { kind: 'off' };
  }
  if (first === 'on' || first === 'activar') {
    if (!rest) return { kind: 'on', instructions: '' };
    const maybeRole = resolveAssistantRole(restTokens[0]);
    if (maybeRole) {
      const afterRole = rest.slice(restTokens[0].length).trim();
      if (afterRole.length > MAX_ASSISTANT_INSTRUCTIONS) {
        return { kind: 'error', text: `Las instrucciones del asistente superan ${MAX_ASSISTANT_INSTRUCTIONS} caracteres.` };
      }
      return { kind: 'on', role: maybeRole, instructions: afterRole };
    }
    if (rest.length > MAX_ASSISTANT_INSTRUCTIONS) {
      return { kind: 'error', text: `Las instrucciones del asistente superan ${MAX_ASSISTANT_INSTRUCTIONS} caracteres.` };
    }
    return { kind: 'on', instructions: rest };
  }
  if (first === 'modo' || first === 'rol' || first === 'mode' || first === 'role') {
    const role = resolveAssistantRole(rest);
    if (!role) {
      const list = Object.keys(ASSISTANT_ROLES).join(', ');
      return { kind: 'error', text: `Rol no reconocido${rest ? `: «${rest}»` : ''}. Elige uno de: ${list}.` };
    }
    return { kind: 'mode', role };
  }
  if (first === 'modelo' || first === 'ruta' || first === 'model' || first === 'route') {
    if (!rest) return { kind: 'error', text: 'Indica una ruta habilitada (ejemplo: /asistente modelo codex/gpt-5.6-sol) o «auto».' };
    if (rest.length > MAX_ASSISTANT_ROUTE) return { kind: 'error', text: `La ruta supera ${MAX_ASSISTANT_ROUTE} caracteres.` };
    const lower = rest.toLowerCase();
    if (lower === 'auto' || lower === 'ninguno' || lower === 'none' || lower === 'reset') {
      return { kind: 'route', route: null };
    }
    return { kind: 'route', route: rest };
  }
  return { kind: 'ask', task: text };
}

/** True si el agente pertenece a un subagente (no a un chat raíz de la persona). */
export function isSubagentAgent(agent) {
  const header = agent?.session?.header;
  if (!header || typeof header !== 'object') return false;
  if (header.origin === 'subagent') return true;
  if (Number.isSafeInteger(header.delegationDepth) && header.delegationDepth > 0) return true;
  return false;
}

function sessionKeyOf(agent) {
  return agent?.session?.header?.id ?? agent?.id ?? null;
}

/**
 * Estado en memoria del asistente por sesión raíz.
 * Se limpia en `agent/disposed` y al desmontar el plugin.
 */
export function createAssistantManager() {
  const states = new Map();

  function get(agent) {
    const key = sessionKeyOf(agent);
    return key ? states.get(key) : undefined;
  }

  function enable(agent, { role, instructions } = {}) {
    const key = sessionKeyOf(agent);
    if (!key) return undefined;
    const prev = states.get(key);
    const next = {
      enabled: true,
      role: role ?? prev?.role ?? 'copiloto',
      route: prev?.route ?? null,
      instructions: instructions !== undefined && instructions !== '' ? instructions : (prev?.instructions ?? ''),
    };
    states.set(key, next);
    return next;
  }

  function disable(agent) {
    const key = sessionKeyOf(agent);
    if (!key) return false;
    const prev = states.get(key);
    if (!prev || !prev.enabled) return false;
    states.delete(key);
    return true;
  }

  function setRole(agent, role) {
    const key = sessionKeyOf(agent);
    if (!key) return undefined;
    const prev = states.get(key);
    const next = {
      enabled: true,
      role,
      route: prev?.route ?? null,
      instructions: prev?.instructions ?? '',
    };
    states.set(key, next);
    return next;
  }

  function setRoute(agent, route) {
    const key = sessionKeyOf(agent);
    if (!key) return undefined;
    const prev = states.get(key);
    const next = {
      enabled: prev?.enabled ?? true,
      role: prev?.role ?? 'copiloto',
      route: route ?? null,
      instructions: prev?.instructions ?? '',
    };
    states.set(key, next);
    return next;
  }

  function dispose(agent) {
    const key = sessionKeyOf(agent);
    if (key) states.delete(key);
  }

  function clear() {
    states.clear();
  }

  return { get, enable, disable, setRole, setRoute, dispose, clear };
}

/**
 * Lee rutas de subagentes habilitadas hoy (solo lectura, sin fallar si el servicio no existe).
 * @param {any} ctx
 * @returns {string[]}
 */
export function readEnabledAssistantRoutes(ctx) {
  const routes = [];
  const seen = new Set();
  const push = (provider, model) => {
    if (typeof provider !== 'string' || !provider || typeof model !== 'string' || !model) return;
    const label = `${provider}/${model}`;
    if (!seen.has(label)) {
      seen.add(label);
      routes.push(label);
    }
  };
  try {
    const pref = readModelSelection(ctx?.get?.('subagentModelSelection'));
    if (pref?.enabled && Array.isArray(pref.allowedModels)) {
      for (const item of pref.allowedModels) push(item?.provider, item?.model);
    }
  } catch { /* servicio opcional */ }
  try {
    const routing = ctx?.get?.('subagentRouting');
    const native = typeof routing?.nativeRoutes === 'function' ? routing.nativeRoutes() : undefined;
    if (Array.isArray(native)) {
      for (const item of native) push(item?.provider, item?.model);
    }
  } catch { /* servicio opcional */ }
  return routes;
}

/**
 * Recordatorio inyectado al inicio del turno (`agent/pre-step`, step 1) cuando el asistente está activo.
 * Devuelve `undefined` si está desactivado o si la sesión es un subagente.
 */
export function assistantReminder(state, { enabledRoutes = [] } = {}) {
  if (!state?.enabled) return undefined;
  const roleDef = ASSISTANT_ROLES[state.role] ?? ASSISTANT_ROLES.copiloto;
  const lines = [
    `Asistente del agente principal activo (rol: ${roleDef.label.toLowerCase()}).`,
    roleDef.guidance,
  ];
  if (state.instructions) lines.push(`Instrucciones de la persona para el asistente: ${state.instructions}`);
  if (state.route) lines.push(`Ruta preferida por la persona para el asistente: ${state.route}.`);
  if (enabledRoutes.length > 0) {
    lines.push(`Rutas de subagente habilitadas ahora: ${enabledRoutes.slice(0, 6).join(', ')}.`);
  } else {
    lines.push('No se detectaron rutas de subagente habilitadas en este momento: no inventes ni sustituyas una ruta sin autorización; si necesitas delegar, indica a la persona que habilite un subagente en el panel Subagentes.');
  }
  lines.push('Reglas: delega solo cuando aporte valor real (contexto amplio, revisión independiente o verificación), espera su resultado con wait_agent antes de concluir e integra sus hallazgos en una respuesta clara.');
  return lines.join('\n');
}

/** Prompt puntual para `/asistente <tarea>`: pide apoyo inmediato al asistente y síntesis al usuario. */
export function buildAssistantTaskPrompt(task, state, { enabledRoutes = [] } = {}) {
  const roleKey = state?.role ?? 'copiloto';
  const roleDef = ASSISTANT_ROLES[roleKey] ?? ASSISTANT_ROLES.copiloto;
  const lines = [
    `La persona pidió ayuda puntual a tu asistente (rol: ${roleDef.label.toLowerCase()}).`,
    `Tarea para el asistente: ${String(task ?? '').trim()}`,
    '',
    'Cómo proceder:',
    '1. Si hay una ruta de subagente habilitada, delega esta tarea al asistente con un encargo autocontenido (objetivo, archivos relevantes, restricciones y formato de salida) y espera su resultado con wait_agent.',
    '2. Si no hay ninguna ruta de subagente habilitada, no sustituyas rutas ni finjas una delegación: indícalo brevemente (se habilitan en el panel Subagentes) y resuelve tú la consulta directamente si es de solo lectura.',
    '3. Verifica los hallazgos clave del asistente antes de responder y entrega a la persona una síntesis directa y accionable.',
    '4. No edites archivos ni cambies el estado de git salvo que la tarea lo pida explícitamente.',
  ];
  if (state?.route) lines.push(`Ruta preferida configurada: ${state.route}.`);
  if (state?.instructions) lines.push(`Nota permanente del asistente: ${state.instructions}`);
  if (enabledRoutes.length > 0) lines.push(`Rutas habilitadas detectadas: ${enabledRoutes.slice(0, 6).join(', ')}.`);
  return lines.join('\n');
}

/** Texto legible del estado actual de `/asistente`. */
export function describeAssistant(state, { enabledRoutes = [] } = {}) {
  const routesLine = enabledRoutes.length > 0
    ? `Rutas habilitadas: ${enabledRoutes.slice(0, 6).join(', ')}${enabledRoutes.length > 6 ? ` (+${enabledRoutes.length - 6})` : ''}.`
    : 'Rutas habilitadas: ninguna detectada (habilita al menos una en el panel Subagentes para que el asistente pueda delegar).';
  if (!state?.enabled) {
    return [
      'Asistente del agente principal: desactivado en esta sesión.',
      routesLine,
      'Actívalo con /asistente on [copiloto|revisor|investigador|verificador] o pide ayuda puntual con /asistente <tarea>.',
    ].join('\n');
  }
  const roleDef = ASSISTANT_ROLES[state.role] ?? ASSISTANT_ROLES.copiloto;
  return [
    `Asistente del agente principal: activo (${roleDef.label.toLowerCase()}: ${roleDef.summary}).`,
    `Ruta preferida: ${state.route ?? 'automática (usa las rutas habilitadas)'}.`,
    ...(state.instructions ? [`Nota: ${state.instructions}`] : []),
    routesLine,
    'Usa /asistente modo <rol>, /asistente modelo <ruta|auto>, /asistente <tarea> o /asistente off.',
  ].join('\n');
}
