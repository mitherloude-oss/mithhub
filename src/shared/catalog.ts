import type { GameLaunchMode } from './types';

export type GameCatalogCategory = 'idle' | 'global-mmo' | 'web3';

export interface GameAccountRule {
  /** Accounts one person may run at once in the hub; null when we found no rule (not a permission). */
  limit: number | null;
  /** The game's rule in plain words. */
  note: string;
}

/** Ways a game itself pays out: Pix, stablecoins or its own token. */
export type RmtPayout = 'Pix' | 'USDT' | 'USDC' | 'FLOWER' | 'PIXEL';

/** When the account rules below were last read on each game's own terms. */
export const ACCOUNT_RULES_CHECKED_AT = '2026-12-17';

export interface GameCatalogEntry {
  id: string;
  name: string;
  url: string;
  accentColor: string;
  /** Every list the game belongs to. */
  categories: GameCatalogCategory[];
  description: string;
  tags: string[];
  accounts: GameAccountRule;
  /** Only for games that officially let players sell for real money; never for deals made outside the game. */
  rmt?: { payouts: RmtPayout[]; note?: string };
  launchMode?: GameLaunchMode;
  keepBackgroundFps?: boolean;
}

export interface GameCatalog {
  games: GameCatalogEntry[];
  accountRulesCheckedAt: string;
}

/**
 * Curated 1-click catalog of popular browser idle games across BR Idle, Global MMO,
 * and Web3/Wallet ecosystems so users can add only what they play without cluttering
 * the default tab bar.
 */
