// Título automático del chat: el plugin del host (`@deepseek-ai/dsh-session-title-first-prompt-llm`) con su
// salida limpiada. DeepSeek a veces devuelve su razonamiento como título («Based on the human message "y
// despues?" (which means…») o con etiqueta («Session title: Piensa un poco»), y eso quedaba en la barra.
// - Se quitan etiquetas, comillas, Markdown y el punto final.
// - Si lo que queda es una explicación (o es demasiado largo), el pedido falla a propósito: el servicio ya
//   puso el título de respaldo (las primeras palabras del pedido) y lo deja.
// - Idioma: el host pide «Use the language of the messages», pero en un prompt en inglés y con el mensaje
//   como JSON; con nombres de herramientas en el pedido DeepSeek tituló en inglés un chat en español (en
//   vivo, 3080). Si el primer mensaje parece español se le suma una nota al texto que ve el modelo, y un
//   título que aun así sale en inglés se descarta (queda el respaldo, que está en el idioma del pedido).
// - Además, las sesiones que el host no titula nunca (arrancan con `/goal` o las abre otro chat) reciben su
//   título de `title-late.js`; el host solo mira `user/message` con `source.kind === 'user'`.
import * as hostTitle from '@deepseek-ai/dsh-session-title-first-prompt-llm';
import { CONTEXT_METHODS } from './wrap.js';
import { cleanModelTitle, looksEnglishTitle, looksSpanish, SPANISH_TITLE_HINT } from './title-text.js';
import { registerLateTitles } from './title-late.js';

export { MAX_TITLE_WORDS, SPANISH_TITLE_HINT, cleanModelTitle, looksEnglishTitle, looksSpanish } from './title-text.js';

export const name = 'extra-tools-title';
export const inject = hostTitle.inject;
export const Config = hostTitle.Config;

/** El mismo pedido con la nota de idioma en el primer mensaje (los `seq` no cambian). */
function withSpanishHint(request) {
  const [first, ...rest] = request.messages;
  return { ...request, messages: [{ ...first, text: `${first.text}${SPANISH_TITLE_HINT}` }, ...rest] };
}

/** El mismo proveedor, con la salida pasada por `cleanModelTitle` y el idioma del pedido. */
export function wrapTitleProvider(provider) {
  return {
    ...provider,
    async generate(request) {
      const first = Array.isArray(request?.messages) ? request.messages[0] : undefined;
      const spanish = typeof first?.text === 'string' && looksSpanish(first.text);
      const result = await provider.generate(spanish ? withSpanishHint(request) : request);
      const title = cleanModelTitle(result && result.title);
      if (!title) throw new Error('extra-tools-title: el modelo no devolvió un título (queda el de respaldo)');
      if (spanish && looksEnglishTitle(title)) {
        throw new Error('extra-tools-title: el título salió en inglés y la persona escribe en español (queda el de respaldo)');
      }
      return { ...result, title };
    },
  };
}

/** Contexto que entrega un `sessionTitle` cuyo `register` envuelve al proveedor. */
export function titleContext(ctx) {
  const real = ctx.sessionTitle;
  const sessionTitle = new Proxy(real, {
    get(target, key) {
      if (key === 'register') return (provider) => target.register(wrapTitleProvider(provider));
      const value = Reflect.get(target, key, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  return new Proxy(ctx, {
    get(target, key) {
      if (key === 'sessionTitle') return sessionTitle;
      const value = Reflect.get(target, key, target);
      return typeof value === 'function' && CONTEXT_METHODS.has(key) ? value.bind(target) : value;
    },
  });
}

export function apply(ctx, config) {
  const dispose = hostTitle.apply(titleContext(ctx), config);
  registerLateTitles(ctx, config);
  return dispose;
}
