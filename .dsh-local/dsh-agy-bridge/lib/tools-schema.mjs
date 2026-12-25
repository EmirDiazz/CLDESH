// Esquemas de las herramientas MCP del puente y su validación. Lo que anuncia tools/list es lo
// mismo que se aplica antes de ejecutar: el cliente MCP no lo garantiza.
import { GOAL_ACTIONS, GOAL_MAX_ROUNDS, GOAL_OBJECTIVE_MAX } from './goal-control.mjs';
import { CODEX_ACCOUNT_ACTIONS } from './codex-accounts.mjs';
import { MAX_CONTEXT_HEALTH_TIMEOUT_MS } from './context-health.mjs';
import { DEFAULT_COMMAND_TIMEOUT_S, MAX_COMMAND_TIMEOUT_S } from './slash-commands.mjs';
import { HANDOFF_SECTION_MAX, MAX_HANDOFF_CHARS, MAX_HANDOFF_ENTRY_CHARS } from './context.mjs';

export const DEFAULT_TIMEOUT_S = 600;
export const MAX_TIMEOUT_S = 1800;

// Pistas de enrutado: el agente raíz de DSH elige la herramienta de subagente indicada.
export const AGENT_HINTS = {
  auto: '',
  'claude-code': 'Delega esta tarea con la herramienta subagent_claude_code y devuelve su resultado.',
  'claude-opus': 'Delega esta tarea con la herramienta subagent_claude_opus y devuelve su resultado.',
  'claude-sonnet': 'Delega esta tarea con la herramienta subagent_claude_sonnet y devuelve su resultado.',
  'claude-haiku': 'Delega esta tarea con la herramienta subagent_claude_haiku y devuelve su resultado.',
  codex: 'Delega esta tarea con la herramienta subagent_codex y devuelve su resultado.',
  explore: 'Delega esta tarea con la herramienta subagent_explore (solo lectura) y devuelve su resultado.',
};

const cwdProp = { type: 'string', description: 'Carpeta del proyecto. Por defecto, la carpeta donde corre agy.' };