export const GAME_CATALOG: readonly GameCatalogEntry[] = [
  // Brazilian idle games
  {
    id: 'huntera',
    name: 'Huntera',
    url: 'https://huntera.com.br/',
    accentColor: '#eab308',
    categories: ['idle'],
    description: 'MMORPG idle estilo Tibia com hunts, bestiário, preys e modo econômico (Eco).',
    tags: ['Modo Eco', 'Alertas Discord', 'Tibia-like'],
    rmt: { payouts: ['Pix', 'USDC'], note: 'Só contas premium podem vender.' },
    accounts: {
      limit: 4,
      note: 'Até 4 contas por pessoa. É proibido usar uma para alimentar outra.',
    },
  },
  {
    id: 'pokeidle',
    name: 'PokeIdle',
    url: 'https://pokeidle.io/',
    accentColor: '#ef4444',
    categories: ['idle'],
    description: 'Pokémon idle estilo Poketibia com rotas, shinies, mercado e bônus de lives parceiras.',
    tags: ['BR', 'Lives', 'Multi-conta'],
    rmt: { payouts: ['USDT'] },
    accounts: {
      limit: 4,
      note: 'Até 4 contas por pessoa. O limite também vale para a rede e para o aparelho.',
    },
  },
  {
    id: 'uoidle',
    name: 'UOIdle',
    url: 'https://uoidle.com/',
    accentColor: '#f59e0b',
    categories: ['idle'],
    description: 'Ultima Online em formato idle com classes, skills, dungeons e boss global.',
    tags: ['BR', 'Lives', 'MMO'],
    rmt: { payouts: ['Pix', 'USDC'] },
    accounts: {
      limit: 3,
      note: 'Até 3 contas por pessoa. O limite também vale para a casa e para a conexão de internet.',
    },
  },
  {
    id: 'misterfc',
    name: 'MisterFC',
    url: 'https://misterfc.io/',
    accentColor: '#22c55e',
    categories: ['idle'],
    description: 'Manager de futebol idle brasileiro com ligas, mercado e lives parceiras.',
    tags: ['BR', 'Futebol', 'Lives'],
    accounts: {
      limit: 1,
      note: 'Cada pessoa só pode ter 1 conta principal.',
    },
  },
  {
    id: 'mineidle',
    name: 'MineIdle',
    url: 'https://mineidle.com.br/',
    accentColor: '#f97316',
    categories: ['idle'],
    description: 'RPG idle brasileiro com mineração, arena PvP, mercado e lives parceiras.',
    tags: ['BR', 'RPG', 'Lives'],
    rmt: { payouts: ['Pix'] },
    accounts: {
      limit: 4,
      note: 'Até 4 contas por pessoa. Todas precisam ser vinculadas no Perfil do jogo.',
    },
  },
  {
    id: 'craftidle',
    name: 'CraftIdle',
    url: 'https://craftidle.io/',
    accentColor: '#facc15',
    categories: ['idle', 'web3'],
    description: 'RPG idle de blocos com mina, forja, chefes, castelos de guilda e mercado entre jogadores. Para maiores de 18 anos.',
    tags: ['BR', 'RPG', 'Guildas'],
    rmt: { payouts: ['USDT'] },
    accounts: {
      limit: 4,
      note: 'Até 4 contas por pessoa: a principal e 3 extras, todas vinculadas entre si no jogo.',
    },
  },
  {
    id: 'farmricochet',
    name: 'Farm Ricochet',
    url: 'https://farmricochet.com/play',
    accentColor: '#10b981',
    categories: ['idle', 'web3'],
    description: 'Idle estratégico com ricochete de projéteis, clãs e integração Ronin.',
    tags: ['Web3', 'Ronin', 'Lives'],
    launchMode: 'external',
    keepBackgroundFps: true,
    rmt: { payouts: ['USDC'] },
    accounts: {
      limit: 1,
      note: 'Cada pessoa só pode ter 1 conta.',
    },
  },
  {
    id: 'pokeaway',
    name: 'Poke Away',
    url: 'https://pokeaway.online/game',
    accentColor: '#14b8a6',
    categories: ['idle'],
    description: 'Pokémon idle cooperativo em party de até 4 treinadores com bônus de lives.',
    tags: ['BR', 'Lives', 'Party 4×'],
    accounts: {
      limit: 4,
      note: 'Até 4 contas por pessoa.',
    },
  },
  {
    id: 'pokeafk',
    name: 'PokeAFK',
    url: 'https://pokeafk.io/',
    accentColor: '#3b82f6',
    categories: ['idle'],
    description: 'MMO idle estilo Pokémon GBA com caçadas automáticas e capturas.',
    tags: ['BR', 'Pokémon', 'Multi-conta'],
    rmt: { payouts: ['USDT'] },
    accounts: {
      limit: 4,
      note: 'Até 4 contas por pessoa e por rede ao mesmo tempo.',
    },
  },
  {
    id: 'pokehunt',
    name: 'PokeHunt',
    url: 'https://pokehunt.com.br/',
    accentColor: '#a855f7',
    categories: ['idle'],
    description: 'Pokémon idle de navegador com caçadas e coleção.',
    tags: ['BR', 'Pokémon', 'Idle'],
    rmt: { payouts: ['Pix', 'USDC', 'USDT'] },
    accounts: {
      limit: 4,
      note: 'Até 4 contas por pessoa, que podem jogar ao mesmo tempo.',
    },
  },
  {
    id: 'pokemoonidle',
    name: 'PokeMoon Idle',
    url: 'https://idlepokemoon.com.br/login',
    accentColor: '#c084fc',
    categories: ['idle'],
    description: 'Pokémon idle brasileiro de navegador com progressão contínua e mercado.',
    tags: ['BR', 'Pokémon', 'Idle'],
    accounts: {
      limit: 3,
      note: 'Pode ter várias contas, com até 3 conectadas ao mesmo tempo.',
    },
  },
  {
    id: 'digitalfrontier',
    name: 'Digital Frontier Idle',
    url: 'https://play.digitalfrontieridle.com/',
    accentColor: '#f59e0b',
    categories: ['idle'],
    description: 'Idle de Digimon feito por fãs, com mercado entre jogadores, guildas e World Bosses.',
    tags: ['BR', 'Digimon', 'Mercado'],
    rmt: { payouts: ['Pix'] },
    accounts: {
      limit: 1,
      note: 'Cada pessoa só pode ter 1 conta.',
    },
  },
  {
    id: 'valoridle',
    name: 'ValorIdle',
    url: 'https://valoridle.com.br/',
    accentColor: '#f43f5e',
    categories: ['idle'],
    description: 'RPG idle brasileiro de navegador com progressão contínua.',
    tags: ['BR', 'RPG', 'Idle'],
    accounts: {
      limit: 4,
      note: 'Até 4 contas por casa (rede). Usar várias contas para ganhar vantagem continua proibido.',
    },
  },
  {
    id: 'elementalidle',
    name: 'Elemental Idle',
    url: 'https://elementalidle.com/',
    accentColor: '#06b6d4',
    categories: ['idle'],
    description:
      'RPG idle elemental de navegador com progressão passiva e combate. Em pré-registro: ainda não abriu.',
    tags: ['Pré-registro', 'RPG', 'Idle'],
    accounts: {
      limit: 3,
      note: 'Até 3 contas por pessoa: a principal e 2 alternativas.',
    },
  },

  // Idle games from abroad
  {
    id: 'milkywayidle',
    name: 'Milky Way Idle',
    url: 'https://www.milkywayidle.com/',
    accentColor: '#38bdf8',
    categories: ['idle', 'global-mmo'],
    description: 'Idle MMO estilo RuneScape com economia aberta, profissões e combate em grupo.',
    tags: ['MMO', 'Mercado', 'Leve'],
    accounts: {
      limit: 1,
      note: 'Cada pessoa só pode ter 1 conta.',
    },
  },
  {
    id: 'idlemmo',
    name: 'IdleMMO',
    url: 'https://web.idle-mmo.com/',
    accentColor: '#818cf8',
    categories: ['idle', 'global-mmo'],
    description: 'RPG idle multiplayer com guildas, world bosses, dungeons e mercado de jogadores.',
    tags: ['MMO', 'Guildas', 'Bosses'],
    accounts: {
      limit: 1,
      note: 'Cada pessoa só pode ter 1 conta. Criar outra leva à suspensão.',
    },
  },
  {
    id: 'melvoridle',
    name: 'Melvor Idle',
    url: 'https://melvoridle.com/',
    accentColor: '#14b8a6',
    categories: ['idle'],
    description: 'Idle RPG profundo inspirado em RuneScape (Jagex) com dezenas de skills e dungeons.',
    tags: ['RPG', 'Skills', 'Clássico'],
    accounts: {
      limit: null,
      note: 'Não encontramos uma regra sobre várias contas. Confirme no jogo antes de usar mais de uma.',
    },
  },
  {
    id: 'idleon',
    name: 'Legends of IdleOn',
    url: 'https://www.legendsofidleon.com/ytGl5oc/',
    accentColor: '#f59e0b',
    categories: ['idle', 'global-mmo'],
    description: 'MMO idle em pixel art onde toda sua família de personagens farma em paralelo.',
    tags: ['MMO', 'Pixel Art', 'Multi-char'],
    accounts: {
      limit: null,
      note: 'Não encontramos uma regra sobre várias contas. Confirme no jogo antes de usar mais de uma.',
    },
  },

  // Not idle, listed for convenience
  {
    id: 'simplemmo',
    name: 'SimpleMMO',
    url: 'https://web.simple-mmo.com/',
    accentColor: '#60a5fa',
    categories: ['global-mmo'],
    description: 'MMORPG de texto leve com exploração, guildas, PvP e comércio.',
    tags: ['Text MMO', 'Ultra leve'],
    accounts: {
      limit: 1,
      note: 'Pode ter até 3 contas, mas não jogar com mais de 1 ao mesmo tempo no mesmo aparelho.',
    },
  },
  {
    id: 'torncity',
    name: 'Torn City',
    url: 'https://www.torn.com/',
    accentColor: '#94a3b8',
    categories: ['global-mmo'],
    description: 'Clássico MMORPG de navegador de estratégia, facções, empresas e economia.',
    tags: ['Clássico', 'Economia', 'Leve'],
    accounts: {
      limit: 1,
      note: 'Cada pessoa só pode ter 1 conta.',
    },
  },
  {
    id: 'pixels',
    name: 'Pixels',
    url: 'https://play.pixels.xyz/',
    accentColor: '#a855f7',
    categories: ['web3', 'global-mmo'],
    description: 'MMO social de fazenda e crafting na rede Ronin com economia aberta.',
    tags: ['Web3', 'Ronin', 'Chrome/Edge'],
    launchMode: 'external',
    rmt: { payouts: ['PIXEL'] },
    accounts: {
      limit: 1,
      note: 'Pode ter várias contas, mas só 1 conectada por vez.',
    },
  },
  {
    id: 'sunflowerland',
    name: 'Sunflower Land',
    url: 'https://sunflower-land.com/play/',
    accentColor: '#84cc16',
    categories: ['web3'],
    description: 'Simulador de fazenda e crafting Web3 na Polygon com comércio entre jogadores.',
    tags: ['Web3', 'Polygon', 'Chrome/Edge'],
    launchMode: 'external',
    rmt: { payouts: ['FLOWER'] },
    accounts: {
      limit: 1,
      note: 'Cada pessoa só pode ter 1 conta, com 1 fazenda.',
    },
  },
];

/** Accounts one person may use in a known game, per its own rules. */
export function accountLimitFor(gameId: string): number | undefined {
  return GAME_CATALOG.find((entry) => entry.id === gameId)?.accounts.limit ?? undefined;
}
