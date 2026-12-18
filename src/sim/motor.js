// Carrega o código público do VALOR IDLE dentro de um Worker isolado, sem tela, e expõe o motor de luta.
// Uso: const g = require('./motor').carregar(savePath); g.ev('expressão JS dentro do jogo')
'use strict';
const fs = require('fs'), jogo = require('jogo');

// Objeto "faz-tudo": qualquer propriedade, chamada ou new devolve ele mesmo; vira 0 em conta.
function faztudo() {
  const f = function () { return P; };
  const P = new Proxy(f, {
    get(t, k) {
      if (k === Symbol.toPrimitive) return () => 0;
      if (k === 'then') return undefined;
      if (k === Symbol.iterator) return function* () {};
      if (k === 'length' || k === 'width' || k === 'height' || k === 'naturalWidth') return 0;
      if (k === 'toString' || k === 'valueOf') return () => '';
      if (k in t && typeof k === 'string' && ['call', 'apply', 'bind'].includes(k)) return t[k];
      return P;
    },
    set() { return true; }, apply() { return P; }, construct() { return P; }, has() { return true; },
  });
  return P;
}

function carregar(savePath, opts = {}) {
  const X = faztudo();
  const mem = new Map();
  const localStorage = {
    getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)),
    removeItem: k => mem.delete(k), clear: () => mem.clear(), key: i => [...mem.keys()][i] || null,
    get length() { return mem.size; },
  };
  const doc = new Proxy({}, {
    get(t, k) {
      if (k === 'readyState') return 'loading';
      if (k === 'addEventListener' || k === 'removeEventListener') return () => {};
      if (k === 'querySelectorAll' || k === 'getElementsByTagName' || k === 'getElementsByClassName') return () => [];
      if (k === 'querySelector' && opts.campos) return s => (s in opts.campos ? opts.campos[s] : X);
      if (k === 'cookie') return '';
      if (k === 'hidden') return true;
      if (k === 'visibilityState') return 'hidden';
      return X;
    }, set() { return true; },
  });
  const ctx = {
    console: opts.verbose ? console : { log() {}, warn() {}, error() {}, info() {}, debug() {} },
    document: doc, localStorage, sessionStorage: localStorage,
    navigator: { userAgent: 'node', language: 'pt-BR', languages: ['pt-BR'], onLine: false, maxTouchPoints: 0, hardwareConcurrency: 4, clipboard: X, vibrate() {} },
    location: { search: '', hash: '', href: 'https://valoridle.com.br/', origin: 'https://valoridle.com.br', hostname: 'valoridle.com.br', pathname: '/', replace() {}, reload() {} },
    history: X, screen: { width: 1568, height: 736 }, innerWidth: 1568, innerHeight: 736, devicePixelRatio: 1,
    performance: { now: () => Date.now() }, Date, Math, JSON, Promise, Map, Set, WeakMap, WeakSet, Symbol, Proxy, Reflect,
    Array, Object, String, Number, Boolean, RegExp, Error, TypeError, RangeError, Intl, ArrayBuffer, Uint8Array,
    Uint8ClampedArray, Uint16Array, Uint32Array, Int8Array, Int16Array, Int32Array, Float32Array, Float64Array, DataView,
    TextEncoder, TextDecoder, URL, URLSearchParams, atob, btoa, isNaN, isFinite, parseInt, parseFloat, encodeURIComponent,
    decodeURIComponent, structuredClone, BigInt, queueMicrotask,
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
    requestAnimationFrame: () => 0, cancelAnimationFrame() {}, requestIdleCallback: () => 0,
    fetch: () => new Promise(() => {}), addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
    matchMedia: () => ({ matches: false, addEventListener() {}, addListener() {} }), getComputedStyle: () => X,
    Image: function () { return X; }, Audio: function () { return X; }, AudioContext: function () { return X; },
    webkitAudioContext: function () { return X; }, Event: function () { return X; }, CustomEvent: function () { return X; },
    ResizeObserver: function () { return X; }, IntersectionObserver: function () { return X; }, MutationObserver: function () { return X; },
    BroadcastChannel: function () { return X; }, WebSocket: function () { return X; }, Worker: function () { return X; },
    OffscreenCanvas: function () { return X; }, Path2D: function () { return X; }, DOMParser: function () { return X; },
    FontFace: function () { return X; }, Blob: function () { return X; }, FileReader: function () { return X; },
    CSS: { supports: () => false, escape: s => s }, indexedDB: X, caches: X,
    alert() {}, confirm: () => false, prompt: () => null, open() {}, close() {}, scrollTo() {}, focus() {}, blur() {},
    SITE_BUILD: jogo.build, __assetReady: () => Promise.resolve(),
  };
  // O Worker é o mundo do jogo: o que falta nele, ou fala com fora, vira estas imitações.
  for (const k of Object.keys(ctx)) if (ctx[k] !== globalThis[k]) Object.defineProperty(globalThis, k, { value: ctx[k], writable: true, configurable: true });
  for (const [k, value] of [['window', globalThis], ['top', globalThis], ['parent', globalThis], ['fonts', X]]) Object.defineProperty(globalThis, k, { value, writable: true, configurable: true });
  const all = jogo.arquivos;
  // Globais como variáveis locais: acesso a global dentro de vm é lento. Mesmo resultado, ~15% mais rápido.
  const LOC = ['Math', 'Date', 'JSON', 'Map', 'Set', 'WeakMap', 'Array', 'Object', 'String', 'Number', 'Boolean', 'Symbol', 'Error', 'isNaN', 'isFinite', 'parseInt', 'parseFloat',
    'Float32Array', 'Float64Array', 'Uint8Array', 'Uint32Array', 'Int32Array'].map(k => k + '=globalThis.' + k).join(',');
  const code = '(function () {\nvar ' + LOC + ';\n' + all.join('\n;\n') + '\n;globalThis.__ev=function(s){return eval(s)};\n})();';
  (0, eval)(code);
  const ev = s => globalThis.__ev(s);
  if (savePath) {
    globalThis.__save = JSON.parse(fs.readFileSync(savePath, 'utf8'));
    ev('applyLoaded(__save)');
  }
  return { ctx: globalThis, ev };
}
module.exports = { carregar };
