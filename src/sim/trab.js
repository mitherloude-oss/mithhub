// Trabalhador: carrega o motor uma vez e roda lutas pedidas pelo otimizador.
'use strict';
const { parentPort, workerData } = require('worker_threads');
const { abrir } = require('./sim');
const g = abrir(workerData.save);
g.ev(`globalThis.__lutaBoss = function(A, stage, seed){
  const r = __lutaDet(A, stage, seed);
  return r;
};`);
parentPort.on('message', m => {
  const out = [];
  try {
    g.ctx.__st = m.setup; g.ev('__aplica(__st)');
    g.ctx.__A = g.ev('__fotos()');
    for (const sd of m.seeds) {
      g.ctx.__sd = sd;
      const r = g.ev(`(function(){const r=__lutaDet(__A, ${m.stage}, __sd);
        const b=(B&&false);return r;})()`);
      out.push(r);
    }
    parentPort.postMessage({ id: m.id, out });
  } catch (e) { parentPort.postMessage({ id: m.id, err: String(e && e.message || e).slice(0, 300) }); }
});
