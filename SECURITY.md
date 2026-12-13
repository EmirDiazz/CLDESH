# Seguridad

## Reportar un problema

No abras un issue público con credenciales, tokens, rutas de cuenta ni
capturas de sesiones. Cuando el repositorio esté publicado, usá la pestaña
**Security → Advisories** de GitHub para reportar en privado; si no está
habilitada, abrí un issue **sin datos sensibles** pidiendo un canal privado.

## Modelo de seguridad (resumen)

- **Tu cuenta, tu clave.** El paquete no incluye cuentas, sesiones ni claves
  de nadie. Cada persona conecta sus proveedores con su propio login o su
  propia API key. Nunca compartas suscripciones, tokens del descriptor ni
  archivos de credenciales.
- **El token local de la interfaz** lo publica el propio DSH en tu máquina al
  arrancar (descriptor con caducidad) y `launch-dsh.ps1` lo valida por
  puerto/PID/expiración. No está versionado: si aparece un token en un commit,
  es una fuga: revocalo cerrando la instancia y reportalo.
- **El fence de permisos (`dsh-permission-rules`) no es un sandbox de shell.**
  Bloquea lecturas/escrituras declaradas por herramienta, pero no contiene un
  comando arbitrario ni filtra recorridos amplios o symlinks. El modo normal
  (acceso directo `CLDESH`) trabaja con sandbox `workspace-write` y pide
  aprobación para salir del proyecto.
- **`CLDESH (acceso total)` elimina el sandbox y las aprobaciones**: los
  agentes pueden leer, escribir y ejecutar en todo el equipo. Es opt-in y
  consciente; el instalador lo crea separado del acceso normal a propósito.
- **Descargas verificadas.** Los motores Office (Craft) y Cline CLI se bajan
  de releases/npm con SHA-256 (y firma Authenticode para Craft) fijados en el
  repo; los binarios viven en `.dsh-local/vendor/` (ignorado por git).
