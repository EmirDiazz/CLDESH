/**
 * The host's bundled React singleton is supplied by the client module table.
 * Keep only the runtime surface this file actually calls; the host does not
 * ship @types/react in its production dependency tree.
 * @typedef {{
 *   createElement: (type: unknown, props?: Record<string, unknown> | null, ...children: unknown[]) => unknown,
 *   Fragment: unknown,
 *   useEffect: (effect: () => void | (() => void), dependencies?: readonly unknown[]) => void,
 *   useRef: <T>(initialValue: T) => { current: T },
 *   useState: <T>(initialValue: T | (() => T)) => [T, (value: T | ((previous: T) => T)) => void],
 *   useSyncExternalStore: <T>(subscribe: (onStoreChange: () => void) => () => void, getSnapshot: () => T, getServerSnapshot?: () => T) => T
 * }} ReactRuntime
 */

// `var`, no `const`: el host sirve los bundles como scripts clásicos y vuelve a cargar este cuando cambia;
// una segunda declaración léxica daba «Identifier 'dshWindow' has already been declared» y el módulo nuevo
// no llegaba a ejecutarse. `var` admite la redeclaración.
/** @type {import('@deepseek-ai/dsh-client-modules/client').DshWindow} */
var dshWindow = /** @type {import('@deepseek-ai/dsh-client-modules/client').DshWindow} */ (window);

