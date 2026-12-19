import type { HunteraHuntEndReason } from '../shared/huntera.js';
import type { AppLanguage, LayoutMode } from '../shared/types.js';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface RendererTranslations {
  htmlLang: string;
  langShort: string;
  langNative: string;
  nextLangTooltip: string;

  // Top bar
  livesTabName: string;
  livesTabTooltipIdle: string;
  livesTabTooltipOpen: (count: number) => string;
  exitFocus: string;
  exitFocusTitle: string;
  layoutTitleFixed: (full: string) => string;
  layoutTitleSwitch: (full: string) => string;
  reloadAllTitle: string;
  zoomOutTitle: string;
  zoomResetTitle: string;
  zoomInTitle: string;
  soundLabel: string;
  mutedLabel: string;
  globalMuteTitleOn: string;
  globalMuteTitleOff: string;
  ramLabel: string;
  ramTitle: string;
  hideTrayTitle: string;
  themeToLightTitle: string;
  themeToDarkTitle: string;
  settingsLabel: string;
  settingsTitle: string;
  gameLivesBtn: string;
  gameLivesSearching: string;
  gameLivesBtnTitle: (gameName: string) => string;
  gameTabTitle: (gameName: string, count: number, shortcut: string) => string;

  // Updater
  updateChecking: string;
  updateCheckingTitle: string;
  updateDownloadingTitle: (ver: string, pct: number) => string;
  updateInstall: (ver: string) => string;
  updateInstallTitle: string;
  updateAvailable: (ver: string) => string;
  updateAvailableTitle: (ver: string) => string;
  updateAvailableToast: (ver: string) => string;
  topUpdateAvailable: (ver: string) => string;
  topUpdateDownloading: (pct: number) => string;
  topUpdateInstall: (ver: string) => string;
  updateCurrentTitle: (ver: string) => string;
  checkUpdatesBtn: string;
  checkUpdatesChecking: string;
  checkUpdatesDownloading: (pct: number) => string;
  checkUpdatesAvailable: (ver: string) => string;
  checkUpdatesTitle: string;

  // Layout names
  layouts: Record<LayoutMode, { short: string; full: string }>;


  // External browser mode card
  externalBadge: string;
  externalDescFarm: string;
  externalDescGeneric: string;
  externalLaunchSingle: (tag: string) => string;
  externalLaunchGrid: (layoutShort: string, count: number) => string;
  externalNormalWindow: string;
  externalNormalWindowTitle: string;
  externalConfigProfiles: string;
  externalConfigProfilesTitle: string;
  externalOpenOnly: (tag: string, hint: string) => string;
  externalOpenOnlyTitle: (gameName: string, label: string, hint: string) => string;
  externalHint: string;
  externalSwitchEmbedded: string;

  // Panel headers
  panelStatusError: string;
  panelStatusLoading: string;
  panelStatusConnected: string;
  panelCrashed: string;
  panelLoadError: string;
  panelRecover: string;
  panelRecoverTitle: string;
  panelPopup: string;
  panelPopupTitle: string;
  panelZoomOutTitle: string;
  panelZoomResetTitle: string;
  panelZoomInTitle: string;
  panelUnmuteTitle: string;
  panelMuteGlobalTitle: string;
  panelMuteTitle: string;
  panelReloadTitle: string;
  panelOpenExternalTitle: string;
  panelRestoreGridTitle: string;
  panelMaximizeTitle: string;
  panelDevToolsTitle: string;
  panelCloseProfileTitle: (label: string) => string;

  // Settings Modal
  modalTitle: string;
  modalCloseTitle: string;
  tabGames: string;
  tabProfiles: string;
  tabExtensions: string;

  // Games tab
  gamesSidebarTitle: string;
  btnAddGame: string;
  fieldGameName: string;
  fieldGameNamePlaceholder: string;
  fieldAccentColor: string;
  fieldGameUrl: string;
  fieldGameUrlPlaceholder: string;
  fieldDefaultLayout: string;
  fieldLaunchMode: string;
  launchModeEmbedded: string;
  launchModeExternal: string;
  fieldParticipatingProfiles: string;
  maxProfilesLimit: (n: number) => string;
  btnDeleteGame: string;
  deleteGameSaveFirst: string;
  deleteGameKeepOne: string;
  deleteGameTitle: string;
  btnCancel: string;
  btnSave: string;

  // Profiles tab
  profileNameLabel: (position: number) => string;
  profileBrowserLabel: string;
  profileBrowserIsolated: string;
  profileBrowserCustom: (hint: string) => string;
  profileOpenBrowser: string;
  profileOpenBrowserTitle: string;
  profileClearSession: string;
  profileClearConfirm: (label: string) => string;
  btnSaveProfiles: string;

  // Extensions tab
  extensionsInfoHtml: string;
  btnExtInstallArchive: string;
  btnExtInstallFolder: string;
  extensionsEmpty: string;
  extStatusError: string;
  extStatusActive: string;
  extStatusLimited: string;
  extStatusPaused: string;
  extCompatWarning: (apis: string[]) => string;
  extBtnSwitchToGames: string;
  extBtnPause: string;
  extBtnEnable: string;
  extBtnRemove: string;
  extRemoveConfirm: (name: string) => string;
  extOpenPopupIn: string;
  extOpenPopupTitle: (name: string, profileLabel: string) => string;
  extOpenPopupError: (name: string) => string;

  // Huntera Eco Mode
  hunteraEcoBtn: string;
  hunteraEcoBtnTitle: string;
  hunteraEcoExitBtn: string;
  hunteraEcoExitBtnTitle: string;
  hunteraEcoConnecting: string;
  hunteraEcoConnected: string;
  hunteraEcoAuthRequired: string;
  hunteraEcoChallengeRequired: string;
  hunteraEcoSuperseded: string;
  hunteraEcoError: string;
  hunteraEcoSelectCharTitle: string;
  hunteraEcoSelectCharHint: string;
  hunteraEcoOpenGameBtn: string;
  hunteraEcoReconnectBtn: string;
  hunteraEcoAlertsOn: string;
  hunteraEcoAlertsOff: string;
  hunteraEcoAlertsTitle: string;
  hunteraEcoTvBtn: string;
  hunteraEcoTvTitle: string;
  hunteraEcoSecVitals: string;
  hunteraEcoSecPreys: string;
  hunteraEcoSecImbuements: string;
  hunteraEcoSecBestiary: string;
  hunteraEcoSecParty: string;
  hunteraEcoSecAlerts: string;
  hunteraEcoWaitingData: string;
  hunteraEcoTopLoot: string;
  hunteraEcoTopSupplies: string;
  hunteraEcoSecSkills: string;
  hunteraEcoAllBtn: string;
  hunteraEcoAllExitBtn: string;
  hunteraEcoAlertsCfgBtn: string;
  hunteraEcoCity: string;
  hunteraEcoDead: string;
  hunteraEcoTraining: string;
  hunteraEcoLastHunt: string;
  hunteraEcoReason: string;
  hunteraEcoLikelyReason: string;
  hunteraEcoLocalAnalyzer: string;
  hunteraEcoEndReasons: Record<HunteraHuntEndReason, string>;
  hunteraEcoHunting: string;

  // Validation & toasts
  toastKeepOneProfile: string;
  toastMaxProfiles: (max: number) => string;
  toastRamHibernated: (count: number) => string;
  toastRamNone: string;
  errGameNameRequired: string;
  errInvalidUrl: string;
  errSelectOneProfile: string;
  errSaveGame: string;
  errDeleteGame: string;
  errEmptyProfileLabel: (position: number) => string;
  errSaveProfiles: string;
  errThemeToggle: string;
  errLanguageToggle: string;
  toastLanguageChanged: (nativeName: string) => string;
  tabRemoveTitle: (gameName: string) => string;
  confirmDeleteTitle: (gameName: string) => string;
  confirmDeleteBodyHtml: (gameName: string, profileCount: number) => string;
  confirmDeleteClearDataHtml: (host: string) => string;
  confirmDeleteBtn: string;
  toastGameRemoved: (gameName: string) => string;
  toastGameRemovedAndCleared: (gameName: string) => string;
  metricsTooltip: (info: {
    appCpu: string;
    sysCpu: number | null;
    appRam: string;
    procs: number;
    sysUsed: string;
    sysTotal: string;
    sysPct: number;
    hubDisk: string;
    diskFree: string | null;
  }) => string;
  panelMetricsTooltip: (label: string, cpu: string, ram: string) => string;
  tabMetricsIdleSuffix: string;
  metricsModalTitle: string;
  metricsModalSubtitle: string;
  metricsModalSummaryHub: string;
  metricsModalSummarySystem: string;
  metricsModalSummaryDisk: string;
  metricsModalByTabHeading: string;
  metricsModalUnloaded: string;
  metricsModalExternal: string;
  metricsModalProcesses: (n: number) => string;
  metricsModalRefresh: string;
  metricsModalClose: string;
}

