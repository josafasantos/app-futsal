# Na Quadra — Futsal

Aplicativo React 19 + TypeScript + Vite + Tailwind + Firebase para organizar a pelada: presença, sorteio, fila, placar, cronômetro e estatísticas.

## Executar e validar

Node.js 22+ (recomendado: 24), Java 17+ e Firebase CLI para os testes do banco.

```powershell
npm ci
npm test
npm run test:rules
npm run build
npm run dev
```

`test:rules` usa exclusivamente o projeto fictício `demo-app-futsal` no emulador local. Não altera a produção.

## Acesso e senha

- **Código da Pelada (conta do grupo):** necessário na primeira abertura em cada aparelho para visualizar e operar placar, gols, cronômetro, presença, sorteio, fila, substituições, trocas e confirmação de resultados. A sessão do grupo permanece salva no aparelho até clicar em **Sair do grupo**.
- **Senha de administrador (sessão em memória):** exigida para iniciar o dia, finalizar o dia, configurações, edição de regras, cadastros, exclusão de históricos e restauração da demonstração. A sessão administrativa roda em instância isolada em memória (`inMemoryPersistence`) e é encerrada automaticamente ao concluir operações isoladas ou fechar os modais administrativos.

As credenciais do grupo e do administrador são validadas pelo Firebase Authentication. Não há senha ou hash de acesso no JavaScript público. As regras do Firestore validam os UIDs em `accessControl/member` e `accessControl/admin` no servidor.

### Configurar outra instalação

1. No projeto Firebase, abra **Authentication → Sign-in method** e habilite **E-mail/senha**.
2. Em **Authentication → Users**, crie a conta do grupo (padrão `pelada@app-futsal.local`) e a conta administrativa (padrão `administrador@app-futsal.local`) com senhas fortes distintas.
3. Copie os **UIDs** das duas contas. No Firestore, crie:
   - **`accessControl/member`** com o campo string **`uid`** igual ao UID da conta do grupo.
   - **`accessControl/admin`** com o campo string **`uid`** igual ao UID da conta administrativa.
   Somente o console/Admin SDK pode gravar esses documentos; o aplicativo não concede permissões a si mesmo.
4. Opcionalmente, copie `.env.example` para `.env.local` para customizar `VITE_MEMBER_EMAIL`, `VITE_ADMIN_EMAIL`, `VITE_RECAPTCHA_SITE_KEY` (App Check) ou `VITE_FIREBASE_*` e reconstrua o app. **Nunca coloque senhas em variáveis `VITE_`.**
5. Publique as regras, índices e o aplicativo na mesma atualização. Não publique apenas o Hosting mantendo regras antigas abertas.

## Partidas e rodízio

- Formatos 4x4, 5x5 ou 6x6; duração entre 5 e 20 minutos.
- Os dois times estreiam juntos. A cada rodízio, uma equipe permanece e a outra entra da fila. O vencedor fica até o limite configurado de duas ou três partidas. Ao atingir o limite, ele volta ao fim da fila e o adversário permanece. Quem já está aguardando na fila mantém sua posição; quem sai de quadra entra ao fim da fila ordenado por mais partidas de espera acumuladas desde a chegada (desempatando por ordem de chegada).
- Só o empate na primeira partida do dia pede o vencedor dos pênaltis para decidir quem fica. O placar e as estatísticas registram o empate no tempo normal.
- Nos empates seguintes, quem completou dois jogos consecutivos sai. Quem jogou menos permanece.
- A confirmação do resultado permite editar a próxima escalação dos dois times, inclusive de quem permanece. Dá para trocar jogadores entre os times ou com a fila. Azul fica à esquerda e vermelho à direita.
- Jogadores que ainda não entraram em quadra têm prioridade na chegada. Adiar a vez os envia ao fim da fila.
- Tamanho dos times e limite de permanência só podem ser alterados antes do sorteio ou com o dia encerrado.
- Um jogador em quadra deve ser substituído antes de retirar sua presença. Cadastros de jogadores presentes não podem ser excluídos.
- Finalizar o dia salva a partida com atividade (gols, placar ou cronômetro utilizado). A próxima partida ainda intocada, criada automaticamente pelo rodízio, não gera um resultado vazio.
- O registro de presença arquivado ao finalizar o dia inclui quem compareceu e depois foi embora.
- Substituídos e substitutos recebem participação. Quem troca de time recebe um único resultado, pelo time final. Partidas antigas não têm dados suficientes para reconstruir substituições anteriores à correção.

## Sincronização e históricos

Alterações são calculadas em transações sobre o estado mais recente do servidor. Duas alterações simultâneas são reaplicadas sobre o estado atual, e ações destinadas a uma partida/dia já trocado são recusadas com aviso. Efeitos de rede não executam dentro dos atualizadores de estado do React.

O estado atual é exibido sem aguardar a consulta dos históricos. Relatórios indica quando o histórico ainda está carregando. Eventos apenas de conexão reutilizam o estado e os históricos já processados; a cópia local é salva após uma breve pausa de 400 ms ou ao sair da página. O código de Relatórios e Regras é preparado em segundo plano para reduzir a espera no primeiro acesso.

As gravações exigem conexão. Abra o aplicativo com internet uma vez para baixar os arquivos necessários à reabertura offline. Abra **Relatórios** com internet para salvar o histórico completo neste aparelho. Sem conexão, a **Quadra** exibe o placar da partida em andamento ou, com o dia fechado, o último placar salvo. Dados carregados são validados antes do uso.

O estado atual fica em `peladas/current`. Novos resultados e presenças ficam em documentos individuais de `peladas/current/history`, evitando o crescimento ilimitado do documento do placar. Históricos antigos embutidos continuam visíveis e são migrados em lotes de até 100 partidas e 100 presenças por ação administrativa. Novas partidas não aumentam os arrays antigos.

Limpar históricos troca a geração visível atomicamente e remove os documentos da geração anterior em lotes. Se a conexão falhar durante a limpeza física, o aviso é exibido; registros antigos permanecem inacessíveis ao público e podem ser removidos pelo console. Faça backup antes de operações destrutivas.

## Publicação

Produção: https://app-futsal-5693e.web.app

Depois da configuração administrativa e dos testes:

```powershell
npm run build
firebase deploy --only firestore:rules,firestore:indexes,hosting --project app-futsal-5693e
```

Atualizar apenas o código local não modifica a versão publicada.
