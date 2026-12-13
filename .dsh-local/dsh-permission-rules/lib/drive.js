export const DRIVE_WRITE_TOOLS = Object.freeze(['drive_write', 'drive_mkdir', 'drive_copy']);

export function createDriveWriteApproval() {
  const requested = new WeakSet();
  const writing = (exec) => DRIVE_WRITE_TOOLS.includes(exec?.name);
  return {
    markRequested(exec) { if (writing(exec)) requested.add(exec); },
    guard(exec) {
      // El host sólo consulta el guard después de que la aprobación se resuelve como allow.
      if (writing(exec) && !requested.delete(exec)) return 'Google Drive: this call requires user confirmation.';
    },
  };
}