export const TRANSLATIONS: Record<AppLanguage, RendererTranslations> = {
  'pt-BR': {
    htmlLang: 'pt-BR',
    langShort: 'PT',
    langNative: 'Português (BR)',
    nextLangTooltip: 'Idioma: Português (BR) — clique para alternar (PT / EN / ES)',

    livesTabName: 'Lives',
    livesTabTooltipIdle: 'Central de Lives — Twitch e Kick (Ctrl+0)',
    livesTabTooltipOpen: (n) => `Central de Lives — ${n} live(s) aberta(s) (Ctrl+0)`,
    exitFocus: 'Sair da tela cheia',
    exitFocusTitle: 'Sair do modo maximizado (Esc)',
    layoutTitleFixed: (full) => `Layout fixo: ${full}`,
    layoutTitleSwitch: (full) => `Disposição das telas: ${full}. Clique para alternar.`,
    reloadAllTitle: 'Recarregar telas — atualiza todas as janelas do jogo ativo',
    zoomOutTitle: 'Diminuir zoom de todas as telas',
    zoomResetTitle: 'Zoom de todas as telas. Clique para voltar ao automático',
    zoomInTitle: 'Aumentar zoom de todas as telas',
    soundLabel: 'Som',
    mutedLabel: 'Mudo',
    globalMuteTitleOn: 'Som global silenciado — clique para ativar o áudio de todas as telas',
    globalMuteTitleOff: 'Som global — clique para silenciar o áudio de todas as telas',
    ramLabel: 'Limpar cache do disco',
    ramTitle: 'Limpar cache temporário de RAM e disco (NÃO pausa nem fecha nenhum jogo ou live, mantém todos os logins)',
    hideTrayTitle: 'Minimizar para a bandeja — esconde a janela mantendo jogos e lives rodando em segundo plano',
    themeToLightTitle: 'Alternar tema — mudar para modo claro',
    themeToDarkTitle: 'Alternar tema — mudar para modo escuro',
    settingsLabel: 'Configurar',
    settingsTitle: 'Cor do app, idioma, jogos, contas e extensões',
    gameLivesBtn: 'Lives',
    gameLivesSearching: 'Buscando...',
    gameLivesBtnTitle: (name) => `Buscar e abrir lives parceiras ao vivo de ${name} na aba Lives`,
    gameTabTitle: (name, count, sc) => `${name} — ${count} tela(s)${sc}`,

    updateChecking: '...',
    updateCheckingTitle: 'Verificando atualizações no GitHub...',
    updateDownloadingTitle: (ver, pct) => `Baixando v${ver} (${pct}%)...`,
    updateInstall: (ver) => `Instalar v${ver}`,
    updateInstallTitle: 'Atualização baixada — clique para instalar',
    updateAvailable: (ver) => `Original v${ver}`,
    updateAvailableTitle: (ver) => `O projeto original lançou a v${ver} — clique para ver as novidades no GitHub (nada é instalado)`,
    updateAvailableToast: (ver) => `O projeto original lançou a v${ver}. O botão verde mostra as novidades no GitHub, sem instalar nada.`,
    topUpdateAvailable: (ver) => `Original v${ver}`,
    topUpdateDownloading: (pct) => `Baixando ${pct}%`,
    topUpdateInstall: (ver) => `Instalar v${ver}`,
    updateCurrentTitle: (ver) => `MithHub v${ver} — clique para verificar atualizações`,
    checkUpdatesBtn: 'Verificar atualizações',
    checkUpdatesChecking: 'Verificando...',
    checkUpdatesDownloading: (pct) => `Baixando ${pct}%`,
    checkUpdatesAvailable: (ver) => `Original v${ver}`,
    checkUpdatesTitle: 'Verificar se há nova versão disponível no GitHub',

    layouts: {
      'grid-2x2': { short: '2×2', full: 'Grid 2×2' },
      'three-wide': { short: '2+1', full: '2 em cima + 1 largo' },
      'three-centered': { short: '3C', full: '2 em cima + 1 centralizado' },
      'single-full': { short: '1×1', full: 'Tela Cheia' },
      'single-quadrant': { short: '¼', full: 'Quadrante 1/4' },
    },


    externalBadge: 'Abre no Chrome ou Edge',
    externalDescFarm: 'O Farm Ricochet entra com Google ou Ronin, e o Google não deixa fazer isso dentro do hub. Por isso ele abre em janelas separadas do Chrome ou Edge, uma por conta.',
    externalDescGeneric: 'Este jogo abre em janelas separadas do Chrome ou Edge, uma por conta, com o login do Google e as extensões do navegador.',
    externalLaunchSingle: (name) => `Abrir ${name}`,
    externalLaunchGrid: (layout, count) => `Abrir as ${count} contas (${layout})`,
    externalNormalWindow: 'Janela com extensões',
    externalNormalWindowTitle: 'Abre janela completa com barra de extensões (útil para instalar Ronin Wallet)',
    externalConfigProfiles: 'Escolher perfis do navegador',
    externalConfigProfilesTitle: 'Cada conta pode usar uma pasta só do hub ou um perfil que você já tem',
    externalOpenOnly: (tag, hint) => `Abrir só ${tag}${hint}`,
    externalOpenOnlyTitle: (gameName, label, hint) =>
      `Abrir ${gameName} com ${label}${hint ? ` (${hint})` : ' (perfil isolado)'}`,
    externalHint:
      'Dica: se uma janela desse perfil já estiver aberta, feche-a antes para o Chrome/Edge aplicar a nova posição da grade.',
    externalSwitchEmbedded: 'Abrir dentro do hub',

    panelStatusError: 'Painel encerrado com erro',
    panelStatusLoading: 'Carregando...',
    panelStatusConnected: 'Conectado',
    panelCrashed: 'Processo encerrado',
    panelLoadError: 'Erro ao carregar',
    panelRecover: 'Recuperar',
    panelRecoverTitle: 'Recuperar e recarregar esta tela',
    panelPopup: 'Popup',
    panelPopupTitle: 'Focar janela popup aberta por este perfil',
    panelZoomOutTitle: 'Diminuir zoom desta tela',
    panelZoomResetTitle: 'Voltar esta tela ao zoom automático',
    panelZoomInTitle: 'Aumentar zoom desta tela',
    panelUnmuteTitle: 'Ativar som deste perfil',
    panelMuteGlobalTitle: 'Áudio global silenciado (clique para silenciar este perfil individualmente)',
    panelMuteTitle: 'Silenciar este perfil',
    panelReloadTitle: 'Recarregar esta tela',
    panelOpenExternalTitle: 'Abrir este perfil no Chrome/Edge oficial (isolado — para Login Google)',
    panelRestoreGridTitle: 'Restaurar grade (Esc)',
    panelMaximizeTitle: 'Maximizar esta tela',
    panelDevToolsTitle: 'Abrir DevTools desta tela',
    panelCloseProfileTitle: (label) => `Desligar ${label} neste jogo`,

    modalTitle: 'Configurações',
    modalCloseTitle: 'Fechar (Esc)',
    tabGames: 'Jogos',
    tabProfiles: 'Contas',
    tabExtensions: 'Extensões',

    gamesSidebarTitle: 'Seus jogos',
    btnAddGame: 'Novo jogo',
    fieldGameName: 'Nome do jogo',
    fieldGameNamePlaceholder: 'Ex.: PokeIdle',
    fieldAccentColor: 'Cor do jogo',
    fieldGameUrl: 'Endereço do jogo',
    fieldGameUrlPlaceholder: 'https://exemplo.com/',
    fieldDefaultLayout: 'Disposição das telas',
    fieldLaunchMode: 'Onde abrir',
    launchModeEmbedded: 'Dentro do hub',
    launchModeExternal: 'No Chrome ou Edge (login do Google, Ronin)',
    fieldParticipatingProfiles: 'Contas neste jogo',
    maxProfilesLimit: (n) =>
      n === 1
        ? 'Limite de 1 conta (regra oficial do jogo)'
        : `Limite de ${n} contas (regra oficial do jogo)`,
    btnDeleteGame: 'Excluir jogo',
    deleteGameSaveFirst: 'Salve o jogo antes de excluí-lo',
    deleteGameKeepOne: 'Mantenha pelo menos 1 jogo cadastrado',
    deleteGameTitle: 'Excluir este jogo',
    btnCancel: 'Cancelar',
    btnSave: 'Salvar',

    profileNameLabel: (n) => `Nome da conta ${n}`,
    profileBrowserLabel: 'Se o jogo abrir no Chrome ou Edge',
    profileBrowserIsolated: 'Pasta só do hub (padrão)',
    profileBrowserCustom: (hint) => `Perfil configurado: ${hint}`,
    profileOpenBrowser: 'Abrir no Chrome/Edge',
    profileOpenBrowserTitle: 'Abrir o jogo ativo usando este perfil no Chrome/Edge oficial',
    profileClearSession: 'Limpar sessão',
    profileClearConfirm: (label) =>
      `Limpar a sessão de "${label}"? Isso encerra os logins e apaga os dados locais dos sites deste perfil.`,
    btnSaveProfiles: 'Salvar',

    extensionsInfoHtml: 'Extensões do Chrome para os jogos que abrem dentro do hub, como carteiras. Algumas só funcionam no Chrome ou Edge de verdade; nesse caso aparece um aviso aqui.',
    btnExtInstallArchive: 'Instalar .crx ou .zip',
    btnExtInstallFolder: 'Instalar pasta',
    extensionsEmpty: 'Nenhuma extensão instalada.',
    extStatusError: 'Erro ao carregar',
    extStatusActive: 'Ativa',
    extStatusLimited: 'Requer Chrome/Edge',
    extStatusPaused: 'Pausada',
    extCompatWarning: (apis) =>
      `Usa recursos só do Chrome (${apis.join(', ')}). Se a tela ficar em branco, mude o jogo para abrir no Chrome ou Edge e instale a extensão lá.`,
    extBtnSwitchToGames: 'Abrir a aba Jogos',
    extBtnPause: 'Pausar',
    extBtnEnable: 'Ativar',
    extBtnRemove: 'Remover',
    extRemoveConfirm: (name) => `Remover a extensão "${name}" de todas as contas?`,
    extOpenPopupIn: 'Abrir em:',
    extOpenPopupTitle: (name, label) => `Abrir "${name}" na sessão de ${label}`,
    extOpenPopupError: (name) => `Não foi possível abrir o popup de ${name}.`,

    hunteraEcoBtn: 'Eco',
    hunteraEcoBtnTitle: 'Ativar Modo Economia do Huntera — fecha a aba do navegador (poupa CPU/RAM) e mostra painel ao vivo de XP/h, Profit/h, stamina, preys, imbuements e alertas',
    hunteraEcoExitBtn: 'Abrir jogo',
    hunteraEcoExitBtnTitle: 'Sair do Modo Economia e reabrir o navegador do Huntera neste perfil',
    hunteraEcoConnecting: 'Conectando ao Huntera...',
    hunteraEcoConnected: 'Modo Economia ativo',
    hunteraEcoAuthRequired: 'Login necessário no Huntera',
    hunteraEcoChallengeRequired: 'Verificação anti-bot (Turnstile)',
    hunteraEcoSuperseded: 'Conectado em outro lugar',
    hunteraEcoError: 'Erro na conexão',
    hunteraEcoSelectCharTitle: 'Escolha o personagem para acompanhar',
    hunteraEcoSelectCharHint: 'Conexão somente leitura via sessão do perfil (sem navegador aberto).',
    hunteraEcoOpenGameBtn: 'Abrir navegador do jogo',
    hunteraEcoReconnectBtn: 'Reconectar',
    hunteraEcoAlertsOn: 'Alertas ON',
    hunteraEcoAlertsOff: 'Alertas OFF',
    hunteraEcoAlertsTitle: 'Avisos nativos de morte, caçada parada, stamina baixa, prey ou imbuement acabando',
    hunteraEcoTvBtn: 'Stamina ×1.5 (só no jogo)',
    hunteraEcoTvTitle: 'O bônus de +50% stamina do Huntera exige a janela da live aberta dentro do navegador do jogo (bônus de loot/follow da Twitch vinculada continuam ativos no Modo Economia)',
    hunteraEcoSecVitals: 'Status & Stamina',
    hunteraEcoSecPreys: 'Preys ativas',
    hunteraEcoSecImbuements: 'Imbuements',
    hunteraEcoSecBestiary: 'Bestiário da caçada',
    hunteraEcoSecParty: 'Party (DPS / Cura)',
    hunteraEcoSecAlerts: 'Últimos alertas',
    hunteraEcoWaitingData: 'Aguardando telemetria ao vivo do servidor...',
    hunteraEcoTopLoot: 'Principais loots',
    hunteraEcoTopSupplies: 'Principais gastos (supplies)',
    hunteraEcoSecSkills: 'Skills & Magic',
    hunteraEcoAllBtn: 'Eco todos',
    hunteraEcoAllExitBtn: 'Abrir todos',
    hunteraEcoAlertsCfgBtn: 'Alertas & Discord',
    hunteraEcoCity: 'Cidade / Fora de hunt',
    hunteraEcoDead: 'Morto — abra o jogo para reviver',
    hunteraEcoTraining: 'Treinando / Fora de hunt',
    hunteraEcoLastHunt: 'Última hunt',
    hunteraEcoReason: 'Motivo',
    hunteraEcoLikelyReason: 'Motivo provável',
    hunteraEcoLocalAnalyzer: 'Contagem local desde que o Eco conectou (loot a preço de NPC, sem descontar supplies).',
    hunteraEcoEndReasons: {
      left: 'saiu da hunt',
      died: 'morreu',
      stamina: 'stamina acabou',
      session: 'sessão grátis acabou',
      gold: 'gold acabando',
      capacity: 'capacidade/mochila cheia',
      party: 'party voltou',
      loggedOut: 'conexão caiu',
    },
    hunteraEcoHunting: 'Caçando',

    toastKeepOneProfile: 'Mantenha pelo menos 1 perfil ativo (ou remova o jogo em Configurar).',
    toastMaxProfiles: (max) => `Este jogo permite no máximo ${max} perfil(is).`,
    toastRamHibernated: (count) => `Cache limpo em ${count} sessões sem pausar nenhum jogo ou live.`,
    toastRamNone: 'Cache já está limpo.',
    errGameNameRequired: 'Informe um nome para o jogo.',
    errInvalidUrl: 'Informe uma URL válida começando com http:// ou https://.',
    errSelectOneProfile: 'Escolha pelo menos 1 conta.',
    errSaveGame: 'Não foi possível salvar o jogo.',
    errDeleteGame: 'Não foi possível excluir o jogo.',
    errEmptyProfileLabel: (n) => `A conta ${n} precisa de um nome.`,
    errSaveProfiles: 'Não foi possível salvar as contas.',
    errThemeToggle: 'Erro ao alternar tema.',
    errLanguageToggle: 'Erro ao alterar idioma.',
    toastLanguageChanged: (name) => `Idioma alterado para ${name}.`,
    tabRemoveTitle: (name) => `Remover ${name}`,
    confirmDeleteTitle: (name) => `Remover "${name}"?`,
    confirmDeleteBodyHtml: (name, count) =>
      `<strong>${escapeHtml(name)}</strong> sai da barra lateral e as telas abertas dele fecham (${count}). Seus logins ficam guardados: se adicionar o jogo de novo, as contas continuam lá.`,
    confirmDeleteClearDataHtml: (host) =>
      `<strong>Apagar também os logins deste jogo</strong> (tudo que <code>${escapeHtml(host)}</code> guardou neste PC). Os outros jogos não mudam.`,
    confirmDeleteBtn: 'Remover jogo',
    toastGameRemoved: (name) => `${name} removido.`,
    toastGameRemovedAndCleared: (name) => `${name} removido e logins apagados.`,
    metricsTooltip: ({ appCpu, sysCpu, appRam, procs, sysUsed, sysTotal, sysPct, hubDisk, diskFree }) =>
      [
        `CPU do Hub: ${appCpu}${sysCpu !== null ? ` · PC: ${sysCpu}%` : ''}`,
        `RAM do Hub: ${appRam} (${procs} processos)`,
        `RAM do PC: ${sysUsed} / ${sysTotal} (${sysPct}%)`,
        `Dados do Hub em disco: ${hubDisk}`,
        diskFree ? `Espaço livre no disco: ${diskFree}` : null,
        'Clique para ver o consumo separado por aba e perfil',
      ]
        .filter(Boolean)
        .join('\n'),
    panelMetricsTooltip: (label, cpu, ram) => `${label} — CPU ${cpu} · RAM ${ram}`,
    tabMetricsIdleSuffix: '0 MB (não aberta)',
    metricsModalTitle: 'Consumo',
    metricsModalSubtitle: 'Processador e memória de cada jogo, conta e live.',
    metricsModalSummaryHub: 'Hub (total)',
    metricsModalSummarySystem: 'Computador',
    metricsModalSummaryDisk: 'Disco',
    metricsModalByTabHeading: 'Por tela',
    metricsModalUnloaded: 'Não aberta',
    metricsModalExternal: 'Navegador externo',
    metricsModalProcesses: (n) => (n === 1 ? '1 processo' : `${n} processos`),
    metricsModalRefresh: 'Atualizar',
    metricsModalClose: 'Fechar',
  },

  en: {
    htmlLang: 'en',
    langShort: 'EN',
    langNative: 'English',
    nextLangTooltip: 'Language: English — click to switch (PT / EN / ES)',

    livesTabName: 'Streams',
    livesTabTooltipIdle: 'Streams Hub — Twitch & Kick (Ctrl+0)',
    livesTabTooltipOpen: (n) => `Streams Hub — ${n} open stream(s) (Ctrl+0)`,
    exitFocus: 'Exit full screen',
    exitFocusTitle: 'Exit maximized view (Esc)',
    layoutTitleFixed: (full) => `Fixed layout: ${full}`,
    layoutTitleSwitch: (full) => `Screen layout: ${full}. Click to switch.`,
    reloadAllTitle: 'Reload screens — refresh all panels of the active game',
    zoomOutTitle: 'Zoom out all screens',
    zoomResetTitle: 'Zoom of every screen. Click to go back to automatic',
    zoomInTitle: 'Zoom in all screens',
    soundLabel: 'Sound',
    mutedLabel: 'Muted',
    globalMuteTitleOn: 'Global audio muted — click to unmute all screens',
    globalMuteTitleOff: 'Global audio — click to mute all screens',
    ramLabel: 'Clear disk cache',
    ramTitle: 'Clear temporary RAM & disk caches (does NOT pause or close any game or stream; keeps all logins)',
    hideTrayTitle: 'Minimize to system tray — hides the window while keeping games and streams running',
    themeToLightTitle: 'Switch theme — change to light mode',
    themeToDarkTitle: 'Switch theme — change to dark mode',
    settingsLabel: 'Settings',
    settingsTitle: 'App color, language, games, accounts and extensions',
    gameLivesBtn: 'Streams',
    gameLivesSearching: 'Loading...',
    gameLivesBtnTitle: (name) => `Find and open live partner streams for ${name} in the Streams tab`,
    gameTabTitle: (name, count, sc) => `${name} — ${count} screen(s)${sc}`,

    updateChecking: '...',
    updateCheckingTitle: 'Checking for updates on GitHub...',
    updateDownloadingTitle: (ver, pct) => `Downloading v${ver} (${pct}%)...`,
    updateInstall: (ver) => `Install v${ver}`,
    updateInstallTitle: 'Update downloaded — click to install',
    updateAvailable: (ver) => `Original v${ver}`,
    updateAvailableTitle: (ver) => `The original project released v${ver} — click to see what's new on GitHub (nothing is installed)`,
    updateAvailableToast: (ver) => `The original project released v${ver}. The green button shows what's new on GitHub; nothing is installed.`,
    topUpdateAvailable: (ver) => `Original v${ver}`,
    topUpdateDownloading: (pct) => `Downloading ${pct}%`,
    topUpdateInstall: (ver) => `Install v${ver}`,
    updateCurrentTitle: (ver) => `MithHub v${ver} — click to check for updates`,
    checkUpdatesBtn: 'Check for updates',
    checkUpdatesChecking: 'Checking...',
    checkUpdatesDownloading: (pct) => `Downloading ${pct}%`,
    checkUpdatesAvailable: (ver) => `Original v${ver}`,
    checkUpdatesTitle: 'Check if a new release is available on GitHub',

    layouts: {
      'grid-2x2': { short: '2×2', full: '2×2 Grid' },
      'three-wide': { short: '2+1', full: '2 Top + 1 Wide' },
      'three-centered': { short: '3C', full: '2 Top + 1 Centered' },
      'single-full': { short: '1×1', full: 'Full Screen' },
      'single-quadrant': { short: '¼', full: '1/4 Quadrant' },
    },


    externalBadge: 'Opens in Chrome or Edge',
    externalDescFarm: 'Farm Ricochet signs in with Google or Ronin, and Google does not allow that inside the hub. So it opens in separate Chrome or Edge windows, one per account.',
    externalDescGeneric: 'This game opens in separate Chrome or Edge windows, one per account, with Google sign-in and browser extensions.',
    externalLaunchSingle: (name) => `Open ${name}`,
    externalLaunchGrid: (layout, count) => `Open all ${count} accounts (${layout})`,
    externalNormalWindow: 'Window with extensions',
    externalNormalWindowTitle: 'Opens a full browser window with the extensions bar (handy for installing Ronin Wallet)',
    externalConfigProfiles: 'Choose browser profiles',
    externalConfigProfilesTitle: 'Each account can use a folder only for the hub or a profile you already have',
    externalOpenOnly: (tag, hint) => `Open only ${tag}${hint}`,
    externalOpenOnlyTitle: (gameName, label, hint) =>
      `Open ${gameName} with ${label}${hint ? ` (${hint})` : ' (isolated profile)'}`,
    externalHint:
      'Tip: if a window for this profile is already open, close it first so Chrome/Edge applies the new grid position.',
    externalSwitchEmbedded: 'Open inside the hub',

    panelStatusError: 'Panel closed with error',
    panelStatusLoading: 'Loading...',
    panelStatusConnected: 'Connected',
    panelCrashed: 'Process crashed',
    panelLoadError: 'Failed to load',
    panelRecover: 'Recover',
    panelRecoverTitle: 'Recover and reload this panel',
    panelPopup: 'Popup',
    panelPopupTitle: 'Focus popup window opened by this profile',
    panelZoomOutTitle: 'Zoom out this panel',
    panelZoomResetTitle: 'Back to the automatic zoom',
    panelZoomInTitle: 'Zoom in this panel',
    panelUnmuteTitle: 'Unmute this profile',
    panelMuteGlobalTitle: 'Global audio is muted (click to mute this profile individually)',
    panelMuteTitle: 'Mute this profile',
    panelReloadTitle: 'Reload this panel',
    panelOpenExternalTitle: 'Open this profile in official Chrome/Edge (isolated — for Google Sign-In)',
    panelRestoreGridTitle: 'Restore grid (Esc)',
    panelMaximizeTitle: 'Maximize this panel',
    panelDevToolsTitle: 'Open DevTools for this panel',
    panelCloseProfileTitle: (label) => `Disable ${label} in this game`,

    modalTitle: 'Settings',
    modalCloseTitle: 'Close (Esc)',
    tabGames: 'Games',
    tabProfiles: 'Accounts',
    tabExtensions: 'Extensions',

    gamesSidebarTitle: 'Your games',
    btnAddGame: 'New game',
    fieldGameName: 'Game name',
    fieldGameNamePlaceholder: 'e.g. PokeIdle',
    fieldAccentColor: 'Game color',
    fieldGameUrl: 'Game address',
    fieldGameUrlPlaceholder: 'https://example.com/',
    fieldDefaultLayout: 'Screen layout',
    fieldLaunchMode: 'Where to open',
    launchModeEmbedded: 'Inside the hub',
    launchModeExternal: 'In Chrome or Edge (Google sign-in, Ronin)',
    fieldParticipatingProfiles: 'Accounts in this game',
    maxProfilesLimit: (n) =>
      n === 1
        ? '1 account limit (official game rule)'
        : `${n} accounts limit (official game rule)`,
    btnDeleteGame: 'Delete game',
    deleteGameSaveFirst: 'Save the game before deleting it',
    deleteGameKeepOne: 'Keep at least 1 game saved',
    deleteGameTitle: 'Delete this game',
    btnCancel: 'Cancel',
    btnSave: 'Save',

    profileNameLabel: (n) => `Name of account ${n}`,
    profileBrowserLabel: 'When a game opens in Chrome or Edge',
    profileBrowserIsolated: 'A folder only for the hub (default)',
    profileBrowserCustom: (hint) => `Configured profile: ${hint}`,
    profileOpenBrowser: 'Open in Chrome/Edge',
    profileOpenBrowserTitle: 'Open the active game with this profile in official Chrome/Edge',
    profileClearSession: 'Clear session',
    profileClearConfirm: (label) =>
      `Clear session for "${label}"? This signs out and removes local site data for this profile.`,
    btnSaveProfiles: 'Save',

    extensionsInfoHtml: 'Chrome extensions for the games that open inside the hub, such as wallets. Some only work in the real Chrome or Edge; a warning shows up here when that happens.',
    btnExtInstallArchive: 'Install .crx or .zip',
    btnExtInstallFolder: 'Install folder',
    extensionsEmpty: 'No extensions installed.',
    extStatusError: 'Load error',
    extStatusActive: 'Active',
    extStatusLimited: 'Needs Chrome/Edge',
    extStatusPaused: 'Paused',
    extCompatWarning: (apis) =>
      `Uses Chrome-only features (${apis.join(', ')}). If the screen stays blank, set the game to open in Chrome or Edge and install the extension there.`,
    extBtnSwitchToGames: 'Open the Games tab',
    extBtnPause: 'Pause',
    extBtnEnable: 'Enable',
    extBtnRemove: 'Remove',
    extRemoveConfirm: (name) => `Remove extension "${name}" from all accounts?`,
    extOpenPopupIn: 'Open in:',
    extOpenPopupTitle: (name, label) => `Open "${name}" in ${label}'s session`,
    extOpenPopupError: (name) => `Could not open popup for ${name}.`,

    hunteraEcoBtn: 'Eco',
    hunteraEcoBtnTitle: 'Enable Huntera Eco Mode — suspends the game browser (saves CPU/RAM) and shows live XP/h, Profit/h, stamina, preys, imbuements & alerts',
    hunteraEcoExitBtn: 'Open game',
    hunteraEcoExitBtnTitle: 'Exit Eco Mode and reopen the Huntera browser panel for this profile',
    hunteraEcoConnecting: 'Connecting to Huntera...',
    hunteraEcoConnected: 'Eco Mode active',
    hunteraEcoAuthRequired: 'Huntera sign-in required',
    hunteraEcoChallengeRequired: 'Anti-bot check (Turnstile)',
    hunteraEcoSuperseded: 'Connected elsewhere',
    hunteraEcoError: 'Connection error',
    hunteraEcoSelectCharTitle: 'Choose character to monitor',
    hunteraEcoSelectCharHint: 'Read-only connection using this profile session (browser closed).',
    hunteraEcoOpenGameBtn: 'Open game browser',
    hunteraEcoReconnectBtn: 'Reconnect',
    hunteraEcoAlertsOn: 'Alerts ON',
    hunteraEcoAlertsOff: 'Alerts OFF',
    hunteraEcoAlertsTitle: 'OS notifications for death, stopped hunt, low stamina, prey or imbuement ending',
    hunteraEcoTvBtn: 'Stamina ×1.5 (in-browser)',
    hunteraEcoTvTitle: 'Huntera +50% stamina bonus requires the Twitch embed open inside the game browser (linked Twitch broadcast/follow loot bonuses remain active in Eco Mode)',
    hunteraEcoSecVitals: 'Vitals & Stamina',
    hunteraEcoSecPreys: 'Active Preys',
    hunteraEcoSecImbuements: 'Imbuements',
    hunteraEcoSecBestiary: 'Hunt Bestiary',
    hunteraEcoSecParty: 'Party (DPS / Healing)',
    hunteraEcoSecAlerts: 'Recent Alerts',
    hunteraEcoWaitingData: 'Waiting for live server telemetry...',
    hunteraEcoTopLoot: 'Top loot',
    hunteraEcoTopSupplies: 'Top supplies',
    hunteraEcoSecSkills: 'Skills & Magic',
    hunteraEcoAllBtn: 'Eco all',
    hunteraEcoAllExitBtn: 'Open all',
    hunteraEcoAlertsCfgBtn: 'Alerts & Discord',
    hunteraEcoCity: 'City / Idle',
    hunteraEcoDead: 'Dead — open the game to revive',
    hunteraEcoTraining: 'Training / Not hunting',
    hunteraEcoLastHunt: 'Last hunt',
    hunteraEcoReason: 'Reason',
    hunteraEcoLikelyReason: 'Likely reason',
    hunteraEcoLocalAnalyzer: 'Counted locally since Eco connected (loot at NPC price, supplies not deducted).',
    hunteraEcoEndReasons: {
      left: 'left the hunt',
      died: 'died',
      stamina: 'stamina ran out',
      session: 'free session ended',
      gold: 'gold running low',
      capacity: 'capacity/backpack full',
      party: 'party went back',
      loggedOut: 'connection dropped',
    },
    hunteraEcoHunting: 'Hunting',

    toastKeepOneProfile: 'Keep at least 1 active profile (or remove the game in Settings).',
    toastMaxProfiles: (max) => `This game allows at most ${max} profile(s).`,
    toastRamHibernated: (count) => `Cleared caches across ${count} sessions without pausing any game or stream.`,
    toastRamNone: 'Caches are already clean.',
    errGameNameRequired: 'Please enter a game name.',
    errInvalidUrl: 'Please enter a valid URL starting with http:// or https://.',
    errSelectOneProfile: 'Choose at least 1 account.',
    errSaveGame: 'Could not save the game.',
    errDeleteGame: 'Could not delete the game.',
    errEmptyProfileLabel: (n) => `Account ${n} needs a name.`,
    errSaveProfiles: 'Could not save the accounts.',
    errThemeToggle: 'Failed to switch theme.',
    errLanguageToggle: 'Failed to change language.',
    toastLanguageChanged: (name) => `Language changed to ${name}.`,
    tabRemoveTitle: (name) => `Remove ${name}`,
    confirmDeleteTitle: (name) => `Remove "${name}"?`,
    confirmDeleteBodyHtml: (name, count) =>
      `<strong>${escapeHtml(name)}</strong> leaves the sidebar and its open screens close (${count}). Your sign-ins are kept: add the game again and the accounts are still there.`,
    confirmDeleteClearDataHtml: (host) =>
      `<strong>Also erase the sign-ins of this game</strong> (everything <code>${escapeHtml(host)}</code> saved on this PC). Other games do not change.`,
    confirmDeleteBtn: 'Remove game',
    toastGameRemoved: (name) => `${name} removed.`,
    toastGameRemovedAndCleared: (name) => `${name} removed and sign-ins erased.`,
    metricsTooltip: ({ appCpu, sysCpu, appRam, procs, sysUsed, sysTotal, sysPct, hubDisk, diskFree }) =>
      [
        `Hub CPU: ${appCpu}${sysCpu !== null ? ` · PC: ${sysCpu}%` : ''}`,
        `Hub RAM: ${appRam} (${procs} processes)`,
        `System RAM: ${sysUsed} / ${sysTotal} (${sysPct}%)`,
        `Hub disk usage: ${hubDisk}`,
        diskFree ? `Free disk space: ${diskFree}` : null,
        'Click to view per-tab and per-profile usage',
      ]
        .filter(Boolean)
        .join('\n'),
    panelMetricsTooltip: (label, cpu, ram) => `${label} — CPU ${cpu} · RAM ${ram}`,
    tabMetricsIdleSuffix: '0 MB (not opened)',
    metricsModalTitle: 'Usage',
    metricsModalSubtitle: 'CPU and memory of each game, account and stream.',
    metricsModalSummaryHub: 'Hub (total)',
    metricsModalSummarySystem: 'System',
    metricsModalSummaryDisk: 'Disk',
    metricsModalByTabHeading: 'By screen',
    metricsModalUnloaded: 'Not opened',
    metricsModalExternal: 'External browser',
    metricsModalProcesses: (n) => (n === 1 ? '1 process' : `${n} processes`),
    metricsModalRefresh: 'Refresh',
    metricsModalClose: 'Close',
  },

  es: {
    htmlLang: 'es',
    langShort: 'ES',
    langNative: 'Español',
    nextLangTooltip: 'Idioma: Español — haz clic para cambiar (PT / EN / ES)',

    livesTabName: 'Directos',
    livesTabTooltipIdle: 'Central de Directos — Twitch y Kick (Ctrl+0)',
    livesTabTooltipOpen: (n) => `Central de Directos — ${n} directo(s) abierto(s) (Ctrl+0)`,
    exitFocus: 'Salir de pantalla completa',
    exitFocusTitle: 'Salir del modo maximizado (Esc)',
    layoutTitleFixed: (full) => `Diseño fijo: ${full}`,
    layoutTitleSwitch: (full) => `Diseño de pantallas: ${full}. Haz clic para cambiar.`,
    reloadAllTitle: 'Recargar pantallas — actualiza todas las ventanas del juego activo',
    zoomOutTitle: 'Alejar zoom de todas las pantallas',
    zoomResetTitle: 'Zoom de todas las pantallas. Haz clic para volver al automático',
    zoomInTitle: 'Acercar zoom de todas las pantallas',
    soundLabel: 'Sonido',
    mutedLabel: 'Silencio',
    globalMuteTitleOn: 'Audio global silenciado — haz clic para activar el audio de todas las pantallas',
    globalMuteTitleOff: 'Audio global — haz clic para silenciar el audio de todas las pantallas',
    ramLabel: 'Limpiar caché del disco',
    ramTitle: 'Limpiar caché temporal de RAM y disco (NO pausa ni cierra ningún juego o directo; mantiene tus sesiones)',
    hideTrayTitle: 'Minimizar a la bandeja — oculta la ventana manteniendo juegos y directos activos',
    themeToLightTitle: 'Cambiar tema — pasar a modo claro',
    themeToDarkTitle: 'Cambiar tema — pasar a modo oscuro',
    settingsLabel: 'Ajustes',
    settingsTitle: 'Color de la app, idioma, juegos, cuentas y extensiones',
    gameLivesBtn: 'Directos',
    gameLivesSearching: 'Buscando...',
    gameLivesBtnTitle: (name) => `Buscar y abrir directos asociados en vivo de ${name} en la pestaña Directos`,
    gameTabTitle: (name, count, sc) => `${name} — ${count} pantalla(s)${sc}`,

    updateChecking: '...',
    updateCheckingTitle: 'Buscando actualizaciones en GitHub...',
    updateDownloadingTitle: (ver, pct) => `Descargando v${ver} (${pct}%)...`,
    updateInstall: (ver) => `Instalar v${ver}`,
    updateInstallTitle: 'Actualización descargada — haz clic para instalar',
    updateAvailable: (ver) => `Original v${ver}`,
    updateAvailableTitle: (ver) => `El proyecto original lanzó la v${ver} — haz clic para ver las novedades en GitHub (no se instala nada)`,
    updateAvailableToast: (ver) => `El proyecto original lanzó la v${ver}. El botón verde muestra las novedades en GitHub, sin instalar nada.`,
    topUpdateAvailable: (ver) => `Original v${ver}`,
    topUpdateDownloading: (pct) => `Descargando ${pct}%`,
    topUpdateInstall: (ver) => `Instalar v${ver}`,
    updateCurrentTitle: (ver) => `MithHub v${ver} — haz clic para buscar actualizaciones`,
    checkUpdatesBtn: 'Buscar actualizaciones',
    checkUpdatesChecking: 'Buscando...',
    checkUpdatesDownloading: (pct) => `Descargando ${pct}%`,
    checkUpdatesAvailable: (ver) => `Original v${ver}`,
    checkUpdatesTitle: 'Comprobar si hay una nueva versión disponible en GitHub',

    layouts: {
      'grid-2x2': { short: '2×2', full: 'Cuadrícula 2×2' },
      'three-wide': { short: '2+1', full: '2 arriba + 1 ancho' },
      'three-centered': { short: '3C', full: '2 arriba + 1 centrado' },
      'single-full': { short: '1×1', full: 'Pantalla Completa' },
      'single-quadrant': { short: '¼', full: 'Cuadrante 1/4' },
    },


    externalBadge: 'Se abre en Chrome o Edge',
    externalDescFarm: 'Farm Ricochet entra con Google o Ronin, y Google no lo permite dentro del hub. Por eso se abre en ventanas separadas de Chrome o Edge, una por cuenta.',
    externalDescGeneric: 'Este juego se abre en ventanas separadas de Chrome o Edge, una por cuenta, con la cuenta de Google y las extensiones del navegador.',
    externalLaunchSingle: (name) => `Abrir ${name}`,
    externalLaunchGrid: (layout, count) => `Abrir las ${count} cuentas (${layout})`,
    externalNormalWindow: 'Ventana con extensiones',
    externalNormalWindowTitle: 'Abre una ventana completa con barra de extensiones (útil para instalar Ronin Wallet)',
    externalConfigProfiles: 'Elegir perfiles del navegador',
    externalConfigProfilesTitle: 'Cada cuenta puede usar una carpeta solo del hub o un perfil que ya tienes',
    externalOpenOnly: (tag, hint) => `Abrir solo ${tag}${hint}`,
    externalOpenOnlyTitle: (gameName, label, hint) =>
      `Abrir ${gameName} con ${label}${hint ? ` (${hint})` : ' (perfil aislado)'}`,
    externalHint:
      'Consejo: si ya hay una ventana abierta para este perfil, ciérrala antes para que Chrome/Edge aplique la nueva posición.',
    externalSwitchEmbedded: 'Abrir dentro del hub',

    panelStatusError: 'Panel cerrado con error',
    panelStatusLoading: 'Cargando...',
    panelStatusConnected: 'Conectado',
    panelCrashed: 'Proceso detenido',
    panelLoadError: 'Error al cargar',
    panelRecover: 'Recuperar',
    panelRecoverTitle: 'Recuperar y recargar esta pantalla',
    panelPopup: 'Popup',
    panelPopupTitle: 'Enfocar ventana emergente abierta por este perfil',
    panelZoomOutTitle: 'Alejar zoom de esta pantalla',
    panelZoomResetTitle: 'Volver esta pantalla al zoom automático',
    panelZoomInTitle: 'Acercar zoom de esta pantalla',
    panelUnmuteTitle: 'Activar sonido de este perfil',
    panelMuteGlobalTitle: 'Audio global silenciado (haz clic para silenciar este perfil individualmente)',
    panelMuteTitle: 'Silenciar este perfil',
    panelReloadTitle: 'Recargar esta pantalla',
    panelOpenExternalTitle: 'Abrir este perfil en Chrome/Edge oficial (aislado — para Google)',
    panelRestoreGridTitle: 'Restaurar cuadrícula (Esc)',
    panelMaximizeTitle: 'Maximizar esta pantalla',
    panelDevToolsTitle: 'Abrir DevTools de esta pantalla',
    panelCloseProfileTitle: (label) => `Desactivar ${label} en este juego`,

    modalTitle: 'Ajustes',
    modalCloseTitle: 'Cerrar (Esc)',
    tabGames: 'Juegos',
    tabProfiles: 'Cuentas',
    tabExtensions: 'Extensiones',

    gamesSidebarTitle: 'Tus juegos',
    btnAddGame: 'Nuevo juego',
    fieldGameName: 'Nombre del juego',
    fieldGameNamePlaceholder: 'Ej.: PokeIdle',
    fieldAccentColor: 'Color del juego',
    fieldGameUrl: 'Dirección del juego',
    fieldGameUrlPlaceholder: 'https://ejemplo.com/',
    fieldDefaultLayout: 'Disposición de las pantallas',
    fieldLaunchMode: 'Dónde abrir',
    launchModeEmbedded: 'Dentro del hub',
    launchModeExternal: 'En Chrome o Edge (cuenta de Google, Ronin)',
    fieldParticipatingProfiles: 'Cuentas en este juego',
    maxProfilesLimit: (n) =>
      n === 1
        ? 'Límite de 1 cuenta (regla oficial del juego)'
        : `Límite de ${n} cuentas (regla oficial del juego)`,
    btnDeleteGame: 'Eliminar juego',
    deleteGameSaveFirst: 'Guarda el juego antes de eliminarlo',
    deleteGameKeepOne: 'Mantén al menos 1 juego guardado',
    deleteGameTitle: 'Eliminar este juego',
    btnCancel: 'Cancelar',
    btnSave: 'Guardar',

    profileNameLabel: (n) => `Nombre de la cuenta ${n}`,
    profileBrowserLabel: 'Si el juego se abre en Chrome o Edge',
    profileBrowserIsolated: 'Carpeta solo del hub (predeterminada)',
    profileBrowserCustom: (hint) => `Perfil configurado: ${hint}`,
    profileOpenBrowser: 'Abrir en Chrome/Edge',
    profileOpenBrowserTitle: 'Abrir el juego activo usando este perfil en Chrome/Edge oficial',
    profileClearSession: 'Limpiar sesión',
    profileClearConfirm: (label) =>
      `¿Limpiar la sesión de "${label}"? Esto cerrará sesión y borrará los datos locales de este perfil.`,
    btnSaveProfiles: 'Guardar',

    extensionsInfoHtml: 'Extensiones de Chrome para los juegos que se abren dentro del hub, como billeteras. Algunas solo funcionan en Chrome o Edge de verdad; en ese caso aparece un aviso aquí.',
    btnExtInstallArchive: 'Instalar .crx o .zip',
    btnExtInstallFolder: 'Instalar carpeta',
    extensionsEmpty: 'No hay extensiones instaladas.',
    extStatusError: 'Error al cargar',
    extStatusActive: 'Activa',
    extStatusLimited: 'Requiere Chrome/Edge',
    extStatusPaused: 'Pausada',
    extCompatWarning: (apis) =>
      `Usa funciones solo de Chrome (${apis.join(', ')}). Si la pantalla queda en blanco, haz que el juego se abra en Chrome o Edge e instala la extensión allí.`,
    extBtnSwitchToGames: 'Abrir la pestaña Juegos',
    extBtnPause: 'Pausar',
    extBtnEnable: 'Activar',
    extBtnRemove: 'Eliminar',
    extRemoveConfirm: (name) => `¿Eliminar la extensión "${name}" de todas las cuentas?`,
    extOpenPopupIn: 'Abrir en:',
    extOpenPopupTitle: (name, label) => `Abrir "${name}" en la sesión de ${label}`,
    extOpenPopupError: (name) => `No se pudo abrir el popup de ${name}.`,

    hunteraEcoBtn: 'Eco',
    hunteraEcoBtnTitle: 'Activar Modo Ahorro de Huntera — cierra la pestaña del navegador (ahorra CPU/RAM) y muestra panel en vivo de XP/h, Profit/h, stamina, preys, imbuements y alertas',
    hunteraEcoExitBtn: 'Abrir juego',
    hunteraEcoExitBtnTitle: 'Salir del Modo Ahorro y reabrir el navegador de Huntera en este perfil',
    hunteraEcoConnecting: 'Conectando con Huntera...',
    hunteraEcoConnected: 'Modo Ahorro activo',
    hunteraEcoAuthRequired: 'Inicia sesión en Huntera',
    hunteraEcoChallengeRequired: 'Verificación anti-bot (Turnstile)',
    hunteraEcoSuperseded: 'Conectado en otro lugar',
    hunteraEcoError: 'Error de conexión',
    hunteraEcoSelectCharTitle: 'Elige el personaje a monitorear',
    hunteraEcoSelectCharHint: 'Conexión de solo lectura usando la sesión del perfil (sin navegador abierto).',
    hunteraEcoOpenGameBtn: 'Abrir navegador del juego',
    hunteraEcoReconnectBtn: 'Reconectar',
    hunteraEcoAlertsOn: 'Alertas ON',
    hunteraEcoAlertsOff: 'Alertas OFF',
    hunteraEcoAlertsTitle: 'Notificaciones del sistema por muerte, caza detenida, stamina baja, prey o imbuement por terminar',
    hunteraEcoTvBtn: 'Stamina ×1.5 (en navegador)',
    hunteraEcoTvTitle: 'El bono de +50% stamina de Huntera requiere la ventana de Twitch abierta dentro del navegador del juego (los bonos de loot/follow siguen activos en Modo Ahorro)',
    hunteraEcoSecVitals: 'Estado y Stamina',
    hunteraEcoSecPreys: 'Preys activas',
    hunteraEcoSecImbuements: 'Imbuements',
    hunteraEcoSecBestiary: 'Bestiario de la caza',
    hunteraEcoSecParty: 'Party (DPS / Curación)',
    hunteraEcoSecAlerts: 'Alertas recientes',
    hunteraEcoWaitingData: 'Esperando telemetría en vivo del servidor...',
    hunteraEcoTopLoot: 'Mejor loot',
    hunteraEcoTopSupplies: 'Mayores gastos (supplies)',
    hunteraEcoSecSkills: 'Skills y Magic',
    hunteraEcoAllBtn: 'Eco todos',
    hunteraEcoAllExitBtn: 'Abrir todos',
    hunteraEcoAlertsCfgBtn: 'Alertas y Discord',
    hunteraEcoCity: 'Ciudad / Fuera de caza',
    hunteraEcoDead: 'Muerto — abre el juego para revivir',
    hunteraEcoTraining: 'Entrenando / Fuera de caza',
    hunteraEcoLastHunt: 'Última caza',
    hunteraEcoReason: 'Motivo',
    hunteraEcoLikelyReason: 'Motivo probable',
    hunteraEcoLocalAnalyzer: 'Conteo local desde que Eco se conectó (loot a precio de NPC, sin descontar supplies).',
    hunteraEcoEndReasons: {
      left: 'salió de la caza',
      died: 'murió',
      stamina: 'se acabó la stamina',
      session: 'terminó la sesión gratis',
      gold: 'poco oro',
      capacity: 'capacidad/mochila llena',
      party: 'la party volvió',
      loggedOut: 'se cayó la conexión',
    },
    hunteraEcoHunting: 'Cazando',

    toastKeepOneProfile: 'Mantén al menos 1 perfil activo (o elimina el juego en Ajustes).',
    toastMaxProfiles: (max) => `Este juego permite como máximo ${max} perfil(es).`,
    toastRamHibernated: (count) => `Caché limpiada en ${count} sesiones sin pausar ningún juego ni directo.`,
    toastRamNone: 'La caché ya está limpia.',
    errGameNameRequired: 'Introduce un nombre para el juego.',
    errInvalidUrl: 'Introduce una URL válida que empiece con http:// o https://.',
    errSelectOneProfile: 'Elige al menos 1 cuenta.',
    errSaveGame: 'No se pudo guardar el juego.',
    errDeleteGame: 'No se pudo eliminar el juego.',
    errEmptyProfileLabel: (n) => `La cuenta ${n} necesita un nombre.`,
    errSaveProfiles: 'No se pudieron guardar las cuentas.',
    errThemeToggle: 'Error al cambiar el tema.',
    errLanguageToggle: 'Error al cambiar el idioma.',
    toastLanguageChanged: (name) => `Idioma cambiado a ${name}.`,
    tabRemoveTitle: (name) => `Quitar ${name}`,
    confirmDeleteTitle: (name) => `¿Eliminar "${name}"?`,
    confirmDeleteBodyHtml: (name, count) =>
      `<strong>${escapeHtml(name)}</strong> sale de la barra lateral y sus pantallas abiertas se cierran (${count}). Tus cuentas quedan guardadas: si agregas el juego otra vez, siguen ahí.`,
    confirmDeleteClearDataHtml: (host) =>
      `<strong>Borrar también las cuentas de este juego</strong> (todo lo que <code>${escapeHtml(host)}</code> guardó en esta PC). Los demás juegos no cambian.`,
    confirmDeleteBtn: 'Quitar juego',
    toastGameRemoved: (name) => `${name} eliminado.`,
    toastGameRemovedAndCleared: (name) => `${name} eliminado y cuentas borradas.`,
    metricsTooltip: ({ appCpu, sysCpu, appRam, procs, sysUsed, sysTotal, sysPct, hubDisk, diskFree }) =>
      [
        `CPU del Hub: ${appCpu}${sysCpu !== null ? ` · PC: ${sysCpu}%` : ''}`,
        `RAM del Hub: ${appRam} (${procs} procesos)`,
        `RAM del PC: ${sysUsed} / ${sysTotal} (${sysPct}%)`,
        `Datos del Hub en disco: ${hubDisk}`,
        diskFree ? `Espacio libre en disco: ${diskFree}` : null,
        'Haz clic para ver el consumo por pestaña y perfil',
      ]
        .filter(Boolean)
        .join('\n'),
    panelMetricsTooltip: (label, cpu, ram) => `${label} — CPU ${cpu} · RAM ${ram}`,
    tabMetricsIdleSuffix: '0 MB (no abierta)',
    metricsModalTitle: 'Consumo',
    metricsModalSubtitle: 'Procesador y memoria de cada juego, cuenta y directo.',
    metricsModalSummaryHub: 'Hub (total)',
    metricsModalSummarySystem: 'Equipo',
    metricsModalSummaryDisk: 'Disco',
    metricsModalByTabHeading: 'Por pantalla',
    metricsModalUnloaded: 'No abierta',
    metricsModalExternal: 'Navegador externo',
    metricsModalProcesses: (n) => (n === 1 ? '1 proceso' : `${n} procesos`),
    metricsModalRefresh: 'Actualizar',
    metricsModalClose: 'Cerrar',
  },
};

