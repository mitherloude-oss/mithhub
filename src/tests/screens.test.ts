/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { after, afterEach, describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import { emptyValorAnalysis, parseValorAnalysis } from '../shared/valoridle';
import { document, FakeElement, installFakeDom } from './fake-dom';

// The windows keep clocks of their own: the test stops them at the end.
const clocks: NodeJS.Timeout[] = [];
const setClock = globalThis.setInterval;
(globalThis as any).setInterval = (...args: Parameters<typeof setClock>) => {
  const clock = setClock(...args);
  clocks.push(clock);
  return clock;
};
after(() => clocks.forEach(clearInterval));
installFakeDom();
// The screens are ES modules and this file is CommonJS: a plain import() would become a require.
const load = new Function('url', 'return import(url)') as (url: string) => Promise<any>;
const screen = (name: string): Promise<any> => load(pathToFileURL(path.join(__dirname, `../renderer/${name}.js`)).href);
const wait = (ms = 5): Promise<void> => new Promise((done) => setTimeout(done, ms));
const deaf = (): any => new Proxy({}, { get: () => async () => null });
const button = (root: FakeElement, text: string | RegExp): FakeElement | undefined =>
  root.tag('button').find(({ textContent }) => (typeof text === 'string' ? textContent === text : text.test(textContent)));
afterEach(() => document.body.replaceChildren());

describe('the panels beside ValorIdle', () => {
  const row = (stage: number): object => ({ stage, name: `Fase ${stage}`, xpPerMinute: 4663, goldPerMinute: 10, minutes: 30, seconds: 40, wins: 1, chestPower: 9e5 });
  const save = { savedAt: 1, tradable: { all: 3, idle: 1 }, frontier: 120, advancing: false, stage: 100, partyLevel: 60, power: 5e5, stages: [row(100), row(90)], chestStage: row(100), stuck: null, gold: 1, newItems: 0, newHeroes: 0 };
  const state = (over: object = {}, analysis: object = {}, focusedProfileId: string | null = 'p1'): any => ({
    config: { language: 'pt-BR', profiles: [{ id: 'p1', label: 'Um' }, { id: 'p2', label: 'Dois' }], games: [{ id: 'valoridle', profileIds: ['p1', 'p2'] }], activeGameId: 'valoridle' },
    activeSection: 'games', activeGameId: 'valoridle', focusedProfileId,
    valorIdle: { profiles: { p1: { ...save, ...over }, p2: save }, analyses: { p1: { ...emptyValorAnalysis(), ...analysis }, p2: emptyValorAnalysis() }, readingMarket: null, trading: null },
    valorActions: { jobs: {}, farm: {} },
  });

  it('keeps what the person opened while the numbers change', async () => {
    const { ValorToolsWindow } = await screen('valor-tools-window');
    const window = new ValorToolsWindow(deaf(), () => {});
    await window.show(state(), 'stages');
    const root = document.body.childNodes.at(-1) as FakeElement;
    const how = (): FakeElement | undefined => root.tag('details').find(({ textContent }) => textContent.startsWith('Como funciona'));
    how()!.open = true;
    window.update(state({ power: 5.2e5, stage: 90 }));
    assert.equal(how()?.open, true);
    const before = root.textContent;
    window.update(state({ power: 7.7e5, stage: 90 }));
    assert.notEqual(root.textContent, before);
    // Another account starts from the beginning.
    await window.show(state({}, {}, 'p2'), 'stages');
    assert.equal(how()?.open, false);
  });

  it('asks for "every account" only where each one is analyzed by itself', async () => {
    const { ValorToolsWindow } = await screen('valor-tools-window');
    const window = new ValorToolsWindow(deaf(), () => {});
    await window.show(state({}, {}, null), 'stages');
    assert.ok(button(document.body, /Analisar todas/) !== undefined || document.body.textContent.includes('todas'));
    document.body.replaceChildren(...document.body.childNodes);
    await window.show(state({}, {}, null), 'alt');
    const root = document.body.childNodes.at(-1) as FakeElement;
    const shown = root.tag('button').filter(({ textContent, attrs }) => /Analisar todas as contas/.test(textContent) && !('hidden' in attrs));
    assert.deepEqual(shown.map(({ textContent }) => textContent), []);
  });

  it('keeps the button and the risk open at each save, with the new gold', async () => {
    const { ValorActionsView } = await screen('valor-actions-view');
    const none = { fusions: 0, items: [], results: [], rows: [], kept: 0, fresh: 0 };
    let gold = 9e6;
    let pets: object | null = null;
    let savedAt = 1;
    const plan = (): object => ({
      fragments: 900, gold, pieces: [], transfers: [], fuse: none, fuseHeroes: none, fusePets: { ...none, fusions: 1, items: [{ id: 'x', name: 'Gato', rarity: 1 }] },
      refine: [{ itemId: 1, hero: 'Nyx', name: 'Lâmina', level: 2, to: 3 }],
      refineTotal: { fragments: 5, gold: 100, likelyFragments: 5, likelyGold: 100, noFail: 1, maxFragments: 5, maxGold: 100 },
    });
    const view = new ValorActionsView({ valorPlan: async () => plan() }, () => {}, () => ({ refine: [{ itemId: 1, to: 3 }], transfers: [] }));
    document.body.append(view.root, view.foot);
    const next = async (tool: string): Promise<void> => {
      view.update({ ...state(), valorIdle: { profiles: { p1: { savedAt } }, analyses: { p1: { pets } } } }, 'p1', tool);
      await wait();
    };
    await next('refine');
    view.foot.tag('button')[0].click();
    view.foot.tag('details')[0].open = true;
    const yes = view.foot.tag('button')[0];
    savedAt += 1;
    await next('refine');
    assert.equal(yes.isConnected, true);
    gold += 1e6;
    savedAt += 1;
    await next('refine');
    assert.equal(view.foot.tag('details')[0].open, true);
    assert.match(view.root.textContent, /10,0\sM/);
    view.set({ fuseKind: 'pet' });
    await next('fuse');
    assert.match(view.root.textContent, /Pets sem análise/);
    pets = { xp: 1 };
    await next('fuse');
    assert.doesNotMatch(view.root.textContent, /Pets sem análise/);
  });

  it('opens chests, eggs or both with one rarity for the gear and another for the pets, only where the game can', async () => {
    const { ValorActionsView } = await screen('valor-actions-view');
    const none = { fusions: 0, items: [], results: [], rows: [], kept: 0, fresh: 0 };
    const chests = { p1: { rows: [{ kind: 'branco', count: 40 }, { kind: 'dungeon', count: 2 }], total: 42, vip: true }, p2: { rows: [{ kind: 'azul', count: 7 }], total: 7, vip: false } } as Record<string, object>;
    const eggs = { p1: 12, p2: 3 } as Record<string, number>;
    const asked: object[] = [];
    const sent: unknown[][] = [];
    const kept: object[] = [];
    const view = new ValorActionsView({
      valorPlan: async (id: string, { fuseTo }: { fuseTo: object }) => (asked.push(fuseTo), { pieces: [], transfers: [], refine: [], refineTotal: {}, fuse: { ...none, fusions: 1, items: [{ id: 9, name: 'Arco', rarity: 0 }], rows: [{ rarity: 0, name: 'Comum' }] }, fuseHeroes: { ...none, fusions: 1, items: [{ id: 5, name: 'Nyx', rarity: 0 }], rows: [{ rarity: 0, name: 'Comum' }] }, fusePets: { ...none, fusions: 1, items: [{ id: 'k', name: 'Rubi', rarity: 0 }], rows: [{ rarity: 0, name: 'Comum' }] }, eggs: eggs[id], chests: chests[id] }),
      valorOpen: async (...args: unknown[]) => void sent.push(args),
      setValorFuseTo: async (goals: object) => void kept.push(goals),
    }, () => {}, () => ({ refine: [], transfers: [] }));
    document.body.append(view.root, view.foot);
    view.update({ ...state(), valorIdle: { profiles: { p1: { savedAt: 1 }, p2: { savedAt: 1 } }, analyses: {} } }, 'p1', 'chests');
    await wait();
    view.set({ everyone: true });
    view.setGoals({ gear: 4 });
    view.setGoals({ pets: 2 });
    await wait();
    assert.match(view.root.textContent, /Masmorra2/);
    assert.match(view.root.textContent, /Sem VIP/);
    assert.deepEqual([asked.at(-1), kept.at(-1)], [{ gear: 4, pets: 2 }, { gear: 4, pets: 2 }]);
    // Without VIP only the eggs of that account are opened.
    button(view.foot, 'Abrir 42 baús + 15 ovos em 2 contas')!.click();
    assert.match(view.root.textContent, /baús abaixo de Lendário .*Não dá para desfazer.*pet livre abaixo de Raro/);
    assert.match(view.root.textContent, /acima de Épico/);
    assert.deepEqual(sent, []);
    button(view.foot, /Aceito o risco/)!.click();
    await wait();
    const goals = { gear: 4, pets: 2 };
    assert.deepEqual(sent.splice(0), [['p1', { open: 'all', goals, combine: 'both', items: [9], heroes: [5], pets: ['k'] }], ['p2', { open: 'eggs', goals, combine: 'both', items: [], heroes: [], pets: ['k'] }]]);
    view.set({ openKind: 'eggs', everyone: false });
    assert.doesNotMatch(view.root.textContent, /Itens e heróis|Masmorra|VIP, o jogo não abre/);
    button(view.foot, 'Abrir 12 ovos')!.click();
    assert.doesNotMatch(view.root.textContent, /sair dos baús|acima de Épico/);
    button(view.foot, /Aceito o risco/)!.click();
    await wait();
    assert.deepEqual(sent.splice(0), [['p1', { open: 'eggs', goals, combine: 'both', items: [], heroes: [], pets: ['k'] }]]);
    view.set({ openKind: 'chests' });
    assert.doesNotMatch(view.root.textContent, /Pets|ovos? (para|comuns)/);
    assert.ok(button(view.foot, 'Abrir 42 baús'));
  });

  it('analyzes what pays at +6 and refines only the ticked pieces', async () => {
    const { ValorActionsView } = await screen('valor-actions-view');
    const none = { fusions: 0, items: [], results: [], rows: [], kept: 0, fresh: 0 };
    const cost = { fragments: 150, gold: 9, likelyFragments: 355, likelyGold: 20, maxFragments: 533, maxGold: 30, noFail: 0.26 };
    const pieces = [1, 2, 3].map((itemId) => ({ itemId, hero: 'Koda', name: `Peça ${itemId}`, rarity: 5, level: 3 }));
    const sent: unknown[][] = [];
    const view = new ValorActionsView({
      valorPlan: async (_id: string, { refine }: { refine: Array<{ itemId: number; to: number }> }) => ({ fragments: 400, gold: 100, pieces, transfers: [], extract: [], fuse: none, fuseHeroes: none, fusePets: none, refine: refine.map(({ itemId, to }) => ({ ...pieces[itemId - 1], to, cost })), refineTotal: { ...cost, maxFragments: 533 * refine.length } }),
      valorAnalyze: async (...args: unknown[]) => void sent.push(args),
      valorRefine: async (...args: unknown[]) => void sent.push(args),
    }, () => {}, () => ({ refine: [], transfers: [] }));
    document.body.append(view.root, view.foot);
    const show = async (analysis: object): Promise<void> => {
      view.update({ ...state(), valorIdle: { profiles: { p1: { savedAt: 1 } }, analyses: { p1: { status: 'idle', kind: 'refine', error: null, refine: null, ...analysis } } } }, 'p1', 'refine');
      await wait();
    };
    await show({});
    view.set({ refineMode: 'best' });
    await wait();
    button(view.foot, 'Analisar o refino')!.click();
    assert.deepEqual(sent.splice(0), [[['p1'], 'refine']]);
    await show({ status: 'running' });
    assert.match(view.root.textContent, /Analisando…/);
    assert.equal(button(view.foot, /Refinar|Analisar/), undefined);
    const row = (itemId: number, gain: number, from = 3) => ({ itemId, hero: 'Koda', name: `Peça ${itemId}`, rarity: 5, from, gain, margin: 0.01 });
    await show({ refine: { farm: '6-10', boss: '15-10', pieces: [row(1, 0.056), row(2, 0.03), row(3, 0.005)], together: { itemIds: [1], gain: 0.05, margin: 0.01, xp: [10, 12], wins: [0.5, 0.6], damage: [0.8, 0.9] } } });
    await wait();
    assert.match(view.root.textContent, /\+5,6%/);
    assert.match(view.root.textContent, /sem ganho claro/);
    assert.deepEqual(view.root.tag('input').map((box: any) => box.checked), [true, false, false]);
    const second = view.root.tag('input')[1] as any;
    second.checked = true;
    second.dispatch('change');
    await wait();
    button(view.foot, 'Refinar peças (2)')!.click();
    button(view.foot, /Aceito o risco/)!.click();
    await wait();
    assert.deepEqual(sent.splice(0), [['p1', [{ itemId: 1, to: 6 }, { itemId: 2, to: 6 }], { fragments: 1066, gold: 30 }]]);
    // Refined since the analysis: its number is of another piece.
    await show({ refine: { farm: '6-10', boss: '15-10', pieces: [row(1, 0.056, 4)], together: null } });
    assert.equal(button(view.foot, /Refinar peças/), undefined);
  });

  it('extracts the idle refined pieces that stay ticked, up to the rarity', async () => {
    const { ValorActionsView } = await screen('valor-actions-view');
    const none = { fusions: 0, items: [], results: [], rows: [], kept: 0, fresh: 0 };
    const extract = [[1, 2], [2, 3], [3, 5]].map(([itemId, rarity]) => ({ itemId, slot: 'Arma', name: `Peça ${itemId}`, rarity, level: 3, fragments: 30, gold: 500 }));
    const sent: unknown[][] = [];
    const view = new ValorActionsView({
      valorPlan: async () => ({ fragments: 31, gold: 100, pieces: [], transfers: [], extract, fuse: none, fuseHeroes: none, fusePets: none, refine: [], refineTotal: {} }),
      valorExtract: async (...args: unknown[]) => void sent.push(args),
    }, () => {}, () => ({ refine: [], transfers: [] }));
    document.body.append(view.root, view.foot);
    view.update({ ...state(), valorIdle: { profiles: { p1: { savedAt: 1 } }, analyses: {} } }, 'p1', 'refine');
    await wait();
    view.set({ refineMode: 'extract' });
    await wait();
    assert.match(view.root.textContent, /Sem análise da conta/);
    assert.doesNotMatch(view.root.textContent, /Peça 3/);
    assert.match(view.root.textContent, /31 → 91/);
    const first = view.root.tag('input')[0] as any;
    first.checked = false;
    first.dispatch('change');
    button(view.foot, 'Extrair 1 item')!.click();
    assert.match(view.root.textContent, /DESTRUÍDO.*Peça 2/);
    assert.doesNotMatch(view.root.textContent, /Peça 1/);
    assert.deepEqual(sent, []);
    button(view.foot, /Aceito o risco/)!.click();
    await wait();
    assert.deepEqual(sent, [['p1', [{ itemId: 2, level: 3 }]]]);
  });

  for (const delay of [0, 60]) {
    it(`keeps the price and the rarity chosen one after the other, answered in ${delay} ms`, async () => {
      const { ValorMarketView } = await screen('valor-market-view');
      let config: any = { valorMarket: { kind: 'item', rarities: [3], cur: '', maxGold: 0, maxDia: 0, auctions: false, slot: '', pot: 0, sort: 'new' }, language: 'pt-BR' };
      const view = new ValorMarketView({ setValorMarket: async (filter: object) => {
        await wait(delay);
        config = { ...config, valorMarket: filter };
        view.update({ config });
      } }, () => {}, () => {});
      document.body.append(view.root);
      view.update({ config });
      const legendary = button(view.root, 'Lendário')!;
      const gold = view.root.tag('input')[0];
      gold.value = '5.000.000';
      gold.dispatch('change');
      await wait(20);
      assert.equal(legendary.isConnected, true);
      legendary.click();
      await wait(delay * 2 + 40);
      assert.equal(config.valorMarket.maxGold, 5_000_000);
      assert.equal(config.valorMarket.rarities.length, 2);
    });
  }

  it('warns of an empty place in the team, which no analysis fills', async () => {
    const { ValorToolsWindow } = await screen('valor-tools-window');
    for (const vazias of [1, 0]) {
      const window = new ValorToolsWindow(deaf(), () => {});
      await window.show(state({}, { kind: 'new', resultKind: 'new', result: parseValorAnalysis(JSON.stringify({ hoje: {}, depois: {}, passos: [], vazias }), 1, 1) }), 'new');
      assert.equal(/Seu time tem vaga vazia/.test((document.body.childNodes.at(-1) as FakeElement).textContent), vazias === 1);
    }
  });

  it('says in which other teams a hero still is before it is spent or sent', async () => {
    const [{ orgView }, { moveLine }] = [await screen('valor-org-view'), await screen('valor-alt-view')];
    const feed = { to: 2, toName: 'Nyx', level: 1, from: '', id: 1, name: 'Rey', r: 5, donorLevel: 120, uses: ['team', 'guild', 'tower', 'preset'], options: [{ percent: 50, level: 80, owned: 1 }] };
    const text = (feeds: object[]): string => {
      const account = { profileId: 'p1', vip: true, team: [], score: null, level: 120, bag: { items: 0, itemsMax: 0, heroes: 0, heroesMax: 0 }, held: 0, feeds };
      return orgView({ heroes: true, finishedAt: 1, seconds: 1, accounts: [account], moves: [] }, [], [], String, { run: null, choices: [], step: null, pick: () => {}, start: () => {}, stop: () => {} }).map((el: FakeElement | null) => el?.textContent ?? '').join(' ');
    };
    assert.match(text([feed]), /Rey também está no Boss da Guild, na Torre:/);
    // Answers from before this version do not say, and a hero only of the map team needs no warning.
    for (const uses of [undefined, ['team', 'preset']]) assert.doesNotMatch(text([{ ...feed, uses }]), /também está/);
    const line = (uses: string[]): string => moveLine({ kind: 'hero', id: 1, name: 'Rey', r: 5, level: 9, refine: 0, wornBy: '', uses }).textContent;
    assert.match(line(['team', 'guild', 'preset']), /no time, no Boss da Guild$/);
    assert.match(line(['preset']), /em equipe salva$/);
    assert.match(line([]), /livre$/);
  });

  it('tells what the trades cost, and where a piece only passes through', async () => {
    const { orgView } = await screen('valor-org-view');
    const account = (profileId: string, thrift: object | null) => ({ profileId, vip: true, team: [], score: null, level: 120, bag: { items: 0, itemsMax: 0, heroes: 0, heroesMax: 0 }, held: 0, feeds: [], thrift });
    const move = (id: number, from: string, to: string, spare = false) => ({ kind: 'item', id, name: `Peça ${id}`, from, to, r: 5, level: 0, refine: 0, wornBy: '', uses: [], spare, mark: `m${id}` });
    const report = { heroes: false, finishedAt: 1, seconds: 1, accounts: [account('A', null), account('B', { trades: 2, pieces: 3 }), account('C', null)], moves: [move(1, 'A', 'C'), move(2, 'B', 'A', true)] };
    const trades = [{ a: 'A', b: 'B', aGives: [{ move: 0, then: 'C' }], bGives: [{ move: 1 }] }, { a: 'B', b: 'C', aGives: [{ move: 0, origin: 'A' }], bGives: [] }];
    const choices = [{ step: 'team', cost: [['A', 1], ['B', 2], ['C', 1]], saved: 1, rides: 1, trades }];
    const text = orgView(report, [], [], String, { run: null, choices, step: 'main', pick: () => {}, start: () => {}, stop: () => {} }).map((el: FakeElement | null) => el?.textContent ?? '').join(' ');
    for (const said of [/2 trocas💎 4/, /A💎 1B💎 2C💎 1/, /Já economiza 2 diamantes/, /1 sobra vai no espaço vazio/, /Montar 2 trocas/, /Peça 1.*depois segue para C/, /Peça 1.*veio de A/, /Poupou 2 trocas: 3 peças/]) assert.match(text, said);
  });

  it('calls "almost the same" two numbers that read the same', async () => {
    const { compare } = await screen('panel-parts');
    const said = (before: string, now: string, change: number): string => compare('XP', before, now, change).textContent;
    assert.match(said('4,7 k', '4,7 k', 31), /quase igual/);
    assert.match(said('4,6 k', '4,9 k', 300), /melhora/);
    assert.match(said('4,6 k', '4,6 k', 0), /sem mudança/);
  });
});

describe('the other screens', () => {
  it('closes the extra streams of each account by its own limit', async () => {
    const { livesOverLimits } = await screen('economy');
    const over = (max: number[], open: Record<string, 'p1' | 'p2'>, points: Record<string, number> = {}): string[] =>
      livesOverLimits({
        accounts: max.map((one, i) => ({ id: `p${i + 1}`, max: one })),
        openChannelIds: Object.keys(open),
        panels: Object.fromEntries(Object.entries(open).map(([id, accountId]) => [id, { accountId, points: points[id] ?? null }])),
        discoveredChannels: Object.keys(open).map((id) => ({ id, platform: id.split(':')[0], pinned: false })),
      });
    assert.deepEqual(over([2, 2], { 'twitch:a': 'p1', 'kick:b': 'p1', 'twitch:c': 'p2', 'kick:d': 'p2' }), []);
    const second = over([2, 2], { 'twitch:a': 'p1', 'kick:b': 'p1', 'twitch:c': 'p2', 'twitch:e': 'p2', 'kick:d': 'p2' }, { 'twitch:c': 900, 'twitch:e': 5 });
    assert.equal(second.length, 1);
    assert.ok(['twitch:e', 'kick:d'].includes(second[0]));
    const main = over([2, 2], { 'twitch:a': 'p1', 'kick:b': 'p1', 'twitch:c': 'p1', 'twitch:e': 'p1', 'kick:f': 'p2' });
    assert.equal(main.length, 2);
    assert.ok(!main.includes('kick:f'));
    assert.equal(over([4, 2], { 'twitch:a': 'p1', 'twitch:c': 'p2', 'twitch:e': 'p2', 'kick:d': 'p2' }).length, 1);
  });

  it('takes the pictures of the games away in Lives, and says whose each one is', async () => {
    const { PanelStills } = await screen('panel-stills');
    const layer = new FakeElement('div');
    const stills = new PanelStills(layer, { panelPicture: async () => 'data:,' }, () => {});
    const rect = (profileId: string): object => ({ profileId, x: 0, y: 0, width: 10, height: 10, headerHeight: 1 });
    const state = (activeSection: string): object => ({
      activeSection, summaryActive: false, activeGameId: 'valoridle', panelRects: [rect('p1'), rect('p2')],
      config: { profiles: [{ id: 'p1', label: 'Um' }, { id: 'p2', label: 'Dois' }] }, panels: { 'valoridle:p1': { stillAt: 1 }, 'valoridle:p2': { stillAt: 1 } },
    });
    stills.render(state('games'));
    assert.deepEqual(layer.childNodes.map(({ attrs }) => attrs['aria-label'].split(' ')[0]), ['Um', 'Dois']);
    stills.render(state('lives'));
    assert.equal(layer.childNodes.length, 0);
    const app = fs.readFileSync(path.join(__dirname, '../../src/renderer/app.ts'), 'utf8');
    const drawn = app.indexOf('this.stills.render(nextState)');
    assert.ok(drawn > 0 && drawn < app.indexOf('if (isLivesSection)', drawn));
    assert.equal(app.split('this.stills.render(nextState)').length, 2);
  });

  it('changes the unit before the number reads 1.000', async () => {
    const { compactNumber } = await screen('format');
    const read = (value: number): string => compactNumber(value, 'pt-BR').replace(/\s/g, ' ');
    assert.deepEqual([999_949, 999_950, 999_950_000, -999_950].map(read), ['999,9 k', '1,0 M', '1,0 B', '-1,0 M']);
  });

  it('names in its messages only what is written on the screen, with no "(s)"', () => {
    const read = (name: string): string => fs.readFileSync(path.join(__dirname, '../../src', name), 'utf8');
    const words = ['renderer/messages-data.ts', 'shared/messages-data.ts', 'renderer/i18n.ts'].map(read).join('\n');
    assert.deepEqual(words.match(/\((?:s|is|ns)\)/g), null);
    assert.doesNotMatch(words, /Electron/);
    for (const name of ['Conta usada nas lives', 'De quais jogos carregar lives', 'Lives ao mesmo tempo']) assert.ok((read('renderer/lives-view.ts') + read('renderer/index.html')).includes(name), name);
  });
});
