# MithHub: guia para o Claude

Hub de jogos idle e lives para Windows, feito em Electron 45 + TypeScript. Quem usa pode não ser programador: explique de forma curta, em português, e faça você mesmo os passos no terminal.

## Começar
- Precisa do Node.js 24 ou mais novo e do Git.
- `npm install` uma vez; `npm start` abre o app a partir do código.
- `npm test` compila e roda todos os testes. Rode antes de dizer que algo ficou pronto.
- `npm run publicar` cria uma versão para ESTE computador em `versoes/` e um atalho na Área de Trabalho. O MithHub aberto mostra "Atualizar agora" sozinho. Não feche o app da pessoa.

## Onde fica cada coisa
- `src/main`: janela, jogos, lives e leitura dos jogos (CommonJS).
- `src/renderer`: telas. São módulos ES e só importam **tipos** de `src/shared`.
- `src/shared`: regras sem tela, usadas pelos dois lados e fáceis de testar.
- `src/preload/controls.ts`: ponte entre tela e app. Os nomes de `IPC_CHANNELS` existem aqui e em `src/shared/ipc.ts`; mude nos dois.
- `src/tests`: um teste por assunto.

## Regras do projeto
- Todo texto de tela usa `` L`...` `` e tem tradução em inglês e espanhol em `src/renderer/messages-data.ts` ou `src/shared/messages-data.ts`. Um teste falha se faltar.
- Tudo que age sozinho em um jogo ou site é opcional e vem desligado para quem instala. Exceções decididas pelo dono, porque só aliviam o PC: "Luta leve no ValorIdle" (só mexe no visual e avisa no Início) e "Recarregar o PokeIdle quando pesar" vêm ligadas.
- Não envie logins, tokens, cookies nem a pasta de dados (`%APPDATA%\mithhub`) para lugar nenhum. Não mude `name` no `package.json`: ele define essa pasta, e os logins sumiriam.
- Antes de automatizar um jogo, leia os termos dele e avise a pessoa do risco.
- Não contorne verificação de humano nem esconda do jogo que é um programa.

## A cópia de cada um
- Mexa em uma cópia sua (fork no GitHub, ou uma pasta baixada). Assim nada muda no app dos outros.
- Versões feitas com `npm run publicar` não recebem as atualizações oficiais, para não apagar as suas mudanças.
- Para distribuir a sua versão, troque `OWN_REPO` em `src/shared/updater.ts` pelo seu "usuario/repositorio".
- Para sugerir uma mudança para todos, abra um pull request. Quem cuida do repositório decide.

## ValorIdle
- O hub lê o save que o jogo guarda no navegador e os anúncios desenhados no Mercado.
- `src/shared/valoridle-data.ts` é gerado a partir do código do jogo.
- `src/sim` simula as lutas. `src/main/valor-lab.ts` baixa o código público do jogo no PC da pessoa e roda tudo numa página isolada, sem Node, arquivos nem internet. Mantenha esse isolamento. O código do jogo não vai neste repositório.

## Créditos
Versão modificada do [Idle Multi-Viewer](https://github.com/muinoscaio/idle-multi-viewer), de Caio Muinos, licença MIT. Mantenha o arquivo LICENSE.
