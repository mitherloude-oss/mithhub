import type { PokeIdleDropId, PokeIdleStatus } from '../shared/pokeidle.js';
import type { AppLanguage } from '../shared/types.js';

export interface EcoTranslations {
  locale: string;
  summaryBtn: string;
  summaryExitBtn: string;
  summaryBtnTitle: string;
  openPanel: string;
  turnOnEco: string;
  ecoOff: string;
  noData: string;
  profiles: string;
  account: string;
  status: string;
  huntingNow: string;
  xpNow: string;
  lootNow: string;
  profitNow: string;
  goldTotal: string;
  sessionXp: string;
  sessionLoot: string;
  kills: string;
  stamina: string;
  freeHunt: string;
  backpack: string;
  levelXp: string;
  wallet: string;
  freeCapacity: (oz: string) => string;
  lootAll: string;
  alertsAll: string;
  noLoot: string;
  noAlerts: string;
  stoppedFor: (time: string) => string;
  since: (time: string) => string;
  supplies: string;
  poke: {
    statuses: Record<PokeIdleStatus, string>;
    trainerXpH: string;
    pokemonXpH: string;
    goldH: string;
    captures: string;
    shinies: string;
    session: string;
    drops: string;
    dropsAll: string;
    noDrops: string;
    noDropsProfile: string;
    averageNote: string;
    dropNames: Record<PokeIdleDropId, string>;
  };
  mfc: {
    connected: string;
    trialActive: string;
    connecting: string;
    auth: string;
    superseded: string;
    error: string;
    online: (n: string) => string;
    refresh: string;
    coins: string;
    diamonds: string;
    gems: string;
    starters: string;
    formation: string;
    squad: string;
    athletes: (n: number) => string;
    fusions: (n: number) => string;
    elo: string;
    record: string;
    today: string;
    president: string;
    division: string;
    results: string;
    trialCoins: (n: string) => string;
    trialStopped: string;
    noResults: string;
    win: string;
    draw: string;
    loss: string;
    prospects: string;
    prospectsHint: string;
    moreProspects: (n: number) => string;
    training: string;
    slots: (used: number, total: number) => string;
    noTraining: string;
    hq: string;
    building: string;
    noBuilding: string;
    maintenance: string;
    maintenanceOk: string;
    maintenanceSuspended: string;
    maintenanceDue: (cost: string) => string;
    ready: string;
    alerts: string;
  };
}

