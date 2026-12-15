# LumaByte — Plano completo de desenvolvimento

*Your lights. Your rules.*

**Data da revisão** · 15 de dezembro de 2026  
**Uso previsto** · Controle pessoal de iluminação, pelo navegador do próprio PC com Windows 11.

## 1. Resumo e decisões de produto

O LumaByte reúne o controle de lâmpadas inteligentes em uma aplicação local. Em produção, um único processo Node.js serve a interface React e a API em `http://localhost:4780`. O navegador roda no mesmo PC. O backend acessa as lâmpadas pela rede local. O Agendador de Tarefas inicia o servidor automaticamente e o mantém independente do navegador.

O MVP inclui descoberta e cadastro manual, autenticação dos dispositivos, identificação por ID estável, renomeação e remoção, leitura de estado, disponibilidade e reconexão. O usuário pode ligar e desligar, ajustar RGB e brilho, usar branco nativo e temperatura conforme as capacidades, gerenciar favoritos e predefinições e comandar uma lâmpada, um grupo, uma seleção temporária ou todas as lâmpadas.

- **Operação pessoal.** HTTP em loopback, com porta fixa configurável. Acesso pelo celular, exposição da interface na LAN, hospedagem externa, HTTPS, certificados, contas de usuário, sessões e pareamento ficam fora do escopo. A autenticação exigida pelas lâmpadas continua no adaptador.
- **Interface.** Reactive Obsidian Aero em Dark Mode exclusivo, com Ant Design personalizado e iluminação visual derivada do estado confirmado dos dispositivos. Priorizar desktop e manter a interface utilizável com janela estreita e zoom.
- **Disponibilidade.** O PC precisa estar ligado e ativo. Fechar o navegador preserva o servidor. Depois de suspensão, hibernação ou indisponibilidade de rede, o servidor recupera as conexões e consulta os estados. Inicialização e reconexão não reaplicam comandos.
- **Ordem do trabalho.** Identificar, descobrir, autenticar, controlar e validar o hardware. Em seguida, construir o backend e a interface. Pelo menos uma lâmpada precisa passar na prova física para avançar. Se a segunda continuar pendente, os testes coletivos simulados permanecem identificados como tal.

## 2. Fase 0 — Inventário, ambiente e credenciais

### Evidência disponível

Ambas as unidades estão vinculadas à mesma conta Smart Life e ao projeto LumaByte na Tuya Developer, no **Western America Data Center**. A Luminária foi redefinida com autorização do proprietário e cadastrada com sucesso no Smart Life. As duas Local Keys foram obtidas pela operação **Query Device Details** da API oficial. O inventário versionado usa somente identificadores abreviados.

| Referência local | Unidade | Situação reportada no portal |
| --- | --- | --- |
| `bulb-1` | LED BULB W5K, ID final `…cdgnxl` | Smart Life de origem, categoria `dj`, online, sem indicação de subdispositivo e com Local Key obtida |
| `bulb-2` | Luminária A60, anteriormente Smart Lâmpada Wi-Fi, ID final `…a788c9` | RSmart de origem, agora Smart Life, categoria `dj`, online, sem indicação de subdispositivo e com Local Key obtida |

