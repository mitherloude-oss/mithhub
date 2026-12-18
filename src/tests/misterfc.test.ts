import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createEmptyMisterFcProfileSnapshot,
  detectMisterFcAlerts,
  isMisterFcGame,
  isMisterFcUrl,
  MISTERFC_READ_ONLY_ACTIONS,
  reduceMisterFcClubState,
  reduceMisterFcLeagueState,
  reduceMisterFcSedeState,
  reduceMisterFcTrialState,
} from '../shared/misterfc';

describe('misterfc eco helpers and reducers', () => {
  it('identifies MisterFC URLs and enforces read-only action allowlist', () => {
    assert.equal(isMisterFcUrl('https://misterfc.io/play/?lang=pt-BR'), true);
    assert.equal(isMisterFcUrl('https://pokeidle.io/'), false);
    assert.equal(isMisterFcGame({ id: 'misterfc', url: 'https://example.com' }), true);
    assert.equal(MISTERFC_READ_ONLY_ACTIONS.has('club.state'), true);
    assert.equal(MISTERFC_READ_ONLY_ACTIONS.has('trial.state'), true);
    assert.equal(MISTERFC_READ_ONLY_ACTIONS.has('sede.state'), true);
    assert.equal(MISTERFC_READ_ONLY_ACTIONS.has('league.state'), true);
    assert.equal((MISTERFC_READ_ONLY_ACTIONS as Set<string>).has('league.play'), false);
    assert.equal((MISTERFC_READ_ONLY_ACTIONS as Set<string>).has('athlete.train'), false);
  });

  it('reduces club, trial, sede and league state cleanly and detects alerts', () => {
    const now = Date.now();
    const prev = createEmptyMisterFcProfileSnapshot('profile-1');
    reduceMisterFcClubState(prev, {
      clube: { nome: 'Muinos FC', sigla: 'MFC', cor1: '#22c55e', federacao: 'BR' },
      divisao: 3,
      vip: true,
      presidente: { nome: 'Caio', nivel: 12 },
      carteira: { COIN: 125000, DIAM: 40, GEM: 8 },
      escalacao: { formacao: '4-3-3', titulares: ['1', '2'] },
      comissao: [{ cargo: 'treinador', nome: 'Zico' }],
      treinoEmUso: 1,
      treinoVagas: 5,
      elenco: [
        { id: '1', nome: 'Lucas', pos: 'ATA', forca: 78, treinoAte: now + 600_000 },
        { id: '2', nome: 'Pedro', pos: 'MEI', forca: 74 },
      ],
    });
    reduceMisterFcTrialState(prev, {
      ativa: { area: 'Campinho Norte', coins: 4500 },
      revelados: [],
      ultimos: [{ res: 'v', placar: [2, 1], adv: 'Vila Nova' }],
    });
    reduceMisterFcSedeState(prev, {
      predios: [{ id: 'ct', nivel: 2, alvo: 3, pronto: now + 900_000 }],
      manutencao: { custo: 5000, paga: true, suspensa: false },
    });
    reduceMisterFcLeagueState(prev, {
      liga: { elo: 1420, v: 8, e: 2, d: 1, hoje: 3 },
      limite: 5,
    });

    assert.equal(prev.clubName, 'Muinos FC');
    assert.equal(prev.clubTag, 'MFC');
    assert.equal(prev.wallet.coins, 125000);
    assert.equal(prev.squad.starterAvg, 76);
    assert.equal(prev.training.active.length, 1);
    assert.equal(prev.trial.active, true);
    assert.equal(prev.trial.recentMatches[0]?.score, '2×1');
    assert.equal(prev.sede.activeBuilding?.id, 'ct');
    assert.equal(prev.league.elo, 1420);

    // Next tick: training finished, building finished, 1 new prospect revealed, maintenance suspended
    const next = createEmptyMisterFcProfileSnapshot('profile-1');
    reduceMisterFcClubState(next, {
      clube: { nome: 'Muinos FC', sigla: 'MFC' },
      elenco: [
        { id: '1', nome: 'Lucas', pos: 'ATA', forca: 79 },
        { id: '2', nome: 'Pedro', pos: 'MEI', forca: 74 },
      ],
    });
    reduceMisterFcTrialState(next, {
      ativa: { area: 'Campinho Norte', coins: 6200 },
      revelados: [{ id: 'r1', atleta: { nome: 'Gabriel', geral: 82 } }],
      ultimos: [],
    });
    reduceMisterFcSedeState(next, {
      predios: [{ id: 'ct', nivel: 3, alvo: 0 }],
      manutencao: { custo: 5000, paga: false, suspensa: true },
    });

    const alerts = detectMisterFcAlerts(prev, next, now + 10_000);
    const kinds = alerts.map((a) => a.kind);
    assert.deepEqual(kinds, ['training-done', 'building-done', 'trial-prospect', 'maintenance-due']);
  });
});
