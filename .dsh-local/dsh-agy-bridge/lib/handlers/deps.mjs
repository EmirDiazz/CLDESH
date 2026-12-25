// Tipo de las dependencias que server.mjs comparte con cada familia de herramientas. Sin código:
// solo documenta el contrato para que un handler nuevo sepa qué puede pedir.

/**
 * @typedef {object} BridgeDeps
 * @property {ReturnType<import('../dsh-client.mjs').createDshClient>} client
 * @property {NodeJS.ProcessEnv} env
 * @property {{ resolve: Function, read?: (cwd: string) => Promise<string | undefined> }} sessions  afinidad proyecto → chat raíz
 * @property {number} pollMs
 * @property {(message: string) => void} log  diagnóstico a stderr, ya sin secretos
 * @property {() => string[]} secrets  valores exactos que nunca salen del puente
 * @property {(args: object) => string} pickCwd
 * @property {(args: object) => string | undefined} pickConsumer
 * @property {(args: object) => string} requireConsumer
 * @property {(args: object, project: string) => void} rememberProject
 * @property {(args?: object) => object} declaredIdentity
 * @property {(cwd: string) => any} monitor
 * @property {(cwd: string) => any} requireMonitor
 * @property {Map<string, object>} consumerIdentities
 * @property {() => object} initializeClientInfo
 * @property {ReturnType<import('./sessions.mjs').createDelegationRegistry>} delegations
 * @property {ReturnType<import('./commands.mjs').createCommandRunner>} [runCommand]  corre un «/comando»; lo pone server.mjs
 */

export {};
