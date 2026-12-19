// Gerado por scripts/valoridle-dados.mjs. Não editar à mão.
/* eslint-disable */

export interface ValorData {
  /** Game version these names and texts came from. */
  build: string;
  rarities: string[];
  /** Bonus of each refine level over the base stats. */
  refine: number[];
  difficulties: string[];
  /** Recommended power (`recPow`) of each world boss: stages 9, 19, 29... */
  bossPower: number[];
  stats: Record<string, string>;
  slots: Record<string, string>;
  /** Same order as the hero numbers in the save. */
  agents: Array<{ name: string; role: string; passive: string; abilities: Array<[name: string, cooldown: number, text: string]> }>;
  sets: Record<string, { name: string; use: string; tiers: Array<[pieces: number, bonus: string]> }>;
  /** Name in the save → name on the screen and set. */
  items: Record<string, [name: string, set: string]>;
  mods: Record<string, [name: string, percent: number, negative: number]>;
  idols: Record<string, string>;
  petNames: Record<string, string>;
  petLines: Record<string, string[]>;
}

export const VALOR_DATA: ValorData = {
 "build": "bfd29042f0",
 "rarities": [
  "Comum",
  "Incomum",
  "Raro",
  "Épico",
  "Lendário",
  "Mítico",
  "Supremo",
  "Celestial",
  "Divino"
 ],
 "refine": [
  0,
  0.03,
  0.06,
  0.09,
  0.13,
  0.17,
  0.22,
  0.28,
  0.36,
  0.45
 ],
 "difficulties": [
  "Normal",
  "Difícil",
  "Pesadelo",
  "Tormenta",
  "Inferno",
  "Eclipse",
  "Abismo",
  "Ruína",
  "Caos",
  "Vazio"
 ],
 "bossPower": [1467,2351,3512,4326,5179,6152,7261,8522,9954,11577,13234,15062,17098,19362,21877,24667,27759,31180,49444,78278,83377,89447,96494,104493,113469,123507,134642,145286,156887,169500,183185,198008,214040,231357,250040,270174,291852,316489,405979,520620,559908,610984,672828,745627,830162,927810,1039746,1167603,1313260,1482188,1674393,1892796,2140688,2421770,2740196,3100627,3508284,3969010,5311863,7107225,7856933,8770619,9918348,11308337,12975881,14968769,17339686,20151697,23479378,27926756,33279573,39718527,47460170,56763770,67939479,81358040,97462305,116612865,159101330,217072089,243450248,277685859,321610058,376712251,445211054,530010551,634790342,764158178,923854866,1124361456,1372664770,1680275618,2061503949,2534132131,3120249380,3847285126,4749287891,5868507054,7257348128,8980788385,35000389428,46809756939,62603684716,83726590273,111976506664,149758135423,200287540607,267865907979,358245672396,479120179044,640778559673,856981568498,1146132931041,1532845913965,2050038466155,2741735274515,3666815252310,4904023455347,6558674052487,8771614923635,11731216973551,15689408721047,20983121066726,28062967670046,37531602279075,50195018082077,67131155806390,89781660652712,120074598638021,160588578260457,214772247921128,287237853256794,384153842696988,513769940784682,687119384777576,918958100616054,1229020763198566,1643700659867493,2198296351167767,2940016370101775],
 "stats": {
  "atk": "Ataque",
  "def": "Defesa",
  "as": "Vel. de Ataque",
  "ms": "Vel. de Movimento",
  "crit": "Crítico",
  "sup": "Suporte",
  "hp": "Vida"
 },
 "slots": {
  "arma": "Arma",
  "habilidade": "Capacete",
  "mouse": "Peitoral",
  "mousepad": "Calça",
  "teclado": "Bota",
  "idolo": "Acessório"
 },
 "agents": [
  {
   "name": "Isa",
   "role": "Curandeiro",
   "passive": "",
   "abilities": [
    [
     "Fique Perfeita",
     6,
     "Cura o aliado com menos vida em 4,11K."
    ],
    [
     "Desfile de Moda",
     8,
     "Cura toda a equipe em 3,16K."
    ],
    [
     "Sem Estresse",
     12,
     "Remove atordoamentos da equipe, dá 4s de imunidade e cura 1,12K. A equipe causa +9,7% de dano por 6s. Usada sempre em combate."
    ],
    [
     "Proteção Real",
     9,
     "Escudo de 4,85K no aliado com menos vida por 8s. Quem recebe o escudo causa +19% de dano enquanto ele dura."
    ],
    [
     "Não Me Deixe",
     28,
     "Age sozinha: quando um aliado (ou ela mesma) ia cair, ele fica de pé com 50% da vida e imune por 3s. Recarga 28s. No PvP: 30% da vida e 1s de imunidade, uma vez por luta."
    ]
   ]
  },
  {
   "name": "Mirelle",
   "role": "Curandeiro",
   "passive": "",
   "abilities": [
    [
     "Seiva Vital",
     7,
     "Cura o aliado com menos vida em 2,99K e mais 560/s por 5s."
    ],
    [
     "Bosque Curativo",
     12,
     "Cura 952 por segundo em toda a equipe por 6s. Enquanto isso, a equipe causa +7,3% de dano por 6s."
    ],
    [
     "Raízes Libertas",
     11,
     "Remove atordoamentos da equipe, dá 2s de imunidade e cura 560. Reduz o dano recebido em 15% por 3s. Raízes prendem os inimigos no alcance por 2,5s (mini boss e boss resistem) e eles atacam 18% mais devagar por 4s (no PvP só a lentidão). Usada sempre em combate."
    ],
    [
     "Casca de Carvalho",
     14,
     "Escudo de 1,87K em toda a equipe por 8s. A equipe causa +7,3% de dano enquanto ele dura."
    ],
    [
     "Semente da Vida",
     28,
     "Semente plantada: o primeiro aliado que cair renasce em 2s com 72% da vida, escudo de 1,87K e 3s de imunidade, e a equipe é curada em 2,24K. Recarga 28s. No PvP: renasce em 4s com 43% da vida, uma vez por luta."
    ]
   ]
  },
  {
   "name": "Raga",
   "role": "DPS",
   "passive": "",
   "abilities": [
    [
     "Espada Sagrada",
     14,
     "Por 6s: +40% de dano."
    ],
    [
     "Velocidade Sagrada",
     15,
     "Por 6s: +50% de vel. de ataque, +20% de chance crítica."
    ],
    [
     "Corte Divino",
     9,
     "Explosão em área que causa 11,7K em cada inimigo atingido."
    ],
    [
     "Lâmina Certeira",
     8,
     "Golpe de 18,1K no inimigo com mais vida."
    ],
    [
     "Rajada de Luz",
     7,
     "Dispara 6 golpes de 1,58K em inimigos aleatórios."
    ]
   ]
  },
  {
   "name": "Rey",
   "role": "DPS",
   "passive": "",
   "abilities": [
    [
     "Fome Sombria",
     16,
     "Por 6s: +50% de dano, 20% de roubo de vida."
    ],
    [
     "Frenesi",
     14,
     "Por 5s: +60% de vel. de ataque."
    ],
    [
     "Pulso do Vazio",
     10,
     "Explosão em área que causa 11,7K em cada inimigo atingido."
    ],
    [
     "Execução",
     7,
     "Causa 10,2K no inimigo mais ferido; abaixo de 30% da vida o dano é 3x."
    ],
    [
     "Maldição",
     9,
     "Aplica 3,52K por segundo por 6s em 3 inimigos."
    ]
   ]
  },
  {
   "name": "Aeron",
   "role": "DPS",
   "passive": "Flutuar: A cada 5s sobe e flutua por 1s sem parar de atacar. Ataques de inimigos em linha passam por baixo enquanto ele está no ar.",
   "abilities": [
    [
     "Dono do Vento",
     15,
     "Por 6s: +35% de dano, +25% de vel. de ataque."
    ],
    [
     "Ventos Cortantes",
     14,
     "Por 6s: +30% de chance crítica, +84% de dano crítico."
    ],
    [
     "Kunai Cortante",
     8,
     "Raio que salta entre 5 inimigos causando 5,56K em cada."
    ],
    [
     "Brisa Destrutível",
     8,
     "Golpe de 13,2K no inimigo com mais vida e atordoa por 0.6s."
    ],
    [
     "Ventania",
     12,
     "Aplica 3,81K por segundo por 5s em todos os inimigos ao alcance."
    ]
   ]
  },
  {
   "name": "Brax",
   "role": "Tanque",
   "passive": "",
   "abilities": [
    [
     "Trincheira",
     14,
     "Recebe 45% menos dano por 8s."
    ],
    [
     "Muralha de Fumaça",
     16,
     "A equipe inteira recebe 36% menos dano por 6s."
    ],
    [
     "Provocar",
     12,
     "Os inimigos no alcance recebem +7,2% de dano por 6s (vale a maior vulnerabilidade). Por 6s, os golpes corpo a corpo dos inimigos e o atordoamento do mini boss vão neste herói, e ele recebe 42% menos dano. Ataques em área, tiros em linha, granadas, franco-atirador e golpes especiais dos chefes não mudam de alvo. No PvP, os rivais miram nele primeiro."
    ],
    [
     "Elo de Comando",
     20,
     "Por 8s, absorve 35% do dano que os aliados recebem e recebe 30% menos dano enquanto o Elo durar (vale também para o dano que chega pelo Elo; soma com as outras reduções do jeito de sempre). Enquanto o Elo dura, a equipe causa +6% de dano."
    ],
    [
     "Barragem",
     12,
     "Causa 2,7K e atordoa os inimigos próximos por 1,5s (mini boss e boss resistem). Ganha um escudo de 12% da própria vida (2,21K) por 6s."
    ]
   ]
  },
  {
   "name": "Kael",
   "role": "Tanque",
   "passive": "",
   "abilities": [
    [
     "Pele de Rocha",
     15,
     "Recebe 40% menos dano por 7s e regenera 3% da vida por segundo."
    ],
    [
     "Abalo Sísmico",
     14,
     "Causa 4,55K e atordoa os inimigos próximos por 2s (mini boss e boss resistem). Ganha um escudo de 12% da própria vida (2,21K) por 6s."
    ],
    [
     "Grito de Guerra",
     14,
     "Os inimigos no alcance recebem +7,2% de dano por 6s (vale a maior vulnerabilidade). Por 6s, os golpes corpo a corpo dos inimigos e o atordoamento do mini boss vão neste herói, e ele recebe 42% menos dano. Ataques em área, tiros em linha, granadas, franco-atirador e golpes especiais dos chefes não mudam de alvo. No PvP, os rivais miram nele primeiro."
    ],
    [
     "Escudo de Placas",
     20,
     "A equipe inteira recebe 36% menos dano por 8s."
    ],
    [
     "Tremor Compartilhado",
     18,
     "Por 8s, absorve 30% do dano que os aliados recebem e recebe 30% menos dano enquanto o Elo durar (vale também para o dano que chega pelo Elo; soma com as outras reduções do jeito de sempre). Enquanto o Elo dura, a equipe causa +6% de dano."
    ]
   ]
  },
  {
   "name": "Thorum",
   "role": "Tanque",
   "passive": "",
   "abilities": [
    [
     "Bolha Protetora",
     16,
     "Escudo de 22% da própria vida (4K) em toda a equipe por 8s."
    ],
    [
     "Onda Quebrante",
     11,
     "Causa 2,7K e atordoa os 3 primeiros inimigos por 1,5s (mini boss e boss resistem). Ganha um escudo de 12% da própria vida (2,21K) por 6s."
    ],
    [
     "Corrente Atrativa",
     13,
     "Os inimigos no alcance recebem +7,2% de dano por 6s (vale a maior vulnerabilidade). Por 6s, os golpes corpo a corpo dos inimigos e o atordoamento do mini boss vão neste herói, e ele recebe 48% menos dano. Ataques em área, tiros em linha, granadas, franco-atirador e golpes especiais dos chefes não mudam de alvo. No PvP, os rivais miram nele primeiro."
    ],
    [
     "Maré Compartilhada",
     22,
     "Por 6s, absorve 40% do dano que os aliados recebem e recebe 30% menos dano enquanto o Elo durar (vale também para o dano que chega pelo Elo; soma com as outras reduções do jeito de sempre). Enquanto o Elo dura, a equipe causa +6% de dano."
    ],
    [
     "Armadura d'Água",
     15,
     "Recebe 50% menos dano por 5s."
    ]
   ]
  },
  {
   "name": "Elyon",
   "role": "Amplificador",
   "passive": "",
   "abilities": [
    [
     "Futuro Previsível",
     14,
     "Marca os inimigos ao alcance: recebem +20% de dano por 8s (soma com os bônus de dano da equipe e com a vulnerabilidade)."
    ],
    [
     "Caminhos do Destino",
     16,
     "Por 8s, a equipe ganha +22% de chance crítica, +41% de dano crítico. Escala com o Suporte."
    ],
    [
     "Seja Forte",
     16,
     "Por 8s, a equipe ganha +27% de dano. Escala com o Suporte."
    ],
    [
     "Mude o Passado",
     14,
     "Por 8s, a equipe ganha +12% de dano, +40% de esquiva. Escala com o Suporte. Cada aliado anula o próximo golpe de chefe ou mini chefe."
    ],
    [
     "Vida Eterna",
     18,
     "Por 8s, a equipe ganha +12% de dano, +61% de cura recebida. Escala com o Suporte."
    ]
   ]
  },
  {
   "name": "Seraphine",
   "role": "Amplificador",
   "passive": "",
   "abilities": [
    [
     "Cristais Raros",
     16,
     "Por 8s, a equipe ganha +32% de vel. de ataque. Escala com o Suporte."
    ],
    [
     "Nevasca",
     18,
     "Por 8s, a equipe ganha +22% de ataque, +37% de defesa. Escala com o Suporte."
    ],
    [
     "Aventurina",
     16,
     "Por 8s, a equipe ganha +12% de dano, +71% de cura recebida, cura imediata de 1,12K. Escala com o Suporte."
    ],
    [
     "Ametista",
     18,
     "Por 6s, a equipe ganha +12% de dano, +20% de esquiva, escudo de 1,49K. Escala com o Suporte."
    ],
    [
     "Superdiamante",
     15,
     "Por 8s, a equipe ganha +22% de chance crítica, +29% de dano crítico. Escala com o Suporte."
    ]
   ]
  },
  {
   "name": "Corrupt",
   "role": "Supressor",
   "passive": "Contaminação: Cada ataque básico que acerta deixa 1 carga de Contaminação no inimigo (máx. 5, dura 8s e renova a cada carga). Cada carga aumenta o dano periódico recebido (venenos, maldições, ventania, queimadura) em 6,1%: com 5 cargas, +30,3% (teto 50%).",
   "abilities": [
    [
     "Praga Corrosiva",
     10,
     "Aplica 1,08K por segundo por 6s em 3 inimigos. Aplica 2 cargas de Contaminação. Lançar de novo renova a duração (não acumula). Os alvos recebem +17% de dano direto enquanto dura (vale a maior vulnerabilidade)."
    ],
    [
     "Decomposição",
     16,
     "Por 10s, o inimigo com mais vida no alcance recebe +32% de dano direto (soma com a Marca). Aplica 2 cargas de Contaminação. Se outro Supressor aplicar o mesmo efeito, vale o maior."
    ],
    [
     "Epidemia",
     12,
     "Dispara sozinha quando morre um inimigo contaminado (por qualquer golpe): espalha as cargas dele para os 4 inimigos mais próximos e causa 1,79K em cada; mortes causadas por ela não disparam outra. Também é lançada (recarga 12s): 4,5K e 2 cargas em até 4 inimigos perto. Espalhar na morte não depende da recarga."
    ],
    [
     "Necrose",
     14,
     "Por 6s, os 3 inimigos que mais batem (chefes primeiro) no alcance recebem 48% menos cura, causam 29% menos dano. Aplica 1 cargas de Contaminação. Se outro Supressor aplicar o mesmo efeito, vale o maior."
    ],
    [
     "Colapso",
     14,
     "Detona a Contaminação do inimigo no alcance com mais cargas (mínimo 3): 4,5K por carga (até 22,5K) e consome as cargas."
    ]
   ]
  },
  {
   "name": "Karen",
   "role": "Supressor",
   "passive": "Pacto Profano: Cada golpe de familiar deixa 1 carga de Pacto Profano (máx. 3, dura 6s e renova). Na 3ª carga, o inimigo ataca 10% menos vezes por 4s. Não usa o Suporte; não acumula.",
   "abilities": [
    [
     "Momo, Ataque!",
     16,
     "Invoca Momo por 8s (duração fixa). A cada 2s Momo golpeia o inimigo mais perto com 1,61K; o alvo recebe +27% de dano direto por 3s. Invocar de novo renova o tempo. Some se a Karen cair."
    ],
    [
     "Abraço Maldito",
     18,
     "Invoca Boo por 10s (duração fixa). A cada 2,5s Boo golpeia até 3 inimigos com 717; o alvo recebe +15% de dano direto por 3s; os alvos causam 29% menos dano por 3s. Invocar de novo renova o tempo. Some se a Karen cair."
    ],
    [
     "Beijo Vampírico",
     16,
     "Invoca Lilith por 8s (duração fixa). A cada 2s Lilith golpeia até 2 inimigos com 896; Sangria de 747/s por 3s (renova, não acumula); cura o aliado com menos vida em 40% do dano direto causado; monstros das ondas andam 20% mais devagar por 2,5s. Invocar de novo renova o tempo. Some se a Karen cair."
    ],
    [
     "Coração Partido",
     14,
     "Golpe de 2,17K no inimigo mais perigoso (chefes primeiro): por 8s ele faz 24% menos ataques normais e, se for chefe ou mini chefe, o relógio dos golpes especiais anda 12% mais devagar (atrasa, não cancela); no PvP, o herói atingido tem 30% menos chance de crítico. Se outro efeito igual estiver ativo, vale o maior. Quem está amaldiçoado ou com o Pacto recebe +17% de dano direto por 8s."
    ],
    [
     "Baile do Abismo",
     16,
     "Abre um portal: 3,24K em até 5 inimigos, que recebem +29% de dano direto por 5s. Cada familiar ativo dá um golpe extra de 1,19K no alvo principal com o efeito dele."
    ]
   ]
  },
  {
   "name": "Koda",
   "role": "Supressor",
   "passive": "Curto-Circuito: Todo 4º ataque básico que acerta dá um golpe extra de 100% do ataque e atordoa por 0.8s (mini chefe metade; chefe 0.24s). No PvP, em vez de atordoar, o alvo ataca 10% menos vezes por 2s. Não usa o Suporte.",
   "abilities": [
    [
     "Selo-Armadilha",
     12,
     "Lança um selo no inimigo mais perigoso (chefes primeiro): 2,69K, prende por 2s (mini chefe metade; chefe 0,6s) e ele recebe +24% de dano direto por 6s."
    ],
    [
     "Circuito Invasor",
     14,
     "Invade até 3 inimigos: por 6s eles fazem 24% menos ataques e recebem +17% de dano direto. Chefe e mini chefe: os golpes especiais atrasam 2s (no máximo uma vez a cada 6s). No PvP, atrasa 2s as recargas do herói atingido."
    ],
    [
     "Apagão",
     16,
     "Apaga tudo em volta: 3,88K em até 5 inimigos; por 6s eles causam 29% menos dano e recebem +15% de dano direto. No PvP, tira o escudo e a imunidade. Na Torre, desliga o modificador do Guardião enquanto dura."
    ],
    [
     "Sobrecarga",
     10,
     "Descarga em até 3 inimigos: 3,58K em cada, ou 7,17K se o alvo estiver preso, atordoado ou mais lento."
    ],
    [
     "Marionete de Circuitos",
     20,
     "Toma o controle do monstro comum mais forte por 4s: ele para de atacar e solta 1,79K por segundo em até 2 vizinhos. Só chefe ou mini chefe na tela: 3,58K, 3s sem golpes especiais e +29% de dano direto por 6s. No PvP, o herói mais forte fica 3s sem usar habilidades (imunidade bloqueia)."
    ]
   ]
  },
  {
   "name": "Naja",
   "role": "DPS",
   "passive": "Ponto Fraco: Cada ataque básico no MESMO inimigo aumenta em 2,3% todo o dano direto dela nesse inimigo, até 5 vezes (11,4%). Trocar de alvo zera. O veneno não conta. No PvP, ela também esquiva 23% dos golpes.",
   "abilities": [
    [
     "Passo de Miragem",
     15,
     "Por 6s: +30% de vel. de ataque, +25% de esquiva."
    ],
    [
     "Bote Venenoso",
     9,
     "Bote no inimigo com mais vida: 3,28K e veneno de 1,27K por segundo por 6s (renova, não acumula)."
    ],
    [
     "Dança das Lâminas",
     7,
     "8 cortes rápidos de 655 no inimigo mais ferido; se ele cair, os cortes seguem no próximo mais ferido."
    ],
    [
     "Contrato Fechado",
     8,
     "Golpe de 4,37K no inimigo mais ferido; abaixo de 35% da vida o dano é 2,5x (10,9K). Se ele cair, o golpe salta para o próximo mais ferido com 60% do dano (até 2 saltos)."
    ],
    [
     "Sol do Meio-Dia",
     10,
     "Golpe de 5,83K com crítico garantido (11,3K com o dano crítico dela) no inimigo com mais vida."
    ]
   ]
  },
  {
   "name": "Ellie",
   "role": "Amplificador",
   "passive": "Grimório Empoeirado: A cada 5s de luta ela ganha 1 Página (até 6). Cada Página deixa as poções 1,1% mais fortes (até 6,8%). Zera a cada fase. No PvP, 1 Página a cada 4s.",
   "abilities": [
    [
     "Óleo Faiscante",
     14,
     "Joga o Óleo Faiscante: 3,08K em área e, por 8s, os ataques básicos da equipe causam +32% de dano."
    ],
    [
     "Elixir Dourado",
     12,
     "Por 8s, o aliado mais forte causa +61% de dano e os outros +16%."
    ],
    [
     "Fixador Rosa",
     12,
     "Cura toda a equipe em 1,68K, prolonga em 2s todos os efeitos ativos dos aliados (cada um uma vez: bônus, provocar, escudos, Elo, Para-raios, Arco) e a equipe causa +20% de dano por 6s. No PvP: prolonga 1s e cura 3,36K."
    ],
    [
     "Catalisador Rubro",
     14,
     "Por 8s, cada golpe da equipe deixa o alvo queimando (8,1% do dano do golpe em 3s) e o dano contínuo da equipe causa +32%. Ela ainda queima até 5 inimigos com 700 por segundo por 4s."
    ],
    [
     "Pedra Filosofal",
     14,
     "Por 8s, as habilidades dos aliados saem 61% mais fortes (dano, cura e escudo). Não vale em Não Me Deixe nem Semente da Vida. No PvP: 91%."
    ]
   ]
  },
  {
   "name": "Zora",
   "role": "Curandeiro",
   "passive": "Carga Estática: A cura dele que passaria da vida máxima fica guardada no aliado (até 4,67K). O próximo ataque básico do aliado que acertar solta tudo como raio: 2,13x o valor guardado (até 9,93K). Uma descarga por aliado a cada 2s. No PvP vale 50%.",
   "abilities": [
    [
     "Corrente Vital",
     6,
     "Cura o aliado mais ferido em 2,8K, dá um raio de 1,12K num inimigo, cura o segundo mais ferido em 1,88K e dá outro raio de 1,12K em outro inimigo."
    ],
    [
     "Para-raios",
     16,
     "Crava um para-raios no aliado da frente (ou em quem está provocando) por 6s: 30% do dano que ele receberia vai para o para-raios (até 5,6K). No fim, ou quando enche, descarrega 1,87K nos inimigos em volta (2,8K se encheu) e cura a equipe em 1,12K. No PvP: 20% do dano, sem a cura."
    ],
    [
     "Tempestade Curativa",
     10,
     "Tempestade de 6s: 6 raios, um por segundo, alternando cura de 1,87K no aliado mais ferido e 560 num inimigo. Enquanto dura, a equipe causa +6,1% de dano."
    ],
    [
     "Choque de Adrenalina",
     14,
     "Cura 2,24K no aliado com a habilidade mais longe de voltar e adianta as recargas dele em 3s; o resto da equipe adianta 1s. Não adianta Não Me Deixe nem Semente da Vida. No PvP: só o alvo, 1,5s."
    ],
    [
     "Arco Condutor",
     12,
     "Liga um arco ao aliado mais forte por 8s: 12% do dano dele cura o aliado mais ferido (até 1,21K por segundo) e ele causa +17% de dano. No PvP: 7% do dano e +10%."
    ]
   ]
  }
 ],
 "sets": {
  "runico": {
   "name": "Rúnico",
   "use": "Magos e habilidades",
   "tiers": [
    [
     2,
     "+12% de poder das habilidades"
    ],
    [
     4,
     "+25% de poder das habilidades; -12% de recarga das habilidades; Eco Rúnico: a cada 4 habilidades, a 4ª se repete de graça"
    ],
    [
     6,
     "+32% de poder das habilidades; -15% de recarga das habilidades; +1 golpe extra nas habilidades; Eco Rúnico: a cada 4 habilidades, a 4ª se repete de graça"
    ]
   ]
  },
  "bastiao": {
   "name": "Bastião",
   "use": "Tanques",
   "tiers": [
    [
     2,
     "+20 Defesa"
    ],
    [
     4,
     "+45 Defesa; recebe 8% a menos de dano; devolve 20% do dano recebido; Último Bastião: abaixo de 30% de vida, escudo de 15% da vida (uma vez por onda)"
    ],
    [
     6,
     "+60 Defesa; recebe 10% a menos de dano; devolve 25% do dano recebido; escudos +15%; 4% de roubo de vida; Último Bastião: abaixo de 30% de vida, escudo de 20% da vida (uma vez por onda)"
    ]
   ]
  },
  "andarilho": {
   "name": "Andarilho",
   "use": "Agilidade e esquiva",
   "tiers": [
    [
     2,
     "+20 Vel. de Movimento; +5% de esquiva"
    ],
    [
     4,
     "+14 Vel. de Ataque; +20 Vel. de Movimento; +12% de esquiva; Contra-ataque: depois de esquivar, o próximo golpe é crítico"
    ],
    [
     6,
     "+18 Vel. de Ataque; +25 Vel. de Movimento; +10 Crítico; +14% de esquiva; +12% de dano contra chefes; Contra-ataque: depois de esquivar, o próximo golpe é crítico"
    ]
   ]
  },
  "alado": {
   "name": "Alado",
   "use": "Crítico e fogo",
   "tiers": [
    [
     2,
     "+10 Crítico"
    ],
    [
     4,
     "+20 Crítico; +12% de dano crítico; Fogo Alado: críticos queimam o alvo por 3 s (30% do golpe)"
    ],
    [
     6,
     "+4 Ataque; +24 Crítico; +18% de dano crítico; Fogo Alado: críticos queimam o alvo por 3 s (40% do golpe)"
    ]
   ]
  },
  "sagrado": {
   "name": "Sagrado",
   "use": "Suporte e cura",
   "tiers": [
    [
     2,
     "+20 Suporte"
    ],
    [
     4,
     "+35 Suporte; curas +15%; escudos +15%; Bênção: a cada 8 s, cura o aliado mais ferido em 6% da vida dele"
    ],
    [
     6,
     "+45 Suporte; curas +22%; escudos +22%; +10% de dano contra chefes; Bênção: a cada 8 s, cura o aliado mais ferido em 8% da vida dele; 10% de chance de atordoar por 0,5 s"
    ]
   ]
  },
  "sombrio": {
   "name": "Sombrio",
   "use": "Assassinos",
   "tiers": [
    [
     2,
     "+8 Vel. de Ataque"
    ],
    [
     4,
     "+14 Vel. de Ataque; +10% de dano crítico; Execução: +30% de dano em inimigos com menos de 30% de vida"
    ],
    [
     6,
     "+18 Vel. de Ataque; +8 Crítico; +15% de dano crítico; 5% de roubo de vida; Execução: +40% de dano em inimigos com menos de 30% de vida"
    ]
   ]
  },
  "hidra": {
   "name": "Hidra",
   "use": "Caçadores de chefes (World Boss)",
   "tiers": [
    [
     2,
     "+6 Ataque; +15 Defesa"
    ],
    [
     4,
     "+10 Ataque; +30 Defesa; +10 Crítico; +12% de dano contra chefes; 3% de roubo de vida"
    ],
    [
     6,
     "+14 Ataque; +40 Defesa; +15 Crítico; +18% de dano contra chefes; 5% de roubo de vida; +15% de dano crítico; Três Cabeças: todo 3º acerto ataca mais 2 vezes (40% do dano cada)"
    ]
   ]
  },
  "infinito": {
   "name": "Infinito",
   "use": "Habilidades e chefes (Torre do Infinito)",
   "tiers": [
    [
     2,
     "+10 Defesa; +10 Suporte"
    ],
    [
     4,
     "+8 Ataque; +8 Vel. de Ataque; +20 Suporte; -6% de recarga das habilidades; +8% de poder das habilidades"
    ],
    [
     6,
     "+12 Ataque; +12 Vel. de Ataque; +30 Suporte; -10% de recarga das habilidades; +12% de poder das habilidades; Ascensão: a cada 10 s vivo na luta, +3% de dano (acumula até 10 vezes; recomeça se o herói cair; não vale no PvP)"
    ]
   ]
  },
  "travessia": {
   "name": "Travessia",
   "use": "Apoio ao time (Travessia)",
   "tiers": [
    [
     2,
     "+8 Defesa; +15 Suporte"
    ],
    [
     4,
     "+14 Defesa; +26 Suporte; curas +10%; escudos +10%; seus efeitos de apoio duram 8% a mais"
    ],
    [
     6,
     "+20 Defesa; +40 Suporte; curas +18%; escudos +18%; seus efeitos de apoio duram 12% a mais; Amparo: aliado abaixo de 35% de vida ganha um escudo de 12% da vida dele (1 vez a cada 20 s; não vale no PvP)"
    ]
   ]
  },
  "flagelo": {
   "name": "Flagelo",
   "use": "Supressores",
   "tiers": [
    [
     2,
     "+15 Suporte"
    ],
    [
     4,
     "+8 Vel. de Ataque; +28 Suporte; +6% de dano em inimigos enfraquecidos por um Supressor (soma com Dano em chefes; não vale na Arena); seus efeitos de apoio duram 10% a mais"
    ],
    [
     6,
     "+12 Vel. de Ataque; +38 Suporte; +9% de dano em inimigos enfraquecidos por um Supressor (soma com Dano em chefes; não vale na Arena); seus efeitos de apoio duram 15% a mais; Decadência: inimigos com um efeito seu (dano contínuo, enfraquecimento ou carga) recebem +7% de dano de todos"
    ]
   ]
  },
  "colosso": {
   "name": "Colosso",
   "use": "Tanque que bate (chefes)",
   "tiers": [
    [
     2,
     "+20 Vida"
    ],
    [
     4,
     "+15 Defesa; +40 Vida; recebe 5% a menos de dano; Peso do Colosso: seus golpes causam mais 1,6% da sua vida máxima como dano (na Arena a Vida vale 25%)"
    ],
    [
     6,
     "+20 Defesa; +55 Vida; recebe 7% a menos de dano; Peso do Colosso: seus golpes causam mais 2,4% da sua vida máxima como dano (na Arena a Vida vale 25%)"
    ]
   ]
  },
  "arauto": {
   "name": "Arauto",
   "use": "Amplificadores",
   "tiers": [
    [
     2,
     "+15 Suporte"
    ],
    [
     4,
     "+28 Suporte; seus efeitos de apoio duram 12% a mais; -6% de recarga das habilidades"
    ],
    [
     6,
     "+10 Vel. de Ataque; +38 Suporte; seus efeitos de apoio duram 18% a mais; -10% de recarga das habilidades; Clarim: aliados com um bônus seu ativo causam +6% de dano"
    ]
   ]
  }
 },
 "items": {
  "Cajado Arcano": [
   "Cajado Rúnico",
   "runico"
  ],
  "Espada e Escudo": [
   "Escudo do Bastião",
   "bastiao"
  ],
  "Arco e Flecha": [
   "Arco do Andarilho",
   "andarilho"
  ],
  "Espada Longa": [
   "Espada Alada",
   "alado"
  ],
  "Martelo de Guerra": [
   "Martelo Sagrado",
   "sagrado"
  ],
  "Adagas Gêmeas": [
   "Adagas Sombrias",
   "sombrio"
  ],
  "Presa da Hidra": [
   "Presa da Hidra",
   "hidra"
  ],
  "Lâmina do Infinito": [
   "Lâmina do Infinito",
   "infinito"
  ],
  "Cajado do Guia": [
   "Cajado do Guia",
   "travessia"
  ],
  "Foice do Flagelo": [
   "Foice do Flagelo",
   "flagelo"
  ],
  "Maça do Colosso": [
   "Maça do Colosso",
   "colosso"
  ],
  "Estandarte do Arauto": [
   "Estandarte do Arauto",
   "arauto"
  ],
  "Diadema Arcano": [
   "Diadema Rúnico",
   "runico"
  ],
  "Elmo do Cavaleiro": [
   "Elmo do Bastião",
   "bastiao"
  ],
  "Capuz do Andarilho": [
   "Capuz do Andarilho",
   "andarilho"
  ],
  "Elmo Alado": [
   "Elmo Alado",
   "alado"
  ],
  "Elmo Sagrado": [
   "Elmo Sagrado",
   "sagrado"
  ],
  "Capuz Sombrio": [
   "Capuz Sombrio",
   "sombrio"
  ],
  "Coroa da Hidra": [
   "Coroa da Hidra",
   "hidra"
  ],
  "Diadema do Infinito": [
   "Diadema do Infinito",
   "infinito"
  ],
  "Capuz do Guia": [
   "Capuz do Guia",
   "travessia"
  ],
  "Máscara do Flagelo": [
   "Máscara do Flagelo",
   "flagelo"
  ],
  "Elmo do Colosso": [
   "Elmo do Colosso",
   "colosso"
  ],
  "Tiara do Arauto": [
   "Tiara do Arauto",
   "arauto"
  ],
  "Manto Rúnico": [
   "Manto Rúnico",
   "runico"
  ],
  "Couraça de Placas": [
   "Couraça do Bastião",
   "bastiao"
  ],
  "Gibão de Couro": [
   "Gibão do Andarilho",
   "andarilho"
  ],
  "Cota de Malha": [
   "Cota Alada",
   "alado"
  ],
  "Couraça Sagrada": [
   "Couraça Sagrada",
   "sagrado"
  ],
  "Colete Sombrio": [
   "Colete Sombrio",
   "sombrio"
  ],
  "Couraça da Hidra": [
   "Couraça da Hidra",
   "hidra"
  ],
  "Manto do Infinito": [
   "Manto do Infinito",
   "infinito"
  ],
  "Manto do Guia": [
   "Manto do Guia",
   "travessia"
  ],
  "Manto do Flagelo": [
   "Manto do Flagelo",
   "flagelo"
  ],
  "Couraça do Colosso": [
   "Couraça do Colosso",
   "colosso"
  ],
  "Túnica do Arauto": [
   "Túnica do Arauto",
   "arauto"
  ],
  "Calça Rúnica": [
   "Calça Rúnica",
   "runico"
  ],
  "Grevas de Placas": [
   "Calça do Bastião",
   "bastiao"
  ],
  "Calça de Couro": [
   "Calça do Andarilho",
   "andarilho"
  ],
  "Perneiras de Escamas": [
   "Perneiras Aladas",
   "alado"
  ],
  "Calça Sagrada": [
   "Calça Sagrada",
   "sagrado"
  ],
  "Calça Sombria": [
   "Calça Sombria",
   "sombrio"
  ],
  "Grevas da Hidra": [
   "Grevas da Hidra",
   "hidra"
  ],
  "Grevas do Infinito": [
   "Grevas do Infinito",
   "infinito"
  ],
  "Calça do Guia": [
   "Calça do Guia",
   "travessia"
  ],
  "Calça do Flagelo": [
   "Calça do Flagelo",
   "flagelo"
  ],
  "Grevas do Colosso": [
   "Grevas do Colosso",
   "colosso"
  ],
  "Calça do Arauto": [
   "Calça do Arauto",
   "arauto"
  ],
  "Botas Rúnicas": [
   "Botas Rúnicas",
   "runico"
  ],
  "Botas de Ferro": [
   "Botas do Bastião",
   "bastiao"
  ],
  "Botas de Couro": [
   "Botas do Andarilho",
   "andarilho"
  ],
  "Botas Aladas": [
   "Botas Aladas",
   "alado"
  ],
  "Botas Sagradas": [
   "Botas Sagradas",
   "sagrado"
  ],
  "Botas Sombrias": [
   "Botas Sombrias",
   "sombrio"
  ],
  "Garras da Hidra": [
   "Garras da Hidra",
   "hidra"
  ],
  "Passos do Infinito": [
   "Passos do Infinito",
   "infinito"
  ],
  "Botas do Guia": [
   "Botas do Guia",
   "travessia"
  ],
  "Botas do Flagelo": [
   "Botas do Flagelo",
   "flagelo"
  ],
  "Botas do Colosso": [
   "Botas do Colosso",
   "colosso"
  ],
  "Botas do Arauto": [
   "Botas do Arauto",
   "arauto"
  ],
  "Anel Lunar": [
   "Anel Rúnico",
   "runico"
  ],
  "Anel de Safira": [
   "Anel do Bastião",
   "bastiao"
  ],
  "Anel de Esmeralda": [
   "Anel do Andarilho",
   "andarilho"
  ],
  "Anel de Rubi": [
   "Anel Alado",
   "alado"
  ],
  "Anel de Topázio": [
   "Anel Sagrado",
   "sagrado"
  ],
  "Anel de Ametista": [
   "Anel Sombrio",
   "sombrio"
  ],
  "Olho da Hidra": [
   "Olho da Hidra",
   "hidra"
  ],
  "Elo do Infinito": [
   "Elo do Infinito",
   "infinito"
  ],
  "Lanterna do Guia": [
   "Lanterna do Guia",
   "travessia"
  ],
  "Anel do Flagelo": [
   "Anel do Flagelo",
   "flagelo"
  ],
  "Anel do Colosso": [
   "Anel do Colosso",
   "colosso"
  ],
  "Anel do Arauto": [
   "Anel do Arauto",
   "arauto"
  ]
 },
 "mods": {
  "abilPow": [
   "Poder das habilidades",
   1,
   0
  ],
  "cdr": [
   "Recarga das habilidades",
   1,
   1
  ],
  "extraHits": [
   "Golpes/alvos extras",
   0,
   0
  ],
  "buffDur": [
   "Duração de efeitos",
   1,
   0
  ]
 },
 "idols": {
  "healPow": "Suas curas curam +{v}",
  "shieldPow": "Seus escudos absorvem +{v}",
  "lifesteal": "Roubo de vida de {v} do dano causado",
  "bossDmg": "+{v} de dano contra mini bosses e bosses",
  "dmgRed": "Recebe {v} a menos de dano",
  "dodge": "+{v} de chance de esquiva",
  "killHeal": "Ao eliminar um inimigo, cura {v} da vida",
  "critDmg": "+{v} de dano crítico",
  "xpGain": "+{v} de EXP para a equipe",
  "goldGain": "+{v} de ouro para a equipe",
  "moveSpd": "+{v} de velocidade de movimento da equipe (soma até +50%)",
  "thorns": "Devolve {v} do dano recebido",
  "debDmg": "+{v} de dano em inimigos enfraquecidos por um Supressor (soma com Dano em chefes; não vale na Arena)",
  "debPow": "Seus efeitos negativos ficam {v} mais fortes",
  "bufPow": "Seus bônus de ataque para a equipe ficam {v} mais fortes"
 },
 "petNames": {
  "fagulha": "Fagulha",
  "oraculo": "Oráculo",
  "geleco": "Geleco",
  "bruma": "Bruma",
  "lume": "Lume",
  "pedrito": "Pedrito",
  "rubi": "Rubi",
  "trico": "Tricó",
  "aurea": "Áurea",
  "nebula": "Nébula"
 },
 "petLines": {
  "dano": [
   "Dano +0,75%",
   "Dano +1%",
   "Dano +1,5%",
   "Dano +2%",
   "Dano +3%",
   "Dano +4%",
   "Dano +5%",
   "Dano +6,5%",
   "Dano +8%"
  ],
  "vida": [
   "Vida +0,9%",
   "Vida +1,2%",
   "Vida +1,8%",
   "Vida +2,4%",
   "Vida +3,6%",
   "Vida +4,8%",
   "Vida +6%",
   "Vida +7,8%",
   "Vida +9,6%"
  ],
  "dmgRed": [
   "Redução de dano +0,6%",
   "Redução de dano +0,8%",
   "Redução de dano +1,2%",
   "Redução de dano +1,6%",
   "Redução de dano +2,4%",
   "Redução de dano +3,2%",
   "Redução de dano +4%",
   "Redução de dano +5,2%",
   "Redução de dano +6,4%"
  ],
  "healPow": [
   "Cura +1,5%",
   "Cura +2%",
   "Cura +3%",
   "Cura +4%",
   "Cura +6%",
   "Cura +8%",
   "Cura +10%",
   "Cura +13%",
   "Cura +16%"
  ],
  "shieldPow": [
   "Escudo +2,25%",
   "Escudo +3%",
   "Escudo +4,5%",
   "Escudo +6%",
   "Escudo +9%",
   "Escudo +12%",
   "Escudo +15%",
   "Escudo +19,5%",
   "Escudo +24%"
  ],
  "critDmg": [
   "Dano crítico +1,35%",
   "Dano crítico +1,8%",
   "Dano crítico +2,7%",
   "Dano crítico +3,6%",
   "Dano crítico +5,4%",
   "Dano crítico +7,2%",
   "Dano crítico +9%",
   "Dano crítico +11,7%",
   "Dano crítico +14,4%"
  ],
  "bossDmg": [
   "Dano em chefes +1,05%",
   "Dano em chefes +1,4%",
   "Dano em chefes +2,1%",
   "Dano em chefes +2,8%",
   "Dano em chefes +4,2%",
   "Dano em chefes +5,6%",
   "Dano em chefes +7%",
   "Dano em chefes +9,1%",
   "Dano em chefes +11,2%"
  ],
  "xp": [
   "EXP da equipe +1,5%",
   "EXP da equipe +2%",
   "EXP da equipe +3%",
   "EXP da equipe +4%",
   "EXP da equipe +6%",
   "EXP da equipe +8%",
   "EXP da equipe +10%",
   "EXP da equipe +13%",
   "EXP da equipe +16%"
  ],
  "gold": [
   "Ouro da equipe +2,25%",
   "Ouro da equipe +3%",
   "Ouro da equipe +4,5%",
   "Ouro da equipe +6%",
   "Ouro da equipe +9%",
   "Ouro da equipe +12%",
   "Ouro da equipe +15%",
   "Ouro da equipe +19,5%",
   "Ouro da equipe +24%"
  ],
  "ms": [
   "Movimento da equipe +0,9%",
   "Movimento da equipe +1,2%",
   "Movimento da equipe +1,8%",
   "Movimento da equipe +2,4%",
   "Movimento da equipe +3,6%",
   "Movimento da equipe +4,8%",
   "Movimento da equipe +6%",
   "Movimento da equipe +7,8%",
   "Movimento da equipe +9,6%"
  ]
 }
};
