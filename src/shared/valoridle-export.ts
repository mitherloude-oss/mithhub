import { VALOR_DATA, type ValorData } from './valoridle-data';

/** One listing read from the game's Market screen. The seller's name never leaves the page. */
export interface ValorMarketRow {
  /** The game's own id for the listing. */
  id: string;
  /** Who sells, as a number (sellerMark in valor-market.ts). */
  by: number;
  /** Potential of a hero; 0 for the rest. */
  pot: number;
  kind: 'hero' | 'item' | 'other';
  name: string;
  r: number;
  info: string;
  lines: string[];
  /** Hero attributes in the order of the game: attack, defense, attack speed, movement, critical, support. */
  bars: number[];
  price: number;
  cur: 'dia' | 'gold';
  mode: 'compra' | 'leilao';
  mine: boolean;
}

export interface ValorCopyReport {
  items: number;
  heroes: number;
  market: number;
  chars: number;
}

type Dict = Record<string, unknown>;
const dict = (value: unknown): Dict => (value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Dict) : {});
const list = (value: unknown): Dict[] => (Array.isArray(value) ? value.map(dict) : []);
const num = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
const br = (value: number, digits = 0): string => value.toLocaleString('pt-BR', { maximumFractionDigits: digits });
const STATS = ['atk', 'def', 'as', 'ms', 'crit', 'sup'];

/** Runs inside the page: the listings drawn on the Market screen, without the sellers' names. */
export function readValorMarket(root: ParentNode): ValorMarketRow[] {
  const price = (text: string): number => {
    const match = /([\d.,]+)\s*(K|M|B|mil|mi|bi)?/i.exec(text.trim());
    if (!match) return 0;
    const scale: Record<string, number> = { k: 1e3, mil: 1e3, m: 1e6, mi: 1e6, b: 1e9, bi: 1e9 };
    return Math.round(Number(match[1].replace(/\./g, '').replace(',', '.')) * (scale[(match[2] ?? '').toLowerCase()] ?? 1));
  };
  return Array.from(root.querySelectorAll('button.mkc'))
    .slice(0, 1500)
    .map((card) => {
      const cost = card.querySelector('.mkc-p .mk-cur');
      const info = (Array.from(card.querySelectorAll('.mkc-n small')).pop()?.textContent ?? '').trim();
      const lines: string[] = [''];
      for (const node of Array.from(card.querySelector('.mkc-l')?.childNodes ?? [])) {
        if (node.nodeName === 'BR') lines.push('');
        else lines[lines.length - 1] += node.textContent ?? '';
      }
      const bars = Array.from(card.querySelectorAll('.mkc-b i')).map((el) => Number(/\d+/.exec(el.textContent ?? '')?.[0] ?? 0));
      const hero = bars.length > 0;
      let by = 7;
      for (const letter of (card.querySelector('.mkc-s')?.firstChild?.textContent ?? '').trim()) by = (Math.imul(by, 31) + (letter.codePointAt(0) ?? 0)) | 0;
      const other = card.classList.contains('mkc-fr') || info === 'Pet';
      return {
        id: card.getAttribute('data-id') ?? '',
        by,
        pot: Number(card.querySelector('.mkc-pot b')?.textContent ?? 0) || 0,
        kind: other ? ('other' as const) : hero ? ('hero' as const) : ('item' as const),
        name: (card.querySelector('.mkc-n b')?.textContent ?? '').trim(),
        r: Number(/(?:^|\s)r(\d)(?:\s|$)/.exec(card.className)?.[1] ?? 0),
        info,
        lines: lines.map((line) => line.trim()).filter(Boolean),
        bars,
        price: price(cost?.textContent ?? ''),
        cur: cost?.classList.contains('dia') ? ('dia' as const) : ('gold' as const),
        mode: card.querySelector('.mkc-auc') ? ('leilao' as const) : ('compra' as const),
        mine: card.classList.contains('mine'),
      };
    });
}

/** Names and texts of the game in use: the ones that came with the app, or newer ones read from the game. */
let D: ValorData = VALOR_DATA;

export const valorDataBuild = (): string => D.build;

