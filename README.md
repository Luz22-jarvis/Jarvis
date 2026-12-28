# JARVIS

Assistente pessoal em português que roda direto no navegador do iPad, do celular ou do computador. A tela fica no GitHub Pages; um pequeno servidor gratuito na Cloudflare protege as chaves da IA e da voz.

## O que ele faz

- Conversa por voz de forma contínua, com a voz da ElevenLabs, ou por texto
- Cuida de tarefas, notas e timers
- Guarda na memória o que você pedir para lembrar
- Pesquisa na internet e mostra as fontes
- Analisa fotos
- Mostra a previsão do tempo e faz contas
- Funciona sem internet para horas, data, contas, tarefas, notas e timers

Sem o servidor, o JARVIS entende só comandos simples, como `que horas são`, `nova tarefa: comprar café`, `anote: ideia`, `timer de 10 minutos`, `previsão do tempo em Recife` e `quanto é 15% * 240`. A conversa livre, a pesquisa e a análise de fotos usam o Claude e precisam do servidor.

## Colocar no ar pelo iPad

1. No GitHub, abra **Settings → Pages** neste repositório.
2. Em **Source**, escolha **Deploy from a branch**.
3. Em **Branch**, escolha a branch que contém estes arquivos e a pasta **/ (root)**. Toque em **Save**.
4. Espere um ou dois minutos e abra no Safari o endereço que aparece no topo da página, no formato `https://SEU-USUARIO.github.io/Jarvis/`.
5. Para ter o ícone na tela inicial, toque em **Compartilhar → Adicionar à Tela de Início**.

## Conversar por voz

São três serviços: a **Anthropic** pensa, a **ElevenLabs** ouve e fala, e a **Cloudflare** guarda as chaves. Dá para fazer tudo pelo Safari do iPad. Os nomes dos botões podem mudar um pouco.

**Nunca coloque chaves nos arquivos do repositório nem em conversas.** Elas vão só no painel da Cloudflare.

### 1. Chave da Anthropic

1. Entre em [platform.claude.com](https://platform.claude.com) e adicione créditos. Esse uso é cobrado à parte da assinatura do Claude.
2. Defina um limite de gastos mensal.
3. Em [API keys](https://platform.claude.com/settings/keys), crie uma chave e copie-a. Ela só aparece uma vez.

### 2. Chave e voz da ElevenLabs

1. Crie uma conta em [elevenlabs.io](https://elevenlabs.io).
2. Na biblioteca de vozes, filtre por português do Brasil e adicione a voz de que gostar às suas vozes. No plano gratuito, as vozes da biblioteca não funcionam pela API: para uma voz brasileira de lá, é preciso um plano pago.
3. Em **Developers → API Keys**, crie uma chave com acesso a **Text to Speech**, **Speech to Text** e leitura de **Voices**. Defina um limite de créditos e copie a chave.

### 3. Servidor na Cloudflare

1. Crie uma conta gratuita em [dash.cloudflare.com](https://dash.cloudflare.com).
2. Abra **Workers & Pages → Create → Import a repository**, conecte o GitHub e escolha o repositório **Jarvis**.
3. Deixe o nome do projeto como `jarvis`. Ele precisa ser igual ao `name` do arquivo `wrangler.jsonc`. Não mude os outros campos e toque em **Save and Deploy**.
   - A Cloudflare publica a branch principal (`main`). Se os arquivos estiverem em outra, escolha-a em **Settings → Build → Branch control**.
4. Quando terminar, copie o endereço do servidor, parecido com `https://jarvis.seu-nome.workers.dev`. Aberto no Safari, ele mostra "Servidor do JARVIS no ar."

### 4. Código de acesso

O código impede que outras pessoas gastem os seus créditos. No JARVIS, abra as configurações, cole o endereço do servidor, toque em **Gerar código** e depois em **Salvar**. O código fica copiado. Se precisar dele de novo, gere outro.

### 5. Segredos no servidor

Na Cloudflare, abra o projeto **jarvis → Settings → Variables and Secrets** e adicione três itens do tipo **Secret**:

| Nome | Valor |
|---|---|
| `ANTHROPIC_API_KEY` | a chave da Anthropic |
| `ELEVENLABS_API_KEY` | a chave da ElevenLabs |
| `CODIGO_ACESSO` | o código gerado no JARVIS |

Confirme a publicação da mudança.

### 6. Conectar e falar

1. No JARVIS, abra as configurações e toque em **Conectar**. Devem aparecer "Inteligência conectada" e "Voz da ElevenLabs conectada".
2. Escolha a voz, toque em **Testar voz** e em **Salvar**.
3. Toque em **Ativar microfone** e permita o acesso. Fale normalmente: ao perceber a pausa, o JARVIS responde e volta a ouvir.

Toque no núcleo para interromper uma resposta. Para desligar, toque em **Desativar microfone** ou diga "encerrar conversa".

### Se algo não funcionar

| Sintoma | O que fazer |
|---|---|
| "O código de acesso não confere" | Gere outro código e atualize `CODIGO_ACESSO` |
| "Não consegui falar com o servidor" | Confira o endereço e se `ALLOWED_ORIGIN`, em `wrangler.jsonc`, é o endereço do seu site |
| "Esta voz exige um plano pago" | Escolha outra voz nas configurações |
| Microfone bloqueado | Nos Ajustes do iPad, em Safari → Microfone, escolha Permitir ou Perguntar |
| Ele não percebe quando você termina | Diminua o barulho por perto ou use fones |

## Privacidade

- Tarefas, notas, memórias, conversas e o código de acesso ficam guardados só no aparelho, sem criptografia adicional. Não use o JARVIS em aparelhos compartilhados.
- As mensagens, as fotos e as memórias são enviadas à Anthropic para gerar as respostas.
- O nome da cidade é enviado ao [Open-Meteo](https://open-meteo.com) para a previsão do tempo.
- Com o microfone ativado, cada fala detectada é enviada à ElevenLabs para virar texto, e o texto das respostas é enviado para virar voz. Sem o servidor, a fala usa o reconhecimento do navegador, que pode usar os servidores da Apple ou do Google.
- O servidor na Cloudflare só repassa os pedidos; não guarda conversas nem áudio.
- Outras páginas publicadas no mesmo endereço `SEU-USUARIO.github.io` conseguem ler estes dados. Não publique ali código em que você não confia.

## Limites do iPad

- O app só ouve depois de um toque no microfone, e o microfone é desligado quando você sai do app ou bloqueia a tela.
- Ele não ouve enquanto fala, para não responder a si mesmo. Toque no núcleo para interromper.
- Os timers avisam enquanto o JARVIS está aberto na tela. Para alarmes importantes, use o app Relógio.
- O app da tela inicial e o Safari guardam dados separados. Configure o que você for usar.
- Sem o servidor, o reconhecimento de fala pode não funcionar pelo ícone da tela inicial. Use o Safari ou o ditado do teclado.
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
| `worker/index.js`, `wrangler.jsonc` | Servidor que protege as chaves |
| `js/server.js` | Comunicação do app com o servidor |
| `js/mic.js`, `js/mic-worklet.js` | Microfone e detecção de fala |
| `js/voice.js` | Fala e som |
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