dshWindow.__ModuleLoader__.load({
  id: "dsh-subagent-routing",
  factory: (require) => {
    const React = /** @type {ReactRuntime} */ (require("react"));
    const h = React.createElement;

    // Marcas inline: client-modules no escanea paquetes nuevos en marcha y require rompería todo.
    // Generadas por scripts/build-marks.cjs; no editar a mano.
    const MARKS = {"anthropic":{"accent":"#D97757","source":"simple-icons","paths":["M17.3041 3.541h-3.6718l6.696 16.918H24Zm-10.6082 0L0 20.459h3.7442l1.3693-3.5527h7.0052l1.3693 3.5528h3.7442L10.5363 3.5409Zm-.3712 10.2232 2.2914-5.9456 2.2914 5.9456Z"]},"claude":{"accent":"#D97757","source":"simple-icons","paths":["m4.7144 15.9555 4.7174-2.6471.079-.2307-.079-.1275h-.2307l-.7893-.0486-2.6956-.0729-2.3375-.0971-2.2646-.1214-.5707-.1215-.5343-.7042.0546-.3522.4797-.3218.686.0608 1.5179.1032 2.2767.1578 1.6514.0972 2.4468.255h.3886l.0546-.1579-.1336-.0971-.1032-.0972L6.973 9.8356l-2.55-1.6879-1.3356-.9714-.7225-.4918-.3643-.4614-.1578-1.0078.6557-.7225.8803.0607.2246.0607.8925.686 1.9064 1.4754 2.4893 1.8336.3643.3035.1457-.1032.0182-.0728-.164-.2733-1.3539-2.4467-1.445-2.4893-.6435-1.032-.17-.6194c-.0607-.255-.1032-.4674-.1032-.7285L6.287.1335 6.6997 0l.9957.1336.419.3642.6192 1.4147 1.0018 2.2282 1.5543 3.0296.4553.8985.2429.8318.091.255h.1579v-.1457l.1275-1.706.2368-2.0947.2307-2.6957.0789-.7589.3764-.9107.7468-.4918.5828.2793.4797.686-.0668.4433-.2853 1.8517-.5586 2.9021-.3643 1.9429h.2125l.2429-.2429.9835-1.3053 1.6514-2.0643.7286-.8196.85-.9046.5464-.4311h1.0321l.759 1.1293-.34 1.1657-1.0625 1.3478-.8804 1.1414-1.2628 1.7-.7893 1.36.0729.1093.1882-.0183 2.8535-.607 1.5421-.2794 1.8396-.3157.8318.3886.091.3946-.3278.8075-1.967.4857-2.3072.4614-3.4364.8136-.0425.0304.0486.0607 1.5482.1457.6618.0364h1.621l3.0175.2247.7892.522.4736.6376-.079.4857-1.2142.6193-1.6393-.3886-3.825-.9107-1.3113-.3279h-.1822v.1093l1.0929 1.0686 2.0035 1.8092 2.5075 2.3314.1275.5768-.3218.4554-.34-.0486-2.2039-1.6575-.85-.7468-1.9246-1.621h-.1275v.17l.4432.6496 2.3436 3.5214.1214 1.0807-.17.3521-.6071.2125-.6679-.1214-1.3721-1.9246L14.38 17.959l-1.1414-1.9428-.1397.079-.674 7.2552-.3156.3703-.7286.2793-.6071-.4614-.3218-.7468.3218-1.4753.3886-1.9246.3157-1.53.2853-1.9004.17-.6314-.0121-.0425-.1397.0182-1.4328 1.9672-2.1796 2.9446-1.7243 1.8456-.4128.164-.7164-.3704.0667-.6618.4008-.5889 2.386-3.0357 1.4389-1.882.929-1.0868-.0062-.1579h-.0546l-6.3385 4.1164-1.1293.1457-.4857-.4554.0608-.7467.2307-.2429 1.9064-1.3114Z"]},"openai":{"accent":"#0A0A0A","source":"simple-icons-cdn","paths":["M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z"]},"google":{"accent":"#4285F4","source":"simple-icons","paths":["M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.827 0-8.6-3.893-8.6-8.72s3.773-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .307 5.387.307 12s5.56 12 12.173 12c3.573 0 6.267-1.173 8.373-3.36 2.16-2.16 2.84-5.213 2.84-7.667 0-.76-.053-1.467-.173-2.053H12.48z"]},"gemini":{"accent":"#8E75B2","source":"simple-icons","paths":["M11.04 19.32Q12 21.51 12 24q0-2.49.93-4.68.96-2.19 2.58-3.81t3.81-2.55Q21.51 12 24 12q-2.49 0-4.68-.93a12.3 12.3 0 0 1-3.81-2.58 12.3 12.3 0 0 1-2.58-3.81Q12 2.49 12 0q0 2.49-.96 4.68-.93 2.19-2.55 3.81a12.3 12.3 0 0 1-3.81 2.58Q2.49 12 0 12q2.49 0 4.68.96 2.19.93 3.81 2.55t2.55 3.81"]},"deepseek":{"accent":"#4D6BFE","source":"simple-icons","paths":["M23.748 4.651c-.254-.124-.364.113-.512.233-.051.04-.094.09-.137.137-.372.397-.806.657-1.373.626-.829-.046-1.537.214-2.163.848-.133-.782-.575-1.248-1.247-1.548-.352-.155-.708-.311-.955-.65-.172-.24-.219-.509-.305-.774-.055-.16-.11-.323-.293-.35-.2-.031-.278.136-.356.276-.313.572-.434 1.202-.422 1.84.027 1.436.633 2.58 1.838 3.393.137.094.172.187.129.323-.082.28-.18.553-.266.833-.055.179-.137.218-.328.14a5.5 5.5 0 0 1-1.737-1.179c-.857-.828-1.631-1.743-2.597-2.46a12 12 0 0 0-.689-.47c-.985-.957.13-1.743.387-1.836.27-.098.094-.433-.778-.428-.872.003-1.67.295-2.687.685a3 3 0 0 1-.465.136 9.6 9.6 0 0 0-2.883-.101c-1.885.21-3.39 1.1-4.497 2.622C.082 8.776-.231 10.854.152 13.02c.403 2.284 1.568 4.175 3.36 5.653 1.857 1.533 3.997 2.284 6.438 2.14 1.482-.085 3.132-.284 4.994-1.86.47.234.962.328 1.78.398.629.058 1.235-.031 1.705-.129.735-.155.684-.836.418-.961-2.155-1.004-1.682-.595-2.112-.926 1.095-1.295 2.768-3.598 3.284-6.733.05-.346.115-.834.108-1.114-.004-.171.035-.238.23-.257a4.2 4.2 0 0 0 1.545-.475c1.397-.763 1.96-2.016 2.093-3.517.02-.23-.004-.467-.247-.588M11.58 18.168c-2.088-1.642-3.101-2.183-3.52-2.16-.39.024-.32.472-.234.763.09.288.207.487.371.74.114.167.192.416-.113.603-.673.416-1.842-.14-1.897-.168-1.361-.801-2.5-1.86-3.301-3.306-.775-1.393-1.225-2.888-1.299-4.482-.02-.385.094-.522.477-.592a4.7 4.7 0 0 1 1.53-.038c2.131.311 3.946 1.264 5.467 2.774.868.86 1.525 1.887 2.202 2.89.72 1.066 1.494 2.082 2.48 2.915.348.291.626.513.892.677-.802.09-2.14.109-3.055-.615zm1.001-6.44a.306.306 0 0 1 .415-.287.3.3 0 0 1 .113.074.3.3 0 0 1 .086.214c0 .17-.136.307-.308.307a.303.303 0 0 1-.306-.307m3.11 1.596c-.2.081-.4.151-.591.16a1.25 1.25 0 0 1-.798-.254c-.274-.23-.47-.358-.551-.758a1.7 1.7 0 0 1 .015-.588c.07-.327-.007-.537-.238-.727-.188-.156-.426-.199-.689-.199a.6.6 0 0 1-.254-.078.253.253 0 0 1-.114-.358 1 1 0 0 1 .192-.21c.356-.202.767-.136 1.146.016.352.144.618.408 1.001.782.392.451.462.576.685.915.176.264.336.536.446.848.066.194-.02.353-.25.45"]},"openrouter":{"accent":"#6467F2","source":"simple-icons","paths":["M16.778 1.844v1.919q-.569-.026-1.138-.032-.708-.008-1.415.037c-1.93.126-4.023.728-6.149 2.237-2.911 2.066-2.731 1.95-4.14 2.75-.396.223-1.342.574-2.185.798-.841.225-1.753.333-1.751.333v4.229s.768.108 1.61.333c.842.224 1.789.575 2.185.799 1.41.798 1.228.683 4.14 2.75 2.126 1.509 4.22 2.11 6.148 2.236.88.058 1.716.041 2.555.005v1.918l7.222-4.168-7.222-4.17v2.176c-.86.038-1.611.065-2.278.021-1.364-.09-2.417-.357-3.979-1.465-2.244-1.593-2.866-2.027-3.68-2.508.889-.518 1.449-.906 3.822-2.59 1.56-1.109 2.614-1.377 3.978-1.466.667-.044 1.418-.017 2.278.02v2.176L24 6.014Z"]},"mistral":{"accent":"#FA520F","source":"simple-icons","paths":["M17.143 3.429v3.428h-3.429v3.429h-3.428V6.857H6.857V3.43H3.43v13.714H0v3.428h10.286v-3.428H6.857v-3.429h3.429v3.429h3.429v-3.429h3.428v3.429h-3.428v3.428H24v-3.428h-3.43V3.429z"]},"x":{"accent":"#0A0A0A","source":"simple-icons","paths":["M14.234 10.162 22.977 0h-2.072l-7.591 8.824L7.251 0H.258l9.168 13.343L.258 24H2.33l8.016-9.318L16.749 24h6.993zm-2.837 3.299-.929-1.329L3.076 1.56h3.182l5.965 8.532.929 1.329 7.754 11.09h-3.182z"]},"groq":{"accent":"#F55036","source":"lobehub","paths":["M12.036 2c-3.853-.035-7 3-7.036 6.781-.035 3.782 3.055 6.872 6.908 6.907h2.42v-2.566h-2.292c-2.407.028-4.38-1.866-4.408-4.23-.029-2.362 1.901-4.298 4.308-4.326h.1c2.407 0 4.358 1.915 4.365 4.278v6.305c0 2.342-1.944 4.25-4.323 4.279a4.375 4.375 0 01-3.033-1.252l-1.851 1.818A7 7 0 0012.029 22h.092c3.803-.056 6.858-3.083 6.879-6.816v-6.5C18.907 4.963 15.817 2 12.036 2z"]},"huggingface":{"accent":"#FFD21E","source":"simple-icons","paths":["M12.025 1.13c-5.77 0-10.449 4.647-10.449 10.378 0 1.112.178 2.181.503 3.185.064-.222.203-.444.416-.577a.96.96 0 0 1 .524-.15c.293 0 .584.124.84.284.278.173.48.408.71.694.226.282.458.611.684.951v-.014c.017-.324.106-.622.264-.874s.403-.487.762-.543c.3-.047.596.06.787.203s.31.313.4.467c.15.257.212.468.233.542.01.026.653 1.552 1.657 2.54.616.605 1.01 1.223 1.082 1.912.055.537-.096 1.059-.38 1.572.637.121 1.294.187 1.967.187.657 0 1.298-.063 1.921-.178-.287-.517-.44-1.041-.384-1.581.07-.69.465-1.307 1.081-1.913 1.004-.987 1.647-2.513 1.657-2.539.021-.074.083-.285.233-.542.09-.154.208-.323.4-.467a1.08 1.08 0 0 1 .787-.203c.359.056.604.29.762.543s.247.55.265.874v.015c.225-.34.457-.67.683-.952.23-.286.432-.52.71-.694.257-.16.547-.284.84-.285a.97.97 0 0 1 .524.151c.228.143.373.388.43.625l.006.04a10.3 10.3 0 0 0 .534-3.273c0-5.731-4.678-10.378-10.449-10.378M8.327 6.583a1.5 1.5 0 0 1 .713.174 1.487 1.487 0 0 1 .617 2.013c-.183.343-.762-.214-1.102-.094-.38.134-.532.914-.917.71a1.487 1.487 0 0 1 .69-2.803m7.486 0a1.487 1.487 0 0 1 .689 2.803c-.385.204-.536-.576-.916-.71-.34-.12-.92.437-1.103.094a1.487 1.487 0 0 1 .617-2.013 1.5 1.5 0 0 1 .713-.174m-10.68 1.55a.96.96 0 1 1 0 1.921.96.96 0 0 1 0-1.92m13.838 0a.96.96 0 1 1 0 1.92.96.96 0 0 1 0-1.92M8.489 11.458c.588.01 1.965 1.157 3.572 1.164 1.607-.007 2.984-1.155 3.572-1.164.196-.003.305.12.305.454 0 .886-.424 2.328-1.563 3.202-.22-.756-1.396-1.366-1.63-1.32q-.011.001-.02.006l-.044.026-.01.008-.03.024q-.018.017-.035.036l-.032.04a1 1 0 0 0-.058.09l-.014.025q-.049.088-.11.19a1 1 0 0 1-.083.116 1.2 1.2 0 0 1-.173.18q-.035.029-.075.058a1.3 1.3 0 0 1-.251-.243 1 1 0 0 1-.076-.107c-.124-.193-.177-.363-.337-.444-.034-.016-.104-.008-.2.022q-.094.03-.216.087-.06.028-.125.063l-.13.074q-.067.04-.136.086a3 3 0 0 0-.135.096 3 3 0 0 0-.26.219 2 2 0 0 0-.12.121 2 2 0 0 0-.106.128l-.002.002a2 2 0 0 0-.09.132l-.001.001a1.2 1.2 0 0 0-.105.212q-.013.036-.024.073c-1.139-.875-1.563-2.317-1.563-3.203 0-.334.109-.457.305-.454m.836 10.354c.824-1.19.766-2.082-.365-3.194-1.13-1.112-1.789-2.738-1.789-2.738s-.246-.945-.806-.858-.97 1.499.202 2.362c1.173.864-.233 1.45-.685.64-.45-.812-1.683-2.896-2.322-3.295s-1.089-.175-.938.647 2.822 2.813 2.562 3.244-1.176-.506-1.176-.506-2.866-2.567-3.49-1.898.473 1.23 2.037 2.16c1.564.932 1.686 1.178 1.464 1.53s-3.675-2.511-4-1.297c-.323 1.214 3.524 1.567 3.287 2.405-.238.839-2.71-1.587-3.216-.642-.506.946 3.49 2.056 3.522 2.064 1.29.33 4.568 1.028 5.713-.624m5.349 0c-.824-1.19-.766-2.082.365-3.194 1.13-1.112 1.789-2.738 1.789-2.738s.246-.945.806-.858.97 1.499-.202 2.362c-1.173.864.233 1.45.685.64.451-.812 1.683-2.896 2.322-3.295s1.089-.175.938.647-2.822 2.813-2.562 3.244 1.176-.506 1.176-.506 2.866-2.567 3.49-1.898-.473 1.23-2.037 2.16c-1.564.932-1.686 1.178-1.464 1.53s3.675-2.511 4-1.297c.323 1.214-3.524 1.567-3.287 2.405.238.839 2.71-1.587 3.216-.642.506.946-3.49 2.056-3.522 2.064-1.29.33-4.568 1.028-5.713-.624"]},"ollama":{"accent":"#0A0A0A","source":"simple-icons","paths":["M16.361 10.26a.894.894 0 0 0-.558.47l-.072.148.001.207c0 .193.004.217.059.353.076.193.152.312.291.448.24.238.51.3.872.205a.86.86 0 0 0 .517-.436.752.752 0 0 0 .08-.498c-.064-.453-.33-.782-.724-.897a1.06 1.06 0 0 0-.466 0zm-9.203.005c-.305.096-.533.32-.65.639a1.187 1.187 0 0 0-.06.52c.057.309.31.59.598.667.362.095.632.033.872-.205.14-.136.215-.255.291-.448.055-.136.059-.16.059-.353l.001-.207-.072-.148a.894.894 0 0 0-.565-.472 1.02 1.02 0 0 0-.474.007Zm4.184 2c-.131.071-.223.25-.195.383.031.143.157.288.353.407.105.063.112.072.117.136.004.038-.01.146-.029.243-.02.094-.036.194-.036.222.002.074.07.195.143.253.064.052.076.054.255.059.164.005.198.001.264-.03.169-.082.212-.234.15-.525-.052-.243-.042-.28.087-.355.137-.08.281-.219.324-.314a.365.365 0 0 0-.175-.48.394.394 0 0 0-.181-.033c-.126 0-.207.03-.355.124l-.085.053-.053-.032c-.219-.13-.259-.145-.391-.143a.396.396 0 0 0-.193.032zm.39-2.195c-.373.036-.475.05-.654.086-.291.06-.68.195-.951.328-.94.46-1.589 1.226-1.787 2.114-.04.176-.045.234-.045.53 0 .294.005.357.043.524.264 1.16 1.332 2.017 2.714 2.173.3.033 1.596.033 1.896 0 1.11-.125 2.064-.727 2.493-1.571.114-.226.169-.372.22-.602.039-.167.044-.23.044-.523 0-.297-.005-.355-.045-.531-.288-1.29-1.539-2.304-3.072-2.497a6.873 6.873 0 0 0-.855-.031zm.645.937a3.283 3.283 0 0 1 1.44.514c.223.148.537.458.671.662.166.251.26.508.303.82.02.143.01.251-.043.482-.08.345-.332.705-.672.957a3.115 3.115 0 0 1-.689.348c-.382.122-.632.144-1.525.138-.582-.006-.686-.01-.853-.042-.57-.107-1.022-.334-1.35-.68-.264-.28-.385-.535-.45-.946-.03-.192.025-.509.137-.776.136-.326.488-.73.836-.963.403-.269.934-.46 1.422-.512.187-.02.586-.02.773-.002zm-5.503-11a1.653 1.653 0 0 0-.683.298C5.617.74 5.173 1.666 4.985 2.819c-.07.436-.119 1.04-.119 1.503 0 .544.064 1.24.155 1.721.02.107.031.202.023.208a8.12 8.12 0 0 1-.187.152 5.324 5.324 0 0 0-.949 1.02 5.49 5.49 0 0 0-.94 2.339 6.625 6.625 0 0 0-.023 1.357c.091.78.325 1.438.727 2.04l.13.195-.037.064c-.269.452-.498 1.105-.605 1.732-.084.496-.095.629-.095 1.294 0 .67.009.803.088 1.266.095.555.288 1.143.503 1.534.071.128.243.393.264.407.007.003-.014.067-.046.141a7.405 7.405 0 0 0-.548 1.873c-.062.417-.071.552-.071.991 0 .56.031.832.148 1.279L3.42 24h1.478l-.05-.091c-.297-.552-.325-1.575-.068-2.597.117-.472.25-.819.498-1.296l.148-.29v-.177c0-.165-.003-.184-.057-.293a.915.915 0 0 0-.194-.25 1.74 1.74 0 0 1-.385-.543c-.424-.92-.506-2.286-.208-3.451.124-.486.329-.918.544-1.154a.787.787 0 0 0 .223-.531c0-.195-.07-.355-.224-.522a3.136 3.136 0 0 1-.817-1.729c-.14-.96.114-2.005.69-2.834.563-.814 1.353-1.336 2.237-1.475.199-.033.57-.028.776.01.226.04.367.028.512-.041.179-.085.268-.19.374-.431.093-.215.165-.333.36-.576.234-.29.46-.489.822-.729.413-.27.884-.467 1.352-.561.17-.035.25-.04.569-.04.319 0 .398.005.569.04a4.07 4.07 0 0 1 1.914.997c.117.109.398.457.488.602.034.057.095.177.132.267.105.241.195.346.374.43.14.068.286.082.503.045.343-.058.607-.053.943.016 1.144.23 2.14 1.173 2.581 2.437.385 1.108.276 2.267-.296 3.153-.097.15-.193.27-.333.419-.301.322-.301.722-.001 1.053.493.539.801 1.866.708 3.036-.062.772-.26 1.463-.533 1.854a2.096 2.096 0 0 1-.224.258.916.916 0 0 0-.194.25c-.054.109-.057.128-.057.293v.178l.148.29c.248.476.38.823.498 1.295.253 1.008.231 2.01-.059 2.581a.845.845 0 0 0-.044.098c0 .006.329.009.732.009h.73l.02-.074.036-.134c.019-.076.057-.3.088-.516.029-.217.029-1.016 0-1.258-.11-.875-.295-1.57-.597-2.226-.032-.074-.053-.138-.046-.141.008-.005.057-.074.108-.152.376-.569.607-1.284.724-2.228.031-.26.031-1.378 0-1.628-.083-.645-.182-1.082-.348-1.525a6.083 6.083 0 0 0-.329-.7l-.038-.064.131-.194c.402-.604.636-1.262.727-2.04a6.625 6.625 0 0 0-.024-1.358 5.512 5.512 0 0 0-.939-2.339 5.325 5.325 0 0 0-.95-1.02 8.097 8.097 0 0 1-.186-.152.692.692 0 0 1 .023-.208c.208-1.087.201-2.443-.017-3.503-.19-.924-.535-1.658-.98-2.082-.354-.338-.716-.482-1.15-.455-.996.059-1.8 1.205-2.116 3.01a6.805 6.805 0 0 0-.097.726c0 .036-.007.066-.015.066a.96.96 0 0 1-.149-.078A4.857 4.857 0 0 0 12 3.03c-.832 0-1.687.243-2.456.698a.958.958 0 0 1-.148.078c-.008 0-.015-.03-.015-.066a6.71 6.71 0 0 0-.097-.725C8.997 1.392 8.337.319 7.46.048a2.096 2.096 0 0 0-.585-.041Zm.293 1.402c.248.197.523.759.682 1.388.03.113.06.244.069.292.007.047.026.152.041.233.067.365.098.76.102 1.24l.002.475-.12.175-.118.178h-.278c-.324 0-.646.041-.954.124l-.238.06c-.033.007-.038-.003-.057-.144a8.438 8.438 0 0 1 .016-2.323c.124-.788.413-1.501.696-1.711.067-.05.079-.049.157.013zm9.825-.012c.17.126.358.46.498.888.28.854.36 2.028.212 3.145-.019.14-.024.151-.057.144l-.238-.06a3.693 3.693 0 0 0-.954-.124h-.278l-.119-.178-.119-.175.002-.474c.004-.669.066-1.19.214-1.772.157-.623.434-1.185.68-1.382.078-.062.09-.063.159-.012z"]},"perplexity":{"accent":"#1FB8CD","source":"simple-icons","paths":["M22.3977 7.0896h-2.3106V.0676l-7.5094 6.3542V.1577h-1.1554v6.1966L4.4904 0v7.0896H1.6023v10.3976h2.8882V24l6.932-6.3591v6.2005h1.1554v-6.0469l6.9318 6.1807v-6.4879h2.8882V7.0896zm-3.4657-4.531v4.531h-5.355l5.355-4.531zm-13.2862.0676 4.8691 4.4634H5.6458V2.6262zM2.7576 16.332V8.245h7.8476l-6.1149 6.1147v1.9723H2.7576zm2.8882 5.0404v-3.8852h.0001v-2.6488l5.7763-5.7764v7.0111l-5.7764 5.2993zm12.7086.0248-5.7766-5.1509V9.0618l5.7766 5.7766v6.5588zm2.8882-5.0652h-1.733v-1.9723L13.3948 8.245h7.8478v8.087z"]},"meta":{"accent":"#0467DF","source":"simple-icons","paths":["M6.915 4.03c-1.968 0-3.683 1.28-4.871 3.113C.704 9.208 0 11.883 0 14.449c0 .706.07 1.369.21 1.973a6.624 6.624 0 0 0 .265.86 5.297 5.297 0 0 0 .371.761c.696 1.159 1.818 1.927 3.593 1.927 1.497 0 2.633-.671 3.965-2.444.76-1.012 1.144-1.626 2.663-4.32l.756-1.339.186-.325c.061.1.121.196.183.3l2.152 3.595c.724 1.21 1.665 2.556 2.47 3.314 1.046.987 1.992 1.22 3.06 1.22 1.075 0 1.876-.355 2.455-.843a3.743 3.743 0 0 0 .81-.973c.542-.939.861-2.127.861-3.745 0-2.72-.681-5.357-2.084-7.45-1.282-1.912-2.957-2.93-4.716-2.93-1.047 0-2.088.467-3.053 1.308-.652.57-1.257 1.29-1.82 2.05-.69-.875-1.335-1.547-1.958-2.056-1.182-.966-2.315-1.303-3.454-1.303zm10.16 2.053c1.147 0 2.188.758 2.992 1.999 1.132 1.748 1.647 4.195 1.647 6.4 0 1.548-.368 2.9-1.839 2.9-.58 0-1.027-.23-1.664-1.004-.496-.601-1.343-1.878-2.832-4.358l-.617-1.028a44.908 44.908 0 0 0-1.255-1.98c.07-.109.141-.224.211-.327 1.12-1.667 2.118-2.602 3.358-2.602zm-10.201.553c1.265 0 2.058.791 2.675 1.446.307.327.737.871 1.234 1.579l-1.02 1.566c-.757 1.163-1.882 3.017-2.837 4.338-1.191 1.649-1.81 1.817-2.486 1.817-.524 0-1.038-.237-1.383-.794-.263-.426-.464-1.13-.464-2.046 0-2.221.63-4.535 1.66-6.088.454-.687.964-1.226 1.533-1.533a2.264 2.264 0 0 1 1.088-.285z"]},"nvidia":{"accent":"#76B900","source":"simple-icons","paths":["M8.948 8.798v-1.43a6.7 6.7 0 0 1 .424-.018c3.922-.124 6.493 3.374 6.493 3.374s-2.774 3.851-5.75 3.851c-.398 0-.787-.062-1.158-.185v-4.346c1.528.185 1.837.857 2.747 2.385l2.04-1.714s-1.492-1.952-4-1.952a6.016 6.016 0 0 0-.796.035m0-4.735v2.138l.424-.027c5.45-.185 9.01 4.47 9.01 4.47s-4.08 4.964-8.33 4.964c-.37 0-.733-.035-1.095-.097v1.325c.3.035.61.062.91.062 3.957 0 6.82-2.023 9.593-4.408.459.371 2.34 1.263 2.73 1.652-2.633 2.208-8.772 3.984-12.253 3.984-.335 0-.653-.018-.971-.053v1.864H24V4.063zm0 10.326v1.131c-3.657-.654-4.673-4.46-4.673-4.46s1.758-1.944 4.673-2.262v1.237H8.94c-1.528-.186-2.73 1.245-2.73 1.245s.68 2.412 2.739 3.11M2.456 10.9s2.164-3.197 6.5-3.533V6.201C4.153 6.59 0 10.653 0 10.653s2.35 6.802 8.948 7.42v-1.237c-4.84-.6-6.492-5.936-6.492-5.936z"]},"qwen":{"accent":"#615CED","source":"simple-icons","paths":["M23.919 14.545 20.817 9.17l1.47-2.544a.56.56 0 0 0 0-.566l-1.633-2.83a.57.57 0 0 0-.49-.283h-6.207L12.487.402a.57.57 0 0 0-.49-.284H8.732a.56.56 0 0 0-.49.284L5.139 5.775h-2.94a.56.56 0 0 0-.49.284L.077 8.887a.56.56 0 0 0 0 .567L3.18 14.83l-1.47 2.545a.56.56 0 0 0 0 .566l1.634 2.83a.57.57 0 0 0 .49.283h6.205l1.47 2.545a.57.57 0 0 0 .49.284h3.266a.57.57 0 0 0 .49-.284l3.104-5.375h2.94a.57.57 0 0 0 .49-.283l1.634-2.828a.55.55 0 0 0-.004-.568M8.733.686l1.634 2.828-1.634 2.828H21.8L20.164 9.17H7.425L5.63 6.06Zm1.306 19.801-6.205-.002 1.634-2.83h3.265L2.201 6.344h3.267q3.182 5.517 6.367 11.032zm10.124-5.66L18.53 12l-6.532 11.315-1.634-2.83c2.129-3.673 4.25-7.351 6.373-11.028h3.592l3.102 5.374z"]}};

    /** Alias de proveedor → clave de marca. Se resuelve por coincidencia más larga. */
    const MARK_ALIASES = {
      "codex": "openai", "codex-cli": "openai",
      "openai-codex": "openai", "chatgpt": "openai", "gpt": "openai",
      "google-gemini": "gemini", "googleai": "gemini", "google-ai": "gemini",
      "deep-seek": "deepseek", "open-router": "openrouter",
      "x-ai": "x", "xai": "x", "grok": "x", "twitter": "x",
      "mistralai": "mistral", "mistral-ai": "mistral",
      "hugging-face": "huggingface", "hf": "huggingface", "meta-llama": "meta", "llama": "meta",
      "perplexity-ai": "perplexity", "alibaba": "qwen", "qwen-ai": "qwen",
    };

    /** Normaliza un identificador de proveedor para poder compararlo. */
    function normalizeKey(value) {
      return String(value === null || value === undefined ? "" : value)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "");
    }

    /**
     * Resuelve la clave de marca de un proveedor.
     *
     * Se prueban las claves de marca MÁS LARGAS primero, para que "openrouter"
     * nunca se lea como "openai".
     * Un proveedor desconocido devuelve null: nunca se fabrica una marca.
     */
    /** Claves de marca de la más larga a la más corta: antes se ordenaban en cada fila y en cada render. */
    const MARK_KEYS_BY_LENGTH = Object.freeze(Object.keys(MARKS).sort((a, b) => b.length - a.length));

    function markKeyFor(value) {
      const key = normalizeKey(value);
      if (!key) return null;
      // Anthropic no permite usar la imagen de Claude Code en productos de terceros: va con monograma.
      if (key.startsWith("claudecode")) return null;
      if (MARKS[key]) return key;
      if (MARK_ALIASES[key]) return MARK_ALIASES[key];
      const candidates = MARK_KEYS_BY_LENGTH;
      for (const candidate of candidates) {
        if (key === candidate) return candidate;
      }
      for (const [alias, target] of Object.entries(MARK_ALIASES)) {
        if (key === alias) return target;
      }
      // Un prefijo de una o dos letras no identifica una marca: «xiaomi…» se leía como «x» (X/xAI).
      for (const candidate of candidates) {
        if (candidate.length >= 3 && key.startsWith(candidate)) return candidate;
      }
      for (const [alias, target] of Object.entries(MARK_ALIASES)) {
        if (alias.length >= 3 && key.startsWith(alias)) return target;
      }
      return null;
    }

    /** Devuelve la marca resuelta de un proveedor, o null si es desconocido. */
    function markFor(value) {
      const key = markKeyFor(value);
      return key ? MARKS[key] : null;
    }

    /** Iniciales neutras para un proveedor sin marca conocida. */
    function monogram(value) {
      const words = String(value === null || value === undefined ? "" : value)
        .replace(/[^A-Za-z0-9À-ɏ ]+/g, " ")
        .trim()
        .split(/\s+/)
        .filter(Boolean);
      if (!words.length) return "?";
      if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
      return (words[0][0] + words[1][0]).toUpperCase();
    }

    /**
     * Marca de proveedor.
     *
     * aria-hidden salvo que se pase title, porque el nombre del proveedor ya
     * se muestra al lado. Un proveedor desconocido cae a un monograma neutro
     * honesto en vez de a una marca inventada.
     */
    function ProviderLogo(props) {
      const options = props || {};
      const size = typeof options.size === "number" ? options.size : 20;
      const key = markKeyFor(options.provider);
      const style = { "--dsh-logo-size": size + "px" };
      if (key && MARKS[key].accent) style["--dsh-logo-accent"] = MARKS[key].accent;
      const label = options.title || options.label;
      const attrs = {
        className: "dsh-logo" + (options.className ? " " + options.className : ""),
        style,
        width: size,
        height: size,
        viewBox: "0 0 24 24",
        xmlns: "http://www.w3.org/2000/svg",
        fill: "currentColor",
        focusable: "false",
        "data-logo": key || "monogram",
      };
      if (label) {
        attrs.role = "img";
        attrs["aria-label"] = String(label);
      } else {
        attrs["aria-hidden"] = "true";
      }
      if (!key) {
        // Proveedor desconocido: monograma neutro, sin marca fabricada.
        attrs.className = "dsh-logo dsh-logo-monogram" + (options.className ? " " + options.className : "");
        return h("span", attrs, monogram(options.provider));
      }
      const children = [h("title", { key: "t" }, label ? String(label) : key)];
      for (let i = 0; i < MARKS[key].paths.length; i++) {
        children.push(h("path", { key: "p" + i, d: MARKS[key].paths[i] }));
      }
      return h("svg", attrs, children);
    }

    /** Instala la hoja de estilos compartida de las marcas (idempotente). */
    function installLogoStyles() {
      if (typeof document === "undefined" || !document.head) return () => {};
      if (document.querySelector && document.querySelector('style[data-plugin-css="dsh-provider-logos/logos.css"]')) return () => {};
      const tag = document.createElement("style");
      tag.dataset.pluginCss = "dsh-provider-logos/logos.css";
      tag.textContent = LOGO_CSS;
      document.head.appendChild(tag);
      return () => tag.remove();
    }

    const LOGO_CSS = [
      ".dsh-logo{flex:none;display:inline-block;vertical-align:middle;width:var(--dsh-logo-size,20px);height:var(--dsh-logo-size,20px);color:var(--dsh-logo-accent,currentColor)}",
      // Marcas negras (#0A0A0A): con el color del texto se ven también en el tema oscuro.
      ".dsh-logo[data-logo=openai],.dsh-logo[data-logo=x],.dsh-logo[data-logo=ollama]{color:currentColor}",
      ".dsh-logo-monogram{display:inline-flex;align-items:center;justify-content:center;border-radius:6px;font-size:10px;font-weight:600;letter-spacing:.02em;color:var(--dsw-alias-label-secondary,currentColor);background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.16))}",
    ].join("");


    const EVENT = "dsh:open-subagents";
    const SEP = "\u0000";

    const keyOf = (r) => (r.kind || "api") + SEP + r.provider + SEP + r.model;

    /**
     * Group a route list for display.
     *
     * Native routes are grouped by their RUNTIME, not by the provider alias: all
     * `claude-*` providers (`claude-opus`, `claude-sonnet`, …) are one Claude
     * Code CLI, and all `codex*` providers are one Codex CLI. Showing one
     * section per alias would imply separate runtimes that do not exist. API
     * routes keep their exact provider, which is the real routing identity.
     *
     * @param {Array} routes - filtered routes.
     * @returns {Array<{id:string, provider:string, label:string, kind:string, routes:Array}>} groups.
     */
    function groupRoutes(routes) {
      const groups = new Map();
      for (const route of routes) {
        // Los agentes externos ACP se agrupan por su runtime (la CLI que hay detrás), no por cada
        // alias de proveedor: las variantes gratuitas de OpenCode son la misma CLI.
        const runtime = route.kind === "native" ? nativeRuntimeOf(route)
          : route.kind === "acp" ? { id: route.runtimeId || route.provider, label: route.runtime || providerLabelOf(route) }
            : { id: route.provider, label: providerLabelOf(route) };
        const id = (route.kind || "api") + SEP + runtime.id;
        if (!groups.has(id)) groups.set(id, { id, provider: route.kind === "acp" ? runtime.id : route.provider, label: runtime.label, kind: route.kind, routes: [] });
        groups.get(id).routes.push(route);
      }
      return [...groups.values()];
    }

    /**
     * Map a native provider alias to the CLI runtime that actually serves it.
     * @param {object} route - a native route.
     * @returns {{id:string, label:string}} the runtime identity.
     */
    function nativeRuntimeOf(route) {
      const key = normalizeKey(route.provider) + " " + normalizeKey(route.runtime || "") + " " + normalizeKey(route.toolName || "");
      if (key.includes("codex")) return { id: "claude-codex-runtime", label: "Codex CLI" };
      if (key.includes("claude")) return { id: "claude-code-runtime", label: "Claude Code CLI" };
      return { id: route.provider, label: route.provider };
    }

    /**
     * Marcas escritas como las titula su dueño. La clave del mapa ya normaliza
     * mayúsculas, guiones y puntos, así que "deepseek" y "deep-seek" caen juntas.
     */
    const BRAND_NAMES = {
      deepseek: "DeepSeek", openai: "OpenAI", gpt: "GPT", anthropic: "Anthropic", claude: "Claude",
      gemini: "Gemini", google: "Google", mistral: "Mistral", mistralai: "Mistral", xai: "xAI",
      grok: "Grok", qwen: "Qwen", meta: "Meta", llama: "Llama", nvidia: "NVIDIA", groq: "Groq",
      perplexity: "Perplexity", openrouter: "OpenRouter", huggingface: "Hugging Face", ollama: "Ollama",
      kimi: "Kimi", glm: "GLM", zhipu: "Zhipu",
    };

    /**
     * Nombres de proveedor del catálogo. Los ids crudos (`openai-codex`, `river`,
     * `mistral`) no se leen como marcas en un encabezado; esto los titula. Un id
     * fuera de la tabla se parte y se capitaliza, sin inventar una marca.
     */
    const PROVIDER_TITLES = {
      "openai-codex": "ChatGPT (suscripción)", "openai": "OpenAI", "anthropic": "Anthropic",
      "river": "River", "zenmux": "Zenmux", "deepseek": "DeepSeek", "openrouter": "OpenRouter",
      "mistral": "Mistral", "xai": "xAI", "groq": "Groq", "google": "Google", "gemini": "Google Gemini",
      "kimi-coding": "Kimi For Coding", "github-copilot": "GitHub Copilot", "huggingface": "Hugging Face",
      "ollama": "Ollama", "chatgpt": "ChatGPT", "xiaomi-token-plan-sgp": "Xiaomi Token Plan (SGP)",
    };

    const LOWER_WORDS = new Set(["de", "del", "la", "las", "el", "los", "y", "e", "o", "for", "of", "en"]);
    const UPPER_WORDS = new Set(["ai", "api", "cli", "gpt", "llm", "sdk", "url", "id"]);

    /** `openai-codex` → «OpenAI Codex», sin perder el título que ya trae el catálogo. */
    function titleizeId(id) {
      const words = String(id || "").split(/[-_\s]+/).filter(Boolean);
      if (!words.length) return "";
      return words.map((word, index) => {
        const brand = BRAND_NAMES[normalizeKey(word)];
        if (brand) return brand;
        const lower = word.toLowerCase();
        if (UPPER_WORDS.has(lower)) return lower.toUpperCase();
        if (index > 0 && LOWER_WORDS.has(lower)) return lower;
        if (/^\d/.test(word)) return word;
        return word.replace(/^[a-z]/, (m) => m.toUpperCase());
      }).join(" ");
    }

    /**
     * Nombre legible de un proveedor de ruta API: el del catálogo si vino, si no
     * la tabla conocida, si no el id titulado. Un id desconocido nunca queda en
     * minúsculas en el encabezado.
     */
    function providerLabelOf(route) {
      const name = route && typeof route.providerName === "string" ? route.providerName.trim() : "";
      const id = String((route && route.provider) || "").trim();
      // La tabla gana al catálogo: el catálogo trae nombres en inglés («ChatGPT subscription») y el
      // panel de Proveedores ya dice «ChatGPT (suscripción)» para el mismo proveedor.
      if (PROVIDER_TITLES[id.toLowerCase()]) return PROVIDER_TITLES[id.toLowerCase()];
      if (!name) {
        return titleizeId(id) || id;
      }
      // Un nombre de catálogo que sólo repite el id no informa nada: se titula.
      return normalizeKey(name) === normalizeKey(route.provider) ? (titleizeId(name) || name) : name;
    }

    /**
     * Compact, readable name for a route.
     *
     * The host `label` is often a full sentence ("Claude Code · provider / model
     * (por ejemplo «CLI oficial; autenticación …»), which is unusable as a row title. This
     * derives a short name and keeps the exact provider/model in the secondary
     * line and the full original text in the technical details.
     *
     * @param {object} route - the route.
     * @returns {string} a short display name.
     */
    function displayNameOf(route) {
      // El nombre que trae el catálogo del proveedor gana a uno armado desde el id.
      if (typeof route.name === "string" && route.name.trim()) return route.name.trim();
      const model = String(route.model || "");
      // Prefer the model's own last path segment: "anthropic/claude-opus-5" → "claude-opus-5".
      const tail = model.split("/").filter(Boolean).pop() || "";
      // Versiones partidas por el id: "claude-opus-5-5" -> «5.5» y "v4-1" -> «v4.1».
      const joined = tail.replace(/([0-9])[-_](?=[0-9](?:[-_]|$))/g, "$1.");
      const words = joined.split(/[-_\s]+/).filter(Boolean);
      if (words.length) {
        // Marcas conocidas con su grafía: «DeepSeek V4.1 Flash», «GPT-5 Codex», «xAI Grok».
        const text = words.map((word, index) => {
          const brand = BRAND_NAMES[normalizeKey(word)];
          if (brand) return brand;
          const previous = index > 0 ? BRAND_NAMES[normalizeKey(words[index - 1])] : "";
          // Tras GPT el número va con guion, como lo escribe OpenAI: «gpt-6-astra» → «GPT-6 Astra».
          if (previous === "GPT") return word;
          return word.replace(/^[a-z]/, (m) => m.toUpperCase());
        }).join(" ");
        return text.replace(/GPT (\d[\w.]*)/g, "GPT-$1");
      }
      const label = String(route.label || "").split(/[·—–|;:]/)[0].trim();
      return label || route.provider || "Sin nombre";
    }

    /** Human-readable runtime label for a route's kind. */
    function kindLabel(kind) {
      return kind === "native" ? "Nativo" : kind === "acp" ? "Externo" : "API";
    }

    function availabilityLabel(route) {
      if (route.kind === "acp") {
        return route.available
          ? "Agente externo registrado; sesión sin comprobar"
          : "Agente externo no registrado; selección conservada";
      }
      if (route.kind === "native") {
        return route.available
          ? "Agente registrado; inicio de sesión sin comprobar"
          : "Agente no registrado; selección conservada";
      }
      if (route.available) return "Catálogo disponible; conexión y cuota sin comprobar";
      if (route.catalogStatus === "error") return "Catálogo no disponible; modelo sin verificar";
      if (route.catalogStatus === "model-missing") return "Modelo retirado del catálogo; selección conservada";
      return "Proveedor no registrado; selección conservada";
    }

    /**
     * Ruta no disponible, en una línea. Una ruta elegida se puede quitar; una
     * no elegida no se puede habilitar hasta recuperar catálogo o agente.
     */
    function unavailableLabel(route) {
      return route.selected
        ? "Ruta no disponible; puedes quitarla de tu selección."
        : "Ruta no disponible; no se puede habilitar hasta recuperar su catálogo o agente.";
    }

    /**
     * Lo que comparten todas las filas de un grupo.
     *
     * Cuando el mismo aviso se repite en cada fila no informa por fila: se dice
     * una vez en el encabezado. Cada fila conserva solo su parte propia (el
     * estado de disponibilidad no es idéntico al de las otras filas).
     *
     * @param {Array} routes - filas del grupo.
     * @returns {{availability?: string, unavailable?: string}} textos comunes.
     */
    function sharedRowStates(routes) {
      const list = Array.isArray(routes) ? routes : [];
      if (!list.length) return {};
      const same = (read) => list.every((route) => read(route) === read(list[0]));
      const shared = {};
      if (same(availabilityLabel)) shared.availability = availabilityLabel(list[0]);
      if (same((route) => !route.available)) shared.unavailable = list[0].available ? undefined : unavailableLabel(list[0]);
      return shared;
    }

    /** Alias conocidos de un proveedor (claves de marca y sobrenombres). */
    function providerAliasesOf(route) {
      const aliases = new Set();
      const key = markKeyFor(route && route.provider);
      if (key) {
        aliases.add(key);
        for (const [alias, target] of Object.entries(MARK_ALIASES)) if (target === key) aliases.add(alias);
        for (const [brandKey, brand] of Object.entries(BRAND_NAMES)) {
          if (normalizeKey(brand) === key || brandKey === key) aliases.add(brand);
          if (brandKey === key) aliases.add(brandKey);
        }
      }
      if (route && route.kind === "native") {
        const runtime = nativeRuntimeOf(route);
        if (runtime) { aliases.add(runtime.label); aliases.add(runtime.id); }
      }
      return [...aliases];
    }

    /** Texto buscable de una ruta: ids exactos más su nombre visible y alias. */
    function searchableTextOf(route) {
      const parts = [
        route && route.provider, route && route.providerName, providerLabelOf(route), titleizeId(route && route.provider),
        route && route.model, route && route.label, route && route.name, displayNameOf(route),
        route && route.kind, kindLabel(route && route.kind), route && route.toolName, route && route.runtime,
        ...providerAliasesOf(route),
      ];
      return parts.filter((part) => typeof part === "string" && part).join(" ").toLowerCase();
    }

    function filterRoutes(routes, query, selectedOnly) {
      const words = String(query || "").toLowerCase().trim().split(/\s+/).filter(Boolean);
      // Sin tildes para comparar nombres visibles («suscripcion» encuentra
      // «suscripción»): la coincidencia exacta por id no cambia.
      const fold = (value) => normalizeKey(String(value).normalize("NFD").replace(/[\u0300-\u036f]/g, ""));
      return routes.filter((r) => (!selectedOnly || r.selected) && words.every((word) => {
        const haystack = searchableTextOf(r);
        if (haystack.includes(word)) return true;
        const normalizedWord = fold(word);
        return Boolean(normalizedWord) && fold(haystack).includes(normalizedWord);
      }));
    }

    function createController(call) {
      let state = { open: false, routes: [], fixedRoutes: [], loaded: false, loading: false, saving: false, error: "", errorKind: null, query: "", selectedOnly: false };
      let disposed = false, generation = 0, skipRestoreFocus = false;
      const listeners = new Set();
      function patch(value) {
        if (disposed) return;
        state = Object.freeze({ ...state, ...value });
        for (const listener of listeners) listener();
      }
      async function refresh() {
        const gen = ++generation;
        patch({ loading: true, error: "", errorKind: null });
        try {
          const data = await call("catalog", {});
          if (gen !== generation || disposed) return;
          if (!Array.isArray(data?.routes)) throw new Error("Catálogo de subagentes no válido.");
          patch({ routes: data.routes, fixedRoutes: Array.isArray(data.fixedRoutes) ? data.fixedRoutes.filter(r => r && typeof r.toolName === "string" && r.toolName && typeof r.provider === "string" && r.provider && typeof r.model === "string" && r.model).map(r => ({ toolName: r.toolName, provider: r.provider, model: r.model, reasoningEffort: typeof r.reasoningEffort === "string" ? r.reasoningEffort : null })) : [], loaded: true, loading: false, error: "", errorKind: null });
        } catch (error) {
          // Un fallo de catálogo conserva las rutas válidas ya cargadas: no se
          // convierten en «0 rutas» ni se pierde la selección visible.
          if (gen === generation) patch({ loading: false, error: error.message || "No se pudo cargar el catálogo.", errorKind: "catalog" });
        }
      }
      return {
        getSnapshot: () => state,
        subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
        open() { skipRestoreFocus = false; patch({ open: true }); return refresh(); },
        close(options) { skipRestoreFocus = Boolean(options && options.restoreFocus === false); patch({ open: false }); },
        consumeSkipRestoreFocus() { const value = skipRestoreFocus; skipRestoreFocus = false; return value; },
        refresh,
        query(query) { patch({ query }); },
        selectedOnly(value) { patch({ selectedOnly: value }); },
        getFixedRoute(toolName) { return state.fixedRoutes.find(route => route.toolName === toolName) || null; },
        async toggle(route) {
          if (state.saving || state.loading || disposed) return false;
          const current = state.routes.find((r) => keyOf(r) === keyOf(route));
          if (!current || (!current.available && !current.selected)) return false;
          // No optimistic authorization: only the Host's persisted acknowledgement enables a route.
          patch({ saving: true, error: "", errorKind: null });
          try {
            await call("selection/set", { provider: current.provider, model: current.model, kind: current.kind || "api", selected: !current.selected });
            await refresh();
            patch({ saving: false });
            return true;
          } catch (error) {
            patch({ saving: false, error: error.message || "No se pudo guardar la selección.", errorKind: "save" });
            return false;
          }
        },
        dispose() { disposed = true; generation++; listeners.clear(); }
      };
    }

    function createRpc(getConnection) {
      return async (endpoint, payload) => {
        const rpc = getConnection()?.rpc;
        if (!rpc?.call) throw new Error("Sin conexión con DSH.");
        const hasTimeout = typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function";
        const controller = hasTimeout ? null : new AbortController();
        const timer = controller ? setTimeout(() => controller.abort(), 30000) : null;
        try {
          const result = await rpc.call("/api", "dsh-subagent-routing/" + endpoint, payload, hasTimeout ? AbortSignal.timeout(30000) : controller.signal);
          if (result?.ok === true) return result.value;
          const code = result?.error?.code || "";
          if (/not[-_]found/.test(code)) throw new Error("Reinicia DSH para cargar la selección de subagentes.");
          throw new Error(result?.error?.message || "No se pudo guardar la selección.");
        } finally { if (timer !== null) clearTimeout(timer); }
      };
    }

    /** Cada cuánto se refresca el catálogo con el panel abierto y la pestaña visible. */
    const CATALOG_REFRESH_MS = 30000;
    /** Cada cuánto se pide el progreso de los hijos mientras alguno está en curso. */
    const PROGRESS_POLL_MS = 3000;
    const PROGRESS_PATH = "/api/dsh-subagent-routing/subagents/progress";
    const PROGRESS_MAX_IDS = 64;
    /** Fecha límite de una consulta de progreso (mutable: la prueba la acorta). */
    const PROGRESS_LIMITS = { requestMs: 8000 };

    /** ¿La pestaña está oculta? Sin `document` (pruebas) cuenta como visible. */
    function pageHidden() {
      try { return typeof document !== "undefined" && document.visibilityState === "hidden"; } catch { return false; }
    }

    /**
     * Llama a `tick` cada `ms` mientras la pestaña está visible y una vez al volver a ella.
     * Encadena `setTimeout` (sin `setInterval`) y devuelve el disposer.
     * @param {() => void} tick @param {number} ms @param {{schedule?: (fn: () => void, ms: number) => unknown, cancel?: (handle: unknown) => void, doc?: any}} [deps]
     */
    function createVisibleTicker(tick, ms, deps = {}) {
      const schedule = deps.schedule || ((fn, delay) => setTimeout(fn, delay));
      const cancel = deps.cancel || ((handle) => clearTimeout(/** @type {any} */ (handle)));
      const doc = deps.doc || (typeof document !== "undefined" ? document : null);
      let handle = null, disposed = false;
      const hidden = () => { try { return doc?.visibilityState === "hidden"; } catch { return false; } };
      const loop = () => {
        handle = null;
        if (disposed) return;
        if (!hidden()) { try { tick(); } catch { /* el refresco no rompe el panel */ } }
        handle = schedule(loop, ms);
      };
      const onVisibility = () => {
        if (disposed || hidden()) return;
        if (handle !== null) cancel(handle);
        try { tick(); } catch { /* idem */ }
        handle = schedule(loop, ms);
      };
      handle = schedule(loop, ms);
      try { doc?.addEventListener?.("visibilitychange", onVisibility); } catch { /* sin DOM */ }
      return () => {
        disposed = true;
        if (handle !== null) cancel(handle);
        try { doc?.removeEventListener?.("visibilitychange", onVisibility); } catch { /* sin DOM */ }
      };
    }

    /**
     * Progreso de los hijos visibles (herramienta en curso, tiempo, llamadas, tokens, línea de tiempo).
     * Un solo sondeo para todas las filas, solo mientras hay alguno en curso y la pestaña está visible;
     * con todos terminados hace una última consulta y se detiene.
     * @param {{getFetch?: () => any, schedule?: (fn: () => void, ms: number) => unknown, cancel?: (handle: unknown) => void, intervalMs?: number}} [deps]
     */
    function createProgressFeed(deps = {}) {
      const getFetch = deps.getFetch || (() => (typeof fetch === "function" ? fetch : null));
      const schedule = deps.schedule || ((fn, ms) => setTimeout(fn, ms));
      const cancel = deps.cancel || ((handle) => clearTimeout(/** @type {any} */ (handle)));
      const intervalMs = deps.intervalMs || PROGRESS_POLL_MS;
      // Se lee en cada consulta: `PROGRESS_LIMITS` es mutable para que las pruebas acorten la espera.
      // `deps` es interno y no declara `timeoutMs`: las pruebas lo usan para acortar el tope sin tocar PROGRESS_LIMITS.
      const timeoutMs = () => /** @type {any} */ (deps).timeoutMs || PROGRESS_LIMITS.requestMs;
      let views = new Map();
      let tracked = [];
      const watchers = new Map();
      let running = false;
      let timer = null;
      let inflight = false;
      let pendingCycle = false;
      let notice = "";
      // Con todos los hijos quietos queda UNA consulta final; si esa consulta no respondió, se
      // reintenta de a una con una espera acotada en lugar de prometer un reintento que no ocurre.
      let quietRetries = 0;
      const MAX_QUIET_RETRIES = 2;
      const listeners = new Set();
      const stats = { requests: 0 };
      const emit = () => { for (const listener of [...listeners]) { try { listener(); } catch { /* una fila rota no corta las demás */ } } };
      const timeoutError = () => {
        const ms = timeoutMs();
        const label = ms >= 1000 ? Math.round(ms / 1000) + " s" : ms + " ms";
        const error = new Error("La consulta de progreso no respondió en " + label + ".");
        error.name = "ProgressTimeoutError";
        return error;
      };
      /**
       * Consulta con fecha límite. Sin esto, una ruta colgada dejaba `inflight` en `true` para siempre:
       * no había más sondeos y la tarjeta se congelaba sin decir nada.
       */
      async function post(payload) {
        const fetchImpl = getFetch();
        if (typeof fetchImpl !== "function") throw new Error("El servicio de progreso no está disponible.");
        stats.requests += 1;
        const controller = typeof AbortController === "function" ? new AbortController() : null;
        let timerId = null;
        let timedOut = false;
        const deadline = new Promise((_, reject) => {
          timerId = setTimeout(() => {
            timedOut = true;
            try { controller?.abort(); } catch { /* sin señal: la carrera corta igual */ }
            reject(timeoutError());
          }, timeoutMs());
          /** @type {any} */ (timerId).unref?.();
        });
        const request = (async () => {
          const response = await fetchImpl(PROGRESS_PATH, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
            ...(controller ? { signal: controller.signal } : {}),
          });
          if (!response?.ok) throw new Error("No se pudo leer el progreso (HTTP " + (response?.status ?? "desconocido") + ").");
          const reply = await response.json();
          if (reply?.result?.ok !== true || !Array.isArray(reply.result.value?.children)) throw new Error(reply?.result?.error?.message || "Respuesta de progreso inválida.");
          return reply.result.value.children;
        })();
        try {
          return await Promise.race([request, deadline]);
        } catch (cause) {
          throw timedOut ? timeoutError() : cause;
        } finally {
          if (timerId !== null) clearTimeout(timerId);
        }
      }
      async function poll() {
        if (inflight || tracked.length === 0) return;
        inflight = true;
        try {
          const batches = [];
          for (let i = 0; i < tracked.length; i += PROGRESS_MAX_IDS) batches.push(post({ ids: tracked.slice(i, i + PROGRESS_MAX_IDS) }));
          const results = await Promise.allSettled(batches);
          const next = new Map(views);
          const current = new Set(tracked);
          for (const result of results) if (result.status === "fulfilled") {
            for (const view of result.value) if (view && current.has(view.id)) next.set(view.id, Object.freeze({ ...view }));
          }
          views = next;
          const failure = results.find((result) => result.status === "rejected");
          const failureText = failure ? (typeof failure.reason?.message === "string" && failure.reason.message ? failure.reason.message : "No se pudo leer el progreso.") : "";
          const failureSentence = failureText && !/[.!?]\s*$/u.test(failureText) ? failureText + "." : failureText;
          const willRetry = running || quietRetries < MAX_QUIET_RETRIES;
          const nextNotice = failure
            ? failureSentence + (willRetry ? " Se vuelve a intentar el sondeo." : " No se pudo completar la consulta final.")
            : "";
          const noticeChanged = notice !== nextNotice;
          notice = nextNotice;
          if (failure === undefined) quietRetries = 0;
          if (noticeChanged || results.some((result) => result.status === "fulfilled")) emit();
          return failure !== undefined;
        } finally { inflight = false; }
      }
      const loop = () => {
        timer = null;
        if (tracked.length === 0) return;
        if (pageHidden()) { timer = schedule(loop, intervalMs); return; }
        Promise.resolve(poll()).then((failed) => {
          if (tracked.length === 0 || timer !== null) return;
          if (pendingCycle) { pendingCycle = false; timer = schedule(loop, running ? intervalMs : 0); return; }
          if (running) { quietRetries = 0; timer = schedule(loop, intervalMs); return; }
          if (failed === true && quietRetries < MAX_QUIET_RETRIES) {
            quietRetries += 1;
            timer = schedule(loop, intervalMs);
          }
        });
      };
      return {
        stats,
        subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
        get: (id) => views.get(id) || null,
        /** Aviso del último sondeo cortado por fecha límite, o "". */
        getNotice: () => notice,
        /** Hijos que muestra el panel y si alguno sigue en curso. */
        track(ids, anyRunning, owner = null) {
          const valid = Array.isArray(ids) ? ids.filter((id) => typeof id === "string" && id) : [];
          if (valid.length) watchers.set(owner, { ids: valid, running: Boolean(anyRunning) });
          else watchers.delete(owner);
          const interests = [...watchers.values()];
          const next = [...new Set(interests.flatMap((view) => view.ids))];
          const changed = next.join("\u0000") !== tracked.join("\u0000");
          tracked = next;
          const wasRunning = running;
          running = interests.some((view) => view.running);
          if (changed || running) quietRetries = 0;
          if (next.length === 0) { if (timer !== null) cancel(timer); timer = null; pendingCycle = false; return; }
          // Un cambio de hijos mientras hay un sondeo en vuelo no se pierde: se pide otro ciclo al terminar.
          if (inflight) {
            if (changed || (running && !wasRunning)) pendingCycle = true;
            if (!running && timer !== null) { cancel(timer); timer = null; }
            return;
          }
          // Con todos quietos: una consulta para ver el final y nada más.
          if (!running) { if (timer !== null) { cancel(timer); timer = null; } if (changed || wasRunning) loop(); return; }
          if (timer === null && !inflight) loop();
        },
        /** Texto del resultado de un hijo terminado (para copiarlo). */
        async resultOf(id) {
          const children = await post({ ids: [id], withResult: true });
          const view = children.find((item) => item?.id === id);
          if (typeof view?.resultText !== "string") throw new Error("Este subagente no tiene un resultado guardado en esta sesión de DSH.");
          return view.resultText;
        },
        dispose() { if (timer !== null) cancel(timer); timer = null; pendingCycle = false; tracked = []; watchers.clear(); notice = ""; listeners.clear(); },
      };
    }
    const progressFeed = createProgressFeed();

    /** «850 ms», «12 s», «3 min 05 s», «1 h 02 min». */
    function formatElapsed(ms) {
      const value = Number(ms);
      if (!Number.isFinite(value) || value < 0) return "0 s";
      if (value < 1000) return Math.round(value) + " ms";
      const seconds = Math.floor(value / 1000);
      if (seconds < 60) return seconds + " s";
      const minutes = Math.floor(seconds / 60);
      if (minutes < 60) return minutes + " min " + String(seconds % 60).padStart(2, "0") + " s";
      return Math.floor(minutes / 60) + " h " + String(minutes % 60).padStart(2, "0") + " min";
    }

    /** «950 tok», «12,4k tok», «1,2M tok» (coma decimal, como el resto del panel en español). */
    function formatTokens(n) {
      const value = Number(n);
      if (!Number.isFinite(value) || value <= 0) return "0 tok";
      if (value < 1000) return Math.round(value) + " tok";
      const [div, suffix] = value < 1e6 ? [1e3, "k"] : [1e6, "M"];
      return String(Math.round((value / div) * 10) / 10).replace(".", ",") + suffix + " tok";
    }

    /** Línea corta de progreso de una fila, o null si no hay datos. */
    function describeProgress(view) {
      if (!view) return null;
      const calls = view.toolCount === 1 ? "1 llamada" : (view.toolCount || 0) + " llamadas";
      if (view.running) return [view.currentTool ? "Ahora: " + view.currentTool : "Pensando", formatElapsed(view.elapsedMs), calls].join(" · ");
      const parts = [formatElapsed(view.elapsedMs), calls];
      if (typeof view.tokens === "number" && view.tokens > 0) parts.push(formatTokens(view.tokens));
      parts.push(typeof view.costUsd === "number" ? "$" + view.costUsd.toFixed(4) : "sin precio");
      return parts.join(" · ");
    }

    /**
     * Technical detail for one route, collapsed behind a disclosure so the row
     * stays compact instead of repeating five lines per route.
     */
    function RouteDetails({ route }) {
      const native = route.kind === "native";
      if (route.kind === "acp") {
        const rows = [
          ["Agente", displayNameOf(route)],
          ["Herramienta", route.toolName || route.model],
          ["Proveedor ACP", route.provider],
          ["Runtime", "Agente externo por ACP (" + (route.runtime || "ACP") + ")"],
        ];
        return h("dl", { className: "dsr-details" },
          rows.map(([term, value]) => h(React.Fragment, { key: term },
            h("dt", null, term), h("dd", null, h("code", null, value)))),
          h("p", { className: "dsr-note" }, "Usa el CLI oficial con su propia sesión; la conexión se gestiona en Proveedores → Gestionar → Agentes externos. Estar disponible no prueba inicio de sesión ni cuota."));
      }
      const rows = [
        ["Proveedor exacto", route.provider],
        ["Modelo exacto", route.model],
        ["Runtime", native ? "Nativo (" + (route.toolName || "CLI oficial") + ")" : "API en CLDESH"],
      ];
      if (native && route.toolName) rows.push(["Herramienta", route.toolName]);
      if (route.toolName) rows.push(["Esfuerzo configurado", typeof route.reasoningEffort === "string" ? route.reasoningEffort : "Sin configurar"]);
      return h("dl", { className: "dsr-details" },
        rows.map(([term, value]) => h(React.Fragment, { key: term },
          h("dt", null, term), h("dd", null, h("code", null, value)))),
        h("p", { className: "dsr-note" }, native
          ? "Usa la autenticación y configuración del CLI oficial; no es una ruta de Zenmux."
          : "Usa la conexión de este proveedor; no es Claude Code ni el CLI de Codex."));
    }

    /** One compact, checkable route row. */
    function RouteRow({ route, state, controller, shared }) {
      const native = route.kind === "native";
      const acp = route.kind === "acp";
      const [open, setOpen] = React.useState(false);
      const unavailable = !route.available && !route.selected;
      // Lo que ya dice el encabezado del grupo no se repite en cada fila.
      const common = shared || {};
      const ownAvailability = common.availability !== availabilityLabel(route);
      const ownError = !route.available && common.unavailable !== unavailableLabel(route);
      const detailId = "dsr-details-" + encodeURIComponent(keyOf(route));
      return h("li", { className: "dsr-row", "data-route": keyOf(route), "data-kind": route.kind },
        h("div", { className: "dsr-line" },
          h("label", { className: "dsr-choice" },
            h("input", {
              type: "checkbox",
              checked: !!route.selected,
              disabled: state.saving || state.loading || unavailable,
              onChange: () => controller.toggle(route),
              "aria-label": acp ? "Permitir " + displayNameOf(route) : "Permitir " + route.provider + " → " + route.model,
            }),
            h("span", { className: "dsr-mark" }, h(ProviderLogo, { provider: route.provider, size: 18 })),
            h("span", { className: "dsr-text" },
              h("span", { className: "dsr-name", title: route.model || route.label }, displayNameOf(route)),
              h("span", { className: "dsr-sub" }, acp
                ? [h("code", { key: "tool" }, route.toolName || route.model), " · agente externo por ACP"]
                : [h("code", { key: "model" }, route.model), " · ", route.provider]),
              ownAvailability ? h("span", { className: "dsr-availability" }, availabilityLabel(route)) : null)),
          h("button", {
            type: "button",
            className: "dsr-more",
            "aria-expanded": open ? "true" : "false",
            "aria-controls": detailId,
            onClick: () => setOpen((value) => !value),
            title: open ? "Ocultar detalles" : "Ver detalles técnicos",
            "aria-label": open ? "Ocultar detalles técnicos de " + displayNameOf(route) : "Ver detalles técnicos de " + displayNameOf(route),
          }, open ? "−" : "i")),
        ownError ? h("p", { className: "dsr-error" }, unavailableLabel(route)) : null,
        open ? h("div", { id: detailId }, h(RouteDetails, { route })) : null);
    }

    /** One provider (or native runtime) group with its compact heading. */
    function ProviderGroup({ group, state, controller }) {
      const selected = group.routes.filter((r) => r.selected).length;
      // A native group is one CLI runtime spanning several provider aliases, so
      // the heading names the runtime and lists the exact aliases underneath.
      const aliases = group.kind === "native"
        ? [...new Set(group.routes.map((r) => r.provider))].join(", ")
        : null;
      // El tipo («Nativo»/«API») y el estado común van una sola vez, acá: las filas cargan sólo lo propio.
      const shared = sharedRowStates(group.routes);
      return h("section", { className: "dsr-group", "data-provider": group.provider },
        h("h3", { className: "dsr-group-head" },
          h("span", { className: "dsr-mark" }, h(ProviderLogo, { provider: group.kind === "native" ? group.label : group.provider, size: 16 })),
          h("span", { className: "dsr-group-name" }, group.label || group.provider),
          aliases ? h("span", { className: "dsr-group-alias", title: aliases }, aliases) : null,
          h("span", { className: "dsr-badge", "data-kind": group.kind }, kindLabel(group.kind)),
          h("span", { className: "dsr-count" }, selected + "/" + group.routes.length)),
        shared.availability ? h("p", { className: "dsr-group-note" }, shared.availability) : null,
        shared.unavailable ? h("p", { className: "dsr-group-note dsr-group-note-warn" }, shared.unavailable) : null,
        h("ul", { className: "dsr-list" }, group.routes.map((route) =>
          h(RouteRow, { key: keyOf(route), route, state, controller, shared }))));
    }

    /**
     * The panel body. `inline` renders it inside Settings (no modal chrome);
     * otherwise it is the modal body.
     */
    function Panel({ controller, inline = false, sessions, onClose, onConnectProvider }) {
      const state = React.useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
      const [permissionsOpen] = React.useState(() => {
        if (inline) return true;
        const activity = readLiveChildren(sessions);
        return !activity.pending && !activity.error && activity.children.length === 0;
      });
      React.useEffect(() => {
        if (inline) controller.refresh();
        // El catálogo pregunta a cada proveedor: antes se pedía cada 10 s aunque la pestaña estuviera
        // oculta. Ahora cada 30 s, solo con la pestaña visible, y una vez al volver a ella.
        return createVisibleTicker(() => {
          const snapshot = controller.getSnapshot();
          // Un error de guardado debe seguir visible hasta un nuevo intento: el refresco automático
          // lo borraba y el panel volvía a mostrar «N seleccionados» como si se hubiera guardado.
          if (!snapshot.loading && !snapshot.saving && snapshot.errorKind !== "save") controller.refresh();
        }, CATALOG_REFRESH_MS);
      }, [inline, controller]);
      const routes = filterRoutes(state.routes, state.query, state.selectedOnly);
      const groups = groupRoutes(routes);
      const count = state.routes.filter((r) => r.selected).length;
      const total = state.routes.length;
      const loaded = Boolean(state.loaded);
      const hasFilter = Boolean(String(state.query || "").trim()) || Boolean(state.selectedOnly);
      // Sin `errorKind` (controlador viejo o doble de prueba) el error se trata
      // como de catálogo: es el único que el botón «Reintentar» puede resolver.
      const errorKind = state.error ? (state.errorKind || "catalog") : null;
      const showRetry = errorKind === "catalog";
      const showSearchEmpty = loaded && !state.error && routes.length === 0 && hasFilter;
      const showRealEmpty = loaded && !state.error && routes.length === 0 && !hasFilter;
      const pending = state.saving ? "Guardando selección…" : !loaded && !errorKind ? "Cargando rutas…" : "";
      const catalogStatus = pending || (errorKind === "catalog" ? (loaded ? "Catálogo sin actualizar" : "Catálogo no disponible")
        : errorKind === "save" ? "Selección no guardada" : count + (count === 1 ? " seleccionado" : " seleccionados"));

      return h("div", { className: "dsr-panel" },
        h("div", { className: "dsr-scroll" },
          h(LiveChildren, { sessions, controller, onClose }),
          h("section", { className: "dsr-catalog", "aria-label": "Catálogo de subagentes" },
            state.error ? h("div", { className: "dsr-error-row" },
              h("p", { role: "alert", className: "dsr-error" }, state.error),
              showRetry ? h("button", { type: "button", className: "dsr-child-action dsr-retry", onClick: () => controller.refresh(), disabled: state.loading || state.saving }, "Reintentar") : null) : null,
            h("details", { className: "dsr-permissions", open: permissionsOpen },
              h("summary", null, h("span", null, "Modelos permitidos"),
                h("span", { className: "dsr-catalog-status", "data-error": errorKind || undefined },
                  pending ? h("span", { className: "cldesh-ui-spinner", "aria-hidden": "true" }) : null, catalogStatus)),
            h("div", { className: "dsr-permissions-intro" },
              h("p", { className: "dsr-lede" }, "Elige qué modelos y agentes externos puede usar el agente para delegar tareas."),
              typeof onConnectProvider === "function" ? h("button", { type: "button", className: "dsr-child-action", "aria-haspopup": "dialog", onClick: onConnectProvider }, "Conectar proveedor") : null),
            h("div", { className: "dsr-filters" },
          h("input", {
            type: "search",
            value: state.query,
            // El placeholder corto evita el corte a media palabra a 390 px; la etiqueta accesible queda completa.
            placeholder: "Buscar modelo…",
            "aria-label": "Buscar modelo o proveedor",
            // Con hijos activos el details va cerrado: marcar la búsqueda como
            // foco inicial la pondría dentro de un details cerrado.
            "data-initial-focus": permissionsOpen && !inline ? "" : undefined,
            onChange: (e) => controller.query(e.target.value),
          }),
          h("label", { className: "dsr-toggle" },
            h("input", { type: "checkbox", checked: state.selectedOnly, onChange: (e) => controller.selectedOnly(e.target.checked) }),
            "Solo elegidos"),
          loaded ? h("span", { className: "dsr-count dsr-total" }, count + " de " + total) : null),
          showSearchEmpty
            ? h("div", { className: "dsr-empty", role: "status", style: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 } },
                h("span", null, "Ninguna ruta coincide con el filtro. Quita el filtro o busca otro modelo."),
                h("button", { type: "button", className: "dsr-child-action", onClick: () => { controller.query(""); controller.selectedOnly(false); } }, "Limpiar filtro"))
            : null,
          showRealEmpty
            ? h("p", { className: "dsr-empty" }, "No hay rutas en el catálogo. Conecta un proveedor en Ajustes, Proveedores: sin rutas el agente no puede delegar.")
            : null,
            groups.map((group) => h(ProviderGroup, { key: group.id, group, state, controller })),
            h("details", { className: "dsr-help" },
              h("summary", null, "Cómo se aplican estas reglas"),
              h("p", null, "Si pides un modelo disponible en varios proveedores, el agente te preguntará cuál usar. Un fallo no autoriza cambiar de proveedor ni de versión."),
              h("p", null, "Disponible significa que la ruta está registrada, no que la cuenta tenga sesión iniciada o cuota."),
              h("p", null, "Los agentes externos por ACP (Devin, Kiro, Cline, OpenCode y sus variantes gratuitas) son herramientas del preset: se habilitan o quitan por separado y usan la sesión de su propio CLI. Marcarlos no inicia sesión ni prueba cuota."),
              h("p", null, "Las rutas nativas sin modelo fijado quedan bloqueadas para evitar elegir una versión sin tu permiso."))))));
    }

    const CSS = [
      // La marca y su animación las publica dsh-cldesh-ui (lib/logo.js); sin él queda un punto.
      ".cldesh-ui-spinner{display:inline-flex;flex:none;align-items:center;justify-content:center;width:1em;height:1em;font-size:var(--cldesh-spinner-size,15px);line-height:1;color:var(--cldesh-accent-text,#1F6B42);font-style:normal}",
      ".cldesh-ui-spinner::before{content:\"\";display:block;width:1em;height:1em;background:currentColor;-webkit-mask:var(--cldesh-mark-quick,radial-gradient(circle,#000 36%,transparent 40%)) center/100% 100% no-repeat;mask:var(--cldesh-mark-quick,radial-gradient(circle,#000 36%,transparent 40%)) center/100% 100% no-repeat;animation:cldesh-mark-long 1ms 5.2s step-end forwards}",
      "@media (prefers-reduced-motion:reduce){.cldesh-ui-spinner::before{animation:none;-webkit-mask-image:var(--cldesh-mark,radial-gradient(circle,#000 36%,transparent 40%));mask-image:var(--cldesh-mark,radial-gradient(circle,#000 36%,transparent 40%))}}",
      // 12 px: la marca reemplaza al punto que latía en el renglón de 22 px de cada subagente en curso.
      ".dsr-child [data-dsh-child-spin]{--cldesh-spinner-size:12px}",
      // Acento y aro con contraste AA (el aro de .45 sobre blanco no llegaba a 3:1); en oscuro, el tono claro.
      "body{--dsr-accent:var(--cldesh-accent-solid,#1F6B42);--dsr-ring:var(--cldesh-focus,#1F6B42);--dsr-error:var(--cldesh-error,#BF4D43);--dsr-accent-text:var(--cldesh-accent-solid,#1F6B42);--dsr-muted:var(--dsw-alias-label-secondary,#5F5F5B);--dsr-ok:#2E7D4F;--dsr-chip-on-bg:var(--cldesh-accent-solid,#1F6B42);--dsr-chip-on-fg:#FFFFFF;--dsr-rail:var(--dsw-alias-border-l2,#D8D8D3)}",
      "body[data-ds-dark-theme]{--dsr-accent:var(--cldesh-accent,#62BE8A);--dsr-ring:var(--cldesh-focus,#62BE8A);--dsr-error:#FF8A7A;--dsr-accent-text:var(--cldesh-accent-text,#8ED6AD);--dsr-ok:#5FBF85;--dsr-chip-on-bg:var(--cldesh-accent-text,#8ED6AD);--dsr-chip-on-fg:#181817;--dsr-rail:var(--dsw-alias-border-l2,#444441)}",
      "body[data-ds-dark-theme] .dsr-child-dot[data-state=completed]{background:#5FBF85}",
      ".dsr-panel{box-sizing:border-box;display:flex;flex-direction:column;min-height:0;color:var(--dsw-alias-label-primary,#222);font-size:13px;line-height:18px}",
      ".dsr-lede{margin:0;color:var(--dsw-alias-label-secondary)}",
      ".dsr-permissions-intro{display:flex;align-items:center;flex-wrap:wrap;gap:8px 12px;margin-bottom:10px}",
      ".dsr-filters{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:10px}",
      ".dsr-filters input[type=search]{flex:1;min-width:150px;height:32px;padding:0 10px;border-radius:9px;font:inherit;font-size:13px;border:1px solid var(--dsw-alias-border-l3);background:var(--dsw-specific-input-major,var(--dsw-alias-bg-base));color:inherit}",
      ".dsr-filters input[type=search]:focus{outline:none;border-color:var(--dsr-accent);box-shadow:0 0 0 2px var(--dsr-ring)}",
      ".dsr-toggle{display:inline-flex;align-items:center;gap:6px;white-space:nowrap;color:var(--dsw-alias-label-secondary);cursor:pointer}",
      ".dsr-toggle input{accent-color:var(--dsr-accent)}",
      ".dsr-count{font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums;min-width:3.5ch;text-align:right}",
      ".dsr-total{flex:none}",
      ".dsr-scroll{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;margin:0 -4px;padding:0 4px 16px}",
      // Subagentes de esta conversación: lista compacta (antes, una tarjeta con borde por fila). Los estados
      // del punto son los que emite ChildRow (running, failed, completed, idle).
      // La fila es una sola línea flexible: los detalles y avisos bajan a su propio renglón (flex-basis 100%).
      ".dsr-child{display:flex;align-items:center;flex-wrap:wrap;gap:4px 10px;padding:7px 10px;border-radius:8px;background:transparent;margin:0}",
      ".dsr-child>.dsr-child-details,.dsr-child>[role=alert],.dsr-child>[role=status]{flex:1 1 100%}",
      // Progreso, filtros, línea de tiempo e informe (ronda 154). Texto en acento con --dsr-accent-text (AA en los dos temas).
      ".dsr-progress{font-size:11.5px;line-height:16px;color:var(--dsr-muted);font-variant-numeric:tabular-nums;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".dsr-progress[data-state=running]{color:var(--dsr-accent-text)}",
      ".dsr-child-toggle{flex:none;display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;padding:0;border:1px solid transparent;border-radius:7px;background:transparent;color:var(--dsr-muted);font:inherit;font-size:16px;cursor:pointer}",
      ".dsr-child-toggle:hover{background:var(--dsw-alias-interactive-bg-hover,#EFEFEC);color:var(--dsw-alias-label-primary,#222220)}",
      ".dsr-chevron{display:inline-block;transition:transform .12s ease}.dsr-child-toggle[aria-expanded=true] .dsr-chevron{transform:rotate(90deg)}",
      ".dsr-child-details{margin:0 0 2px 17px;padding:8px 10px;border-radius:8px;background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.06));font-size:12px;line-height:17px;color:var(--dsw-alias-label-primary,#222220);min-width:0}",
      ".dsr-child-details .dsr-note{margin:0}",
      ".dsr-child-details .dsr-child-facts{margin:0 0 6px;padding:0;background:transparent;grid-template-columns:max-content 1fr}",
      ".dsr-timeline{list-style:none;margin:6px 0;padding:0 0 0 12px;border-left:2px solid var(--dsr-rail)}",
      ".dsr-step{display:flex;align-items:center;gap:8px;min-height:22px;min-width:0}",
      ".dsr-step code{font-family:var(--dsw-font-mono,ui-monospace,monospace);font-size:11.5px}",
      ".dsr-step-dot{flex:none;width:8px;height:8px;margin-left:-17px;border-radius:50%;corner-shape:round;background:var(--dsr-ok);box-shadow:0 0 0 2px var(--dsw-alias-bg-layer-1,#fff)}",
      ".dsr-step[data-state=running] .dsr-step-dot{background:var(--dsr-accent)}.dsr-step[data-state=failed] .dsr-step-dot{background:var(--dsr-error)}",
      ".dsr-step-meta{color:var(--dsr-muted);font-size:11px;font-variant-numeric:tabular-nums}",
      ".dsr-step[data-state=failed] .dsr-step-meta{color:var(--dsr-error)}",
      ".dsr-report{margin:4px 0;overflow-wrap:anywhere}.dsr-report ul{margin:2px 0 0;padding-left:18px}",
      ".dsr-child-tools{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:6px}",
      ".dsr-filter-chips{display:flex;flex-wrap:wrap;gap:6px;margin:2px 0 8px}",
      ".dsr-chip{display:inline-flex;align-items:center;gap:6px;min-height:28px;padding:2px 10px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1,#E1E1DD);background:transparent;color:var(--dsr-muted);font:inherit;font-size:12px;cursor:pointer}",
      ".dsr-chip:hover{color:var(--dsw-alias-label-primary,#222220);background:var(--dsw-alias-interactive-bg-hover,#EFEFEC)}",
      ".dsr-chip[aria-pressed=true]{background:var(--dsr-chip-on-bg);border-color:var(--dsr-chip-on-bg);color:var(--dsr-chip-on-fg);font-weight:600}",
      ".dsr-chip:disabled{opacity:.5;cursor:not-allowed}",
      ".dsr-chip-count{font-variant-numeric:tabular-nums}",
      ".dsr-chip:focus-visible,.dsr-child-toggle:focus-visible{outline:2px solid var(--dsr-ring);outline-offset:2px}",
      "@media (prefers-reduced-motion:reduce){.dsr-chevron{transition:none}.dsr-permissions>summary::after{transition:none}}",
      "@media (forced-colors:active){.dsr-chip[aria-pressed=true]{outline:2px solid CanvasText;outline-offset:1px}.dsr-step-dot,.dsr-child-dot{forced-color-adjust:none}}",
      ".dsr-child:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.08))}",
      ".dsr-child .dsr-name{display:block;font-size:13px;line-height:19px;font-weight:500}",
      ".dsr-child .dsr-sub{font-size:11.5px;line-height:16px}",
      ".dsr-child-dot{width:7px;height:7px;border-radius:50%;corner-shape:round;flex:none;background:var(--dsw-alias-label-secondary,#888);opacity:.8}",
      ".dsr-child-dot[data-state=failed]{background:var(--dsw-alias-state-error-primary,#b33);opacity:1}",
      // Terminado con su propio tono (antes era el mismo gris que «sin estado»). El estado también va en
      // texto: el color nunca es la única señal. En curso no hay punto: va la marca compartida.
      ".dsr-child-dot[data-state=completed]{background:var(--dsw-alias-state-success-primary,#2E7D4F);opacity:1}",
      ".dsr-child[data-state=failed]{box-shadow:inset 2px 0 0 var(--dsr-error)}",
      ".dsr-state{flex:none;font-size:11px;line-height:16px;padding:0 6px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1,#E1E1DD);color:var(--dsw-alias-label-secondary,#5F5F5B);white-space:nowrap}",
      ".dsr-state[data-state=running]{color:var(--dsr-accent-text);border-color:color-mix(in srgb,var(--dsr-accent) 45%,transparent)}",
      ".dsr-state[data-state=failed]{color:var(--dsr-error);border-color:color-mix(in srgb,var(--dsr-error) 45%,transparent)}",
      ".dsr-sr{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}",
      ".dsr-group-head:focus{outline:none}.dsr-group-head:focus-visible{outline:2px solid var(--dsr-ring);outline-offset:2px}",
      ".dsr-unavailable{flex:none;font-size:11.5px;color:var(--dsw-alias-label-secondary);cursor:help}",
      ".dsr-child[data-unavailable] .dsr-name{color:var(--dsw-alias-label-secondary)}",
      ".dsr-child-action{flex:none;border:1px solid var(--dsw-alias-border-l1,#E1E1DD);border-radius:6px;min-height:24px;padding:2px 9px;background:transparent;color:var(--dsw-alias-label-secondary,#666);font:inherit;font-size:12px;cursor:pointer}",
      ".dsr-child-action:hover{background:var(--dsw-alias-interactive-bg-hover,#EFEFEC);color:var(--dsw-alias-label-primary,#222220)}",
      ".dsr-child-delete{flex:none;display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;padding:0;border:1px solid var(--dsw-alias-border-l1,#E1E1DD);border-radius:7px;background:transparent;color:var(--dsw-alias-label-secondary,#888);font:inherit;font-size:12px;cursor:pointer}",
      ".dsr-child-delete:disabled,.dsr-child-action:disabled,.dsr-live-bulk button:disabled{opacity:.5;cursor:not-allowed}",
      // Botón masivo «armado»: el primer clic pide confirmar con texto y tono de peligro; el segundo borra.
      ".dsr-live-bulk button[data-armed=true]{color:var(--dsr-error);border-color:var(--dsr-error);font-weight:600}",
      ".dsr-child-delete:hover{color:var(--dsw-alias-state-error-primary,#b33);border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary,#b33) 45%,var(--dsw-alias-border-l1,#E1E1DD))}",
      ".dsr-live-bulk{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:8px 0 0}.dsr-live-bulk:empty{display:none}",
      ".dsr-live-bulk button{border:1px solid var(--dsw-alias-border-l1,#E1E1DD);border-radius:6px;min-height:24px;padding:1px 7px;background:transparent;color:var(--dsw-alias-label-secondary,#666);font:inherit;font-size:11px;cursor:pointer}",
      ".dsr-live-bulk button:hover:not(:disabled){color:var(--dsw-alias-label-primary,#222220);background:var(--dsw-alias-interactive-bg-hover,#EFEFEC)}",
      ".dsr-child-action:focus-visible,.dsr-child-delete:focus-visible,.dsr-live-bulk button:focus-visible,.dsr-toggle input:focus-visible,.dsr-permissions>summary:focus-visible,.dsr-footer:focus-visible{outline:2px solid var(--dsr-ring);outline-offset:2px}",
      ".dsr-catalog{border-top:1px solid var(--dsw-alias-border-l1,#E1E1DD);padding-top:12px;margin-top:16px}",
      ".dsr-permissions>summary{cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:12px;font-weight:550;padding:4px 0 12px;color:var(--dsw-alias-label-primary,#222220)}",
      ".dsr-permissions>summary::-webkit-details-marker{display:none}",
      ".dsr-permissions>summary>span:first-child{flex:1}",
      ".dsr-permissions>summary::after{content:'›';font-size:18px;line-height:16px;color:var(--dsw-alias-label-secondary);transform:rotate(0deg);transition:transform .12s ease}",
      ".dsr-permissions[open]>summary::after{transform:rotate(90deg)}",
      ".dsr-group{margin-bottom:6px}",
      ".dsr-group-head{display:flex;align-items:center;gap:8px;margin:10px 0 4px;font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary);min-width:0}",
      ".dsr-group-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}",
      ".dsr-group-alias{font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;flex:1}",
      ".dsr-mark{display:inline-flex;flex:none}",
      ".dsr-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:1px}",
      ".dsr-row{border-radius:8px;padding:0}",
      ".dsr-row:hover{background:var(--dsw-alias-interactive-bg-hover)}",
      ".dsr-line{display:flex;align-items:center;gap:8px;min-width:0}",
      ".dsr-choice{display:flex;align-items:center;gap:8px;cursor:pointer;flex:1;min-width:0;padding:5px 6px;border-radius:8px}",
      ".dsr-choice:has(input:disabled){cursor:not-allowed;opacity:.65}",
      ".dsr-choice input{flex:none;accent-color:var(--dsr-accent);width:15px;height:15px}",
      ".dsr-text{display:flex;flex-direction:column;min-width:0;flex:1}",
      ".dsr-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-primary)}",
      ".dsr-sub{font-size:11px;line-height:15px;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".dsr-availability{font-size:11px;line-height:15px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}",
      ".dsr-sub code,.dsr-details code{font-family:var(--dsw-font-mono,ui-monospace,monospace);font-size:11px}",
      ".dsr-badge{flex:none;font-size:11px;line-height:16px;padding:0 6px;border-radius:5px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary)}",
      ".dsr-group-head>.dsr-badge{margin-left:auto}",
      // Estado común del grupo, una sola vez bajo el encabezado (antes se repetía en cada fila).
      ".dsr-group-note{margin:0 0 2px 24px;font-size:11px;line-height:15px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}",
      ".dsr-group-note-warn{color:var(--dsr-error)}",
      ".dsr-more{all:unset;flex:none;cursor:pointer;width:22px;height:22px;border-radius:6px;display:inline-flex;align-items:center;justify-content:center;color:var(--dsw-alias-label-secondary);font-size:12px}",
      ".dsr-more:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}",
      ".dsr-more:focus-visible,.dsr-choice:focus-within,.dsr-help summary:focus-visible{outline:2px solid var(--dsr-ring);outline-offset:1px}",
      ".dsr-details{margin:0 6px 8px 29px;padding:6px 8px;border-radius:8px;background:var(--dsw-alias-bg-layer-1);display:grid;grid-template-columns:auto 1fr;gap:2px 10px;font-size:11px;line-height:16px}",
      ".dsr-details dt{color:var(--dsw-alias-label-secondary)}",
      ".dsr-details dd{margin:0;min-width:0;overflow-wrap:anywhere;color:var(--dsw-alias-label-secondary)}",
      ".dsr-note{grid-column:1/-1;margin:4px 0 0;color:var(--dsw-alias-label-secondary)}",
      ".dsr-error{color:var(--dsr-error);margin:4px 0 4px 29px;font-size:12px}",
      ".dsr-error-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:4px 0 4px 29px}.dsr-error-row .dsr-error{margin:0}",
      ".dsr-empty{color:var(--dsw-alias-label-secondary);margin:6px 0;font-size:12px;line-height:17px;max-width:52ch}",
      ".dsr-activity-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;flex-wrap:wrap;margin:0 0 6px}.dsr-activity-head .dsr-group-head{margin:0}",
      ".dsr-activity-status,.dsr-catalog-status{display:flex;align-items:center;gap:6px;color:var(--dsr-muted);font-size:12px;line-height:16px}",
      ".dsr-activity-status{margin:6px 0}.dsr-catalog-status[data-error]{color:var(--dsr-error)}",
      ".dsr-catalog>.dsr-error-row,.dsr-group[data-live]>.dsr-error-row{margin:0 0 8px}.dsr-error{overflow-wrap:anywhere}",
      ".dsr-help{margin-top:6px;font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary)}",
      ".dsr-help summary{cursor:pointer;color:var(--dsw-alias-label-secondary)}",
      ".dsr-help p{margin:4px 0 0}",
      ".dsr-head{display:flex;align-items:center;gap:8px;padding:12px 14px 0;min-width:0}",
      ".dsr-title{flex:1;min-width:0;margin:0;font-size:15px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".dsr-close{all:unset;cursor:pointer;flex:none;width:28px;height:28px;border-radius:8px;display:inline-flex;align-items:center;justify-content:center;color:var(--dsw-alias-label-secondary)}",
      ".dsr-close:hover{background:var(--dsw-alias-interactive-bg-hover)}",
      ".dsr-close:focus-visible{outline:2px solid var(--dsr-ring)}",
      ".dsr-modal{width:min(760px,100%);max-height:min(760px,84vh);display:flex;flex-direction:column;overflow:hidden;border-radius:16px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-specific-menu,var(--dsw-alias-bg-layer-1));box-shadow:0 16px 48px rgba(0,0,0,.2)}",
      ".dsr-modal-body{flex:1;min-height:0;display:flex;flex-direction:column;padding:12px 14px 14px}",
      ".dsr-overlay{position:fixed;inset:0;z-index:1200;background:rgba(18,18,16,.35);display:flex;align-items:flex-start;justify-content:center;padding:8vh 16px 16px}",
      "body[data-ds-dark-theme] .dsr-overlay{background:rgba(0,0,0,.5)}",
      ".dsr-footer{border:0;background:transparent;color:var(--dsw-alias-label-primary,inherit);cursor:pointer;white-space:nowrap;font:inherit;font-size:13px;transition:background-color .12s ease}",
      ".dsr-footer:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.06))}",
      "@media (max-width:560px){.dsr-modal{max-height:92vh}.dsr-overlay{padding:12px 8px}.dsr-badge{display:none}.dsr-group-head>.dsr-count{margin-left:auto}.dsr-details{margin-left:6px}.dsr-count{font-size:10px}.dsr-child .dsr-text{flex:1 1 calc(100% - 20px)}.dsr-child-details{margin-left:0}.dsr-group-head{flex-wrap:wrap}}",
      // Toques de 44 px en pantallas táctiles: los botones de fila medían 22 a 28 px.
      "@media (max-width:760px){.dsr-child-delete{width:44px;height:44px}.dsr-child-action,.dsr-live-bulk button{min-height:44px;padding:4px 12px}.dsr-child-toggle{width:44px;height:44px}.dsr-chip{min-height:44px;padding:4px 14px}.dsr-more,.dsr-close{width:44px;height:44px}}",
      "@media (pointer:coarse){.dsr-more,.dsr-close,.dsr-child-delete,.dsr-child-toggle{width:44px;height:44px}.dsr-chip{min-height:44px}.dsr-child-action,.dsr-live-bulk button,.dsr-choice,.dsr-toggle,.dsr-permissions>summary,.dsr-help summary{min-height:44px}.dsr-child-action,.dsr-live-bulk button{padding:4px 12px}.dsr-filters input[type=search]{height:44px}.dsr-help summary{display:flex;align-items:center}}",
      // Entrada suave MOTION 2: velo, modal, detalles y filtros en 150 ms.
      ".dsr-overlay{transition:opacity 150ms cubic-bezier(0.2,0,0,1),transform 150ms cubic-bezier(0.2,0,0,1)}",
      ".dsr-overlay{@starting-style{opacity:0}}",
      ".dsr-modal{transition:opacity 150ms cubic-bezier(0.2,0,0,1),transform 150ms cubic-bezier(0.2,0,0,1)}",
      ".dsr-modal{@starting-style{opacity:0;transform:translateY(4px)}}",
      ".dsr-details{transition:opacity 150ms cubic-bezier(0.2,0,0,1),transform 150ms cubic-bezier(0.2,0,0,1)}",
      ".dsr-details{@starting-style{opacity:0;transform:translateY(4px)}}",
      ".dsr-child-details{transition:opacity 150ms cubic-bezier(0.2,0,0,1),transform 150ms cubic-bezier(0.2,0,0,1)}",
      ".dsr-child-details{@starting-style{opacity:0;transform:translateY(4px)}}",
      ".dsr-chip{transition:opacity 150ms cubic-bezier(0.2,0,0,1),transform 150ms cubic-bezier(0.2,0,0,1)}",
      ".dsr-child-action:active,.dsr-child-delete:active,.dsr-close:active,.dsr-live-bulk button:active{transform:translateY(1px)}",
      "@media (prefers-reduced-motion: reduce){.dsr-overlay,.dsr-modal,.dsr-details,.dsr-child-details,.dsr-chip{transition:none;transform:none}}",
      "@media (prefers-reduced-motion: reduce){.dsr-footer,.dsr-child-action:active,.dsr-child-delete:active,.dsr-close:active,.dsr-live-bulk button:active{transition:none;transform:none}}",
      // Pregunta de select_subagent_model: solo la tarjeta que marca el potenciador de abajo.
      // 44 px de alto tocable y la tarjeta puede crecer en pantallas bajas; sin animación nueva.
      "section[data-dsr-route-question]{max-height:min(78vh,640px)}",
      "[data-dsr-route-question] button[role=radio]{min-height:44px}",
      "[data-dsr-route-question] button[role=radio]>span:last-child>span>span:last-child{color:var(--dsw-alias-label-secondary)}",
      ".dsr-route-search{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;padding:10px 12px 0}",
      ".dsr-route-search label{font-size:12px;line-height:16px;color:var(--dsw-alias-label-secondary);cursor:pointer}",
      ".dsr-route-search input{flex:1 1 170px;min-width:0;height:36px;padding:0 10px;border:1px solid var(--dsw-alias-border-l3);border-radius:9px;background:var(--dsw-specific-input-major,var(--dsw-alias-bg-base));color:inherit;font:inherit;font-size:13px}",
      ".dsr-route-search input:focus-visible{outline:2px solid var(--dsr-ring);outline-offset:1px}",
      ".dsr-route-status{flex-basis:100%;margin:0;font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary)}",
      "@media (max-width:720px){section[data-dsr-route-question]{max-height:min(85dvh,640px)}.dsr-route-search{padding:10px 8px 0}.dsr-route-search input{min-height:44px}}",
    ].join("");

    const FOCUSABLE = "button:not(:disabled),input:not(:disabled),summary,[href],select:not(:disabled),textarea:not(:disabled),[tabindex]:not([tabindex='-1'])";

    function focusEl(el) {
      if (!el || typeof el.focus !== "function") return;
      try { el.focus({ preventScroll: true }); } catch (_) { el.focus(); }
    }

    /** ¿Está el control dentro de un `<details>` cerrado? Esos controles no son visibles. */
    function isInClosedDetails(el) {
      if (!el) return false;
      // Recorrido a mano: el <summary> de un details cerrado SÍ es visible
      // (es el control que lo abre); solo lo demás del details está oculto.
      let node = el;
      while (node) {
        const tag = typeof node.tagName === "string" ? node.tagName.toLowerCase() : "";
        if (tag === "summary") return false;
        if (tag === "details") return node.open === false;
        node = node.parentNode || node.parentElement || null;
      }
      try {
        if (typeof el.closest === "function") {
          const details = el.closest("details");
          if (details) return !details.open;
        }
      } catch { /* sin DOM */ }
      return false;
    }

    /** ¿Se puede enfocar este control ahora mismo (visible, sin details cerrado)? */
    function isVisibleControl(el) {
      if (!el || el.disabled) return false;
      if (isInClosedDetails(el)) return false;
      try {
        if (typeof document !== "undefined" && el === document.activeElement) return true;
      } catch { /* sin DOM */ }
      return el.offsetParent !== null;
    }

    /**
     * Primer control a enfocar al abrir: el marcado, o el primer visible.
     * Nunca un control dentro de un `<details>` cerrado (p. ej. la búsqueda
     * con hijos activos). Devuelve null si no hay ninguno visible.
     */
    function initialFocusTarget(panel) {
      if (!panel || typeof panel.querySelector !== "function") return null;
      let tagged = null;
      try { tagged = panel.querySelector("[data-initial-focus]"); } catch { tagged = null; }
      if (isVisibleControl(tagged)) return tagged;
      let controls = [];
      try { controls = typeof panel.querySelectorAll === "function" ? Array.from(panel.querySelectorAll(FOCUSABLE)) : []; } catch { controls = []; }
      for (const el of controls) if (isVisibleControl(el)) return el;
      return null;
    }

    /**
     * Esc + focus trap for the modal.
     *
     * The handler lives on `window` rather than on the panel, so Escape works
     * from the search input, the list, an open disclosure and the backdrop
     * alike: the failure mode where the modal could not be dismissed.
     */
    function createModalKeyHandler(controller, getPanel) {
      return function onKeyDown(event) {
        if (!event || event.isComposing) return;
        if (event.key === "Escape") {
          if (typeof event.preventDefault === "function") event.preventDefault();
          if (typeof event.stopPropagation === "function") event.stopPropagation();
          controller.close();
          return;
        }
        if (event.key !== "Tab") return;
        const panel = getPanel();
        if (!panel || typeof panel.querySelectorAll !== "function") return;
        const items = Array.from(panel.querySelectorAll(FOCUSABLE)).filter((el) => isVisibleControl(el));
        if (items.length === 0) { event.preventDefault(); return; }
        const first = items[0];
        const last = items[items.length - 1];
        const current = typeof document !== "undefined" ? document.activeElement : null;
        const inside = current && typeof panel.contains === "function" && panel.contains(current);
        if (event.shiftKey && (current === first || !inside)) { event.preventDefault(); focusEl(last); }
        else if (!event.shiftKey && (current === last || !inside)) { event.preventDefault(); focusEl(first); }
      };
    }

    function makeOverlay(controller, sessions, getConnectAction) {
      return function SubagentsOverlay() {
        const state = React.useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
        const panelRef = React.useRef(null);
        const restoreRef = React.useRef(null);
        const open = state.open;
        React.useEffect(() => {
          if (!open) return undefined;
          if (typeof document !== "undefined") restoreRef.current = document.activeElement;
          return () => {
            const el = restoreRef.current;
            restoreRef.current = null;
            if (typeof controller.consumeSkipRestoreFocus === "function" && controller.consumeSkipRestoreFocus()) return;
            if (el && el.isConnected !== false) focusEl(el);
          };
        }, [open]);
        React.useEffect(() => {
          if (!open) return undefined;
          const onKeyDown = createModalKeyHandler(controller, () => panelRef.current);
          window.addEventListener("keydown", onKeyDown);
          const frame = setTimeout(() => {
            const panel = panelRef.current;
            if (!panel) return;
            focusEl(initialFocusTarget(panel));
          }, 0);
          return () => { clearTimeout(frame); window.removeEventListener("keydown", onKeyDown); };
        }, [open]);
        if (!open) return null;
        return h("div", {
          className: "dsr-overlay",
          role: "dialog",
          "aria-modal": "true",
          "aria-label": "Tus subagentes",
          onMouseDown: (event) => { if (event.target === event.currentTarget) controller.close(); },
        },
          h("div", { className: "dsr-modal", ref: panelRef },
            h("header", { className: "dsr-head" },
              h("h2", { className: "dsr-title" }, "Tus subagentes"),
              h("button", {
                type: "button",
                className: "dsr-close",
                "aria-label": "Cerrar",
                title: "Cerrar (Esc)",
                onClick: () => controller.close(),
              }, "✕")),
            h("div", { className: "dsr-modal-body" }, h(Panel, { controller, sessions, onConnectProvider: getConnectAction?.(() => controller.close()) }))));
      };
    }

    // Subagentes vivos: navegación real al subchat de un hijo con APIs del host.

    /**
     * Resolve a navigable target for a child session.
     * @param {object} sessions - the sessions service.
     * @param {string} childId - the child session id.
     * @returns {{childId:string, address:*}|null} target, or null if not navigable.
     */
    function resolveChild(sessions, childId) {
      if (sessions === undefined || sessions === null) return null;
      if (typeof childId !== "string" || childId === "") return null;
      if (typeof sessions.subagentAddress === "function") {
        try {
          const address = sessions.subagentAddress(childId);
          if (address !== undefined && address !== null) return { childId, address };
        } catch (error) {
          // A host lookup failure is not a navigation target; fall through to the
          // listed-session check rather than throwing into render.
        }
      }
      let snapshot;
      try {
        snapshot = typeof sessions.list === "function" ? sessions.list() : sessions.list;
      } catch (error) {
        return null;
      }
      let value;
      try { value = snapshot && typeof snapshot.getSnapshot === "function" ? snapshot.getSnapshot() : snapshot; }
      catch (error) { return null; }
      if (value && value.subagentsByParent && typeof value.subagentsByParent === "object") {
        for (const [parentSessionId, group] of Object.entries(value.subagentsByParent)) {
          const entry = Array.isArray(group?.entries) ? group.entries.find((e) => e && e.kind === "child" && e.id === childId) : undefined;
          if (entry) {
            return { childId, address: { parentSessionId, childSessionId: childId, mode: entry.mode === "continuable" ? "continuable" : "one-shot" } };
          }
        }
      }
      if (value && value.byId && value.byId[childId]) return { childId, address: undefined };
      return null;
    }

    /**
     * Open the subchat of a child using the host's own navigation API.
     * @param {object} sessions - the sessions service.
     * @param {object} target - a target from {@link resolveChild}.
     * @returns {boolean} whether navigation was actually invoked.
     */
    function openChild(sessions, target) {
      if (sessions === null || sessions === undefined) return false;
      if (target === null || target === undefined) return false;
      if (typeof target.childId !== "string" || target.childId === "") return false;
      if (target.address !== undefined && typeof sessions.openSubagent === "function") {
        sessions.openSubagent(target.address);
        return true;
      }
      if (typeof sessions.openSession === "function") {
        sessions.openSession(target.childId);
        return true;
      }
      if (typeof sessions.open === "function") {
        sessions.open(target.childId);
        return true;
      }
      return false;
    }

    /** Resolve an exact listed session without asking the subagent address resolver. */
    function resolveListedSession(sessions, sessionId) {
      if (!sessions || typeof sessionId !== "string" || !sessionId) return null;
      let snapshot;
      try { snapshot = typeof sessions.list === "function" ? sessions.list() : sessions.list; }
      catch (error) { return null; }
      let value;
      try { value = snapshot && typeof snapshot.getSnapshot === "function" ? snapshot.getSnapshot() : snapshot; }
      catch (error) { return null; }
      return value?.byId?.[sessionId] ? { childId: sessionId, address: undefined } : null;
    }

    /** Read live child rows and preserve lookup failures for the UI. */
    function readLiveChildren(sessions) {
      if (sessions == null) return { children: [], error: "", pending: true };
      let snapshot;
      try { snapshot = typeof sessions.list === "function" ? sessions.list() : sessions.list; }
      catch (error) { return { children: [], error: error?.message || "No se pudieron leer las sesiones de subagentes." }; }
      let value;
      try { value = snapshot && typeof snapshot.getSnapshot === "function" ? snapshot.getSnapshot() : snapshot; }
      catch (error) { return { children: [], error: error?.message || "No se pudo leer el estado de las sesiones." }; }
      if (value == null) return { children: [], error: "", pending: true };
      if (!value.byId) return { children: [], error: "La lista de sesiones no está disponible." };
      const rows = Array.isArray(value.ids) ? value.ids.map((id) => value.byId[id]).filter(Boolean) : Object.values(value.byId);
      const parentOf = row => typeof row?.parentId === "string" ? row.parentId : typeof row?.parentSessionId === "string" ? row.parentSessionId : null;
      const children = rows.filter((row) => row && (row.origin === "subagent" || parentOf(row) !== null));
      // El host ya no lista a los hijos como filas: los publica en `subagentsByParent[padre].entries`
      // ({ kind: "child", id, mode, label, activity }). Sin esto «En esta conversación» quedaba vacío.
      const seenChild = new Set(children.map((row) => row.id));
      const catalogs = value.subagentsByParent && typeof value.subagentsByParent === "object" ? { ...value.subagentsByParent } : {};
      // En 0.3 el catálogo de cada padre llega como proyección (`projectionsBySession[padre].values.subagentCatalog`).
      for (const [parentId, projection] of Object.entries(value.projectionsBySession || {})) {
        const list = projection?.values?.subagentCatalog;
        if (catalogs[parentId] || !Array.isArray(list)) continue;
        catalogs[parentId] = { entries: list.map((item) => ({ ...item, kind: "child", activity: value.byId[item?.id]?.running === true ? "running" : "inactive" })) };
      }
      for (const [parentId, catalog] of Object.entries(catalogs)) {
        const entries = catalog && Array.isArray(catalog.entries) ? catalog.entries : [];
        for (const entry of entries) {
          if (!entry || entry.kind !== "child" || typeof entry.id !== "string" || seenChild.has(entry.id)) continue;
          seenChild.add(entry.id);
          const listed = value.byId[entry.id];
          children.push({
            ...(listed || {}),
            id: entry.id,
            parentId,
            origin: "subagent",
            ...(typeof entry.label === "string" && entry.label.trim() ? { label: entry.label.trim() } : {}),
            running: entry.activity === "running",
            mode: entry.mode,
          });
        }
      }
      // Los padres que solo aparecen en el catálogo también cuentan para recorrer el árbol.
      for (const child of children) if (!value.byId[child.id]) value = { ...value, byId: { ...value.byId, [child.id]: child } };
      // Session lists can contain several independent trees in one workspace.
      // When the host names the current session, keep only its root and descendants.
      const current = currentSessionOf(sessions);
      // Sin saber qué chat está abierto no se listan los de todos: «Borrar todos» los alcanzaba.
      if (!current && typeof sessions.currentId === "function") return { children: [], error: "" };
      if (current) {
        if (!value.byId[current]) return { children: [], error: "La sesión actual no aparece en la lista disponible." };
        let rootId = current;
        const seen = new Set();
        while (!seen.has(rootId)) {
          seen.add(rootId);
          const parent = parentOf(value.byId[rootId]);
          if (!parent || !value.byId[parent]) break;
          rootId = parent;
        }
        const inTree = row => {
          let parent = parentOf(row);
          const visited = new Set();
          while (parent && !visited.has(parent)) {
            if (parent === rootId) return true;
            visited.add(parent);
            parent = parentOf(value.byId[parent]);
          }
          return false;
        };
        return { children: children.filter(inTree), error: "", rootId };
      }
      return { children, error: "" };
    }
    function liveChildren(sessions) { return readLiveChildren(sessions).children; }

    /** Id del chat abierto, o null. En 0.3 la lista ya no trae `current`: lo dice `uiWorkspace` (ver la fachada). */
    function currentSessionOf(sessions) {
      try {
        const known = typeof sessions?.currentId === "function" ? sessions.currentId() : undefined;
        if (typeof known === "string" && known) return known;
        const list = sessions && (typeof sessions.list === "function" ? sessions.list() : sessions.list);
        const value = list && typeof list.getSnapshot === "function" ? list.getSnapshot() : list;
        return typeof value?.current === "string" ? value.current : null;
      } catch { return null; }
    }

    /** Última etiqueta `subagent/catalog` del hijo, hacia atrás. `null` si no está o no se puede leer así. */
    function catalogLabelFromSession(session, childId) {
      const labelOf = (event) => event?.type === "subagent/catalog" && event.data?.childId === childId
        && typeof event.data?.label === "string" && event.data.label.trim() ? event.data.label.trim() : "";
      if (typeof session?.eventAt === "function" && Number.isSafeInteger(session.seq)) {
        for (let seq = session.seq - 1; seq >= 0; seq--) {
          const event = session.eventAt(seq);
          if (!event) break;
          const label = labelOf(event);
          if (label) return label;
        }
        return null;
      }
      const events = session?.snapshotEvents?.();
      if (!Array.isArray(events)) return null;
      for (let i = events.length - 1; i >= 0; i--) {
        const label = labelOf(events[i]);
        if (label) return label;
      }
      return null;
    }

    /** Prefer the immutable task label recorded by the parent when the session title is generic. */
    function childTaskLabel(sessions, child) {
      if (typeof child?.label === "string" && child.label.trim()) return child.label.trim();
      const parentId = typeof child?.parentId === "string" ? child.parentId : typeof child?.parentSessionId === "string" ? child.parentSessionId : null;
      if (!parentId || typeof sessions?.binding !== "function") return null;
      try {
        const parentSession = sessions.binding(parentId)?.session;
        const fromTail = catalogLabelFromSession(parentSession, child.id);
        if (fromTail) return fromTail;
        // Some host session bindings expose the same catalog as a projection.
        const projection = parentSession?.projections?.faceOf?.("subagentCatalog");
        const entries = projection?.getSnapshot?.();
        const entry = Array.isArray(entries) ? entries.find((item) => item?.id === child.id) : null;
        return typeof entry?.label === "string" && entry.label.trim() ? entry.label.trim() : null;
      } catch { return null; }
    }

    const dismissedChildIds = new Set();
    /** Texto visible del estado de un hijo; el punto de color solo lo acompaña. */
    const CHILD_STATE_LABELS = Object.freeze({ running: "En curso", failed: "Falló", completed: "Terminado", idle: "" });
    /** Clases de error que `/retry-agent` acepta (`retry-agent.js:RETRYABLE_CLASSES`); el resto no se reintenta. */
    const RETRYABLE_ERROR_CLASSES = Object.freeze(["timeout", "inactivity", "overloaded"]);
    /** Cuánto queda armado un botón masivo destructivo esperando el segundo clic. */
    const BULK_CONFIRM_MS = 4000;
    /** Filtros por estado de «En esta conversación» (orden de los botones). */
    const CHILD_FILTERS = Object.freeze([
      { id: "all", label: "Todos" },
      { id: "running", label: "En curso" },
      { id: "failed", label: "Fallidos" },
      { id: "completed", label: "Terminados" },
    ]);
    /** Pasos de la línea de tiempo que muestra una fila expandida. */
    const TIMELINE_SHOWN = 8;

    const deletionBatches = new Map();
    function deleteLiveSubagents(payload, onDone) {
      const key = JSON.stringify(payload || {});
      if (deletionBatches.has(key)) return deletionBatches.get(key);
      const task = Promise.resolve().then(async () => {
        try {
          if (typeof fetch !== "function") throw new Error("El servicio de borrado no está disponible.");
          const response = await fetch("/api/dsh-subagent-routing/subagents/delete", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: key,
          });
          if (!response?.ok) throw new Error("No se pudo borrar el subagente (HTTP " + (response?.status ?? "desconocido") + ").");
          const reply = await response.json();
          if (reply?.type !== "server-response") throw new Error("El servidor devolvió una respuesta de borrado inválida.");
          if (reply?.result?.ok !== true) throw new Error(reply?.result?.error?.message || "El servidor rechazó el borrado.");
          const value = reply.result.value;
          if (!Array.isArray(value?.deletedIds) || value.deletedIds.some((id) => typeof id !== "string" || !id)) throw new Error("El servidor no confirmó qué subagentes se borraron.");
          for (const id of value.deletedIds) dismissedChildIds.add(id);
          const pendingIds = Array.isArray(payload?.ids) ? payload.ids.filter((id) => !value.deletedIds.includes(id)) : [];
          if ((value.deletedIds.length > 0 || pendingIds.length === 0) && typeof onDone === "function") onDone();
          if (pendingIds.length > 0) throw new Error("El servidor no confirmó el borrado de " + pendingIds.length + " subagente(s); siguen en la lista.");
          return value;
        } finally { deletionBatches.delete(key); }
      });
      deletionBatches.set(key, task);
      return task;
    }

    /** Resumen del historial visible: terminados y fallidos acumulados (sin tocar los activos). */
    function historySummaryOf(children) {
      const list = Array.isArray(children) ? children : [];
      let finished = 0;
      let failed = 0;
      let active = 0;
      for (const child of list) {
        const { dotState } = childStatusOf(child);
        if (dotState === "running") active += 1;
        else if (dotState === "failed") failed += 1;
        else finished += 1;
      }
      return { active, finished, failed, accumulated: finished + failed };
    }

    /** Padre declarado de un hijo (`parentId` o `parentSessionId`), o null. */
    function childParentId(child) {
      return typeof child?.parentId === "string" ? child.parentId : typeof child?.parentSessionId === "string" ? child.parentSessionId : null;
    }

    /** Estado del hijo tal como lo informa el host: texto crudo y estado normalizado del punto. */
    function childStatusOf(child) {
      const explicit = typeof child?.status === "string" ? child.status : typeof child?.state === "string" ? child.state : null;
      const explicitLower = typeof explicit === "string" ? explicit.toLowerCase() : "";
      const explicitFailed = explicitLower.includes("fall") || explicitLower.includes("error") || explicitLower === "failed";
      // Un estado terminal explícito manda sobre `running:false`: el catálogo de hijos puede traer
      // { running: false, status: "failed" } y no debe mostrar «Inactivo» ni ocultar el fallo.
      const status = child?.running === true ? "En curso" : explicitFailed ? explicit : child?.running === false ? "Inactivo" : explicit;
      const lower = typeof status === "string" ? status.toLowerCase() : "";
      const dotState = child?.running === true || lower.includes("curso") || lower === "running"
        ? "running"
        : lower.includes("fall") || lower.includes("error") || lower === "failed"
          ? "failed"
          : lower === "inactivo" || lower.includes("complet") || lower === "done"
            ? "completed"
            : "idle";
      // running:false solo dice que el turno acabó, no que haya salido bien: rótulo y punto quedan neutros.
      const quiet = dotState === "completed" && lower === "inactivo";
      return { status, dotState, stateLabel: quiet ? "Turno terminado" : CHILD_STATE_LABELS[dotState], quiet };
    }

    /** Ruta, modelo y esfuerzo de un hijo, en una línea («proveedor / modelo · Razonamiento Alto»). */
    function childRouteDetail(child, controller, { status, dotState }) {
      const projection = child.projectionValues && typeof child.projectionValues === "object" ? child.projectionValues : {};
      const modelSelection = projection.modelSelection && typeof projection.modelSelection === "object" ? projection.modelSelection : {};
      const lastUsed = modelSelection.lastUsed && typeof modelSelection.lastUsed === "object" ? modelSelection.lastUsed : null;
      const next = modelSelection.next && typeof modelSelection.next === "object" ? modelSelection.next : null;
      const projectedRoute = lastUsed || next;
      const directProvider = typeof projectedRoute?.provider === "string" ? projectedRoute.provider : typeof child.provider === "string" ? child.provider : null;
      const directModel = typeof projectedRoute?.model === "string" ? projectedRoute.model : typeof child.model === "string" ? child.model : null;
      const toolName = typeof child.toolName === "string" ? child.toolName : typeof child.tool === "string" ? child.tool : null;
      const fixed = toolName && controller && typeof controller.getFixedRoute === "function" ? controller.getFixedRoute(toolName) : null;
      const provider = directProvider || fixed?.provider;
      const model = directModel || fixed?.model;
      const effort = projectedRoute
        ? typeof projectedRoute.reasoningEffort === "string" ? projectedRoute.reasoningEffort : typeof projectedRoute.reasoning_effort === "string" ? projectedRoute.reasoning_effort : null
        : typeof child.reasoningEffort === "string" ? child.reasoningEffort : typeof child.reasoning_effort === "string" ? child.reasoning_effort : fixed?.reasoningEffort;
      const effortLabels = { none: "Ninguno", minimal: "Mínimo", low: "Bajo", medium: "Medio", high: "Alto", xhigh: "Muy alto", max: "Máximo", ultra: "Ultra" };
      const effortLabel = typeof effort === "string" ? effortLabels[effort.toLowerCase()] || effort : null;
      const modelDetail = provider && model ? `${provider} / ${model}${!lastUsed && next ? " · configurado para el próximo turno" : ""}` : null;
      return [modelDetail, effortLabel ? `Razonamiento ${effortLabel}${!lastUsed ? " (configurado)" : ""}` : lastUsed ? "Razonamiento no informado" : fixed && fixed.reasoningEffort === null ? "Razonamiento no fijado en el perfil" : null, dotState !== "idle" ? null : status || "Estado no disponible"].filter(Boolean).join(" · ");
    }

    /** «hace 12 s» respecto del primer paso; los pasos sin hora no muestran tiempo. */
    function timelineOffset(item, startAt) {
      if (!Number.isFinite(item?.at) || !Number.isFinite(startAt)) return "";
      return "+" + formatElapsed(Math.max(0, item.at - startAt));
    }

    /** Detalle expandible: progreso, línea de tiempo e informe final (archivos, pruebas, pendientes). */
    function renderChildDetails({ id, progress, copyState, onCopy, running }) {
      const timeline = Array.isArray(progress?.timeline) ? progress.timeline.slice(-TIMELINE_SHOWN) : [];
      const startAt = Array.isArray(progress?.timeline) && progress.timeline.length ? progress.timeline[0].at : undefined;
      const report = progress?.report;
      const rows = [];
      if (progress) {
        rows.push(["Tiempo", formatElapsed(progress.elapsedMs)]);
        rows.push(["Llamadas", String(progress.toolCount || 0)]);
        if (progress.running) rows.push(["Ahora", progress.currentTool || "Pensando"]);
        else {
          rows.push(["Tokens", typeof progress.tokens === "number" ? formatTokens(progress.tokens) : "Sin datos"]);
          rows.push(["Costo", typeof progress.costUsd === "number" ? "$" + progress.costUsd.toFixed(4) : "Sin precio"]);
        }
      }
      return h("div", { className: "dsr-child-details", id: "dsr-child-details-" + id, role: "region", "aria-label": "Detalles del subagente" },
        !progress ? h("p", { className: "dsr-note" }, "Sin datos de progreso: este hijo no pasó por esta sesión de DSH o todavía no informó nada.") : null,
        rows.length ? h("dl", { className: "dsr-details dsr-child-facts" }, rows.map(([term, value]) => h(React.Fragment, { key: term }, h("dt", null, term), h("dd", null, value)))) : null,
        timeline.length ? h("ol", { className: "dsr-timeline", "aria-label": "Línea de tiempo del subagente" },
          timeline.map((item, index) => {
            const state = item.endedAt === undefined ? "running" : item.ok === false ? "failed" : "completed";
            const stateText = state === "running" ? "en curso" : state === "failed" ? "con error" : "lista";
            return h("li", { key: index + ":" + item.tool, className: "dsr-step", "data-state": state },
              h("span", { className: "dsr-step-dot", "aria-hidden": "true" }),
              h("code", null, item.tool),
              h("span", { className: "dsr-step-meta" }, [timelineOffset(item, startAt), stateText].filter(Boolean).join(" · ")));
          })) : null,
        report?.filesChanged?.length ? h("p", { className: "dsr-report" }, h("strong", null, "Archivos: "), report.filesChanged.join(", ")) : null,
        report ? h("p", { className: "dsr-report" }, h("strong", null, "Pruebas: "), report.tests?.length ? testSummary(report) : report.commandCount > 0 ? "ninguna (" + report.commandCount + (report.commandCount === 1 ? " comando)" : " comandos)") : "ninguna") : null,
        report?.pending?.length ? h("div", { className: "dsr-report" }, h("strong", null, "Pendientes:"), h("ul", null, report.pending.map((line, index) => h("li", { key: index }, line)))) : null,
        !running ? h("div", { className: "dsr-child-tools" },
          h("button", { type: "button", className: "dsr-child-action", onClick: onCopy, disabled: copyState === "copying", "aria-busy": copyState === "copying" }, copyState === "copied" ? "Copiado" : "Copiar resultado"),
          copyState && copyState !== "copying" && copyState !== "copied" ? h("span", { role: "alert", className: "dsr-error" }, copyState) : null) : null);
    }

    /** Pruebas del hijo con su resultado; un informe viejo sin resultados deja solo los comandos. */
    function testSummary(report) {
      if (!Array.isArray(report.testResults)) return report.tests.join(" · ");
      return report.testResults.map((run) => run.command + " (" + (run.status === "passed" ? "aprobada"
        : run.status === "failed" ? "falló" + (typeof run.exitCode === "number" ? ", código " + run.exitCode : "")
          : "resultado desconocido") + ")").join(" · ");
    }

    /** Copia texto al portapapeles del navegador; falla con un mensaje en español si no se puede. */
    async function copyText(text) {
      const clipboard = typeof navigator !== "undefined" ? navigator?.clipboard : undefined;
      if (!clipboard || typeof clipboard.writeText !== "function") throw new Error("El navegador no deja copiar desde aquí.");
      await clipboard.writeText(text);
    }

    /** Botones de una fila: abrir, chat padre, reintentar y borrar. */
    function renderChildActions({ target, parentTarget, parentId, dotState, retryable, retrying, deleting, open, retry, remove }) {
      return [
        target === null
          ? h("span", { key: "na", className: "dsr-unavailable", title: "CLDESH no tiene este chat entre sus sesiones abiertas: no se puede abrir desde aquí." }, "No disponible")
          : h("button", { key: "open", type: "button", className: "dsr-child-action", onClick: () => open(target), title: "Abrir el subchat de este subagente" }, "Abrir"),
        parentTarget ? h("button", { key: "parent", type: "button", className: "dsr-child-action", onClick: () => open(parentTarget), title: "Abrir la sesión padre" }, "Chat padre") : null,
        // `/retry-agent` solo retoma un fallo por tiempo límite, inactividad o saturación (503) en el
        // hijo directo: en cualquier otro caso el botón daba un error garantizado.
        parentId && retryable && dotState !== "running" && target !== null ? h("button", { key: "retry", type: "button", className: "dsr-child-action", onClick: retry, disabled: retrying || deleting, "aria-busy": retrying, title: "Reintentar el turno que falló por tiempo límite, inactividad o saturación (503)" }, "Reintentar") : null,
        target !== null ? h("button", {
          key: "delete",
          type: "button",
          className: "dsr-child-delete",
          onClick: remove,
          disabled: deleting,
          "aria-busy": deleting,
          title: dotState === "running" ? "Detener y borrar este subagente" : "Borrar este subagente",
          "aria-label": dotState === "running" ? "Detener y borrar este subagente" : "Borrar este subagente",
        }, deleting ? "…" : dotState === "running" ? "■" : "✕") : null,
      ];
    }

    /** One live child row with a real "Abrir" and "Borrar" action. */
    function ChildRow({ child, sessions, controller, onDelete, onClose }) {
      const target = resolveChild(sessions, child.id);
      const parentId = childParentId(child);
      // «Chat padre» solo si el padre es otro chat: en «En esta conversación» casi siempre es el chat abierto,
      // y el botón se repetía en cada fila sin llevar a ningún lado nuevo.
      const parentTarget = parentId && parentId !== currentSessionOf(sessions) ? resolveListedSession(sessions, parentId) : null;
      const [error, setError] = React.useState("");
      const [deleting, setDeleting] = React.useState(false);
      const deletePending = React.useRef(false);
      const [retrying, setRetrying] = React.useState(false);
      const [retryNotice, setRetryNotice] = React.useState("");
      const retryPending = React.useRef(false);
      const [expanded, setExpanded] = React.useState(false);
      const [copyState, setCopyState] = React.useState("");
      // Temporizador de la confirmación «Copiado»: se cancela al desmontar para no escribir estado
      // en una tarjeta que ya no está.
      const copyTimer = React.useRef(undefined);
      React.useEffect(() => () => {
        if (copyTimer.current !== undefined) { clearTimeout(copyTimer.current); copyTimer.current = undefined; }
      }, []);
      const progress = React.useSyncExternalStore(progressFeed.subscribe, () => progressFeed.get(child.id), () => progressFeed.get(child.id));
      const { status, dotState, stateLabel, quiet } = childStatusOf(child);
      const retry = async () => {
        if (retryPending.current) return;
        retryPending.current = true; setRetrying(true); setError(""); setRetryNotice("");
        try { setRetryNotice(await controller.retryChild(parentId, child.id)); }
        catch (cause) { setError(cause?.message || "No se pudo reintentar."); }
        finally { retryPending.current = false; setRetrying(false); }
      };
      const remove = async () => {
        if (deletePending.current) return;
        deletePending.current = true;
        setDeleting(true);
        setError("");
        try { await deleteLiveSubagents({ ids: [child.id], status: dotState === "running" ? "active" : undefined }, onDelete); }
        catch (cause) { setError(cause?.message || "No se pudo borrar esta sesión."); }
        finally { deletePending.current = false; setDeleting(false); }
      };
      const copy = async () => {
        setCopyState("copying");
        try {
          await copyText(await progressFeed.resultOf(child.id));
          setCopyState("copied");
          // «Copiado» es una confirmación, no un estado permanente: sin esto el botón se quedaba así
          // para siempre y una segunda copia no daba señal de haber funcionado.
          if (copyTimer.current !== undefined) clearTimeout(copyTimer.current);
          copyTimer.current = setTimeout(() => { copyTimer.current = undefined; setCopyState(""); }, 2000);
        } catch (cause) {
          setCopyState(cause?.message || "No se pudo copiar el resultado.");
        }
      };
      const open = (target) => {
        try {
          if (!openChild(sessions, target)) { setError("No se pudo abrir esta sesión."); return; }
          setError("");
          if (typeof onClose === "function") onClose();
          controller?.close?.({ restoreFocus: false });
        } catch (cause) { setError(cause?.message || "No se pudo abrir esta sesión."); }
      };
      const label = childTaskLabel(sessions, child) || child.title || child.name || child.id;
      const detail = childRouteDetail(child, controller, { status, dotState });
      const progressLine = describeProgress(progress);
      const detailsId = "dsr-child-details-" + child.id;
      return h("li", { className: "dsr-child", title: child.id, "data-state": dotState, "data-expanded": expanded ? "true" : undefined, "data-unavailable": target === null ? "true" : undefined },
        dotState === "running"
          ? h("span", { className: "cldesh-ui-spinner", "data-dsh-child-spin": "", "aria-hidden": "true" })
          : h("span", { className: "dsr-child-dot", "data-state": quiet ? "quiet" : dotState, "aria-hidden": "true" }),
        h("span", { className: "dsr-text" },
          h("span", { className: "dsr-name", title: label }, label),
          h("span", { className: "dsr-sub" }, detail),
          progressLine ? h("span", { className: "dsr-progress", "data-state": dotState, title: progressLine }, progressLine) : null),
        // Estado en texto y no solo en el color del punto (WCAG 1.4.1); «sin estado» no agrega ruido.
        stateLabel ? h("span", { className: "dsr-state", "data-state": dotState }, stateLabel) : null,
        ...renderChildActions({ target, parentTarget, parentId, dotState, retryable: RETRYABLE_ERROR_CLASSES.includes(progress?.error?.class), retrying, deleting, open, retry, remove }),
        // Sin chat abrible ni datos de progreso no hay nada que expandir: no se ofrece un control vacío.
        target === null && !progress ? null : h("button", {
          type: "button",
          className: "dsr-child-toggle",
          "aria-expanded": expanded ? "true" : "false",
          "aria-controls": detailsId,
          onClick: () => setExpanded((value) => !value),
          title: expanded ? "Ocultar detalles" : "Ver progreso, línea de tiempo e informe",
          "aria-label": (expanded ? "Ocultar detalles de " : "Ver detalles de ") + label,
        }, h("span", { className: "dsr-chevron", "aria-hidden": "true" }, "›")),
        expanded ? renderChildDetails({ id: child.id, progress, copyState, onCopy: copy, running: dotState === "running" }) : null,
        retryNotice ? h("span", { role: "status", className: "dsr-sub" }, retryNotice) : null,
        error ? h("span", { role: "alert", className: "dsr-error" }, error) : null);
    }

    /** Botones masivos (detener activos, limpiar terminados, borrar todos) con su confirmación. */
    function renderBulkActions({ activeIds, finishedIds, visibleChildren, history, armed, deleting, disarm, confirmThenRemove, remove, parentId }) {
      const armedKeys = (key) => (event) => {
        // Mantener Enter repetiría el clic: la repetición armaría y confirmaría sola.
        if (event.key === "Enter" && event.repeat) return void event.preventDefault();
        if (armed !== key || event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        disarm();
      };
      return h("span", { className: "dsr-live-bulk", role: "group", "aria-label": "Limpiar subagentes de esta conversación" },
        activeIds.length > 0 ? h("button", {
          type: "button",
          className: "dsr-live-bulk-btn",
          "data-variant": "danger",
          "data-armed": armed === "active" ? "true" : undefined,
          onClick: (event) => confirmThenRemove("active", { status: "active", ids: activeIds }, event),
          onKeyDown: armedKeys("active"),
          onBlur: armed === "active" ? disarm : undefined,
          disabled: deleting,
          "aria-busy": deleting,
          title: armed === "active" ? "Pulsa otra vez para detener y borrar" : `Detener y borrar subagentes activos (${activeIds.length})`,
        }, armed === "active" ? `¿Detener ${activeIds.length}? Confirmar` : `Detener activos (${activeIds.length})`) : null,
        finishedIds.length > 0 ? h("button", {
          type: "button",
          className: "dsr-live-bulk-btn",
          // Con ids explícitos va SIN `status`: el host agrupa por estado y `completed` solo borra los
          // `done`, así que los fallidos quedaban fuera y el panel avisaba «El servidor no confirmó el
          // borrado». Sin `status`, el dominio busca esos ids en cualquier estado.
          onClick: () => remove({ ids: finishedIds }),
          disabled: deleting,
          "aria-busy": deleting,
          title: `Borrar subagentes terminados o fallidos (${finishedIds.length})`,
        }, `Borrar terminados o fallidos (${finishedIds.length})`) : null,
        // Solo si el historial guarda más que lo que está a la vista: si no, repetía el botón anterior.
        history && history.accumulated > finishedIds.length ? h("button", {
          type: "button",
          className: "dsr-live-bulk-btn",
          "data-variant": "danger",
          "data-armed": armed === "clean" ? "true" : undefined,
          onClick: (event) => {
            // Sin `parentId` el endpoint aplica el filtro a TODAS las copias del lifecycle: borraba
            // terminados de otros chats desde un botón que dice «En esta conversación».
            confirmThenRemove("clean", { status: ["completed", "failed"], ...(parentId ? { parentId } : {}) }, event);
          },
          onKeyDown: armedKeys("clean"),
          onBlur: armed === "clean" ? disarm : undefined,
          disabled: deleting,
          "aria-busy": deleting,
          "aria-label": `Vaciar el historial: borrar ${history.accumulated} subagentes terminados o fallidos, sin tocar los activos`,
          title: armed === "clean" ? "Pulsa otra vez para vaciar el historial" : `Borrar los ${history.accumulated} subagentes terminados o fallidos de esta conversación, sin tocar los activos`,
        }, armed === "clean" ? `¿Vaciar ${history.accumulated}? Confirmar` : `Vaciar el historial (${history.accumulated})`) : null,
        visibleChildren.length > Math.max(1, finishedIds.length) ? h("button", {
          type: "button",
          className: "dsr-live-bulk-btn",
          "data-armed": armed === "all" ? "true" : undefined,
          onClick: (event) => confirmThenRemove("all", { status: "all", ids: visibleChildren.map((c) => c.id) }, event),
          onKeyDown: armedKeys("all"),
          onBlur: armed === "all" ? disarm : undefined,
          disabled: deleting,
          "aria-busy": deleting,
          title: armed === "all" ? "Pulsa otra vez para borrar todos" : "Borrar todos los subagentes listados",
        }, armed === "all" ? `¿Borrar ${visibleChildren.length}? Confirmar` : "Borrar todos") : null);
    }

    /** Botones de filtro por estado, con su conteo; solo con dos hijos o más. */
    function renderStateFilters({ counts, filter, setFilter }) {
      return h("div", { className: "dsr-filter-chips", role: "group", "aria-label": "Filtrar subagentes por estado" },
        CHILD_FILTERS.map((option) => h("button", {
          key: option.id,
          type: "button",
          className: "dsr-chip",
          "aria-pressed": filter === option.id ? "true" : "false",
          "data-filter": option.id,
          disabled: option.id !== "all" && counts[option.id] === 0 && filter !== option.id,
          onClick: () => setFilter(option.id),
        }, option.label, h("span", { className: "dsr-chip-count", "aria-hidden": "true" }, counts[option.id]), h("span", { className: "dsr-sr" }, ` (${counts[option.id]})`))));
    }

    /** ¿El hijo entra en el filtro? «Terminados» incluye a los inactivos (sin error). */
    function matchesChildFilter(child, filter) {
      if (filter === "all") return true;
      const { dotState } = childStatusOf(child);
      return filter === "completed" ? dotState === "completed" || dotState === "idle" : dotState === filter;
    }

    /** The live-subagents section, rendered above the route catalog. */
    function LiveChildren({ sessions, controller, onClose }) {
      const [view, setView] = React.useState(() => readLiveChildren(sessions));
      const [deleteError, setDeleteError] = React.useState("");
      const [deleting, setDeleting] = React.useState(false);
      // Botón masivo destructivo armado («active» | «all») a la espera del segundo clic.
      const [armedAction, setArmedAction] = React.useState(null);
      const armed = armedAction && armedAction.rootId === view.rootId ? armedAction.key : "";
      // Aviso para lectores de pantalla: la fila borrada desaparece sin decir nada.
      const [announcement, setAnnouncement] = React.useState("");
      const deletePending = React.useRef(false);
      const armTimer = React.useRef(null);
      const headingRef = React.useRef(null);
      const progressOwner = React.useRef(null);
      const [selection, setSelection] = React.useState(null);
      const filter = selection && selection.rootId === view.rootId ? selection.filter : "all";
      const setFilter = (next) => setSelection({ rootId: view.rootId, filter: next });
      const [activityRetry, retryActivity] = React.useState(0);
      const lastStates = React.useRef(null);
      const disarm = () => {
        if (armTimer.current) clearTimeout(armTimer.current);
        armTimer.current = null;
        setArmedAction(null);
      };
      React.useEffect(() => () => { if (armTimer.current) clearTimeout(armTimer.current); }, []);
      // Tras borrar, el foco vuelve al título de la sección: el botón pulsado ya no existe.
      const focusHeading = () => { try { headingRef.current?.focus?.(); } catch { /* sin DOM */ } };
      const announceDeleted = (count) => setAnnouncement(count === 1 ? "Se borró 1 subagente." : `Se borraron ${count} subagentes.`);
      const remove = async (payload) => {
        if (deletePending.current) return;
        deletePending.current = true;
        disarm();
        setDeleting(true);
        setDeleteError("");
        try {
          const value = await deleteLiveSubagents(payload, refreshView);
          announceDeleted(Array.isArray(value?.deletedIds) ? value.deletedIds.length : 0);
          focusHeading();
        }
        catch (cause) { setDeleteError(cause?.message || "No se pudieron borrar los subagentes."); }
        finally { deletePending.current = false; setDeleting(false); }
      };
      /** Primer clic arma (texto de confirmación); el segundo, dentro de BULK_CONFIRM_MS, borra. */
      const confirmThenRemove = (key, payload, event) => {
        // El segundo clic de un doble clic no es una confirmación: la persona no llegó a leer la pregunta.
        if (event && event.detail > 1) return undefined;
        if (armed === key) return remove(payload);
        disarm();
        setArmedAction({ key, rootId: view.rootId });
        armTimer.current = setTimeout(() => { armTimer.current = null; setArmedAction(null); }, BULK_CONFIRM_MS);
        return undefined;
      };
      const refreshView = () => {
        const next = readLiveChildren(sessions);
        setView(next);
      };
      const onRowDeleted = () => { refreshView(); announceDeleted(1); focusHeading(); };
      React.useEffect(() => {
        let timer;
        let unsubscribe;
        const deadline = Date.now() + 4000;
        const attach = () => {
          try {
            const snapshot = typeof sessions?.list === "function" ? sessions.list() : sessions?.list;
            const update = () => {
              const next = readLiveChildren(sessions);
              setView(next.pending && Date.now() >= deadline
                ? { children: [], error: "No se recibió la actividad de esta conversación." } : next);
              return next.pending;
            };
            if (typeof snapshot?.subscribe === "function") unsubscribe = snapshot.subscribe(update);
            if (update() && Date.now() < deadline) {
              if (unsubscribe) timer = setTimeout(update, deadline - Date.now());
              else timer = setTimeout(attach, 250);
            }
          } catch (error) {
            setView({ children: [], error: error?.message || "No se pudo observar el estado de las sesiones." });
          }
        };
        attach();
        return () => { clearTimeout(timer); unsubscribe?.(); };
      }, [sessions, activityRetry]);
      const visibleChildren = Array.isArray(view.children) ? view.children.filter((c) => !dismissedChildIds.has(c.id)) : [];
      const activeIds = visibleChildren.filter((c) => c.running === true).map((c) => c.id);
      const finishedIds = visibleChildren.filter((c) => c.running !== true).map((c) => c.id);
      // Un solo sondeo de progreso para todas las filas, y solo mientras alguna está en curso.
      const trackKey = visibleChildren.map((c) => c.id).join(",") + "|" + activeIds.length;
      React.useEffect(() => {
        progressFeed.track(visibleChildren.map((c) => c.id), activeIds.length > 0, progressOwner);
        return undefined;
      }, [trackKey]);
      React.useEffect(() => () => progressFeed.track([], false, progressOwner), []);
      // Una consulta de progreso cortada por fecha límite se avisa acá: antes la tarjeta se congelaba
      // en silencio (el sondeo quedaba en vuelo para siempre).
      const progressNotice = React.useSyncExternalStore(progressFeed.subscribe, () => progressFeed.getNotice(), () => progressFeed.getNotice());
      // Un hijo que termina o falla se anuncia una vez (la fila cambia de estado en silencio).
      React.useEffect(() => {
        const states = new Map(visibleChildren.map((c) => [c.id, childStatusOf(c).dotState]));
        const previous = lastStates.current;
        lastStates.current = states;
        if (!previous) return undefined;
        const changes = [];
        for (const child of visibleChildren) {
          const before = previous.get(child.id);
          const now = states.get(child.id);
          if (before === "running" && now !== "running") {
            const name = childTaskLabel(sessions, child) || child.title || child.id;
            changes.push(now === "failed" ? `Falló «${name}».` : `Terminó «${name}».`);
          }
        }
        if (changes.length) setAnnouncement(changes.join(" "));
        return undefined;
      }, [trackKey, visibleChildren.map((c) => childStatusOf(c).dotState).join(",")]);
      const liveRegion = h("p", { className: "dsr-sr", role: "status", "aria-live": "polite" }, announcement);
      const counts = { all: visibleChildren.length, running: 0, failed: 0, completed: 0 };
      for (const child of visibleChildren) {
        const { dotState } = childStatusOf(child);
        if (dotState === "running") counts.running += 1;
        else if (dotState === "failed") counts.failed += 1;
        else counts.completed += 1;
      }
      const shownChildren = visibleChildren.filter((child) => matchesChildFilter(child, filter));
      const countLabel = visibleChildren.length === 1 ? "1 subagente" : `${visibleChildren.length} subagentes`;
      return h("section", { className: "dsr-group", "data-live": "true" },
        h("div", { className: "dsr-activity-head" },
          h("h3", { className: "dsr-group-head", ref: headingRef, tabIndex: -1 }, "En esta conversación"),
          visibleChildren.length ? h("span", { className: "dsr-count" }, countLabel) : null),
        view.pending ? h("p", { className: "dsr-activity-status", role: "status" },
          h("span", { className: "cldesh-ui-spinner", "aria-hidden": "true" }), "Cargando actividad…") : null,
        view.error ? h("div", { className: "dsr-error-row" }, h("p", { role: "alert", className: "dsr-error" }, view.error),
          h("button", { type: "button", className: "dsr-child-action", onClick: () => retryActivity((n) => n + 1) }, "Reintentar actividad")) : null,
        deleteError ? h("p", { role: "alert", className: "dsr-error" }, deleteError) : null,
        !visibleChildren.length && !view.error && !view.pending ? h("p", { className: "dsr-empty" }, "Todavía no hay subagentes en esta conversación. Aquí aparecerán cuando el agente delegue una tarea.") : null,
        visibleChildren.length > 1 || (visibleChildren.length > 0 && filter !== "all") ? renderStateFilters({ counts, filter, setFilter }) : null,
        visibleChildren.length > 0 && !shownChildren.length ? h("p", { className: "dsr-empty", role: "status" }, "No hay subagentes con este estado. Elige Todos para volver a verlos.") : null,
        progressNotice && visibleChildren.length ? h("p", { role: "status", className: "dsr-note" }, progressNotice) : null,
        liveRegion,
        shownChildren.length ? h("ul", { className: "dsr-list", "aria-label": filter === "all" ? "Subagentes de esta conversación" : "Subagentes filtrados: " + CHILD_FILTERS.find((f) => f.id === filter).label.toLowerCase() },
          shownChildren.map((child) => h(ChildRow, { key: child.id, child, sessions, controller, onDelete: onRowDeleted, onClose }))) : null,
        visibleChildren.length ? renderBulkActions({ activeIds, finishedIds, visibleChildren, history: historySummaryOf(visibleChildren), armed, deleting, disarm, confirmThenRemove, remove, parentId: currentSessionOf(sessions) }) : null);
    }

    /** Reintento del hijo por el comando real del host (`/retry-agent`), en el chat padre. */
    function createRetryChild(ctx) {
      return async (parentId, id) => {
        let commands;
        try { commands = ctx.get("remote.commands"); } catch { commands = undefined; }
        if (!commands) {
          try { commands = ctx.get("remote")?.commands; } catch { commands = undefined; }
        }
        if (!commands || typeof commands.execute !== "function") throw new Error("El servicio de comandos no está disponible; no se reintentó nada.");
        const reply = await commands.execute(parentId, "/retry-agent " + id, []);
        const result = reply?.ok === true && reply.value?.matched !== false ? reply.value?.result : null;
        if (result?.kind !== "success") throw new Error(result?.text || reply?.error?.message || "No se pudo reintentar este subagente.");
        return result.text;
      };
    }

    /**
     * Servicio de sesiones real, solo para listar y abrir subchats. Se busca en cada uso: al aplicar el
     * plugin todavía no existe y `ctx.get("sessions")` devolvía undefined, así que «En esta
     * conversación» quedaba vacío para siempre.
     */
    function createSessionsFacade(ctx) {
      const liveSessions = () => { try { return ctx.get("sessions"); } catch { return undefined; } };
      const call = (name) => (...args) => { const s = liveSessions(); return s && typeof s[name] === "function" ? s[name](...args) : undefined; };
      return {
        get list() { const s = liveSessions(); return s ? s.list : undefined; },
        open: (sessionId) => {
          try {
            const ui = ctx.get("uiWorkspace");
            if (ui && typeof ui.openSession === "function") return ui.openSession(sessionId);
          } catch { /* sin uiWorkspace: cae a sessions.open */ }
          const s = liveSessions();
          return s && typeof s.open === "function" ? s.open(sessionId) : undefined;
        },
        // La selección de la vista principal (la misma que usa la barra lateral).
        currentId: () => { try { return ctx.get("uiWorkspace")?.selection?.getSnapshot?.()?.sessionId; } catch { return undefined; } },
        // En 0.3 no existe `sessions.openSubagent`: la dirección del hijo la abre `uiWorkspace`.
        openSubagent: (address) => {
          try {
            const ui = ctx.get("uiWorkspace");
            if (ui && typeof ui.openSession === "function") return ui.openSession(address);
          } catch { /* sin uiWorkspace: el método del host, si existe */ }
          return call("openSubagent")(address);
        },
        subagentAddress: call("subagentAddress"),
        binding: call("binding"),
        refreshSubagents: call("refreshSubagents"),
      };
    }

    /*
     * Pregunta de `select_subagent_model` (id `subagent-route` en el servidor).
     * El host no expone ese id en el DOM: la tarjeta se reconoce por el título que emite
     * `lib/index.js` de este paquete y por opciones `proveedor / modelo [api|native]`.
     * El potenciador solo filtra lo ya renderizado y oculta el campo libre, que para esta
     * pregunta el servidor siempre rechaza; la selección y la validación exacta siguen
     * siendo las del host y de `choose()`. Sin MutationObserver no hace nada.
     */
    const ROUTE_QUESTION_EXACT = "¿Qué proveedor y modelo quieres habilitar como subagente?";
    const ROUTE_CANCEL_LABEL = "Cancelar: no habilitar nada";
    let routeSearchSeq = 0;

    function routeQuestionKind(headingText) {
      const text = String(headingText ?? "").trim();
      if (text === ROUTE_QUESTION_EXACT) return "exact";
      if (text.startsWith("No existe ") && text.includes("estas son otras versiones")) return "mismatch";
      return null;
    }

    /** Minúsculas, sin tildes y con los separadores de ids como espacios: «claude_opus» busca igual que «claude opus». */
    function foldRouteSearch(value) {
      return String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[-_/]+/g, " ").replace(/\s+/g, " ").trim();
    }

    function matchesRouteSearch(text, query) {
      const words = foldRouteSearch(query).split(" ").filter(Boolean);
      if (!words.length) return true;
      const haystack = foldRouteSearch(text);
      return words.every((word) => haystack.includes(word));
    }

    function isRouteOptionButton(button) {
      const label = (typeof button.getAttribute === "function" ? button.getAttribute("aria-label") : null) ?? button.textContent ?? "";
      return /\[(api|native)\]/.test(String(label));
    }

    function enhanceRouteQuestion(section) {
      if (!section || typeof section.querySelector !== "function" || typeof section.querySelectorAll !== "function") return false;
      const heading = section.querySelector("h2");
      if (!heading || !routeQuestionKind(heading.textContent)) return false;
      const buttons = Array.from(section.querySelectorAll('button[role="radio"]'));
      const routes = buttons.filter(isRouteOptionButton);
      const cancel = buttons.find((button) => (typeof button.getAttribute === "function" ? button.getAttribute("aria-label") : null) === ROUTE_CANCEL_LABEL) ?? buttons[buttons.length - 1];
      if (!routes.length || !cancel || routes.includes(cancel)) return false;
      section.setAttribute("data-dsr-route-question", "true");
      const radioGroup = section.querySelector('[role="radiogroup"]');
      // El campo de respuesta libre nunca habilita una ruta en esta pregunta: fuera del orden de tabulación.
      const customInput = radioGroup && typeof radioGroup.querySelector === "function" ? radioGroup.querySelector("input") : null;
      const customRow = customInput && typeof customInput.closest === "function" ? customInput.closest("div") : null;
      if (customRow && customRow.style && customRow.style.display !== "none") {
        customRow.style.display = "none";
        if (typeof customRow.setAttribute === "function") customRow.setAttribute("aria-hidden", "true");
        customInput.tabIndex = -1;
      }
      if (routes.length < 4 || !radioGroup || typeof document === "undefined" || typeof document.createElement !== "function") return true;
      if (section.querySelector(".dsr-route-search")) return true;
      const search = document.createElement("search");
      search.className = "dsr-route-search";
      const label = document.createElement("label");
      const inputId = "dsr-route-search-" + (++routeSearchSeq);
      label.htmlFor = inputId;
      label.textContent = "Buscar ruta";
      const input = document.createElement("input");
      input.type = "search";
      input.id = inputId;
      input.placeholder = "Proveedor o modelo…";
      input.setAttribute("aria-label", "Buscar proveedor o modelo");
      input.setAttribute("autocomplete", "off");
      input.setAttribute("autocorrect", "off");
      input.setAttribute("autocapitalize", "none");
      input.setAttribute("spellcheck", "false");
      const status = document.createElement("p");
      status.className = "dsr-route-status";
      status.setAttribute("role", "status");
      status.setAttribute("aria-live", "polite");
      search.append(label, input, status);
      if (typeof radioGroup.before === "function") radioGroup.before(search);
      else if (radioGroup.parentNode && typeof radioGroup.parentNode.insertBefore === "function") radioGroup.parentNode.insertBefore(search, radioGroup);
      else return true;
      const applyFilter = () => {
        let visible = 0;
        for (const button of routes) {
          const text = (typeof button.getAttribute === "function" ? button.getAttribute("aria-label") : "") + " " + (button.textContent ?? "");
          const show = matchesRouteSearch(text, input.value);
          if (button.style) button.style.display = show ? "" : "none";
          if (show) visible++;
        }
        if (cancel.style) cancel.style.display = "";
        const query = String(input.value ?? "").trim();
        const text = !query ? "" : visible === 0 ? "Sin coincidencias: borra la búsqueda o cancela." : visible === 1 ? "1 ruta visible" : visible + " rutas visibles";
        if (status.textContent !== text) status.textContent = text;
        return visible;
      };
      input.addEventListener("input", applyFilter);
      input.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && input.value) {
          event.preventDefault();
          event.stopPropagation();
          input.value = "";
          applyFilter();
          return;
        }
        // Con IME componiendo, Enter confirma la composición: no saltar a la primera opción.
        if ((event.key === "ArrowDown" || event.key === "Enter") && !event.isComposing) {
          const first = routes.find((button) => (!button.style || button.style.display !== "none") && !button.disabled);
          if (first && typeof first.focus === "function") {
            event.preventDefault();
            first.focus();
          }
        }
      });
      applyFilter();
      return true;
    }

    function addedSections(node) {
      if (!node || node.nodeType !== 1) return [];
      const sections = new Set();
      const owner = typeof node.closest === "function" ? node.closest("section") : null;
      if (owner) sections.add(owner);
      if (node.tagName === "SECTION") sections.add(node);
      if (typeof node.querySelectorAll === "function") for (const inner of node.querySelectorAll("section")) sections.add(inner);
      return sections;
    }

    function installRouteQuestionEnhancer() {
      if (typeof document === "undefined" || typeof MutationObserver === "undefined" || !document.body || typeof document.querySelectorAll !== "function") return () => {};
      let timer = null;
      let pending = null;
      let disposed = false;
      const scan = () => {
        timer = null;
        if (disposed) return;
        const only = pending;
        pending = null;
        try {
          const sections = only === "all" ? document.querySelectorAll("section") : only || [];
          for (const section of sections) {
            if (section.isConnected === false) continue;
            if (section.getAttribute?.("data-dsr-route-question") === "true" && section.querySelector?.(".dsr-route-search")) continue;
            enhanceRouteQuestion(section);
          }
        } catch { /* un fallo al potenciar una pregunta ajena no debe tumbar el panel */ }
      };
      const queue = (section) => {
        if (disposed) return;
        if (section === undefined || section === "all") pending = "all";
        else if (pending !== "all") {
          if (pending === null) pending = new Set();
          pending.add(section);
        }
        if (timer !== null) return;
        if (typeof queueMicrotask === "function") {
          timer = 1;
          queueMicrotask(scan);
        } else {
          timer = setTimeout(scan, 0);
        }
      };
      const observer = new MutationObserver((records) => {
        if (disposed || !Array.isArray(records) || records.length === 0) { queue("all"); return; }
        for (const r of records) {
          if (r.addedNodes && r.addedNodes.length) {
            for (const n of r.addedNodes) {
              for (const section of addedSections(n)) queue(section);
            }
          }
        }
      });
      observer.observe(document.body, { childList: true, subtree: true });
      queue("all");
      return () => { disposed = true; observer.disconnect(); };
    }

    /** Hoja de estilos, marcas y el evento global de apertura; devuelve el disposer. */
    function mountPanelChrome(controller) {
      const style = document.createElement("style");
      style.dataset.plugin = "dsh-subagent-routing";
      style.dataset.pluginCss = "dsh-subagent-routing/panel.css";
      style.textContent = CSS;
      document.head.appendChild(style);
      const disposeLogos = installLogoStyles();
      const disposeRouteQuestion = installRouteQuestionEnhancer();
      const onOpen = () => controller.open();
      window.addEventListener(EVENT, onOpen);
      return () => {
        disposeRouteQuestion();
        style.remove();
        disposeLogos();
        window.removeEventListener(EVENT, onOpen);
        controller.dispose();
        progressFeed.dispose();
      };
    }

    /** Acción del pie de la barra lateral: misma forma que Rotación y Proveedores (fila de 42 px con icono). */
    function makeFooterAction(controller) {
      return ({ wide }) =>
        h("div", { style: { boxSizing: "border-box", flex: "none", width: wide ? "100%" : 36, height: wide ? 42 : 36, display: "flex", alignItems: "center" } },
          h("button", { type: "button", className: "dsr-footer", title: "Tus subagentes", "aria-label": "Tus subagentes", onClick: () => controller.open(), style: { boxSizing: "border-box", display: "inline-flex", alignItems: "center", justifyContent: wide ? "flex-start" : "center", gap: 8, width: wide ? "calc(100% + 4px)" : 36, height: wide ? 42 : 36, margin: wide ? "0 -2px" : 0, padding: wide ? "0 10px 0 8px" : 0, borderRadius: wide ? 12 : 999, overflow: "hidden", textAlign: "left" } },
            h("svg", { width: wide ? 16 : 18, height: wide ? 16 : 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true" },
              h("circle", { cx: 12, cy: 5, r: 2.5 }), h("circle", { cx: 5, cy: 19, r: 2.5 }), h("circle", { cx: 19, cy: 19, r: 2.5 }),
              h("path", { d: "M12 7.5v4M12 11.5l-5.5 5.5M12 11.5l5.5 5.5" })),
            wide ? h("span", { style: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, "Subagentes") : null));
    }

    /** Overlay, acción del pie y sección de Ajustes. */
    function registerPanelSlots(ctx, controller, sessions) {
      const getConnectAction = (close) => {
        const lookup = () => {
          try { return ctx.get("providersUi"); } catch { return undefined; }
        };
        if (typeof close !== "function" || typeof lookup()?.openConnect !== "function") return undefined;
        return () => {
          const providers = lookup();
          if (typeof providers?.openConnect !== "function") return;
          close();
          providers.openConnect();
        };
      };
      ctx.slots.inject("shell.overlay", () => ctx.slots.register({ name: "shell.overlay", id: "subagent-routing-overlay", order: 70 }, makeOverlay(controller, sessions, getConnectAction)));
      ctx.slots.inject("sidebar.footer.action", () => ctx.slots.register({ name: "sidebar.footer.action", id: "subagent-routing-action", order: 10 }, makeFooterAction(controller)));
      ctx.slots.inject("settings.section", () => ctx.slots.register({ name: "settings.section", id: "subagent-routing", label: () => "Subagentes", order: 13 }, (props) => {
        const close = typeof props?.close === "function" ? props.close : undefined;
        return h(Panel, { controller, inline: true, sessions, onClose: close, onConnectProvider: getConnectAction(close) });
      }));
    }

    function apply(ctx) {
      const controller = createController(createRpc(() => ctx.get("connection")));
      controller.retryChild = createRetryChild(ctx);
      const routeService = Object.freeze({
        getSnapshot: controller.getSnapshot,
        subscribe: controller.subscribe,
        getFixedRoute: controller.getFixedRoute,
        load: controller.refresh,
        reload: controller.refresh,
        retry: controller.refresh,
      });
      if (typeof ctx.provide === "function") ctx.provide("subagentRoutingClient", routeService);
      const sessions = createSessionsFacade(ctx);
      ctx.effect(() => mountPanelChrome(controller));
      registerPanelSlots(ctx, controller, sessions);
    }

    return {
      apply,
      inject: ["slots"],
      __test: { keyOf, filterRoutes, groupRoutes, kindLabel, availabilityLabel, displayNameOf, nativeRuntimeOf, providerLabelOf, titleizeId, sharedRowStates, unavailableLabel, markKeyFor, markFor, monogram, ProviderLogo, resolveChild, resolveListedSession, openChild, liveChildren, readLiveChildren, currentSessionOf, createSessionsFacade, childTaskLabel, ChildRow, LiveChildren, deleteLiveSubagents, historySummaryOf, renderBulkActions, createController, createRpc, RouteRow, RouteDetails, ProviderGroup, Panel, makeOverlay, createModalKeyHandler, initialFocusTarget, isInClosedDetails, isVisibleControl, EVENT, createVisibleTicker, createProgressFeed, progressFeed, describeProgress, testSummary, formatElapsed, formatTokens, childStatusOf, matchesChildFilter, renderChildDetails, CHILD_FILTERS, CATALOG_REFRESH_MS, PROGRESS_POLL_MS, PROGRESS_LIMITS, RETRYABLE_ERROR_CLASSES, MARK_KEYS_BY_LENGTH, routeQuestionKind, foldRouteSearch, matchesRouteSearch, enhanceRouteQuestion, installRouteQuestionEnhancer, ROUTE_QUESTION_EXACT, ROUTE_CANCEL_LABEL },
    };
  }
});