const PT: EcoTranslations = {
  locale: 'pt-BR',
  summaryBtn: 'Resumo',
  summaryExitBtn: 'Ver painéis',
  summaryBtnTitle: 'Junta todos os perfis deste jogo em uma tela só',
  openPanel: 'Ver painel',
  turnOnEco: 'Ligar Eco',
  ecoOff: 'Eco desligado',
  noData: 'Sem dados ainda',
  profiles: 'Perfis',
  account: 'Conta',
  status: 'Situação',
  huntingNow: 'Caçando agora',
  xpNow: 'XP / h agora',
  lootNow: 'Loot / h agora',
  profitNow: 'Profit / h agora',
  goldTotal: 'Gold somado',
  sessionXp: 'XP contado',
  sessionLoot: 'Loot contado',
  kills: 'Kills',
  stamina: 'Stamina',
  freeHunt: 'Hunt grátis',
  backpack: 'Mochila',
  levelXp: 'Próximo level',
  wallet: 'Gold',
  freeCapacity: (oz) => `${oz} oz livres`,
  lootAll: 'Loot de todos os perfis',
  alertsAll: 'Alertas de todos os perfis',
  noLoot: 'Nenhum loot contado ainda.',
  noAlerts: 'Nenhum alerta por enquanto.',
  stoppedFor: (time) => `há ${time}`,
  since: (time) => `em ${time}`,
  supplies: 'Supplies',
  poke: {
    statuses: {
      hunting: 'Caçando',
      stopped: 'Parado',
      city: 'Fora de hunt',
      waiting: 'Aguardando dados',
    },
    trainerXpH: 'XP treinador / h',
    pokemonXpH: 'XP pokémon / h',
    goldH: 'Gold / h',
    captures: 'Capturas',
    shinies: 'Shiny vistos / pegos',
    session: 'Sessão',
    drops: 'Drops raros',
    dropsAll: 'Drops raros de todos os perfis',
    noDrops: 'Nenhum drop raro nas sessões atuais.',
    noDropsProfile: 'nenhum',
    averageNote:
      'Os valores por hora são a média da sessão do jogo. Só entram no total os perfis que estão caçando.',
    dropNames: {
      bossTokens: 'Boss Token',
      fragChave: 'Fragmento de chave',
      fragShiny: 'Fragmento de Shiny Stone',
      fragBicicleta: 'Fragmento de bicicleta',
      ossoSacrificio: 'Osso de sacrifício',
      fragMega: 'Fragmento de Mega Stone',
      fragMegaShiny: 'Fragmento de Mega Shiny Stone',
      tmPeca: 'Peça de TM',
      tmPecaAoe: 'Peça de TM em área',
      ticketMistico: 'Ticket místico',
      ticketSafari: 'Ticket Safari',
      fragOvoShiny: 'Fragmento de ovo shiny',
    },
  },
  mfc: {
    connected: 'Na sede',
    trialActive: 'Na várzea',
    connecting: 'Conectando ao MisterFC...',
    auth: 'Login necessário',
    superseded: 'Aberto em outra aba',
    error: 'Erro de conexão',
    online: (n) => `${n} online`,
    refresh: 'Atualizar',
    coins: 'Coins',
    diamonds: 'Diamantes',
    gems: 'Gemas',
    starters: 'Média dos titulares',
    formation: 'Formação',
    squad: 'Elenco',
    athletes: (n) => `${n} atletas`,
    fusions: (n) => `${n} ${n === 1 ? 'fusão pronta' : 'fusões prontas'}`,
    elo: 'Liga (ELO)',
    record: 'V-E-D',
    today: 'Jogos hoje',
    president: 'Presidente',
    division: 'Divisão',
    results: 'Últimos jogos da várzea',
    trialCoins: (n) => `+${n} na várzea`,
    trialStopped: 'Parado',
    noResults: 'Sem placares recentes na várzea.',
    win: 'V',
    draw: 'E',
    loss: 'D',
    prospects: 'Revelados aguardando proposta',
    prospectsHint: 'Ninguém revelado por enquanto.',
    moreProspects: (n) => `e mais ${n}`,
    training: 'Centro de Treinamento',
    slots: (used, total) => `${used}/${total} vagas`,
    noTraining: 'Ninguém treinando agora.',
    hq: 'Sede',
    building: 'Obra',
    noBuilding: 'Nenhuma',
    maintenance: 'Manutenção',
    maintenanceOk: 'Em dia',
    maintenanceSuspended: 'Suspensa',
    maintenanceDue: (cost) => `Pendente: ${cost} Coins`,
    ready: 'Pronto!',
    alerts: 'Alertas recentes',
  },
};

