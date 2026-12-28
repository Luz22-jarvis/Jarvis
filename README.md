# JARVIS

Assistente pessoal em português que roda direto no navegador do iPad, do celular ou do computador. A tela fica no GitHub Pages; um pequeno servidor na Cloudflare responde com IA gratuita, sem cartão nem créditos.

## O que ele faz

- Conversa por voz de forma contínua, com a voz do aparelho ou da ElevenLabs, ou por texto
- Cuida de tarefas, notas e timers
- Guarda na memória o que você autorizar e usa isso nas conversas
- Mantém memória e conversas iguais no iPad e no iPhone
- Pesquisa na internet e mostra as fontes (só com a IA paga, opcional)
- Analisa fotos
- Mostra a previsão do tempo e faz contas
- Funciona sem internet para horas, data, contas, tarefas, notas e timers

Sem o servidor, o JARVIS entende só comandos simples, como `que horas são`, `nova tarefa: comprar café`, `anote: ideia`, `timer de 10 minutos`, `previsão do tempo em Recife` e `quanto é 15% * 240`. A conversa livre e a análise de fotos precisam do servidor.

## Colocar no ar pelo iPad

1. No GitHub, abra **Settings → Pages** neste repositório.
2. Em **Source**, escolha **Deploy from a branch**.
3. Em **Branch**, escolha a branch que contém estes arquivos e a pasta **/ (root)**. Toque em **Save**.
4. Espere um ou dois minutos e abra no Safari o endereço que aparece no topo da página, no formato `https://SEU-USUARIO.github.io/Jarvis/`.
5. Para ter o ícone na tela inicial, toque em **Compartilhar → Adicionar à Tela de Início**.

## Conversar por voz

Para começar, basta o servidor na **Cloudflare**: ele ouve e responde usando a cota gratuita do Workers AI, e o iPad fala com a própria voz. A ElevenLabs e a IA paga são opcionais. Dá para fazer tudo pelo Safari. Os nomes dos botões podem mudar um pouco.

### Idade para criar as contas

Conferido em 28 de dezembro de 2026. Confirme nos termos de cada serviço.

| Serviço | Idade mínima | Precisa para começar? |
|---|---|---|
| Cloudflare | 18 anos; 16 a partir de 15 de janeiro de 2027, conforme a lei local | Sim |
| ElevenLabs | 18 anos, mesmo com autorização dos responsáveis | Não |
| Anthropic | 18 anos | Não |

Se você for menor que a idade indicada, não crie a conta. Peça a um responsável que leia os termos, crie a conta da Cloudflare no nome dele, cuide dela e decida sobre o seu uso.

### 1. Servidor na Cloudflare

