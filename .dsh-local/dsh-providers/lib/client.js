window.__ModuleLoader__.load({
  id: "dsh-providers",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
    const React = require("react");
    let ReactDOM = null;
    try { ReactDOM = require("react-dom"); } catch (_) { /* pruebas sin react-dom */ }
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
    function markKeyFor(value) {
      const key = normalizeKey(value);
      if (!key) return null;
      // Anthropic no permite usar la imagen de Claude Code en productos de terceros: va con monograma.
      if (key.startsWith("claudecode")) return null;
      // hasOwn y no una búsqueda simple: con una ruta como «constructor» el objeto devolvía una
      // propiedad del prototipo y ProviderLogo se caía leyendo `paths`.
      if (Object.hasOwn(MARKS, key)) return key;
      if (Object.hasOwn(MARK_ALIASES, key)) return MARK_ALIASES[key];
      const candidates = Object.keys(MARKS).sort((a, b) => b.length - a.length);
      for (const candidate of candidates) {
        if (key.startsWith(candidate)) return candidate;
      }
      for (const [alias, target] of Object.entries(MARK_ALIASES)) {
        if (key.startsWith(alias)) return target;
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


    // Shared marks: the same bundle the subagents panel renders, so a provider
    // looks identical in both panels instead of a letter chip.

    // Constantes
    const PKG = "dsh-providers";
    const RPC_CHANNEL = "/api";
    const RPC_PREFIX = "dsh-providers/";
    const ENDPOINTS = Object.freeze([
      "accounts/status",
      "login/start",
      "login/status",
      "login/submit",
      "login/cancel",
      "logout",
      "test",
      "catalog",
      "agents/status",
      "agents/refresh",
      "agents/connect/start",
      "agents/connect/status",
      "agents/connect/submit",
      "agents/connect/cancel",
      "provider/connect-key",
      "provider/disconnect",
      "provider/refresh",
      // Alta y baja de modelos sueltos en un proveedor existente.
      "provider/models",
      // Elegir qué modelos aparecen en el selector.
      "models/visible",
      // Alta y baja de proveedores personalizados (ruta + clave propias).
      "provider/create",
      "provider/create-account",
      "provider/delete",
      // Catálogo informativo de una fuente externa (OpenCode, Cline). Consulta explícita, nunca al abrir.
      "sources/models",
      // Modelos que el proveedor publica y el selector todavía no tiene.
      "models/targets",
      "models/discover",
      "models/add"
    ]);
    const POLL_FLOW_MS = 800;
    // Backoff tras fallos saltando latidos de 800 ms: 3 tras el 1.er fallo (≈3,2 s), 9 después (≈8 s).
    // Con la pestaña oculta no se llama.
    const POLL_BACKOFF_SKIP_TICKS = Object.freeze([0, 3, 9]);
    function pollBackoffSkipTicks(failures) {
      const n = typeof failures === "number" && isFinite(failures) ? Math.max(0, Math.trunc(failures)) : 0;
      return POLL_BACKOFF_SKIP_TICKS[Math.min(n, POLL_BACKOFF_SKIP_TICKS.length - 1)];
    }
    const REFRESH_MS = 30000;
    // Cuentas de ChatGPT: las gestiona el complemento dsh-codex-subscription por su propia ruta
    // (POST /api/codex-subscription/<endpoint>), la misma que usa su panel de Ajustes.
    const CHATGPT_ID = "chatgpt";
    const CODEX_PREFIX = "codex-subscription/";
    const CODEX_ENDPOINTS = Object.freeze([
      "status",
      "account/select",
      "account/remove",
      "login/start",
      "login/status",
      "login/submit",
      "login/cancel"
    ]);
    // Evento que escucha el panel de cuota del complemento para refrescarse tras cambiar de cuenta.
    const CODEX_QUOTA_EVENT = "dsh-codex-subscription:refresh-quick-quota";
    const CODEX_MAX_ACCOUNTS = 20;
    const TERMINAL_PHASES = ["authenticated", "failed", "cancelled"];
    const NATIVE_IDS = ["claude-code", "codex"];
    /** Protocolos del adaptador pi-ai (los mismos que valida el host en `provider/create`). */
    const API_PROTOCOLS = ["openai-completions", "openai-responses", "anthropic-messages"];
    const POPULAR_ORDER = [
      "claude-code", "codex", "openai-codex", "anthropic", "openai", "google",
      "openrouter", "zenmux", "deepseek", "xai", "groq", "mistral"
    ];
    const KIND_LABELS = { native: "Nativo", plugin: "Suscripción", catalog: "API", custom: "Personalizado" };
    const OPEN_CONNECT_EVENT = "dsh:open-connect";
    const OPEN_PICKER_EVENT = "dsh:open-model-picker";
    /** Lo emite «Actualizar catálogo» del selector; quien lo atiende llama a `preventDefault`. */
    const OPEN_NEW_MODELS_EVENT = "dsh:open-new-models";
    /** El selector lo escucha para volver a pedir el catálogo del host. */
    const MODELS_CHANGED_EVENT = "dsh:models-changed";
    /** Filas que se dibujan de una vez; con miles de modelos el resto se pide con un botón. */
    const NEWS_PAGE = 100;
    const NEWS_PARALLEL = 4;
    const NEWS_ADD_CHUNK = 500;
    /** Desde esta cantidad, agregar pide una segunda confirmación. */
    const NEWS_CONFIRM_FROM = 100;
    const NEWS_RECENT_MS = 60 * 86400000;
    // Fuentes externas que se pueden enumerar. OpenCode no tiene conexión propia; Cline sí, y la
    // conexión se elige de forma explícita porque «cline» y «cline-pass» son cuentas distintas.
    const SOURCE_OPTIONS = Object.freeze([
      { key: "opencode", label: "OpenCode", source: "opencode" },
      { key: "cline", label: "Cline", source: "cline", connection: "cline" },
      { key: "cline-pass", label: "ClinePass", source: "cline", connection: "cline-pass" }
    ]);
    const SOURCE_PAGE_SIZE = 8;
    // El backend acepta hasta 2000; el navegador guarda y dibuja una lista acotada.
    const SOURCE_MODEL_LIMIT = 500;
    // eslint-disable-next-line no-control-regex
    const CONTROL_CHARS = /[\x00-\x1f\x7f]/gu;
    // eslint-disable-next-line no-control-regex
    const CONTROL_CHAR = /[\x00-\x1f\x7f]/u;

    const T = {
      title: "Conectar proveedor",
      tabConnect: "Conectar",
      tabManage: "Gestionar",
      close: "Cerrar",
      back: "Volver",
      search: "Buscar proveedor…",
      popular: "Populares",
      all: "Todos",
      loading: "Cargando proveedores…",
      noMatch: (q) => "Ningún proveedor coincide con «" + q + "».",
      noMatchHint: "La búsqueda se aplica sobre los nombres del catálogo. Prueba con otra palabra o borra el texto.",
      /** La consulta que coincide con todo: borrar el texto de búsqueda en un solo clic. */
      noMatchAll: "Ver todos",
      noMatchFilterHint: "La búsqueda también mira solo dentro del filtro elegido. Bórrala y ábrelo a «Todos».",
      noProviders: "El catálogo no trajo ningún proveedor.",
      noProvidersHint: "La lista respondió, pero vacía: no es una búsqueda ni un filtro. Vuelve a cargarla; si sigue vacía, revisa el registro de CLDESH.",
      reloadList: "Volver a cargar la lista",
      /** Filtro «Por conectar» sin filas pero con proveedores en el catálogo: nadie quedó pendiente. */
      unconnectedNoneTitle: "No queda ninguno por conectar.",
      unconnectedNoneBody: "Todo lo que se puede conectar ya tiene cuenta o clave, o su método está bloqueado. Abre «Conectados» para gestionar los que ya están.",
      viewConnected: "Ver conectados",
      listLabel: "Proveedores",
      noMethodShort: "Sin método",
      retry: "Reintentar",
      howConnect: "¿Cómo quieres conectar?",
      reviewTerms: "Revisa los términos del proveedor",
      noMethods: "Este proveedor no ofrece métodos de conexión desde CLDESH.",
      models: (n) => n + (n === 1 ? " modelo" : " modelos"),
      modelsAvailable: (n) => n + (n === 1 ? " modelo disponible" : " modelos disponibles"),
      connected: "Conectado",
      unavailableTitle: "Proveedores todavía no está activo",
      unavailable: "Reinicia CLDESH para activar Proveedores.",
      unavailableHint: "La interfaz ya se cargó, pero el servidor de CLDESH aún no expone las funciones de este complemento.",
      pickModel: "Elegir modelo",
      done: "Listo",
      cancel: "Cancelar",
      cancelAgentSearch: "Cancelar búsqueda",
      confirm: "Confirmar",
      save: "Guardar",
      saving: "Guardando…",
      copy: "Copiar",
      copied: "Copiado",
      copyFailed: "No se pudo copiar",
      startLogin: "Iniciar sesión",
      startBrowser: "Iniciar sesión en el navegador",
      useDevice: "Usar código de dispositivo",
      test: "Probar",
      testing: "Probando…",
      newsOpen: "Buscar modelos nuevos",
      newsTitle: "Modelos nuevos",
      newsIntro: "Lo que cada proveedor publica y todavía no tienes en el selector.",
      newsScope: "Proveedor",
      newsScopeAll: "Todos los proveedores",
      newsSearch: "Buscar modelo, id o proveedor…",
      newsSort: "Ordenar",
      newsSortRecent: "Más recientes",
      newsSortName: "Nombre",
      newsSortProvider: "Proveedor",
      newsLoadingTargets: "Buscando proveedores…",
      newsLoading: (done, total) => "Consultando proveedores: " + done + " de " + total + "…",
      newsFound: (n, providers) => n + (n === 1 ? " modelo nuevo" : " modelos nuevos") + (providers > 1 ? " en " + providers + " proveedores" : ""),
      newsNone: "No hay modelos nuevos: tu lista ya tiene todo lo que publican.",
      newsNoQueryable: "Ningún proveedor se puede consultar todavía. Conecta uno con su clave API.",
      newsNoMatch: (q) => "Ningún modelo nuevo coincide con «" + q + "».",
      newsOnlyOther: (n) => "Solo hay " + n + " de audio, imagen o embeddings. Actívalos abajo para verlos.",
      newsIssues: (n) => n === 1 ? "1 proveedor sin consultar" : n + " proveedores sin consultar",
      newsNeedsKey: "Falta la clave API.",
      newsUnsupported: "No publica su lista de modelos.",
      newsOther: (n) => "Ver audio, imagen y embeddings (" + n + ")",
      newsSelectAll: (n) => "Seleccionar " + n,
      newsClear: "Quitar selección",
      newsAdd: (n) => n === 0 ? "Agregar modelos" : "Agregar " + n + (n === 1 ? " modelo" : " modelos"),
      newsAddConfirm: (n) => "Sí, agregar " + n + " modelos",
      newsAdding: "Agregando…",
      newsSaving: "Guardando en los ajustes; puede tardar unos segundos.",
      newsAdded: (n) => n === 0 ? "No se agregó ningún modelo." : (n === 1 ? "1 modelo agregado. Ya está en el selector." : n + " modelos agregados. Ya están en el selector."),
      newsSkipped: (n, reason) => (n === 1 ? "1 no se agregó: " : n + " no se agregaron: ") + reason,
      newsHiddenProvider: (name) => name + " está oculto en el selector: restáuralo para verlos.",
      newsAddedBadge: "Agregado",
      newsRecentBadge: "Reciente",
      newsFree: "Gratis",
      newsVision: "Visión",
      newsMore: (n) => "Mostrar más (" + n + " restantes)",
      newsAgain: "Volver a consultar",
      newsTruncated: (name) => name + " publica tantos que solo se muestran los 2000 más nuevos.",
      manageFilter: "Filtrar proveedores",
      manageFilterEmpty: (q) => "Ningún proveedor coincide con «" + q + "».",
      addModel: "Agregar",
      addModelPlaceholder: "id del modelo en este proveedor",
      addModelLabel: "Agregar un modelo por su id",
      modelsSaved: "Lista de modelos guardada",
      modelsSavedCount: (n) => n + (n === 1 ? " modelo guardado" : " modelos guardados"),
      modelsUpdated: "Modelos actualizados (sin guardar)",
      chooseModels: "Configurar modelos visibles",
      hideModels: "Cerrar configuración de modelos",
      pickChatModel: "Elegir modelo para el chat",
      chooseModelsHelp: "Marca los que quieres ver en el selector. Desmarcar solo los oculta: no borra el modelo ni sus datos.",
      searchModels: "Buscar modelo",
      visibleCount: (visibles, total) => visibles + " de " + total + " visibles",
      moreModels: (n) => "Ver " + n + " más",
      loadingModels: "Cargando modelos…",
      noModelsYet: "Este proveedor no tiene modelos declarados. Agrega uno arriba.",
      noModelsMatch: (q) => "Ningún modelo coincide con «" + q + "».",
      clearSearch: "Borrar la búsqueda",
      showAll: "Mostrar todos",
      hideAll: "Ocultar todos",
      disconnect: "Desconectar",
      disconnecting: "Desconectando…",
      connect: "Conectar",
      reconnect: "Reconectar",
      connectProvider: "+ Conectar proveedor",
      manageTitle: "Proveedores",
      // Un renglón: la explicación larga vive plegada en «Cómo se guardan las credenciales».
      claudeTerminalHint: "Es el programa oficial: CLDESH no ve tu cuenta, tu contraseña ni el código. Al terminar, pulsa Enter en esa ventana y aquí se comprueba la sesión.",
      manageSubtitle: "Cuentas y claves de este equipo. El inicio de sesión ocurre en la página oficial y CLDESH no recibe tu contraseña.",
      manageSubtitleMore: "CLDESH guarda solo la credencial que devuelve el proveedor, en el almacén local de este equipo.",
      manageSubtitleMoreLabel: "Cómo se guardan las credenciales",
      summaryLabel: "Resumen de proveedores",
      // Mientras el catálogo no llega no se pinta ningún número: un cero ahí sería una respuesta inventada.
      summaryLoading: "Contando…",
      summaryConnected: (n) => (n === 1 ? "conectado" : "conectados"),
      summaryPending: () => "por conectar",
      summaryKey: (n) => (n === 1 ? "pide clave API" : "piden clave API"),
      summaryAria: (s) => "De " + s.total + " proveedores: " + s.connected + " conectados, " + s.connectable + " por conectar y " + s.needsKey + " que piden clave API.",
      filterGroup: "Filtrar por estado",
      filterAll: "Todos",
      filterConnected: "Conectados",
      filterUnconnected: "Por conectar",
      filterEmptyConnected: "Ninguno conectado todavía. Abre «Por conectar», elige uno y conecta su cuenta o su clave.",
      filterEmptyConnectedBody: "El filtro «Conectados» solo muestra lo que ya tiene credencial guardada en este equipo.",
      connectedGroup: "Conectados",
      goConnect: "Conectar",
      goManage: "Gestionar",
      providerNotFound: (id) => "No se encontró el proveedor «" + id + "» en el catálogo. Actualiza la lista y vuelve a intentar.",
      providerNotReady: "La lista de proveedores todavía se está cargando. Se abre el proveedor en cuanto esté.",
      customButton: "+ Proveedor personalizado",
      customAdd: "Proveedor personalizado",
      customAddLine: "Una dirección compatible con OpenAI o Anthropic y su clave.",
      customTitle: "Proveedor personalizado",
      customIntro: "Para un servicio compatible con OpenAI o Anthropic que no está en la lista.",
      customWhere: "La ruta queda en los ajustes de este perfil y la clave en el almacén de credenciales de este equipo.",
      customFormTitle: "Servicio propio",
      addAccount: "Agregar otra cuenta",
      addAccountSubmit: "Agregar cuenta",
      addAccountHelp: "La cuenta se crea con los modelos actuales de este proveedor y su propia clave API.",
      addAccountDone: (name) => `Se agregó ${name}. Ya aparece como proveedor en el selector de modelos.`,
      customRoute: "Ruta",
      customRouteHint: "Minúsculas, empieza con una letra, sin espacios (por ejemplo «acme-gateway»).",
      customName: "Nombre visible (opcional)",
      customNameHint: "Cómo lo vas a ver en Modelos y en el selector.",
      customBaseUrl: "Dirección base",
      customBaseUrlHint: "Hasta /v1 según indique el proveedor. Escríbela con https: delante (o http: para un servidor local).",
      customProtocol: "Protocolo",
      customProtocolHint: "Si no estás seguro, usa «openai-completions».",
      customKey: "Clave API (opcional)",
      customKeyHint: "Si la dejas vacía, el proveedor queda creado y podrás conectarla después desde su tarjeta.",
      customModels: "Modelos",
      customModelsHint: "Un identificador por línea, tal como lo espera el proveedor. Si lo dejas vacío y pones la clave, CLDESH los pide solo al proveedor al crear.",
      customCreate: "Crear proveedor",
      customCreating: "Creando…",
      customCreated: "✓ Proveedor personalizado creado. Revisa sus modelos y conéctalo si falta la clave.",
      customCreatedModels: (count) => "✓ Proveedor creado y " + count + (count === 1 ? " modelo descubierto" : " modelos descubiertos") + ".",
      customCreatedNoModels: "✓ Proveedor creado. No se pudo preguntar por sus modelos: prueba «Actualizar modelos» cuando tenga la clave.",
      customDelete: "Eliminar",
      deleteQuestion: (name) => "¿Eliminar el proveedor personalizado «" + name + "»? Se borra su ruta de los ajustes y su clave guardada.",
      deleteNo: "No",
      deleteYes: "Eliminar",
      accounts: "Cuentas",
      manageAccount: "Gestionar",
      hideAccount: "Plegar",
      connectedProviders: "Proveedores conectados",
      otherProviders: (n) => n === 1 ? "1 proveedor más con modelos" : n + " proveedores más con modelos",
      otherProvidersHint: "Sin conectar, pero con modelos ya declarados: puedes elegir cuáles se ven en el selector.",
      noConnected: "Todavía no hay proveedores conectados.",
      emptyAccountsTitle: "Sin cuentas todavía",
      emptyAccountsBody: "Conecta Claude Code o Codex y sus cuentas aparecerán aquí con su plan y su estado.",
      emptyConnectedTitle: "Ningún proveedor tiene modelos",
      emptyConnectedBody: "Conecta uno, o declara modelos en la ruta de un proveedor personalizado, y aparecerán aquí y en el selector.",
      emptyAgentsTitle: "No se detectaron agentes externos",
      emptyAgentsBody: "No hay ninguno instalado en este equipo o ninguno respondió. «Buscar de nuevo» vuelve a preguntar.",
      agentsAgain: "Buscar de nuevo",
      offlineTitle: "Sin respuesta del servidor",
      catalogStale: "No se pudo actualizar la lista; se muestra la última que llegó.",
      offlineBody: "La llamada no llegó. Comprueba que CLDESH siga abierto y vuelve a intentarlo.",
      offlineCause: "Qué pasó",
      retryNow: "Reintentar ahora",
      runtimeNote: "Runtime oficial del CLI. No es el modelo homónimo de Zenmux ni de otra API. Conectar esta cuenta no permite automáticamente sus subagentes.",
      runtimeNoteLabel: "Qué runtime es este",
      confirmAccountLogout: "Esto cierra la sesión del CLI en este equipo; las apps de escritorio que compartan el login también pueden cerrarse.",
      confirmProviderDisconnect: (name) => "Se eliminará la credencial guardada de " + name + " en este equipo.",
      closeFlowQuestion: "Hay un inicio de sesión en curso. ¿Cancelarlo y cerrar?",
      keepWaiting: "Seguir esperando",
      cancelAndClose: "Cancelar y cerrar",
      showEmail: "Mostrar correo",
      hideEmail: "Ocultar correo",
      managedBySettings: "Esta cuenta la gestiona el complemento de suscripción de Codex. Ábrelo en Configuración → Codex.",
      apiKeyLabel: (name) => "Clave API de " + name,
      apiKeyReplace: "Ya hay una credencial guardada; guardar una nueva la reemplaza.",
      apiKeyEnv: (v) => "También puedes definir la variable de entorno " + v + ".",
      apiKeyDocs: "¿Dónde consigo la clave?",
      keySaved: "✓ Clave guardada",
      footerHint: "↑↓ para moverte · Enter para elegir",
      codexSaved: "Cuentas guardadas",
      codexEmpty: "Todavía no hay cuentas de ChatGPT guardadas.",
      codexLoading: "Cargando cuentas de ChatGPT…",
      codexActive: "Activa",
      codexUse: "Usar esta",
      codexSwitching: "Cambiando…",
      codexRemove: "Quitar",
      codexRemoving: "Quitando…",
      codexRemoveQuestion: (name) => "¿Quitar «" + name + "» de este equipo? Se borra su sesión guardada. La cuenta activa no cambia.",
      codexAdd: "Agregar cuenta",
      codexAddHint: "Se abre el inicio de sesión de ChatGPT. La cuenta nueva pasa a ser la activa.",
      codexSwitched: "Cuenta activa cambiada.",
      codexRemoved: "Cuenta quitada.",
      codexAdded: "Cuenta agregada.",
      codexSingle: "Esta instalación guarda una sola cuenta de ChatGPT. Gestiónala en Ajustes → ChatGPT (Codex).",
      codexAbsent: "El complemento de ChatGPT no está disponible en esta instalación. Gestiónalo en Ajustes → ChatGPT (Codex).",
      codexFailed: "No se pudo completar la acción con ChatGPT. Inténtalo de nuevo.",
      externalAgents: "Agentes externos",
      externalAgentsHint: "Agentes independientes que conservan sus propios modelos y autenticación. Detectarlos no comprueba tu cuenta, tu cuota ni un modelo utilizable, y no los autoriza como subagentes.",
      externalAgentsUnavailable: "La detección de agentes externos no está disponible en esta instalación.",
      externalAgentsAbout: "Qué cuenta un agente externo",
      externalConnectTitle: "Conectar agentes externos",
      externalConnectHint: "Inicia sesión en Devin o Kiro desde acá: se abre la página oficial y se pega el código (o se confirma un código de dispositivo). CLDESH no guarda el código ni tu credencial; el CLI oficial la guarda en tu equipo.",
      connectExternalAgent: (name) => "Conectar " + name,
      reconnectExternalAgent: (name) => "Reconectar " + name,
      externalConnectFlowTitle: (name) => "Conectar " + name,
      externalConnectCodeLabel: (name) => "Código de " + name,
      externalConnectUnavailable: "La conexión de agentes externos desde el panel no está disponible en esta instalación. Reinicia CLDESH para activarla.",
      externalConnectedOk: (name) => name + " quedó conectado. Para delegarle trabajo, márcalo en «Tus subagentes» (barra lateral → Subagentes).",
      externalConnectDeviceDone: "Cuando lo confirmes en la página, esta ventana se actualiza sola.",
      externalConnectNothing: "Instala Devin o Kiro para poder conectarlos desde acá.",
      refreshAgents: "Actualizar agentes",
      refreshingAgents: "Buscando…",
      noModelsListed: "El agente no anunció modelos en este inventario.",
      codexDone: "Listo",
      sourceLabel: "Fuente del catálogo",
      sourceModels: "Modelos de OpenCode y Cline",
      sourceHint: "Enumera lo que anuncia cada fuente. Ver un modelo no comprueba tu cuenta ni tu cuota, no autoriza subagentes y no crea ninguna ruta en CLDESH.",
      sourceIdle: "Elige la fuente y consulta su catálogo cuando quieras. Nada se consulta solo.",
      sourceConsult: "Consultar catálogo",
      sourceConsulting: "Consultando…",
      sourceAgain: "Volver a consultar",
      sourceCancel: "Cancelar consulta",
      sourceSearch: "Buscar modelo o proveedor…",
      sourceUnavailable: "La consulta de catálogos de orígenes no está disponible en esta instalación. Reinicia CLDESH para activarla.",
      sourceFailed: "No se pudo obtener el catálogo de esta fuente.",
      sourceTimeout: "La consulta tardó demasiado. Inténtalo de nuevo.",
      sourceBlocked: "El sandbox no dejó iniciar el CLI de este origen (procesos hijo bloqueados). Prueba desde una consola sin sandbox o pide permiso para ese comando.",
      blockedBadge: "Bloqueado por el sandbox",
      sourceEmpty: (label) => label + " no devolvió ningún modelo.",
      sourceNoMatch: (q) => "Ningún modelo coincide con «" + q + "».",
      sourceSummary: (total, matched) => total + (total === 1 ? " modelo" : " modelos") + " · " + matched + " con ruta directa · " + (total - matched) + " sin ruta directa",
      sourceTruncated: (n) => "Solo se guardaron los primeros " + n + " modelos del catálogo.",
      sourceObserved: (when) => "Consultado el " + when,
      sourceConnect: "Conectar proveedor en CLDESH",
      sourcePick: "Elegir modelo",
      sourcePickHint: "«Elegir modelo» abre el selector de modelos de CLDESH con el proveedor y el modelo ya escritos en la búsqueda. No cambia tu modelo por ti: elige ahí el que quieras.",
      sourceMatchedTag: "Ruta directa",
      sourceUnmappedTag: "Sin ruta directa",
      sourceUnmappedWhy: "Sin ruta directa en CLDESH: las suscripciones, los planes gratuitos y las ofertas de la fuente no se trasladan a un proveedor de CLDESH.",
      sourceIncomplete: "La fuente no declaró proveedor y modelo por separado; CLDESH no los deduce.",
      sourceNotInCatalog: (id) => "El proveedor «" + id + "» no está en el catálogo de CLDESH de este perfil, así que no hay nada que abrir.",
      sourceCatalogPending: (id) => "Cargando el catálogo de CLDESH para saber si «" + id + "» ya está conectado.",
      sourceCaveat: "Una coincidencia de identificadores no prueba acceso ni cuota. CLDESH no conecta nada por ti: aquí solo abres el flujo que ya existe.",
      sourceWarnOpencode: "Al consultar, CLDESH ejecuta una vez el CLI de OpenCode. Ese CLI puede escribir su propia caché y sus registros en este equipo.",
      sourceRange: (page) => page.from + " a " + page.to + " de " + page.total
    };

    const METHOD_HINTS = {
      account: "Inicia sesión con tu cuenta en la página oficial.",
      oauth: "Autoriza a CLDESH desde la página oficial del proveedor.",
      "api-key": "Pega una clave API del proveedor."
    };

    // El servidor usa el mismo aviso genérico como nota: sin esto se leía dos veces seguidas.
    const extraReviewNote = (note) => Boolean(note) && String(note).trim() !== T.reviewTerms;

    // Estilos: acento, foco y error se leen de los tokens de dsh-cldesh-ui. Los --dshp-* que quedan son los
    // que no tienen un equivalente exacto ahí.
    const CSS = `
[data-dsh-providers]{
  --dshp-accent-solid-hover:var(--cldesh-accent-hover,#175334);
  --dshp-link:var(--cldesh-accent-solid,#1F6B42);
  /* Anillo de foco sólido del tema (3:1 en los dos fondos); el halo translúcido no llegaba. */
  /* #3E9B5F daba 3,5:1 sobre blanco: no alcanza AA como texto («Conectado», avisos de éxito). */
  --dshp-ok:#2E7D4F;
  --dshp-mono:ui-monospace,"Cascadia Code","JetBrains Mono",Consolas,monospace;
  color:var(--dsw-alias-label-primary);
  font-size:13px;
  line-height:20px;
  box-sizing:border-box;
  min-width:0;
}
body[data-ds-dark-theme] [data-dsh-providers]{--dshp-ok:#6BC28A;--dshp-link:var(--cldesh-accent-text,#8ED6AD);--dshp-warn:#E3A857}
[data-dsh-providers] *{box-sizing:border-box}
/* La marca y su animación las publica dsh-cldesh-ui (lib/logo.js); sin él queda un punto. */
.cldesh-ui-spinner{
  display:inline-flex;flex:none;align-items:center;justify-content:center;
  width:1em;height:1em;font-size:var(--cldesh-spinner-size,15px);line-height:1;
  color:var(--cldesh-accent-text,#1F6B42);font-style:normal;
}
.cldesh-ui-spinner::before{
  content:"";display:block;width:1em;height:1em;background:currentColor;-webkit-mask:var(--cldesh-mark-quick,radial-gradient(circle,#000 36%,transparent 40%)) center/100% 100% no-repeat;mask:var(--cldesh-mark-quick,radial-gradient(circle,#000 36%,transparent 40%)) center/100% 100% no-repeat;animation:cldesh-mark-long 1ms 5.2s step-end forwards;
}
@media (prefers-reduced-motion:reduce){
  .cldesh-ui-spinner::before{animation:none;-webkit-mask-image:var(--cldesh-mark,radial-gradient(circle,#000 36%,transparent 40%));mask-image:var(--cldesh-mark,radial-gradient(circle,#000 36%,transparent 40%))}
}
[data-dsh-providers-overlay]{
  position:fixed;inset:0;z-index:1400;display:flex;align-items:flex-start;justify-content:center;
  padding:8vh 16px 16px;background:rgba(18,18,16,.35);pointer-events:auto;overflow:hidden;
}
body[data-ds-dark-theme] [data-dsh-providers-overlay]{background:rgba(0,0,0,.5)}
body[data-ds-dark-theme] [data-dsh-providers] select{color-scheme:dark}
.dshp-modal{
  width:min(580px,100%);max-height:min(680px,82vh);display:flex;flex-direction:column;overflow:hidden;
  border-radius:16px;border:1px solid var(--dsw-alias-border-l2);
  background:var(--dsw-specific-menu,var(--dsw-alias-bg-layer-1));box-shadow:0 16px 48px rgba(0,0,0,.2);
}
.dshp-head{display:flex;align-items:center;gap:8px;padding:12px 14px 0 14px;min-width:0}
.dshp-title{flex:1;min-width:0;margin:0;font-size:15px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dshp-tabs{display:flex;gap:2px;padding:8px 14px 0;border-bottom:1px solid var(--dsw-alias-border-l1);flex:none}
.dshp-tab{all:unset;cursor:pointer;padding:5px 10px;font-size:13px;border-radius:8px 8px 0 0;color:var(--cldesh-muted,var(--dsw-alias-label-secondary));border-bottom:2px solid transparent;margin-bottom:-1px}
.dshp-tab:hover{color:var(--dsw-alias-label-secondary)}
.dshp-tab[aria-selected="true"]{color:var(--dsw-alias-label-primary);border-bottom-color:var(--cldesh-accent,#2F8A57)}
.dshp-tab:focus-visible{outline:2px solid var(--cldesh-focus,#1F6B42);outline-offset:-2px}
.dshp-body{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;padding:12px 14px 14px}
.dshp-foot{padding:8px 14px;border-top:1px solid var(--dsw-alias-border-l1);font-size:12px;color:var(--cldesh-muted,var(--dsw-alias-label-secondary));flex:none}
.dshp-foot kbd{font:inherit;font-size:11px;padding:0 4px;border:1px solid var(--dsw-alias-border-l2);border-radius:4px;background:var(--dsw-alias-bg-layer-2)}
.dshp-icon-btn{all:unset;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:8px;color:var(--dsw-alias-label-secondary);flex:none}
.dshp-icon-btn:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dshp-icon-btn:focus-visible{outline:2px solid var(--cldesh-focus,#1F6B42);outline-offset:1px}
.dshp-btn{
  appearance:none;cursor:pointer;font:inherit;font-size:13px;line-height:18px;padding:6px 12px;border-radius:9px;
  border:1px solid var(--dsw-alias-border-l3);background:var(--dsw-alias-button-elevated-fill,transparent);color:var(--dsw-alias-label-primary);
  display:inline-flex;align-items:center;gap:6px;white-space:nowrap;
}
.dshp-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}
.dshp-btn:focus-visible{outline:2px solid var(--cldesh-focus,#1F6B42);outline-offset:1px}
.dshp-btn:disabled{opacity:.5;cursor:not-allowed}
/* El texto blanco va sobre el tono sólido del tema (#1F6B42): 6,2:1. */
.dshp-btn-accent{color:var(--cldesh-accent-text,#1F6B42);border-color:color-mix(in srgb,var(--cldesh-accent,#2F8A57) 45%,transparent)}
.dshp-btn-accent:hover:not(:disabled){background:var(--cldesh-panel-active,rgb(var(--cldesh-accent-rgb,47 138 87)/.1))}
.dshp-btn-primary{background:var(--cldesh-accent-solid,#1F6B42);border-color:var(--cldesh-accent-solid,#1F6B42);color:#fff}
.dshp-btn-primary:hover:not(:disabled){background:var(--dshp-accent-solid-hover)}
/* Secundario de verdad: fondo transparente y borde tenue, para que siga leyéndose como botón. */
.dshp-btn-ghost{border-color:var(--dsw-alias-border-l2);background:transparent;color:var(--dsw-alias-label-secondary)}
.dshp-btn-ghost:hover:not(:disabled){border-color:var(--dsw-alias-border-l3)}
.dshp-btn-danger{color:var(--cldesh-error,#BF4D43);border-color:currentColor;background:transparent}
.dshp-row-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}
.dshp-input{
  width:100%;height:36px;padding:0 10px;border-radius:9px;font:inherit;font-size:13px;
  border:1px solid var(--dsw-alias-border-l3);background:var(--dsw-specific-input-major,var(--dsw-alias-bg-base));color:var(--dsw-alias-label-primary);
}
.dshp-input:focus{outline:none;border-color:var(--cldesh-accent,#2F8A57);box-shadow:0 0 0 2px var(--cldesh-focus,#1F6B42)}
.dshp-input:user-invalid,.dshp-input[aria-invalid="true"]{border-color:var(--cldesh-error,#BF4D43)}
.dshp-input:user-invalid:focus,.dshp-input[aria-invalid="true"]:focus{box-shadow:0 0 0 2px var(--cldesh-error,#BF4D43)}
.dshp-search{margin:0 0 8px}
.dshp-sticky{
  position:sticky;top:-12px;z-index:2;margin:-12px -14px 6px;padding:10px 14px 6px;
  background:var(--dsw-specific-menu,var(--dsw-alias-bg-layer-1));border-bottom:1px solid var(--dsw-alias-border-l1);
}
.dshp-sticky .dshp-chips{margin-bottom:0}
.dshp-key-wrap{display:flex;align-items:center;gap:6px}
.dshp-key-wrap .dshp-input{flex:1;min-width:0}
.dshp-key-toggle{flex:none;height:36px;padding:0 10px;font-size:12px}
/* Título de sección con la regla que cierra la línea: el mismo gesto en todas las listas. */
.dshp-section{display:flex;align-items:center;gap:8px;margin:14px 0 6px;font-size:11.5px;font-weight:600;letter-spacing:0;text-transform:none;color:var(--dsw-alias-label-secondary)}
.dshp-section::after{content:"";flex:1;height:1px;background:var(--dsw-alias-border-l1)}
.dshp-list{display:flex;flex-direction:column;gap:2px}
/* Fila-tarjeta: marca, nombre y «qué desbloquea» a la izquierda; estado y acción siempre en la misma columna derecha. */
.dshp-opt{
  all:unset;cursor:pointer;display:grid;align-items:center;column-gap:10px;row-gap:1px;padding:8px 10px;border-radius:10px;min-width:0;
  grid-template-columns:auto minmax(0,1fr) auto auto;grid-template-areas:"mark name meta go" "mark unlocks state go";
}
/* La fila elegida lleva anillo: el tinte se leía como «conectada». */
.dshp-opt[aria-selected="true"]{outline:2px solid var(--cldesh-focus,#1F6B42);outline-offset:-2px}
.dshp-opt:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dshp-opt:focus-visible{outline:2px solid var(--cldesh-focus,#1F6B42);outline-offset:-2px}
.dshp-opt>.dshp-mark{grid-area:mark}
.dshp-opt>.dshp-name{grid-area:name}
.dshp-opt>.dshp-unlocks{grid-area:unlocks}
.dshp-opt>.dshp-meta{grid-area:meta;justify-self:end}
.dshp-opt>.dshp-state{grid-area:state;justify-self:end}
.dshp-opt>.dshp-go{grid-area:go;justify-self:end}
.dshp-unlocks{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;line-height:16px;color:var(--cldesh-muted,var(--dsw-alias-label-secondary))}
/* Acción principal de la fila: texto, sin flecha; el color es el del enlace del tema (5,1:1 en claro). */
.dshp-go{flex:none;font-size:12px;line-height:16px;font-weight:600;color:var(--dshp-link);white-space:nowrap}
.dshp-mark{flex:none;display:inline-flex;align-items:center;justify-content:center}
.dshp-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dshp-name[data-strong]{font-weight:600}
/* El tipo de proveedor es texto callado; el estado es la única pastilla con cuerpo. */
.dshp-tag{flex:none;font-size:11px;line-height:16px;font-weight:500;padding:1px 6px;border-radius:4px;background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary);white-space:nowrap}
.dshp-meta{flex:none;font-size:12px;color:var(--cldesh-muted,var(--dsw-alias-label-secondary))}
.dshp-muted{color:var(--cldesh-muted,var(--dsw-alias-label-secondary));margin:4px 0}
.dshp-error{color:var(--cldesh-error,#BF4D43);margin:6px 0}
.dshp-ok{color:var(--dshp-ok);margin:6px 0}
.dshp-provider-head{display:flex;align-items:center;gap:10px;margin-bottom:10px;min-width:0}
.dshp-provider-head .dshp-mark .dsh-logo{--dsh-logo-size:36px}
.dshp-provider-id{flex:1;min-width:0}
.dshp-provider-title{font-size:15px;line-height:20px;font-weight:600}
.dshp-provider-meta{margin-top:2px;font-size:12px;line-height:16px;color:var(--cldesh-muted,var(--dsw-alias-label-secondary))}
.dshp-step-title{margin:0 0 8px;font-size:13px;font-weight:600}
.dshp-link-row{margin:12px 0 0;font-size:12px}
.dshp-methods{display:flex;flex-direction:column;gap:8px}
.dshp-method{
  appearance:none;font:inherit;text-align:left;cursor:pointer;width:100%;padding:12px 14px;border-radius:12px;
  border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1,transparent);color:var(--dsw-alias-label-primary);
}
.dshp-method:hover:not(:disabled){border-color:var(--cldesh-accent,#2F8A57)}
.dshp-method:focus-visible{outline:2px solid var(--cldesh-focus,#1F6B42);outline-offset:2px}
.dshp-method:disabled{cursor:not-allowed;opacity:.6}
.dshp-method strong{display:block;font-size:14px;font-weight:600}
.dshp-method span{display:block;margin-top:2px;color:var(--cldesh-muted,var(--dsw-alias-label-secondary));font-size:12px}
.dshp-method .dshp-review{color:var(--dshp-link)}
.dshp-card{border:1px solid var(--dsw-alias-border-l2);border-radius:12px;padding:12px 14px;margin:8px 0;min-width:0}
.dshp-card-head{display:flex;align-items:center;gap:8px;min-width:0}
.dshp-dot{flex:none;width:8px;height:8px;border-radius:50%;corner-shape:round;background:var(--dsw-alias-label-caption,#A3A39E)}
.dshp-dot[data-state="connected"]{background:var(--dshp-ok)}
.dshp-dot[data-state="error"]{background:var(--cldesh-error,#BF4D43)}
.dshp-identity{all:unset;box-sizing:border-box;display:inline-flex;align-items:center;min-height:24px;cursor:pointer;color:var(--dsw-alias-label-secondary);font-size:12px;text-decoration:underline dotted;text-underline-offset:2px}
.dshp-identity:hover{color:var(--dsw-alias-label-primary)}
.dshp-identity:focus-visible{outline:2px solid var(--cldesh-focus,#1F6B42);border-radius:4px}
.dshp-confirm{margin-top:10px;padding:10px 12px;border-radius:10px;background:var(--dsw-alias-bg-layer-2)}
.dshp-banner{margin:10px 14px 0;padding:10px 12px;border-radius:10px;background:var(--dsw-alias-state-business-tertiary,var(--dsw-alias-bg-layer-2))}
/* Un refresco fallido no puede verse igual que una lista buena: aviso con la causa y la salida.
   Sin fondo propio: el par error/fondo del panel ya está medido y un tinte bajaba a 4,18:1 en claro. */
.dshp-stale{margin:8px 0}
.dshp-stale p{margin:0}
/* Tamaño del indicador único en el panel y en las tarjetas: 14 px, como el aviso de reconexión de
   dsh-cldesh-ui. El hueco a la derecha y el apoyo sobre la línea de texto son los del aro anterior. */
[data-dsh-providers] .cldesh-ui-spinner{--cldesh-spinner-size:14px;vertical-align:-2px;margin-right:8px}
.dshp-steps{margin:6px 0 10px;padding-left:20px}
.dshp-steps li{margin:2px 0}
.dshp-code{
  display:inline-block;font-family:var(--dshp-mono);font-size:24px;line-height:32px;letter-spacing:.12em;font-weight:600;
  padding:8px 14px;border-radius:10px;background:var(--dsw-alias-bg-layer-2);user-select:all;word-break:break-all;
}
.dshp-code-row{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin:8px 0}
.dshp-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0}
.dshp-form{display:flex;flex-direction:column;gap:8px;margin-top:6px}
/* El peso va en la etiqueta suelta, no en el label que envuelve el campo: con label con 600
   el font:inherit del input heredaba la negrita y el texto escrito salía en negrita. */
.dshp-form label,.dshp-field>span:first-child{font-weight:600}
.dshp-field .dshp-input{font-weight:400}
.dshp-field{display:flex;flex-direction:column;gap:4px}
.dshp-field .dshp-muted{font-weight:400;font-size:12px}
.dshp-field textarea.dshp-input{resize:vertical;min-height:64px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
.dshp-models{display:flex;flex-direction:column;gap:8px;margin-top:10px;padding-top:10px;border-top:1px solid rgba(127,127,127,.28)}
.dshp-models-bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.dshp-models-bar .dshp-input{flex:1 1 220px;min-width:0}
.dshp-models-count{margin:0;font-size:12px;white-space:nowrap}
.dshp-models-list{list-style:none;margin:0;padding:4px;max-height:340px;overflow:auto;overscroll-behavior:contain;border:1px solid rgba(127,127,127,.28);border-radius:10px}
.dshp-models-list li{margin:0;padding:0}
.dshp-models-row{display:flex;align-items:flex-start;gap:9px;padding:6px 8px;border-radius:7px;min-height:32px;cursor:pointer}
.dshp-models-row:hover{background:rgba(127,127,127,.12)}
.dshp-models-row input{margin:2px 0 0;width:16px;height:16px;accent-color:var(--cldesh-accent-solid,#1F6B42);cursor:pointer}
.dshp-models-row input:focus-visible{outline:2px solid var(--cldesh-focus,#1F6B42);outline-offset:2px}
.dshp-models-row:has(input:disabled){opacity:.6;cursor:default}
.dshp-models-text{display:flex;flex-direction:column;min-width:0}
.dshp-models-name{font-weight:400;overflow-wrap:anywhere}
.dshp-models-id{font-family:var(--dshp-mono);font-size:11px;overflow-wrap:anywhere}
.dshp-models-state{display:flex;flex-direction:column;align-items:flex-start;gap:6px;padding:10px 2px}
.dshp-models-add{display:flex;flex-direction:column;gap:6px;padding-top:8px;border-top:1px solid rgba(127,127,127,.2);margin-top:2px}
.dshp-models-add label{font-weight:600}
.dshp-link{color:var(--dshp-link);text-decoration:underline;text-underline-offset:2px}
.dshp-success{font-size:15px;font-weight:600;color:var(--dshp-ok)}
.dshp-embedded{max-width:760px}
.dshp-embedded h2{margin:0 0 4px;font-size:16px;font-weight:600}
.dshp-codex-row{padding:8px 0}
.dshp-codex-row+.dshp-codex-row{border-top:1px solid var(--dsw-alias-border-l1)}
.dshp-codex-row .dshp-row-actions{margin-top:8px}
.dshp-sources{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0 0}
/* Selección por borde y peso, no por color del texto: el acento como texto no llega a AA a 13 px. */
.dshp-btn[aria-pressed="true"]{border-color:var(--cldesh-accent,#2F8A57);box-shadow:inset 0 0 0 1px var(--cldesh-accent,#2F8A57);font-weight:600}
.dshp-source-report{margin:8px 0 0}
.dshp-source-row{margin:6px 0;padding:10px 12px}
.dshp-source-id{display:block;margin-top:2px;font-family:var(--dshp-mono);font-size:11.5px;line-height:16px;color:var(--cldesh-muted,var(--dsw-alias-label-secondary));overflow-wrap:anywhere}
.dshp-source-pager{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:8px}
/* Estado de cada cuenta con texto, no solo con el color del punto. En claro la capa de fondo 2
   es blanca como el modal, así que la pastilla necesita el tinte de interacción y un borde para existir. */
.dshp-state{flex:none;font-size:11px;line-height:16px;padding:1px 7px;border-radius:999px;background:var(--dsw-alias-interactive-bg-hover);border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary)}
.dshp-state[data-state="connected"]{color:var(--dshp-ok)}
.dshp-state[data-state="error"]{color:var(--cldesh-error,#BF4D43)}
.dshp-state[data-state="warn"]{color:var(--dshp-warn,var(--cldesh-warn,#9A6412))}
.dshp-warn-text{color:var(--dsw-alias-label-primary);margin:4px 0}
.dshp-dot[data-state="warn"]{background:var(--dshp-warn,#9A5B13)}
/* Resumen del encabezado: cifra grande y etiqueta corta, en una sola línea que envuelve. */
.dshp-summary{display:flex;flex-wrap:wrap;align-items:baseline;gap:0 16px;margin:0 0 10px;font-size:12px;line-height:18px;color:var(--cldesh-muted,var(--dsw-alias-label-secondary))}
.dshp-summary span{white-space:nowrap}
.dshp-summary b{font-size:15px;line-height:20px;font-weight:600;color:var(--dsw-alias-label-primary);font-variant-numeric:tabular-nums}
.dshp-summary [data-tone="ok"] b{color:var(--dshp-ok)}
.dshp-lede{margin:0 0 10px;font-size:12px;line-height:17px;color:var(--cldesh-muted,var(--dsw-alias-label-secondary))}
/* Filtros por estado: la forma de píldora aquí sí dice «filtro», por eso es la única del panel. */
.dshp-chips{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:0 0 10px}
.dshp-chip{appearance:none;cursor:pointer;display:inline-flex;align-items:center;gap:6px;min-height:26px;padding:3px 10px;border-radius:999px;font:inherit;font-size:12px;line-height:16px;border:1px solid var(--dsw-alias-border-l2);background:transparent;color:var(--dsw-alias-label-secondary)}
.dshp-chip:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dshp-chip:focus-visible{outline:2px solid var(--cldesh-focus,#1F6B42);outline-offset:1px}
.dshp-chip[aria-pressed="true"]{border-color:var(--cldesh-accent,#2F8A57);font-weight:600;color:var(--dsw-alias-label-primary)}
.dshp-chip b{font-weight:600;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-primary)}
/* Alta de proveedor: misma familia que una fila, con borde discontinuo porque todavía no existe. */
.dshp-add{appearance:none;cursor:pointer;display:flex;align-items:center;gap:10px;width:100%;min-height:44px;margin:0 0 10px;padding:8px 10px;border-radius:10px;font:inherit;text-align:left;border:1px dashed var(--dsw-alias-border-l3);background:transparent;color:var(--dsw-alias-label-primary)}
.dshp-add:hover{background:var(--dsw-alias-interactive-bg-hover);border-color:var(--cldesh-accent,#2F8A57)}
.dshp-add:focus-visible{outline:2px solid var(--cldesh-focus,#1F6B42);outline-offset:1px}
.dshp-add-mark{flex:none;display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;font-size:15px;line-height:1;color:var(--dsw-alias-label-secondary)}
.dshp-add-body{min-width:0;display:flex;flex-direction:column}
.dshp-add-body strong{font-size:13px;font-weight:600}
.dshp-add-body span{font-size:12px;line-height:16px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--cldesh-muted,var(--dsw-alias-label-secondary))}
/* Estado vacío: borde discontinuo y una frase que dice qué hacer. */
.dshp-empty{margin:8px 0;padding:12px 14px;border:1px dashed var(--dsw-alias-border-l3);border-radius:12px;background:var(--dsw-alias-bg-layer-1)}
.dshp-empty p{margin:0}
.dshp-empty strong{display:block;margin-bottom:2px;font-size:13px;font-weight:600;color:var(--dsw-alias-label-primary)}
.dshp-empty span{display:block;font-size:12px;line-height:17px;color:var(--cldesh-muted,var(--dsw-alias-label-secondary))}
.dshp-empty .dshp-row-actions{margin-top:10px}
/* Tarjeta de cuenta o de proveedor conectado: marca, nombre y una línea; estado y acciones al mismo lado. */
.dshp-card{background:var(--dsw-alias-bg-layer-1)}
.dshp-card-head{display:flex;flex-wrap:wrap;align-items:center;gap:8px;min-width:0}
.dshp-card-head>.dshp-name{flex:1 1 120px;min-width:0;font-size:13px}
.dshp-card-line{margin:6px 0 0;font-size:12px;line-height:16px;color:var(--cldesh-muted,var(--dsw-alias-label-secondary))}
.dshp-card>.dshp-row-actions{margin-top:8px}
.dshp-account-toggle{flex:none}
.dshp-account-body{margin-top:2px}
/* Texto largo que estorba a la lectura rápida: plegado, nunca a la vista por defecto. */
.dshp-more{margin:8px 0 0;font-size:12px;line-height:16px;color:var(--cldesh-muted,var(--dsw-alias-label-secondary))}
.dshp-more>summary{cursor:pointer;color:var(--dshp-link);text-underline-offset:2px}
.dshp-more>summary:focus-visible{outline:2px solid var(--cldesh-focus,#1F6B42);outline-offset:2px;border-radius:4px}
.dshp-more p{margin:6px 0 0}
/* Formulario integrado: misma cabecera que un paso y campos en una tarjeta. */
.dshp-formpage{display:flex;flex-direction:column;gap:10px}
.dshp-formpage .dshp-form{margin-top:0}
.dshp-formcard{padding:12px;border:1px solid var(--dsw-alias-border-l2);border-radius:12px;background:var(--dsw-alias-bg-layer-1)}
.dshp-formgrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.dshp-formgrid>.dshp-span{grid-column:1/-1}
.dshp-hint{display:block;font-size:12px;line-height:16px;color:var(--cldesh-muted,var(--dsw-alias-label-secondary))}
.dshp-formfoot{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:2px}
@media (max-width:520px){
  .dshp-formgrid{grid-template-columns:minmax(0,1fr)}
  /* En un teléfono el ancho es para lo que desbloquea: dos líneas y fuera el conteo de modelos. */
  .dshp-opt>.dshp-meta{display:none}
  .dshp-opt>.dshp-unlocks{white-space:normal;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
}
/* Toques de 44 px y modal a pantalla completa en teléfonos. */
@media (pointer:coarse),(max-width:760px){
  .dshp-btn,.dshp-tab,.dshp-opt,.dshp-identity{min-height:44px}
  .dshp-models-row{min-height:44px}
  .dshp-chip,.dshp-more>summary{min-height:44px}
  .dshp-more>summary{padding:14px 0}
  .dshp-icon-btn{width:44px;height:44px}
  .dshp-input,.dshp-key-toggle{height:44px}
}
[data-dsh-provider-rail]>button{background:transparent;transition:background-color .12s ease}
[data-dsh-provider-rail]>button:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.06))}
[data-dsh-provider-rail]>button:focus-visible{outline:2px solid var(--cldesh-focus,#1F6B42);outline-offset:-2px}
@media (pointer:coarse){
  [data-dsh-provider-rail]{min-block-size:44px}
  [data-dsh-provider-rail]:not([data-wide]),[data-dsh-provider-rail]>button{min-inline-size:44px}
  [data-dsh-provider-rail]>button{min-block-size:44px}
}
@media (max-width:760px){
  [data-dsh-providers-overlay]{padding:0;align-items:stretch}
  .dshp-modal{width:100%;max-height:none;height:100%;border-radius:0;border:0}
  .dshp-code{font-size:20px;letter-spacing:.08em}
}
/* Entrada suave MOTION 2: velo y modal se desvanecen en 150 ms. */
[data-dsh-providers-overlay]{transition:opacity 150ms cubic-bezier(0.2,0,0,1),transform 150ms cubic-bezier(0.2,0,0,1)}
[data-dsh-providers-overlay]{@starting-style{opacity:0}}
.dshp-modal{transition:opacity 150ms cubic-bezier(0.2,0,0,1),transform 150ms cubic-bezier(0.2,0,0,1)}
.dshp-modal{@starting-style{opacity:0;transform:translateY(4px)}}
.dshp-tab{transition:opacity 150ms cubic-bezier(0.2,0,0,1),transform 150ms cubic-bezier(0.2,0,0,1)}
.dshp-opt{transition:opacity 150ms cubic-bezier(0.2,0,0,1),transform 150ms cubic-bezier(0.2,0,0,1)}
.dshp-method{transition:opacity 150ms cubic-bezier(0.2,0,0,1),transform 150ms cubic-bezier(0.2,0,0,1)}
.dshp-btn:active{transform:translateY(1px)}
.dshp-icon-btn:active{transform:translateY(1px)}
.dshp-tab:active{transform:translateY(1px)}
.dshp-opt:active{transform:translateY(1px)}
.dshp-method:active{transform:translateY(1px)}
@media (prefers-reduced-motion: reduce){[data-dsh-providers-overlay],.dshp-modal,.dshp-tab,.dshp-opt,.dshp-method{transition:none;transform:none}}
@media (prefers-reduced-motion: reduce){[data-dsh-provider-rail]>button,.dshp-btn:active,.dshp-icon-btn:active,.dshp-tab:active,.dshp-opt:active,.dshp-method:active{transition:none;transform:none}}
.dshp-card-extra .dshp-btn{font-size:12px;padding:3px 10px}
/* «Modelos nuevos»: diálogo modal nativo, en la capa superior por encima de Ajustes y Proveedores. */
.dshp-news{
  pointer-events:auto;width:min(860px,calc(100vw - 24px));height:min(720px,calc(100dvh - 24px));max-width:none;max-height:none;
  margin:auto;padding:0;border:1px solid var(--dsw-alias-border-l2);border-radius:16px;overflow:hidden;text-align:left;
  background:var(--dsw-specific-menu,var(--dsw-alias-bg-layer-1));box-shadow:0 16px 48px rgba(0,0,0,.25);
}
body[data-ds-dark-theme] .dshp-news{color-scheme:dark}
.dshp-news[open]{display:flex;flex-direction:column}
.dshp-news:modal{overscroll-behavior:contain}
.dshp-news::backdrop{background:rgba(18,18,16,.45);overflow:hidden;overscroll-behavior:contain}
.dshp-news-head{flex:none;display:flex;align-items:flex-start;gap:8px;padding:14px 16px 0}
.dshp-news-heading{flex:1;min-width:0}
.dshp-news-heading h2{margin:0;font-size:16px;line-height:22px;font-weight:600}
.dshp-news-tools{flex:none;display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,2fr) minmax(0,.9fr);gap:8px;padding:8px 16px}
.dshp-news-status{flex:none;min-height:20px;padding:0 16px 6px;font-size:12px;color:var(--cldesh-muted,var(--dsw-alias-label-secondary))}
.dshp-news-list{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;padding:4px 10px 10px;border-top:1px solid var(--dsw-alias-border-l1)}
.dshp-news-list ul{list-style:none;margin:0;padding:0}
.dshp-news-row label{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;column-gap:10px;min-height:44px;padding:6px;border-radius:9px;cursor:pointer}
.dshp-news-row label:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dshp-news-row label:has(input:disabled){cursor:default}
.dshp-news-row input,.dshp-news-other input{width:16px;height:16px;margin:0;accent-color:var(--cldesh-accent,#2F8A57)}
.dshp-news-text{display:flex;flex-direction:column;min-width:0}
.dshp-news-name{font-weight:600;overflow-wrap:anywhere}
.dshp-news-id{font-family:var(--dshp-mono);font-size:11px;line-height:15px;overflow-wrap:anywhere;color:var(--cldesh-muted,var(--dsw-alias-label-secondary))}
.dshp-news-blocked{font-size:11.5px;line-height:16px;color:var(--cldesh-warn,#9A5B13)}
.dshp-news-tags{display:flex;flex-wrap:wrap;justify-content:flex-end;align-items:center;gap:4px 6px;max-width:300px}
.dshp-news-recent{color:var(--dshp-link);font-weight:600}
.dshp-news-group{padding:10px 6px 4px;font-size:11.5px;font-weight:600;color:var(--dsw-alias-label-secondary)}
.dshp-news-empty{padding:28px 12px;text-align:center;color:var(--cldesh-muted,var(--dsw-alias-label-secondary))}
.dshp-news-issues ul{margin:6px 0}
.dshp-news-issues li{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:3px 0;font-size:12px}
.dshp-news-more{display:flex;margin:8px auto 0}
.dshp-news-message{flex:none;margin:0;padding:6px 16px 0}
.dshp-news-foot{flex:none;display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:10px 16px;border-top:1px solid var(--dsw-alias-border-l1)}
.dshp-news-other{display:flex;align-items:center;gap:6px;font-size:12px;cursor:pointer}
.dshp-news-spacer{flex:1}
@media (max-width:600px){
  .dshp-news{width:100vw;height:100dvh;border:0;border-radius:0}
  .dshp-news-tools{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}
  .dshp-news-search{grid-column:1/-1;order:-1}
  .dshp-news-row label{grid-template-columns:auto minmax(0,1fr)}
  .dshp-news-tags{grid-column:2;justify-content:flex-start;max-width:none}
}
`;

    // Utilidades puras (exportadas en __test)
    function makeStore(initial) {
      let snapshot = initial;
      const listeners = new Set();
      return {
        getSnapshot: () => snapshot,
        subscribe(listener) {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        set(next) {
          snapshot = next;
          for (const listener of [...listeners]) listener();
        }
      };
    }

    function normalizeText(value) {
      let text = String(value == null ? "" : value);
      if (typeof text.normalize === "function") text = text.normalize("NFD");
      return text.replace(/[̀-ͯ]/g, "").toLowerCase().trim();
    }

    function providerName(p) {
      return p && typeof p.name === "string" && p.name ? p.name : p && typeof p.id === "string" ? p.id : "";
    }

    /** Nombre en una línea con elipsis; `title` deja leer el texto completo cuando se corta. */
    function nameText(text, strong) {
      const value = text == null ? "" : String(text);
      return h("span", { className: "dshp-name", "data-strong": strong ? "" : undefined, title: value || undefined }, value);
    }

    /** Filtra por nombre, id, tipo o variable de entorno; todas las palabras deben coincidir. */
    function filterProviders(providers, query) {
      const list = Array.isArray(providers) ? providers.filter((p) => p && typeof p.id === "string") : [];
      const tokens = normalizeText(query).split(/\s+/).filter(Boolean);
      if (tokens.length === 0) return list.slice();
      return list.filter((p) => {
        const hay = normalizeText([providerName(p), p.id, KIND_LABELS[p.kind] || "", p.envVar || ""].join(" "));
        return tokens.every((t) => hay.includes(t));
      });
    }

    function compareNames(a, b) {
      const an = providerName(a);
      const bn = providerName(b);
      const byName = typeof an.localeCompare === "function" ? an.localeCompare(bn, "es", { sensitivity: "base" }) : 0;
      return byName !== 0 ? byName : (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    }

    function isPopular(p) {
      return Boolean(p && (p.popular === true || POPULAR_ORDER.includes(p.id)));
    }

    /** Populares (orden fijo) y el resto de la A a la Z, sin duplicados. */
    function sortProviders(providers) {
      const list = Array.isArray(providers) ? providers.filter((p) => p && typeof p.id === "string") : [];
      const rank = (p) => {
        const i = POPULAR_ORDER.indexOf(p.id);
        return i < 0 ? POPULAR_ORDER.length : i;
      };
      const popular = list.filter(isPopular).sort((a, b) => rank(a) - rank(b) || compareNames(a, b));
      const all = list.filter((p) => !isPopular(p)).sort(compareNames);
      return { popular, all };
    }

    /** Filtros de la lista de conexión: por estado. El texto libre lo resuelve la búsqueda. */
    const PROVIDER_FILTERS = Object.freeze(["all", "connected", "unconnected"]);

    function providerFilter(value) {
      return PROVIDER_FILTERS.includes(value) ? value : "all";
    }

    function filterByState(providers, filter) {
      const list = Array.isArray(providers) ? providers.filter((p) => p && typeof p.id === "string") : [];
      const key = providerFilter(filter);
      if (key === "connected") return list.filter((p) => p.connected === true);
      // «Por conectar» son los que hoy se pueden conectar: el que no tiene método usable no entra,
      // así la cifra del filtro y la del resumen dicen lo mismo.
      if (key === "unconnected") return list.filter((p) => p.connected !== true && usableMethods(p).length > 0);
      return list.slice();
    }

    /** Métodos que hoy se pueden usar: uno bloqueado no es una salida. */
    function usableMethods(provider) {
      const methods = Array.isArray(provider && provider.authMethods) ? provider.authMethods : [];
      return methods.filter((m) => m && typeof m.id === "string" && m.policy !== "blocked");
    }

    /** Conectar esta tarjeta exige pegar una clave: no hay cuenta ni OAuth disponible. */
    function needsApiKey(provider) {
      const usable = usableMethods(provider);
      return usable.length > 0 && usable.every((m) => m.id === "api-key");
    }

    /** Cifras del encabezado: conectados, por conectar y cuántos de esos piden clave. */
    function providerSummary(providers) {
      const list = Array.isArray(providers) ? providers.filter((p) => p && typeof p.id === "string") : [];
      const connected = list.filter((p) => p.connected === true).length;
      const pending = list.filter((p) => p.connected !== true && usableMethods(p).length > 0);
      return { total: list.length, connected, connectable: pending.length, needsKey: pending.filter(needsApiKey).length };
    }

    /** Conectados primero, después populares y el resto; cada proveedor aparece una sola vez. */
    function providerGroups(providers, filter) {
      const sorted = sortProviders(filterByState(providers, filter));
      return {
        connected: sorted.popular.filter((p) => p.connected === true).concat(sorted.all.filter((p) => p.connected === true)),
        popular: sorted.popular.filter((p) => p.connected !== true),
        all: sorted.all.filter((p) => p.connected !== true)
      };
    }

    function flattenGroups(groups) {
      return groups.connected.concat(groups.popular, groups.all);
    }

    function isTerminalPhase(phase) {      return TERMINAL_PHASES.includes(phase);
    }

    /** Solo URLs https (el host ya valida el origen; esto es una segunda barrera). */
    function safeUrl(value) {
      if (typeof value !== "string" || value.length === 0 || value.length > 4096) return undefined;
      if (typeof URL === "function") {
        try {
          const url = new URL(value);
          return url.protocol === "https:" ? url.href : undefined;
        } catch (_) {
          return undefined;
        }
      }
      return /^https:\/\/[^\s"'<>\\]+$/i.test(value) ? value : undefined;
    }

    function formatCountdown(ms) {
      if (typeof ms !== "number" || !isFinite(ms)) return "";
      const total = Math.max(0, Math.ceil(ms / 1000));
      const hours = Math.floor(total / 3600);
      const minutes = Math.floor((total % 3600) / 60);
      const seconds = total % 60;
      const ss = String(seconds).padStart(2, "0");
      return hours > 0 ? hours + ":" + String(minutes).padStart(2, "0") + ":" + ss : minutes + ":" + ss;
    }

    function maskEmail(value) {
      if (typeof value !== "string" || !value.includes("@")) return "••••";
      const parts = value.split("@");
      const local = parts[0];
      const domain = parts.slice(1).join("@");
      // El proveedor puede devolver `""@dominio` o `"  "@dominio`: sin esta guarda la máscara queda
      // como `••@dominio`, que parece un correo real en vez de «oculto».
      if (local.length === 0) return "••@" + domain;
      if (local.length <= 2) return local.slice(0, 1) + "••@" + domain;
      return local[0] + "•••" + local[local.length - 1] + "@" + domain;
    }

    function validateApiKey(value) {
      if (typeof value !== "string" || value.trim() === "") return { ok: false, error: "Introduce una clave API." };
      const key = value.trim();
      if (/\s/.test(key)) return { ok: false, error: "La clave no puede contener espacios." };
      if (key.length < 8) return { ok: false, error: "La clave es demasiado corta (mínimo 8 caracteres)." };
      if (key.length > 512) return { ok: false, error: "La clave es demasiado larga (máximo 512 caracteres)." };
      return { ok: true, value: key };
    }

    function validateLoginCode(value) {
      if (typeof value !== "string" || value.trim() === "") return { ok: false, error: "Pega el código que muestra la página." };
      const code = value.trim();
      if (code.length > 512) return { ok: false, error: "El código es demasiado largo." };
      const isUrl = /^https?:\/\//i.test(code);
      const allowed = isUrl ? /^[A-Za-z0-9#._~\-/:?=&%]+$/ : /^[A-Za-z0-9#._~-]+$/;
      if (!allowed.test(code)) return { ok: false, error: "El código contiene caracteres no válidos." };
      return { ok: true, value: code };
    }

    /** El código que entrega la página de Devin puede ser más largo y llevar otros caracteres. */
    function validateExternalLoginCode(value) {
      if (typeof value !== "string" || value.trim() === "") return { ok: false, error: "Pega el código que muestra la página de inicio de sesión de Devin." };
      const code = value.trim();
      if (code.length > 4096) return { ok: false, error: "El código es demasiado largo." };
      if (CONTROL_CHAR.test(code)) return { ok: false, error: "El código contiene caracteres no válidos." };
      return { ok: true, value: code };
    }

    function formatLatency(ms) {
      if (typeof ms !== "number" || !isFinite(ms) || ms < 0) return "";
      return (ms / 1000).toFixed(1) + " s";
    }

    function testResultText(result) {
      if (result && result.ok === true) {
        const latency = formatLatency(result.latencyMs);
        return "✓ Responde" + (latency ? " (" + latency + ")" : "");
      }
      const message = result && typeof result.message === "string" && result.message ? result.message : "No responde";
      return "✗ " + message;
    }

    /** UI derivada de un FlowView del host. */
    function flowViewModel(flow, now) {
      if (!flow || typeof flow !== "object" || typeof flow.phase !== "string") {
        return { kind: "idle", phase: null, terminal: true, canCancel: false, canRetry: false };
      }
      const phase = flow.phase;
      const terminal = isTerminalPhase(phase);
      const link = safeUrl(flow.authUrl);
      const base = {
        phase,
        terminal,
        canCancel: !terminal,
        canRetry: phase === "failed" || phase === "cancelled",
        link,
        message: typeof flow.message === "string" && flow.message ? flow.message : undefined
      };
      switch (phase) {
        case "starting":
          return { ...base, kind: "spinner", text: "Abriendo el inicio de sesión…" };
        case "waiting_terminal":
          return { ...base, kind: "terminal", text: "Inicia sesión en la ventana de Claude Code que se abrió." };
        case "waiting_browser":
          return { ...base, kind: "browser", text: "Completa el inicio de sesión en la pestaña que se abrió.", linkLabel: "Abrir de nuevo" };
        case "waiting_input":
          return {
            ...base,
            kind: "input",
            text: "Pega el código de la página oficial",
            prompt: typeof flow.prompt === "string" && flow.prompt ? flow.prompt : undefined,
            steps: ["Inicia sesión en la página oficial", "Copia el código que aparece", "Pégalo aquí"],
            linkLabel: "Abrir la página oficial"
          };
        case "waiting_device": {
          const at = typeof now === "number" ? now : Date.now();
          const hasExpiry = typeof flow.expiresAt === "number" && isFinite(flow.expiresAt);
          const remainingMs = hasExpiry ? flow.expiresAt - at : undefined;
          return {
            ...base,
            kind: "device",
            text: "Abre el enlace e introduce este código de un solo uso.",
            deviceCode: typeof flow.deviceCode === "string" ? flow.deviceCode : "",
            linkLabel: "Abrir la página de verificación",
            countdown: hasExpiry ? formatCountdown(remainingMs) : "",
            expired: hasExpiry ? remainingMs <= 0 : false
          };
        }
        case "verifying":
          return { ...base, kind: "spinner", text: "Verificando…" };
        case "authenticated":
          return { ...base, kind: "success", text: "Sesión iniciada" };
        case "failed":
          return { ...base, kind: "failed", text: base.message || "No se pudo completar el inicio de sesión." };
        case "cancelled":
          return { ...base, kind: "cancelled", text: "Inicio de sesión cancelado." };
        default:
          return { ...base, kind: "spinner", text: "Procesando…" };
      }
    }

    /** Dos vistas con los mismos campos describen el mismo paso. */
    function sameFlow(a, b) {
      if (a === b) return true;
      if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
      const keys = Object.keys(a);
      if (keys.length !== Object.keys(b).length) return false;
      for (const key of keys) {
        if (!Object.prototype.hasOwnProperty.call(b, key) || !Object.is(a[key], b[key])) return false;
      }
      return true;
    }

    /** Cuenta del host asociada a un proveedor del catálogo. */
    function accountIdFor(providerId) {
      if (NATIVE_IDS.includes(providerId)) return providerId;
      if (providerId === "openai-codex") return "chatgpt";
      return "pi:" + providerId;
    }

    /** Referencia libre (id de proveedor o de cuenta) → id de proveedor del catálogo. */
    function providerIdFor(ref) {
      if (typeof ref !== "string" || ref === "") return undefined;
      if (ref === "chatgpt") return "openai-codex";
      if (ref.startsWith("pi:")) return ref.slice(3) || undefined;
      return ref;
    }

    function rpcError(code, message, extra) {
      const error = new Error(message);
      error.code = code;
      if (extra) Object.assign(error, extra);
      return error;
    }

    const MISSING_CODES = /^(?:rpc\/)?(?:not[-_ ]?found|route[-_/]not[-_]?found|unknown[-_ ]endpoint|method[-_ ]not[-_ ]found|no[-_ ]route|unknown[-_ ]method)$/i;
    const MISSING_TEXT = /HTTP 40[45]|HTTP 501|Unexpected token|not valid JSON|JSON\.parse|invalid server-response/i;

    /** ¿El host no tiene (todavía) las rutas de dsh-providers? */
    function isUnavailableError(error) {
      if (!error || typeof error !== "object") return false;
      if (error.unavailable === true) return true;
      if (typeof error.code === "string" && MISSING_CODES.test(error.code)) return true;
      return typeof error.message === "string" && MISSING_TEXT.test(error.message);
    }

    function describeError(error) {
      if (isUnavailableError(error)) return T.unavailable;
      if (error && error.code === "timeout") return "CLDESH tardó demasiado en responder. Inténtalo de nuevo.";
      const message = error && typeof error.message === "string" ? error.message : "";
      if (/Failed to fetch|NetworkError|Load failed/i.test(message)) return "Sin conexión con CLDESH.";
      return message || "No se pudo completar. Vuelve a intentarlo; si se repite, mira el registro de CLDESH.";
    }

    function describeExternalAgentsError(error) {
      if (isUnavailableError(error)) return T.externalAgentsUnavailable;
      if (error && error.code === "timeout") return "La búsqueda de agentes tardó demasiado. Inténtalo de nuevo.";
      // El host ya manda el motivo accionable (una comprobación en curso, el sandbox que bloquea Cline).
      // Responder siempre «no está disponible» tapaba lo único que la persona puede hacer.
      if (isSandboxBlocked(error)) return T.sourceBlocked;
      if (error && error.code === "unavailable") return T.externalAgentsUnavailable;
      const message = error && typeof error.message === "string" ? error.message.trim() : "";
      if (!message || message === "internal" || (error && error.code === "internal")) return T.externalAgentsUnavailable;
      return message;
    }

    // `dsh-external-agents` marca con `blocked: true` (o el motivo `spawn_blocked`) un arranque que el sandbox
    // frenó (EPERM): no es una instalación rota. El texto del servicio es la otra señal, por si el campo no
    // cruza la capa intermedia.
    const SANDBOX_TEXT = /sandbox o los permisos de Windows bloquean|\bspawn EPERM\b/u;
    function isSandboxBlocked(value) {
      if (!value || typeof value !== "object") return false;
      if (value.blocked === true || value.reason === "spawn_blocked" || value.code === "spawn_blocked") return true;
      const details = value.details && typeof value.details === "object" ? value.details : value.data && typeof value.data === "object" ? value.data : null;
      if (details && (details.blocked === true || details.reason === "spawn_blocked")) return true;
      const text = [value.message, value.note].filter((item) => typeof item === "string").join(" ");
      return SANDBOX_TEXT.test(text);
    }

    /** Fallo al enumerar una fuente externa. El host ya manda motivos honestos; no los inventamos. */
    function describeSourceError(error) {
      if (isSandboxBlocked(error)) return T.sourceBlocked;
      if (isUnavailableError(error)) return T.sourceUnavailable;
      if (error && error.code === "timeout") return T.sourceTimeout;
      if (error && error.code === "unavailable") return T.sourceUnavailable;
      const message = error && typeof error.message === "string" ? error.message.trim() : "";
      if (/Failed to fetch|NetworkError|Load failed/i.test(message)) return "Sin conexión con CLDESH.";
      return message || T.sourceFailed;
    }

    function safeExternalAgentDocs(id, value) {
      const allowed = id === "cline"
        ? ["docs.cline.bot", "cline.bot", "github.com"]
        : id === "kiro"
          ? ["kiro.dev"]
          : id === "devin"
            ? ["docs.devin.ai"]
            : ["zed.dev", "github.com"];
      const url = safeUrl(value);
      if (!url) return undefined;
      try {
        const parsed = new URL(url);
        const repositoryPath = id === "cline" ? "/cline/cline" : id === "zed" ? "/zed-industries/zed" : "";
        const pathAllowed = parsed.hostname !== "github.com" || parsed.pathname === repositoryPath || parsed.pathname.startsWith(repositoryPath + "/");
        return allowed.includes(parsed.hostname) && pathAllowed ? url : undefined;
      } catch (_) { return undefined; }
    }

    function sanitizeExternalAgents(value) {
      const entries = Array.isArray(value && value.entries) ? value.entries : [];
      const seen = new Set();
      return entries.slice(0, 4).flatMap((entry) => {
        if (!entry || typeof entry !== "object" || !["cline", "kiro", "devin", "zed"].includes(entry.id) || seen.has(entry.id)) return [];
        seen.add(entry.id);
        const models = Array.isArray(entry.models) ? entry.models.slice(0, 100).flatMap((model) => {
          if (!model || typeof model !== "object" || typeof model.id !== "string" || !model.id || model.id.length > 160) return [];
          return [{ id: model.id, name: typeof model.name === "string" ? model.name.slice(0, 100) : model.id }];
        }) : [];
        return [{
          id: entry.id,
          installed: entry.installed === true,
          state: typeof entry.state === "string" ? entry.state.slice(0, 40) : "unavailable",
          label: typeof entry.label === "string" && entry.label.trim() ? entry.label.trim().slice(0, 48) : entry.id === "cline" ? "Cline" : entry.id === "kiro" ? "Kiro" : entry.id === "devin" ? "Devin" : "Zed",
          note: typeof entry.note === "string" ? entry.note.slice(0, 240) : "",
          blocked: isSandboxBlocked(entry),
          docsUrl: safeExternalAgentDocs(entry.id, entry.docsUrl),
          models,
          ...(models.some((model) => model.id === entry.currentModel) ? { currentModel: entry.currentModel } : {})
        }];
      });
    }

    /** Tono de la pastilla de estado de un agente externo (mismos colores que las cuentas). */
    function externalAgentTone(entry) {
      if (entry && entry.blocked === true) return "warn";
      if (entry && entry.state === "ready") return "connected";
      if (entry && entry.state === "needs_setup") return "warn";
      return "idle";
    }

    function externalAgentStateLabel(entry) {
      if (entry && entry.blocked === true) return T.blockedBadge;
      switch (entry && entry.state) {
        case "ready": return entry.installed ? "Conexión ACP comprobada" : "Configurado";
        case "needs_setup": return "Requiere configuración";
        case "not_installed": return "No detectado";
        case "unsupported": return "No disponible como agente local";
        case "unavailable": return "Estado no disponible";
        default: return "Estado: " + String(entry && entry.state || "desconocido");
      }
    }

    // Catálogos de orígenes externos (OpenCode y Cline)
    /**
     * Opción del selector y la petición exacta que le toca. La conexión de Cline nunca se adivina:
     * «cline» y «cline-pass» son cuentas distintas y el contrato obliga a elegir una.
     */
    function sourceOptionFor(value) {
      if (value && typeof value === "object") {
        const key = typeof value.key === "string" ? value.key : "";
        return SOURCE_OPTIONS.find((option) => option.key === key);
      }
      return SOURCE_OPTIONS.find((option) => option.key === value);
    }

    function sourceRequestPayload(option, { fresh = false } = {}) {
      const opt = sourceOptionFor(option) || SOURCE_OPTIONS[0];
      // `fresh` solo en la consulta explícita: «Volver a consultar» tiene que enumerar de nuevo, no
      // repetir el catálogo guardado de los últimos minutos.
      return { source: opt.source, ...(opt.connection ? { connection: opt.connection } : {}), ...(fresh ? { fresh: true } : {}) };
    }

    function sourceText(value, max) {
      return typeof value === "string" ? value.replace(CONTROL_CHARS, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";
    }

    /**
     * Identificador de la fuente. No se reconstruye nunca: si viene con controles o se pasa de
     * largo se descarta, porque recortarlo produciría otro identificador que la fuente no anunció.
     */
    function sourceIdentifier(value, max) {
      if (typeof value !== "string") return "";
      const trimmed = value.trim();
      if (!trimmed || trimmed.length > max || CONTROL_CHAR.test(trimmed)) return "";
      return trimmed;
    }

    function observedAtMs(value) {
      if (typeof value === "number" && isFinite(value) && value > 0) return value;
      if (typeof value === "string" && value) {
        const ms = Date.parse(value);
        if (!Number.isNaN(ms)) return ms;
      }
      return null;
    }

    /**
     * Respuesta del host → forma que dibuja el panel. Nada se usa tal cual: «matched» solo se
     * acepta con proveedor y modelo declarados, y la lista guardada tiene tope.
     */
    function sanitizeSourceModels(value, option) {
      const opt = sourceOptionFor(option) || SOURCE_OPTIONS[0];
      const list = Array.isArray(value && value.models) ? value.models : [];
      const models = [];
      const seen = new Set();
      for (const item of list) {
        if (models.length >= SOURCE_MODEL_LIMIT) break;
        if (!item || typeof item !== "object") continue;
        const id = sourceIdentifier(item.id, 240);
        if (!id || seen.has(id)) continue;
        seen.add(id);
        const directProvider = sourceIdentifier(item.directProvider, 120);
        const directModel = sourceIdentifier(item.directModel, 240);
        const matched = item.state === "matched" && Boolean(directProvider) && Boolean(directModel);
        const model = { id, state: matched ? "matched" : "unmapped" };
        const name = sourceText(item.name, 160);
        const sourceProvider = sourceText(item.sourceProvider, 120);
        const note = sourceText(item.note, 240);
        if (name) model.name = name;
        if (sourceProvider) model.sourceProvider = sourceProvider;
        if (matched) {
          model.directProvider = directProvider;
          model.directModel = directModel;
        }
        if (note) model.note = note;
        models.push(model);
      }
      // La respuesta pertenece a la consulta que hicimos: su fuente y su conexión son las pedidas.
      const report = {
        source: opt.source,
        observedAt: observedAtMs(value && value.observedAt),
        models,
        note: sourceText(value && value.note, 240),
        truncated: list.length > SOURCE_MODEL_LIMIT
      };
      if (opt.connection) report.connection = opt.connection;
      return report;
    }

    function sourceModelStateLabel(model) {
      return model && model.state === "matched" ? T.sourceMatchedTag : T.sourceUnmappedTag;
    }

    function formatObservedAt(value) {
      const ms = observedAtMs(value);
      if (ms === null) return null;
      const date = new Date(ms);
      const minutes = String(date.getMinutes()).padStart(2, "0");
      const hours = String(date.getHours()).padStart(2, "0");
      return date.getDate() + "/" + (date.getMonth() + 1) + "/" + date.getFullYear() + " " + hours + ":" + minutes;
    }

    function filterSourceModels(models, query) {
      const list = Array.isArray(models) ? models.filter((model) => model && typeof model.id === "string") : [];
      const tokens = normalizeText(query).split(/\s+/).filter(Boolean);
      if (tokens.length === 0) return list;
      return list.filter((model) => {
        const hay = normalizeText([model.id, model.name, model.sourceProvider, model.directProvider, model.directModel].join(" "));
        return tokens.every((token) => hay.includes(token));
      });
    }

    function pageSourceModels(models, page, size) {
      const list = Array.isArray(models) ? models : [];
      const per = typeof size === "number" && size > 0 ? Math.floor(size) : SOURCE_PAGE_SIZE;
      const pages = Math.max(1, Math.ceil(list.length / per));
      const raw = typeof page === "number" && isFinite(page) ? Math.trunc(page) : 0;
      const index = Math.min(Math.max(0, raw), pages - 1);
      const start = index * per;
      const items = list.slice(start, start + per);
      return { items, page: index, pages, total: list.length, from: items.length ? start + 1 : 0, to: start + items.length };
    }

    /**
     * Qué puede hacer la persona con un modelo enumerado. «matched» solo dice que el identificador
     * existe en el catálogo del perfil: no dice que esa cuenta esté conectada.
     */
    function sourceModelAction(model, provider, catalogStatus) {
      if (!model || model.state !== "matched") return { kind: "none", reason: "unmapped" };
      const id = typeof model.directProvider === "string" ? model.directProvider : "";
      if (!id || typeof model.directModel !== "string" || !model.directModel) return { kind: "none", reason: "incomplete" };
      if (provider) return { kind: provider.connected === true ? "pick" : "connect", provider: id };
      return { kind: "none", reason: catalogStatus === "ready" ? "not-in-catalog" : "catalog-pending", provider: id };
    }

    /** Explicación para las filas sin acción. Nunca queda un botón que no hace nada. */
    function sourceModelNote(action) {
      if (!action || action.kind !== "none") return "";
      if (action.reason === "incomplete") return T.sourceIncomplete;
      if (action.reason === "not-in-catalog") return T.sourceNotInCatalog(action.provider || "");
      if (action.reason === "catalog-pending") return T.sourceCatalogPending(action.provider || "");
      return T.sourceUnmappedWhy;
    }

    function initialSources() {
      return { option: SOURCE_OPTIONS[0].key, status: "idle", report: null, error: null, query: "", page: 0 };
    }

    /**
     * RPC hacia el host: `connection.rpc.call('/api', 'dsh-providers/<endpoint>', payload, signal)`.
     * `spec` ({channel, prefix, endpoints}) apunta a otro espacio de rutas con el mismo sobre de respuesta.
     */
    function createRpc(getConnection, spec) {
      const channel = spec && spec.channel ? spec.channel : RPC_CHANNEL;
      const prefix = spec && spec.prefix ? spec.prefix : RPC_PREFIX;
      const endpoints = spec && spec.endpoints ? spec.endpoints : ENDPOINTS;
      return async function call(endpoint, payload, options) {
        if (!endpoints.includes(endpoint)) throw rpcError("invalid", "Endpoint desconocido: " + endpoint);
        const timeoutMs = options && typeof options.timeoutMs === "number" ? options.timeoutMs : 15000;
        let connection;
        try {
          connection = getConnection();
        } catch (_) {
          connection = undefined;
        }
        const rpc = connection && connection.rpc;
        if (!rpc || typeof rpc.call !== "function") throw rpcError("unavailable", "Conexión no disponible", { unavailable: true });
        const controller = typeof AbortController === "function" ? new AbortController() : undefined;
        const externalSignal = options && options.signal;
        let timer;
        let externalAbort;
        try {
          const externalAbortPromise = externalSignal ? new Promise((_, reject) => {
            externalAbort = () => {
              try { if (controller) controller.abort(externalSignal.reason); } catch (_) { /* sin abort */ }
              reject(externalSignal.reason || rpcError("aborted", "Operación cancelada"));
            };
            if (externalSignal.aborted) externalAbort();
            else externalSignal.addEventListener("abort", externalAbort, { once: true });
          }) : new Promise(() => {});
          const response = await Promise.race([
            Promise.resolve().then(() => {
              if (externalSignal && externalSignal.aborted) throw externalSignal.reason || rpcError("aborted", "Operación cancelada");
              return rpc.call(channel, prefix + endpoint, payload || {}, controller ? controller.signal : externalSignal);
            }),
            new Promise((_, reject) => {
              timer = setTimeout(() => {
                const error = rpcError("timeout", "Tiempo de espera agotado");
                reject(error);
                try {
                  if (controller) controller.abort(error);
                } catch (_) { /* sin abort */ }
              }, timeoutMs);
            }),
            externalAbortPromise
          ]);
          if (!response || typeof response !== "object") throw rpcError("invalid", "Respuesta no válida de CLDESH");
          if (response.ok === true) return response.value;
          const err = response.error && typeof response.error === "object" ? response.error : {};
          throw rpcError(typeof err.code === "string" ? err.code : "error", typeof err.message === "string" && err.message ? err.message : "Error de CLDESH");
        } catch (error) {
          const wrapped = error && typeof error === "object" ? error : rpcError("error", String(error));
          if (isUnavailableError(wrapped)) wrapped.unavailable = true;
          throw wrapped;
        } finally {
          clearTimeout(timer);
          if (externalSignal && externalAbort) externalSignal.removeEventListener("abort", externalAbort);
        }
      };
    }

    /** RPC hacia el complemento de ChatGPT: misma ruta que su propio panel (client.js del complemento). */
    function createCodexRpc(getConnection) {
      return createRpc(getConnection, { channel: RPC_CHANNEL, prefix: CODEX_PREFIX, endpoints: CODEX_ENDPOINTS });
    }

    function initialCodex() {
      return { status: "idle", multi: false, accounts: [], error: null, busy: null, confirmId: null, notice: null };
    }

    /** Solo id, nombre, activa y correo llegan al navegador: tokens y demás campos se descartan. */
    function sanitizeCodexAccounts(list) {
      if (!Array.isArray(list)) return [];
      const out = [];
      let activeSeen = false;
      for (const item of list.slice(0, CODEX_MAX_ACCOUNTS)) {
        if (!item || typeof item !== "object") continue;
        if (typeof item.id !== "string" || item.id === "" || item.id.length > 128) continue;
        const label = typeof item.label === "string" ? item.label.replace(/\s+/g, " ").trim().slice(0, 48) : "";
        const active = item.active === true && !activeSeen;
        if (active) activeSeen = true;
        const account = { id: item.id, label: label || "Cuenta", active };
        if (typeof item.email === "string" && item.email.length > 0 && item.email.length <= 320) account.email = item.email;
        out.push(account);
      }
      return out;
    }

    /** `codex-subscription/status` → lista de cuentas. Sin `accounts` la instalación es de cuenta única. */
    function codexStatusFrom(value) {
      if (!value || typeof value !== "object" || !Array.isArray(value.accounts)) return { multi: false, accounts: [] };
      return { multi: true, accounts: sanitizeCodexAccounts(value.accounts) };
    }

    /** Primer nombre «Cuenta N» que no esté en uso (tras quitar cuentas no se repiten nombres). */
    function nextCodexLabel(accounts) {
      const taken = new Set((Array.isArray(accounts) ? accounts : []).map((a) => a && a.label));
      for (let n = 1; ; n += 1) {
        const label = "Cuenta " + n;
        if (!taken.has(label)) return label;
      }
    }

    /** Mensaje en español para un fallo del complemento; el texto técnico en inglés nunca llega a la UI. */
    function describeCodexError(error) {
      if (isUnavailableError(error)) return T.codexAbsent;
      if (error && error.code === "timeout") return "CLDESH tardó demasiado en responder. Inténtalo de nuevo.";
      return T.codexFailed;
    }

    /**
     * Flujo del complemento → forma que entiende flowViewModel. El mensaje de fallo siempre es nuestro.
     * En código de dispositivo el complemento envía `deviceCode: { userCode, verificationUri, expiresInSeconds }`;
     * `now` (ms, mismo reloj que setFlow) convierte la caducidad en `expiresAt` para la cuenta atrás.
     */
    function codexFlowView(value, now) {
      if (!value || typeof value !== "object" || typeof value.phase !== "string") return null;
      const view = { phase: value.phase };
      if (typeof value.id === "string" && value.id !== "") view.id = value.id;
      if (typeof value.authUrl === "string") view.authUrl = value.authUrl;
      const device = value.deviceCode;
      if (typeof device === "string") view.deviceCode = device;
      else if (device && typeof device === "object") {
        if (typeof device.userCode === "string") view.deviceCode = device.userCode;
        if (typeof device.verificationUri === "string") view.authUrl = device.verificationUri;
        if (typeof device.expiresInSeconds === "number" && Number.isFinite(device.expiresInSeconds) && device.expiresInSeconds >= 0) {
          view.expiresAt = (typeof now === "number" ? now : Date.now()) + device.expiresInSeconds * 1000;
        }
      }
      if (typeof value.expiresAt === "number") view.expiresAt = value.expiresAt;
      if (value.phase === "failed") view.message = T.codexFailed;
      return view;
    }

    function settle(promise) {
      return Promise.resolve(promise).then((value) => ({ ok: true, value }), (error) => ({ ok: false, error }));
    }

    function initialCustom() {
      return { route: "", displayName: "", baseURL: "", api: API_PROTOCOLS[0], apiKey: "", models: "", busy: false, error: null };
    }

    function initialState() {
      return {
        open: false,
        tab: "connect",
        step: "list",
        query: "",
        filter: "all",
        active: 0,
        providerId: null,
        custom: initialCustom(),
        additional: null,
        methodId: null,
        skippedMethod: false,
        catalog: { status: "idle", providers: [], error: null },
        accounts: { status: "idle", list: [], error: null },
        codex: initialCodex(),
        externalAgents: { status: "idle", entries: [], error: null, busy: false },
        sources: initialSources(),
        unavailable: false,
        flow: null,
        flowAccount: null,
        flowMethod: undefined,
        flowTransport: null,
        flowBusy: false,
        flowError: null,
        autoTested: false,
        keyBusy: false,
        keyError: null,
        keyResult: null,
        tests: {},
        cards: {},
        confirm: null,
        confirmClose: false,
        notice: null,
        news: null,
        manageQuery: "",
        now: Date.now()
      };
    }
    function initialNews(scope) {
      return {
        scope, targets: { status: "loading", list: [], error: null }, results: {},
        selected: {}, added: {}, query: "", sort: "recent", showOther: false, limit: NEWS_PAGE,
        adding: false, confirm: false, message: null
      };
    }
    const newsKey = (provider, model) => provider + "\u0000" + model;
    /** Proveedores que entran en el alcance elegido, con su estado. */
    function newsProviders(news) {
      if (news.scope !== "all") {
        const found = news.targets.list.find((t) => t.id === news.scope);
        return [found || { id: news.scope, name: news.scope, status: "ready" }];
      }
      return news.targets.list;
    }
    /** Filas filtradas y ordenadas del alcance actual, sin paginar. */
    function newsRows(news) {
      const terms = news.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
      const rows = [];
      let other = 0;
      for (const target of newsProviders(news)) {
        const result = news.results[target.id];
        if (!result || result.status !== "ready") continue;
        const providerName = result.name || target.name;
        for (const model of result.models) {
          const haystack = (model.name + " " + model.id + " " + providerName).toLowerCase();
          if (!terms.every((term) => haystack.includes(term))) continue;
          if (model.chat === false) {
            other += 1;
            if (!news.showOther) continue;
          }
          rows.push({ key: newsKey(target.id, model.id), provider: target.id, providerName, model });
        }
      }
      const byName = (a, b) => a.model.name.localeCompare(b.model.name, "es", { numeric: true, sensitivity: "base" });
      const byProvider = (a, b) => a.providerName.localeCompare(b.providerName, "es", { sensitivity: "base" });
      const byDate = (a, b) => (b.model.created || 0) - (a.model.created || 0);
      rows.sort(news.sort === "name" ? (a, b) => byName(a, b) || byProvider(a, b)
        : news.sort === "provider" ? (a, b) => byProvider(a, b) || byDate(a, b) || byName(a, b)
          : (a, b) => byDate(a, b) || byName(a, b));
      return { rows, other };
    }
    /** Una fila se puede marcar si el adaptador la acepta y todavía no se agregó. */
    const newsSelectable = (news, row) => !row.model.blocked && !news.added[row.key];
    function formatReleased(ms) {
      try {
        return new Intl.DateTimeFormat("es", { day: "numeric", month: "short", year: "numeric" }).format(new Date(ms));
      } catch (_) {
        return new Date(ms).toISOString().slice(0, 10);
      }
    }
    function formatWindow(tokens) {
      if (tokens >= 1000000) return Math.round(tokens / 100000) / 10 + "M";
      return Math.round(tokens / 1000) + "K";
    }

    // Controlador (sin React): estado + llamadas + sondeos
    function createController(options) {
      const call = options.call;
      // Sin transporte del complemento (p. ej. en pruebas), ChatGPT queda «no disponible», sin romper nada.
      const codexCall = typeof options.codexCall === "function"
        ? options.codexCall
        : () => Promise.reject(rpcError("unavailable", "Conexión no disponible", { unavailable: true }));
      const dispatch = typeof options.dispatch === "function" ? options.dispatch : () => {};
      const now = typeof options.now === "function" ? options.now : () => Date.now();
      const timers = options.timers || {
        setInterval: (fn, ms) => setInterval(fn, ms),
        clearInterval: (id) => clearInterval(id)
      };
      const store = makeStore(initialState());
      const get = () => store.getSnapshot();
      const patch = (partial) => {
        if (disposed) return;
        const current = get();
        const next = typeof partial === "function" ? partial(current) : partial;
        let changed = false;
        for (const key of Object.keys(next)) {
          if (!Object.is(current[key], next[key])) { changed = true; break; }
        }
        if (!changed) return;
        store.set(Object.assign({}, current, next));
      };

      let disposed = false;
      let viewers = 0;
      let refreshTimer = null;
      let pollTimer = null;
      let pollReading = false;
      let pollFailures = 0;
      let pollSkipTicks = 0;
      let flowGen = 0;
      let loadGen = 0;
      let loadPromise = null;
      let loadQueued = false;
      let visibilityListening = false;
      let pendingProvider = null;
      let modalRelease = null;
      let newsGen = 0;
      let newsAbort = null;
      let externalAgentRefreshController = null;
      let externalAgentRefreshGen = 0;
      let externalAgentReadGen = 0;
      let sourceController = null;
      let sourceGen = 0;

      const findProvider = (id) => get().catalog.providers.find((p) => p && p.id === id);
      const findAccount = (id) => get().accounts.list.find((a) => a && a.id === id);
      const setCard = (key, value) => patch((s) => ({ cards: Object.assign({}, s.cards, { [key]: value }) }));
      /** Igual que setCard pero conserva lo que ya tenía la tarjeta (texto, borrador, foco). */
      const mergeCard = (key, value) => patch((s) => ({ cards: Object.assign({}, s.cards, { [key]: Object.assign({}, s.cards[key], value) }) }));
      const setTest = (id, value) => patch((s) => ({ tests: Object.assign({}, s.tests, { [id]: value }) }));
      const setCodex = (partial) => patch((s) => ({ codex: Object.assign({}, s.codex, partial) }));

      /**
       * Llamada de un flujo según su transporte. El del complemento usa otros nombres de campo
       * (`value` en vez de `code`); el transporte se captura antes de tocar el estado.
       */
      function flowCall(transport, endpoint, payload, opts) {
        if (transport === "codex") {
          if (endpoint === "login/submit") return codexCall("login/submit", { id: payload.id, value: payload.code }, opts);
          return codexCall(endpoint, payload, opts);
        }
        if (transport === "external") {
          const agent = payload && payload.id;
          if (endpoint === "login/status") return call("agents/connect/status", { agent }, opts);
          if (endpoint === "login/submit") return call("agents/connect/submit", { agent, code: payload.code }, opts);
          if (endpoint === "login/cancel") return call("agents/connect/cancel", { agent }, opts);
        }
        return call(endpoint, payload, opts);
      }
      function flowView(transport, value) {
        return transport === "codex" ? codexFlowView(value, now()) : value;
      }
      /** Estado de ChatGPT tras una carga: un fallo de ruta solo marca el complemento, no el panel entero. */
      function codexAfterLoad(prev, res) {
        if (res.ok) return Object.assign({}, prev, { status: "ready", error: null }, codexStatusFrom(res.value));
        if (isUnavailableError(res.error)) return Object.assign({}, prev, { status: "unavailable", multi: false, accounts: [], error: null, confirmId: null });
        return Object.assign({}, prev, { status: "error", error: describeCodexError(res.error) });
      }

      async function load() {
        if (disposed) return;
        if (loadPromise) {
          loadQueued = true;
          return loadPromise;
        }
        const run = (async () => {
          try {
            do {
              loadQueued = false;
              await loadOnce();
            } while (loadQueued && !disposed);
          } finally {
            if (loadPromise === run) loadPromise = null;
          }
        })();
        loadPromise = run;
        return run;
      }

      async function loadOnce() {
        const gen = ++loadGen;
        const agentReadGen = externalAgentRefreshController ? null : ++externalAgentReadGen;
        patch((s) => ({
          catalog: Object.assign({}, s.catalog, { status: s.catalog.status === "ready" ? "refreshing" : "loading" }),
          accounts: Object.assign({}, s.accounts, { status: s.accounts.status === "ready" ? "refreshing" : "loading" })
        }));
        const results = await Promise.all([
          settle(call("accounts/status", {})), settle(call("catalog", {})), settle(codexCall("status", {})),
          externalAgentRefreshController ? Promise.resolve(null) : settle(call("agents/status", {}))
        ]);
        if (disposed || gen !== loadGen) return;
        const acc = results[0];
        const cat = results[1];
        const s = get();
        const next = {};
        let unavailable = false;
        if (acc.ok) {
          next.accounts = { status: "ready", list: acc.value && Array.isArray(acc.value.accounts) ? acc.value.accounts : [], error: null };
        } else {
          if (isUnavailableError(acc.error)) unavailable = true;
          next.accounts = { status: "error", list: s.accounts.list, error: describeError(acc.error) };
        }
        if (cat.ok) {
          next.catalog = { status: "ready", providers: cat.value && Array.isArray(cat.value.providers) ? cat.value.providers : [], error: null };
        } else {
          if (isUnavailableError(cat.error)) unavailable = true;
          next.catalog = { status: "error", providers: s.catalog.providers, error: describeError(cat.error) };
        }
        next.unavailable = unavailable;
        next.codex = codexAfterLoad(s.codex, results[2]);
        if (results[3] && agentReadGen === externalAgentReadGen && !externalAgentRefreshController) {
          const agents = results[3];
          next.externalAgents = agents.ok
            ? { status: "ready", entries: sanitizeExternalAgents(agents.value), error: null, busy: false }
            : { status: "error", entries: s.externalAgents.entries, error: describeExternalAgentsError(agents.error), busy: false };
        }
        patch(next);
        if (pendingProvider !== null && cat.ok) {
          const ref = pendingProvider;
          pendingProvider = null;
          if (get().open) selectProvider(ref);
        }
      }

      async function refreshExternalAgents() {
        if (externalAgentRefreshController) externalAgentRefreshController.abort();
        const controller = typeof AbortController === "function" ? new AbortController() : null;
        externalAgentRefreshController = controller;
        const gen = ++externalAgentRefreshGen;
        ++externalAgentReadGen;
        patch((s) => ({ externalAgents: Object.assign({}, s.externalAgents, { status: s.externalAgents.status === "idle" ? "loading" : "refreshing", busy: true, error: null }) }));
        try {
          const value = await call("agents/refresh", {}, { signal: controller ? controller.signal : undefined, timeoutMs: 45000 });
          if (disposed || gen !== externalAgentRefreshGen) return;
          patch({ externalAgents: { status: "ready", entries: sanitizeExternalAgents(value), error: null, busy: false } });
          return value;
        } catch (error) {
          if (disposed || gen !== externalAgentRefreshGen) return;
          const cancelled = controller && controller.signal.aborted;
          patch((s) => ({ externalAgents: Object.assign({}, s.externalAgents, {
            status: s.externalAgents.entries.length ? "ready" : "error",
            error: cancelled ? null : describeExternalAgentsError(error), busy: false
          }) }));
        } finally {
          if (gen === externalAgentRefreshGen) externalAgentRefreshController = null;
        }
      }

      function cancelExternalAgentsRefresh() {
        if (externalAgentRefreshController) externalAgentRefreshController.abort();
      }

      // Catálogo de orígenes externos
      /**
       * Cambiar de fuente descarta lo consultado y cualquier respuesta en vuelo: el catálogo de
       * OpenCode no puede quedar dibujado como si fuera el de Cline.
       */
      function setSourceOption(key) {
        const option = sourceOptionFor(key);
        if (!option || option.key === get().sources.option) return;
        cancelSourceModels();
        sourceGen += 1;
        patch({ sources: Object.assign(initialSources(), { option: option.key }) });
      }
      /** Consulta explícita de la persona. Nunca se dispara al abrir el panel. */
      async function loadSourceModels() {
        const option = sourceOptionFor(get().sources.option) || SOURCE_OPTIONS[0];
        cancelSourceModels();
        const controller = typeof AbortController === "function" ? new AbortController() : null;
        sourceController = controller;
        const gen = ++sourceGen;
        patch((s) => ({ sources: Object.assign({}, s.sources, { status: "loading", error: null }) }));
        try {
          const value = await call("sources/models", sourceRequestPayload(option, { fresh: true }), {
            signal: controller ? controller.signal : undefined,
            timeoutMs: 60000
          });
          if (disposed || gen !== sourceGen) return;
          patch((s) => ({ sources: Object.assign({}, s.sources, {
            status: "ready", report: sanitizeSourceModels(value, option), error: null, page: 0
          }) }));
        } catch (error) {
          if (disposed || gen !== sourceGen) return;
          const cancelled = Boolean(controller && controller.signal.aborted)
            || Boolean(error && (error.code === "aborted" || error.code === "cancelled"));
          patch((s) => ({ sources: Object.assign({}, s.sources, {
            status: cancelled ? (s.sources.report ? "ready" : "idle") : "error",
            error: cancelled ? null : describeSourceError(error),
            blocked: !cancelled && isSandboxBlocked(error)
          }) }));
        } finally {
          if (sourceController === controller) sourceController = null;
        }
      }
      function cancelSourceModels() {
        if (sourceController) sourceController.abort();
      }
      function setSourceQuery(query) {
        patch((s) => ({ sources: Object.assign({}, s.sources, { query: query == null ? "" : String(query), page: 0 }) }));
      }
      function setSourcePage(page) {
        patch((s) => ({ sources: Object.assign({}, s.sources, { page: typeof page === "number" && isFinite(page) ? Math.max(0, Math.trunc(page)) : 0 }) }));
      }
      /** Abre el flujo de conexión que ya existe en este panel para el proveedor del modelo. */
      function connectSourceModel(model) {
        const provider = model && model.directProvider ? findProvider(model.directProvider) : undefined;
        const action = sourceModelAction(model, provider, get().catalog.status);
        if (action.kind !== "connect") return false;
        if (!get().open) openModal({ provider: action.provider });
        else selectProvider(action.provider);
        return true;
      }
      /**
       * Abre el selector de modelos existente. Hoy ese selector solo lee `sessionId` del evento
       * (dsh-model-picker/lib/client.js), así que no prometemos filtro ni modelo elegido: el texto
       * de la sección avisa que la elección sigue siendo de la persona.
       */
      function pickSourceModel(model) {
        const provider = model && model.directProvider ? findProvider(model.directProvider) : undefined;
        const action = sourceModelAction(model, provider, get().catalog.status);
        if (action.kind !== "pick") return false;
        return openModelPicker({ provider: action.provider, model: model.directModel });
      }

      // Con la pestaña del navegador oculta no se relee cada 30 s (4 llamadas por vez) ni se sondea el
      // flujo: los intervalos se pausan y al volver se reanudan con una relectura inmediata si hizo falta.
      const isHidden = typeof options.isHidden === "function"
        ? options.isHidden
        : () => typeof document !== "undefined" && document.visibilityState === "hidden";
      let skippedWhileHidden = false;
      const docEvents = typeof document !== "undefined"
        && typeof document.addEventListener === "function" && typeof document.removeEventListener === "function";

      function stopRefreshTimer() {
        if (refreshTimer === null) return;
        timers.clearInterval(refreshTimer);
        refreshTimer = null;
      }
      function startRefreshTimer() {
        if (disposed || refreshTimer !== null || viewers === 0 || isHidden()) return;
        refreshTimer = timers.setInterval(refreshTick, REFRESH_MS);
      }
      const refreshTick = () => {
        if (disposed) return;
        if (isHidden()) {
          if (viewers > 0) skippedWhileHidden = true;
          stopRefreshTimer();
          stopPolling();
          return;
        }
        void load();
      };
      function attachVisibility() {
        if (!docEvents || visibilityListening) return;
        document.addEventListener("visibilitychange", syncVisibility);
        visibilityListening = true;
      }
      function detachVisibility() {
        if (!docEvents || !visibilityListening) return;
        document.removeEventListener("visibilitychange", syncVisibility);
        visibilityListening = false;
      }
      /** Pausa los intervalos con la pestaña oculta y los reanuda al volver. */
      function syncVisibility() {
        if (disposed) return;
        if (isHidden()) {
          if (viewers > 0) skippedWhileHidden = true;
          stopRefreshTimer();
          stopPolling();
          return;
        }
        startRefreshTimer();
        const s = get();
        if (s.flow && !isTerminalPhase(s.flow.phase)) {
          ensurePolling();
          void pollOnce();
        }
        if (viewers > 0 && skippedWhileHidden) {
          skippedWhileHidden = false;
          void load();
        }
      }

      function retain() {
        viewers += 1;
        if (viewers === 1) {
          attachVisibility();
          if (isHidden()) skippedWhileHidden = true;
          else startRefreshTimer();
          void load();
        }
        let released = false;
        return () => {
          if (released) return;
          released = true;
          viewers = Math.max(0, viewers - 1);
          if (viewers === 0) {
            stopRefreshTimer();
            detachVisibility();
            skippedWhileHidden = false;
          }
        };
      }

      // Flujo de inicio de sesión.
      function stopPolling() {
        if (pollTimer !== null) {
          timers.clearInterval(pollTimer);
          pollTimer = null;
        }
      }
      function ensurePolling() {
        if (pollTimer !== null || disposed || isHidden()) return;
        pollFailures = 0;
        pollSkipTicks = 0;
        pollTimer = timers.setInterval(() => void pollOnce(), POLL_FLOW_MS);
      }
      function setFlow(flow) {
        const s = get();
        const same = sameFlow(s.flow, flow);
        // La cuenta atrás del código de dispositivo depende de `now`: esa fase sí se repinta en cada latido.
        if (!same || (flow && flow.phase === "waiting_device")) patch({ flow: same ? s.flow : flow, now: now(), flowBusy: false });
        else if (s.flowBusy) patch({ flowBusy: false });
        if (flow && !isTerminalPhase(flow.phase)) ensurePolling();
        else stopPolling();
        if (flow && flow.phase === "authenticated" && !same) onAuthenticated(get().flowAccount || flow.id);
      }
      async function pollOnce() {
        const s = get();
        if (!s.flow || isTerminalPhase(s.flow.phase) || pollReading || s.flowBusy) return;
        // Pestaña oculta: sin llamadas y sin intervalo; al volver, `syncVisibility` lo reanuda.
        if (isHidden()) {
          if (viewers > 0) skippedWhileHidden = true;
          stopPolling();
          return;
        }
        // Backoff tras fallos: se saltan latidos para espaciar la siguiente llamada (3 s, 8 s).
        if (pollSkipTicks > 0) { pollSkipTicks -= 1; return; }
        const id = s.flowAccount;
        const gen = flowGen;
        const transport = s.flowTransport;
        pollReading = true;
        try {
          const next = flowView(transport, await flowCall(transport, "login/status", { id }));
          if (gen !== flowGen || disposed) return;
          pollFailures = 0;
          pollSkipTicks = 0;
          if (next == null) setFlow({ id, phase: "failed", message: "El inicio de sesión ya no está activo. Vuelve a intentarlo." });
          else setFlow(next);
        } catch (error) {
          if (gen !== flowGen || disposed) return;
          const codex = transport === "codex";
          const external = transport === "external";
          if (isUnavailableError(error)) {
            stopPolling();
            if (!codex && !external) patch({ unavailable: true });
            setFlow({ id, phase: "failed", message: codex ? T.codexAbsent : external ? T.externalConnectUnavailable : T.unavailable });
            return;
          }
          pollFailures += 1;
          pollSkipTicks = pollBackoffSkipTicks(pollFailures);
          if (pollFailures >= 4) setFlow({ id, phase: "failed", message: codex ? describeCodexError(error) : external ? describeExternalAgentsError(error) : describeError(error) });
        } finally {
          pollReading = false;
        }
      }
      async function startFlow(accountId, method) {
        if (disposed || get().flowBusy) return;
        const gen = ++flowGen;
        stopPolling();
        patch({
          flow: { id: accountId, phase: "starting" },
          flowAccount: accountId,
          flowMethod: method,
          flowTransport: null,
          flowBusy: true,
          flowError: null,
          autoTested: false,
          confirmClose: false
        });
        try {
          const payload = method ? { id: accountId, method } : { id: accountId };
          const value = await call("login/start", payload, { timeoutMs: 30000 });
          if (gen !== flowGen || disposed) return;
          setFlow(value && typeof value === "object" && typeof value.phase === "string"
            ? value
            : { id: accountId, phase: "failed", message: "Respuesta no válida de CLDESH." });
        } catch (error) {
          if (gen !== flowGen || disposed) return;
          if (isUnavailableError(error)) patch({ unavailable: true });
          setFlow({ id: accountId, phase: "failed", message: describeError(error) });
        }
      }
      /** Inicia la conexión de un agente externo (Devin o Kiro) desde el apartado de Proveedores. */
      async function startExternalConnect(agent) {
        if (disposed || get().flowBusy) return;
        if (!EXTERNAL_CONNECT_LABELS[agent]) return;
        const gen = ++flowGen;
        stopPolling();
        patch({
          flow: { id: agent, phase: "starting" },
          flowAccount: agent,
          flowMethod: "external",
          flowTransport: "external",
          flowBusy: true,
          flowError: null,
          autoTested: false,
          confirmClose: false
        });
        try {
          const value = await call("agents/connect/start", { agent }, { timeoutMs: 30000 });
          if (gen !== flowGen || disposed) return;
          setFlow(value && typeof value === "object" && typeof value.phase === "string"
            ? value
            : { id: agent, phase: "failed", message: "Respuesta no válida de CLDESH." });
        } catch (error) {
          if (gen !== flowGen || disposed) return;
          const message = isUnavailableError(error) ? T.externalConnectUnavailable : describeError(error);
          setFlow({ id: agent, phase: "failed", message });
        }
      }
      async function cancelFlow(keep) {
        const s = get();
        const id = s.flowAccount;
        const active = Boolean(s.flow && !isTerminalPhase(s.flow.phase));
        const transport = s.flowTransport;
        flowGen += 1;
        stopPolling();
        patch({ flow: keep && id ? { id, phase: "cancelled" } : null, flowBusy: false, flowError: null, flowTransport: keep ? transport : null });
        if (active && id) {
          try {
            await flowCall(transport, "login/cancel", { id });
          } catch (_) { /* el host corta el flujo por tiempo */ }
        }
      }
      /** Envía el código pegado; el llamante ya limpió el campo. */
      async function submitCode(code) {
        const current = get();
        const external = current.flowTransport === "external";
        const v = external ? validateExternalLoginCode(code) : validateLoginCode(code);
        if (!v.ok) {
          patch({ flowError: v.error });
          return false;
        }
        const s = get();
        if (!s.flow || s.flow.phase !== "waiting_input") return false;
        const gen = flowGen;
        const transport = s.flowTransport;
        patch({ flowBusy: true, flowError: null });
        try {
          const next = flowView(transport, await flowCall(transport, "login/submit", { id: s.flowAccount, code: v.value }, { timeoutMs: 30000 }));
          if (gen !== flowGen || disposed) return true;
          setFlow(next && typeof next === "object" && typeof next.phase === "string" ? next : Object.assign({}, get().flow, { phase: "verifying" }));
          return true;
        } catch (error) {
          if (gen !== flowGen || disposed) return false;
          patch({ flowBusy: false, flowError: describeError(error) });
          return false;
        }
      }
      function onAuthenticated(accountId) {
        void load();
        if (get().flowTransport === "external") void refreshExternalAgents();
        if (get().flowTransport === "codex") dispatch(CODEX_QUOTA_EVENT, {});
        if (NATIVE_IDS.includes(accountId) && !get().autoTested) {
          patch({ autoTested: true });
          void runTest(accountId);
        }
      }

      // Acciones de gestión.
      async function runTest(id) {
        const current = get().tests[id];
        if (current && current.busy) return;
        setTest(id, { busy: true });
        try {
          const result = await call("test", { id }, { timeoutMs: 100000 });
          setTest(id, { busy: false, ok: Boolean(result && result.ok), text: testResultText(result) });
        } catch (error) {
          setTest(id, { busy: false, ok: false, text: "✗ " + describeError(error) });
        }
      }
      // Modelos nuevos: se consulta de a pocos proveedores y cada resultado se muestra al llegar.
      const patchNews = (value) => patch((s) => (s.news ? { news: Object.assign({}, s.news, typeof value === "function" ? value(s.news) : value) } : {}));
      function stopNews() {
        newsGen += 1;
        if (newsAbort) newsAbort.abort();
        newsAbort = null;
      }
      function openNews(options) {
        const o = options || {};
        stopNews();
        patch({ news: initialNews(typeof o.provider === "string" && o.provider ? o.provider : "all") });
        return loadNews();
      }
      function closeNews() {
        stopNews();
        patch({ news: null });
      }
      async function loadNews() {
        if (!get().news) return;
        stopNews();
        const gen = newsGen;
        newsAbort = typeof AbortController === "function" ? new AbortController() : null;
        const signal = newsAbort ? newsAbort.signal : undefined;
        // Lo que quedó a medias en la consulta anterior se vuelve a pedir.
        patchNews((n) => ({ results: Object.fromEntries(Object.entries(n.results).filter(([, r]) => r.status !== "loading")) }));
        if (get().news.targets.status !== "ready") {
          try {
            const value = await call("models/targets", {}, { timeoutMs: 20000, signal });
            if (gen !== newsGen) return;
            patchNews({ targets: { status: "ready", list: sanitizeTargets(value), error: null } });
          } catch (error) {
            if (gen === newsGen) patchNews({ targets: { status: "error", list: [], error: describeError(error) } });
            return;
          }
        }
        const news = get().news;
        const pending = newsProviders(news).filter((t) => t.status === "ready" && !news.results[t.id]);
        if (pending.length === 0) return;
        patchNews((n) => ({ results: Object.assign({}, n.results, Object.fromEntries(pending.map((t) => [t.id, { status: "loading" }]))) }));
        let next = 0;
        const worker = async () => {
          while (next < pending.length && gen === newsGen) {
            const target = pending[next];
            next += 1;
            let result;
            try {
              result = sanitizeDiscovery(await call("models/discover", { provider: target.id }, { timeoutMs: 30000, signal }), target);
            } catch (error) {
              result = { status: "error", error: describeError(error) };
            }
            if (gen !== newsGen) return;
            patchNews((n) => ({ results: Object.assign({}, n.results, { [target.id]: result }) }));
          }
        };
        await Promise.all(Array.from({ length: Math.min(NEWS_PARALLEL, pending.length) }, worker));
      }
      function setNewsScope(scope) {
        patchNews({ scope: scope || "all", selected: {}, limit: NEWS_PAGE, confirm: false, message: null });
        return loadNews();
      }
      function reloadNews() {
        patchNews((n) => ({ results: {}, targets: { status: "loading", list: n.targets.list, error: null }, selected: {}, added: {}, limit: NEWS_PAGE, confirm: false, message: null }));
        return loadNews();
      }
      function toggleNewsModel(key) {
        patchNews((n) => {
          const selected = Object.assign({}, n.selected);
          if (selected[key]) delete selected[key];
          else selected[key] = true;
          return { selected, confirm: false, message: null };
        });
      }
      function selectNewsFiltered() {
        patchNews((n) => {
          const selected = Object.assign({}, n.selected);
          for (const row of newsRows(n).rows) if (newsSelectable(n, row)) selected[row.key] = true;
          return { selected, confirm: false, message: null };
        });
      }
      const clearNewsSelection = () => patchNews({ selected: {}, confirm: false });
      const setNewsQuery = (query) => patchNews({ query: String(query || ""), limit: NEWS_PAGE, confirm: false });
      const setNewsSort = (sort) => patchNews({ sort, limit: NEWS_PAGE });
      const moreNews = () => patchNews((n) => ({ limit: n.limit + NEWS_PAGE }));
      function setNewsShowOther(value) {
        patchNews((n) => {
          const selected = Object.assign({}, n.selected);
          if (!value) {
            for (const row of newsRows(Object.assign({}, n, { showOther: true, query: "" })).rows) if (row.model.chat === false) delete selected[row.key];
          }
          return { showOther: Boolean(value), selected, limit: NEWS_PAGE, confirm: false };
        });
      }
      async function addNewsSelected() {
        const news = get().news;
        if (!news || news.adding) return;
        const keys = Object.keys(news.selected);
        if (keys.length === 0) return;
        if (keys.length >= NEWS_CONFIRM_FROM && !news.confirm) {
          patchNews({ confirm: true });
          return;
        }
        const byProvider = new Map();
        for (const key of keys) {
          const at = key.indexOf("\u0000");
          const provider = key.slice(0, at);
          if (!byProvider.has(provider)) byProvider.set(provider, []);
          byProvider.get(provider).push(key.slice(at + 1));
        }
        patchNews({ adding: true, confirm: false, message: null });
        const done = {};
        const notes = [];
        const skipped = new Map();
        let count = 0;
        for (const [provider, models] of byProvider) {
          const name = (news.results[provider] && news.results[provider].name) || provider;
          try {
            for (let at = 0; at < models.length; at += NEWS_ADD_CHUNK) {
              const value = await call("models/add", { provider, models: models.slice(at, at + NEWS_ADD_CHUNK) }, { timeoutMs: 60000 });
              for (const id of (value && Array.isArray(value.added) ? value.added : [])) {
                done[newsKey(provider, id)] = true;
                count += 1;
              }
              for (const item of (value && Array.isArray(value.skipped) ? value.skipped : [])) skipped.set(item.reason, (skipped.get(item.reason) || 0) + 1);
              if (value && value.providerHidden === true) notes.push(T.newsHiddenProvider(name));
            }
          } catch (error) {
            notes.push(name + ": " + describeError(error));
          }
        }
        for (const [reason, n] of skipped) notes.push(T.newsSkipped(n, reason));
        patchNews((n) => {
          const selected = Object.assign({}, n.selected);
          for (const key of Object.keys(done)) delete selected[key];
          return { adding: false, selected, added: Object.assign({}, n.added, done), message: { ok: count > 0, text: [T.newsAdded(count)].concat(notes).join(" ") } };
        });
        if (count > 0) {
          dispatch(MODELS_CHANGED_EVENT, { providers: Array.from(byProvider.keys()) });
          void load();
        }
      }
      function setModelDraft(providerId, value) {
        mergeCard("p:" + providerId, { draft: value, draftError: null });
      }
      async function addModel(providerId) {
        const key = "p:" + providerId;
        const card = get().cards[key] || {};
        if (card.busy) return;
        const modelId = String(card.draft || "").trim();
        if (!modelId) return;
        mergeCard(key, { busy: "models", draftError: null });
        try {
          const result = await call("provider/models", { provider: providerId, action: "add", models: [modelId] }, { timeoutMs: 60000 });
          const count = modelCountOf(result);
          mergeCard(key, {
            busy: null,
            ok: true,
            draft: "",
            text: count === null ? T.modelsSaved : T.modelsSavedCount(count),
          });
          void load();
        } catch (error) {
          mergeCard(key, { busy: null, ok: false, draftError: describeError(error) });
        }
      }
      async function openModels(providerId) {
        const key = "p:" + providerId;
        const before = get().cards[key] || {};
        if (before.models && before.models.loading) return;
        mergeCard(key, { models: { open: true, loading: true, list: [], hidden: [], query: "", limit: 200 } });
        try {
          const result = await call("models/visible", { provider: providerId }, { timeoutMs: 60000 });
          mergeCard(key, {
            models: {
              open: true,
              loading: false,
              list: Array.isArray(result && result.models) ? result.models : [],
              hidden: Array.isArray(result && result.hidden) ? result.hidden : [],
              query: "",
              limit: 200,
            },
          });
        } catch (error) {
          mergeCard(key, { models: { open: true, loading: false, list: [], hidden: [], query: "", limit: 200, error: describeError(error) } });
        }
        if (!before.models) void load();
      }
      function closeModels(providerId) {
        mergeCard("p:" + providerId, { models: null });
      }
      function setModelsQuery(providerId, query) {
        const key = "p:" + providerId;
        const card = get().cards[key] || {};
        mergeCard(key, { models: Object.assign({}, card.models, { query: String(query || "") }) });
      }
      async function toggleModel(providerId, modelId) {
        const key = "p:" + providerId;
        const card = get().cards[key] || {};
        const current = card.models || {};
        if (current.saving) return;
        const target = providerId + String.fromCharCode(0) + modelId;
        const hidden = Array.isArray(current.hidden) ? current.hidden.slice() : [];
        const next = hidden.includes(target) ? hidden.filter((k) => k !== target) : hidden.concat(target ? [target] : []);
        mergeCard(key, { models: Object.assign({}, current, { hidden: next, saving: true, error: null }) });
        try {
          const result = await call("models/visible", { provider: providerId, hidden: next }, { timeoutMs: 60000 });
          const after = get().cards[key] || {};
          mergeCard(key, {
            models: Object.assign({}, after.models, {
              saving: false,
              hidden: Array.isArray(result && result.hidden) ? result.hidden : next,
            }),
          });
        } catch (error) {
          mergeCard(key, { models: Object.assign({}, current, { saving: false, hidden, error: describeError(error) }) });
        }
      }
      /** Marca como visibles u ocultos todos los modelos que pasan el filtro actual. */
      async function setAllVisible(providerId, visible) {
        const key = "p:" + providerId;
        const card = get().cards[key] || {};
        const current = card.models || {};
        if (current.saving) return;
        const rows = filterModels(current.list, current.query);
        if (rows.length === 0) return;
        const sep = String.fromCharCode(0);
        const targets = new Set(rows.map((x) => providerId + sep + x.id));
        const hidden = Array.isArray(current.hidden) ? current.hidden : [];
        const next = visible
          ? hidden.filter((k) => !targets.has(k))
          : hidden.concat([...targets].filter((k) => !hidden.includes(k)));
        mergeCard(key, { models: Object.assign({}, current, { hidden: next, saving: true, error: null }) });
        try {
          const result = await call("models/visible", { provider: providerId, hidden: next }, { timeoutMs: 60000 });
          const after = get().cards[key] || {};
          mergeCard(key, {
            models: Object.assign({}, after.models, {
              saving: false,
              hidden: Array.isArray(result && result.hidden) ? result.hidden : next,
            }),
          });
        } catch (error) {
          mergeCard(key, { models: Object.assign({}, current, { saving: false, hidden, error: describeError(error) }) });
        }
      }
      function setModelsLimit(providerId, limit) {
        const key = "p:" + providerId;
        const card = get().cards[key] || {};
        const next = Math.max(50, Math.min(Number(limit) || 200, 5000));
        mergeCard(key, { models: Object.assign({}, card.models, { limit: next }) });
      }
      function toggleAccountCard(id, open) {
        const key = "a:" + id;
        const current = get().cards[key] || {};
        mergeCard(key, { open: typeof open === "boolean" ? open : !current.open });
      }
      function askDisconnect(kind, id) {
        patch({ confirm: { kind, id } });
      }
      function cancelDisconnect() {
        patch({ confirm: null });
      }
      async function confirmDisconnect() {
        const confirm = get().confirm;
        if (!confirm) return;
        const key = (confirm.kind === "account" ? "a:" : "p:") + confirm.id;
        patch({ confirm: null });
        setCard(key, { busy: confirm.kind === "delete-provider" ? "delete" : "disconnect" });
        try {
          if (confirm.kind === "account") await call("logout", { id: confirm.id }, { timeoutMs: 30000 });
          else if (confirm.kind === "delete-provider") await call("provider/delete", { provider: confirm.id }, { timeoutMs: 30000 });
          else await call("provider/disconnect", { provider: confirm.id }, { timeoutMs: 30000 });
          setCard(key, { busy: null, ok: true, text: confirm.kind === "delete-provider" ? "Proveedor eliminado" : "Desconectado" });
          if (confirm.kind === "account") setTest(confirm.id, undefined);
          void load();
        } catch (error) {
          setCard(key, { busy: null, ok: false, text: describeError(error) });
        }
      }
      /** Guarda la clave; devuelve cuando la clave ya no se necesita. */
      async function connectKey(raw) {
        if (get().keyBusy) return false;
        const provider = get().providerId;
        const v = validateApiKey(raw);
        if (!v.ok) {
          patch({ keyError: v.error });
          return false;
        }
        if (!provider) return false;
        patch({ keyBusy: true, keyError: null, keyResult: null });
        let payload = { provider, apiKey: v.value };
        let saved = null;
        try {
          // El servidor descubre los modelos con la clave ya guardada; el plazo cubre ese pedido.
          saved = await call("provider/connect-key", payload, { timeoutMs: 60000 });
        } catch (error) {
          payload = null;
          if (isUnavailableError(error)) patch({ unavailable: true });
          patch({ keyBusy: false, keyError: describeError(error) });
          return true;
        }
        payload = null;
        let modelCount = Number.isFinite(saved?.modelsDiscovered) ? saved.modelsDiscovered : null;
        let warning = saved?.discoveryFailed === true
          ? "La clave se guardó, pero no se pudieron descubrir los modelos: usa «Buscar modelos nuevos»."
          : null;
        // Compatibilidad con un host que todavía no descubre al guardar: se pide el refresco aparte.
        if (modelCount === null) {
          try {
            modelCount = modelCountOf(await call("provider/refresh", { provider }, { timeoutMs: 60000 }));
          } catch (error) {
            warning = "La clave se guardó, pero no se pudieron descubrir los modelos: " + describeError(error);
          }
        }
        void load();
        if (get().providerId === provider) patch({ keyBusy: false, keyResult: { modelCount, warning } });
        else patch({ keyBusy: false });
        return true;
      }

      // Navegación del modal.
      function selectProvider(ref) {
        const id = providerIdFor(ref);
        if (!id) return;
        const provider = findProvider(id);
        if (!provider) {
          // Sin aviso visible el clic no hacía nada: `notice` solo se pintaba en el paso de lista y
          // «Reconectar» desde Gestionar se quedaba mudo (el proveedor no estaba en el catálogo).
          const status = get().catalog.status;
          if (status !== "ready") {
            pendingProvider = id;
            patch({ tab: "connect", step: "list", providerId: null, notice: T.providerNotReady });
            void load();
          } else {
            patch({ tab: "connect", step: "list", providerId: null, notice: T.providerNotFound(id) });
          }
          return;
        }
        if (get().flow && !isTerminalPhase(get().flow.phase)) void cancelFlow(false);
        else patch({ flow: null, flowTransport: null });
        patch({
          tab: "connect",
          step: "method",
          providerId: id,
          methodId: null,
          skippedMethod: false,
          keyError: null,
          keyResult: null,
          flowError: null,
          notice: null,
          confirm: null
        });
        const methods = Array.isArray(provider.authMethods) ? provider.authMethods : [];
        if (methods.length === 1 && methods[0] && methods[0].policy === "ok") {
          chooseMethod(methods[0].id);
          patch({ skippedMethod: true });
        }
      }
      function canLogin(accountId) {
        const account = findAccount(accountId);
        if (!account) return accountId !== "chatgpt";
        const actions = Array.isArray(account.actions) ? account.actions : [];
        return actions.includes("login") || actions.includes("login-device");
      }
      function chooseMethod(methodId) {
        const s = get();
        const provider = findProvider(s.providerId);
        if (!provider) return;
        const method = (provider.authMethods || []).find((m) => m && m.id === methodId);
        if (!method || method.policy === "blocked") return;
        patch({ methodId, step: "auth", keyError: null, keyResult: null, flowError: null });
        if (methodId === "account" || methodId === "oauth") {
          const accountId = accountIdFor(provider.id);
          if (canLogin(accountId)) void startFlow(accountId, provider.id === "codex" ? "browser" : undefined);
        }
      }
      /** Abre el alta de un proveedor personalizado (formulario dentro de la pestaña Conectar). */
      function openCustom() {
        if (!get().open) openModal({ tab: "connect" });
        patch({
          tab: "connect", step: "custom", providerId: null, methodId: null, skippedMethod: false,
          keyError: null, keyResult: null, flowError: null, notice: null, confirm: null, custom: initialCustom()
        });
      }
      function setCustomField(field, value) {
        const s = get();
        if (!s.custom) return;
        patch({ custom: Object.assign({}, s.custom, { [field]: typeof value === "string" ? value : "", error: null }) });
      }
      /**
       * Crea la ruta en los ajustes y guarda la clave en el almacén de credenciales (el host hace las dos
       * cosas: si la clave no se guarda, la ruta se retira). La clave nunca queda en el estado al terminar.
       */
      async function createCustom() {
        const c = get().custom;
        if (!c || c.busy) return false;
        if (!c.route.trim()) {
          patch({ custom: Object.assign({}, c, { error: "Escribe un identificador de ruta para el proveedor." }) });
          return false;
        }
        if (!c.baseURL.trim()) {
          patch({ custom: Object.assign({}, c, { error: "Escribe la dirección base del servidor (URL)." }) });
          return false;
        }
        if (!c.models.trim() && !c.apiKey.trim()) {
          patch({ custom: Object.assign({}, c, { error: "Agrega al menos un modelo, o conecta una clave API para que se descubran solos." }) });
          return false;
        }
        patch({ custom: Object.assign({}, c, { busy: true, error: null }) });
        try {
          // Con la clave y sin modelos, el servidor los descubre antes de contestar: de ahí el plazo.
          const created = await call("provider/create", {
            route: c.route.trim(),
            displayName: c.displayName.trim(),
            baseURL: c.baseURL.trim(),
            api: c.api,
            apiKey: c.apiKey,
            models: c.models
          }, { timeoutMs: 60000 });
          const discovered = Number.isFinite(created?.modelsDiscovered) ? created.modelsDiscovered : 0;
          const notice = created?.discoveryFailed === true
            ? T.customCreatedNoModels
            : discovered > 0 ? T.customCreatedModels(discovered) : T.customCreated;
          patch({ custom: initialCustom(), step: "list", providerId: null, methodId: null, notice });
          void load();
          return true;
        } catch (error) {
          if (isUnavailableError(error)) patch({ unavailable: true });
          patch({ custom: Object.assign({}, get().custom, { busy: false, error: describeError(error) }) });
          return false;
        }
      }

      function openAdditional(id) {
        const provider = findProvider(id);
        if (provider?.canAddAccount !== true) return;
        if (!get().open) openModal({ tab: "connect" });
        patch({ tab: "connect", step: "additional", additional: { provider, busy: false, error: null }, notice: null, confirm: null });
      }
      async function createAdditional(apiKey) {
        const form = get().additional;
        if (!form || form.busy || !String(apiKey ?? "").trim()) return false;
        const saving = { ...form, busy: true, error: null };
        patch({ additional: saving });
        try {
          const created = await call("provider/create-account", { provider: form.provider.id, apiKey }, { timeoutMs: 60000 });
          if (get().additional === saving) {
            patch({ additional: null, tab: "manage", step: "list", notice: T.addAccountDone(created.name || created.id) });
          }
          void load();
          return true;
        } catch (error) {
          if (get().additional === saving) patch({ additional: { ...form, busy: false, error: describeError(error) } });
          return false;
        }
      }

      function back() {
        const s = get();
        if (s.step === "additional") {
          patch({ additional: null, tab: "manage", step: "list" });
        } else if (s.step === "custom") {
          patch({ step: "list", custom: initialCustom() });
        } else if (s.step === "auth") {
          if (s.flow && !isTerminalPhase(s.flow.phase)) void cancelFlow(false);
          else patch({ flow: null, flowTransport: null });
          patch({ step: s.skippedMethod ? "list" : "method", methodId: null, keyError: null, keyResult: null, flowError: null });
        } else if (s.step === "method") {
          patch({ step: "list", providerId: null });
        }
      }
      let skipRestoreFocus = false;
      function consumeSkipRestoreFocus() {
        const value = skipRestoreFocus;
        skipRestoreFocus = false;
        return value;
      }
      function openModal(opts) {
        const o = opts || {};
        skipRestoreFocus = false;
        const wasOpen = get().open;
        if (!wasOpen) {
          const hadViewers = viewers > 0;
          modalRelease = retain();
          if (hadViewers) void load();
          patch({ open: true, tab: o.tab === "manage" ? "manage" : "connect", step: "list", query: "", filter: "all", active: 0, providerId: null, methodId: null, confirmClose: false, confirm: null, notice: null });
        } else if (o.tab) {
          patch({ tab: o.tab === "manage" ? "manage" : "connect" });
        }
        if (o.provider) selectProvider(o.provider);
      }
      function close(options) {
        skipRestoreFocus = Boolean(options && options.restoreFocus === false);
        stopPolling();
        flowGen += 1;
        pendingProvider = null;
        if (modalRelease) {
          modalRelease();
          modalRelease = null;
        }
        patch((s) => ({
          open: false, step: "list", query: "", filter: "all", active: 0, providerId: null, methodId: null, flow: null, flowAccount: null, flowTransport: null,
          flowBusy: false, flowError: null, keyBusy: false, keyError: null, keyResult: null, confirm: null, confirmClose: false, notice: null,
          additional: null,
          codex: Object.assign({}, s.codex, { confirmId: null, notice: null, error: null })
        }));
      }
      function requestClose(options) {
        const s = get();
        if (s.flow && !isTerminalPhase(s.flow.phase)) {
          patch({ confirmClose: true });
          return false;
        }
        close(options);
        return true;
      }
      async function cancelAndClose() {
        const s = get();
        const id = s.flowAccount;
        const active = Boolean(s.flow && !isTerminalPhase(s.flow.phase));
        const transport = s.flowTransport;
        close();
        if (active && id) {
          try {
            await flowCall(transport, "login/cancel", { id });
          } catch (_) { /* el host corta el flujo por tiempo */ }
        }
      }

      // Cuentas de ChatGPT (complemento dsh-codex-subscription).
      /** Cambiar de cuenta o quitarla. Ambas devuelven la lista nueva que trae el propio complemento. */
      async function codexChange(kind, id) {
        const c = get().codex;
        const target = c.accounts.find((a) => a.id === id);
        if (c.busy || !target || target.active) return;
        setCodex({ busy: kind + ":" + id, error: null, notice: null });
        try {
          const value = await codexCall(kind === "use" ? "account/select" : "account/remove", { id }, { timeoutMs: 30000 });
          setCodex(Object.assign({ status: "ready", error: null, confirmId: null, busy: null, notice: kind === "use" ? T.codexSwitched : T.codexRemoved }, codexStatusFrom(value)));
          dispatch(CODEX_QUOTA_EVENT, {});
          void load();
        } catch (error) {
          setCodex({ busy: null, confirmId: null, error: describeCodexError(error) });
        }
      }
      function codexUse(id) {
        return codexChange("use", id);
      }
      function codexAskRemove(id) {
        setCodex({ confirmId: id, error: null, notice: null });
      }
      function codexCancelRemove() {
        setCodex({ confirmId: null });
      }
      function codexRemove(id) {
        if (get().codex.confirmId !== id) return Promise.resolve();
        return codexChange("remove", id);
      }
      /** Inicia el alta de una cuenta con el flujo del complemento. La cuenta nueva pasa a ser la activa. */
      async function codexAdd(method) {
        const uiMethod = method === "device" ? "device" : "browser";
        const before = get();
        if (before.codex.busy || !before.codex.multi) return;
        if (before.flow && !isTerminalPhase(before.flow.phase)) await cancelFlow(false);
        const gen = ++flowGen;
        stopPolling();
        patch({
          flow: { id: CHATGPT_ID, phase: "starting" },
          flowAccount: CHATGPT_ID,
          flowMethod: uiMethod,
          flowTransport: "codex",
          flowBusy: true,
          flowError: null,
          confirmClose: false
        });
        setCodex({ error: null, notice: null });
        const label = nextCodexLabel(get().codex.accounts);
        try {
          const value = await codexCall("login/start", { method: uiMethod === "device" ? "device_code" : "browser", openExternal: true, label }, { timeoutMs: 30000 });
          const view = codexFlowView(value, now());
          if (gen !== flowGen || disposed) {
            // El usuario canceló mientras arrancaba: cerramos también la sesión que el complemento ya abrió.
            if (view && view.id) codexCall("login/cancel", { id: view.id }, { timeoutMs: 10000 }).catch(() => { /* cancel best-effort */ });
            return;
          }
          if (view === null || view.id === undefined) {
            setFlow({ id: CHATGPT_ID, phase: "failed", message: T.codexFailed });
            return;
          }
          patch({ flowAccount: view.id });
          setFlow(view);
        } catch (error) {
          if (gen !== flowGen || disposed) return;
          setFlow({ id: CHATGPT_ID, phase: "failed", message: describeCodexError(error) });
        }
      }
      /** Cierra un flujo de ChatGPT ya terminado (o lo cancela si sigue en curso). */
      async function codexDismissFlow() {
        const s = get();
        if (s.flowTransport !== "codex") return;
        if (s.flow && !isTerminalPhase(s.flow.phase)) await cancelFlow(false);
        patch({ flow: null, flowAccount: null, flowTransport: null, flowBusy: false, flowError: null });
      }
      /**
       * Abre el selector de modelos. `target` ({provider, model}) viaja en el evento por si el
       * selector sabe filtrar con él; nunca elige un modelo por su cuenta. El texto de la sección
       * avisa que la elección sigue siendo de la persona.
       */
      function openModelPicker(target) {
        const detail = {};
        const provider = target && typeof target.provider === "string" && target.provider
          ? target.provider
          : get().providerId;
        if (provider) detail.provider = provider;
        if (target && typeof target.model === "string" && target.model) detail.model = target.model;
        if (dispatch(OPEN_PICKER_EVENT, detail) === false) {
          patch({ notice: "No se pudo abrir el selector. Abre un chat principal e inténtalo de nuevo." });
          return false;
        }
        close({ restoreFocus: false });
        return true;
      }
      function openSubagents() {
        if (!requestClose({ restoreFocus: false })) return false;
        dispatch("dsh:open-subagents", {});
        return true;
      }
      function visibleProviders() {
        const s = get();
        return flattenGroups(providerGroups(filterProviders(s.catalog.providers, s.query), s.filter));
      }
      function moveActive(delta) {
        const count = visibleProviders().length;
        if (count === 0) return;
        patch((s) => ({ active: (((s.active + delta) % count) + count) % count }));
      }
      function selectActive() {
        const list = visibleProviders();
        const p = list[Math.min(get().active, list.length - 1)];
        if (p) selectProvider(p.id);
      }

      function dispose() {
        disposed = true;
        stopNews();
        stopPolling();
        cancelExternalAgentsRefresh();
        cancelSourceModels();
        stopRefreshTimer();
        detachVisibility();
        skippedWhileHidden = false;
        if (modalRelease) {
          modalRelease();
          modalRelease = null;
        }
      }

      return {
        store,
        get,
        load,
        retain,
        openModal,
        close,
        requestClose,
        cancelAndClose,
        dismissClose: () => patch({ confirmClose: false }),
        setTab: (tab) => patch((s) => ({ tab: tab === "manage" ? "manage" : "connect", confirm: null,
          ...(tab === "manage" && s.step === "additional" ? { step: "list", additional: null } : {}) })),
        setQuery: (query) => patch({ query: String(query || ""), active: 0 }),
        setFilter: (filter) => patch({ filter: providerFilter(filter), active: 0 }),
        setActive: (active) => patch({ active }),
        moveActive,
        selectActive,
        visibleProviders,
        selectProvider,
        chooseMethod,
        openCustom,
        setCustomField,
        createCustom,
        openAdditional,
        createAdditional,
        back,
        startFlow,
        cancelFlow,
        submitCode,
        clearFlowError: () => patch({ flowError: null, keyError: null }),
        connectKey,
        runTest,
        openNews,
        closeNews,
        reloadNews,
        setNewsScope,
        toggleNewsModel,
        selectNewsFiltered,
        clearNewsSelection,
        setNewsQuery,
        setNewsSort,
        setNewsShowOther,
        moreNews,
        addNewsSelected,
        setManageQuery: (query) => patch({ manageQuery: String(query || "") }),
        addModel,
        setModelDraft,
        openModels,
        closeModels,
        setModelsQuery,
        toggleModel,
        setAllVisible,
        setModelsLimit,
        refreshExternalAgents,
        cancelExternalAgentsRefresh,
        startExternalConnect,
        setSourceOption,
        loadSourceModels,
        cancelSourceModels,
        setSourceQuery,
        setSourcePage,
        connectSourceModel,
        pickSourceModel,
        toggleAccountCard,
        askDisconnect,
        cancelDisconnect,
        confirmDisconnect,
        openModelPicker,
        openSubagents,
        consumeSkipRestoreFocus,
        syncVisibility,
        canLogin,
        codexAdd,
        codexUse,
        codexAskRemove,
        codexCancelRemove,
        codexRemove,
        codexDismissFlow,
        dispose,
        get pollActive() {
          return pollTimer !== null;
        },
        get viewers() {
          return viewers;
        }
      };
    }

    function sanitizeTargets(value) {
      const list = value && Array.isArray(value.providers) ? value.providers : [];
      return list.filter((t) => t && typeof t.id === "string" && t.id).map((t) => ({
        id: t.id,
        name: typeof t.name === "string" && t.name ? t.name : t.id,
        status: t.status === "ready" || t.status === "needs_key" ? t.status : "unsupported",
        reason: typeof t.reason === "string" ? t.reason : ""
      }));
    }
    function sanitizeDiscovery(value, target) {
      const models = value && Array.isArray(value.models) ? value.models : [];
      return {
        status: "ready",
        name: value && typeof value.name === "string" && value.name ? value.name : target.name,
        truncated: Boolean(value && value.truncated === true),
        models: models.filter((m) => m && typeof m.id === "string" && m.id).map((m) => ({
          id: m.id,
          name: typeof m.name === "string" && m.name ? m.name : m.id,
          created: Number.isFinite(m.created) ? m.created : 0,
          contextWindow: Number.isInteger(m.contextWindow) && m.contextWindow > 0 ? m.contextWindow : 0,
          free: m.free === true,
          vision: Array.isArray(m.input) && m.input.includes("image"),
          chat: m.chat !== false,
          blocked: typeof m.blocked === "string" ? m.blocked : ""
        }))
      };
    }
    function modelCountOf(result) {
      if (result && typeof result.modelCount === "number") return result.modelCount;
      if (result && Array.isArray(result.models)) return result.models.length;
      return null;
    }

    // Componentes React
    function useStore(store) {
      if (typeof React.useSyncExternalStore === "function") {
        return React.useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
      }
      return store.getSnapshot();
    }

    const FOCUSABLE = ':is(a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]):not([tabindex="-1"])';

    function focusEl(el) {
      if (el && typeof el.focus === "function") {
        try {
          el.focus({ preventScroll: true });
        } catch (_) { /* elemento desmontado */ }
      }
    }

    /**
     * ¿El control está en pantalla? Uno dentro de un `<details>` cerrado sigue en el DOM y
     * `querySelectorAll` lo devuelve, pero no se puede enfocar: contarlo como primero o último
     * rompía el ciclo del Tab.
     */
    function isFocusable(el) {
      if (!el) return false;
      if (typeof el.checkVisibility === "function") return el.checkVisibility({ checkOpacity: false, checkVisibilityCSS: true });
      return typeof el.getClientRects === "function" ? el.getClientRects().length > 0 : true;
    }

    function restoreProviderFocus(doc, origin) {
      if (!doc) return;
      const usable = (el) => el && el !== doc.body && el !== doc.documentElement &&
        el.isConnected !== false && !el.disabled && !el.closest?.("[hidden],[inert]") &&
        typeof el.focus === "function" && (!el.getClientRects || el.getClientRects().length > 0);
      const current = doc.activeElement;
      if (usable(current) && !current.closest?.("[data-dsh-providers-overlay]")) return;
      if (usable(origin) && !origin.closest?.("[data-dsh-providers-overlay]")) {
        focusEl(origin);
        if (doc.activeElement === origin) return;
      }
      for (const selector of ["[data-dsh-provider-rail] > button", "[data-composer-input]"]) {
        const target = doc.querySelector?.(selector);
        if (!usable(target)) continue;
        focusEl(target);
        if (doc.activeElement === target) return;
      }
    }

    function hueOf(id) {
      let hash = 0;
      const text = String(id || "");
      for (let i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
      return hash % 360;
    }

    /**
     * Provider mark.
     *
     * Delegates to the shared `dsh-provider-logos` bundle so the same provider
     * renders the same mark here and in the subagents panel. Known providers get
     * their real silhouette; an unknown custom provider gets a neutral monogram
     * chip rather than a fabricated brand. The mark is `aria-hidden` because the
     * provider name is always rendered next to it.
     */
    function Avatar({ provider, size }) {
      const id = provider && provider.id ? provider.id : providerName(provider);
      const label = providerName(provider);
      return h("span", { className: "dshp-mark" },
        h(ProviderLogo, { provider: id, size: typeof size === "number" ? size : 20 }));
    }

    function KeyIcon({ size }) {
      const px = typeof size === "number" ? size : 16;
      return h("svg", { width: px, height: px, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true" },
        h("circle", { cx: 8, cy: 15, r: 4 }),
        h("path", { d: "M10.85 12.15 19 4" }),
        h("path", { d: "m18 5 2 2" }),
        h("path", { d: "m15 8 2 2" })
      );
    }

    function Spinner() {
      return h("span", { className: "cldesh-ui-spinner", "aria-hidden": "true" });
    }

    function ExternalLink({ href, children }) {
      if (!safeUrl(href)) return null;
      return h("a", { className: "dshp-link", href: safeUrl(href), target: "_blank", rel: "noopener noreferrer" }, children);
    }

    function UnavailableView({ controller }) {
      return h("div", { role: "status", "data-dshp-unavailable": "" },
        h("p", { style: { fontWeight: 600, margin: "4px 0" } }, T.unavailableTitle),
        h("p", { style: { margin: "4px 0" } }, T.unavailable),
        h("p", { className: "dshp-muted" }, T.unavailableHint),
        h("div", { className: "dshp-row-actions" },
          h("button", { type: "button", className: "dshp-btn", onClick: () => void controller.load() }, T.retry)
        )
      );
    }

    /** Junta nodos con un separador que existe en el DOM: el lector de pantalla no pierde el corte. */
    function inlineParts(nodes) {
      const out = [];
      nodes.forEach((node, index) => {
        if (index > 0) out.push(" · ");
        out.push(node);
      });
      return out;
    }

    /**
     * ¿Las cifras del encabezado ya significan algo? Mientras el catálogo está en `idle` o `loading`
     * sin proveedores, un `0` no cuenta nada: es el hueco de una respuesta que todavía no llegó.
     * Tampoco mientras refresca (el catálogo que se enseña está incompleto) ni en `error` (la cifra
     * de un catálogo que no cargó no informa). Un catálogo vacío en `ready` sí se cuenta: `ready` es
     * la respuesta definitiva, así que sus ceros son reales y los explica el estado vacío.
     */
    function catalogCounting(status, providers) {
      if (status !== "ready") return false;
      return Array.isArray(providers);
    }

    /**
     * ¿El resumen y los filtros están ocupados esperando el catálogo? En `error` ya no hay nada
     * en camino: marcar `aria-busy` diría que sigue contando y el bloque de error ya explica la causa.
     */
    function catalogBusy(status, providers) {
      if (status === "error") return false;
      return !catalogCounting(status, providers);
    }

    /**
     * Resumen del encabezado. Son tres datos del catálogo, no tarjetas de métricas: la persona ve
     * de un vistazo qué tiene conectado, qué puede conectar y cuánto de eso pide clave. Mientras el
     * catálogo no llega se dice «Contando…», con `aria-busy`, en vez de pintar tres ceros falsos.
     * En `ready` con la lista vacía las cifras son cero de verdad. En `error` no se pinta el resumen:
     * no está contando y no hay cifras que informar; el bloque de error explica la causa.
     */
    function ProviderSummary({ providers, status }) {
      if (status === "error") return null;
      const counting = catalogCounting(status, providers);
      const s = providerSummary(providers);
      const busy = catalogBusy(status, providers) ? "true" : undefined;
      return h("p", { className: "dshp-summary", "data-dshp-summary": "", "aria-busy": busy },
        counting
          ? inlineParts([
            h("span", { key: "c", "data-tone": "ok" }, h("b", null, String(s.connected)), " " + T.summaryConnected(s.connected)),
            h("span", { key: "p" }, h("b", null, String(s.connectable)), " " + T.summaryPending(s.connectable)),
            h("span", { key: "k" }, h("b", null, String(s.needsKey)), " " + T.summaryKey(s.needsKey))
          ])
          : h("span", { key: "l", className: "dshp-muted" }, T.summaryLoading));
    }

    /** Filtros por estado, con la cuenta al lado para no tener que probarlos. */
    function FilterChips({ state, controller }) {
      const counting = catalogCounting(state.catalog.status, state.catalog.providers);
      const s = providerSummary(state.catalog.providers);
      const options = [
        { key: "all", label: T.filterAll, count: s.total },
        { key: "connected", label: T.filterConnected, count: s.connected },
        { key: "unconnected", label: T.filterUnconnected, count: s.connectable }
      ];
      const current = providerFilter(state.filter);
      return h("div", { className: "dshp-chips", role: "group", "aria-label": T.filterGroup, "aria-busy": catalogBusy(state.catalog.status, state.catalog.providers) ? "true" : undefined },
        options.map((option) => h("button", {
          key: option.key,
          type: "button",
          className: "dshp-chip",
          "data-filter": option.key,
          "aria-pressed": current === option.key ? "true" : "false",
          onClick: () => controller.setFilter(option.key)
        }, option.label, counting ? h("b", null, String(option.count)) : null)));
    }

    /** Estado vacío con causa y salida, en vez de una frase que solo informa del hueco. */
    function EmptyState({ title, body, children }) {
      return h("div", { className: "dshp-empty", role: "note" },
        h("p", null, h("strong", null, title), h("span", null, body)),
        children || null);
    }

    /** Alta de proveedor con el mismo lenguaje que una fila; el borde discontinuo dice que aún no existe. */
    function AddProviderRow({ onClick }) {
      return h("button", { type: "button", className: "dshp-add", "data-dshp-add": "", onClick },
        h("span", { className: "dshp-add-mark", "aria-hidden": "true" }, "+"),
        h("span", { className: "dshp-add-body" },
          h("strong", null, T.customAdd),
          h("span", null, T.customAddLine)));
    }

    function ProviderRow({ provider, index, active, controller }) {
      const count = typeof provider.modelCount === "number" ? provider.modelCount : null;
      const usable = usableMethods(provider);
      const meta = [KIND_LABELS[provider.kind], count !== null && count > 0 ? T.models(count) : null].filter(Boolean).join(" · ");
      const stateTag = provider.connected
        ? h("span", { className: "dshp-state", "data-state": "connected" }, T.connected)
        : usable.length === 0 ? h("span", { className: "dshp-state", "data-state": "warn" }, T.noMethodShort) : null;
      return h("button", {
        type: "button",
        id: "dshp-opt-" + index,
        className: "dshp-opt",
        role: "option",
        tabIndex: -1,
        "aria-selected": active ? "true" : "false",
        "data-index": String(index),
        onMouseMove: () => {
          if (!active) controller.setActive(index);
        },
        onClick: () => controller.selectProvider(provider.id)
      },
        h(Avatar, { provider }),
        nameText(providerName(provider)),
        provider.unlocks ? h("span", { className: "dshp-unlocks", title: provider.unlocks }, provider.unlocks) : null,
        stateTag,
        meta ? h("span", { className: "dshp-meta" }, meta) : null,
        h("span", { className: "dshp-go", "aria-hidden": "true" }, provider.connected ? T.goManage : T.goConnect)
      );
    }

    function ListStep({ state, controller }) {
      const listRef = React.useRef(null);
      const groups = providerGroups(filterProviders(state.catalog.providers, state.query), state.filter);
      const flat = flattenGroups(groups);
      const active = flat.length ? Math.min(state.active, flat.length - 1) : -1;
      React.useEffect(() => {
        // Mantiene la fila activa visible moviendo solo el scroll del panel (sin scrollIntoView).
        const list = listRef.current;
        if (!list || typeof list.querySelector !== "function") return;
        const row = list.querySelector('[data-index="' + active + '"]');
        const box = list.closest ? list.closest(".dshp-body") : null;
        if (!row || !box) return;
        const top = row.offsetTop - box.offsetTop;
        const bottom = top + row.offsetHeight;
        if (top < box.scrollTop) box.scrollTop = Math.max(0, top - 8);
        else if (bottom > box.scrollTop + box.clientHeight) box.scrollTop = bottom - box.clientHeight + 8;
      }, [active, state.query, state.filter]);
      const onKeyDown = (event) => {
        if (event.nativeEvent && event.nativeEvent.isComposing) return;
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          controller.moveActive(event.key === "ArrowDown" ? 1 : -1);
        } else if (event.key === "Enter") {
          event.preventDefault();
          controller.selectActive();
        }
      };
      const loading = !catalogCounting(state.catalog.status, state.catalog.providers)
        && (state.catalog.status === "loading" || state.catalog.status === "idle" || state.catalog.status === "refreshing");
      const offsetOf = { connected: 0, popular: groups.connected.length, all: groups.connected.length + groups.popular.length };
      const section = (title, items, offset) => items.length === 0 ? null : [
        h("div", { key: "t-" + title, className: "dshp-section", role: "presentation" }, title),
        ...items.map((p, i) => h(ProviderRow, { key: p.id, provider: p, index: offset + i, active: offset + i === active, controller }))
      ];
      const query = state.query.trim();
      // Cada hueco dice por qué está vacío y qué hacer: otra consulta, otro filtro o un catálogo que llegó
      // sin nada. La causa cambia según haya texto en el buscador, así que no se puede reusar una sola frase.
      const catalogEmpty = state.catalog.providers.length === 0;
      const emptyView = catalogEmpty
        ? { title: T.noProviders, body: T.noProvidersHint }
        : query
          ? { title: T.noMatch(query), body: T.noMatchHint + " " + (state.filter !== "all" ? T.noMatchFilterHint : "") }
          : state.filter === "connected"
            ? { title: T.filterEmptyConnected, body: T.filterEmptyConnectedBody }
            : state.filter === "unconnected"
              ? { title: T.unconnectedNoneTitle, body: T.unconnectedNoneBody }
              : { title: T.noProviders, body: T.noProvidersHint };
      // La salida concreta del hueco: borrar la búsqueda, abrir el filtro o volver a cargar la lista.
      const emptyAction = query
        ? h("button", { type: "button", className: "dshp-btn", onClick: () => controller.setQuery("") }, T.noMatchAll)
        : state.filter === "connected" && catalogEmpty
          ? h("button", { type: "button", className: "dshp-btn", onClick: () => void controller.load() }, T.reloadList)
          : state.filter === "connected"
            ? h("button", { type: "button", className: "dshp-btn", onClick: () => controller.setFilter("unconnected") }, T.goConnect)
            : state.filter === "unconnected"
              ? h("button", { type: "button", className: "dshp-btn", onClick: () => controller.setFilter("connected") }, T.viewConnected)
              : catalogEmpty
                ? h("button", { type: "button", className: "dshp-btn", onClick: () => void controller.load() }, T.reloadList)
                : null;
      const empty = !loading && state.catalog.status !== "error" && flat.length === 0
        ? h(EmptyState, { title: emptyView.title, body: emptyView.body },
          emptyAction ? h("div", { className: "dshp-row-actions" }, emptyAction) : null)
        : null;
      return h("div", null,
        h(ProviderSummary, { providers: state.catalog.providers, status: state.catalog.status }),
        h("div", { className: "dshp-sticky" },
          h("input", {
            className: "dshp-input dshp-search",
            type: "text",
            role: "combobox",
            "aria-expanded": flat.length > 0 ? "true" : "false",
            "aria-controls": "dshp-provider-list",
            "aria-autocomplete": "list",
            "aria-activedescendant": active >= 0 ? "dshp-opt-" + active : undefined,
            "aria-label": T.search,
            placeholder: T.search,
            autoComplete: "off",
            spellCheck: false,
            value: state.query,
            "data-initial-focus": "",
            onChange: (event) => controller.setQuery(event.currentTarget.value),
            onKeyDown
          }),
          h(FilterChips, { state, controller })
        ),
        state.notice ? h("p", { className: "dshp-error", role: "alert" }, state.notice) : null,
        loading ? h("p", { className: "dshp-muted", role: "status" }, h(Spinner), T.loading) : null,
        state.catalog.status === "error" && state.catalog.providers.length > 0
          ? h("div", { className: "dshp-stale", role: "alert", "data-dshp-stale": "" },
            h("p", { className: "dshp-error" }, T.catalogStale),
            h("p", { className: "dshp-muted", "data-dshp-cause": "" }, T.offlineCause + ": " + (state.catalog.error || T.offlineBody)),
            h("div", { className: "dshp-row-actions" },
              h("button", { type: "button", className: "dshp-btn", onClick: () => void controller.load() }, T.retryNow)))
          : null,
        state.catalog.status === "error" && state.catalog.providers.length === 0
          ? h(EmptyState, { title: T.offlineTitle, body: T.offlineBody },
            h("p", { className: "dshp-muted", "data-dshp-cause": "" }, T.offlineCause + ": " + (state.catalog.error || T.offlineBody)),
            h("div", { className: "dshp-row-actions" },
              h("button", { type: "button", className: "dshp-btn", onClick: () => void controller.load() }, T.retryNow)))
          : null,
        empty,
        h("div", { id: "dshp-provider-list", className: "dshp-list", role: "listbox", "aria-label": T.listLabel, ref: listRef },
          section(T.connectedGroup, groups.connected, offsetOf.connected),
          section(T.popular, groups.popular, offsetOf.popular),
          section(T.all, groups.all, offsetOf.all)
        ),
        h(AddProviderRow, { onClick: () => controller.openCustom() })
      );
    }

    function ProviderHeader({ provider }) {
      const meta = [KIND_LABELS[provider.kind], provider.connected ? T.connected : null,
        typeof provider.modelCount === "number" && provider.modelCount > 0 ? T.models(provider.modelCount) : null]
        .filter(Boolean).join(" · ");
      return h("div", { className: "dshp-provider-head" },
        h(Avatar, { provider, size: 36 }),
        h("div", { className: "dshp-provider-id" },
          h("div", { className: "dshp-provider-title" }, providerName(provider)),
          provider.unlocks ? h("div", { className: "dshp-unlocks", title: provider.unlocks }, provider.unlocks) : null,
          meta ? h("div", { className: "dshp-provider-meta" }, meta) : null
        )
      );
    }

    function MethodStep({ provider, controller }) {
      const methods = Array.isArray(provider.authMethods) ? provider.authMethods.filter((m) => m && typeof m.id === "string") : [];
      return h("div", null,
        h(ProviderHeader, { provider }),
        h("p", { className: "dshp-step-title" }, T.howConnect),
        methods.length === 0 ? h("p", { className: "dshp-muted" }, T.noMethods) : null,
        h("div", { className: "dshp-methods" },
          methods.map((m, i) => {
            const blocked = m.policy === "blocked";
            const lines = [];
            if (blocked) lines.push(h("span", { key: "n" }, m.note || "No disponible."));
            else {
              lines.push(h("span", { key: "h" }, METHOD_HINTS[m.id] || ""));
              if (m.policy === "review") lines.push(h("span", { key: "r", className: "dshp-review" }, T.reviewTerms + (extraReviewNote(m.note) ? " · " + m.note : "")));
              else if (m.note) lines.push(h("span", { key: "n" }, m.note));
            }
            return h("button", {
              key: m.id,
              type: "button",
              className: "dshp-method",
              disabled: blocked,
              "aria-disabled": blocked ? "true" : undefined,
              "data-initial-focus": i === methods.findIndex((x) => x.policy !== "blocked") ? "" : undefined,
              onClick: () => controller.chooseMethod(m.id)
            }, h("strong", null, m.label || m.id), lines);
          })
        ),
        provider.docsUrl ? h("p", { className: "dshp-link-row" }, h(ExternalLink, { href: provider.docsUrl }, "Documentación del proveedor")) : null
      );
    }

    function ApiKeyStep({ provider, state, controller }) {
      const inputRef = React.useRef(null);
      const [showKey, setShowKey] = React.useState(false);
      const [localInvalid, setLocalInvalid] = React.useState(false);
      if (state.keyResult) {
        const r = state.keyResult;
        return h("div", { role: "status" },
          h("p", { className: "dshp-success" }, T.keySaved),
          r.modelCount !== null ? h("p", null, T.modelsAvailable(r.modelCount)) : null,
          r.warning ? h("p", { className: "dshp-error" }, r.warning) : null,
          h("div", { className: "dshp-row-actions" },
            h("button", { type: "button", className: "dshp-btn dshp-btn-primary", "data-initial-focus": "", onClick: () => controller.openModelPicker() }, T.pickModel),
            h("button", { type: "button", className: "dshp-btn", onClick: () => controller.close() }, T.done)
          )
        );
      }
      const submit = (event) => {
        if (event && typeof event.preventDefault === "function") event.preventDefault();
        if (state.keyBusy) return;
        const input = inputRef.current;
        const raw = input ? input.value : "";
        const v = validateApiKey(raw);
        if (!v.ok) {
          if (input && typeof input.focus === "function") input.focus();
          void controller.connectKey(raw);
          return;
        }
        // La clave sale del DOM en cuanto se valida; no vive en el estado.
        if (input) input.value = "";
        setLocalInvalid(false);
        void controller.connectKey(v.value);
      };
      const id = "dshp-key-" + provider.id;
      const errId = id + "-error";
      const isInvalid = Boolean(state.keyError) || localInvalid;
      return h("form", { className: "dshp-form", onSubmit: submit, autoComplete: "off", noValidate: true },
        h("label", { htmlFor: id }, T.apiKeyLabel(providerName(provider))),
        h("div", { className: "dshp-key-wrap" },
          h("input", {
            id,
            ref: inputRef,
            className: "dshp-input",
            type: showKey ? "text" : "password",
            required: true,
            autoComplete: "off",
            spellCheck: false,
            "data-lpignore": "true",
            "data-1p-ignore": "",
            disabled: state.keyBusy,
            "data-initial-focus": "",
            "aria-invalid": isInvalid ? "true" : "false",
            "aria-describedby": state.keyError ? errId : undefined,
            onBlur: (event) => {
              const el = event && event.currentTarget;
              if (el && typeof el.matches === "function") setLocalInvalid(el.matches(":user-invalid"));
            },
            onInput: (event) => {
              if (state.keyError) controller.clearFlowError();
              const el = event && event.currentTarget;
              if (localInvalid && el && validateApiKey(el.value).ok) setLocalInvalid(false);
            }
          }),
          h("button", {
            type: "button",
            className: "dshp-btn dshp-btn-ghost dshp-key-toggle",
            "aria-pressed": showKey ? "true" : "false",
            "aria-label": showKey ? "Ocultar clave" : "Mostrar clave",
            disabled: state.keyBusy,
            onClick: () => setShowKey((v) => !v)
          }, showKey ? "Ocultar" : "Mostrar")
        ),
        provider.credential === "set" || provider.connected ? h("p", { className: "dshp-muted" }, T.apiKeyReplace) : null,
        provider.envVar ? h("p", { className: "dshp-muted" }, T.apiKeyEnv(provider.envVar)) : null,
        provider.docsUrl ? h("p", { className: "dshp-muted" }, h(ExternalLink, { href: provider.docsUrl }, T.apiKeyDocs)) : null,
        state.keyError ? h("p", { id: errId, className: "dshp-error", role: "alert" }, state.keyError) : null,
        h("div", { className: "dshp-row-actions" },
          h("button", { type: "submit", className: "dshp-btn dshp-btn-primary", disabled: state.keyBusy }, state.keyBusy ? [h(Spinner, { key: "s" }), T.saving] : T.save)
        )
      );
    }

    function DeviceCode({ code }) {
      const [copied, setCopied] = React.useState("");
      React.useEffect(() => {
        if (!copied) return undefined;
        const timer = setTimeout(() => setCopied(""), 2500);
        return () => clearTimeout(timer);
      }, [copied]);
      const copy = () => {
        const clip = typeof navigator !== "undefined" && navigator && navigator.clipboard;
        if (!clip || typeof clip.writeText !== "function") {
          setCopied(T.copyFailed);
          return;
        }
        clip.writeText(code).then(() => setCopied(T.copied), () => setCopied(T.copyFailed));
      };
      return h("div", { className: "dshp-code-row" },
        h("code", { className: "dshp-code", "aria-label": "Código de dispositivo" }, code),
        h("button", { type: "button", className: "dshp-btn", "data-initial-focus": "", onClick: copy }, copied || T.copy),
        copied ? h("span", { className: "dshp-sr", role: "status" }, copied) : null
      );
    }

    function FlowPanel({ provider, state, controller }) {
      const codeRef = React.useRef(null);
      const accountId = accountIdFor(provider.id);
      const isCodex = provider.id === "codex";
      const vm = flowViewModel(state.flow, state.now);
      const account = state.accounts.list.find((a) => a && a.id === accountId);
      if (!controller.canLogin(accountId) && !state.flow) {
        return h("div", null, h("p", { className: "dshp-muted" }, accountId === "chatgpt" ? T.managedBySettings : (account && account.note) || "Esta cuenta no se puede conectar desde aquí."));
      }
      const cancelBtn = vm.canCancel
        ? h("button", { key: "cancel", type: "button", className: "dshp-btn dshp-btn-ghost", onClick: () => void controller.cancelFlow(true) }, T.cancel)
        : null;
      const link = vm.link ? h(ExternalLink, { key: "link", href: vm.link }, vm.linkLabel) : null;

      if (vm.kind === "idle") {
        return h("div", { className: "dshp-row-actions" },
          h("button", { type: "button", className: "dshp-btn dshp-btn-primary", "data-initial-focus": "", onClick: () => void controller.startFlow(accountId, isCodex ? "browser" : undefined) }, isCodex ? T.startBrowser : T.startLogin),
          isCodex ? h("button", { type: "button", className: "dshp-btn", onClick: () => void controller.startFlow(accountId, "device") }, T.useDevice) : null
        );
      }
      if (vm.kind === "spinner") {
        return h("div", null,
          h("p", { role: "status" }, h(Spinner), vm.text),
          h("div", { className: "dshp-row-actions" }, cancelBtn)
        );
      }
      if (vm.kind === "terminal") {
        return h("div", null,
          h("p", { role: "status" }, h(Spinner), vm.text),
          h("p", { className: "dshp-muted" }, T.claudeTerminalHint),
          h("div", { className: "dshp-row-actions" }, cancelBtn)
        );
      }
      if (vm.kind === "browser") {
        return h("div", null,
          h("p", { role: "status" }, h(Spinner), vm.text),
          vm.message ? h("p", { className: "dshp-muted" }, vm.message) : null,
          h("div", { className: "dshp-row-actions", style: { alignItems: "center" } },
            link,
            isCodex ? h("button", { type: "button", className: "dshp-btn", onClick: () => void controller.startFlow(accountId, "device") }, T.useDevice) : null,
            cancelBtn
          )
        );
      }
      if (vm.kind === "input") {
        const submit = (event) => {
          if (event && typeof event.preventDefault === "function") event.preventDefault();
          if (state.flowBusy) return;
          const input = codeRef.current;
          const raw = input ? input.value : "";
          if (validateLoginCode(raw).ok && input) input.value = "";
          void controller.submitCode(raw);
        };
        return h("div", null,
          h("ol", { className: "dshp-steps" }, vm.steps.map((s) => h("li", { key: s }, s))),
          vm.prompt ? h("p", { className: "dshp-muted" }, vm.prompt) : null,
          link ? h("p", null, link) : null,
          h("form", { className: "dshp-form", onSubmit: submit, autoComplete: "off" },
            h("label", { htmlFor: "dshp-login-code" }, "Código"),
            h("input", {
              id: "dshp-login-code",
              ref: codeRef,
              className: "dshp-input",
              type: "text",
              autoComplete: "off",
              spellCheck: false,
              autoCapitalize: "off",
              disabled: state.flowBusy,
              "data-initial-focus": "",
              "aria-invalid": state.flowError ? "true" : undefined
            }),
            state.flowError ? h("p", { className: "dshp-error", role: "alert" }, state.flowError) : null,
            h("div", { className: "dshp-row-actions" },
              h("button", { type: "submit", className: "dshp-btn dshp-btn-primary", disabled: state.flowBusy }, state.flowBusy ? [h(Spinner, { key: "s" }), "Verificando…"] : T.confirm),
              cancelBtn
            )
          )
        );
      }
      if (vm.kind === "device") {
        return h("div", null,
          h("p", null, vm.text),
          h(DeviceCode, { code: vm.deviceCode }),
          link ? h("p", null, link) : null,
          vm.countdown ? h("p", { className: vm.expired ? "dshp-error" : "dshp-muted", role: "status" }, vm.expired ? "El código caducó. Vuelve a intentarlo." : "Caduca en " + vm.countdown) : null,
          h("div", { className: "dshp-row-actions" },
            vm.expired ? h("button", { type: "button", className: "dshp-btn", onClick: () => void controller.startFlow(accountId, "device") }, T.retry) : null,
            cancelBtn
          )
        );
      }
      if (vm.kind === "success") {
        const identity = account && account.identity ? identityLine(account.identity, false) : "";
        const test = state.tests[accountId];
        return h("div", { role: "status" },
          h("p", { className: "dshp-success" }, "✓ " + vm.text),
          identity ? h("p", { className: "dshp-muted" }, identity) : null,
          test ? h("p", { className: test.busy ? "dshp-muted" : test.ok ? "dshp-ok" : "dshp-error" }, test.busy ? [h(Spinner, { key: "s" }), T.testing] : test.text) : null,
          NATIVE_IDS.includes(provider.id) ? h("p", { className: "dshp-muted" }, "Disponible como subagente de suscripción.") : null,
          h("div", { className: "dshp-row-actions" },
            h("button", { type: "button", className: "dshp-btn dshp-btn-primary", "data-initial-focus": "", onClick: () => controller.openModelPicker() }, T.pickModel),
            h("button", { type: "button", className: "dshp-btn", onClick: () => controller.close() }, T.done)
          )
        );
      }
      // failed / cancelled
      return h("div", null,
        h("p", { className: vm.kind === "failed" ? "dshp-error" : "dshp-muted", role: "alert" }, vm.text),
        h("div", { className: "dshp-row-actions" },
          h("button", { type: "button", className: "dshp-btn dshp-btn-primary", "data-initial-focus": "", onClick: () => void controller.startFlow(accountId, state.flowMethod) }, T.retry)
        )
      );
    }

    function AuthStep({ provider, state, controller }) {
      const method = (provider.authMethods || []).find((m) => m && m.id === state.methodId);
      return h("div", null,
        h(ProviderHeader, { provider }),
        method ? h("p", { style: { fontWeight: 600, margin: "0 0 6px" } }, method.label || method.id) : null,
        method && method.policy === "review" ? h("p", { className: "dshp-muted" }, T.reviewTerms + (extraReviewNote(method.note) ? ": " + method.note : ".")) : null,
        state.methodId === "api-key"
          ? h(ApiKeyStep, { provider, state, controller })
          : h(FlowPanel, { provider, state, controller })
      );
    }

    function identityLine(identity, reveal) {
      if (!identity || typeof identity !== "object") return "";
      const email = typeof identity.email === "string" && identity.email ? (reveal ? identity.email : maskEmail(identity.email)) : "";
      // La organización personal de Claude se llama «<correo>'s Organization»: sin esto el correo
      // censurado volvía a verse entero al lado.
      const org = typeof identity.org === "string" && !reveal
        ? identity.org.replace(/[^\s@'"]+@[^\s@'"]+\.[^\s@'"]+/g, (found) => maskEmail(found))
        : identity.org;
      return [email, identity.plan, org, identity.method].filter((x) => typeof x === "string" && x).join(" · ");
    }

    function ConfirmBox({ text, onCancel, onConfirm, confirmLabel }) {
      const label = confirmLabel || T.disconnect;
      const cancelRef = React.useRef(null);
      React.useEffect(() => {
        if (cancelRef.current) focusEl(cancelRef.current);
      }, []);
      return h("div", { className: "dshp-confirm", role: "alertdialog", "aria-label": label },
        h("p", { style: { margin: "0 0 8px" } }, text),
        h("div", { className: "dshp-row-actions", style: { marginTop: 0 } },
          h("button", { type: "button", ref: cancelRef, className: "dshp-btn", "data-initial-focus": "", onClick: onCancel }, T.cancel),
          h("button", { type: "button", className: "dshp-btn dshp-btn-danger", onClick: onConfirm }, label)
        )
      );
    }

    /** Fila de una cuenta guardada de ChatGPT. Solo nombre, correo (enmascarado) y estado. */
    function CodexAccountRow({ account, codex, busy, reveal, onToggleReveal, controller }) {
      const removing = codex.confirmId === account.id;
      return h("div", { className: "dshp-codex-row", "data-codex-account": account.id, "data-active": account.active ? "true" : "false" },
        h("div", { className: "dshp-card-head" },
          h("span", { className: "dshp-dot", "data-state": account.active ? "connected" : "disconnected", "aria-hidden": "true" }),
          nameText(account.label, true),
          account.active ? h("span", { className: "dshp-tag" }, T.codexActive) : null
        ),
        account.email
          ? h("button", { type: "button", className: "dshp-identity", "aria-pressed": reveal ? "true" : "false", title: reveal ? T.hideEmail : T.showEmail, onClick: onToggleReveal }, reveal ? account.email : maskEmail(account.email))
          : null,
        account.active ? null
          : removing
            ? h(ConfirmBox, { text: T.codexRemoveQuestion(account.label), confirmLabel: T.codexRemove, onCancel: () => controller.codexCancelRemove(), onConfirm: () => void controller.codexRemove(account.id) })
            : h("div", { className: "dshp-row-actions" },
              h("button", { type: "button", className: "dshp-btn", disabled: busy, onClick: () => void controller.codexUse(account.id) },
                codex.busy === "use:" + account.id ? T.codexSwitching : T.codexUse),
              h("button", { type: "button", className: "dshp-btn dshp-btn-ghost", disabled: busy, onClick: () => controller.codexAskRemove(account.id) },
                codex.busy === "remove:" + account.id ? T.codexRemoving : T.codexRemove))
      );
    }

    /** Flujo de inicio de sesión para agregar una cuenta de ChatGPT (mismas fases que FlowPanel). */
    function CodexFlow({ state, controller }) {
      const codeRef = React.useRef(null);
      const vm = flowViewModel(state.flow, state.now);
      const cancelBtn = vm.canCancel
        ? h("button", { key: "cancel", type: "button", className: "dshp-btn dshp-btn-ghost", onClick: () => void controller.cancelFlow(true) }, T.cancel)
        : null;
      const link = vm.link ? h(ExternalLink, { key: "link", href: vm.link }, vm.linkLabel) : null;
      if (vm.kind === "spinner") {
        return h("div", null,
          h("p", { role: "status" }, h(Spinner), vm.text),
          h("div", { className: "dshp-row-actions" }, cancelBtn)
        );
      }
      if (vm.kind === "browser") {
        return h("div", null,
          h("p", { role: "status" }, h(Spinner), vm.text),
          h("div", { className: "dshp-row-actions", style: { alignItems: "center" } },
            link,
            h("button", { type: "button", className: "dshp-btn", onClick: () => void controller.codexAdd("device") }, T.useDevice),
            cancelBtn
          )
        );
      }
      if (vm.kind === "input") {
        const submit = (event) => {
          if (event && typeof event.preventDefault === "function") event.preventDefault();
          if (state.flowBusy) return;
          const input = codeRef.current;
          const raw = input ? input.value : "";
          if (validateLoginCode(raw).ok && input) input.value = "";
          void controller.submitCode(raw);
        };
        return h("div", null,
          h("ol", { className: "dshp-steps" }, vm.steps.map((s) => h("li", { key: s }, s))),
          link ? h("p", null, link) : null,
          h("form", { className: "dshp-form", onSubmit: submit, autoComplete: "off" },
            h("label", { htmlFor: "dshp-codex-code" }, "Código"),
            h("input", {
              id: "dshp-codex-code",
              ref: codeRef,
              className: "dshp-input",
              type: "text",
              autoComplete: "off",
              spellCheck: false,
              autoCapitalize: "off",
              disabled: state.flowBusy,
              "data-initial-focus": "",
              "aria-invalid": state.flowError ? "true" : undefined
            }),
            state.flowError ? h("p", { className: "dshp-error", role: "alert" }, state.flowError) : null,
            h("div", { className: "dshp-row-actions" },
              h("button", { type: "submit", className: "dshp-btn dshp-btn-primary", disabled: state.flowBusy }, state.flowBusy ? [h(Spinner, { key: "s" }), "Verificando…"] : T.confirm),
              cancelBtn
            )
          )
        );
      }
      if (vm.kind === "device") {
        return h("div", null,
          h("p", null, vm.text),
          h(DeviceCode, { code: vm.deviceCode }),
          link ? h("p", null, link) : null,
          vm.countdown ? h("p", { className: vm.expired ? "dshp-error" : "dshp-muted", role: "status" }, vm.expired ? "El código caducó. Vuelve a intentarlo." : "Caduca en " + vm.countdown) : null,
          h("div", { className: "dshp-row-actions" },
            vm.expired ? h("button", { type: "button", className: "dshp-btn", onClick: () => void controller.codexAdd("device") }, T.retry) : null,
            cancelBtn
          )
        );
      }
      if (vm.kind === "success") {
        return h("div", { role: "status" },
          h("p", { className: "dshp-success" }, "✓ " + T.codexAdded),
          h("div", { className: "dshp-row-actions" },
            h("button", { type: "button", className: "dshp-btn dshp-btn-primary", "data-initial-focus": "", onClick: () => void controller.codexDismissFlow() }, T.codexDone)
          )
        );
      }
      // failed / cancelled
      return h("div", null,
        h("p", { className: vm.kind === "failed" ? "dshp-error" : "dshp-muted", role: vm.kind === "failed" ? "alert" : undefined }, vm.text),
        h("div", { className: "dshp-row-actions" },
          h("button", { type: "button", className: "dshp-btn dshp-btn-primary", "data-initial-focus": "", onClick: () => void controller.codexAdd(state.flowMethod) }, T.retry),
          h("button", { type: "button", className: "dshp-btn", onClick: () => void controller.codexDismissFlow() }, T.close)
        )
      );
    }

    /** Bloque de cuentas de ChatGPT dentro de su tarjeta: cambiar, quitar y agregar. Degrada si el complemento no está. */
    function CodexAccounts({ state, controller }) {
      const [reveal, setReveal] = React.useState(false);
      const codex = state.codex || initialCodex();
      if (codex.status === "idle" || codex.status === "loading") {
        return h("p", { className: "dshp-muted", role: "status" }, h(Spinner), T.codexLoading);
      }
      if (codex.status === "unavailable") return h("p", { className: "dshp-muted" }, T.codexAbsent);
      const errorLine = codex.error
        ? h("div", { className: "dshp-row-actions" },
            h("p", { className: "dshp-error", role: "alert" }, codex.error),
            h("button", { type: "button", className: "dshp-btn", onClick: () => void controller.load() }, T.retry))
        : null;
      if (!codex.multi) {
        return h("div", null, errorLine, h("p", { className: "dshp-muted" }, T.codexSingle));
      }
      const busy = Boolean(codex.busy) || Boolean(state.flowBusy);
      const flowActive = state.flowTransport === "codex" && Boolean(state.flow);
      const flowOpen = flowActive && !isTerminalPhase(state.flow.phase);
      return h("div", { "data-codex-accounts": "" },
        h("p", { className: "dshp-section", style: { margin: "4px 0" } }, T.codexSaved),
        codex.accounts.length === 0 ? h("p", { className: "dshp-muted" }, T.codexEmpty) : null,
        codex.accounts.map((account) => h(CodexAccountRow, {
          key: account.id,
          account,
          codex,
          busy,
          reveal,
          onToggleReveal: () => setReveal(!reveal),
          controller
        })),
        errorLine,
        codex.notice ? h("p", { className: "dshp-ok", role: "status" }, codex.notice) : null,
        flowActive
          ? h(CodexFlow, { state, controller })
          : h("div", null,
            h("p", { className: "dshp-muted" }, T.codexAddHint),
            h("div", { className: "dshp-row-actions" },
              h("button", { type: "button", className: "dshp-btn dshp-btn-primary", disabled: busy || flowOpen, onClick: () => void controller.codexAdd("browser") }, T.codexAdd)
            )
          )
      );
    }

    /**
     * Estado visible de una cuenta, con el motivo que manda el host (`reason`): no es lo mismo
     * «falta iniciar sesión» que «esta instalación no ofrece cómo conectarla».
     */
    function accountStateLabel(account) {
      if (!account) return "";
      if (account.state === "connected") return "Conectado";
      if (account.reason === "not_installed") return "No instalado";
      if (account.state === "error") return "Error";
      if (account.reason === "no_method") return "Sin método de conexión";
      if (account.reason === "no_store") return "Sin almacén de credenciales";
      if (account.state === "disconnected") return account.reason === "missing_credential" ? "Falta credencial" : "Sin conectar";
      return "Estado no disponible";
    }

    /**
     * Alta de un proveedor personalizado: URL base compatible con OpenAI/Anthropic y clave propia.
     * La clave viaja al servicio de credenciales del host y no queda en el estado del panel.
     */
    function CustomProviderStep({ state, controller }) {
      const c = state.custom || initialCustom();
      const [showKey, setShowKey] = React.useState(false);
      const [touchedInvalid, setTouchedInvalid] = React.useState({});
      const routeRef = React.useRef(null);
      const urlRef = React.useRef(null);
      const modelsRef = React.useRef(null);
      const submit = (event) => {
        if (event && typeof event.preventDefault === "function") event.preventDefault();
        if (c.busy) return;
        if (!String(c.route || "").trim()) {
          if (routeRef.current && typeof routeRef.current.focus === "function") routeRef.current.focus();
        } else if (!String(c.baseURL || "").trim()) {
          if (urlRef.current && typeof urlRef.current.focus === "function") urlRef.current.focus();
        } else if (!String(c.models || "").trim() && !String(c.apiKey || "").trim()) {
          if (modelsRef.current && typeof modelsRef.current.focus === "function") modelsRef.current.focus();
        }
        void controller.createCustom();
      };
      const onFieldBlur = (fieldName) => (event) => {
        const el = event && event.currentTarget;
        const bad = Boolean(el && typeof el.matches === "function" && el.matches(":user-invalid"));
        setTouchedInvalid((prev) => (prev[fieldName] === bad ? prev : Object.assign({}, prev, { [fieldName]: bad })));
      };
      const customErrId = "dshp-custom-error";
      const routeInvalid = Boolean(c.error && /ruta|identificador/iu.test(c.error)) || Boolean(touchedInvalid.route);
      const urlInvalid = Boolean(c.error && /dirección|url/iu.test(c.error)) || Boolean(touchedInvalid.baseURL);
      const modelsInvalid = Boolean(c.error && /modelo|clave/iu.test(c.error));
      // El hint va enlazado con aria-describedby: un lector de pantalla lee el campo con su ayuda.
      const field = (id, label, extra) => {
        const hintId = id + "-hint";
        const invalid = extra.invalid === true;
        const describedBy = extra.hint
          ? (invalid && c.error ? hintId + " " + customErrId : hintId)
          : (invalid && c.error ? customErrId : undefined);
        const inputProps = Object.assign({
          id,
          className: "dshp-input",
          type: "text",
          spellCheck: false,
          autoComplete: "off",
          disabled: c.busy,
          "aria-invalid": invalid ? "true" : "false",
          "aria-describedby": describedBy,
          value: extra.value !== undefined ? extra.value : undefined,
          onChange: (event) => {
            const val = event.currentTarget.value;
            if (touchedInvalid[extra.field] && String(val).trim()) {
              setTouchedInvalid((prev) => Object.assign({}, prev, { [extra.field]: false }));
            }
            controller.setCustomField(extra.field, val);
          }
        }, extra.input || {});
        const inputEl = h("input", inputProps);
        return h("label", { htmlFor: id, className: "dshp-field" + (extra.span ? " dshp-span" : "") },
          h("span", null, label),
          extra.toggleKey
            ? h("div", { className: "dshp-key-wrap" },
              inputEl,
              h("button", {
                type: "button",
                className: "dshp-btn dshp-btn-ghost dshp-key-toggle",
                "aria-pressed": showKey ? "true" : "false",
                "aria-label": showKey ? "Ocultar clave" : "Mostrar clave",
                disabled: c.busy,
                onClick: () => setShowKey((v) => !v)
              }, showKey ? "Ocultar" : "Mostrar"))
            : inputEl,
          extra.hint ? h("span", { id: hintId, className: "dshp-hint" }, extra.hint) : null);
      };
      const routeName = String(c.displayName || c.route || "").trim();
      return h("div", { className: "dshp-formpage", "data-dsh-custom": "" },
        h("div", { className: "dshp-provider-head" },
          h(Avatar, { provider: { id: c.route || "nuevo" }, size: 32 }),
          h("div", { className: "dshp-provider-id" },
            h("div", { className: "dshp-provider-title" }, routeName || T.customFormTitle),
            h("div", { className: "dshp-unlocks", title: T.customAddLine }, T.customAddLine))),
        h("p", { className: "dshp-lede" }, T.customIntro),
        h("form", { className: "dshp-form", onSubmit: submit, autoComplete: "off", noValidate: true },
          h("div", { className: "dshp-formcard" },
            h("div", { className: "dshp-formgrid" },
              field("dshp-custom-route", T.customRoute, { field: "route", value: c.route, hint: T.customRouteHint, invalid: routeInvalid, input: { ref: routeRef, required: true, "data-initial-focus": "", placeholder: "acme-gateway", onBlur: onFieldBlur("route") } }),
              field("dshp-custom-name", T.customName, { field: "displayName", value: c.displayName, hint: T.customNameHint, input: { placeholder: "Acme Gateway" } }),
              field("dshp-custom-url", T.customBaseUrl, { field: "baseURL", value: c.baseURL, hint: T.customBaseUrlHint, span: true, invalid: urlInvalid, input: { ref: urlRef, required: true, placeholder: "https://api.proveedor.com/v1", onBlur: onFieldBlur("baseURL") } }),
              h("label", { htmlFor: "dshp-custom-api", className: "dshp-field" },
                h("span", null, T.customProtocol),
                h("select", {
                  id: "dshp-custom-api",
                  className: "dshp-input",
                  disabled: c.busy,
                  "aria-describedby": "dshp-custom-api-hint",
                  value: c.api,
                  onChange: (event) => controller.setCustomField("api", event.currentTarget.value)
                }, API_PROTOCOLS.map((value) => h("option", { key: value, value }, value))),
                h("span", { id: "dshp-custom-api-hint", className: "dshp-hint" }, T.customProtocolHint)),
              field("dshp-custom-key", T.customKey, { field: "apiKey", value: c.apiKey, hint: T.customKeyHint, toggleKey: true, input: { type: showKey ? "text" : "password", autoComplete: "new-password", placeholder: "sk-…" } }),
              h("label", { htmlFor: "dshp-custom-models", className: "dshp-field dshp-span" },
                h("span", null, T.customModels),
                h("textarea", {
                  id: "dshp-custom-models",
                  ref: modelsRef,
                  className: "dshp-input",
                  rows: 3,
                  spellCheck: false,
                  disabled: c.busy,
                  "aria-invalid": modelsInvalid ? "true" : "false",
                  "aria-describedby": modelsInvalid && c.error ? "dshp-custom-models-hint " + customErrId : "dshp-custom-models-hint",
                  value: c.models,
                  onChange: (event) => controller.setCustomField("models", event.currentTarget.value)
                }),
                h("span", { id: "dshp-custom-models-hint", className: "dshp-hint" }, T.customModelsHint))
            )
          ),
          c.error ? h("p", { id: customErrId, className: "dshp-error", role: "alert" }, c.error) : null,
          h("div", { className: "dshp-formfoot" },
            h("button", { type: "submit", className: "dshp-btn dshp-btn-primary", disabled: c.busy }, c.busy ? T.customCreating : T.customCreate),
            h("button", { type: "button", className: "dshp-btn dshp-btn-ghost", disabled: c.busy, onClick: () => controller.back() }, T.cancel)),
          h("p", { className: "dshp-hint" }, T.customWhere)
        )
      );
    }

    function AdditionalAccountStep({ form, controller }) {
      const keyRef = React.useRef(null);
      const submit = (event) => {
        event.preventDefault();
        const input = keyRef.current;
        if (form.busy || !input) return;
        const key = input.value.trim();
        if (!key) {
          input.value = "";
          input.reportValidity();
          return;
        }
        input.value = "";
        void controller.createAdditional(key);
      };
      return h("form", { className: "dshp-formpage dshp-form", method: "post", onSubmit: submit, "aria-labelledby": "dshp-add-account-provider" },
        h("div", { className: "dshp-provider-head" },
          h(Avatar, { provider: form.provider, size: 32 }),
          h("div", { className: "dshp-provider-title", id: "dshp-add-account-provider" }, providerName(form.provider))),
        h("p", { className: "dshp-lede", id: "dshp-add-account-help" }, T.addAccountHelp),
        h("div", { className: "dshp-field" },
          h("label", { htmlFor: "dshp-add-account-key" }, T.customKey),
          h("input", {
            id: "dshp-add-account-key", name: "apiKey", className: "dshp-input", ref: keyRef,
            type: "password", autoComplete: "new-password", spellCheck: false, required: true,
            disabled: form.busy, "data-initial-focus": "", "aria-describedby": "dshp-add-account-help"
          })),
        form.error ? h("p", { className: "dshp-error", role: "alert" }, form.error) : null,
        form.busy ? h("p", { className: "dshp-muted", role: "status" }, T.customCreating) : null,
        h("div", { className: "dshp-formfoot" },
          h("button", { type: "submit", className: "dshp-btn dshp-btn-primary", disabled: form.busy }, T.addAccountSubmit),
          h("button", { type: "button", className: "dshp-btn dshp-btn-ghost", onClick: controller.back }, form.busy ? T.back : T.cancel)));
    }

    function AccountCard({ account, state, controller, onConnect, onClose }) {
      const [reveal, setReveal] = React.useState(false);
      const actions = Array.isArray(account.actions) ? account.actions : [];
      const card = state.cards["a:" + account.id] || {};
      const test = state.tests[account.id];
      const confirming = state.confirm && state.confirm.kind === "account" && state.confirm.id === account.id;
      const hasEmail = account.identity && typeof account.identity.email === "string" && account.identity.email;
      const identity = identityLine(account.identity, reveal);
      const providerId = providerIdFor(account.id);
      const isChatgpt = account.id === CHATGPT_ID;
      const codexLive = isChatgpt && state.codex && state.codex.status === "ready";
      const stateLabel = accountStateLabel(account);
      const dotState = account.state === "unknown" && (account.reason === "no_method" || account.reason === "no_store") ? "warn" : account.state;
      // El punto solo marca lo que pide atención; cuando está conectado, la pastilla ya lo dice.
      const showDot = account.kind !== "info" && dotState !== "connected";
      const codex = state.codex || {};
      const codexFlowPresent = isChatgpt && state.flowTransport === "codex" && Boolean(state.flow);
      // Plegada por defecto: la fila conserva nombre, estado, identidad, errores y acción primaria.
      // Un error, una confirmación o una operación en curso fuerzan la apertura para no esconder avisos ni el flujo.
      const forceOpen = Boolean(account.error || confirming || card.busy || (card.text && !card.ok) ||
        (test && (test.busy || !test.ok)) ||
        (isChatgpt && (codex.error || codex.notice || codex.confirmId || codex.busy || codexFlowPresent)));
      const open = forceOpen || card.open === true;
      const canConnect = account.kind !== "info" && Boolean(actions.length) &&
        (actions.includes("login") || actions.includes("login-device")) && account.state !== "connected";
      const toggleAccount = () => {
        if (controller && typeof controller.toggleAccountCard === "function") controller.toggleAccountCard(account.id, !open);
      };
      return h("div", { className: "dshp-card", "data-account": account.id },
        h("div", { className: "dshp-card-head" },
          account.kind === "info" ? null : h(Avatar, { provider: { id: providerId || account.id }, size: 20 }),
          showDot ? h("span", { className: "dshp-dot", "data-state": dotState, "aria-hidden": "true" }) : null,
          nameText(account.label || account.id, true),
          account.kind === "info" || !stateLabel ? null : h("span", { className: "dshp-state", "data-state": account.state, "data-reason": account.reason || undefined }, stateLabel),
          canConnect
            ? h("button", { type: "button", className: "dshp-btn dshp-btn-accent", onClick: () => onConnect(providerId) }, account.state === "error" ? T.reconnect : T.connect)
            : null,
          h("button", { type: "button", className: "dshp-btn dshp-account-toggle", "data-account-toggle": account.id, disabled: forceOpen, "aria-expanded": open ? "true" : "false", "aria-label": (open ? T.hideAccount : T.manageAccount) + ": " + (account.label || account.id), onClick: toggleAccount }, open ? T.hideAccount : T.manageAccount)
        ),
        identity
          ? (hasEmail
            ? h("button", { type: "button", className: "dshp-identity", "aria-pressed": reveal ? "true" : "false", title: reveal ? T.hideEmail : T.showEmail, onClick: () => setReveal(!reveal) }, identity)
            : h("div", { className: "dshp-identity" }, identity))
          : null,
        account.error ? h("p", { className: "dshp-error" }, account.error) : null,
        test ? h("p", { className: test.busy ? "dshp-muted" : test.ok ? "dshp-ok" : "dshp-error", role: "status" }, test.busy ? [h(Spinner, { key: "s" }), T.testing] : test.text) : null,
        card.text ? h("p", { className: card.ok ? "dshp-ok" : "dshp-error", role: "status" }, card.text) : null,
        confirming
          ? h(ConfirmBox, { text: T.confirmAccountLogout, onCancel: controller.cancelDisconnect, onConfirm: () => void controller.confirmDisconnect() })
          : null,
        open ? h("div", { className: "dshp-account-body", "data-account-body": account.id },
          account.unlocks ? h("p", { className: "dshp-card-line" }, account.unlocks) : null,
          NATIVE_IDS.includes(account.id) ? h("details", { className: "dshp-more" },
            h("summary", null, T.runtimeNoteLabel),
            h("p", null, T.runtimeNote),
            h("div", { className: "dshp-row-actions" },
              h("button", { type: "button", className: "dshp-btn", onClick: () => {
                if (typeof onClose === "function") onClose();
                if (typeof controller.openSubagents === "function") controller.openSubagents();
                else if (controller.requestClose()) window.dispatchEvent(new CustomEvent("dsh:open-subagents"));
              } }, "Elegir subagentes permitidos"))) : null,
          account.note && !codexLive ? h("p", { className: "dshp-muted" }, account.note) : null,
          isChatgpt ? h(CodexAccounts, { state, controller }) : null,
          actions.includes("open-settings") && !isChatgpt ? h("p", { className: "dshp-muted" }, T.managedBySettings) : null,
          !confirming && account.kind !== "info" && (actions.includes("test") || actions.includes("logout"))
            ? h("div", { className: "dshp-row-actions" },
              actions.includes("test")
                ? h("button", { type: "button", className: "dshp-btn", disabled: Boolean(test && test.busy), onClick: () => void controller.runTest(account.id) }, test && test.busy ? T.testing : T.test)
                : null,
              actions.includes("logout")
                ? h("button", { type: "button", className: "dshp-btn dshp-btn-ghost", disabled: card.busy === "disconnect", onClick: () => controller.askDisconnect("account", account.id) }, card.busy === "disconnect" ? T.disconnecting : T.disconnect)
                : null)
            : null) : null
      );
    }

    /** Elegir qué modelos de un proveedor aparecen en el selector (lista `hidden` del picker). */
    /** Filtra por id o nombre; lo comparten el componente y las acciones en bloque. */
    function filterModels(list, query) {
      const needle = String(query || "").trim().toLowerCase();
      const all = Array.isArray(list) ? list : [];
      if (!needle) return all;
      return all.filter((x) => x && (String(x.id || "").toLowerCase().includes(needle)
        || String(x.name || "").toLowerCase().includes(needle)));
    }

    function ModelChooser({ provider, card, controller }) {
      const m = card.models || {};
      const sep = String.fromCharCode(0);
      const query = String(m.query || "");
      const rows = filterModels(m.list, query);
      const hiddenSet = new Set(Array.isArray(m.hidden) ? m.hidden : []);
      const limit = Number.isFinite(m.limit) ? m.limit : 200;
      const shown = rows.slice(0, limit);
      const visibles = rows.filter((x) => !hiddenSet.has(provider.id + sep + x.id)).length;
      const saving = Boolean(m.saving);
      const loaded = Array.isArray(m.list);
      const empty = !m.loading && !m.error && loaded && m.list.length === 0;
      const quiet = Boolean(m.error) || Boolean(m.loading);
      let body;
      if (m.error) {
        body = h("div", { className: "dshp-models-state" },
          h("p", { className: "dshp-error" }, m.error),
          h("button", { type: "button", className: "dshp-btn", onClick: () => void controller.openModels(provider.id) }, T.retry));
      } else if (m.loading) {
        body = h("div", { className: "dshp-models-state", role: "status" },
          h(Spinner, null),
          h("p", { className: "dshp-muted" }, T.loadingModels));
      } else if (empty) {
        body = h("div", { className: "dshp-models-state" },
          h("p", { className: "dshp-muted" }, T.noModelsYet));
      } else if (rows.length === 0) {
        body = h("div", { className: "dshp-models-state" },
          h("p", { className: "dshp-muted" }, T.noModelsMatch(query)),
          h("button", { type: "button", className: "dshp-btn", onClick: () => controller.setModelsQuery(provider.id, "") }, T.clearSearch));
      } else {
        body = [
          h("ul", { className: "dshp-models-list" }, shown.map((x) => {
            const key = provider.id + sep + x.id;
            return h("li", { key: x.id },
              h("label", { className: "dshp-models-row" },
                h("input", {
                  type: "checkbox",
                  checked: !hiddenSet.has(key),
                  disabled: saving,
                  onChange: () => void controller.toggleModel(provider.id, x.id),
                }),
                h("span", { className: "dshp-models-text" },
                  h("span", { className: "dshp-models-name" }, x.name || x.id),
                  x.name ? h("span", { className: "dshp-muted dshp-models-id" }, x.id) : null)));
          })),
          rows.length > shown.length
            ? h("button", {
              type: "button",
              className: "dshp-btn dshp-btn-ghost",
              onClick: () => controller.setModelsLimit(provider.id, limit + 200),
            }, T.moreModels(rows.length - shown.length))
            : null,
        ];
      }
      return h("section", { className: "dshp-models", "aria-label": T.chooseModels },
        h("p", { className: "dshp-muted" }, T.chooseModelsHelp),
        quiet ? null : h("div", { className: "dshp-models-bar" },
          h("input", {
            className: "dshp-input",
            type: "search",
            value: query,
            placeholder: T.searchModels,
            "aria-label": T.searchModels,
            onChange: (e) => controller.setModelsQuery(provider.id, e.target.value),
          }),
          h("p", { className: "dshp-muted dshp-models-count", "aria-live": "polite" }, T.visibleCount(visibles, rows.length))),
        quiet || empty || rows.length === 0 ? null : h("div", { className: "dshp-row-actions" },
          h("button", { type: "button", className: "dshp-btn dshp-btn-ghost", disabled: saving, onClick: () => void controller.setAllVisible(provider.id, true) }, T.showAll),
          h("button", { type: "button", className: "dshp-btn dshp-btn-ghost", disabled: saving, onClick: () => void controller.setAllVisible(provider.id, false) }, T.hideAll)),
        body,
        h("div", { className: "dshp-models-add" },
          h("label", { htmlFor: "dshp-add-" + provider.id }, T.addModelLabel),
          h("div", { className: "dshp-row-actions" },
            h("input", {
              id: "dshp-add-" + provider.id,
              className: "dshp-input",
              type: "text",
              value: card.draft || "",
              placeholder: T.addModelPlaceholder,
              spellCheck: false,
              autoComplete: "off",
              onChange: (e) => controller.setModelDraft(provider.id, e.target.value),
              onKeyDown: (e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void controller.addModel(provider.id);
                }
              },
            }),
            h("button", {
              type: "button",
              className: "dshp-btn",
              disabled: Boolean(card.busy) || !String(card.draft || "").trim(),
              onClick: () => void controller.addModel(provider.id),
            }, T.addModel)),
          card.draftError ? h("p", { className: "dshp-error", role: "status" }, card.draftError) : null)
      );
    }

    function ProviderCard({ provider, state, controller, onClose }) {
      const card = state.cards["p:" + provider.id] || {};
      const confirmingDisconnect = state.confirm && state.confirm.kind === "provider" && state.confirm.id === provider.id;
      const confirmingDelete = state.confirm && state.confirm.kind === "delete-provider" && state.confirm.id === provider.id;
      const confirming = confirmingDisconnect || confirmingDelete;
      const count = typeof provider.modelCount === "number" ? provider.modelCount : null;
      return h("div", { className: "dshp-card", "data-provider": provider.id },
        h("div", { className: "dshp-card-head" },
          h(Avatar, { provider }),
          nameText(providerName(provider), true),
          KIND_LABELS[provider.kind] ? h("span", { className: "dshp-tag" }, KIND_LABELS[provider.kind]) : null,
          count !== null ? h("span", { className: "dshp-meta" }, T.models(count)) : null,
          provider.connected ? h("span", { className: "dshp-state", "data-state": "connected" }, T.connected) : null
        ),
        provider.unlocks ? h("p", { className: "dshp-card-line" }, provider.unlocks) : null,
        card.text ? h("p", { className: card.ok ? "dshp-ok" : "dshp-error", role: "status" }, card.text) : null,
        confirming
          ? h(ConfirmBox, {
            text: confirmingDelete ? T.deleteQuestion(providerName(provider)) : T.confirmProviderDisconnect(providerName(provider)),
            confirmLabel: confirmingDelete ? T.deleteYes : undefined,
            cancelLabel: confirmingDelete ? T.deleteNo : undefined,
            onCancel: controller.cancelDisconnect,
            onConfirm: () => void controller.confirmDisconnect()
          })
          : h("div", { className: "dshp-row-actions" },
            provider.connected && count > 0
              ? h("button", { type: "button", className: "dshp-btn", onClick: () => {
                if (controller.openModelPicker({ provider: provider.id })) onClose?.();
              } }, T.pickChatModel)
              : null,
            provider.canAddAccount === true ? h("button", { type: "button", className: "dshp-btn", "aria-label": T.addAccount + ": " + providerName(provider), onClick: () => {
              onClose?.();
              controller.openAdditional(provider.id);
            } }, T.addAccount) : null,
            provider.connected ? h("button", { type: "button", className: "dshp-btn", "data-dsh-new-models": provider.id, onClick: () => void controller.openNews({ provider: provider.id }) }, T.newsOpen) : null,
            h("button", {
              type: "button",
              className: "dshp-btn",
              "aria-expanded": card.models && card.models.open ? "true" : "false",
              onClick: () => (card.models && card.models.open ? controller.closeModels(provider.id) : void controller.openModels(provider.id)),
            }, card.models && card.models.open ? T.hideModels : T.chooseModels),
            provider.connected && provider.credential !== "native" && provider.credential !== "none"
              ? h("button", { type: "button", className: "dshp-btn dshp-btn-ghost", disabled: Boolean(card.busy), onClick: () => controller.askDisconnect("provider", provider.id) }, card.busy === "disconnect" ? T.disconnecting : T.disconnect)
              : null,
            provider.deletable === true
              ? h("button", { type: "button", className: "dshp-btn dshp-btn-ghost", "data-delete-provider": provider.id, disabled: Boolean(card.busy), onClick: () => controller.askDisconnect("delete-provider", provider.id) }, card.busy === "delete" ? "Eliminando…" : T.customDelete)
              : null
          ),
        card.models && card.models.open ? h(ModelChooser, { provider, card, controller }) : null
      );
    }

    /** Proveedores gestionados como cuentas (no se repiten en "Proveedores conectados"). */
    function manageLists(state) {
      const accounts = state.accounts.list.filter((a) => a && typeof a.id === "string");
      const accountProviderIds = new Set(accounts.map((a) => providerIdFor(a.id)));
      const listed = sortProviders(state.catalog.providers.filter((p) => p && p.kind !== "native" && !accountProviderIds.has(p.id)
        // Elegir qué modelos se ven sale de la configuración de la ruta, no de la cuenta: un proveedor
        // sin conectar con modelos declarados también se puede curar.
        && (p.connected || (typeof p.modelCount === "number" && p.modelCount > 0))));
      const all = listed.popular.concat(listed.all);
      const accountRank = (a) => {
        if (a.kind === "info") return 3;
        if (a.state === "connected" || a.connected) return 0;
        if (a.state === "error") return 1;
        return 2;
      };
      return {
        accounts: accounts.toSorted((a, b) => accountRank(a) - accountRank(b)),
        // Los conectados primero; el resto va plegado para no convertir la vista en un muro de tarjetas.
        providers: all.filter((p) => p.connected),
        others: all.filter((p) => !p.connected)
      };
    }

    /**
     * «Modelos de OpenCode y Cline»: catálogo informativo de una fuente externa comparado con el
     * catálogo del perfil. No conecta nada, no inicia sesión y no elige modelo por su cuenta.
     */
    function SourceCatalog({ controller, onClose }) {
      const state = useStore(controller.store);
      const sources = state.sources || initialSources();
      const option = sourceOptionFor(sources.option) || SOURCE_OPTIONS[0];
      const report = sources.report;
      const loading = sources.status === "loading";
      const filtered = report ? filterSourceModels(report.models, sources.query) : [];
      const page = pageSourceModels(filtered, sources.page, SOURCE_PAGE_SIZE);
      const matched = report ? report.models.filter((model) => model.state === "matched").length : 0;
      const observed = report ? formatObservedAt(report.observedAt) : null;
      const rows = page.items.map((model) => {
        const provider = model.directProvider
          ? state.catalog.providers.find((p) => p && p.id === model.directProvider)
          : undefined;
        const action = sourceModelAction(model, provider, state.catalog.status);
        return h("article", {
          key: model.id,
          className: "dshp-card dshp-source-row",
          "data-source-model": model.id,
          "data-source-state": model.state
        },
          h("div", { className: "dshp-card-head" },
            nameText(model.name || model.id, true),
            h("span", { className: "dshp-tag" }, sourceModelStateLabel(model))
          ),
          h("span", { className: "dshp-source-id" }, [model.id,
            model.sourceProvider ? " · proveedor en la fuente: " + model.sourceProvider : "",
            action.kind === "none" ? "" : " · " + model.directProvider + "/" + model.directModel].join("")),
          model.note ? h("p", { className: "dshp-muted" }, model.note) : null,
          action.kind === "connect"
            ? h("div", { className: "dshp-row-actions" },
              h("button", { type: "button", className: "dshp-btn", onClick: () => { if (typeof onClose === "function") onClose(); controller.connectSourceModel(model); } }, T.sourceConnect))
            : null,
          action.kind === "pick"
            ? h("div", { className: "dshp-row-actions" },
              h("button", { type: "button", className: "dshp-btn", onClick: () => { if (controller.pickSourceModel(model)) onClose?.(); } }, T.sourcePick))
            : null,
          action.kind === "none" ? h("p", { className: "dshp-muted" }, sourceModelNote(action)) : null
        );
      });
      return h("div", { "data-dsh-sources": "" },
        h("div", { className: "dshp-section" }, T.sourceModels),
        h("p", { className: "dshp-muted" }, T.sourceHint),
        h("div", { className: "dshp-sources", role: "group", "aria-label": T.sourceLabel },
          SOURCE_OPTIONS.map((item) => h("button", {
            key: item.key,
            type: "button",
            className: "dshp-btn",
            "data-source-option": item.key,
            "aria-pressed": sources.option === item.key ? "true" : "false",
            onClick: () => controller.setSourceOption(item.key)
          }, item.label))
        ),
        option.source === "opencode" ? h("p", { className: "dshp-muted" }, T.sourceWarnOpencode) : null,
        h("div", { className: "dshp-row-actions", style: { marginTop: 8 } },
          h("button", {
            type: "button",
            className: "dshp-btn",
            "data-source-consult": "",
            onClick: () => {
              if (loading) controller.cancelSourceModels();
              else void controller.loadSourceModels();
            }
          }, loading ? T.sourceCancel : report ? T.sourceAgain : T.sourceConsult)
        ),
        loading ? h("p", { className: "dshp-muted", role: "status" }, h(Spinner), " " + T.sourceConsulting) : null,
        sources.error ? h("p", { className: sources.blocked ? "dshp-warn-text" : "dshp-error", role: "alert", "data-source-blocked": sources.blocked ? "" : undefined },
          sources.blocked ? h("span", { className: "dshp-state", "data-state": "warn" }, T.blockedBadge) : null,
          sources.blocked ? " " : null,
          sources.error) : null,
        !report && !loading && !sources.error ? h("p", { className: "dshp-muted" }, T.sourceIdle) : null,
        report
          ? h("div", { className: "dshp-source-report" },
            h("p", { className: "dshp-meta" }, option.label
              + (report.connection ? " · conexión " + report.connection : "")
              + (observed ? " · " + T.sourceObserved(observed) : "")),
            report.note ? h("p", { className: "dshp-muted" }, report.note) : null,
            h("p", { className: "dshp-meta" }, T.sourceSummary(report.models.length, matched)),
            h("p", { className: "dshp-muted" }, T.sourceCaveat),
            report.truncated ? h("p", { className: "dshp-muted" }, T.sourceTruncated(SOURCE_MODEL_LIMIT)) : null,
            report.models.length > 0
              ? h("input", {
                className: "dshp-input dshp-search",
                type: "search",
                value: sources.query,
                placeholder: T.sourceSearch,
                "aria-label": T.sourceSearch,
                onChange: (event) => controller.setSourceQuery(event && event.target ? event.target.value : "")
              })
              : null,
            report.models.length === 0 ? h("p", { className: "dshp-muted" }, T.sourceEmpty(option.label)) : null,
            report.models.length > 0 && filtered.length === 0
              ? h("div", { className: "dshp-row-actions", role: "status" },
                  h("p", { className: "dshp-muted" }, T.sourceNoMatch(sources.query)),
                  h("button", { type: "button", className: "dshp-btn", onClick: () => controller.setSourceQuery("") }, T.clearSearch))
              : null,
            matched > 0 ? h("p", { className: "dshp-muted" }, T.sourcePickHint) : null
          )
          : null,
        rows,
        page.pages > 1
          ? h("div", { className: "dshp-source-pager" },
            h("button", {
              type: "button",
              className: "dshp-btn",
              disabled: page.page === 0,
              onClick: () => controller.setSourcePage(page.page - 1)
            }, "Anteriores"),
            h("span", { className: "dshp-meta", role: "status" }, T.sourceRange(page)),
            h("button", {
              type: "button",
              className: "dshp-btn",
              disabled: page.page >= page.pages - 1,
              onClick: () => controller.setSourcePage(page.page + 1)
            }, "Siguientes")
          )
          : null
      );
    }

    /** Agentes cuyo inicio de sesión se guía desde el panel y su nombre visible. */
    const EXTERNAL_CONNECT_LABELS = Object.freeze({ devin: "Devin", kiro: "Kiro" });

    /** Inicio de sesión de un agente externo (Devin o Kiro) dentro del apartado de Proveedores. */
    function ExternalAgentFlow({ state, controller }) {
      const codeRef = React.useRef(null);
      if (state.flowTransport !== "external" || !state.flow) return null;
      const agentId = EXTERNAL_CONNECT_LABELS[state.flow.id] ? state.flow.id : "devin";
      const agentLabel = EXTERNAL_CONNECT_LABELS[agentId];
      const vm = flowViewModel(state.flow, state.now);
      const cardProps = { className: "dshp-card", "data-external-connect-flow": agentId };
      const cancelBtn = vm.canCancel
        ? h("button", { key: "cancel", type: "button", className: "dshp-btn dshp-btn-ghost", onClick: () => void controller.cancelFlow(true) }, T.cancel)
        : null;
      const link = vm.link ? h(ExternalLink, { key: "link", href: vm.link }, vm.linkLabel) : null;
      const closeBtn = h("button", { type: "button", className: "dshp-btn", onClick: () => void controller.cancelFlow(false) }, T.close);
      if (vm.kind === "input") {
        const submit = (event) => {
          if (event && typeof event.preventDefault === "function") event.preventDefault();
          if (state.flowBusy) return;
          const input = codeRef.current;
          const raw = input ? input.value : "";
          if (validateExternalLoginCode(raw).ok && input) input.value = "";
          void controller.submitCode(raw);
        };
        return h("div", cardProps,
          h("div", { className: "dshp-card-head" },
            nameText(T.externalConnectFlowTitle(agentLabel), true),
            h("span", { className: "dshp-state", "data-state": "warn" }, "Requiere tu sesión")),
          h("ol", { className: "dshp-steps" }, vm.steps.map((step) => h("li", { key: step }, step))),
          link ? h("p", null, link) : null,
          h("form", { className: "dshp-form", onSubmit: submit, autoComplete: "off" },
            h("label", { htmlFor: "dshp-" + agentId + "-code" }, T.externalConnectCodeLabel(agentLabel)),
            h("input", {
              id: "dshp-" + agentId + "-code",
              ref: codeRef,
              className: "dshp-input",
              type: "text",
              autoComplete: "off",
              spellCheck: false,
              autoCapitalize: "off",
              disabled: state.flowBusy,
              "data-initial-focus": "",
              "aria-invalid": state.flowError ? "true" : undefined
            }),
            state.flowError ? h("p", { className: "dshp-error", role: "alert" }, state.flowError) : null,
            h("div", { className: "dshp-row-actions" },
              h("button", { type: "submit", className: "dshp-btn dshp-btn-primary", disabled: state.flowBusy }, state.flowBusy ? [h(Spinner, { key: "s" }), "Verificando…"] : T.confirm),
              cancelBtn
            )
          )
        );
      }
      if (vm.kind === "device") {
        return h("div", cardProps,
          h("div", { className: "dshp-card-head" },
            nameText(T.externalConnectFlowTitle(agentLabel), true),
            h("span", { className: "dshp-state", "data-state": "warn" }, "Confirma el código")),
          h("p", null, vm.text),
          h(DeviceCode, { code: vm.deviceCode }),
          link ? h("p", null, link) : null,
          h("p", { className: "dshp-muted" }, T.externalConnectDeviceDone),
          h("div", { className: "dshp-row-actions" }, cancelBtn)
        );
      }
      if (vm.kind === "success") {
        return h("div", Object.assign({}, cardProps, { role: "status" }),
          h("p", { className: "dshp-success" }, "✓ " + vm.text),
          h("p", { className: "dshp-muted" }, T.externalConnectedOk(agentLabel)),
          h("div", { className: "dshp-row-actions" }, closeBtn)
        );
      }
      if (vm.kind === "failed" || vm.kind === "cancelled") {
        return h("div", cardProps,
          h("p", { className: vm.kind === "failed" ? "dshp-error" : "dshp-muted", role: vm.kind === "failed" ? "alert" : "status" }, vm.text),
          h("div", { className: "dshp-row-actions" },
            h("button", { type: "button", className: "dshp-btn dshp-btn-primary", onClick: () => void controller.startExternalConnect(agentId) }, T.retry),
            closeBtn
          )
        );
      }
      return h("div", cardProps,
        h("p", { role: "status" }, h(Spinner), vm.text),
        h("div", { className: "dshp-row-actions" }, cancelBtn)
      );
    }

    function ManageView({ controller, embedded, onConnect, onOpenConnect, onClose }) {
      const state = useStore(controller.store);
      React.useEffect(() => controller.retain(), []);
      // Al abrir «Gestionar» se comprueba el estado real de los CLIs: el catálogo en memoria puede ser
      // anterior a que la persona iniciara sesión en una terminal (o desde otra ventana).
      React.useEffect(() => { void controller.refreshExternalAgents(); }, []);
      if (state.unavailable) {
        return h("div", { "data-dsh-providers": "", className: embedded ? "dshp-embedded" : undefined },
          embedded ? h("h2", null, T.manageTitle) : null,
          h(UnavailableView, { controller }));
      }
      const lists = manageLists(state);
      // Con decenas de proveedores, el filtro evita recorrer todas las tarjetas.
      const filterText = String(state.manageQuery || "").trim().toLowerCase();
      const matchesFilter = (p) => !filterText || (providerName(p) + " " + p.id).toLowerCase().includes(filterText);
      const shownProviders = lists.providers.filter(matchesFilter);
      const shownOthers = lists.others.filter(matchesFilter);
      const showProviderFilter = lists.providers.length + lists.others.length > 8;
      // Solo `ready` resolvió la respuesta: en idle/loading/refreshing un hueco no es un vacío,
      // y mientras no hay datos se etiqueta la carga en vez de afirmar que no hay nada.
      const accountsLoading = state.accounts.status !== "ready" && state.accounts.status !== "error" && lists.accounts.length === 0;
      const catalogLoading = state.catalog.status !== "ready" && state.catalog.status !== "error" && lists.providers.length === 0 && lists.others.length === 0;
      const externalAgents = state.externalAgents;
      const externalFlowActive = Boolean(state.flow && state.flowTransport === "external" && !isTerminalPhase(state.flow.phase));
      const externalAgentsLoading = externalAgents.status === "idle" || externalAgents.status === "loading" || externalAgents.status === "refreshing";
      const connectableEntries = externalAgents.entries.filter((entry) => entry && EXTERNAL_CONNECT_LABELS[entry.id]);
      const connectableInstalled = connectableEntries.filter((entry) => entry.installed === true);
      const externalAgentCards = externalAgents.entries.map((entry) => h("article", { key: entry.id, className: "dshp-card", "data-external-agent": entry.id },
        h("div", { className: "dshp-card-head" },
          nameText(entry.label, true),
          h("span", { className: "dshp-state", "data-state": externalAgentTone(entry) }, externalAgentStateLabel(entry))),
        entry.note ? h("p", { className: "dshp-card-line" }, entry.note) : null,
        entry.models.length
          ? h("p", { className: "dshp-card-line" }, "Modelos: " + entry.models.map((model) => (model.name || model.id) + (entry.currentModel === model.id ? " (actual)" : "")).join(", "))
          : h("p", { className: "dshp-card-line" }, T.noModelsListed),
        entry.docsUrl ? h("p", { className: "dshp-link-row" }, h("a", { className: "dshp-link", href: entry.docsUrl, target: "_blank", rel: "noopener noreferrer" }, "Documentación oficial")) : null
      ));
      const agentsEmpty = externalAgents.status === "ready" && externalAgentCards.length === 0
        ? h(EmptyState, { title: T.emptyAgentsTitle, body: T.emptyAgentsBody },
            h("div", { className: "dshp-row-actions" },
              h("button", { type: "button", className: "dshp-btn", onClick: () => void controller.refreshExternalAgents() }, T.agentsAgain)))
        : null;
      return h("div", { "data-dsh-providers": embedded ? "" : undefined, className: embedded ? "dshp-embedded" : undefined },
        embedded ? h("h2", null, T.manageTitle) : null,
        h(ProviderSummary, { providers: state.catalog.providers, status: state.catalog.status }),
        h("p", { className: "dshp-lede" }, T.manageSubtitle),
        state.notice ? h("p", { className: "dshp-muted", role: "status" }, state.notice) : null,
        h("div", { className: "dshp-row-actions", style: { marginTop: 4 } },
          h("button", { type: "button", className: "dshp-btn dshp-btn-primary", "data-initial-focus": "", onClick: onOpenConnect }, T.connectProvider),
          h("button", { type: "button", className: "dshp-btn dshp-btn-accent", "data-dsh-new-models": "all", onClick: () => void controller.openNews({}) }, T.newsOpen),
          h("button", { type: "button", className: "dshp-btn", onClick: () => { if (typeof onClose === "function") onClose(); controller.openCustom(); } }, T.customAdd)
        ),
        h("div", { className: "dshp-section" }, T.accounts),
        accountsLoading ? h("p", { className: "dshp-muted", role: "status" }, h(Spinner), "Cargando cuentas…") : null,
        state.accounts.status === "error"
          ? h("div", { className: "dshp-row-actions" },
              h("p", { className: "dshp-error", role: "alert" }, state.accounts.error),
              h("button", { type: "button", className: "dshp-btn", onClick: () => void controller.load() }, T.retry))
          : null,
        lists.accounts.map((account) => h(AccountCard, { key: account.id, account, state, controller, onConnect, onClose })),
        state.accounts.status === "ready" && lists.accounts.length === 0
          ? h(EmptyState, { title: T.emptyAccountsTitle, body: T.emptyAccountsBody },
            h("div", { className: "dshp-row-actions" },
              h("button", { type: "button", className: "dshp-btn", onClick: onOpenConnect }, T.connectProvider)))
          : null,
        h("div", { className: "dshp-section" }, T.connectedProviders),
        showProviderFilter
          ? h("input", {
            className: "dshp-input dshp-search",
            type: "search",
            value: state.manageQuery || "",
            placeholder: T.manageFilter,
            "aria-label": T.manageFilter,
            onChange: (event) => controller.setManageQuery(event && event.target ? event.target.value : "")
          })
          : null,
        showProviderFilter && filterText && shownProviders.length === 0 && shownOthers.length === 0
          ? h("p", { className: "dshp-muted", role: "status" }, T.manageFilterEmpty(state.manageQuery.trim()))
          : null,
        state.catalog.status === "error"
          ? h("div", { className: "dshp-row-actions" },
              h("p", { className: "dshp-error", role: "alert" }, state.catalog.error),
              h("button", { type: "button", className: "dshp-btn", onClick: () => void controller.load() }, T.retry))
          : null,
        catalogLoading ? h("p", { className: "dshp-muted", role: "status" }, h(Spinner), " " + T.loading) : null,
        state.catalog.status === "ready" && lists.providers.length === 0 && lists.others.length === 0
          ? h(EmptyState, { title: T.emptyConnectedTitle, body: T.emptyConnectedBody },
            h("div", { className: "dshp-row-actions" },
              h("button", { type: "button", className: "dshp-btn", onClick: onOpenConnect }, T.connectProvider)))
          : null,
        shownProviders.map((provider) => h(ProviderCard, { key: provider.id, provider, state, controller, onClose })),
        shownOthers.length === 0
          ? null
          : h("details", { className: "dshp-more", open: filterText ? true : undefined },
            h("summary", null, T.otherProviders(shownOthers.length)),
            h("p", null, T.otherProvidersHint),
            h("div", { style: { marginTop: 8 } }, shownOthers.map((provider) => h(ProviderCard, { key: provider.id, provider, state, controller, onClose })))),
        h("div", { className: "dshp-section" }, T.externalAgents),
        h("details", { className: "dshp-more" },
          h("summary", null, T.externalAgentsAbout),
          h("p", null, T.externalAgentsHint)),
        h("div", { className: "dshp-row-actions", style: { marginTop: 8 } },
          h("button", { type: "button", className: "dshp-btn", onClick: () => externalAgents.busy ? controller.cancelExternalAgentsRefresh() : void controller.refreshExternalAgents() }, externalAgents.busy ? T.cancelAgentSearch : T.refreshAgents)
        ),
        externalAgents.status === "error" ? h("p", { className: "dshp-error", role: "alert" }, externalAgents.error || T.externalAgentsUnavailable) : null,
        externalAgents.status === "loading" && externalAgentCards.length === 0 ? h("p", { className: "dshp-muted", role: "status" }, h(Spinner), " Consultando inventario…") : null,
        h("div", { className: "dshp-card", "data-external-connect": "external-agents" },
          h("p", { className: "dshp-section", style: { marginTop: 0 } }, T.externalConnectTitle),
          h("p", { className: "dshp-muted" }, T.externalConnectHint),
          externalAgentsLoading && connectableEntries.length === 0
            ? h("p", { className: "dshp-muted", role: "status" }, h(Spinner), " Consultando agentes…")
            : connectableInstalled.length > 0
              ? h("div", { className: "dshp-row-actions" },
                connectableInstalled.map((entry) => h("button", {
                  key: entry.id,
                  type: "button",
                  className: "dshp-btn dshp-btn-primary",
                  "data-connect-agent": entry.id,
                  disabled: externalAgents.busy || externalFlowActive,
                  onClick: () => void controller.startExternalConnect(entry.id)
                }, entry.state === "ready" ? T.reconnectExternalAgent(entry.label) : T.connectExternalAgent(entry.label))))
              : externalAgents.status === "ready" || externalAgents.status === "error"
                ? h("p", { className: "dshp-muted" }, T.externalConnectNothing)
                : null),
        h(ExternalAgentFlow, { state, controller }),
        externalAgentCards,
        agentsEmpty,
        h(SourceCatalog, { controller, onClose })
      );
    }

    function moveProviderTabFocus(event) {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.isComposing || event.nativeEvent?.isComposing) return;
      const key = event.key;
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(key)) return;
      const tabs = Array.from(event.currentTarget.querySelectorAll('[role="tab"]'));
      const index = tabs.indexOf(event.target);
      if (index < 0) return;
      const rtl = event.currentTarget.ownerDocument.defaultView?.getComputedStyle(event.currentTarget).direction === "rtl";
      const offset = (key === "ArrowRight" ? 1 : -1) * (rtl ? -1 : 1);
      const next = key === "Home" ? 0 : key === "End" ? tabs.length - 1 : (index + offset + tabs.length) % tabs.length;
      event.preventDefault();
      tabs[next].focus();
    }

    /** Trampa de foco + Esc para el modal. */
    function createModalKeyHandler(controller, getPanel) {
      return function onKeyDown(event) {
        if (!event || (event.nativeEvent && event.nativeEvent.isComposing) || event.isComposing) return;
        // Con «Modelos nuevos» encima, Esc y Tab son de ese diálogo nativo.
        if (controller.get().news) return;
        if (event.key === "Escape") {
          if (typeof event.preventDefault === "function") event.preventDefault();
          if (typeof event.stopPropagation === "function") event.stopPropagation();
          const s = controller.get();
          if (s.codex && s.codex.confirmId) controller.codexCancelRemove();
          else if (s.confirm) controller.cancelDisconnect();
          else if (s.confirmClose) controller.dismissClose();
          else controller.requestClose();
          return;
        }
        if (event.key !== "Tab") return;
        const panel = getPanel();
        if (!panel || typeof panel.querySelectorAll !== "function") return;
        const items = Array.from(panel.querySelectorAll(FOCUSABLE)).filter((el) => (!el.closest || !el.closest("[hidden]")) && isFocusable(el));
        if (items.length === 0) {
          event.preventDefault();
          return;
        }
        const first = items[0];
        const last = items[items.length - 1];
        const current = typeof document !== "undefined" ? document.activeElement : null;
        const inside = current && typeof panel.contains === "function" && panel.contains(current);
        if (event.shiftKey && (current === first || !inside)) {
          event.preventDefault();
          focusEl(last);
        } else if (!event.shiftKey && (current === last || !inside)) {
          event.preventDefault();
          focusEl(first);
        }
      };
    }

    function NewModelsRow({ row, news, controller }) {
      const { model, key } = row;
      const added = Boolean(news.added[key]);
      const recent = model.created && news.now - model.created < NEWS_RECENT_MS;
      const tags = [
        added ? h("span", { key: "added", className: "dshp-state", "data-state": "connected" }, T.newsAddedBadge) : null,
        recent ? h("span", { key: "recent", className: "dshp-tag dshp-news-recent" }, T.newsRecentBadge) : null,
        news.scope === "all" && news.sort !== "provider" ? h("span", { key: "provider", className: "dshp-tag" }, row.providerName) : null,
        model.free ? h("span", { key: "free", className: "dshp-tag" }, T.newsFree) : null,
        model.vision ? h("span", { key: "vision", className: "dshp-tag" }, T.newsVision) : null,
        model.contextWindow ? h("span", { key: "context", className: "dshp-meta" }, formatWindow(model.contextWindow)) : null,
        model.created ? h("span", { key: "date", className: "dshp-meta" }, formatReleased(model.created)) : null
      ];
      return h("li", { className: "dshp-news-row", "data-news-model": model.id },
        h("label", null,
          h("input", {
            type: "checkbox",
            checked: added || Boolean(news.selected[key]),
            disabled: added || news.adding || Boolean(model.blocked),
            onChange: () => controller.toggleNewsModel(key)
          }),
          h("span", { className: "dshp-news-text" },
            h("span", { className: "dshp-news-name" }, model.name),
            model.name !== model.id ? h("span", { className: "dshp-news-id" }, model.id) : null,
            model.blocked ? h("span", { className: "dshp-news-blocked" }, model.blocked) : null),
          h("span", { className: "dshp-news-tags" }, tags)));
    }
    /**
     * «Modelos nuevos»: un `<dialog>` modal nativo (Esc, foco y capa superior los resuelve el navegador),
     * el mismo desde «Actualizar catálogo», Ajustes → Modelos y Proveedores.
     */
    function NewModelsDialog({ controller }) {
      const state = useStore(controller.store);
      const news = state.news ? Object.assign({ now: state.now }, state.news) : null;
      const open = Boolean(news);
      const dialogRef = React.useRef(null);
      const searchRef = React.useRef(null);
      React.useEffect(() => {
        const dialog = dialogRef.current;
        if (!open || !dialog) return undefined;
        if (!dialog.open && typeof dialog.showModal === "function") dialog.showModal();
        focusEl(searchRef.current);
        return () => { if (dialog.open && typeof dialog.close === "function") dialog.close(); };
      }, [open]);
      if (!news) return null;
      const providers = newsProviders(news);
      const queried = providers.filter((t) => t.status === "ready");
      const done = queried.filter((t) => news.results[t.id] && news.results[t.id].status !== "loading").length;
      const loadingTargets = news.targets.status === "loading";
      const loading = loadingTargets || done < queried.length;
      const { rows, other } = newsRows(news);
      const issues = loadingTargets ? [] : providers.flatMap((t) => {
        if (t.status === "needs_key") return [{ id: t.id, name: t.name, reason: T.newsNeedsKey, connect: true }];
        if (t.status === "unsupported") return [{ id: t.id, name: t.name, reason: t.reason || T.newsUnsupported }];
        const result = news.results[t.id];
        return result && result.status === "error" ? [{ id: t.id, name: t.name, reason: result.error }] : [];
      });
      const truncated = queried.filter((t) => news.results[t.id] && news.results[t.id].truncated);
      const selectedCount = Object.keys(news.selected).length;
      const selectable = rows.filter((row) => newsSelectable(news, row) && !news.selected[row.key]).length;
      const scopes = news.targets.list.slice();
      if (news.scope !== "all" && !scopes.some((t) => t.id === news.scope)) scopes.push({ id: news.scope, name: news.scope });
      let status = null;
      if (news.targets.status === "error") status = h("span", { className: "dshp-error" }, news.targets.error);
      else if (loadingTargets) status = [h(Spinner, { key: "s" }), " " + T.newsLoadingTargets];
      else if (loading) status = [h(Spinner, { key: "s" }), " " + T.newsLoading(done, queried.length)];
      else if (rows.length > 0) status = T.newsFound(rows.length, new Set(rows.map((r) => r.provider)).size);
      let empty = null;
      if (!loading && rows.length === 0 && news.targets.status === "ready") {
        if (news.query.trim()) empty = T.newsNoMatch(news.query.trim());
        else if (other > 0 && !news.showOther) empty = T.newsOnlyOther(other);
        else if (queried.length === 0) empty = news.scope === "all" ? T.newsNoQueryable : null;
        else if (queried.some((t) => news.results[t.id] && news.results[t.id].status === "ready")) empty = T.newsNone;
      }
      const shown = rows.slice(0, news.limit);
      const items = [];
      let group = null;
      for (const row of shown) {
        if (news.sort === "provider" && row.provider !== group) {
          group = row.provider;
          items.push(h("li", { key: "group:" + group, className: "dshp-news-group" }, row.providerName));
        }
        items.push(h(NewModelsRow, { key: row.key, row, news, controller }));
      }
      const dialog = h("dialog", {
        ref: dialogRef,
        className: "dshp-news",
        "data-dsh-providers": "",
        "aria-labelledby": "dshp-news-title",
        closedby: "any",
        onClose: (event) => { if (event.target === dialogRef.current) controller.closeNews(); },
        // Esc no llega a los atajos de la app (que detendrían la respuesta en curso).
        onKeyDown: (event) => { if (event.key === "Escape") event.stopPropagation(); }
      },
        h("div", { className: "dshp-news-head" },
          h("div", { className: "dshp-news-heading" },
            h("h2", { id: "dshp-news-title" }, T.newsTitle),
            h("p", { className: "dshp-muted" }, T.newsIntro)),
          h("button", { type: "button", className: "dshp-icon-btn", "aria-label": T.close, title: T.close + " (Esc)", onClick: () => controller.closeNews() }, "✕")),
        h("div", { className: "dshp-news-tools" },
          h("select", { className: "dshp-input", "aria-label": T.newsScope, value: news.scope, disabled: news.adding, onChange: (e) => void controller.setNewsScope(e.target.value) },
            h("option", { value: "all" }, T.newsScopeAll),
            scopes.map((t) => h("option", { key: t.id, value: t.id }, t.name))),
          h("input", { ref: searchRef, className: "dshp-input dshp-news-search", type: "search", value: news.query, placeholder: T.newsSearch, "aria-label": T.newsSearch, onChange: (e) => controller.setNewsQuery(e.target.value) }),
          h("select", { className: "dshp-input", "aria-label": T.newsSort, value: news.sort, onChange: (e) => controller.setNewsSort(e.target.value) },
            h("option", { value: "recent" }, T.newsSortRecent),
            h("option", { value: "name" }, T.newsSortName),
            h("option", { value: "provider" }, T.newsSortProvider))),
        h("div", { className: "dshp-news-status", role: "status", "aria-live": "polite" }, status),
        h("div", { className: "dshp-news-list" },
          issues.length > 0
            ? h("details", { className: "dshp-more dshp-news-issues" },
              h("summary", null, T.newsIssues(issues.length)),
              h("ul", null, issues.map((issue) => h("li", { key: issue.id },
                h("span", null, h("strong", null, issue.name), " · " + issue.reason),
                issue.connect
                  ? h("button", { type: "button", className: "dshp-btn dshp-btn-ghost", onClick: () => { controller.closeNews(); controller.openModal({ tab: "connect", provider: issue.id }); } }, T.connect)
                  : null))))
            : null,
          truncated.map((t) => h("p", { key: t.id, className: "dshp-muted" }, T.newsTruncated(t.name))),
          empty ? h("p", { className: "dshp-news-empty" }, empty) : null,
          items.length > 0 ? h("ul", { className: "dshp-news-rows" }, items) : null,
          rows.length > shown.length
            ? h("button", { type: "button", className: "dshp-btn dshp-btn-ghost dshp-news-more", onClick: () => controller.moreNews() }, T.newsMore(rows.length - shown.length))
            : null),
        news.adding ? h("p", { className: "dshp-news-message dshp-muted", role: "status" }, T.newsSaving) : null,
        news.message ? h("p", { className: "dshp-news-message " + (news.message.ok ? "dshp-ok" : "dshp-error"), role: "status" }, news.message.text) : null,
        h("div", { className: "dshp-news-foot" },
          other > 0 || news.showOther
            ? h("label", { className: "dshp-news-other" },
              h("input", { type: "checkbox", checked: news.showOther, onChange: (e) => controller.setNewsShowOther(e.target.checked) }),
              T.newsOther(other))
            : null,
          h("span", { className: "dshp-news-spacer" }),
          h("button", { type: "button", className: "dshp-btn dshp-btn-ghost", disabled: loading || news.adding, onClick: () => void controller.reloadNews() }, T.newsAgain),
          selectable > 0 ? h("button", { type: "button", className: "dshp-btn dshp-btn-ghost", disabled: news.adding, onClick: () => controller.selectNewsFiltered() }, T.newsSelectAll(selectable)) : null,
          selectedCount > 0 ? h("button", { type: "button", className: "dshp-btn dshp-btn-ghost", disabled: news.adding, onClick: () => controller.clearNewsSelection() }, T.newsClear) : null,
          h("button", { type: "button", className: "dshp-btn dshp-btn-primary", "data-news-add": "", disabled: selectedCount === 0 || news.adding, onClick: () => void controller.addNewsSelected() },
            news.adding ? [h(Spinner, { key: "s" }), " " + T.newsAdding] : news.confirm ? T.newsAddConfirm(selectedCount) : T.newsAdd(selectedCount))));
      return ReactDOM && typeof ReactDOM.createPortal === "function" && typeof document !== "undefined" && document.body
        ? ReactDOM.createPortal(dialog, document.body)
        : dialog;
    }
    function makeNewModels(controller) {
      return function ProvidersNewModels() {
        return h(NewModelsDialog, { controller });
      };
    }
    /** Botón en cada tarjeta de Ajustes → Modelos cuya clave está guardada. */
    function makeProviderCardExtra(controller) {
      return function ProvidersCardExtra(props) {
        const id = props && props.provider && typeof props.provider.provider === "string" ? props.provider.provider : "";
        if (!id || !props.keyConfigured) return null;
        return h("div", { "data-dsh-providers": "", className: "dshp-card-extra" },
          h("button", { type: "button", className: "dshp-btn dshp-btn-ghost", "data-dsh-new-models": id, onClick: () => void controller.openNews({ provider: id }) }, T.newsOpen));
      };
    }
    function makeOverlay(controller) {
      return function ProvidersOverlay() {
        const state = useStore(controller.store);
        const panelRef = React.useRef(null);
        const restoreRef = React.useRef(null);
        const [focusedTab, setFocusedTab] = React.useState(null);
        const tabStop = focusedTab ?? state.tab;
        const open = state.open;
        React.useEffect(() => {
          if (!open) {
            setFocusedTab(null);
            return undefined;
          }
          if (typeof document !== "undefined") restoreRef.current = document.activeElement;
          return () => {
            const el = restoreRef.current;
            restoreRef.current = null;
            if (typeof controller.consumeSkipRestoreFocus === "function" && controller.consumeSkipRestoreFocus()) return;
            restoreProviderFocus(typeof document !== "undefined" ? document : null, el);
          };
        }, [open]);
        const phase = state.flow ? state.flow.phase : null;
        const viewKey = [state.tab, state.step, state.methodId, state.keyResult !== null, state.unavailable, state.confirmClose].join("|");
        const viewKeyRef = React.useRef("");
        /**
         * Escape and the focus trap live on `window`, not on the panel.
         *
         * A React handler on the modal only fires while focus is inside it, which
         * is exactly why the dialog could feel impossible to dismiss: focus can
         * sit on the backdrop, on the body, or be lost to a rerender. Listening
         * on `window` makes Escape work from the search input, the list, an open
         * disclosure, the footer and the backdrop alike.
         *
         * The body scroll lock is applied while open and always released, so a
         * closed dialog never leaves the parent page frozen.
         */
        React.useEffect(() => {
          if (!open) return undefined;
          const onWindowKeyDown = createModalKeyHandler(controller, () => panelRef.current);
          const previousOverflow = typeof document !== "undefined" && document.body ? document.body.style.overflow : undefined;
          if (typeof document !== "undefined" && document.body) document.body.style.overflow = "hidden";
          if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
            window.addEventListener("keydown", onWindowKeyDown, true);
          }
          return () => {
            if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
              window.removeEventListener("keydown", onWindowKeyDown, true);
            }
            if (typeof document !== "undefined" && document.body) document.body.style.overflow = previousOverflow === undefined ? "" : previousOverflow;
          };
        }, [open, controller]);
        React.useEffect(() => {
          if (!open) {
            viewKeyRef.current = "";
            return;
          }
          const panel = panelRef.current;
          if (!panel || typeof panel.querySelector !== "function") return;
          const current = typeof document !== "undefined" ? document.activeElement : null;
          const usable = current && typeof panel.contains === "function" && panel.contains(current) && current.isConnected !== false && !current.disabled;
          const viewChanged = viewKeyRef.current !== viewKey;
          viewKeyRef.current = viewKey;
          if (viewChanged) {
            const scroller = panel.querySelector(".dshp-body");
            if (scroller) scroller.scrollTop = 0;
          }
          // Cambio de vista → foco inicial; cambio de fase → solo si el foco se perdió o hay que pegar un código.
          if (usable && phase !== "waiting_input" && (!viewChanged || (!state.confirmClose && current.id === "dshp-tab-" + state.tab))) return;
          const target = panel.querySelector("[data-initial-focus]") || panel.querySelector(FOCUSABLE);
          if (target && target !== current) focusEl(target);
        }, [open, viewKey, phase]);
        if (!open) return null;
        const onKeyDown = createModalKeyHandler(controller, () => panelRef.current);
        const provider = state.providerId ? state.catalog.providers.find((p) => p && p.id === state.providerId) : undefined;
        let body;
        if (state.unavailable) body = h(UnavailableView, { controller });
        else if (state.tab === "manage") {
          body = h(ManageView, {
            controller,
            embedded: false,
            onConnect: (pid) => controller.selectProvider(pid),
            onOpenConnect: () => controller.setTab("connect")
          });
        } else if (state.step === "method" && provider) body = h(MethodStep, { provider, controller });
        else if (state.step === "custom") body = h(CustomProviderStep, { state, controller });
        else if (state.step === "additional" && state.additional) body = h(AdditionalAccountStep, { form: state.additional, controller });
        else if (state.step === "auth" && provider) body = h(AuthStep, { provider, state, controller });
        else body = h(ListStep, { state, controller });
        const showBack = !state.unavailable && state.tab === "connect" && state.step !== "list";
        const title = state.tab === "manage" ? T.manageTitle : state.step === "custom" ? T.customTitle : state.step === "additional" ? T.addAccount : T.title;
        const overlay = h("div", {
          "data-dsh-providers": "",
          "data-dsh-providers-overlay": "",
          onMouseDown: (event) => {
            if (event.target === event.currentTarget) controller.requestClose();
          }
        },
          h("div", {
            ref: panelRef,
            className: "dshp-modal",
            role: "dialog",
            "aria-modal": "true",
            "aria-labelledby": "dshp-title",
            onKeyDown
          },
            h("div", { className: "dshp-head" },
              showBack ? h("button", { type: "button", className: "dshp-icon-btn", "aria-label": T.back, title: T.back, onClick: () => controller.back() }, h("svg", { width: 16, height: 16, viewBox: "0 0 16 16", fill: "none", "aria-hidden": "true", focusable: "false" }, h("path", { d: "M10 3.5 5.5 8 10 12.5", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round" }))) : null,
              h("h2", { id: "dshp-title", className: "dshp-title", title: typeof title === "string" ? title : undefined }, title),
              h("button", { type: "button", className: "dshp-icon-btn", "aria-label": T.close, title: T.close + " (Esc)", onClick: () => controller.requestClose() }, "✕")
            ),
            h("div", { className: "dshp-tabs", role: "tablist", "aria-label": T.manageTitle, onKeyDown: moveProviderTabFocus, onBlur: (event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) setFocusedTab(null);
            } },
              h("button", { type: "button", role: "tab", id: "dshp-tab-connect", className: "dshp-tab", "aria-controls": "dshp-tabpanel", "aria-selected": state.tab === "connect" ? "true" : "false", tabIndex: tabStop === "connect" ? 0 : -1, onFocus: () => setFocusedTab("connect"), onClick: () => controller.setTab("connect") }, T.tabConnect),
              h("button", { type: "button", role: "tab", id: "dshp-tab-manage", className: "dshp-tab", "aria-controls": "dshp-tabpanel", "aria-selected": state.tab === "manage" ? "true" : "false", tabIndex: tabStop === "manage" ? 0 : -1, onFocus: () => setFocusedTab("manage"), onClick: () => controller.setTab("manage") }, T.tabManage)
            ),
            state.confirmClose
              ? h("div", { className: "dshp-banner", role: "alertdialog", "aria-label": T.closeFlowQuestion },
                h("p", { style: { margin: "0 0 8px" } }, T.closeFlowQuestion),
                h("div", { className: "dshp-row-actions", style: { marginTop: 0 } },
                  h("button", { type: "button", className: "dshp-btn", "data-initial-focus": "", onClick: () => controller.dismissClose() }, T.keepWaiting),
                  h("button", { type: "button", className: "dshp-btn dshp-btn-danger", onClick: () => void controller.cancelAndClose() }, T.cancelAndClose)))
              : null,
            h("div", { className: "dshp-body", role: "tabpanel", id: "dshp-tabpanel", "aria-labelledby": state.tab === "manage" ? "dshp-tab-manage" : "dshp-tab-connect" },
              state.tab === "connect" && state.step !== "list" && state.notice ? h("p", { className: "dshp-error", role: "alert" }, state.notice) : null,
              body),
            state.tab === "connect" && state.step === "list" && !state.unavailable
              ? h("div", { className: "dshp-foot" },
                  T.footerHint,
                  h("span", { style: { marginLeft: 8 } }, "· "),
                  h("kbd", null, "Esc"),
                  " para cerrar")
              : null
          )
        );
        return ReactDOM && typeof ReactDOM.createPortal === "function" && typeof document !== "undefined" && document.body
          ? ReactDOM.createPortal(overlay, document.body)
          : overlay;
      };
    }

    function makeSettingsSection(controller) {
      return function ProvidersSettingsSection(props) {
        const closeSettings = () => {
          if (props && typeof props.close === "function") props.close();
        };
        return h(ManageView, {
          controller,
          embedded: true,
          onClose: closeSettings,
          onConnect: (providerId) => {
            closeSettings();
            controller.openModal({ provider: providerId });
          },
          onOpenConnect: () => {
            closeSettings();
            controller.openModal({ tab: "connect" });
          }
        });
      };
    }

    /** Bloque de cuentas al pie de Ajustes → Modelos: una sola página para modelos y proveedores. */
    function makeModelsFooter(controller) {
      return function ProvidersModelsFooter() {
        return h("section", {
          "data-dsh-providers": "",
          "data-dsh-providers-models-footer": "",
          className: "dshp-embedded",
          style: { marginTop: 28, paddingTop: 16, borderTop: "1px solid var(--dsw-alias-border-l1, #e5e5e5)" }
        },
          h("h2", null, "Cuentas y conexiones"),
          h("p", { className: "dshp-lede" }, "Conectá proveedores con OAuth o clave API, gestioná tus cuentas, agentes externos y catálogos. Se abre el gestor completo de Proveedores sin cambiar de pestaña."),
          h("div", { className: "dshp-row-actions" },
            h("button", { type: "button", className: "dshp-btn dshp-btn-primary", "data-dsh-open-providers": "", onClick: () => controller.openModal({ tab: "manage" }) }, "Gestionar proveedores y cuentas"),
            h("button", { type: "button", className: "dshp-btn dshp-btn-accent", "data-dsh-new-models": "all", onClick: () => void controller.openNews({}) }, T.newsOpen),
            h("button", { type: "button", className: "dshp-btn", "data-dsh-connect-provider": "", onClick: () => controller.openModal({ tab: "connect" }) }, "Conectar proveedor")));
      };
    }

    function ProvidersFooterAction({ wide, onOpen }) {
      const label = "Proveedores";
      return h("div", { "data-dsh-provider-rail": "", "data-wide": wide ? "" : undefined, style: { boxSizing: "border-box", flex: "none", width: wide ? "100%" : 36, height: wide ? 42 : 36, marginTop: wide ? 8 : 0, display: "flex", alignItems: "center" } },
        h("button", {
          type: "button",
          title: label,
          "aria-label": label,
          "aria-haspopup": "dialog",
          onClick: onOpen,
          style: {
            appearance: "none",
            cursor: "pointer",
            font: "inherit",
            fontSize: 13,
            boxSizing: "border-box",
            width: wide ? "calc(100% + 4px)" : 36,
            height: wide ? 42 : 36,
            minHeight: wide ? 42 : 36,
            margin: wide ? "0 -2px" : 0,
            padding: wide ? "0 10px 0 8px" : 0,
            border: 0,
            borderRadius: wide ? 12 : 999,
            color: "var(--dsw-alias-label-primary, #222220)",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: wide ? "flex-start" : "center",
            gap: 8,
            overflow: "hidden",
            textAlign: "left"
          }
        },
          h(KeyIcon, { size: wide ? 16 : 18 }),
          wide ? h("span", { style: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, label) : null
        )
      );
    }

    // Plugin
    function apply(ctx) {
      const svc = (name) => {
        try {
          if (typeof ctx.get === "function") {
            const value = ctx.get(name);
            if (value !== undefined) return value;
          }
        } catch (_) { /* sin servicio accesible */ }
        try {
          return ctx[name];
        } catch (_) { /* propiedad no inyectada */ }
        return undefined;
      };
      const optional = (names, label, fn) => {
        const guarded = (scope) => {
          try {
            fn(scope);
          } catch (error) {
            console.warn(`[${PKG}] ${label} deshabilitado:`, error);
          }
        };
        if (typeof ctx.inject === "function") {
          try {
            ctx.inject(names, guarded);
            return;
          } catch (error) {
            console.warn(`[${PKG}] ${label}: sin inyección disponible:`, error);
          }
        }
        if (names.every((n) => svc(n) !== undefined)) guarded(ctx);
      };
      const hasDom = typeof document !== "undefined" && document !== null;
      const win = typeof window !== "undefined" ? window : undefined;

      const dispatch = (type, detail) => {
        if (type === OPEN_PICKER_EVENT) {
          const picker = svc("modelPickerUi");
          if (typeof picker?.open !== "function") return false;
          try {
            svc("layout")?.selectPanel?.(null);
            return picker.open(detail) === true;
          } catch (error) {
            console.warn(`[${PKG}] no se pudo abrir el selector:`, error);
            return false;
          }
        }
        if (!win || typeof win.dispatchEvent !== "function" || typeof CustomEvent !== "function") return;
        try {
          win.dispatchEvent(new CustomEvent(type, { detail }));
        } catch (error) {
          console.warn(`[${PKG}] no se pudo emitir ${type}:`, error);
        }
      };
      const controller = createController({
        call: createRpc(() => svc("connection")),
        codexCall: createCodexRpc(() => svc("connection")),
        dispatch
      });
      if (typeof ctx.provide === "function") {
        ctx.provide("providersUi", Object.freeze({
          openConnect: () => controller.openModal({ tab: "connect" })
        }));
      }
      ctx.effect(() => () => controller.dispose(), "providers: controller");

      ctx.effect(() => {
        if (!hasDom || !document.head) return () => {};
        const tag = document.createElement("style");
        tag.dataset.plugin = PKG;
        tag.dataset.pluginCss = PKG + "/providers.css";
        tag.textContent = CSS;
        document.head.appendChild(tag);
        // The shared mark stylesheet comes from the logos bundle, so both panels
        // size and align a mark identically.
        const disposeLogos = installLogoStyles();
        return () => {
          tag.remove();
          disposeLogos();
        };
      }, "providers: stylesheet");

      ctx.slots.inject("shell.overlay", () => ctx.slots.register({
        name: "shell.overlay",
        id: "dsh-providers-connect",
        order: 60
      }, makeOverlay(controller)));

      ctx.slots.inject("shell.overlay", () => ctx.slots.register({
        name: "shell.overlay",
        id: "dsh-providers-new-models",
        order: 61
      }, makeNewModels(controller)));
      // Celda por espacio de ajustes del adaptador: el perfil usa `llm-pi-ai-local`.
      for (const key of ["llm-pi-ai-local", "llm-pi-ai"]) {
        ctx.slots.inject("settings.models.provider-card", () => ctx.slots.register({
          name: "settings.models.provider-card",
          key
        }, makeProviderCardExtra(controller)));
      }
      ctx.effect(() => {
        if (!win || typeof win.addEventListener !== "function") return () => {};
        const onNewModels = (event) => {
          const detail = event && event.detail && typeof event.detail === "object" ? event.detail : {};
          if (event && typeof event.preventDefault === "function") event.preventDefault();
          void controller.openNews(detail);
        };
        win.addEventListener(OPEN_NEW_MODELS_EVENT, onNewModels);
        return () => win.removeEventListener(OPEN_NEW_MODELS_EVENT, onNewModels);
      }, "providers: " + OPEN_NEW_MODELS_EVENT);
      ctx.slots.inject("sidebar.footer.action", () => ctx.slots.register({
        name: "sidebar.footer.action",
        id: "dsh-providers-action",
        // Orden fijo en el pie (Subagentes 10, Proveedores 20, Rotación 30): sin él dependía de qué plugin cargaba antes.
        order: 20,
        inject: () => ({ onOpen: () => controller.openModal({ tab: "manage" }) })
      }, ProvidersFooterAction));

      // La gestión de proveedores vive en un solo lugar: al pie de Ajustes → Modelos (host), en
      // lugar de una pestaña "Proveedores" paralela. El botón del pie lateral sigue abriendo el modal.
      ctx.slots.inject("settings.models.footer", () => ctx.slots.register({
        name: "settings.models.footer",
        id: "dsh-providers-models-footer",
        order: 40
      }, makeModelsFooter(controller)));

      ctx.effect(() => {
        if (!win || typeof win.addEventListener !== "function") return () => {};
        const onOpenConnect = (event) => {
          const detail = event && event.detail && typeof event.detail === "object" ? event.detail : {};
          controller.openModal({ tab: "connect", provider: typeof detail.provider === "string" ? detail.provider : undefined });
        };
        win.addEventListener(OPEN_CONNECT_EVENT, onOpenConnect);
        return () => win.removeEventListener(OPEN_CONNECT_EVENT, onOpenConnect);
      }, "providers: " + OPEN_CONNECT_EVENT);

      optional(["commandUi"], "/connect", (scope) => {
        scope.effect(() => {
          try {
            return scope.commandUi.register({
              name: "connect",
              description: () => "Conectar un proveedor de modelos (cuenta o clave API)",
              available: () => true,
              ui: { kind: "action", run: () => controller.openModal({ tab: "connect" }) }
            });
          } catch (error) {
            console.warn(`[${PKG}] /connect no registrado:`, error);
            return () => {};
          }
        }, "providers: /connect");
      });
    }

    const inject = ["slots"];
    exports.apply = apply;
    exports.inject = inject;
    exports.__test = {
      CSS,
      ENDPOINTS,
      T,
      accountStateLabel,
      AccountCard,
      // Marks are inline in this bundle; exposed so tests pin resolution,
      // provenance and the honest monogram fallback.
      ProviderLogo,
      markFor,
      markKeyFor,
      monogram,
      identityLine,
      makeStore,
      filterProviders,
      sortProviders,
      PROVIDER_FILTERS,
      providerFilter,
      filterByState,
      usableMethods,
      needsApiKey,
      providerSummary,
      catalogCounting,
      catalogBusy,
      providerGroups,
      flattenGroups,
      ProviderSummary,
      FilterChips,
      EmptyState,
      AddProviderRow,
      ProviderRow,
      ListStep,
      CustomProviderStep,
      flowViewModel,
      formatCountdown,
      maskEmail,
      validateApiKey,
      validateLoginCode,
      validateExternalLoginCode,
      safeUrl,
      testResultText,
      isUnavailableError,
      describeError,
      accountIdFor,
      providerIdFor,
      manageLists,
      createRpc,
      createCodexRpc,
      CODEX_ENDPOINTS,
      CODEX_QUOTA_EVENT,
      sanitizeCodexAccounts,
      sanitizeExternalAgents,
      externalAgentStateLabel,
      externalAgentTone,
      isSandboxBlocked,
      describeExternalAgentsError,
      SOURCE_OPTIONS,
      SOURCE_PAGE_SIZE,
      SOURCE_MODEL_LIMIT,
      sourceOptionFor,
      sourceRequestPayload,
      sanitizeSourceModels,
      sourceModelStateLabel,
      formatObservedAt,
      filterSourceModels,
      pageSourceModels,
      sourceModelAction,
      sourceModelNote,
      describeSourceError,
      initialSources,
      SourceCatalog,
      codexStatusFrom,
      nextCodexLabel,
      describeCodexError,
      codexFlowView,
      POLL_FLOW_MS,
      POLL_BACKOFF_SKIP_TICKS,
      pollBackoffSkipTicks,
      createController,
      createModalKeyHandler,
      ManageView,
      ProviderCard,
      ModelChooser,
      makeOverlay,
      makeSettingsSection,
      moveProviderTabFocus,
      restoreProviderFocus,
      isFocusable,
      NewModelsDialog,
      makeProviderCardExtra,
      newsRows
    };
    return module.exports;
  }
});