const EN: EcoTranslations = {
  locale: 'en-US',
  summaryBtn: 'Summary',
  summaryExitBtn: 'Show panels',
  summaryBtnTitle: 'Brings every profile of this game together on one screen',
  openPanel: 'View panel',
  turnOnEco: 'Turn Eco on',
  ecoOff: 'Eco is off',
  noData: 'No data yet',
  profiles: 'Profiles',
  account: 'Account',
  status: 'Status',
  huntingNow: 'Hunting now',
  xpNow: 'XP / h now',
  lootNow: 'Loot / h now',
  profitNow: 'Profit / h now',
  goldTotal: 'Combined gold',
  sessionXp: 'XP counted',
  sessionLoot: 'Loot counted',
  kills: 'Kills',
  stamina: 'Stamina',
  freeHunt: 'Free hunt',
  backpack: 'Backpack',
  levelXp: 'Next level',
  wallet: 'Gold',
  freeCapacity: (oz) => `${oz} oz free`,
  lootAll: 'Loot from all profiles',
  alertsAll: 'Alerts from all profiles',
  noLoot: 'No loot counted yet.',
  noAlerts: 'No alerts so far.',
  stoppedFor: (time) => `for ${time}`,
  since: (time) => `in ${time}`,
  supplies: 'Supplies',
  poke: {
    statuses: {
      hunting: 'Hunting',
      stopped: 'Stopped',
      city: 'Not hunting',
      waiting: 'Waiting for data',
    },
    trainerXpH: 'Trainer XP / h',
    pokemonXpH: 'Pokémon XP / h',
    goldH: 'Gold / h',
    captures: 'Catches',
    shinies: 'Shiny seen / caught',
    session: 'Session',
    drops: 'Rare drops',
    dropsAll: 'Rare drops from all profiles',
    noDrops: 'No rare drops in the current sessions.',
    noDropsProfile: 'none',
    averageNote:
      'Hourly values are the average of the in-game session. Only profiles that are hunting count towards the totals.',
    dropNames: {
      bossTokens: 'Boss Token',
      fragChave: 'Key Fragment',
      fragShiny: 'Shiny Stone Fragment',
      fragBicicleta: 'Bicycle Fragment',
      ossoSacrificio: 'Sacrifice Bone',
      fragMega: 'Mega Stone Fragment',
      fragMegaShiny: 'Mega Shiny Stone Fragment',
      tmPeca: 'TM Disk Piece',
      tmPecaAoe: 'AoE TM Disk Piece',
      ticketMistico: 'Mystic Ticket',
      ticketSafari: 'Safari Ticket',
      fragOvoShiny: 'Shiny Egg Fragment',
    },
  },
  mfc: {
    connected: 'At the HQ',
    trialActive: 'On trial',
    connecting: 'Connecting to MisterFC...',
    auth: 'Login required',
    superseded: 'Open in another tab',
    error: 'Connection error',
    online: (n) => `${n} online`,
    refresh: 'Refresh',
    coins: 'Coins',
    diamonds: 'Diamonds',
    gems: 'Gems',
    starters: 'Starters average',
    formation: 'Formation',
    squad: 'Squad',
    athletes: (n) => `${n} players`,
    fusions: (n) => `${n} ${n === 1 ? 'fusion ready' : 'fusions ready'}`,
    elo: 'League (ELO)',
    record: 'W-D-L',
    today: 'Matches today',
    president: 'President',
    division: 'Division',
    results: 'Latest trial matches',
    trialCoins: (n) => `+${n} on trial`,
    trialStopped: 'Stopped',
    noResults: 'No recent trial scores.',
    win: 'W',
    draw: 'D',
    loss: 'L',
    prospects: 'Prospects awaiting an offer',
    prospectsHint: 'No prospects for now.',
    moreProspects: (n) => `and ${n} more`,
    training: 'Training Center',
    slots: (used, total) => `${used}/${total} slots`,
    noTraining: 'Nobody is training right now.',
    hq: 'HQ',
    building: 'Construction',
    noBuilding: 'None',
    maintenance: 'Maintenance',
    maintenanceOk: 'Paid',
    maintenanceSuspended: 'Suspended',
    maintenanceDue: (cost) => `Due: ${cost} Coins`,
    ready: 'Ready!',
    alerts: 'Recent alerts',
  },
};