1. Entre em [dash.cloudflare.com](https://dash.cloudflare.com) e fique no plano **Free**. Não assine o Workers Paid.
2. Abra **Workers & Pages → Create → Import a repository**, conecte o GitHub e escolha o repositório **Jarvis**.
3. Deixe o nome do projeto como `jarvis`, não mude os outros campos e toque em **Save and Deploy**. A Cloudflare publica a branch `main`.
4. Copie o endereço do servidor, parecido com `https://jarvis.seu-nome.workers.dev`. Aberto no Safari, ele mostra "Servidor do JARVIS no ar. IA gratuita: ligada.", seguido da situação da memória na nuvem.

A ligação com a IA gratuita já está em `wrangler.jsonc`. Não há chave de IA para criar.

### 2. Código de acesso

1. No JARVIS, abra as configurações, cole o endereço do servidor, toque em **Gerar código** e em **Salvar**. O código fica copiado. O aviso de que ele ainda não confere é normal.
2. Na Cloudflare, abra **jarvis → Settings → Variables and Secrets** e adicione um item do tipo **Secret** chamado `CODIGO_ACESSO`, com o código como valor. Confirme a publicação.

Não divulgue o código: quem o tiver usa a sua cota.

### 3. Conectar e falar

1. No JARVIS, abra as configurações e toque em **Conectar**. Deve aparecer "Inteligência gratuita conectada".
2. Toque em **Testar voz** e em **Salvar**.
3. Toque em **Ativar microfone** e permita o acesso. Ao perceber a pausa, o JARVIS responde e volta a ouvir.

O JARVIS fala todas as respostas, digitadas ou por voz. Para ativar ou desativar, use o alto-falante no topo da tela ou a opção **Falar todas as respostas** nas configurações.

Toque no núcleo para interromper uma resposta. Para desligar, toque em **Desativar microfone** ou diga "encerrar conversa".

### Chamar pelo nome

1. Toque em **Escuta contínua** e permita o microfone. O ícone no topo fica azul: o JARVIS espera o nome dele.
2. Diga "JARVIS". Ele responde "À disposição, Sr. Luz" e espera o comando por cerca de 10 segundos. Também funciona em uma frase só: "JARVIS, que horas são?".
3. Depois de responder, ele continua ouvindo por alguns segundos sem precisar do nome e então volta a esperar. Para exigir o nome sempre, desligue **Conversa contínua** nas configurações.

Ícone do microfone: riscado, desligado; azul, esperando "JARVIS"; âmbar, ouvindo você; apagado, em pausa enquanto pensa ou fala.

- **Falar agora** dispensa o nome. "JARVIS, desative a escuta" desliga tudo.
- Ao sair do app ou bloquear a tela, o microfone desliga. Ao voltar, ele religa sozinho se o Safari permitir, ou depois de um toque na tela.
- Para o Safari não perguntar toda vez, abra o menu da página na barra de endereço, **Ajustes do Site → Microfone → Permitir**.

### Memória

| Diga | O que acontece |
|---|---|
| "JARVIS, lembre-se disso" | Guarda a sua última frase ou, se foi uma pergunta, a resposta. Sem nada antes, ele pergunta o que lembrar |
| "JARVIS, lembre-se de que sou alérgico a camarão" | Guarda direto |
| "JARVIS, o que você lembra sobre mim?" | Lê o que está guardado |
| "JARVIS, esqueça essa informação" | Apaga a memória de que vocês acabaram de falar; na dúvida, pergunta qual |
| "JARVIS, esqueça que moro em Recife" | Procura e apaga |
| "JARVIS, esqueça tudo sobre mim" | Pede confirmação e apaga todas |

Se você contar algo útil sem pedir para guardar, a IA só pode sugerir: nada é salvo sem você tocar em **Guardar** ou responder que sim. Na aba **Memória** dá para adicionar, procurar, editar e apagar.

Senhas, chaves e números de cartão são recusados na memória e trocados por "[dado sigiloso removido]" no histórico, no aparelho e no servidor. O filtro reconhece os formatos comuns, mas não é infalível: não dite senhas ao JARVIS.

Esquecer também tira o mesmo texto das conversas salvas. Se o assunto foi dito com outras palavras, apague a conversa na aba **Conversas**.

### Memória em todos os aparelhos

1. Na Cloudflare, abra **Storage & databases → D1 SQL database → Create database**. Dê o nome `jarvis-memoria` e crie. Não é preciso criar tabelas.
2. Na página do banco, copie o **Database ID**.
3. Em `wrangler.jsonc`, cole o ID na linha `d1_databases` e tire as duas barras do começo dela. Não adicione a ligação só pelo painel: a próxima publicação a removeria.
4. Publique a branch `main` e abra o endereço do servidor. Deve aparecer "Memória na nuvem: ligada".
5. No outro aparelho, abra o site e preencha nas configurações o mesmo endereço do servidor e o mesmo código de acesso.

O que você já tinha guardado é enviado na primeira conexão. Com o app aberto, as novidades chegam em até um minuto. Se dois aparelhos mudarem a mesma coisa, vale a mudança mais recente. Fotos, tarefas, notas e ajustes de voz não são sincronizados.

O plano Free do D1 dá 500 MB por banco, 5 milhões de linhas lidas e 100 mil gravadas por dia. Ao passar do limite, a sincronização espera a renovação e nada é cobrado.

### Ajustar a voz

Nas configurações, em **Voz**, há controles separados de tom (padrão 0,80), velocidade (0,90), volume (1,00) e volume dos efeitos sonoros (15%; zero desliga). A escolha automática prefere Ricardo, Felipe e outras vozes masculinas brasileiras.

O JARVIS só usa as vozes que o Safari informa. Para baixar outras, abra nos Ajustes do iPad **Acessibilidade → Conteúdo Falado → Vozes → Português** (o nome pode mudar com a versão) e reabra o JARVIS. O Safari pode não listar todas as vozes baixadas.

### Quanto dá para usar de graça

A Cloudflare dá 10.000 "neurons" por dia, renovados às 21h no horário de Brasília. Pela estimativa deste projeto, são pouco mais de cem trocas curtas por dia; fotos e conversas longas gastam mais. A escuta contínua também gasta: cada fala por perto é transcrita para procurar o nome (das longas, só os 3 primeiros segundos). Com TV ou muita conversa em volta, desligue-a. No plano Free, quando a cota acaba, o JARVIS avisa e nada é cobrado.

A IA gratuita erra mais que as pagas e não pesquisa na internet. Confira informações importantes.

Se a Cloudflare retirar um modelo do plano gratuito, o servidor tenta outros dois. Para escolher um modelo diferente, crie a variável `MODELO_GRATUITO` com o nome dele.

### Opcional: voz da ElevenLabs

Para quem tem a idade exigida. Sem ela, tudo funciona com a voz do iPad.

1. Em [elevenlabs.io](https://elevenlabs.io), abra **Developers → API Keys** e crie uma chave com acesso a **Text to Speech**, **Speech to Text** e leitura de **Voices**.
2. Na Cloudflare, adicione-a como **Secret** com o nome `ELEVENLABS_API_KEY`.
3. No JARVIS, toque em **Conectar**, escolha a voz em **Voz da ElevenLabs** e salve. Enquanto nenhuma for escolhida, vale a voz do aparelho.

O plano gratuito tem um limite mensal, e as vozes da biblioteca não funcionam nele pela API. Se os créditos acabarem, entra a voz do iPad.

### Opcional: IA paga

Quem tiver créditos na [Anthropic](https://platform.claude.com) pode cadastrar `ANTHROPIC_API_KEY` como **Secret** e, depois de tocar em **Conectar**, escolher um Claude nas configurações. Ele pesquisa na internet. Sem essa chave, a opção nem aparece e o JARVIS usa sempre a IA gratuita.

### Se algo não funcionar

| Sintoma | O que fazer |
|---|---|
| "O código de acesso não confere" | Gere outro código e atualize `CODIGO_ACESSO` |
| "Não consegui falar com o servidor" | Confira o endereço e se `ALLOWED_ORIGIN`, em `wrangler.jsonc`, é o endereço do seu site |
| "O servidor ainda não tem a IA gratuita" | Abra o endereço do servidor no Safari. Se a mensagem não disser "IA gratuita: ligada", publique de novo a branch `main` na Cloudflare |
| "A cota gratuita de hoje acabou" | Espere a renovação, às 21h de Brasília |
| "Esta voz exige um plano pago" | Escolha outra voz nas configurações |
| "Toque na tela para ouvir a resposta" | O Safari só libera o som depois de um toque. Toque em qualquer lugar e a resposta começa |
| O JARVIS não fala | Confira se o alto-falante no topo está ligado, aumente o volume do iPad e toque em **Testar voz** |
| Microfone bloqueado | Nos Ajustes do iPad, em Safari → Microfone, escolha Permitir ou Perguntar |
| Ele não percebe quando você termina | Diminua o barulho por perto ou use fones |

**Nunca coloque chaves nos arquivos do repositório nem em conversas.** Elas vão só no painel da Cloudflare.

## Privacidade

- Tarefas, notas e o código de acesso ficam guardados só no aparelho, sem criptografia adicional. Memórias e conversas ficam no aparelho e, se você ligar o banco D1, também na sua conta da Cloudflare. Quem tem acesso a essa conta ou o código de acesso consegue lê-las. Para não enviá-las, desligue **Sincronizar memória e conversas** nas configurações. Não use o JARVIS em aparelhos compartilhados.
- As mensagens, as fotos e as memórias ligadas ao assunto são enviadas à Cloudflare para gerar as respostas, ou à Anthropic, se você escolher a IA paga.
- O nome da cidade é enviado ao [Open-Meteo](https://open-meteo.com) para a previsão do tempo.
- Com a **Escuta contínua** ligada, o que for dito perto do iPad é enviado à Cloudflare para procurar a palavra "JARVIS", inclusive a fala de outras pessoas. O que não tem o nome é descartado: não vai para a IA nem para o histórico. Avise quem estiver por perto e desligue quando não estiver usando.
- Com o microfone ativado, cada fala detectada é enviada à Cloudflare para virar texto. Se você configurar a ElevenLabs, ela recebe o texto das respostas para virar voz e, quando a transcrição gratuita falha, também a fala. Sem o servidor, a fala usa o reconhecimento do navegador, que pode usar os servidores da Apple ou do Google.
- O servidor não guarda áudio nem fotos. Conversas e memórias só são guardadas no banco D1, se ele estiver ligado.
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
| `js/brain.js` | Personalidade, escolha da IA e conversa com o Claude |
| `js/free.js` | Conversa com a IA gratuita |
| `js/tools.js` | Ações que a IA pode executar |
| `js/local.js` | Comandos que funcionam sem IA |
| `worker/index.js`, `wrangler.jsonc` | IA gratuita, transcrição, banco de memória e proteção das chaves |
| `js/server.js` | Comunicação do app com o servidor |
| `js/mic.js`, `js/mic-worklet.js` | Microfone e detecção de fala |
| `js/wake.js` | Palavra de ativação |
| `js/memory.js` | Memória: comandos, busca e autorização |
| `js/sync.js` | Sincronização entre aparelhos |
| `js/secrets.js` | Filtro de senhas e chaves, usado no app e no servidor |
| `js/voice.js` | Fala, escolha da voz e som |
| `js/sounds.js` | Efeitos sonoros |
| `js/store.js` | Dados no aparelho e backup |
| `js/markdown.js`, `js/calc.js`, `js/reactor.js` | Formatação, calculadora e animação |
| `sw.js`, `manifest.webmanifest` | Uso offline e instalação na tela inicial |
| `vendor/` | SDK oficial da Anthropic, já empacotado |

Para mudar a personalidade, edite o texto em `newChatConfig`, no arquivo `js/brain.js`. O nome e a voz padrão ficam em `PROFILE`, no arquivo `js/store.js`.

## Desenvolvimento

Só é necessário em um computador com Node.js 22 ou mais novo:

```
npm install
npm test
npm start
npm run vendor   # atualiza o SDK em vendor/
```

Built with Llama.
