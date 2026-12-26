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
- Tudo que age sozinho em um jogo ou site é opcional e vem desligado para quem instala. Exceções decididas pelo dono, porque só aliviam o PC: "Luta leve no ValorIdle" (só mexe no visual e avisa no Início) e "Recarregar o PokeIdle e o ValorIdle quando pesarem" (o ValorIdle só logo depois de salvar, fora de luta e sem a pessoa mexendo) vêm ligadas, junto com "Imagem nas contas fora de uso".
- Não envie logins, tokens, cookies nem a pasta de dados (`%APPDATA%\mithhub`) para lugar nenhum. Não mude `name` no `package.json`: ele define essa pasta, e os logins sumiriam.
- Antes de automatizar um jogo, leia os termos dele e avise a pessoa do risco.
- Não contorne verificação de humano nem esconda do jogo que é um programa.

## Eco e Ultra Eco
- Eco: só os números da conta, a página do jogo dorme e o PokeIdle liga a "ULTRA Economia" dele. Ultra Eco: Eco com leituras mais espaçadas e sem animação. Cada jogo tem o seu nível (`summaryGameIds` e `ultraGameIds`), e mudar um não mexe nos outros. O que é do hub inteiro (lives e números do Consumo) só desacelera com todos os jogos em Ultra Eco (`allUltra`). Regras em `src/shared/eco-level.ts`. São só esses dois níveis: o antigo modo noite virou Ultra Eco.
- Ao abrir Jogos, o PokeIdle que está na tela volta na hora ao visual normal dele.
- A ULTRA é a preferência oficial do jogo, gravada uma vez por conta e devolvida ao sair. Nunca use clique simulado para isso.
- O jogo esconde a verificação de humano na ULTRA. O hub só a deixa visível; quem responde é a pessoa.
- `consumo-diario.jsonl` grava o nível em uso (`mode`, e `byGame` por jogo), para comparar o consumo de verdade.

- ValorIdle lado a lado: a última conta usada segue ao vivo e as outras viram uma imagem renovada a cada 5 min (`src/shared/panel-still.ts`), com a página dormindo atrás. Quando o hub mexe na conta, ela volta ao vivo. Não encurte: o jogo chama o servidor dele cada vez que a página aparece ou some. Pelo mesmo motivo, o Farm e as rotinas olham a conta sem acordar (`glance`) e só acordam para apertar.

## Lives
- Nunca podem parar de rodar nem de contar pontos. Só a Twitch escondida dorme (uma noite inteira rendeu igual); na Kick o vídeo pode parar, então ela nunca dorme.
- A página da Kick tem outros vídeos além da live: o da live é o `#video-player`.
- Os sites não podem ler a área de transferência (`src/main/sessions.ts`).

## Visual
- Dois visuais em Configurar: Palco (padrão) e Vitrine. Regras em `src/shared/look.ts` e `src/renderer/styles-look.css`. Toda tela nova precisa funcionar nos dois, no claro e no escuro.
- Painéis ao lado do jogo usam as peças de `src/renderer/panel-parts.ts`: abas no topo, cartões no meio e o botão principal sempre fixo embaixo. Nada de texto corrido: um assunto por cartão, explicação longa em "Como funciona".
- Verde é ganho, amarelo pede atenção, vermelho não tem volta. O ícone ou a palavra diz o mesmo que a cor.

## A cópia de cada um
- Mexa em uma cópia sua (fork no GitHub, ou uma pasta baixada). Assim nada muda no app dos outros.
- Versões feitas com `npm run publicar` não recebem as atualizações oficiais, para não apagar as suas mudanças.
- Para distribuir a sua versão, troque `OWN_REPO` em `src/shared/updater.ts` pelo seu "usuario/repositorio".
- Para sugerir uma mudança para todos, abra um pull request. Quem cuida do repositório decide.