/** Takes a list read from a newer game version; false, and nothing changes, when it is not complete. */
export function useValorData(text: string): boolean {
  try {
    const data = JSON.parse(text) as ValorData;
    const same = (Object.keys(VALOR_DATA) as Array<keyof ValorData>).every((key) => {
      const [now, then] = [data[key], VALOR_DATA[key]];
      return typeof now === typeof then && Array.isArray(now) === Array.isArray(then) && Object.keys(now).length > 0;
    });
    if (!same || !data.agents.every((hero) => typeof hero.name === 'string' && Array.isArray(hero.abilities))) return false;
    D = data;
    return true;
  } catch {
    return false;
  }
}

/** Recommended power of the boss at this stage (9, 19, 29...); null past the stages the list knows. */
export const valorBossPower = (stage: number): number | null => D.bossPower[Math.floor(stage / 10)] ?? null;

export function valorStageName(stage: number): string {
  const difficulty = D.difficulties[Math.floor(stage / 200)] ?? `Dificuldade ${Math.floor(stage / 200) + 1}`;
  return `${difficulty} · Mundo ${Math.floor((stage % 200) / 10) + 1} · Fase ${(stage % 10) + 1}`;
}

const rarity = (r: unknown): string => D.rarities[num(r)] ?? `raridade ${num(r)}`;
const agent = (a: unknown): { name: string; role: string } => D.agents[num(a)] ?? { name: `Herói nº ${num(a)} (novo)`, role: 'função desconhecida' };

function itemText(item: Dict): string {
  const rf = num(item.rf);
  const bonus = D.refine[rf] ?? 0;
  const lines: string[] = [];
  for (const [key, value] of Object.entries(dict(item.st))) lines.push(`+${Math.round(num(value) * (1 + bonus))} ${D.stats[key] ?? key}`);
  for (const [key, value] of Object.entries(dict(item.md))) {
    const [name, percent, negative] = D.mods[key] ?? [key, 1, 0];
    lines.push(percent ? `${negative ? '-' : '+'}${br(num(value) * (1 + bonus / 2) * 100, 1)}% ${name}` : `+${num(value)} ${name}`);
  }
  for (const line of list(item.idl)) lines.push((D.idols[String(line.k)] ?? `${String(line.k)} {v}`).replace('{v}', `${br(num(line.v) * (1 + bonus / 2) * 100, 1)}%`));
  if (item.uq) lines.push('efeito único');
  const [name, set] = D.items[String(item.nm)] ?? [String(item.nm), ''];
  return `#${num(item.id)} ${name}${rf ? ` +${rf}` : ''} | ${D.slots[String(item.s)] ?? String(item.s)} | ${rarity(item.r)}${set ? ` | conjunto ${D.sets[set]?.name ?? set}` : ''} | ${lines.join(', ')}`;
}

function heroText(hero: Dict): string {
  const { name, role } = agent(hero.a);
  const bars = Array.isArray(hero.b) ? hero.b : [];
  return `#${num(hero.id)} ${name} | ${role} | ${rarity(hero.r)} | nível ${num(hero.lv)} | ${STATS.map((key, i) => `${D.stats[key]} ${num(bars[i])}`).join(', ')}`;
}

