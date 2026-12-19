// Trabalhador: carrega o motor uma vez e roda lutas pedidas pelo otimizador.
'use strict';
const { parentPort, workerData } = require('worker_threads');
const { abrir } = require('./sim');
const g = abrir(workerData.save);
require('jogo').arquivos.length = 0; // já virou código: guardar o texto dobrava a memória de cada trabalhador
parentPort.on('message', m => {
  const out = [];
  try {
    g.ctx.__st = m.setup; g.ev('__aplica(__st)');
    g.ctx.__A = g.ev('__fotos()');
    // stage: uma fase para todas as lutas, ou uma para cada.
    m.seeds.forEach((sd, i) => { g.ctx.__sd = sd; out.push(g.ev(`__lutaDet(__A, ${Array.isArray(m.stage) ? m.stage[i] : m.stage}, __sd)`)); });
    parentPort.postMessage({ id: m.id, out });
  } catch (e) { parentPort.postMessage({ id: m.id, err: String(e && e.message || e).slice(0, 300) }); }
});
