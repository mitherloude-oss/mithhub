import type { PokeIdleProfileView } from '../shared/pokeidle.js';
import type { GameConfig, ProfileId, ViewerStateSnapshot } from '../shared/types.js';
import type { ValorIdleSummary } from '../shared/valoridle.js';
import { formatCompactNumber, POKE_TONES, type Tone } from './eco-views.js';
import { getEcoTranslations } from './eco-i18n.js';
import { L } from './messages.js';

export interface AccountLine {
  tone: Tone;
  status: string;
  facts: string[];
  /** Shortest useful number, for the sidebar. */
  rate: string;
}

/** What one account is doing now, in the words used by the sidebar and the home screen. */
export function describeAccount(state: ViewerStateSnapshot, game: GameConfig, profileId: ProfileId): AccountLine {
  const plain = (tone: Tone, status: string): AccountLine => ({ tone, status, facts: [], rate: '' });
  if (game.launchMode === 'external') return plain('neutral', L`Abre no navegador`);
  const panel = state.panels[`${game.id}:${profileId}`];
  if (!panel) return plain('neutral', L`Fechado`);
  if (panel.isCrashed) return plain('danger', L`Travou`);
  if (panel.errorText) return plain('danger', L`Não carregou`);
  const poke = game.id === 'pokeidle' ? state.pokeIdleSummary.profiles[profileId] : undefined;
  if (poke) return pokeAccount(state, poke, game.goalByProfile?.[profileId] === 'shiny');
  const valor = game.id === 'valoridle' ? state.valorIdle.profiles[profileId] : undefined;
  if (valor) return valorAccount(valor);
  return panel.isLoading ? plain('neutral', L`Abrindo`) : plain('ok', L`Aberto`);
}

/** The whole game in one line: "3 de 4 caçando · 154,2 M XP/h". */
export function describeGame(state: ViewerStateSnapshot, game: GameConfig): string {
  if (game.launchMode === 'external') return L`Abre no navegador`;
  const total = game.profileIds.length;
  const open = game.profileIds.filter((id) => state.panels[`${game.id}:${id}`]);
  if (open.length === 0) return L`Fechado`;
  if (game.id === 'pokeidle') {
    const hunting = open.map((id) => state.pokeIdleSummary.profiles[id]).filter((data) => data?.status === 'hunting');
    const xp = hunting.reduce((sum, data) => sum + (data.session?.trainerXpPerHour ?? 0), 0);
    return [L`${hunting.length} de ${total} caçando`, xp > 0 ? `${formatCompactNumber(xp)} XP/h` : ''].filter(Boolean).join(' · ');
  }
  const xp = game.id === 'valoridle' ? open.reduce((sum, id) => sum + (state.valorIdle.profiles[id]?.xpPerMinute ?? 0), 0) : 0;
  return [total === 1 ? L`Aberto` : L`${open.length} de ${total} abertas`, xp > 0 ? `${formatCompactNumber(xp)} XP/min` : ''].filter(Boolean).join(' · ');
}

function pokeAccount(state: ViewerStateSnapshot, data: PokeIdleProfileView, shiny: boolean): AccountLine {
  const t = getEcoTranslations(state.config.language ?? 'pt-BR');
  const session = data.status === 'hunting' ? data.session : null;
  const trainer = session ? formatCompactNumber(session.trainerXpPerHour) : '';
  const pokemon = session ? formatCompactNumber(session.pokemonXpPerHour) : '';
  const shinies = data.session ? data.session.shiniesCaught : 0;
  const facts = [
    data.nick,
    data.level !== null ? L`Nv ${data.level.toLocaleString(t.locale)}` : null,
    data.huntName,
    session && trainer === pokemon ? `${trainer} XP/h` : null,
    session && trainer !== pokemon ? `${L`XP treinador/h`} ${trainer} · ${L`XP Pokémon/h`} ${pokemon}` : null,
    session
      ? session.profitPerHour !== null
        ? `${L`Lucro/h`} ${formatCompactNumber(session.profitPerHour)}`
        : `${L`Ouro bruto/h`} ${formatCompactNumber(session.goldPerHour)}`
      : null,
  ];
  return {
    tone: data.humanCheck ? 'danger' : POKE_TONES[data.status],
    status: data.humanCheck ? L`Pede verificação` : t.poke.statuses[data.status],
    facts: facts.filter((fact): fact is string => Boolean(fact)),
    rate: shiny ? (data.session ? (shinies === 1 ? L`1 shiny` : L`${shinies} shinies`) : '') : session ? `${trainer}/h` : '',
  };
}

function valorAccount(save: ValorIdleSummary): AccountLine {
  return {
    tone: 'ok',
    status: L`Fase ${save.stage}`,
    facts: [
      L`fronteira ${save.frontier}`,
      `${formatCompactNumber(save.xpPerMinute)} XP/min`,
      L`mochila ${save.items}/${save.itemCap}`,
    ],
    rate: `${formatCompactNumber(save.xpPerMinute)}/min`,
  };
}
