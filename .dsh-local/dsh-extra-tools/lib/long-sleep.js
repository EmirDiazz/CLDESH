// Esperas largas en primer plano. Una `Start-Sleep -Seconds 120` en la shell de primer plano congela el turno
// entero (hasta 10 min con timeout_ms), cuando el host ya avisa al agente al terminar un trabajo en segundo
// plano (dsh-tool-jobs). pwsh y bash las rechazan y dicen qué hacer en su lugar.

/** Desde cuántos segundos una espera explícita en primer plano se rechaza. */
export const LONG_SLEEP_SECONDS = 30;

/**
 * Segundos de la espera explícita más larga del comando: Start-Sleep/sleep (-Seconds, -Milliseconds o el
 * número suelto), `timeout /t N` y [Threading.Thread]::Sleep(ms). Solo valores literales; si no hay, 0.
 */
const UNIT_SECONDS = { s: 1, m: 60, h: 3600, d: 86400 };

/** Quita el contenido de las cadenas entre comillas: «Write-Host "sleep 100"» no espera nada. */
export function stripQuoted(text) {
  return String(text ?? '').replace(/"(?:[^"`\\]|[`\\].)*"|'[^']*'/gsu, '""');
}

export function longestSleepSeconds(command) {
  const text = stripQuoted(command);
  let longest = 0;
  const note = (seconds) => { if (Number.isFinite(seconds) && seconds > longest) longest = seconds; };
  for (const match of text.matchAll(/(?<![\w-])(?:Start-Sleep|sleep)\b([^;|\r\n}&]*)/giu)) {
    const args = match[1];
    const ms = /-m(?:illiseconds)?\b[\s:]*(\d+(?:\.\d+)?)/iu.exec(args);
    const seconds = /-s(?:econds)?\b[\s:]*(\d+(?:\.\d+)?)/iu.exec(args);
    // -Duration 2m / 00:02:00 (pwsh 7.3+) y `sleep 2m` de GNU con sufijo.
    const duration = /-d(?:uration)?\b[\s:]*(\d+(?:\.\d+)?)([smhd])?\b/iu.exec(args);
    const span = /-d(?:uration)?\b[\s:]*(\d+):(\d{1,2}):(\d{1,2})/iu.exec(args);
    const bare = /^\s+(\d+(?:\.\d+)?)([smhd])?(?![\w.])/iu.exec(args);
    if (ms) note(Number(ms[1]) / 1000);
    else if (seconds) note(Number(seconds[1]));
    else if (span) note(Number(span[1]) * 3600 + Number(span[2]) * 60 + Number(span[3]));
    else if (duration) note(Number(duration[1]) * UNIT_SECONDS[(duration[2] ?? 's').toLowerCase()]);
    else if (bare) note(Number(bare[1]) * UNIT_SECONDS[(bare[2] ?? 's').toLowerCase()]);
  }
  for (const match of text.matchAll(/\btimeout(?:\.exe)?\s+\/t\s+(\d+)/giu)) note(Number(match[1]));
  for (const match of text.matchAll(/\[(?:System\.)?Threading\.Thread\]::Sleep\(\s*(\d+)\s*\)/giu)) note(Number(match[1]) / 1000);
  return longest;
}

/** Mensaje para el agente cuando se rechaza una espera larga en primer plano. */
export function longSleepMessage(seconds) {
  return `Rejected: this foreground command waits ${Math.round(seconds)} s, and foreground waits of ${LONG_SLEEP_SECONDS} s or more freeze your whole turn. `
    + 'Start the slow command with run_in_background: true and keep working: you are notified when the job finishes. '
    + 'To wait for a job you already started, use job_output with wait: true. If you only need a pause, run the sleep itself with run_in_background: true.';
}