const LANG_ORDER: readonly AppLanguage[] = ['pt-BR', 'en', 'es'] as const;

export function getNextLanguage(current: AppLanguage): AppLanguage {
  const idx = LANG_ORDER.indexOf(current);
  return LANG_ORDER[(idx + 1) % LANG_ORDER.length];
}

export function getTranslations(lang: AppLanguage | undefined): RendererTranslations {
  if (lang === 'en' || lang === 'es' || lang === 'pt-BR') {
    return TRANSLATIONS[lang];
  }
  return TRANSLATIONS['pt-BR'];
}

export function applyStaticTranslations(
  doc: Document,
  lang: AppLanguage,
): void {
  const tr = getTranslations(lang);
  doc.documentElement.lang = tr.htmlLang;

  const setText = (id: string, text: string) => {
    const el = doc.getElementById(id);
    if (el) el.textContent = text;
  };
  const setTitle = (id: string, title: string) => {
    const el = doc.getElementById(id);
    if (el) el.title = title;
  };

  // Top bar static items
  setText('lives-tab-name', tr.livesTabName);
  setText('exit-focus-label', tr.exitFocus);
  setTitle('btn-exit-focus', tr.exitFocusTitle);
  setTitle('btn-reload-all', tr.reloadAllTitle);
  setTitle('btn-zoom-out', tr.zoomOutTitle);
  setTitle('zoom-label', tr.zoomResetTitle);
  setTitle('btn-zoom-in', tr.zoomInTitle);
  setText('ram-btn-label', tr.ramLabel);
  setTitle('btn-hibernate-inactive', tr.ramTitle);
  setTitle('btn-hide-tray', tr.hideTrayTitle);
  setText('settings-btn-label', tr.settingsLabel);
  setTitle('btn-settings', tr.settingsTitle);
  setText('lang-toggle-label', tr.langShort);
  setTitle('btn-lang-toggle', tr.nextLangTooltip);


  // External game panel
  setText('external-game-badge', tr.externalBadge);
  setText('btn-external-launch-normal', tr.externalNormalWindow);
  setTitle('btn-external-launch-normal', tr.externalNormalWindowTitle);
  setText('btn-external-config-profiles', tr.externalConfigProfiles);
  setTitle('btn-external-config-profiles', tr.externalConfigProfilesTitle);
  setText('external-game-hint', tr.externalHint);
  setText('btn-external-switch-embedded', tr.externalSwitchEmbedded);

  // Settings modal header & tabs
  setText('modal-title', tr.modalTitle);
  setTitle('btn-modal-close', tr.modalCloseTitle);
  setText('modal-tab-games', tr.tabGames);
  setText('modal-tab-profiles', tr.tabProfiles);
  setText('modal-tab-extensions', tr.tabExtensions);
  setTitle('btn-check-updates', tr.checkUpdatesTitle);

  doc.querySelectorAll<HTMLButtonElement>('[data-lang-choice]').forEach((btn) => {
    const active = btn.dataset.langChoice === lang;
    btn.setAttribute('aria-pressed', String(active));
  });

  // Games tab
  setText('games-sidebar-title', tr.gamesSidebarTitle);
  setText('btn-add-game', tr.btnAddGame);
  setText('label-game-name', tr.fieldGameName);
  const gameNameInput = doc.getElementById('game-name-input') as HTMLInputElement | null;
  if (gameNameInput) gameNameInput.placeholder = tr.fieldGameNamePlaceholder;
  setText('label-accent-color', tr.fieldAccentColor);
  setText('label-game-url', tr.fieldGameUrl);
  const gameUrlInput = doc.getElementById('game-url-input') as HTMLInputElement | null;
  if (gameUrlInput) gameUrlInput.placeholder = tr.fieldGameUrlPlaceholder;
  setText('label-default-layout', tr.fieldDefaultLayout);
  setText('label-launch-mode', tr.fieldLaunchMode);
  setText('opt-launch-embedded', tr.launchModeEmbedded);
  setText('opt-launch-external', tr.launchModeExternal);
  setText('label-participating-profiles', tr.fieldParticipatingProfiles);
  setText('btn-delete-game', tr.btnDeleteGame);
  setText('btn-cancel-games', tr.btnCancel);
  setText('btn-save-game', tr.btnSave);

  // Profiles tab
  setText('btn-cancel-profiles', tr.btnCancel);
  setText('btn-save-profiles', tr.btnSaveProfiles);

  // Extensions tab
  setText('extensions-info-banner', tr.extensionsInfoHtml);
  setText('btn-ext-install-archive', tr.btnExtInstallArchive);
  setText('btn-ext-install-folder', tr.btnExtInstallFolder);

  // Confirm delete tab modal
  setText('btn-confirm-delete-cancel', tr.btnCancel);
  setText('btn-confirm-delete-ok', tr.confirmDeleteBtn);
}