export const TOOLS = [
  { name: 'dsh_identity', description: 'Declara la identidad visible de TU agente externo para atribuir sus solicitudes. Repite consumer_id estable y exclusivo; cada consumidor queda aislado. clientInfo de initialize sirve solo como declaración de aplicación/cliente. Estos datos no se autentican, no prueban el modelo real ni cambian el modelo destino de DSH.', inputSchema: { type: 'object', properties: { consumer_id: { type: 'string', minLength: 1, maxLength: 256 }, client: { type: 'string', maxLength: 80 }, app: { type: 'string', maxLength: 80 }, agent: { type: 'string', maxLength: 80 }, provider: { type: 'string', maxLength: 80 }, model: { type: 'string', maxLength: 120 } }, required: ['consumer_id'], additionalProperties: false } },
  { name: 'dsh_notifications', description: 'Entrega avisos duraderos y las preguntas/permisos originales del proyecto y sus subsesiones. Atiende primero priorityDelivery: su deliveryId es independiente del lote normal; acusa ambos después de leerlos. requiresStateCheck indica un aviso histórico que debe verificarse frente al estado actual de la sesión. Usa consumer_id estable por agente; conserva deliveryId y acusa recibo con dsh_acknowledge solo después de leer todo el lote. Sin acuse se repite. after pagina sin acusar y hasMore exige continuar. wait_seconds espera avisos nuevos. El acuse no responde formularios.', inputSchema: { type: 'object', properties: { consumer_id: { type: 'string', minLength: 1, maxLength: 256 }, after: { type: 'integer', minimum: 0 }, limit: { type: 'integer', minimum: 1, maximum: 500 }, wait_seconds: { type: 'integer', minimum: 0, maximum: 60 }, cwd: cwdProp }, additionalProperties: false } },
  { name: 'dsh_acknowledge', description: 'Confirma que TU agente recibió y leyó un lote previamente entregado. Usa el mismo consumer_id, delivery_id y cwd. No acusa lotes ajenos ni números de cursor inventados. No responde preguntas, no aprueba permisos y no confirma que una tarea haya terminado.', inputSchema: { type: 'object', properties: { consumer_id: { type: 'string', minLength: 1, maxLength: 256 }, delivery_id: { type: 'string', minLength: 1 }, cwd: cwdProp }, required: ['delivery_id'], additionalProperties: false } },
  { name: 'dsh_delivery_status', description: 'Consulta qué avisos se entregaron y cuáles confirmó recibir un agente concreto. consumer_id debe ser el mismo que usó al leer. Los contadores no prueban que haya contestado ni resuelto las preguntas.', inputSchema: { type: 'object', properties: { consumer_id: { type: 'string', minLength: 1, maxLength: 256 }, cwd: cwdProp }, additionalProperties: false } },
  { name: 'dsh_watcher_status', description: 'Comprueba en modo lectura si el vigía independiente del proyecto sigue vivo y registrando avisos aunque el agente externo se desconecte. El vigía registra; este estado no confirma que TU agente haya recibido o contestado los avisos.', inputSchema: { type: 'object', properties: { cwd: cwdProp }, additionalProperties: false } },
  { name: 'dsh_respond', description: 'Responde el formulario ORIGINAL, sin crear otro chat. Usa session_id y event_id de dsh_notifications. value es {answers:[{id,selected:[etiquetas],custom?}]} o allowed-once/rejected para un permiso. Solo responde decisiones dentro de tu autorización; las personales se consultan a la persona. submitted no prueba quién ganó una carrera con la interfaz.', inputSchema: { type: 'object', properties: { session_id: { type: 'string' }, event_id: { type: 'string' }, value: { anyOf: [{ type: 'object' }, { type: 'string', enum: ['allowed-once', 'rejected'] }] }, cwd: cwdProp }, required: ['session_id', 'event_id', 'value'], additionalProperties: false } },
  { name: 'dsh_session_send', description: 'Envía un mensaje o corrección a la MISMA sesión existente. queue espera al cierre del turno; steer solicita inyectarlo durante el turno y no garantiza detener una acción ya iniciada. Si el mensaje empieza con «/comando» se ejecuta como en el chat (igual que dsh_command); para enviarlo como texto, escribe algo antes de la barra. Para formularios usa dsh_respond; para detener usa dsh_cancel.', inputSchema: { type: 'object', properties: { session_id: { type: 'string' }, message: { type: 'string' }, mode: { type: 'string', enum: ['queue', 'steer'] }, request_id: { type: 'string', description: 'Id opcional que se conserva literalmente.' }, consumer_id: { type: 'string', minLength: 1, maxLength: 256 }, agent_client: { type: 'string', maxLength: 80 }, agent_app: { type: 'string', maxLength: 80 }, agent_name: { type: 'string', maxLength: 80 }, agent_provider: { type: 'string', maxLength: 80 }, agent_model: { type: 'string', maxLength: 120 } }, required: ['session_id', 'message'], additionalProperties: false } },
  { name: 'dsh_cancel', description: 'Solicita cancelar el turno de la sesión y comprueba si DSH confirmó la detención. No deshace acciones ya ejecutadas ni garantiza parar procesos externos.', inputSchema: { type: 'object', properties: { session_id: { type: 'string' } }, required: ['session_id'], additionalProperties: false } },
  { name: 'dsh_model', description: 'Consulta el catálogo, selecciona y verifica un modelo exacto antes de delegar, o revisa el modelo REAL registrado en la sesión y sus hijos. catalog no necesita nada más; select necesita session_id, model y reasoning_effort (provider opcional); inspect necesita session_id. No hace fallback ni trata auto como modelo comprobado.', inputSchema: { type: 'object', properties: { session_id: { type: 'string' }, action: { type: 'string', enum: ['catalog', 'select', 'inspect'] }, provider: { type: 'string' }, model: { type: 'string' }, reasoning_effort: { type: 'string' } }, required: ['action'], additionalProperties: false } },
  {
    name: 'dsh_context_read',
    description: 'Lee el contexto compartido con DSH para este proyecto (.agents/dsh-handoff.md): qué se hizo, decisiones y pendientes. Léelo al empezar para no repetir trabajo.',
    inputSchema: { type: 'object', properties: {
      cwd: cwdProp,
      section: { type: 'string', minLength: 1, maxLength: HANDOFF_SECTION_MAX, description: 'Lee solo esa sección (título de un «## …»), por ejemplo «Pendientes».' },
      max_chars: { type: 'integer', minimum: 200, maximum: MAX_HANDOFF_CHARS, description: 'Tope de caracteres devueltos; se conserva lo más reciente.' },
    }, additionalProperties: false },
  },
  {
    name: 'dsh_context_write',
    description: 'Guarda el contexto compartido con DSH. Usa mode "append" para añadir un resumen breve de lo que hiciste (por defecto), "replace" para reescribirlo o "section" con section para reemplazar solo esa sección (p. ej. «Pendientes» o «Decisiones») sin tocar el resto.',
    inputSchema: {
      type: 'object',
      properties: {
        content: { type: 'string', minLength: 1, maxLength: MAX_HANDOFF_ENTRY_CHARS, description: 'Markdown breve: hechos, decisiones, archivos tocados, pendientes.' },
        mode: { type: 'string', enum: ['append', 'replace', 'section'] },
        section: { type: 'string', minLength: 1, maxLength: HANDOFF_SECTION_MAX, description: 'Solo con mode "section": título de la sección, sin «##».' },
        cwd: cwdProp,
      },
      required: ['content'],
      additionalProperties: false,
    },
  },
  {
    name: 'dsh_delegate',
    description: 'Encarga una tarea a DSH y espera el resultado. Por defecto reutiliza el chat raíz fijado para este proyecto; usa session_id para elegir otro chat raíz, o new_session:true para crear y fijar uno nuevo. Devuelve los identificadores para localizarla. La tarea debe ser autocontenida: DSH no ve esta conversación. Modelo: sin provider/model usa el último verificado en ese chat o, si no hay, river/deepseek-ai/DeepSeek-V4.1-Flash-1017; sin reasoning_effort usa max. La respuesta se corta en 20 000 caracteres (el resto, con dsh_session_read).',
    inputSchema: {
      type: 'object',
      properties: {
        task: { type: 'string', description: 'Instrucciones completas: qué hacer, archivos, criterio de terminado.' },
        session_id: { type: 'string', minLength: 1, description: 'Chat existente del mismo proyecto. La tarea se encola allí; un id inválido no crea otro chat.' },
        request_id: { type: 'string', description: 'Id de correlación opcional. Si lo proporcionas, se conserva literalmente y no se reescribe.' },
        consumer_id: { type: 'string', minLength: 1, maxLength: 256, description: 'Consumidor que registró esta identidad con dsh_identity.' },
        agent_client: { type: 'string', maxLength: 80, description: 'Cliente declarado del agente externo.' },
        agent_app: { type: 'string', maxLength: 80, description: 'Aplicación anfitriona declarada.' },
        agent_name: { type: 'string', maxLength: 80, description: 'Nombre declarado del agente externo.' },
        agent_provider: { type: 'string', maxLength: 80, description: 'Proveedor externo declarado; no es el proveedor destino de DSH.' },
        agent_model: { type: 'string', maxLength: 120, description: 'Modelo externo declarado; no es el modelo destino de DSH.' },
        new_session: { type: 'boolean', description: 'Crea y fija un chat raíz nuevo para este proyecto, reemplazando su afinidad actual.' },
        agent_preset: { type: 'string', enum: ['bridge-flash-only'], description: 'Opt-in: restringe turnos y descendientes nativos a Flash 1017 Max. Un chat existente con otro preset se rechaza sin migrarlo ni abrir otra raíz. Shell y MCP externos quedan fuera de este control.' },
        agent: { type: 'string', enum: Object.keys(AGENT_HINTS), description: 'Qué subagente de DSH usar; "auto" deja decidir a DSH.' },
        timeout_seconds: { type: 'integer', minimum: 30, maximum: MAX_TIMEOUT_S, description: `Espera máxima (por defecto ${DEFAULT_TIMEOUT_S}).` },
        cwd: cwdProp,
        provider: { type: 'string', description: 'Proveedor exacto verificado contra el catálogo.' },
        model: { type: 'string', description: 'Id o nombre exacto del catálogo (dsh_model action catalog los lista).' },
        reasoning_effort: { type: 'string', description: 'Nivel que ofrece ese modelo; sin él, max.' },
      },
      required: ['task'],
      additionalProperties: false,
    },
  },
  {
    name: 'dsh_sessions',
    description: 'Lista las sesiones recientes de DSH (id, carpeta, si está trabajando).',
    inputSchema: {
      type: 'object',
      properties: { limit: { type: 'integer', minimum: 1, maximum: 50 }, cwd: { type: 'string', description: 'Filtra por carpeta.' } },
      additionalProperties: false,
    },
  },
  {
    name: 'dsh_session_read',
    description: 'Lee los últimos mensajes de una sesión de DSH (por ejemplo, para seguir una delegación que superó la espera).',
    inputSchema: {
      type: 'object',
      properties: { session_id: { type: 'string' }, max_messages: { type: 'integer', minimum: 1, maximum: 50 } },
      required: ['session_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'dsh_context_health',
    description: 'Consulta en modo lectura la presión nativa del contexto y el estado de compactación de una sesión exacta. No estima contexto con el uso acumulado de tokens ni compacta el historial; informa desconocido cuando faltan proyecciones o cobertura.',
    inputSchema: {
      type: 'object',
      properties: {
        session_id: { type: 'string', minLength: 1, description: 'Id exacto de la sesión raíz o hija.' },
        timeout_ms: { type: 'integer', minimum: 1, maximum: MAX_CONTEXT_HEALTH_TIMEOUT_MS },
      },
      required: ['session_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'dsh_connection_status',
    description: 'Consulta en modo lectura las sesiones raíz e hijas, la afinidad guardada, la salud del vigía y los acuses agregados de avisos del proyecto. No inicia el vigía, entrega avisos ni acusa recibo.',
    inputSchema: {
      type: 'object',
      properties: {
        timeout_ms: { type: 'integer', minimum: 1, maximum: 30_000 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'dsh_goal',
    description: 'Maneja el /goal de una sesión de DSH: con un objetivo, el agente de esa sesión sigue trabajando en rondas hasta marcarlo cumplido. status lo muestra sin tocar nada; set lo crea o reemplaza el objetivo actual sin borrar el historial; pause, resume, rounds (límite de rondas) y complete (marcarlo cumplido a mano). Fija objetivos solo dentro de tu autorización. DSH lo registra como comando de la persona.',
    inputSchema: {
      type: 'object',
      properties: {
        session_id: { type: 'string', minLength: 1, description: 'Chat raíz de DSH (de dsh_delegate o dsh_sessions).' },
        action: { type: 'string', enum: GOAL_ACTIONS },
        objective: { type: 'string', maxLength: GOAL_OBJECTIVE_MAX, description: 'Solo con set: el objetivo completo y su criterio de terminado.' },
        rounds: { type: 'integer', minimum: 1, maximum: GOAL_MAX_ROUNDS, description: 'Solo con rounds: límite total de rondas.' },
      },
      required: ['session_id', 'action'],
      additionalProperties: false,
    },
  },
  {
    name: 'dsh_commands',
    description: 'Lista los comandos «/» que acepta un chat raíz de DSH, con sus argumentos, y sus skills. Marca los que necesitan autorización de la persona y los que solo existen en la interfaz. No ejecuta nada.',
    inputSchema: {
      type: 'object',
      properties: { session_id: { type: 'string', minLength: 1, description: 'Chat raíz; sin él, el fijado para el proyecto.' } },
      additionalProperties: false,
    },
  },
  {
    name: 'dsh_command',
    description: 'Ejecuta un comando «/» en un chat raíz de DSH como si se escribiera en el chat (/compact, /goal, /loop, /review, /status, /diff…) y devuelve su resultado. Una skill se envía como mensaje y devuelve requestId. status running o needs_attention: el comando sigue en curso; repite la misma llamada para recibir su resultado, no se ejecuta dos veces. DSH lo registra como comando de la persona.',
    inputSchema: {
      type: 'object',
      properties: {
        command: { type: 'string', minLength: 1, maxLength: 100_000, description: 'La línea completa, por ejemplo «/goal pause» o «/review src/».' },
        session_id: { type: 'string', minLength: 1, description: 'Chat raíz; sin él, el fijado para el proyecto.' },
        person_authorized: { type: 'boolean', description: 'true solo si la persona pidió o autorizó expresamente ESTE comando. Lo exigen los que amplían permisos, revierten archivos, archivan, reinician o envían datos fuera.' },
        timeout_seconds: { type: 'integer', minimum: 1, maximum: MAX_COMMAND_TIMEOUT_S, description: `Espera máxima de esta llamada (por defecto ${DEFAULT_COMMAND_TIMEOUT_S}).` },
      },
      required: ['command'],
      additionalProperties: false,
    },
  },
  {
    name: 'dsh_project_sessions',
    description: 'Lista en modo lectura las sesiones de DSH de ESTE proyecto con su estado: raíz o hija, trabajando o no, cuál es la raíz fijada (afinidad) y cuáles abrió esta conexión con dsh_delegate. Más compacta que dsh_connection_status; no inicia el vigía ni acusa avisos.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'integer', minimum: 1, maximum: 100, description: 'Máximo de filas (por defecto 20). La raíz fijada siempre aparece.' },
        running_only: { type: 'boolean', description: 'Solo las que están trabajando.' },
        cwd: cwdProp,
      },
      additionalProperties: false,
    },
  },
  {
    name: 'dsh_delegation_result',
    description: 'Lee el resultado de una delegación por su request_id (el que devolvió dsh_delegate), sin reenviar la tarea ni esperar: status completed/error si el turno cerró, running si sigue, o not-found. Úsalo después de una espera agotada en vez de repetir la tarea.',
    inputSchema: {
      type: 'object',
      properties: {
        request_id: { type: 'string', minLength: 1, maxLength: 512 },
        session_id: { type: 'string', minLength: 1, description: 'Opcional si la delegación la hizo esta conexión.' },
        cwd: cwdProp,
      },
      required: ['request_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'dsh_delegation_cancel',
    description: 'Cancela una delegación PROPIA (hecha con dsh_delegate por este mismo consumer_id en esta conexión) solo si su turno sigue en curso y es el último de la sesión; si otro mensaje ya tomó el turno, se niega para no cortar trabajo ajeno. Comprueba si DSH confirmó la detención. No deshace acciones ya ejecutadas.',
    inputSchema: {
      type: 'object',
      properties: {
        request_id: { type: 'string', minLength: 1, maxLength: 512 },
        cwd: cwdProp,
      },
      required: ['request_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'dsh_subagent_routes',
    description: 'Consulta el catálogo de subagentes del perfil CLDESH. Las rutas incluyen proveedor, modelo, tipo y estado de selección. No habilita rutas ni comprueba credenciales o cuota.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'dsh_codex_accounts',
    description: 'Consulta cuotas y alterna entre cuentas de suscripción ChatGPT/Codex ya guardadas en CLDESH (dsh-codex-subscription). Nunca borra cuentas, nunca cierra sesión y enmascara correos. status lista cuentas y cuotas; select cambia a account_id; rotate elige otra cuenta con mayor cuota disponible. Cambiar de cuenta es global en CLDESH y se bloquea si hay sesiones trabajando salvo allow_while_running:true.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: CODEX_ACCOUNT_ACTIONS },
        account_id: { type: 'string', minLength: 1, description: 'Solo con select: id exacto de la cuenta (de action "status").' },
        force_refresh: { type: 'boolean', description: 'Fuerza lectura fresca de cuota (status: false por defecto; rotate: true por defecto).' },
        min_remaining_percent: { type: 'integer', minimum: 1, maximum: 100, description: 'Solo con rotate: cuota mínima restante exigida a la cuenta destino (por defecto 5).' },
        only_if_below_percent: { type: 'integer', minimum: 1, maximum: 100, description: 'Solo con rotate: rota únicamente si la cuenta activa bajó de este porcentaje.' },
        allow_while_running: { type: 'boolean', description: 'Permite cambiar la cuenta global aunque haya sesiones trabajando (false por defecto).' },
      },
      required: ['action'],
      additionalProperties: false,
    },
  },
];

/** Ids de sesión, evento y lote: sin espacios ni caracteres de control (un id así nunca es real). */
export const ID_PATTERN = '^[^\\s\\u0000-\\u001f\\u007f]+$';
/** Tope del texto de una tarea o mensaje: más que esto no es una instrucción, es un volcado. */
export const MAX_TASK_CHARS = 100_000;
const ID_FIELDS = new Set(['session_id', 'event_id', 'delivery_id', 'account_id']);
const TEXT_FIELDS = new Set(['task', 'message']);

// A host may share one MCP process between conversations. Identity must be
// explicit on each request; the last agent to poll must not become its owner.
for (const tool of TOOLS) {
  tool.inputSchema.properties.consumer_id ??= { type: 'string', minLength: 1, maxLength: 256, description: 'Identidad estable y exclusiva de este agente; repítela en cada llamada.' };
  tool.inputSchema.properties.cwd ??= cwdProp;
  if (['dsh_notifications', 'dsh_acknowledge', 'dsh_delivery_status', 'dsh_delegation_cancel'].includes(tool.name)) tool.inputSchema.required = [...new Set([...(tool.inputSchema.required ?? []), 'consumer_id'])];
  for (const [key, spec] of Object.entries(tool.inputSchema.properties)) {
    if (ID_FIELDS.has(key) && spec.type === 'string') { spec.pattern ??= ID_PATTERN; spec.maxLength ??= 256; }
    if (TEXT_FIELDS.has(key) && spec.type === 'string') spec.maxLength ??= MAX_TASK_CHARS;
  }
}

// The agent reads these messages: JSON Schema type names in Spanish, not `integer`/`string`.
const TYPE_NAMES = Object.freeze({ integer: 'un número entero', number: 'un número', string: 'texto', boolean: 'true o false', array: 'una lista', object: 'un objeto' });

/** El JSON Schema que anuncia cada herramienta, aplicado antes de ejecutarla: el cliente MCP no lo garantiza. */
export function argumentProblem(schema, args) {
  if (!schema || schema.type !== 'object') return undefined;
  const props = schema.properties ?? {};
  for (const key of schema.required ?? []) if (args[key] === undefined) return `falta ${key}`;
  for (const [key, value] of Object.entries(args)) {
    const spec = props[key];
    if (!spec) {
      if (schema.additionalProperties === false) return `${key} no es un parámetro de esta herramienta (acepta: ${Object.keys(props).join(', ')})`;
      continue;
    }
    if (value === undefined) continue;
    const problem = valueProblem(key, spec, value);
    if (problem) return problem;
  }
  return undefined;
}

const patternCache = new Map();
const patternOf = (source) => {
  if (!patternCache.has(source)) patternCache.set(source, new RegExp(source, 'u'));
  return patternCache.get(source);
};

/** Un valor contra una propiedad del esquema; `anyOf` acepta la primera rama que encaje. */
function valueProblem(key, spec, value) {
  if (Array.isArray(spec.anyOf)) {
    const problems = spec.anyOf.map((branch) => valueProblem(key, branch, value));
    if (problems.some((problem) => problem === undefined)) return undefined;
    const kinds = [...new Set(spec.anyOf.map((branch) => branch.enum ? branch.enum.join(' o ') : TYPE_NAMES[branch.type] ?? branch.type))];
    return `${key} debe ser ${kinds.join(' o ')}`;
  }
  const kind = spec.type;
  // Un entero fuera del rango seguro pierde precisión en JSON: no es el número que se mandó.
  const okType = kind === 'integer' ? Number.isSafeInteger(value)
    : kind === 'number' ? typeof value === 'number' && Number.isFinite(value)
    : kind === 'array' ? Array.isArray(value)
    : kind === 'object' ? value !== null && typeof value === 'object' && !Array.isArray(value)
    : kind === undefined ? true : typeof value === kind;
  if (!okType) return `${key} debe ser ${TYPE_NAMES[kind] ?? kind}`;
  if (spec.enum && !spec.enum.includes(value)) return `${key} debe ser uno de: ${spec.enum.join(', ')}`;
  if (typeof value === 'number' && spec.minimum !== undefined && value < spec.minimum) return `${key} debe ser al menos ${spec.minimum}`;
  if (typeof value === 'number' && spec.maximum !== undefined && value > spec.maximum) return `${key} debe ser como mucho ${spec.maximum}`;
  if (typeof value === 'string' && spec.minLength !== undefined && value.length < spec.minLength) return spec.minLength === 1 ? `${key} no puede estar vacío` : `${key} necesita al menos ${spec.minLength} caracteres`;
  if (typeof value === 'string' && spec.maxLength !== undefined && value.length > spec.maxLength) return `${key} pasa de ${spec.maxLength} caracteres`;
  if (typeof value === 'string' && spec.pattern && !patternOf(spec.pattern).test(value)) return `${key} no puede tener espacios ni caracteres de control`;
  return undefined;
}

/** Sufijo con la acción sugerida para un argumento rechazado. */
export const ARGUMENT_HINT = 'Revisa los parámetros de la herramienta en tools/list y vuelve a llamarla; no se ejecutó nada.';

export const RESULT_MAX_CHARS = 20000;
export function clipResult(text) {
  return text.length <= RESULT_MAX_CHARS ? text : `${text.slice(0, RESULT_MAX_CHARS)}\n\n[respuesta cortada: ${text.length - RESULT_MAX_CHARS} caracteres más; léela entera con dsh_session_read]`;
}