const ES: EcoTranslations = {
  locale: 'es-ES',
  summaryBtn: 'Resumen',
  summaryExitBtn: 'Ver paneles',
  summaryBtnTitle: 'Reúne todos los perfiles de este juego en una sola pantalla',
  openPanel: 'Ver panel',
  turnOnEco: 'Activar Eco',
  ecoOff: 'Eco desactivado',
  noData: 'Sin datos todavía',
  profiles: 'Perfiles',
  account: 'Cuenta',
  status: 'Estado',
  huntingNow: 'Cazando ahora',
  xpNow: 'XP / h ahora',
  lootNow: 'Loot / h ahora',
  profitNow: 'Profit / h ahora',
  goldTotal: 'Gold sumado',
  sessionXp: 'XP contada',
  sessionLoot: 'Loot contado',
  kills: 'Kills',
  stamina: 'Stamina',
  freeHunt: 'Caza gratis',
  backpack: 'Mochila',
  levelXp: 'Próximo nivel',
  wallet: 'Gold',
  freeCapacity: (oz) => `${oz} oz libres`,
  lootAll: 'Loot de todos los perfiles',
  alertsAll: 'Alertas de todos los perfiles',
  noLoot: 'Todavía no hay loot contado.',
  noAlerts: 'Sin alertas por ahora.',
  stoppedFor: (time) => `hace ${time}`,
  since: (time) => `en ${time}`,
  supplies: 'Supplies',
  poke: {
    statuses: {
      hunting: 'Cazando',
      stopped: 'Parado',
      city: 'Fuera de caza',
      waiting: 'Esperando datos',
    },
    trainerXpH: 'XP entrenador / h',
    pokemonXpH: 'XP pokémon / h',
    goldH: 'Gold / h',
    captures: 'Capturas',
    shinies: 'Shiny vistos / capturados',
    session: 'Sesión',
    drops: 'Drops raros',
    dropsAll: 'Drops raros de todos los perfiles',
    noDrops: 'Ningún drop raro en las sesiones actuales.',
    noDropsProfile: 'ninguno',
    averageNote:
      'Los valores por hora son la media de la sesión del juego. Solo suman al total los perfiles que están cazando.',
    dropNames: {
      bossTokens: 'Boss Token',
      fragChave: 'Fragmento de llave',
      fragShiny: 'Fragmento de Shiny Stone',
      fragBicicleta: 'Fragmento de bicicleta',
      ossoSacrificio: 'Hueso de sacrificio',
      fragMega: 'Fragmento de Mega Stone',
      fragMegaShiny: 'Fragmento de Mega Shiny Stone',
      tmPeca: 'Pieza de TM',
      tmPecaAoe: 'Pieza de TM en área',
      ticketMistico: 'Ticket místico',
      ticketSafari: 'Ticket Safari',
      fragOvoShiny: 'Fragmento de huevo shiny',
    },
  },
  mfc: {
    connected: 'En la sede',
    trialActive: 'En la várzea',
    connecting: 'Conectando a MisterFC...',
    auth: 'Inicio de sesión necesario',
    superseded: 'Abierto en otra pestaña',
    error: 'Error de conexión',
    online: (n) => `${n} en línea`,
    refresh: 'Actualizar',
    coins: 'Coins',
    diamonds: 'Diamantes',
    gems: 'Gemas',
    starters: 'Media de titulares',
    formation: 'Formación',
    squad: 'Plantilla',
    athletes: (n) => `${n} jugadores`,
    fusions: (n) => `${n} ${n === 1 ? 'fusión lista' : 'fusiones listas'}`,
    elo: 'Liga (ELO)',
    record: 'V-E-D',
    today: 'Partidos hoy',
    president: 'Presidente',
    division: 'División',
    results: 'Últimos partidos de várzea',
    trialCoins: (n) => `+${n} en la várzea`,
    trialStopped: 'Parado',
    noResults: 'Sin marcadores recientes.',
    win: 'V',
    draw: 'E',
    loss: 'D',
    prospects: 'Revelados esperando propuesta',
    prospectsHint: 'Nadie revelado por ahora.',
    moreProspects: (n) => `y ${n} más`,
    training: 'Centro de Entrenamiento',
    slots: (used, total) => `${used}/${total} plazas`,
    noTraining: 'Nadie entrenando ahora.',
    hq: 'Sede',
    building: 'Obra',
    noBuilding: 'Ninguna',
    maintenance: 'Mantenimiento',
    maintenanceOk: 'Al día',
    maintenanceSuspended: 'Suspendido',
    maintenanceDue: (cost) => `Pendiente: ${cost} Coins`,
    ready: '¡Listo!',
    alerts: 'Alertas recientes',
  },
};

export function getEcoTranslations(language: AppLanguage | undefined): EcoTranslations {
  if (language === 'en') return EN;
  if (language === 'es') return ES;
  return PT;
}
