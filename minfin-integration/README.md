# minfin-integration

Integração com os serviços de **facturação electrónica da AGT** (Administração
Geral Tributária de Angola), alinhada com a **API v2** publicada no Portal do
Parceiro:

<https://portaldoparceiro.minfin.gov.ao/doc-agt/doc-agt/2/>

Todo o módulo vive nesta pasta. Fora dela existem **quatro linhas de registo**, e
nenhuma contém lógica de integração — estão listadas em
[Pontos de registo](#pontos-de-registo).

> ⚠️ **A primeira versão deste módulo foi escrita contra o PDF "Blueprint v1.5".**
> A documentação do portal é a v2 e diverge dele em pontos estruturais — endpoints,
> autenticação, nomes de campos, tipos de documento, formato das séries. Tudo o que
> mudou está em [`DIVERGENCIAS.md`](./DIVERGENCIAS.md), Parte 1, numerado `#V2-xx`.
> Quem vier do PDF antigo deve ler essa parte antes de tocar em código.

---

## Estado: **ligado**, à espera das credenciais

O que existe e está verificado a correr: montar o envelope, assinar em JWS
compacto RS256, validar as regras de negócio verificáveis localmente, serializar,
autenticar em HTTP Basic, atravessar um socket, ler a resposta nas várias formas
que a documentação descreve, classificar cada modo de falha, e gravar tudo.
**172 testes** nesta suite, contra um servidor que finge ser a AGT, mais 6 em
`tests/functional/minfin_comunicacao.spec.ts` para o que é SQL.

E, desde agora, o módulo está **ligado ao fluxo de facturação**: cada documento
emitido por `factura_repository.emitir()` — que é o único sítio por onde um
documento nasce neste sistema — é comunicado à AGT em segundo plano, e o que
falhar é recuperado pela varredura. Ver [Ligar ao fluxo de venda](#ligar-ao-fluxo-de-venda).

⚠️ **Está ligado e DESLIGADO por omissão.** `MINFIN_COMUNICAR_FACTURAS=false` é o
estado de fábrica, e não é hesitação: sem as credenciais da AGT, ligar isto só
produziria uma submissão recusada por cada venda.

O que falta continua a ser do lado deles: **as credenciais**. A autenticação é
HTTP Basic com um utilizador e uma palavra-passe que a AGT entrega por email,
depois de um pedido formal. Sem isso, todas as chamadas param no 401.

A lista completa do que falta está em [O que falta](#o-que-falta-para-produção).

---

## Comece por aqui

```bash
# Correr os cenários — não precisa de base de dados, .env, nem app a arrancar
npx tsx minfin-integration/simulador/executar.ts

# Só um grupo
npx tsx minfin-integration/simulador/executar.ts "Alinhamento v2"
npx tsx minfin-integration/simulador/executar.ts Falhas

# O mesmo, dentro do Japa, mais os testes de carregamento e de migrações
node ace test minfin
```

Os dois correm **os mesmos cenários** (`simulador/cenarios.ts`) — escrevê-los duas
vezes garantiria que as duas versões divergem.

---

## Como está organizado

```
minfin-integration/
├── configuracao.ts          lê o ambiente, valida, falha com mensagens úteis
├── dominio/                 o vocabulário da API
│   ├── tipos_documento.ts     os 18 documentType, e quais levam recibo
│   ├── estados.ts            documentStatus, resultCode, aceitação do adquirente...
│   ├── operacoes.ts          operationType — obrigatório na v2, sem tabela publicada
│   ├── impostos.ts           IVA/IS/IEC/CEOC/NS, códigos, retenções
│   ├── isencoes.ts           M** (IVA), S01–S03 (IS), I01–I16 (IEC)
│   └── codigos_erro.ts       E01–E99, indexados POR SERVIÇO
├── contratos/contratos.ts   as formas JSON dos sete serviços
├── validacao/
│   ├── formatos.ts          predicados de formato e aritmética de dinheiro
│   ├── rotulos.ts           nomes de negócio dos campos, para as mensagens
│   └── regras.ts            as regras E01–E49 verificáveis antes de a chamada sair
├── assinatura/jws.ts        as três assinaturas, JWS compacto RS256
├── transporte/http.ts       POST com HTTP Basic, timeouts em dois níveis
├── qrcode/qrcode.ts         o URL do QR Code obrigatório no documento impresso
├── cliente/
│   ├── cliente_agt.ts       ← A CLASSE. Sete métodos, um por serviço
│   └── normalizacao.ts      lê as respostas nas várias grafias da documentação
├── mapeamento/              factura interna → document (converte IVA incluído)
├── models/                  minfin_submissao, minfin_documento, minfin_serie
├── migrations/              as três tabelas + a conversão para v2
├── repositorios/
│   ├── credenciais.ts       de quem é a chave que assina
│   └── minfin_repository.ts a ponte entre o cliente e a base de dados
├── servicos/
│   ├── minfin_service.ts    a fachada — os sete serviços, para quem os quiser
│   └── comunicacao_de_facturas.ts  o gancho: quando se comunica, com que opções,
│                            e o que acontece quando falha
├── comandos/                a varredura periódica (node ace minfin:sincronizar)
├── simulador/               um servidor que finge ser a AGT + 112 cenários
├── testes/                  as specs do Japa
└── DIVERGENCIAS.md          ⚠️ LEIA ISTO antes de falar com a AGT
```

---

## A classe

```ts
import { ClienteAgt } from './minfin-integration/cliente/cliente_agt.js'

const cliente = new ClienteAgt()

const r = await cliente.registarFacturas([documento])

if (r.ok) {
  console.log(r.dados.requestID)   // guardar — o veredicto vem depois
} else {
  console.log(r.tipo)              // validacao-local | recusado | indisponivel | resposta-invalida
  console.log(r.repetivel)         // vale a pena tentar outra vez?
  console.log(r.erros)             // [{ codigo: 'E22', descricao: '...', documentNo }]
}
```

Sete métodos, um por serviço. **Todos POST**, em `<host>/sigt/fe/v1/<serviço>`:

| método | serviço |
|---|---|
| `registarFacturas(documentos)` | `registarFactura` — validação **diferida** |
| `obterEstado(requestID)` | `obterEstado` |
| `listarFacturas(inicio, fim, { tipoListagem, page, size })` | `listarFacturas` |
| `consultarFactura(documentNo)` | `consultarFactura` |
| `solicitarSerie({ seriesYear, documentType, ... })` | `solicitarSerie` |
| `listarSeries({ ... })` | `listarSeries` |
| `validarDocumento(documentNo, 'C'\|'R', deducao)` | `validarDocumento` |

### A decisão que molda tudo: isto **não lança** por falha da AGT

Um serviço do Estado em baixo, um timeout, um 429 — nada disso é uma excepção.
São respostas, e vêm num `Resultado` que quem chama tem de abrir.

A razão é a mesma que já está escrita em `app/repositories/nif_repository.ts`
deste projecto: **quem chama isto está a meio de uma venda.** Se a integração
lançar, o `try/catch` mais próximo decide o destino da factura — e o mais próximo
é quase sempre um que não sabe nada de facturação electrónica.

Lança em dois casos, ambos de programação e não de operação: configuração inválida
e assinatura pedida sem chave.

---

## O fluxo, e porque é que ele tem duas metades

`registarFactura` é **assíncrono do lado deles**: a chamada HTTP responde já, mas
a API valida só a estrutura JSON, mete o documento numa fila e devolve um
`requestID`. O veredicto fiscal vem depois.

```
1. registarFacturas([...])  →  requestID          (aceite; não se sabe se é válida)
                                    ↓
2.                          ...mais tarde...
                                    ↓
3. obterEstado(requestID)   →  resultCode 8       (ainda em processamento)
   obterEstado(requestID)   →  resultCode 0/1/2   (agora sim: V ou I, documento a documento)
```

**A AGT não avisa ninguém.** A página do modelo assíncrono diz que a notificação
por callback está prevista, mas não existe. Alguém tem de perguntar — e é isso que
`node ace minfin:sincronizar` faz, na sua segunda metade:

```bash
node ace minfin:sincronizar              # comunicar o que falta + perguntar veredictos
node ace minfin:sincronizar --simular    # o que faria, sem chamar
node ace minfin:sincronizar --limite=200
```

(A primeira metade — comunicar o que a emissão não conseguiu enviar — está em
[A segunda oportunidade](#a-segunda-oportunidade).)

Por cron externo, como `estoque:check-alertas`. De cinco em cinco minutos é um
ponto de partida; quem decide o ritmo real é a coluna `proxima_consulta_em` de cada
submissão (recuo exponencial até uma hora), e a varredura só toca nas vencidas.

**Sem esta varredura, cada submissão fica "aceite" para sempre e ninguém sabe se as
facturas passaram.** Não é um relatório em falta: é a diferença entre ter facturado
e ter facturado validamente.

---

## Variáveis de ambiente

```bash
# ── Obrigatórias ─────────────────────────────────────────────────────────────
MINFIN_AMBIENTE=homologacao          # homologacao | producao — decide o endereço
MINFIN_UTILIZADOR=...                # HTTP Basic, pedido por email à AGT
MINFIN_PALAVRA_PASSE=...
MINFIN_NIF=5001636863
MINFIN_SOFTWARE_NOME=taesic          # productId
MINFIN_SOFTWARE_VERSAO=1.0.0         # productVersion
MINFIN_SOFTWARE_CERTIFICACAO=C_134   # softwareValidationNumber; sem ele → E07
MINFIN_ESTABELECIMENTO=SEDE          # establishmentNumber (séries)

# Chaves privadas em PEM. Cada uma aceita o PEM literal ou <NOME>_FILE com um caminho.
MINFIN_CHAVE_PRODUTOR_FILE=/etc/taesic/minfin/produtor.pem
MINFIN_CHAVE_EMISSOR_FILE=/etc/taesic/minfin/emissor.pem

# ── Ligar ao fluxo de facturação ─────────────────────────────────────────────
MINFIN_COMUNICAR_FACTURAS=false      # comunicar cada documento no acto da emissão
MINFIN_COMUNICAR_DESDE=              # AAAA-MM-DD; sem ela a recuperação não corre
MINFIN_EAC_CODE=47730                # eacCode, 5 caracteres. Opcional
MINFIN_TIPO_OPERACAO=TB              # operationType das linhas. Opcional (#V2-03)

# ── Opcionais ────────────────────────────────────────────────────────────────
MINFIN_BASE_URL=                     # sobrepõe MINFIN_AMBIENTE (duplo, endereço novo)
MINFIN_SCHEMA_VERSION=2.0
MINFIN_VERSAO_ASSINATURA=1           # signatureVersion
MINFIN_TIMEOUT_MS=30000
MINFIN_CASAS_DECIMAIS=2
MINFIN_REGISTAR_PAYLOADS=true        # ⚠️ guarda pedidos e respostas na BD
```

Os endereços não se escrevem à mão — estão no código, porque são públicos e fixos:

| ambiente | endereço |
|---|---|
| `homologacao` | `https://sifphml.minfin.gov.ao/sigt/fe/v1` |
| `producao` | `https://sifp.minfin.gov.ao/sigt/fe/v1` |

**Nenhuma variável tem valor por omissão perigoso.** O módulo recusa-se a arrancar
sem as obrigatórias, e a mensagem diz exactamente quais faltam e porquê.

⚠️ `MINFIN_REGISTAR_PAYLOADS=true` grava o pedido completo em
`minfin_submissao.pedido_json` — incluindo as assinaturas e os dados fiscais dos
clientes. Num ambiente com dados reais, essa tabela fica sujeita às mesmas regras
de retenção que `activity_logs`.

### Validação no arranque (opcional)

A configuração é validada na primeira utilização, não na importação. Para a ter
validada no arranque da aplicação, acrescente a `start/env.ts`:

```ts
MINFIN_AMBIENTE: Env.schema.enum.optional(['homologacao', 'producao'] as const),
MINFIN_BASE_URL: Env.schema.string.optional(),
MINFIN_UTILIZADOR: Env.schema.string.optional(),
MINFIN_PALAVRA_PASSE: Env.schema.string.optional(),
MINFIN_NIF: Env.schema.string.optional(),
MINFIN_SOFTWARE_NOME: Env.schema.string.optional(),
MINFIN_SOFTWARE_VERSAO: Env.schema.string.optional(),
MINFIN_SOFTWARE_CERTIFICACAO: Env.schema.string.optional(),
MINFIN_ESTABELECIMENTO: Env.schema.string.optional(),
MINFIN_SCHEMA_VERSION: Env.schema.string.optional(),
MINFIN_VERSAO_ASSINATURA: Env.schema.number.optional(),
MINFIN_TIMEOUT_MS: Env.schema.number.optional(),
MINFIN_CASAS_DECIMAIS: Env.schema.number.optional(),
MINFIN_REGISTAR_PAYLOADS: Env.schema.boolean.optional(),
```

Nada no módulo muda com isso.

---

## Chaves: quem emite o quê

A página "Gestão de Certificados e Chaves" do portal responde a isto, e a
distinção é estrutural:

| chave | quem a gera | onde se obtém |
|---|---|---|
| **produtor de software** (`jwsSoftwareSignature`) | **nós** — o par é gerado localmente e a privada nunca sai daqui | a pública é submetida à AGT no registo do software |
| **contribuinte** (`jwsDocumentSignature`, `jwsSignature`) | **a AGT** | na conta do contribuinte no portal |

RSA, 2048 bits no mínimo (4096 recomendado), PEM. Uma chave comprometida revoga-se
no portal; documentos já processados continuam válidos, submissões novas com a
chave revogada são recusadas.

### Multi-inquilino: por decidir

Este backend é um SaaS multi-inquilino, e cada `empresa` é um contribuinte
**diferente**, com a sua chave — emitida pela AGT e descarregada do portal. Uma
única `MINFIN_CHAVE_EMISSOR` no ambiente serve uma instalação de um só
contribuinte, e assinaria as facturas de todos os inquilinos com a chave de um.

**Isto não foi resolvido a adivinhar.** Onde as chaves ficam guardadas (coluna
cifrada? KMS? HSM?), quem as pode ler e como se rodam são decisões que não são
técnicas.

O que existe é a fronteira: `repositorios/credenciais.ts` define a interface, e a
implementação por omissão (`CredenciaisDoAmbiente`) **recusa-se a assinar** em nome
de um contribuinte diferente do configurado. Falha alto em vez de assinar com a
chave errada — que não daria erro nenhum e atribuiria a facturação de uma empresa
a outra.

Para ligar, implemente `ResolvedorDeCredenciais` e passe-o ao serviço:

```ts
new MinfinService({ credenciais: new MinhasCredenciais() })
```

---

## Ligar ao fluxo de venda

**Está ligado.** `servicos/comunicacao_de_facturas.ts` é o gancho, e
`app/repositories/factura_repository.ts` é o único sítio que o chama:

```ts
// factura_repository.emitir(), depois de a linha estar gravada
const comunicar = () => comunicarEmSegundoPlano(data.company_alias, criada.id)

if (trxExterna) trxExterna.after('commit', comunicar)
else comunicar()
```

Três decisões, e cada uma responde a uma forma de isto correr mal:

| decisão | porquê |
|---|---|
| **No repositório, não em cada chamador** | O fecho da venda, a entrega, o reembolso, o aviso de cobrança e o `POST /factura` chamam todos `emitir()`. Um gancho por chamador seria quatro sítios a lembrar e o quinto a esquecer — e o que se esquecia era uma venda facturada e nunca comunicada |
| **Depois do `commit`** | A factura é emitida DENTRO da transacção de quem chama (o fecho da venda está). Comunicar antes é arriscar declarar à AGT um documento que a transacção ainda vai desfazer — e a AGT não tem como o desdeclarar |
| **Sem esperar pela resposta** | O timeout são 30 segundos, e do outro lado do balcão está uma fila. O veredicto é assíncrono do lado deles de qualquer maneira: esperar não traz a resposta que interessa, só atrasa a venda |

**A comunicação nunca pára uma venda.** É a decisão de
[não lançar](#a-decisão-que-molda-tudo-isto-não-lança-por-falha-da-agt) levada
até ao fim do caminho: uma AGT em baixo, um certificado por renovar ou uma chave
em falta não podem transformar-se num documento por emitir. O documento é
obrigatório quando a operação acontece; a comunicação tem segunda oportunidade, a
venda não tem.

### A segunda oportunidade

Entre a emissão e a chamada há tudo o que pode correr mal sem ninguém ver: a AGT
em baixo, a rede cortada, o processo reiniciado a meio, a integração ainda
desligada quando o documento saiu. Cada um desses casos é uma factura entregue ao
cliente e nunca comunicada — e o lado de dentro correu bem, portanto ninguém fica
a saber.

Por isso `minfin:sincronizar` tem agora **duas metades**: envia o que falta, e só
depois pergunta o veredicto do que já lá está. `facturasPorComunicar()` procura
facturas emitidas sem submissão — e trata `indisponivel` (não houve resposta) como
"por comunicar", que é o único estado em que repetir é a acção certa.

```bash
node ace minfin:sincronizar                 # as duas metades
node ace minfin:sincronizar --etapa=envio   # só comunicar o que falta
node ace minfin:sincronizar --etapa=estado  # só perguntar veredictos
node ace minfin:sincronizar --simular       # o que faria, sem chamar a AGT
```

### Os dois interruptores

| variável | omissão | o que faz |
|---|---|---|
| `MINFIN_COMUNICAR_FACTURAS` | `false` | Liga a comunicação. Desligada, a emissão é exactamente o que era |
| `MINFIN_COMUNICAR_DESDE` | **nenhuma** | A data a partir da qual uma factura emitida conta para a recuperação |

⚠️ `MINFIN_COMUNICAR_DESDE` não tem omissão de propósito, e é a decisão mais
consequente do gancho. A recuperação procura facturas emitidas e não comunicadas;
num sistema que já facturou durante meses sem esta integração, isso é o **arquivo
inteiro** — e a primeira passagem do cron despejaria meses de documentos na AGT,
todos com data de emissão passada, todos fora do prazo. Não há como desfazer. Sem
a data, a recuperação não corre e escreve porquê; a comunicação na emissão, que só
vê documentos novos, corre na mesma.

Quatro coisas a saber:

1. **O `documentNo` é `factura.referencia`** (`FT FT2026/14`) — a mesma cadeia que
   foi impressa. O mapeamento vai buscá-la ao model, não a reconstrói: duas formas
   de a escrever divergem, e no dia em que divergissem a AGT conheceria o documento
   por um identificador diferente daquele que o cliente tem na mão.
2. **Uma série tem de estar registada na AGT antes do primeiro documento** (E34).
   Na v2 é a AGT que atribui o código — `MinfinService.solicitarSerie()` devolve-o.
3. **Os preços deste sistema incluem IVA** e os da AGT não. O mapeamento converte,
   e avisa quando o total comunicado difere do total interno por arredondamento.
4. **A submissão é gravada ANTES de sair.** Se o processo morrer entre o envio e a
   resposta, fica rasto da tentativa e do `submissionUUID` usado — senão a
   repetição gera um identificador novo e a AGT vê duas submissões das mesmas
   facturas.

O mapeamento **recusa-se** a produzir um documento em três casos, em vez de
adivinhar: factura sem série, factura anulada (a v2 não tem como o comunicar em
`registarFactura` — ver `DIVERGENCIAS.md` #V2-01), e tipo que exige documento de
origem sem o ter.

---

## QR Code

Requisito novo na v2, e o único que se materializa em papel:

```ts
import { urlDoQrCode } from './minfin-integration/qrcode/qrcode.js'

urlDoQrCode(empresa.nif, factura.referencia)
// https://quiosqueagt.minfin.gov.ao/facturacao-eletronica/consultar-fe?emissor=5001636863&document=FT%20FT2026%2F14
```

O backend produz o **conteúdo**; desenhar a imagem é do frontend. As exigências de
desenho (QR Model 2, versão 4, correcção M, PNG 350×350, logótipo da AGT a ocupar
menos de 20% da área) estão exportadas em `ESPECIFICACAO_DO_QR` para não terem de
ser procuradas na documentação.

⚠️ Os espaços do `documentNo` vão como `%20` — regra escrita. `URLSearchParams`
produz `+`, que é uma codificação válida de um espaço e **não** é o que a AGT manda.

---

## Base de dados

Três tabelas, todas com prefixo `minfin_`, isoladas por `empresa_id`:

| tabela | uma linha por | para quê |
|---|---|---|
| `minfin_submissao` | chamada a `registarFactura` | guardar o `requestID` e o estado do ciclo assíncrono |
| `minfin_documento` | documento dentro de uma submissão | o veredicto é **por documento**, não por submissão |
| `minfin_serie` | série de numeração | não depender de uma chamada de rede para saber se se pode emitir |

As migrações são **re-executáveis** (perguntam ao `information_schema` antes de
alterar), como manda a regra 7.19 do CLAUDE.md, e alinham charset/collation antes
de criar cada chave estrangeira (7.20.2).

**Uma tabela, uma migração.** Existiu durante um tempo uma
`1800000000040_alter_minfin_para_v2`, que convertia um esquema já criado com a forma
da v1.5 — as três primeiras já tinham corrido em desenvolvimento, e uma migração
registada nunca mais corre. Foi apagada quando a base de desenvolvimento foi
recriada: estas tabelas **nunca saíram daqui**, não estão em qualidade nem em
produção, e portanto não há nenhuma base no mundo que precise da conversão. As três
migrações acima já criam a forma v2 de raiz.

(Isto é o oposto do que se passa com a `..._580` do projecto principal, que fica onde
está exactamente porque a tabela dela existe em bases que não vão ser recriadas.)

```bash
node ace migration:status     # ver antes
node ace migration:run        # em produção: --force
```

---

## O que falta para produção

| # | o quê | quem responde |
|---|---|---|
| 🚫 | **Credenciais de HTTP Basic** — pedir por email a `produtores.dfe.dcrr.agt@minfin.gov.ao` com nome e NIF da empresa | AGT |
| ⏳ | **Instalar o cron** de `minfin:sincronizar` — ver `OPERACAO.md`. O comando existe e corre; o agendamento não está feito, como o de `estoque:check-alertas` | nós, no servidor |
| ⏳ | **Pedir a série do ano** (`minfin:sincronizar` não o faz): sem série registada, o primeiro documento volta com E34 — já depois de entregue ao cliente | nós, quando houver credenciais |
| ⏳ | **Ligar os interruptores** `MINFIN_COMUNICAR_FACTURAS` e `MINFIN_COMUNICAR_DESDE` | nós, quando houver credenciais |
| 🚫 | **Número de certificação do software** (`softwareValidationNumber`) | AGT (processo de certificação) |
| 🚫 | **Chave privada do contribuinte**, descarregada do portal | AGT / cada inquilino |
| 🚫 | **Onde vivem as chaves dos inquilinos** (#D-01) | decisão interna |
| 🚫 | **Especificação de `anularFactura`** — hoje não há forma de comunicar uma anulação (#V2-01) | AGT |
| ⚠️ | **Tabela de `operationType`** — campo obrigatório, doze valores sem significado publicado (#V2-03) | AGT |
| ⚠️ | Confirmar os campos assinados em `solicitarSerie` e `listarSeries` — não documentados | AGT |
| ⚠️ | Confirmar o que significam os 256 caracteres das assinaturas (#V2-13) | AGT |
| ⚠️ | Ritmo mínimo entre chamadas a `obterEstado` (#RN-05) | AGT |

---

## Pontos de registo

As poucas linhas deste módulo que vivem fora desta pasta. Nenhuma contém lógica de
integração — todas ou registam o módulo, ou **importam** dele:

| ficheiro | o quê | porquê |
|---|---|---|
| `config/database.ts` | `'minfin-integration/migrations'` no array `paths` | o Lucid só descobre migrações nos caminhos configurados |
| `adonisrc.ts` | a suite `minfin` em `tests.suites` | o Japa só corre suites declaradas |
| `commands/minfin_sincronizar.ts` | `export { default } from '../minfin-integration/comandos/...'` | o Adonis varre `commands/` por directório |
| `app/repositories/factura_repository.ts` | **o gancho**: `comunicarEmSegundoPlano()` no fim de `emitir()` | é o único sítio por onde um documento fiscal nasce; ver [Ligar ao fluxo de venda](#ligar-ao-fluxo-de-venda) |
| `tests/functional/minfin_comunicacao.spec.ts` | o teste do `whereNotExists` de `facturasPorComunicar()` | é SQL contra três tabelas, e precisa de base de dados — não cabe na suite `minfin` |
| `.env` | as variáveis `MINFIN_*` | não é versionado |

E o que o resto do sistema **importa** daqui, porque é regra fiscal e não pode ter
uma segunda versão do outro lado:

| quem importa | o quê | porquê tem de ser daqui |
|---|---|---|
| `app/helpers/tipos_de_documento.ts` | `TIPOS_DOCUMENTO` | a tabela única dos tipos deste sistema deriva o `documentType` daqui |
| `app/models/faturacao/factura.ts` → `qr_code_url` | `urlDoQrCode()` | o URL do QR tem de ser IDÊNTICO no ecrã, na A4 e no talão; os espaços vão como `%20` e uma reconstrução acerta nisso por acaso |
| `app/models/faturacao/factura.ts` → `mencao_isencao` | `mencaoDeIsencao()` | a menção impressa e o `taxExemptionCode` comunicado saem da MESMA tabela — senão o papel podia dizer uma coisa e a declaração outra |

E uma coluna nova fora daqui, pela mesma razão: `empresa.codigo_isencao_iva`
guarda ao abrigo de que norma é que a empresa não liquida IVA. Vive em `empresa`
porque é um facto da empresa e não da integração; o TEXTO que dela sai é que vem
daqui.

⚠️ **Ninguém preenche essa coluna ainda.** Não há ecrã de definições da empresa, e
inventar um valor por omissão faria a facturação de quem estivesse noutro regime
sair com uma afirmação legal falsa impressa. Enquanto estiver vazia, o impresso
fica exactamente como estava.

E uma dependência no sentido inverso, que vale a pena conhecer:
`app/helpers/tipos_de_documento.ts` — a tabela única dos tipos de documento deste
sistema — **importa** `TIPOS_DOCUMENTO` deste módulo e é a fonte do `documentType`
e da `referencia`. O mapeamento usa-a; não tem tabela própria.

---

## Fonte

Documentação do Portal do Parceiro da AGT, **versão 2**:
<https://portaldoparceiro.minfin.gov.ao/doc-agt/doc-agt/2/>

Contactos indicados na documentação:

- credenciais de acesso: `produtores.dfe.dcrr.agt@minfin.gov.ao`
- notificação de erros: `monitoramento.integracao@minfin.gv.ao`