- **Pendente por unidade.** Firmware, IP privado, versão do protocolo LAN, autenticação pela LAN, DPs, funções efetivamente graváveis e operação sem internet. Os IPs públicos da API Tuya ficam fora da configuração de comunicação local.
- **Evidência histórica do RSmart.** A ficha do modelo RSILU01COL9W identifica o módulo Tuya TYWE3L. A unidade do inventário foi identificada como A60. O módulo e o firmware dessa unidade serão tratados como desconhecidos até confirmação própria. [Ficha RSmart](https://www.lojarsmart.com.br/wp-content/uploads/2021/02/Ficha%20Tecnica%20Rsmart%20Lampada%20Wi-Fi.pdf?_t=1613652689) · [Módulo TYWE3L](https://developer.tuya.com/en/docs/iot/wifie3lpinmodule?id=K9605uj1ar87n)
- **Ambiente verificado.** Windows, PowerShell 5.1, Ethernet ativa e Node.js 22.4.0 com npm 10.9.0. Atualizar para Node.js **24 LTS** antes da CLI. O 22.4.0 está abaixo do mínimo do cliente LAN e do Vite previstos. O repositório tinha apenas a licença MIT antes desta revisão. [Node.js 24](https://nodejs.org/en/download/archive/v24) · [Requisitos do Vite](https://vite.dev/guide/)
- **Fronteira da nuvem.** Smart Life e a plataforma Tuya já cumpriram o papel de cadastro e obtenção de credenciais. O software de produção usa LAN. Para substituir uma chave futuramente, usar o vínculo existente e o API Explorer. Evitar incluir Access Secret, credenciais de conta ou SDK de nuvem no software. A capacidade LAN depende da unidade e é verificada na Fase 1. [Vinculação](https://developer.tuya.com/en/docs/iot/link-devices?id=Ka471nu1sfmkl) · [Query Device Details](https://developer.tuya.com/en/docs/cloud/3829469013?id=Kcp2l2v9wma0m) · [Limites da função LAN](https://support.tuya.com/en/help/_detail/K9tjtiy33x3qf)

### Preparação local

1. Registrar modelo, firmware visível e associação entre os dois aliases e os IDs completos em dados locais. Consultar `/model` no API Explorer para tipos, limites e permissões. Se necessário, consultar `/shadow/properties` como referência dos valores anteriores. Guardar apenas os campos necessários ao mapeamento. [Modelo do dispositivo](https://developer.tuya.com/en/docs/cloud/bd68171262?id=Kcp4utbhzzfgo) · [Propriedades da nuvem](https://developer.tuya.com/en/docs/cloud/116cc8bf6f?id=Kcp2kwfrpe719)
2. Preparar `scripts/Import-LumaByteLocalKeys.ps1`. O script solicita cada chave em prompt marcado com o alias e o nome da lâmpada, via `Read-Host -AsSecureString`. O proprietário deve colar as chaves **somente nos prompts mascarados do PowerShell**, sob a conta Windows que rodará o servidor. O importador valida o formato sem imprimir a chave e mostra apenas o resultado por alias. As chaves ficam fora do chat, código, argumentos, variáveis de ambiente, logs, documentação e GitHub. [Read-Host](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.utility/read-host?view=powershell-5.1)
3. Proteger cada chave com DPAPI `CurrentUser` e gravar apenas o blob cifrado em `%LOCALAPPDATA%\LumaByte\credentials`. Usar permissões NTFS da conta e gravação temporária seguida de substituição. Rotacionar a chave pelo mesmo importador. O Node inicia o auxiliar PowerShell com argumentos fixos, sem shell, e obtém a chave por pipe privado. Limpar buffers temporários quando possível e manter os segredos em memória somente enquanto necessários ao cliente. Troca de conta ou máquina exige reimportação. Testar o mecanismo com uma chave fictícia antes de solicitar as reais. [DPAPI](https://learn.microsoft.com/en-us/windows/win32/api/dpapi/nf-dpapi-cryptprotectdata) · [CurrentUser](https://learn.microsoft.com/en-us/dotnet/api/system.security.cryptography.dataprotectionscope)

## 3. Fase 1 — Prova de conceito física

### Bibliotecas e descoberta

| Biblioteca | Papel e limites |
| --- | --- |
| `@open-tuya/local` 0.2.2 | Primeira escolha para a PoC. MIT, TypeScript/ESM, Node ≥22.12 e suporte declarado a Tuya 3.1–3.5. A CI cobre Windows, porém o projeto relata cobertura limitada de aparelhos reais. Confirmar por unidade. [Pacote](https://registry.npmjs.org/@open-tuya%2Flocal/0.2.2) · [Projeto](https://github.com/cheziyi/open-tuya) |
| `tuyapi` 7.7.1 | Comparador se o primeiro falhar após validar identidade, IP, versão e chave. MIT, CommonJS com tipagens. Há relatos de problemas em 3.5, e certos caminhos de leitura podem enviar `null` a um DP. Desabilitar leitura automática ao conectar e verificar os caminhos de leitura antes de usá-los. [Pacote](https://registry.npmjs.org/tuyapi) · [Código de leitura](https://github.com/codetheweb/tuyapi/blob/de514a9c2721ccf2fd74628c1f1c3888ee11682d/index.js#L161-L187) · [Relato sobre 3.5](https://github.com/codetheweb/tuyapi/issues/713) |
| `@apocaliss92/nodetuya` 0.2.1 | Terceiro candidato se os anteriores falharem. MIT, TypeScript, sem dependências de execução e com histórico mais curto. TinyTuya serve como referência de protocolo. O SDK oficial Tuya para Node atende à nuvem. [NodeTuya](https://github.com/apocaliss92/nodetuya) · [TinyTuya](https://github.com/jasonacox/tinytuya) · [SDK de nuvem](https://github.com/tuya/tuya-connector-nodejs) |

Implementar a CLI em Node.js e TypeScript. Os comandos previstos são `npm run poc -- discover`, `inspect --device bulb-1|bulb-2`, `validate --device bulb-1|bulb-2` e `validate --both`. Separar biblioteca LAN, perfis por dispositivo e roteiro de ensaio para reaproveitar o adaptador no backend.

1. **Descoberta.** Abrir uma janela UDP de 20 segundos, com o Smart Life fora dos painéis de controle. O cliente escuta nas portas 6666, 6667 e 7000 e envia solicitações em 7000. Como a versão adotada consulta as interfaces IPv4 ativas, usar descoberta automática apenas quando elas pertencerem à rede autorizada. Caso contrário, cadastrar manualmente. Fechar os sockets após a janela. [Descoberta do open-tuya](https://github.com/cheziyi/open-tuya#discovery)
2. **Identificação.** Correlacionar anúncios pelo Device ID exato e verificar o Product ID se informado. Aceitar apenas IP privado da rede local esperada. Gravar a versão anunciada como candidata até uma leitura local bem-sucedida. Se a descoberta falhar, conferir DHCP no roteador, rede de convidados, isolamento entre clientes, uso simultâneo do app e regras específicas de firewall. Ethernet e Wi-Fi podem coexistir no mesmo segmento. Manter o firewall ativo. Limitar testes manuais aos IPs efetivamente associados às unidades. [TuyaOS LAN](https://developer.tuya.com/en/docs/iot-device-dev/TuyaOS-iot_abi_lan_dev_ctrl?id=Kcogloltxvej1)
3. **Leitura.** Com `createLocalTuyaClient`, manter uma conexão por unidade, consultar `readDataPoints()`, observar `onDataPoints` e chamar `close()` ao sair. Confirmar a autenticação com comando e leitura de retorno. Certas leituras do protocolo 3.1 podem ocorrer em claro. Comparar bibliotecas sequencialmente para evitar disputa de conexão. [Cliente local](https://unpkg.com/@open-tuya/local@0.2.2/README.md) · [Referência de protocolo](https://github.com/jasonacox/tinytuya/blob/master/PROTOCOL.md)
4. **Mapeamento.** Cruzar os dados LAN observados com o modelo do produto. Identificar por unidade os DPs de energia, modo, cor, brilho e temperatura, junto a tipo, direção, limites, unidade e formato. Tratar famílias como `1–5` e `20–24` apenas como referências. Distinguir brilho incluído em HSV de brilho do branco num DP separado. Se necessário, alterar um controle por vez pelo Smart Life e comparar leituras. Qualquer leitura especial por escrita de `null` exige DPs previamente mapeados e uma decisão explícita no roteiro. [Definições de iluminação Tuya](https://developer.tuya.com/en/docs/iot/product-function-definition?id=K9s9rhj576ypf)

### Matriz física e critério de passagem

Antes de enviar comandos, mostrar as unidades afetadas e obter confirmação no terminal. Ler o estado inicial, aplicar valores reversíveis, verificar o efeito físico e reler. Restaurar o estado inicial ao concluir. Em timeout, reler antes de reenviar. Preservar os vínculos atuais do Smart Life.

| Ensaio | Evidência de aprovação |
| --- | --- |
| Energia | Ligar e desligar geram os efeitos físicos esperados, confirmados por releitura LAN. |
| RGB e brilho | Duas cores distinguíveis e dois níveis suportados são observados e lidos de volta. Brilho mínimo e desligamento aparecem separadamente. |
| White Mode e CCT | Branco nativo confirmado quando disponível. Verificar brilho, quente e frio quando houver ajuste. Registrar escala relativa se Kelvin não estiver comprovado. |
| Alteração externa | Alterar pelo Smart Life, registrar se o estado chega por evento ou leitura e verificar a convivência dos dois clientes. |
| Offline | Interromper a internet do PC e das lâmpadas preservando LAN e DHCP. Com os apps fechados, abrir nova sessão local com as chaves protegidas, ler, alterar e reler. Restaurar a conectividade depois. |
| Coletivo e falha parcial | Com duas unidades autenticadas, enviar em paralelo um comando comum e registrar resultados separados. Em ensaio posterior, tirar uma unidade de serviço e confirmar que a outra continua operável. |
| Recuperação | Verificar reinício da CLI, perda de rede e troca de IP, com nova leitura e conferência de identidade. Recuperar sem reenvio de comandos anteriores. |

**Passagem para o backend.** Pelo menos uma unidade precisa demonstrar autenticação, leitura, ação física e releitura sem internet. Se só uma passar, avançar com ela e manter a outra como pendência. Se nenhuma passar, continuar a investigação. Controle coletivo só recebe aprovação física depois do ensaio com duas unidades. Registrar por unidade e função a data, firmware, versão LAN, biblioteca, DPs utilizados e resultado como comprovado, indisponível ou pendente. Mocks provam o comportamento do software, com indicação explícita de simulação.

## 4. Stack e arquitetura do produto

| Camada | Escolha |
| --- | --- |
| Ambiente | Windows 11 nativo, PowerShell, Git, Node.js 24 LTS e npm. Usar TypeScript 6.0, `strict`, arquivos `.ts` e `.tsx`, ESLint e typescript-eslint 8. Fixar versões e lockfile na fundação. [Node.js 24](https://nodejs.org/en/download/archive/v24) · [Compatibilidade do typescript-eslint](https://typescript-eslint.io/users/dependency-versions/) |
| Web | React e React DOM 19.3, Vite 8.4, plugin React 6, Ant Design 6.7 e Ant Design Icons 6.3. CSS nativo e CSS Modules. [React](https://react.dev/versions) · [Vite](https://vite.dev/releases) · [Ant Design](https://ant.design/changelog/) |
| Servidor | Fastify 5 e `@fastify/static` 11. Fastify fornece roteamento, validação de entrada e serialização de saída por schema, além de testes de requisições. O adaptador LAN será escolhido com os resultados da PoC. [Validação Fastify](https://fastify.dev/docs/latest/Reference/Validation-and-Serialization/) · [Compatibilidade dos estáticos](https://github.com/fastify/fastify-static#compatibility) |
| Dados e tempo real | JSON local e leitura periódica HTTP do estado em memória. O volume de duas lâmpadas permite dispensar banco relacional e conexão de eventos navegador–servidor no MVP. Eventos dos dispositivos continuam no backend. |
| Qualidade | Vitest, React Testing Library e Playwright. Código, comentários, commits, textos da interface e documentação técnica de implementação em inglês. Este plano mantém o idioma dos requisitos fornecidos. |

```mermaid
flowchart LR
    Task["Agendador de Tarefas"] --> Server["Servidor Node.js em segundo plano"]
    Browser["Navegador no próprio PC"] <-->|"HTTP em 127.0.0.1:4780"| Server
    Server --> Web["Build estático React"]
    Server --> Disk["JSON local e blobs DPAPI"]
    Server <-->|"Adaptador por dispositivo, via LAN"| Lights["Lâmpadas"]
```

- **Organização.** Um pacote npm com `src/server` para CLI, API, dispositivos, adaptador, comandos e persistência, `src/web` para interface, tema e funcionalidades, e `src/shared` para contratos e conversões puras. Separar testes e scripts Windows. Módulos responsáveis por dispositivos, grupos, presets e estado isolam o protocolo e permitem adicionar outro adaptador quando houver demanda.
- **Produção.** Compilar o servidor com `tsc` e a interface com Vite em uma etapa explícita. O Node serve os estáticos compilados e a API em `127.0.0.1`. A porta padrão 4780 vem de `server.json` no diretório de dados. O navegador usa URLs relativas. O Agendador roda o resultado compilado, sem instalação ou build no boot. Docker, WSL, PM2, NSSM e hospedagem externa ficam fora da operação.
- **Desenvolvimento.** Vite em loopback na porta 5173, proxy para backend de desenvolvimento em 4781 e dados de teste separados. A origem de desenvolvimento é autorizada somente nesse modo. Fornecer scripts npm para desenvolvimento, tipos, lint, testes, build e execução.

### Modelos e contratos públicos

- `Device` guarda ID interno estável, identidade do protocolo, nome, último IP verificado e perfil de capacidades. Mudança de DHCP preserva o ID. `Group` guarda IDs de membros e aceita sobreposição. Remover um dispositivo limpa suas referências de grupos sem alterar a lâmpada. `Preset` guarda categoria, nome, modo e valores suportados. Favoritos usam a mesma estrutura e podem ser criados, editados, excluídos e aplicados.
- `LightingState` distingue energia, modo, cor, brilho, temperatura, disponibilidade e estado desconhecido. `CommandResult` representa por membro pendência, confirmação, indisponibilidade, incompatibilidade, substituição ou falha. O navegador recebe tipos normalizados sem DPs brutos, chaves ou material de sessão.
- Cor canônica em RGB inteiro de 0 a 255, com HEX `#RRGGBB` derivado. Brilho percentual é convertido para a faixa nativa e limitado ao mínimo físico. Energia é independente de brilho. CCT usa escala relativa quando não há calibração. Guardar últimos ajustes confirmados por modo e restaurá-los somente após alternância explícita, conforme o perfil do firmware.

| Interface | Comportamento |
| --- | --- |
| `GET /api/v1/health` | Informa identidade, versão e disponibilidade. Problema de armazenamento pode retornar 503. Dispositivos offline, sozinhos, não tornam o servidor indisponível. |
| `GET /api/v1/state` | Snapshot com `bootId`, revisão, dispositivos, capacidades, grupos, favoritos, preferências e resultados recentes, sem cache HTTP. |
| `POST /api/v1/discover` | Uma descoberta limitada por vez, sob demanda, na rede autorizada. Encerra a janela e devolve candidatos deduplicados, com atributos desconhecidos explícitos. |
| `/api/v1/devices`, `/api/v1/groups`, `/api/v1/presets` | `POST` cria, `PATCH /:id` edita, `DELETE /:id` remove. Cadastro manual e por descoberta usam a chave que o proprietário já importou pelo utilitário local. |
| `PATCH /api/v1/preferences` | Atualiza preferências locais da interface. O tema permanece escuro. |
| `POST /api/v1/commands` | Recebe alvo `device`, `group`, `selection` ou `all` e ação `power`, `color`, `brightness`, `mode`, `temperature` ou `preset`. Retorna 202 com ID e resultado inicial por membro. A confirmação posterior chega no snapshot. |

### Fluxo de estado e concorrência

- Manter uma conexão e uma fila curta por dispositivo. Deduplicar os membros de ações coletivas e enviar em paralelo entre lâmpadas. Aplicar ajustes somente a membros elegíveis, explicando as exclusões. Criar, editar, excluir ou selecionar um grupo não altera o estado físico.
- Durante ajuste contínuo, enviar no máximo um valor intermediário por 150 ms, substituir valores obsoletos na fila e descarregar o último ao concluir. ACK de transporte e resposta 202 mantêm o comando pendente. Confirmar por leitura ou evento correlacionado. Em timeout, reler antes de repetir. Ignorar respostas da conexão anterior e preservar a ordem em que os resultados se tornam visíveis ao usuário.
- Atualizar o cache com eventos, leitura inicial e leitura após comando ou reconexão. Se eventos forem insuficientes, iniciar leitura leve a cada 30 segundos. Usar apenas um mecanismo de reconexão com backoff de 5 a 60 segundos. Quando o IP mudar, verificar a identidade antes de reassociar. Comandos para lâmpadas indisponíveis terminam com resultado explícito, sem fila para tocar depois.
- Na interface, consultar o snapshot a cada dois segundos enquanto a aba estiver visível, com uma requisição por vez e atualização ao voltar à aba ou enviar comando. Aplicar backoff em falhas e distinguir servidor desconectado de dispositivo offline. Manter o rascunho de cor e brilho no painel selecionado e derivar o restante do estado confirmado. [Estrutura de estado React](https://react.dev/learn/choosing-the-state-structure)

### Persistência, segurança e diagnóstico

- Usar JSON versionado em `%LOCALAPPDATA%\LumaByte` para registros, grupos, presets, favoritos e preferências, fora da árvore de build. Manter escritor único, validar o snapshot, sincronizar um temporário no mesmo diretório e substituir o arquivo preservando a versão válida anterior. Testar substituição no Windows. Se o principal falhar, preservar o original e usar o backup válido. Se ambos falharem, sinalizar degradação e bloquear as mutações de dados. O estado físico começa desconhecido após reiniciar. [API de arquivos Node.js](https://nodejs.org/api/fs.html)
- Aplicar a mesma estratégia DPAPI da CLI no backend. Segredo ilegível torna indisponível o dispositivo afetado e orienta a reimportação. Validar o schema de saída e manter blobs, temporários e logs fora dos estáticos e do controle de versão.
- Vincular o HTTP somente a `127.0.0.1`. Validar `Host` para `localhost` ou `127.0.0.1` com a porta efetiva. Ignorar cabeçalhos de proxy. Na API, rejeitar `Origin` externo e `Sec-Fetch-Site` de outra origem. Mutações exigem origem exata e `application/json`, inclusive exclusão com corpo vazio `{}`. Deixar CORS desabilitado e `GET` livre de mutações. Validar destinos IoT, IDs, tipos, ranges e capacidades no servidor. Manter o firewall do Windows e não abrir entrada para a porta HTTP. [Origin](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Origin) · [Sec-Fetch-Site](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Sec-Fetch-Site)
- Usar logs locais rotativos de até três arquivos de 2 MB, com eventos de inicialização, conexão e resultado por dispositivo. Excluir chaves, tokens, payloads brutos e depuração verbosa do driver. Oferecer health check e mensagens de erro úteis para porta ocupada, dados ilegíveis, chave indisponível e dispositivo offline.

## 5. Inicialização automática no Windows

- **Tarefa padrão.** Registrar `\LumaByte` com gatilho **AtStartup**, modo de logon `Password` e execução com privilégios limitados sob a mesma conta que cifrou as Local Keys. Fornecer a senha Windows ao Agendador apenas no registro interativo. O Agendador a gerencia. A senha fica fora de scripts, arquivos e argumentos de processo. O Windows exige privilégios administrativos para criar o gatilho de boot. O processo Node deve rodar com os privilégios normais da conta. [BootTrigger](https://learn.microsoft.com/en-us/windows/win32/taskschd/boottrigger) · [Tipos de logon](https://learn.microsoft.com/en-us/windows/win32/taskschd/principal-logontype) · [RunLevel](https://learn.microsoft.com/en-us/windows/win32/taskschd/principal-runlevel)
- **Configuração.** Caminhos absolutos para Node, entrypoint compilado, pasta de trabalho e diretório de dados. `MultipleInstances=IgnoreNew`, prazo `PT0S`, três reinícios em intervalos de um minuto e execução permitida em bateria. Iniciar mesmo se a rede ainda estiver indisponível. Usar o bind HTTP como segunda barreira contra instância duplicada. Se a porta pertencer a outro processo, registrar erro e sair sem interferir nele. [Configurações da tarefa](https://learn.microsoft.com/en-us/powershell/module/scheduledtasks/new-scheduledtasksettingsset) · [Limite de execução](https://learn.microsoft.com/en-us/windows/win32/taskschd/tasksettings-executiontimelimit)
- **Alternativa quando o início anterior ao login for inviável.** Registrar **AtLogon** com `InteractiveToken` na mesma conta. O lançador PowerShell executa em segundo plano, aguarda o Node e propaga o código de saída. Vincular a vida do filho à do lançador por um pipe e testar que parar a tarefa libera a porta. O diagnóstico identifica o modo ativo. S4U tem restrições de rede e arquivos cifrados. [Tipos de logon](https://learn.microsoft.com/en-us/windows/win32/taskschd/principal-logontype)
- **Operação.** Consolidar `Install`, `Remove`, `Start`, `Stop`, `Restart` e `Status` em `scripts/lumabyte.ps1 -Action`. Instalar e remover de forma idempotente, verificando que a tarefa pertence ao LumaByte. A remoção preserva os dados. Iniciar aguarda o health check com prazo. Parar aguarda a liberação da porta. Status informa tarefa, gatilho, modo de logon, última execução, porta, saúde e diretório de logs. Manter a política global de execução do PowerShell.

## 6. Reactive Obsidian Aero

Distribuir a influência artística em cerca de **50% Liquid Glass** para profundidade, vidro fumê e controles flutuantes, **30% Frutiger Aero** para reflexos especulares e acabamento tridimensional nos controles de luz, e **20% Obsidian** para a estrutura escura e monocromática. Usar o acabamento tátil onde ajuda a reconhecer um controle. Textos e navegação ficam discretos. Preservar identidade própria, sem estética corporativa genérica, neon dominante ou reprodução literal das interfaces de referência. [Apple Liquid Glass](https://developer.apple.com/videos/play/wwdc2025/219/) · [Windows Aero](https://learn.microsoft.com/en-us/windows/win32/uxguide/vis-aero)

| Tokens | Valores iniciais |
| --- | --- |
| Estrutura | Fundo `#08090B`, fundo secundário `#121316`, vidro fumê `#202226`, superfície elevada `#292B30`, borda decorativa `#303238` |
| Texto e controles | Texto `#FAFAFA`, secundário `#A1A1AA`, primário Crystal `#E4E4E7`, desabilitado `#71717A`, contorno funcional `#8E929E` |
| Semântica | Sucesso `#30D158`, aviso `#FFD60A`, erro `#FF453A`, informação `#64D2FF` |
| Presets de luz | Vermelho `#FF453A`, laranja `#FF9F0A`, amarelo `#FFD60A`, verde `#30D158`, ciano `#64D2FF`, azul `#0A84FF`, roxo `#BF5AF2`, rosa `#FF375F` |
| Dimensões e movimento | Passo de 8 px, raios de 8/12/20/24/28 px e pill, borda de 1 px, transições de 150/250/350 ms e blur inicial de 16 px |
| Tipografia | Geist e Geist Mono em WOFF2 locais com licença OFL. Usar fonte mono para HEX, RGB e informações técnicas. [Geist](https://github.com/vercel/geist-font) |

### Tema e iluminação reativa

- Usar `ConfigProvider`, `theme.darkAlgorithm`, `color-scheme: dark`, tokens globais, tokens por componente e propriedades CSS. Montar `App` dentro do `ConfigProvider` para notificações e modais com contexto. Personalizar os componentes pelas APIs públicas, incluindo `classNames` e `styles` semânticos quando disponíveis. Unificar cores, materiais, tipografia, dimensões, sombras, opacidade, camadas e breakpoints. Tema único, independente da preferência de aparência do sistema. [Tema Ant Design](https://ant.design/docs/react/customize-theme/) · [App](https://ant.design/components/app/)
- Fazer os efeitos com CSS e SVG reutilizável. Usar gradientes, bordas iluminadas, reflexos especulares e sombras internas para sugerir vidro e metal. Limitar `backdrop-filter` à navegação e poucas superfícies elevadas. Usar superfície opaca com contraste como base e blur somente quando suportado. Reduzir movimento não essencial com `prefers-reduced-motion`. Sem renderização contínua, Three.js, WebGL ou bibliotecas de partículas. [Backdrop filter](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/backdrop-filter) · [Movimento reduzido](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@media/prefers-reduced-motion)
- `BulbVisual` recebe energia, conexão, modo, cor, brilho, temperatura, pendência e erro tipados. Renderiza bulbo polido, base metálica, brilho interno e halo limitado. Cada card reflete somente o estado confirmado da própria lâmpada. Intensidade cresce com brilho. Luz quente usa reflexos âmbar, neutra usa cristalinos e fria usa azulados. Desligada, offline e desconhecida aparecem neutras, com rótulos distintos.
- O painel reflete o alvo selecionado. Grupos com cores diferentes exibem amostras individuais e o rótulo **Mixed state**. Usar reflexos localizados quando legíveis, com painel neutro para três ou mais cores ou quando a mistura atrapalhar a leitura. Mostrar dispositivos offline e resultados parciais por membro. Qualquer halo ambiente deve ser sutil e depender de iluminação ligada e confirmada.
- A prévia de edição é local ao painel e recebe rótulo **Preview**. Uma solicitação enviada recebe **Pending** até a leitura confirmar a alteração. Falhas preservam o último estado confirmado e mostram o resultado. Reflexos não comunicam disponibilidade, erro ou sucesso sozinhos. Manter texto e sinais funcionais sobre fundos estáveis.

### Composição e componentes

| Largura da janela | Composição |
| --- | --- |
| ≥1200 px | Navegação lateral discreta, grade central de dispositivos e grupos e painel de controle integrado à direita |
| 768–1199 px | Navegação compacta, grade adaptável e painel em drawer lateral com retorno de foco |
| <768 px | Uma coluna, navegação compacta inferior e drawer que cabe no viewport. Preservar áreas seguras, teclado, zoom e rolagem vertical. |

- **Tela principal.** Identidade, status do servidor, total de dispositivos, quantos estão online e ligados e botão de descoberta em um cabeçalho discreto. Cards de dispositivo mostram nome, grupo, disponibilidade, energia, modo, cor, brilho e acesso aos controles. Cards de grupo mostram membros, cores, estado agregado, energia coletiva e edição. Dar prioridade a ações rápidas no Bento Grid.
- **Controles.** Usar Ant Design para Button, Card, Switch, Segmented, Slider, ColorPicker, Input, InputNumber, Form, Select, Menu, Modal, Drawer, Popover, Dropdown, Tooltip, Badge, Tag, Skeleton e notificações, conforme a interação. Customizar antes de criar um controle equivalente. Reservar componentes visuais próprios para necessidades como a lâmpada SVG.
- **Color Mode.** ColorPicker central no painel, cor única, `disabledAlpha`, presets e `panelRender` no popup. Avaliar apresentação diretamente integrada quando disponível em API pública. Os campos HEX e RGB ficam sincronizados com a área visual e com a prévia. Aceitar rascunhos incompletos sem envio, validar na confirmação e garantir que o último ajuste válido seja despachado. Usar amostras glossy para favoritos, com núcleo de cor fiel e nome ou valor acessível. [ColorPicker](https://ant.design/components/color-picker/)
- **White Mode.** Usar CCT nativo para os perfis comprovados. Usar Slider com gradiente quente–neutro–frio, atalhos suportados e brilho. Suprimir temperatura onde o dispositivo tiver somente branco fixo. Mostrar Kelvin apenas com evidência de escala calibrada. Alternar por Segmented e preservar os últimos ajustes confirmados de cada modo. [Slider](https://ant.design/components/slider/)
- **Estados e acessibilidade.** Cobrir vazio, carregamento, sucesso, erro, falha parcial, pendência, offline, mixed state e servidor desconectado. Preservar foco visível, retorno de foco dos overlays, rótulos, feedback por leitor de tela, alternativa ao arraste e teclado. Usar alvos de 44 px nas ações principais em janelas estreitas. Validar WCAG 2.2 AA. Texto comum deve atingir pelo menos 4,5:1 e indicadores funcionais aplicáveis pelo menos 3:1. Graphite serve como borda decorativa. Verificar contraste sobre a composição mais clara dos efeitos. [WCAG 2.2](https://www.w3.org/TR/WCAG22/)

## 7. Roadmap e critérios de aceite

| Fase | Entrega e saída verificável |
| --- | --- |
| 0 · Preparação | Identificação e vínculo dos dois dispositivos registrados. Confirmar firmware disponível, Node atualizado, mapa inicial do portal e importador DPAPI exercitado primeiro com dados fictícios. |
| 1 · PoC | Descoberta, IP, versão e DPs por unidade, com relatório físico e seleção do adaptador. A validação offline de uma unidade é a saída mínima. |
| 2 · Fundação | Estrutura npm, lockfile, scripts de qualidade, build e contratos. Fixtures identificadas como simuladas. |
| 3 · Backend local | API, persistência, DPAPI, diagnóstico, build servido pelo Node, tarefa agendada e comandos PowerShell. Confirmar configuração e operação em loopback. |
| 4 · Controle individual | Energia, RGB, brilho, branco nativo e CCT conforme capacidades, com estados confirmados e reconciliação após falhas. |
| 5 · Controle coletivo | Grupos, seleção múltipla, todos, favoritos, predefinições, estados mistos e resultados por membro. Distinguir aprovação automática de confirmação física. |
| 6 · Interface | Implementar composição responsiva, tokens, representação SVG, controles e estados acessíveis do Reactive Obsidian Aero. |
| 7 · Estabilização | Verificar build de produção, instalação Windows, boot, suspensão, desempenho, qualidade visual, offline e pendências por dispositivo. |

### Verificação automatizada

- **Unitários.** HEX/RGB/HSV, brilho mínimo, CCT relativo, permissões de DPs, estado misto por atributo, resolução de alvos, último valor durante arraste, resposta atrasada e transição de preview para resultado físico.
- **Integração.** Validação de entrada e saída, persistência concorrente, recuperação de backup, credencial ausente ou ilegível, associação após DHCP, limites da descoberta, falha parcial e reconexão. Verificar ausência de segredos nas respostas e logs. Rejeitar `Host` inesperado, origens externas e mutações sem origem correta. Confirmar o acesso pelo `localhost` e a recusa pelo IP da LAN.
- **Interface e E2E.** Cadastro, controle individual, grupos, favoritos, entradas sincronizadas, CCT, sliders, modo misto, falhas, reconexão, overlays e foco. Usar React Testing Library para comportamento observável. Usar Playwright com dados estáveis e fontes locais. Conferir Chromium, Firefox e WebKit. [React Testing Library](https://testing-library.com/docs/react-testing-library/intro/) · [Playwright](https://playwright.dev/docs/browsers)
- **Regressão visual.** Capturar Chromium no Windows em 1440×900, 1024×768 e 390×844. Verificar reflow até 320 px e zoom a 200%. Cobrir vazio, todas desligadas, vermelho, verde, azul, roxo, branco quente e frio, brilho mínimo e máximo, misto, offline, pendente, erro e falha parcial. Incluir popups, modais, drawers, ColorPicker, sliders, fallback sem blur e movimento reduzido. Inspecionar contraste, tema consistente, ausência de overflow horizontal e ordem de foco. [Comparações visuais](https://playwright.dev/docs/test-snapshots)

### Operação e validação real

- Executar duas instalações da mesma tarefa sem duplicação. Iniciar duas vezes, parar, reiniciar, verificar status e remover apenas a tarefa LumaByte. Confirmar execução antes do login por evidência do Agendador e descriptografia DPAPI sob a conta correta. No fallback, testar início no login e remoção do processo filho ao parar. Exercitar falha do processo, atraso de rede, suspensão e retomada. Fechar e reabrir o navegador sem interromper o servidor.
- Verificar a interface em Edge e Chrome no PC-alvo, com internet indisponível e LAN preservada. Fontes, ícones, estáticos e diagnóstico devem carregar localmente. Registrar CPU e memória ociosas e durante arraste, verificando ausência de animações contínuas, solicitações dentro do limite e atualização localizada do painel.
- Repetir a matriz física da Fase 1 no build final. Relatar as funções de cada lâmpada, alteração pelo app original, reinício, mudança de IP e recuperação após perda de rede. Só validar fisicamente o controle coletivo quando duas unidades executarem e confirmarem a ação. A concorrência reduz a diferença perceptível, dentro dos limites de cada lâmpada.

## 8. Documentação, riscos e evolução

- **Documentação do projeto.** Na fundação, acrescentar README com instalação, execução, atualização do Node, build, porta, operação da tarefa, cadastro, diagnóstico e recuperação. Criar `AGENTS.md` com stack, TypeScript obrigatório, Dark Mode, tokens, uso de Ant Design, responsividade, regras de segredos e exigência de evidência física. Criar documentação dedicada ao design system e aos perfis efetivamente comprovados. Exemplos de configuração contêm apenas valores públicos. Manter o presente plano como referência consolidada.
- **Riscos de hardware.** Mudança de IP, limite de conexões, readbacks incompletos, diferentes escalas e firmware sem controle local. Mitigar com identificação estável, uma sessão por lâmpada, reconciliação e testes por perfil. Preservar os vínculos atuais e solicitar autorização específica para qualquer nova redefinição.
- **Riscos de operação.** A conta Windows pode impedir execução anterior ao login e o perfil pode ficar indisponível em execução em lote. Validar DPAPI no boot cedo, usar o fallback AtLogon quando necessário e registrar qual modo está ativo. Persistência falível e porta ocupada precisam de diagnóstico e recuperação documentados.
- **Riscos visuais.** Blur em excesso e reflexos saturados podem prejudicar fluidez e contraste. Manter poucas superfícies afetadas, fallback em CSS e isolamento do rascunho visual. Verificar teclado, contraste, leitura assistiva e snapshots antes de aprovar o tema.
- **Futuro.** Avaliar cenas, efeitos nativos, agendamentos, sincronização musical, Spotify, Ambilight, assistentes virtuais, outros fabricantes, backup e exportação e instalação como PWA. Adiar dependências até existir um caso de uso. Automações locais futuras só funcionam quando o PC estiver ativo.

**Próximo marco** · Preparar a CLI e o importador mascarado, descobrir os IPs privados e o protocolo e documentar a primeira leitura LAN autenticada. A interface começa após a aprovação física descrita neste plano.

### Progresso de execução — 15 de dezembro de 2026

O registro técnico em [phase-0-1-progress.md](phase-0-1-progress.md) contém a preparação do Node portátil, o teste DPAPI com chave fictícia e os bloqueios reais da PoC. As Fases 0 e 1 continuam abertas: faltam identidade local completa, firmware e mapa do portal, importação das chaves reais, descoberta segura, leituras autenticadas e validação física e offline. Nenhuma passagem para a Fase 2 foi concedida.

### Atualização LAN — 15 de dezembro de 2026

As duas credenciais DPAPI foram verificadas sem exposição. Ambas as unidades foram observadas e responderam a leituras LAN: `bulb-1` em protocolo anunciado 3.5 e `bulb-2` em 3.3. Os identificadores de produto anunciados divergem dos informados no portal e permanecem sob investigação. O [relatório técnico](phase-0-1-progress.md) distingue DPs observados de hipóteses e descreve a sequência física ainda não executada. Permanecem pendentes os modelos, firmware, confirmações físicas e teste sem internet; os critérios de passagem não foram cumpridos.

### Modelos oficiais — atualização de 15 de dezembro de 2026

Os modelos oficiais fornecidos pelo proprietário foram registrados e comparados com as leituras no [relatório técnico](phase-0-1-progress.md). Os identificadores de produto da nuvem e dos anúncios LAN agora são tratados como campos distintos; a razão da divergência nestas unidades continua desconhecida. O DP 24 observado corresponde ao formato HSV descrito pela Tuya; a direção física do DP 23 ainda depende de observação. `validate` prepara uma leitura sem escrita, mas a execução e restauração físicas ainda não estão implementadas. Fases 0 e 1 permanecem abertas.

### Abordagem de execução autorizada

O proprietário autorizou os ensaios de iluminação nas duas unidades em uma única sessão; não é necessária uma nova autorização para cada comando. Confirmar os efeitos visuais com o proprietário, preservar e restaurar o estado inicial quando possível, proteger credenciais e manter firewall e vínculos. Firmware desconhecido e a diferença entre identificadores de produto da nuvem e LAN não bloqueiam a PoC quando a identidade é corroborada por Device ID e evidências locais. Priorizar execução e documentar resultados reais de forma objetiva. O critério mínimo de passagem continua exigindo ação e releitura sem internet com LAN preservada.

### Resultado físico — 15 de dezembro de 2026

As duas unidades responderam a energia, RGB, brilho, branco nativo e extremos de temperatura, com observação do proprietário e releitura. Ambas indicaram temperatura 0 quente e 1000 fria, sem calibração Kelvin. A ação simultânea e o ensaio de falha parcial foram observados; a Luminária reconectou e releu seu estado após um primeiro pedido rejeitado. Detalhes e restauração: [relatório técnico](phase-0-1-progress.md). O proprietário pediu para não executar o teste offline agora; portanto a condição mínima de passagem para a Fase 2 continua pendente. Firmware desconhecido não bloqueia funções básicas.
