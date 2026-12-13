// Etiqueta de job que una herramienta montada sobre `pwsh` (hoy `bash`) le pasa para la llamada en curso.
// Va por el objeto `exec` de esa llamada y no por los argumentos: el host valida que los argumentos sean
// JSON sin pérdida, y el modelo no debe poder fijar la etiqueta.
const labels = new WeakMap();

/** Fija la etiqueta para esta llamada (`exec` es el objeto de ejecución que recibe la herramienta). */
export function setJobLabel(exec, label) {
  if (exec && typeof exec === 'object' && typeof label === 'string' && label.trim()) labels.set(exec, label.trim());
}

/** La etiqueta fijada para esta llamada, si la hay. */
export function jobLabelOf(exec) {
  return exec && typeof exec === 'object' ? labels.get(exec) : undefined;
}