## ValorIdle
- O hub lê o save que o jogo guarda no navegador e os anúncios desenhados no Mercado.
- `src/shared/valoridle-data.ts` é gerado a partir do código do jogo.
- `src/sim` simula as lutas. `src/main/valor-lab.ts` baixa o código público do jogo no PC da pessoa e roda tudo numa página isolada, sem Node, arquivos nem internet. Mantenha esse isolamento. O código do jogo não vai neste repositório.
- Todo clique que gasta ou consome (refinar, combinar, abrir baús e ovos, extrair, transferir, pôr na troca) sai de um script só, que escolhe, lê na tela do jogo o que vai ser levado e só então aperta (`spendInPage`, `placeInPage`). Se não bater com o que a pessoa confirmou, não aperta. Não crie outro caminho para esses botões (um teste cobra).
- Abrir baús e ovos (`src/main/valor-actions.ts`): tudo, só baús ou só ovos. O número de ovos não está no save, sai da tela. São dois filtros de raridade (`valorFuseTo`): um para itens e heróis, outro para pets, e o Combinar usa os mesmos. Pet brilhante, em uso ou favorito nunca combina.
- Busca do time (`src/sim/equipe.js`, usada pelo `triagem.js`): heróis, habilidades e peças mudam juntos. Cada luta usa um time sorteado, a conta aprende o que cada parte rende e sorteia os próximos perto dos melhores; quem decide são lutas novas contra o time atual. Depois de escolher os cinco, uma segunda conta olha só esse time e gasta a outra metade das lutas nas peças e habilidades dele: com heróis de fora no meio, ela parava em peças piores. Trocar um herói por vez, com as peças de quem saiu, travava: contas "sem trocas" ainda tinham de 15% a 25% a ganhar. O Mercado (que tem preço) e "Só heróis" (que não mexe nas peças) seguem na busca de um por vez. Herói 10 ou mais níveis abaixo só entra se render o treino contra o melhor time sem ele.
- Melhores no +6 (`src/sim/refino.js`): cada luta põe metade das peças do time no +6, com a linha extra sorteada como no jogo, e a regressão separa o ganho de cada peça. Uma peça por vez dava margem maior que o ganho. Só analisa: quem refina é o botão, com as peças marcadas.
- Extrair parados (`extractPool`): só peça refinada que ninguém usa, sem trava, sem Selo de Valor, fora de qualquer time salvo e fora do que a última análise pediu. O item é destruído e volta metade dos fragmentos e do ouro.
- Análise ALT (`src/shared/valor-alt.ts`, `src/main/valor-alt.ts`): junta em uma cópia do save o que as outras contas podem dar à principal e simula. Só roda no clique e só analisa; não transfere nada. O ganho parte do melhor time que a conta já faz sozinha. A prioridade é a posição do perfil (1 é a principal), nunca o nome: quem está abaixo cede tudo, quem está acima só o que está parado, e o que a última análise pediu para uma conta de cima fica guardado para ela. `giving()` é o único lugar que decide o que pode sair.
- Organizar todas (`src/shared/valor-org.ts`, `src/main/valor-org.ts`): monta o time de cada conta na ordem dos perfis, a próxima só com o que sobrou. `ValorShare` garante um dono só para cada coisa. Selo de Valor, bloqueado e sem certificado só disputam vaga na própria conta. Lendário ou melhor sem uso vai para a primeira combinar; o usado só no PvP, na Torre ou em expedição não é sobra. Também só analisa.
- Montar as trocas (`src/shared/valor-trade.ts`, `src/main/valor-trade.ts`): só no clique, coloca na troca do jogo as peças que o "Organizar todas" pediu e, no fim, equipa os times. Quem confirma cada troca é a pessoa, no jogo: o app nunca aperta `trOkGo` nem `trOffGo` (um teste cobra). Lê só o que está na tela; o código do jogo roda em bloco fechado e não deve ser forçado. Cada troca custa 1 diamante de cada conta e leva até 4 peças de cada lado.
- Gastar menos diamantes: `src/shared/valor-trade-plan.ts` acha o menor número de trocas (`planTrades`). Uma peça pode passar por uma terceira conta quando as trocas de lá têm espaço; herói e peça sem a marca do jogo vão sempre direto, e a ordem das trocas importa. Times e sobras são planejados juntos, e sobra pega carona de graça no espaço vazio. Quem planeja é o app principal (`orgTrades`), e a tela só mostra. `orgAway` diz onde ficou a peça de uma rodada que parou no meio, e `orgHolds` a guarda do Combinar e do Extrair.
- Na análise (`--trocas`, em `triagem.js`), a peça de outra conta que rende menos de 2% por troca poupada dá lugar à da própria conta. `ValorShare.price` conta os lugares que já saem de graça.

## Créditos
Versão modificada do [Idle Multi-Viewer](https://github.com/muinoscaio/idle-multi-viewer), de Caio Muinos, licença MIT. Mantenha o arquivo LICENSE.
