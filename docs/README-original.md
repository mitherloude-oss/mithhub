# Idle Multi-Viewer

[![Última versão](https://img.shields.io/github/v/release/muinoscaio/idle-multi-viewer?label=Download&color=22c55e&style=for-the-badge)](https://github.com/muinoscaio/idle-multi-viewer/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/muinoscaio/idle-multi-viewer/total?label=Downloads&color=6366f1&style=for-the-badge)](https://github.com/muinoscaio/idle-multi-viewer/releases/latest)
[![Licença MIT](https://img.shields.io/badge/Licen%C3%A7a-MIT-blue?style=for-the-badge)](./LICENSE)

Hub desktop multi-perfil em **Electron + TypeScript** para rodar, organizar e alternar vários jogos idle de navegador (**Windows, Linux e macOS**) com sessões 100% isoladas, baixo consumo em segundo plano e zero configuração complicada.

> ### ⬇️ Download pronto (Windows e Linux — grátis e sem precisar instalar Node.js)
>
> **[👉 Baixar a última versão (`Releases / Latest`)](https://github.com/muinoscaio/idle-multi-viewer/releases/latest)**
>
> - **Windows:** Instalador (`Setup-Win64.exe`) ou Portátil (`Portable-Win64.exe`, só baixar e abrir)
> - **Linux:** `Linux-x86_64.AppImage` (`chmod +x` e executar)
> - **Já usa o app?** Atualize em **1 clique** pelo botão verde no canto inferior direito.

<p align="center">
  <img src="./docs/preview-lives.png" alt="Idle Multi-Viewer v1.4.0 — novo visual em 2 barras, 9 jogos e Central de Lives" width="49%" />
  <img src="./docs/preview-metrics.png" alt="Idle Multi-Viewer v1.4.0 — monitor de CPU, RAM e Disco por aba e perfil" width="49%" />
  <img src="./docs/preview-catalog.png" alt="Idle Multi-Viewer v1.4.6 — catálogo com 22 jogos, limite de contas e RMT oficial de cada um" width="98%" />
</p>

---

## Principais recursos

- **🪟 Janela do jeito que você deixou (`v1.4.7`):**
  - O hub reabre maximizado, ou no tamanho e lugar em que estava.
  - Abrir o hub de novo com ele na bandeja traz de volta o que já está aberto, em vez de abrir outro.
- **💰 Etiqueta de RMT no catálogo e zoom salvo (`v1.4.6`):**
  - O Catálogo mostra quais jogos têm **RMT oficial** e como pagam (Pix, USDT, USDC ou token do jogo). Vale só para venda dentro do próprio jogo.
  - O zoom de cada jogo e de cada tela fica salvo e volta igual ao reabrir o hub.
  - **CraftIdle** no catálogo, que agora tem 22 jogos.
- **🎮 Catálogo de jogos, Resumo de todas as contas e Modo Eco no MisterFC (`v1.4.5`):**
  - **Aba `Catálogo` com 21 jogos:** capa, busca e filtros (Idle, MMO global, Web3). Escolha os perfis e o jogo vira uma aba. Cada jogo mostra **quantas contas a regra dele permite**, e o hub respeita esse limite ao adicionar. Dá para ocultar as abas Catálogo e Lives em **⚙ Configurar**.
  - **`📊 Resumo` no Huntera e no PokeIdle:** todas as contas em uma tela só, com situação, XP/h, ganhos e alertas.
  - **`⚡ Eco` também no MisterFC**, com painel do clube sem abrir a aba do jogo, 100% somente leitura.
  - **Huntera Eco mais confiável:** avisa quando o personagem volta para a cidade e o motivo provável, morte e conexão perdida, peso quase no limite, e conta XP, loot e kills mesmo em conta grátis.
  - **Lembretes com notificação**, alertas no **Discord** para todos os jogos, modo eco e hibernação nas **Lives**, até **8 perfis**, abas reordenáveis, exportar/importar configuração e início junto com o sistema.
  - **Menos uso de GPU:** em monitores de alta taxa de atualização, os jogos desenham perto de 60 FPS.
  - Interface 100% traduzida em **inglês e espanhol**.
- **⚡ Huntera nativo + Modo Economia real (`⚡ Eco`) + Alertas & Discord Webhook (`v1.4.4`):**
  - **10º jogo nativo (`Huntera`)** com suporte a até 4 contas isoladas (`P1–P4`).
  - **Modo Economia real (`⚡ Eco` / `⚡ Eco todos`):** suspende a aba Chromium pesada do jogo (economizando ~400–800 MB de RAM e quase 100% da CPU/GPU por conta!) mantendo uma conexão WebSocket **100% somente leitura** usando a sessão já logada do perfil, sem nenhum risco de automação — e reabre o navegador do jogo em 1 clique (**`▶ Abrir jogo`**).
  - **Dashboard completo ao vivo no próprio painel:** HP/MP/Stamina (12h), Level XP com **tempo estimado pro próximo nível (TTL)**, Gold, Coins, Cap, XP Scroll, timer da sessão gratuita, **Hunt Analyzer** (`XP/h`, `Raw XP/h`, `Profit/h`, `Balance`, `Loot`, `Waste`, **Principais Loots** e **Principais Gastos**), **Mochila & Supplies (Satchel)**, **Skills & Magic Level**, **Preys ativas**, **Imbuements**, **Bestiário da caçada**, **Rotas de Hunt/Boss**, **Party (DPS/HPS)** e somatório multi-conta na barra inferior.
  - **Alertas nativos do SO + Discord Webhook opcional (seguro):** notificações deduplicadas para morte, caçada encerrada/volta à cidade, stamina baixa, prey/imbuement acabando, supply baixo, mochila quase cheia, **Level Up** e **Loot raro** — com suporte opcional a Webhook oficial `https://discord.com/api/webhooks/...` salvo apenas localmente e botão **Testar**.
- **✨ Novo visual em 2 barras + 3 idiomas (`PT-BR`, `EN`, `ES`) (`v1.4.0`):**
  - Barra superior limpa (`44px`) só para navegação entre **`🔴 Lives`** e as abas dos jogos (com botão **`×`** para remover abas com confirmação e opção de limpar os dados/logins daquele jogo), menu nativo removido e barra inferior compacta (`36px`) com os controles do jogo à esquerda e utilitários do app à direita.
  - Suporte completo a **Português, Inglês e Espanhol** com detecção automática do idioma do sistema operacional e troca rápida em 1 clique.
- **📊 Monitor de CPU, RAM e Disco global, por aba e por perfil (`v1.4.0`):**
  - Medição real sem duplicar memória compartilhada (`PSS` no Linux / `privateBytes` no Windows), exibida na barra inferior (global + aba ativa), em cada painel individual (`P1`–`P4`) e em cada live aberta, além do modal **Consumo por Aba e Perfil** com ranking e botão **Limpar Cache** (sem pausar nenhum jogo ou live).
- **🎮 9 jogos idle pré-configurados + Lives até 12 telas e 160p na Twitch e Kick (`v1.4.0`):**
  - Novos jogos nativos: **MisterFC**, **MineIdle** e **ValorIdle** (além de PokeIdle, UOIdle, Farm Ricochet, PokeAFK, PokeHunt e Poke Away).
  - Central de Lives evoluída: até **12 transmissões simultâneas** no seletor ao lado de `⚡ Carregar Lives Online`, modo econômico **`160p`** aplicado na **Twitch e Kick**, detecção filtrada apenas para os jogos ativos no seu hub e badges multi-jogo quando um streamer atende mais de um jogo ao mesmo tempo.
- **⏼ Bandeja do Sistema (System Tray) (`v1.3.0`):**
  - Feche ou clique em **`⏼`** no topo para ocultar a janela para a bandeja mantendo seus jogos idle e lives rodando em segundo plano. Menu rápido na bandeja para mostrar/ocultar, mutar áudio global, economizar RAM, verificar atualizações ou encerrar completamente (configurável em **⚙ Configurar → Perfis**).
- **🧩 Gerenciador de Extensões do Chrome por Perfil (`v1.3.0`):**
  - Em **⚙ Configurar → Extensões**, instale extensões `.crx`, `.zip` ou pastas descompactadas (`manifest.json`) — como carteiras (**Ronin Wallet**) e utilitários — carregadas automaticamente em cada perfil isolado (`P1–P4`), com botões para abrir o popup da extensão diretamente na sessão de cada perfil.
- **⬇ Atualização automática em 1 clique pelo GitHub (`v1.2.4`):**
  - Verifica novas versões automaticamente ao abrir o app (e também em **⚙ Configurar → ↻ Verificar atualizações**). Quando sair atualização, aparece o botão **`⬇ vX.Y.Z`** na barra superior: 1 clique baixa e inicia o instalador no Windows (`Setup.exe` / `Portable.exe`) ou atualiza o `AppImage` no Linux preservando todos os seus perfis e logins.
- **🌐 Modo Híbrido — Chrome/Edge Oficial em Grade (`v1.2.3`):**
  - Jogos que aceitam login tradicional rodam direto dentro do app Electron; já jogos que exigem **Login Google ou Ronin Wallet** (como o **Farm Ricochet**, já configurado assim por padrão — e ativável em qualquer jogo em **⚙ Configurar → Modo de abertura**) abrem em **janelas limpas (`--app`) do Chrome ou Edge oficial instalado no seu PC**, posicionadas automaticamente em grade (`1×1`, `2×2`, `2+1`).
  - **Perfis isolados ou perfis que você já usa no Chrome/Edge:** em **⚙ Configurar → Perfis**, você pode deixar cada perfil (`P1–P4`) em pasta isolada do hub **ou vincular a um perfil já existente do seu Chrome/Edge** (usando a flag oficial `--profile-directory`, sem copiar nem ler cookies — abrindo direto com sua conta Google e Ronin Wallet já logadas!).
  - Também inclui botão **"🌐 Janela normal (extensões)"** para instalar extensões como a Ronin Wallet, além de opção para voltar pro modo embutido em 1 clique.
- **🎨 Interface redesenhada com Modo Escuro (padrão) e Modo Claro (`v1.2.0`):**
  - Barra superior enxuta e responsiva com aba **`🔴 Lives`** fixa à esquerda, rolagem horizontal suave para 6+ jogos, controles agrupados com divisores sutis e alternância **Escuro / Claro (`☀` / `🌙`)** em 1 clique salva no `config.json`.
  - Paleta com contraste **WCAG AA** nos dois temas (grafite + índigo no escuro e porcelana fria + índigo profundo no claro), cabeçalhos de live compactos no modo Mini e catálogo operacional limpo.
- **🔴 Central de Lives (Twitch & Kick):**
  - Aba dedicada **`🔴 Lives`** (`Ctrl+0`) no início da barra superior com **seletor de sessão (`P1`–`P4` ou `Isolada`)** — reaproveita por padrão a sessão do seu `Perfil 1` (compartilhando contas já conectadas sem interferir nos saves dos jogos) ou roda numa sessão isolada (`persist:lives`).
  - **Botão 1 clique (`⚡ Carregar Lives Online` e `⚡ Lives` direto na barra dos jogos):** valida seu login (com orientação automática caso o Google bloqueie novos logins embutidos, além de botão **`↗`** para abrir qualquer live no navegador padrão se preferir), detecta parceiros ao vivo nos 6 jogos suportados (**PokeIdle**, **Farm Ricochet**, **UOIdle**, **Poke Away**, **MisterFC** e **MineIdle**) e abre as lives direto no hub.
  - **Clique em live dentro do jogo:** ao clicar em qualquer link de canal da Twitch ou Kick dentro do jogo, a live abre direto na aba **`🔴 Lives`** (silenciada no app, mantendo sua sessão da Twitch/Kick) sem interromper o jogo nem afetar links de OAuth/vínculo de conta.
  - **3 modos de exibição:** **`🙈 Oculto`** (as lives rodam em segundo plano sem vídeo na tela, só com cards de status real do player), **`◳ Mini`** (quadros bem pequenos encaixados no cantinho inferior direito) e **`⊞ Grade`** — além do botão **`⛶ Ver / Chat`** para expandir qualquer live em tela cheia (`Esc` volta).
  - **Mutado no navegador + Qualidade 160p (Twitch e Kick):** cada live abre silenciada no `WebContents` do aplicativo (`🟢 Rodando · App mudo`) sem mutar o player do site, com aviso automático se o vídeo pausar ou pedir ação, e opção **`160p`** na Twitch e na Kick para economizar banda e RAM.
- **Perfis isolados (`persist:profile-1` a `persist:profile-4`):** cookies, contas Google e saves separados por perfil, sem conflito entre abas.
- **Ligar / desligar perfis em 1 clique:** botões **`P1` `P2` `P3` `P4`** na barra inferior (e botão **`✕`** no cabeçalho de cada painel) para ativar ou desativar rapidamente só as contas que você realmente joga naquele jogo — desligar um perfil já libera a memória dele na hora.
- **Economia real de RAM sem pausar o idle:**
  - Mantém timers JS e WebSockets ativos em segundo plano (`backgroundThrottling: false`) enquanto oculta a renderização das abas inativas e oculta chat/sidebars pesados nas lives em modo Mini/Oculto.
  - Botão **`Limpar Cache`** na barra inferior para limpar cache HTTP e code cache de todos os perfis em 1 clique **sem pausar jogos nem lives** e sem perder logins ou saves.
  - Limite de heap V8 por painel (`--max-old-space-size=256`) para evitar vazamento de memória em sessões longas.
- **Botões de copiar funcionando:** permissão de área de transferência habilitada para copiar links de convite/código dentro dos jogos.
- **Layouts flexíveis:** `Tela Cheia`, `Grid 2×2`, `2 + 1 Largo`, `3 Centro`, zoom individual/global, mudo individual/global, atalhos `Ctrl+1..9` e `Esc` para sair do modo foco.

---

## Download pronto (sem precisar instalar Node.js)

Baixe o executável pronto na aba **[Releases](https://github.com/muinoscaio/idle-multi-viewer/releases)**:

- **Windows (64-bit):**
  - `Idle-Multi-Viewer-x.x.x-Portable-Win64.exe` (só baixar e abrir) ou instalador `.exe` (NSIS).
- **Linux (x86_64):**
  - `Idle-Multi-Viewer-x.x.x-Linux-x86_64.AppImage` (`chmod +x` e executar).

> **Segurança e transparência:** todos os executáveis da aba *Releases* são compilados automaticamente pelo [GitHub Actions](.github/workflows/release.yml) direto a partir deste código-fonte aberto. Como o app é gratuito e não usa certificado pago de assinatura de código, o Windows SmartScreen pode exibir um aviso na primeira execução (*Mais informações → Executar assim mesmo*). Se preferir, você pode inspecionar todo o código e rodar localmente com `npm start` abaixo.

---

## Rodar a partir do código-fonte (Windows / Linux / macOS)

Pré-requisito: **Node.js 20+**

```bash
git clone https://github.com/muinoscaio/idle-multi-viewer.git
cd idle-multi-viewer
npm install
npm start
```

Para gerar instaladores localmente:

```bash
npm run dist:win    # Windows (.exe instalador + portátil)
npm run dist:linux  # Linux (.AppImage)
npm run dist:mac    # macOS (.dmg)
```

---

## Jogos pré-configurados e aviso de transparência (links de indicação)

O hub já vem pronto com 10 jogos idle populares pré-cadastrados para você testar na hora (você pode **editar qualquer URL, adicionar novos jogos ou remover os que não joga** no botão **⚙ Configurar** ou no `×` da aba):

- **PokeIdle** (`https://pokeidle.io/?ref=NYXRQ2F`)
- **UOIdle** (`https://uoidle.com/?r=maerm`)
- **Farm Ricochet** (`https://farmricochet.com/play?ref=muinos`)
- **PokeAFK** (`https://pokeafk.io/r/fdd542672b`)
- **PokeHunt** (`https://pokehunt.com.br/?r=Muinos`)
- **Poke Away** (`https://pokeaway.online/game?ref=3MXdloCto08nR5ND`)
- **MisterFC** (`https://misterfc.io/?ref=MFC2K`)
- **MineIdle** (`https://mineidle.com.br/?ref=muinos`)
- **ValorIdle** (`https://valoridle.com.br/?ref=YX7FNM9`)
- **Huntera** (`https://huntera.com.br/?r=Muinos`)

No **Catálogo** (adicionados só se você quiser), estes também usam link de indicação:

- **Sunflower Land** (`https://sunflower-land.com/play/?ref=2227165626335136`)
- **Elemental Idle** (`https://elementalidle.com/?convite=ELEM-FG63B`)
- **Milky Way Idle** (`https://www.milkywayidle.com/?ref=684226`)
- **CraftIdle** (`https://craftidle.io/i/SCUD5T`)
- **IdleMMO** (`https://web.idle-mmo.com/?source=referral&code=IMMO813976`)
- **Torn City** (`https://www.torn.com/4673650`)
- **PokeMoon Idle** (`https://idlepokemoon.com.br/login?ref=3SUWUMY`)
- **Digital Frontier Idle** (`https://play.digitalfrontieridle.com/?mode=signup&ref=33443627`)

As capas do Catálogo são as imagens de divulgação oficiais de cada jogo e pertencem aos respectivos donos.

> **Transparência:** os links acima utilizam o código de indicação (referral) do autor do projeto. Se você criar uma conta nova através deles, ajuda a apoiar o desenvolvimento gratuito e open source do hub sem nenhum custo extra — e, se preferir, basta editar a URL em **Configurar → Jogos** a qualquer momento.

---

## Privacidade e dados locais

Todos os seus logins, cookies, saves e configurações (`config.json`) ficam salvos **exclusivamente no seu computador** dentro do diretório padrão do sistema operacional (`%APPDATA%/idle-multi-viewer` no Windows ou `~/.config/idle-multi-viewer` no Linux). Nenhuma telemetria ou credencial é enviada para fora.

- **Como funciona a detecção de lives parceiras (somente leitura, 100% local):**
  - **Farm Ricochet:** consulta os endpoints oficiais de canais parceiros usando apenas os cookies da sua própria sessão logada do jogo.
  - **UOIdle:** consulta o endpoint público da Kick e, se a aba do UOIdle estiver aberta e logada, consulta o status oficial da Twitch dentro da própria origem do jogo (o token nunca sai do navegador nem é salvo em logs).
  - **PokeIdle:** observa de forma passiva (somente leitura) a lista de canais oficiais recebida na aba aberta do jogo, sem alterar nada no cliente.
  - **Poke Away:** observa de forma passiva (somente leitura) a resposta oficial de parceiros (`Twitch` e `Kick`) recebida na aba aberta do jogo, sem ler tokens.
  - **MisterFC:** consulta `live.state` (somente leitura) dentro da própria aba aberta do jogo para listar parceiros oficiais da Twitch.
  - **MineIdle:** consulta o status público do canal parceiro oficial (`OiEuSouDG`) na Twitch e na Kick.
  - Nenhum dado é enviado para servidores de terceiros além das próprias APIs oficiais dos jogos.

---

## Licença

[MIT](./LICENSE)
