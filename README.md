# JARVIS

Assistente pessoal em português que roda direto no navegador do iPad, do celular ou do computador. Não precisa de servidor nem de instalar programas.

## O que ele faz

- Conversa por texto ou voz e lê as respostas em voz alta
- Cuida de tarefas, notas e timers
- Guarda na memória o que você pedir para lembrar
- Pesquisa na internet e mostra as fontes
- Analisa fotos
- Mostra a previsão do tempo e faz contas
- Funciona sem internet para horas, data, contas, tarefas, notas e timers

Sem uma chave da API, o JARVIS entende só comandos simples, como `que horas são`, `nova tarefa: comprar café`, `anote: ideia`, `timer de 10 minutos`, `previsão do tempo em Recife` e `quanto é 15% * 240`. A conversa livre, a pesquisa e a análise de fotos usam o Claude e precisam da chave.

## Colocar no ar pelo iPad

1. No GitHub, abra **Settings → Pages** neste repositório.
2. Em **Source**, escolha **Deploy from a branch**.
3. Em **Branch**, escolha a branch que contém estes arquivos e a pasta **/ (root)**. Toque em **Save**.
4. Espere um ou dois minutos e abra no Safari o endereço que aparece no topo da página, no formato `https://SEU-USUARIO.github.io/Jarvis/`.
5. Para ter o ícone na tela inicial, toque em **Compartilhar → Adicionar à Tela de Início**.

## Ativar a inteligência

1. Crie uma conta em [platform.claude.com](https://platform.claude.com) e adicione créditos. Esse uso é cobrado à parte da assinatura do Claude.
2. Crie uma chave em [Settings → API keys](https://platform.claude.com/settings/keys) e defina um limite de gastos.
3. No JARVIS, abra as configurações, cole a chave e toque em **Salvar**.

**Nunca coloque a chave nos arquivos do repositório.** Ela deve existir só nas configurações do app.

## Privacidade

- Tarefas, notas, memórias, conversas e a chave ficam guardadas só no aparelho, sem criptografia adicional. Não use o JARVIS em aparelhos compartilhados.
- As mensagens, as fotos e as memórias são enviadas à Anthropic para gerar as respostas.
- O nome da cidade é enviado ao [Open-Meteo](https://open-meteo.com) para a previsão do tempo.
- O reconhecimento de voz é feito pelo navegador, que pode usar os servidores da Apple ou do Google.
- Outras páginas publicadas no mesmo endereço `SEU-USUARIO.github.io` conseguem ler estes dados. Não publique ali código em que você não confia.

## Limites do iPad

- O app só ouve depois de um toque no microfone. Não dá para chamá-lo com o app fechado.
- Os timers avisam enquanto o JARVIS está aberto na tela. Para alarmes importantes, use o app Relógio.
- O app da tela inicial e o Safari guardam dados separados. Configure o que você for usar.
- Se o microfone não funcionar no ícone da tela inicial, abra pelo Safari ou use o ditado do teclado.
- O Safari pode apagar dados de sites sem uso. Faça um backup de vez em quando nas configurações.
- Requer iPadOS 16.4 ou mais novo.

## Arquivos

| Caminho | Função |
|---|---|
| `index.html`, `css/` | Tela |
| `js/app.js` | Liga a tela às outras partes |
| `js/brain.js` | Conversa com o Claude, personalidade e modelos |
| `js/tools.js` | Ações que a IA pode executar |
| `js/local.js` | Comandos que funcionam sem IA |
| `js/voice.js` | Fala e escuta |
| `js/store.js` | Dados no aparelho e backup |
| `js/markdown.js`, `js/calc.js`, `js/reactor.js` | Formatação, calculadora e animação |
| `sw.js`, `manifest.webmanifest` | Uso offline e instalação na tela inicial |
| `vendor/` | SDK oficial da Anthropic, já empacotado |

Para mudar a personalidade, edite o texto em `newChatConfig`, no arquivo `js/brain.js`.

## Desenvolvimento

Só é necessário em um computador com Node.js 22 ou mais novo:

```
npm install
npm test
npm start
npm run vendor   # atualiza o SDK em vendor/
```