/** Everything another AI needs to study the account, in one text. No account id, nickname, guild or seller in it. */
export function valorContext(saveText: string, market: readonly ValorMarketRow[], now: number, build: string | null): { text: string; report: ValorCopyReport } | null {
  let save: Dict;
  try {
    save = dict(JSON.parse(saveText));
  } catch {
    return null;
  }
  if (!Array.isArray(save.heroes) || !Array.isArray(save.items) || !Array.isArray(save.party)) return null;
  const heroes = list(save.heroes);
  const items = list(save.items);
  const byItem = new Map(items.map((item) => [item.id, item]));
  const party = save.party.map((id) => heroes.find((hero) => hero.id === id)).filter((hero): hero is Dict => Boolean(hero));
  const prog = dict(save.prog);
  const stats = dict(save.stats);
  const pets = dict(save.pets);
  const petText = (key: unknown): string => {
    const pet = dict(pets[String(key)]);
    if (!pet.sp) return 'nenhum';
    const lines = Array.isArray(pet.ln) ? pet.ln.map((line) => D.petLines[String(line)]?.[num(pet.r)] ?? String(line)) : [];
    return `${D.petNames[String(pet.sp)] ?? String(pet.sp)} ${rarity(pet.r)} (${lines.join(', ')})`;
  };
  const out: string[] = [];
  const add = (...lines: string[]): void => void out.push(...lines);

  add(
    '# Análise da minha conta no VALOR IDLE',
    '',
    'Você é especialista em jogos idle. Analise a minha conta com os dados abaixo e responda em português, curto e direto.',
    '',
    '## O que eu quero',
    '1. A melhor equipe de 5 heróis para PvE (farm de XP e chefe da fronteira) com o que eu já tenho.',
    '2. As trocas, uma por linha: herói · espaço: sai X (#id), entra Y (#id), e por quê.',
    '3. As 2 habilidades de cada herói, na ordem.',
    '4. Heróis e itens que posso vender e os que devo guardar.',
    '5. Do mercado, só o que melhora a equipe, com o preço e quem usaria.',
    'Use apenas o que está na lista. Se faltar um dado, diga qual; não invente números.',
    '',
    '## Regras do jogo',
    '- Equipe de 5 heróis, um de cada personagem. Cada herói usa 2 habilidades, 6 itens (um por espaço) e 1 pet.',
    '- Espaços: ' + Object.values(D.slots).join(', ') + '. Um item só pode estar em um herói.',
    '- Raridades, da pior para a melhor: ' + D.rarities.join(', ') + '.',
    '- O Poder da tela não é um bom critério: ele não considera qual habilidade o herói usa nem quem aproveita cada atributo. O botão "Equipar melhores itens" do jogo usa o Poder.',
    '- O que costuma servir: DPS usa ataque, crítico e velocidade de ataque; tanque usa defesa; curandeiro, amplificador e supressor usam suporte e defesa.',
    '- XP cai em fases a mais de 30 da fronteira (até 30% do normal, a 150 ou mais de distância). As fases de final 10 são de chefe.',
    `- Refino: +1 a +9 soma ${D.refine.slice(1).map((value) => `${Math.round(value * 100)}%`).join(', ')} aos atributos. Os valores dos itens abaixo já contam o refino.`,
    '- Herói novo entra no nível dele: compare também no nível igual ao da equipe, porque ele sobe.',
    '',
    '## Conta',
    `- Fase agora: ${valorStageName(num(prog.cur))}. Fronteira: ${valorStageName(num(prog.max))}.`,
    `- Ganho medido pelo jogo: ${br(num(stats.xpRate) * 60)} XP/min e ${br(num(stats.goldRate) * 60)} de ouro/min.`,
    `- Ouro ${br(num(save.gold))}, fragmentos de refino ${br(num(save.frag))}.`,
    `- Mochila ${items.length}/${num(save.invCap)}, heróis ${heroes.length}/${num(save.heroCap)}. VIP ${num(save.vipEnd) > now ? 'ativo' : 'desligado'}.`,
    '',
    '## Equipe de hoje',
  );
  for (const hero of party) {
    const info = D.agents[num(hero.a)];
    const chosen = (Array.isArray(hero.ab) ? hero.ab : []).map((index) => info?.abilities[num(index)]?.[0] ?? `habilidade ${num(index) + 1}`);
    add('', `### ${heroText(hero)}`, `- Habilidades em uso: ${chosen.join(' e ')}`, `- Pet: ${petText(hero.pt)}`);
    const worn = dict(hero.eq);
    for (const [slot, name] of Object.entries(D.slots)) {
      const item = byItem.get(worn[slot]);
      add(item ? `- ${itemText(item)}` : `- ${name}: vazio`);
    }
  }
  if (party.length === 0) add('Nenhum herói na equipe.');

  const order = (a: Dict, b: Dict): number => num(b.r) - num(a.r) || num(b.lv) - num(a.lv);
  const reserve = heroes.filter((hero) => !party.includes(hero)).sort(order);
  add('', `## Heróis da reserva (${reserve.length})`, ...reserve.map((hero) => `- ${heroText(hero)}${hero.nw === true ? ' | NOVO' : ''}`));
  const used = new Set(party.flatMap((hero) => Object.values(dict(hero.eq))));
  const free = items.filter((item) => !used.has(item.id)).sort((a, b) => String(a.s).localeCompare(String(b.s)) || order(a, b));
  add('', `## Itens fora da equipe (${free.length})`, ...free.map((item) => `- ${itemText(item)}${item.nw === true ? ' | NOVO' : ''}${item.eq ? ' | com um herói da reserva' : ''}`));
  const worn = new Set(heroes.map((hero) => hero.pt).filter(Boolean));
  const loose = Object.keys(pets).filter((key) => !worn.has(key));
  if (loose.length > 0) add('', `## Pets livres (${loose.length})`, ...loose.map((key) => `- ${petText(key)}`));

  const offers = market.filter((row) => !row.mine && row.price > 0);
  add('', `## Mercado (${offers.length} anúncios que estavam na tela)`);
  if (offers.length === 0) add('Nenhum: o Mercado não estava aberto.');
  for (const row of offers) {
    const bars = row.bars.length === 6 ? STATS.map((key, i) => `${D.stats[key]} ${row.bars[i]}`).join(', ') : row.lines.join(', ');
    add(`- ${row.name} | ${row.info}${row.kind === 'other' ? '' : ` | ${rarity(row.r)}`} | ${bars} | ${row.mode === 'leilao' ? 'leilão, lance de' : 'compra por'} ${br(row.price)} ${row.cur === 'dia' ? 'diamantes' : 'de ouro'}`);
  }

  // Only the characters in the lists: the others would just make the text longer.
  const names = new Set([...heroes.map((hero) => agent(hero.a).name), ...offers.filter((row) => row.kind === 'hero').map((row) => row.name)]);
  add('', '## Habilidades', `Números de um herói Lendário de nível 100 com 90 em tudo, só para comparar.${build && build !== D.build ? ' O jogo foi atualizado depois desta lista: confira no jogo se algo mudou.' : ''}`);
  for (const info of D.agents.filter(({ name }) => names.has(name))) {
    add('', `### ${info.name} (${info.role})`, ...(info.passive ? [`- Passiva, ${info.passive}`] : []), ...info.abilities.map(([name, cooldown, text]) => `- ${name} (recarga ${cooldown}s): ${text}`));
  }
  add('', '## Conjuntos (peças do mesmo conjunto no mesmo herói)');
  for (const set of Object.values(D.sets)) add(`- ${set.name}, para ${set.use}: ${set.tiers.map(([pieces, bonus]) => `${pieces} peças: ${bonus}`).join(' | ')}`);
  const text = out.join('\n');
  return { text, report: { items: items.length, heroes: heroes.length, market: offers.length, chars: text.length } };
}

/** Names of the game in use, for what is shown outside the text above. */
export const valorRarityName = (r: unknown): string => rarity(r);
export const valorHeroRole = (a: unknown): string => agent(a).role;
export const valorHeroName = (a: unknown): string => agent(a).name;
export const valorAbilityNames = (a: unknown, chosen: readonly number[]): string[] => chosen.flatMap((i) => D.agents[num(a)]?.abilities[i]?.[0] ?? []);
export const valorPetName = (species: unknown): string => D.petNames[String(species)] ?? String(species);

/** Name, rarity and bonus of a pet of the save; empty when there is none. */
export function valorPetText(value: unknown): string {
  const pet = dict(value);
  if (!pet.sp) return '';
  const lines = Array.isArray(pet.ln) ? pet.ln.map((line) => D.petLines[String(line)]?.[num(pet.r)] ?? String(line)) : [];
  return `${D.petNames[String(pet.sp)] ?? String(pet.sp)} ${rarity(pet.r)} (${lines.join(', ')})`;
}
export const valorItemName = (nm: unknown): string => D.items[String(nm)]?.[0] ?? String(nm);
export const valorSlotName = (slot: unknown): string => D.slots[String(slot)] ?? String(slot);
