# Divergências — API v2 da AGT

Fonte normativa: **documentação do Portal do Parceiro da AGT, versão 2** —
<https://portaldoparceiro.minfin.gov.ao/doc-agt/doc-agt/2/>

Este ficheiro tem duas partes:

1. **Mudanças da v1.5 para a v2** (`#V2-*`) — o que o backend teve de alterar
   depois de a documentação oficial ser lida. São as que um leitor do PDF
   "Blueprint v1.5" assume estarem de uma maneira e estão de outra.
2. **Ambiguidades que persistem** (`#RN-*`, `#D-*`) — contradições dentro da
   própria documentação v2, e decisões nossas por confirmar.

**Cada entrada tem um número, e esse número aparece no código, junto à decisão
que ela justifica.** Quando a AGT responder, procure o número.

| marca | significado |
|---|---|
| ✅ | resolvido, com fundamento verificável |
| ⚙️ | há um interruptor de configuração — muda-se sem tocar em código |
| ⚠️ | escolhemos uma leitura e ela pode estar errada; precisa de confirmação |
| 🚫 | bloqueia a entrada em produção |

---

## Parte 1 — o que mudou da v1.5 para a v2

### #V2-00 — Autenticação: HTTP Basic 🚫

O PDF v1.5 dizia apenas "autenticação e autorização, com criptografia" e nenhum
dos seus exemplos trazia cabeçalho de autorização. **Não havia mecanismo
descrito.**

A v2 é explícita:

```
Authorization: Basic base64(utilizador:palavra-passe)
```

Em **todas** as chamadas. As credenciais pedem-se por email formal a
`produtores.dfe.dcrr.agt@minfin.gov.ao`, indicando o nome e o NIF da empresa.

**O que fazemos:** `MINFIN_UTILIZADOR` e `MINFIN_PALAVRA_PASSE`, obrigatórias, e
o cabeçalho vai em todos os pedidos (`transporte/http.ts`). Um 401/403 produz uma
falha não repetível com a mensagem a dizer que variáveis confirmar. ✅

**Continua a faltar:** as credenciais. Sem elas nenhuma chamada passa do portão.

---

### #V2-01 — Doze serviços listados, sete especificados ⚠️

A página "Serviços Especificados" lista **doze** serviços. Só **sete** têm página
de especificação com schema, resposta e tabela de erros:

| serviço | especificado? |
|---|---|
| `registarFactura` | sim |
| `obterEstado` | sim |
| `listarFacturas` | sim |
| `consultarFactura` | sim |
| `solicitarSerie` | sim |
| `listarSeries` | sim |
| `validarDocumento` | sim |
| `anularFactura` | **não** |
| `estenderSerie` | **não** |
| `comunicarInventario` | **não** |
| `submeterInventario` | **não** |
| `comunicarServicosEstrangeiro` | **não** |

**O que fazemos:** implementamos os sete. Os outros cinco estão nomeados em
`dominio/codigos_erro.ts` (`SERVICOS_SEM_ESPECIFICACAO`) — é a diferença entre
"esquecemo-nos" e "sabemos que existem e não há por onde os implementar". ✅

**Consequência prática, e é séria:** `anularFactura` não é um extra. A v1.5
comunicava a anulação como um estado do documento (`documentStatus = 'A'`); a v2
tirou esse valor e pôs um serviço no lugar — que não está descrito. **Hoje não há
forma de comunicar à AGT que uma factura foi anulada.** `facturaParaDocumento()`
recusa-se a mapear uma factura anulada, em vez de a comunicar como normal.

---

### #V2-02 — `documentStatus`: dois valores, não quatro ✅

| | v1.5 | v2 |
|---|---|---|
| valores | `N`, `S`, `A`, `R` | `N`, `C` |
| significado de `C` | — | correcção de documento anteriormente rejeitado |
| campo associado | `documentCancelReason` (`I`/`N`) | `rejectedDocumentNo` |

`S` (autofacturação), `A` (anulado) e `R` (resumo) desapareceram. `C` é novo, e
faz par com `rejectedDocumentNo`: é o reenvio de um documento que a AGT rejeitou.

**O que fazemos:** o tipo tem dois valores, a validação recusa os antigos com
E03, e a coluna `minfin_documento.document_cancel_reason` deu lugar a
`rejected_document_no`. ✅

---

### #V2-03 — `operationType`: obrigatório, e sem tabela publicada ⚠️

Campo **novo e obrigatório** em cada linha (`minlength: 2, maxlength: 3`). A
tabela do `line` lista doze valores — `SE`, `SS`, `STP`, `SR`, `SIF`, `SHS`,
`ST`, `SG`, `TB`, `AS`, `QT`, `RD` — e **não diz o que nenhum deles significa**.
O anexo de tabelas do portal não tem a tabela de `operationType`.

**O que fazemos:** o conjunto está fechado em `dominio/operacoes.ts` com as
descrições a `null` — a recusa deliberada de inventar o significado de uma
classificação fiscal. O mapeamento usa `TB` por omissão e **regista um aviso**,
porque `TB` é o valor que o exemplo oficial de `registarFactura` usa numa linha
de produto comum. ⚠️

**A perguntar:** a tabela de `operationType`. Um valor errado aqui não dá erro de
formato — dá uma factura aceite com a operação classificada como outra coisa.

---

### #V2-04 — O código de isenção mudou de sítio, de condição e de tabela ✅

Três mudanças no mesmo campo:

| | v1.5 | v2 |
|---|---|---|
| onde vive | `line.taxExemptionCode` | `tax.taxExemptionCode` |
| quando é obrigatório | `taxType = NS` | **`taxCode = ISE`** |
| que tabela | só isenções de IVA (`M**`) | `M**` (IVA), `S01`–`S03` (IS), `I01`–`I16` (IEC) |

A mudança de sítio importa: uma linha com dois impostos pode ter dois motivos de
isenção diferentes, e o modelo antigo não conseguia exprimir isso.

A mudança de tabela importa mais: `isencaoValida()` recebe o `taxType`, porque
`M22` é uma isenção de IVA e **não** é uma isenção de IEC. Validar o código
sozinho, contra a união das três tabelas, deixaria passar exactamente a troca que
a AGT vai recusar. ✅

---

### #V2-05 — `paymentReceipt`: `AR` e `RG`, sem o `RC` ✅

A v2 diz "Required for documentType AR or RG". A v1.5 dizia AR, RC e RG.

**Porque é que isto morde:** com a lista antiga, um `RC` (Recibo Emitido) saía
sem linhas e com recibo — e a v2 recusa-o com E27. É a divergência mais fácil de
não reparar de todas, porque "recibo" continua a chamar-se recibo.

---

### #V2-06 — Códigos novos nas tabelas de imposto ✅

| campo | novo na v2 | nota |
|---|---|---|
| `taxType` | `CEOC` | e o `maxlength` subiu de 3 para 4, para caber |
| `withholdingTaxType` | `CFQA` | e o `maxLength: 3` continua a não caber em `IRPC`, `IRPS` nem `CFQA` |
| `documentType` | `GF` | 18 tipos, contra 17 na v1.5 |

O `maxLength: 3` do `withholdingTaxType` é a mesma contradição da v1.5, agora com
mais um valor a violá-la. Aceitamos os dez valores da lista (a lista é mais
específica que o atributo) e registamos a divergência. ⚠️

---

### #V2-07 — O envelope não é o mesmo nos sete serviços ⚠️

| serviço | identificador | `jwsSignature` |
|---|---|---|
| `registarFactura` | `submissionUUID` | **não** |
| `solicitarSerie` | `submissionUUID` | sim |
| `consultarFactura` | `submissionUUID` | sim |
| `listarFacturas` | **`submissionGUID`** | sim |
| `obterEstado` | (nenhum) | sim |
| `listarSeries` | (nenhum) | sim |
| `validarDocumento` | (nenhum) | sim |

Dois nomes para a mesma coisa (`submissionUUID` / `submissionGUID`), e três
serviços onde ela desaparece por completo. A v1.5 tinha ainda um terceiro nome,
`submissionId`, com um formato diferente (`xxxxx-99999999-9999`) — esse
desapareceu.

**O que fazemos:** cada pedido leva EXACTAMENTE o que a tabela do seu serviço
documenta. Enviar um campo não esperado é tão arriscado como omitir um
obrigatório. ⚠️

---

### #V2-08 — `signatureVersion`: obrigatório num serviço, ausente nos outros ⚠️

A tabela de `softwareInfoDetail` em `registarFactura` declara
`signatureVersion` (inteiro) como **obrigatório**. As tabelas dos outros seis
serviços listam só `productId`, `productVersion` e `softwareValidationNumber`.

E a página das assinaturas digitais manda assinar **três** campos — sem
`signatureVersion`.

**O que fazemos:** sai só em `registarFactura`, e **nunca** entra no payload
assinado. Acrescentá-lo à assinatura fá-la-ia deixar de verificar do outro lado.
Configurável em `MINFIN_VERSAO_ASSINATURA`, omissão `1` (o valor do exemplo). ⚙️

---

### #V2-09 — `unitPrice` e `unitPriceBase` trocaram de sentido ⚠️

| campo | v1.5 | v2 |
|---|---|---|
| `unitPrice` | "sem descontos e sem impostos" | "**com** descontos, sem impostos" |
| `unitPriceBase` | "já deduzido de descontos" | "preço unitário **base, sem** descontos" |

E a fórmula do E21 continua a citar `quantity × unitPriceBase`, sem dizer contra
que campo o produto deve bater.

**O que fazemos, e porquê é o mais conservador possível:** o mapeamento emite os
dois campos com a semântica da v2, e o montante da linha é `quantity ×
unitPrice`. A verificação local do E21 **só corre quando a linha não tem
desconto** (`settlementAmount = 0`), que é o único intervalo onde as duas
leituras coincidem. Fora dele, um validador que escolha mal rejeita documentos
válidos — que é o pior que um validador local pode fazer. ⚠️

---

### #V2-10 — `consultarFactura`: `documentNo` na tabela, `invoiceNo` no exemplo ✅

A mesma página usa os dois nomes. Emitimos `documentNo` (é o da tabela de campos)
e a leitura da resposta aceita ambos.

---

### #V2-11 — `solicitarSerie`: o código da série passou a ser atribuído pela AGT ✅

Foi a mudança com mais consequências no nosso modelo de dados.

| | v1.5 | v2 |
|---|---|---|
| `seriesCode` no pedido | sim, proposto pelo emissor | **não existe** |
| `firstDocumentNumber` no pedido | sim | **não existe** |
| `establishmentNumber` | — | **obrigatório** |
| `seriesContingencyIndicator` | — | **obrigatório** (`N`/`C`) |
| resposta | `resultCode` | `resultCode` + `seriesFEResult` com o código atribuído e o intervalo autorizado |

**O que fazemos:** `minfin_serie.series_code` passou a ser **anulável** — a linha
nasce sem código e só o ganha quando a AGT o atribui. Colunas novas:
`establishment_number`, `contingency_indicator`, `first_document_no`,
`last_document_no`, `authorized_quantity`. ✅

**Detalhe da documentação:** a página de `solicitarSerie` publica como endpoint
de homologação `https://sifphml.minfin.gov.ao/sigt/fe/ws/v1/registarFactura` —
com `/ws/` a mais e o nome do serviço errado. O de produção está correcto. A
mesma gralha aparece em `listarFacturas`. Usamos o padrão consistente,
`<host>/sigt/fe/v1/<serviço>`.

---

### #V2-12 — `validarDocumento`: a tabela e o exemplo descrevem campos diferentes ⚠️

Na mesma página:

- a **tabela** lista `deductAllVAT` (`AD`/`ND`/`LD`) e `deductibleVATLines`;
- o **exemplo JSON** mostra `deductibleVATPercentage` e `nonDeductibleAmount`;
- o texto do erro **E47** fala dos dois do exemplo.

**O que fazemos:** os quatro campos existem no tipo, todos opcionais, e nenhum é
preenchido por omissão. A regra do E47 (os dois do exemplo são exclusivos) é
verificada localmente. ⚠️

Este serviço substitui o `confirmarRejeitarDocumento` da v1.5 — mudou de nome, de
endpoint e ganhou os campos de dedução de IVA.

---

### #V2-13 — Os 256 caracteres da assinatura, outra vez ⚠️

A v2 herdou a contradição, e agora de forma inconsistente:

| onde | o que declara |
|---|---|
| `registarFactura`, `jwsDocumentSignature` | `minlength: 256, maxlength: 256` |
| `solicitarSerie`, `jwsSoftwareSignature` | `Min 256, Max 256` |
| `obterEstado`, `listarSeries`, ... | "Variable Base64URL" |

Nenhuma assinatura RS256 cabe em 256 caracteres: com uma chave de 2048 bits a
assinatura crua já são 342 caracteres em base64url, e um JWS compacto leva ainda
o cabeçalho e o payload à frente.

**O que fazemos:** verificamos o comprimento e AVISAMOS; nunca truncamos.
Truncar produz um campo com o tamanho certo e criptograficamente inútil, que a
AGT recusa com E08 sem dizer porquê. O aviso fica gravado em
`minfin_submissao.avisos_json`. ⚠️

**O que a v2 ESCLARECEU, e que era a maior incógnita da v1.5:** o algoritmo
(RS256), o formato (JWS Compact Serialization), o cabeçalho
(`{"alg":"RS256","typ":"JWT"}`), o payload (objecto JSON canónico — sem espaços,
aspas duplas, números não formatados — assinado inteiro, "não os campos
concatenados") e os campos exactos de cada uma das três assinaturas. Está tudo
implementado à letra em `assinatura/jws.ts`. ✅

---

### #V2-14 — `listarFacturas` assina um campo que não existe no pedido ⚠️

A tabela diz que o `jwsSignature` assina "taxRegistrationNumber, queryStartDate,
queryEndDate, **requestedPage**". O campo do pedido chama-se `page`.

**O que fazemos:** o payload assinado usa a chave `requestedPage` com o valor do
campo `page` — é a assinatura que tem de ser reconstruível do outro lado, e é a
tabela da assinatura que descreve como. ⚠️

---

### #V2-15 — Transporte: acabou o GET com corpo ✅

O PDF v1.5 definia quatro serviços como `GET` com corpo JSON — uma combinação que
o `fetch()` do Node recusa e que a infra-estrutura descarta com frequência.

**Na v2 os doze serviços são POST.** Todo o mecanismo de contorno que existia
(três estratégias configuráveis) foi removido: era código para um problema que
deixou de existir.

---

### #V2-16 — QR Code: requisito novo, e o único que se materializa em papel ✅

A v1.5 não tinha nada sobre isto. A v2 especifica:

```
https://quiosqueagt.minfin.gov.ao/facturacao-eletronica/consultar-fe?emissor=<NIF>&document=<documentNo>
```

com **os espaços do `documentNo` codificados como `%20`** — regra escrita, e não
"codificar o URL em geral". Importa porque `URLSearchParams` produz `+`, que é
uma codificação válida de um espaço numa query string e não é o que a AGT manda.

Desenho: QR Code Model 2, versão 4 (33×33 módulos), correcção M, modo Byte,
UTF-8, PNG 350×350 px, logótipo da AGT a ocupar menos de 20% da área.

**O que fazemos:** `qrcode/qrcode.ts` produz o URL e exporta as constantes de
desenho. **A imagem é do frontend** — ver a recomendação no `README.md`. ✅

---

### #V2-17 — Respostas com forma nova ✅

| serviço | mudança |
|---|---|
| `registarFactura` | devolve `{ requestID, errorList }` — o `errorList` vem **sempre**, vazio no caso bom |
| `obterEstado` | resposta **plana** (a v1.5 embrulhava em `statusResult`), mais `successRequestID` e `requestErrorList` |
| `listarFacturas` | cada item é `{ documentInfo, referenceList, paymentList, customerAcceptance }`, e há **paginação** (`page`, `size`) e `tipoListagem` (`EMITIDAS`/`RECEBIDAS`) |
| `consultarFactura` | `validationStatus` (`V`/`P` — "válido com penalidade") e `customerAcceptance` (`V`/`N`/`R`) |
| `listarSeries` | `firstDocumentApproved`, `lastDocumentApproved`, `seriesContingencyIndicator` |
| `validarDocumento` | `documentStatusCode` (`S_A`, `S_C`, `S_I`, `S_RG`, `S_RJ`, `S_V`) |

Um `errorList` vazio num 200 **não é um erro** — há cenário a fixá-lo.

`customerAcceptance = 'N'` é **pendente**, não "não aceite". Confundir os dois
faria um documento acabado de emitir parecer rejeitado.

---

### #V2-18 — Erros novos ✅

| código | serviço | o que é |
|---|---|---|
| `E46` | `registarFactura` | emissão de documentos com o mesmo número |
| `E47` | `validarDocumento` | `deductibleVATPercentage` e `nonDeductibleAmount` em simultâneo |
| `E48` | `solicitarSerie` | estabelecimento desconhecido |
| `E49` | `solicitarSerie` | estabelecimento da extensão ≠ o da criação |
| `E93` | `consultarFactura` | documento desconhecido |

**Nota que vale a pena registar:** a tabela de erros de `registarFactura` da v2
**confirma código a código** a reconstrução que tinha sido feita a partir da
extracção do PDF v1.5, onde a coluna das regras de negócio está desalinhada da
dos códigos. Inclusive o par `E08`/`E39`, que era o ponto onde o desalinhamento
se notava. A única diferença é o `E46`, novo.

---

### #V2-19 — QR Code: a versão exigida não comporta o conteúdo exigido ⚠️

A página "Especificações do QR Code" manda duas coisas na mesma folha, e elas não
podem ser as duas verdade:

1. **Versão 4** do QR Code (33×33 módulos), com correcção de erro **M**;
2. um conteúdo com a forma
   `https://quiosqueagt.minfin.gov.ao/facturacao-eletronica/consultar-fe?emissor=<NIF>&document=<documentNo>`.

Uma versão 4 com correcção M guarda **62 bytes** em modo Byte. O conteúdo não cabe.

Medido, e não deduzido — os números saem de codificar mesmo, com o `documentNo` nos
limites que o próprio Blueprint impõe (mínimo 8 caracteres, máximo 60):

| `documentNo` | bytes do URL | versão mínima (EC = M) | módulos |
|---|---|---|---|
| 8 caracteres (o mínimo legal) | 105 | **6** | 41×41 |
| `FT FT2026/14` (um caso real) | 113 | **7** | 45×45 |
| 60 caracteres (o máximo legal) | 157 | **8** | 49×49 |

Não há nenhum `documentNo` válido que caiba numa versão 4. Não é um caso extremo:
é **sempre**.

**O que se fez:** a versão passa a ser a mínima que couber, e a correcção de erro
fica em `M` como está escrito. A escolha é forçada, não é preferência — um
codificador a quem se peça versão 4 para 105 bytes não produz um código pior,
**recusa-se a produzir código nenhum** (`The chosen QR Code version cannot contain
this amount of data`). Entre as duas exigências, quem cede é a versão: a outra é o
conteúdo, que é o que o quiosque tem de ler. E um leitor descobre a versão pelo
próprio símbolo — nenhum precisa de a saber de antemão, o que torna a versão 4 um
requisito sem consequência prática para quem lê.

**Confirmado pelo exemplo da própria AGT.** A página publica um QR de demonstração
(`_images/image53.png`). Descodificado, o conteúdo é

    https://portaldocontribuinte.minfin.gov.ao/consultar-fe?emissor=123456789&document=FE%201232005/1

com 97 bytes — e o símbolo que eles desenharam é **versão 6**, não 4. A AGT não
cumpre a sua própria exigência no seu próprio exemplo, o que fecha a questão: a
versão 4 é um lapso da especificação, não um requisito a perseguir.

**Por confirmar com a AGT:** se o quiosque valida a versão do símbolo (não deveria,
e nada na documentação diz que valide), então nenhum documento com um `documentNo`
legal é verificável — e o problema deixa de ser nosso.

---

### #V2-20 — QR Code: o exemplo da AGT aponta para OUTRO endereço ⚠️

O texto da página manda codificar

    https://quiosqueagt.minfin.gov.ao/facturacao-eletronica/consultar-fe?emissor=…&document=…

e o QR de demonstração da MESMA página, descodificado, contém

    https://portaldocontribuinte.minfin.gov.ao/consultar-fe?emissor=…&document=…

Domínio diferente e caminho diferente. Não é uma variação de forma — são dois
sítios.

**O que se fez:** segue-se o TEXTO (`quiosqueagt`), porque é a parte normativa e é
a mais recente das duas (o `portaldocontribuinte` é o portal antigo, e a imagem
tem todo o ar de ter sobrevivido a uma revisão do texto). A base está numa
constante só — `BASE_DO_QUIOSQUE` — precisamente para isto se corrigir num sítio
se a resposta for a outra.

**Por confirmar com a AGT:** qual dos dois endereços resolve documentos a sério.
É verificável em cinco minutos assim que houver um documento comunicado.

---

### #V2-21 — QR Code: só os ESPAÇOS se codificam, e a barra fica literal ✅

A regra escrita é uma só: «Cada espaço deve ser substituído pela sequência `%20`».
Não diz "codifique o URL" — nomeia um carácter.

E o exemplo confirma que é à letra: `document=FE%201232005/1` tem o espaço em
`%20` e a **barra literal**. Um `encodeURIComponent` produziria `FE%201232005%2F1`,
que decodifica para o mesmo mas **não é a cadeia que a AGT escreve**.

**O que se fez:** `urlDoQrCode()` substitui espaços por `%20` e deixa a barra
intacta, como no exemplo. Codifica ainda `%`, `&`, `#` e `?` — nenhum aparece num
`documentNo` de SAF-T, mas qualquer um partiria a estrutura do próprio URL, e
deixá-los literais não seria fidelidade à especificação, seria produzir um
endereço que não é analisável.

Importa porque um quiosque que compare texto em vez de descodificar não encontra
o documento. Num software que vai a validação, não se aposta em qual das duas
leituras eles implementaram.

---

### #V2-22 — QR Code: o tecto de 20% para o logótipo não é utilizável ⚠️

A página autoriza o logótipo da AGT «ocupando uma percentagem inferior a 20% do
total da imagem». **Aos 20% o código não lê** — e, com o logótipo deles, deixa de
ler muito antes.

Medido a codificar o URL real, sobrepor o logótipo oficial e descodificar o
resultado:

| área ocupada | lê? |
|---|---|
| 4%, 6%, 8%, 9% | sim |
| **10% e acima** | **não** |

A fronteira está nos 10%, metade do tecto publicado. Duas razões somam-se: a
correcção de erro `M` recupera ~15% dos dados, e o logótipo da AGT é **largo**
(proporção 2,17) — uma faixa horizontal apaga sequências contíguas em muito mais
colunas do símbolo do que um quadrado da mesma área.

**O que se fez:** 6% da área, um passo inteiro abaixo da fronteira medida, com
folga para o que um render limpo não capta (toner a acabar, térmico desvanecido,
papel dobrado). O resultado é visualmente indistinguível do exemplo publicado.

O logótipo é composto sobre uma praça branca com a PROPORÇÃO da arte, e não num
quadrado: num quadrado sobrariam duas faixas brancas laterais — área apagada ao
código sem nada em cima.

---

## Parte 2 — ambiguidades que persistem na v2

### #RN-01 — Que sinal levam as linhas: crédito ou débito? ⚠️

A documentação nunca diz. O que diz são as regras E16 e E17:

- **E16:** numa nota de crédito, a soma dos créditos tem de ser **inferior** à dos débitos;
- **E17:** em qualquer outro documento, tem de ser **superior**.

Daí segue que uma venda normal usa `creditAmount` e uma nota de crédito usa
`debitAmount` — a convenção do SAF-T. O exemplo oficial confirma-o
(`"debitAmount": 0, "creditAmount": 500` numa factura).

**Efeito colateral verificado:** como o exemplo manda `debitAmount: 0` E
`creditAmount: 500` na mesma linha, um zero **não pode** contar como "campo
preenchido" para efeitos do E15 — senão o exemplo da própria AGT falhava a nossa
validação. Há cenário a fixá-lo. ⚠️

---

### #RN-02 — Como se apuram os totais de um recibo 🚫

Para `AR` e `RG`, os totais apuram-se somando os documentos de origem
regularizados pelo recibo. Esses documentos estão no repositório da AGT, não
aqui.

**O que fazemos:** **não** verificamos E22 nem E23 em recibos. Verificá-los seria
compará-los contra zero e reprovar todos os recibos válidos. E24 (`grossTotal =
netTotal + taxPayable`) continua a ser verificado, porque é aritmética
interna. ✅

---

### #RN-03 — Tolerância de arredondamento ⚙️

As regras E21–E25 comparam montantes que passaram por divisões (rateio de
desconto global, extracção de IVA de um preço com imposto incluído, conversão
cambial). A documentação exige "Max 2 decimals" em `taxPayable` e `grossTotal`,
mas não diz com que precisão a comparação é feita.

**O que fazemos:** comparamos em unidades menores (cêntimos), com tolerância de
**uma** unidade. `MINFIN_CASAS_DECIMAIS` ajusta as casas. ⚙️

---

### #RN-04 — `resultCode` invertido entre serviços ✅

- `solicitarSerie`: **1 = sucesso**, 0 = insucesso
- `obterEstado`: **0 = melhor caso** (concluído sem documentos inválidos)

Está assim na documentação. Registado aqui para ninguém o "corrigir" mais tarde
por parecer um engano.

**Consequência prática:** um `solicitarSerie` que devolva HTTP 200 com
`resultCode: 0` é uma **recusa**, comunicada com sucesso. O cliente devolve
`ok: true` (a chamada correu) e `dados.resultCode: 0` (a série não foi criada), e
o repositório deixa `registada_em` a nulo. Confundir os dois cria séries que a
AGT nunca atribuiu, e emitir nelas devolve E34.

---

### #RN-05 — Quando é que se pode voltar a chamar `obterEstado` ⚠️

A página do modelo assíncrono descreve o fluxo (validação estrutural → fila →
`requestID` → o contribuinte "volta mais tarde para consultar o estado") mas
**não publica intervalos, nem tempo típico de processamento, nem
`Retry-After`** — e define E97 ("solicitação prematura") e E98 ("demasiadas
solicitações repetidas") para quem se enganar.

Também diz que a notificação por callback está prevista, mas **não existe**.

**O que fazemos:** primeira consulta 1 minuto depois; a seguir, recuo
exponencial (1, 2, 4, 8, 16, 32, 60...) com tecto de uma hora. ⚠️

---

### #RN-06 — `taxCode` de IS e IEC não é um conjunto fechado ✅

Para `IVA` há cinco valores. Para `IS` é a verba de Imposto de Selo e para `IEC` é
o código pautal — duas tabelas legais que mudam por diploma.

**O que fazemos:** validamos a FORMA (2 a 10 caracteres, `ISE` sempre aceite) e
deixamos o valor à AGT. Congelar as tabelas em TypeScript garantiria só uma
coisa: que uma verba nova era recusada pelo nosso validador antes de chegar a
eles.

---

### #RN-07 — Que ano é que "após 15 de Dezembro" inclui ⚠️

"Antes de 15 de Dezembro: só o ano de sistema; depois dessa data: o ano de
sistema e o seguinte."

**O que fazemos:** a janela do ano seguinte abre **a 15 de Dezembro,
inclusive**. Um intervalo que excluísse as duas pontas deixava o próprio dia 15
sem regra nenhuma. ⚠️

---

### #RN-08 — Gralhas na documentação que podem estar na implementação ✅

Três, e as duas primeiras estão contempladas na leitura das respostas:

- `listarSeries` — o exemplo devolve **`seriresInfo`**, com um `r` a mais; a
  tabela diz `seriesInfo`.
- `solicitarSerie` e `listarFacturas` — o endpoint de homologação publicado tem
  `/ws/` a mais, e o de `solicitarSerie` aponta para `registarFactura`.

- **`M00` — a menção publicada é `IVA– Regime Simplificado`**, sem espaço antes do
  travessão. É a ÚNICA divergência entre as nossas três tabelas de isenção e a
  fonte: conferidas por extracção do HTML dos anexos, os 57 códigos e 56 das 57
  menções batem à letra.

  **Mantemos o espaço** (`IVA – Regime Simplificado`). A menção é texto impresso
  no documento para ser lido por uma pessoa, não uma chave comparada por uma
  máquina, e reproduzir a gralha faria o nosso impresso parecer defeituoso. Fica
  registado aqui para a escolha ser visível em vez de passar por descuido.

Um erro de escrita na documentação pode muito bem ser o mesmo erro de escrita na
implementação, e descobri-lo em produção custa um deploy.

---

## Parte 3 — decisões nossas por confirmar

### #D-01 — Chaves por contribuinte: agora sabe-se de onde vêm ⚠️

A página "Gestão de Certificados e Chaves" responde ao que a v1.5 deixava em
aberto:

| chave | quem a gera | onde se obtém |
|---|---|---|
| **produtor de software** (`jwsSoftwareSignature`) | **nós** — o par é gerado localmente e a privada nunca sai do nosso ambiente | a pública é submetida à AGT no registo do software |
| **contribuinte** (`jwsDocumentSignature`, `jwsSignature`) | **a AGT** | na conta do contribuinte no portal |

RSA, 2048 bits no mínimo (4096 recomendado), PEM, base64. Uma chave comprometida
revoga-se no portal do parceiro; documentos já processados continuam válidos, e
submissões novas com a chave revogada são recusadas.

**O que continua por decidir, e é interno:** este backend é multi-inquilino, e
cada `empresa` é um contribuinte com a sua chave — emitida pela AGT e descarregada
do portal. **Onde é que ela fica guardada?** Coluna cifrada, KMS, HSM? Quem a
pode ler? Como se roda?

**O que existe é a fronteira:** `repositorios/credenciais.ts` define a interface,
e a implementação por omissão **recusa-se a assinar** em nome de um contribuinte
diferente do configurado. Falha alto em vez de assinar com a chave errada — que
não daria erro nenhum e atribuiria a facturação de uma empresa a outra. 🚫

---

### #D-02 — Os preços deste sistema incluem IVA ✅

`relatorios_repository.ivaLiquidado()` extrai o imposto de um total que já o
contém (`iva = total × pct / (100 + pct)`). Todos os montantes da AGT são
**líquidos**, com o imposto à parte.

`mapeamento/factura_para_documento.ts` faz a conversão. Traduzir errado aqui não
dá erro nenhum: dá uma factura comunicada com valores plausíveis e 14% acima do
que foi cobrado.

Os totais comunicados são **somados a partir das linhas já arredondadas** (para
E22–E24 baterem certo por construção), e a diferença face ao total interno é
reportada como aviso.

---

### #D-03 — Três estados diferentes com nomes parecidos ✅

A v2 tem quatro conceitos distintos que é fácil colapsar num só:

| conceito | valores | quem o define |
|---|---|---|
| `documentStatus` (entrada) | `N`, `C` | nós, ao submeter |
| `documentStatus` (`obterEstado`) | `V`, `I` | a AGT, na validação |
| `documentStatusCode` (`validarDocumento`) | `S_A`, `S_C`, `S_I`, `S_RG`, `S_RJ`, `S_V` | a AGT, no repositório |
| `customerAcceptance` | `V`, `N`, `R` | o adquirente |

São quatro tipos distintos em `dominio/estados.ts` e duas colunas separadas em
`minfin_documento`. Um documento pode ser `C` (correcção), `V` (válido) e `N`
(pendente de decisão do adquirente) ao mesmo tempo.

---

### #D-04 — Numa verba de Selo de montante fixo, quantos são "por cada dez"? ⚠️

A tabela de Imposto de Selo tem 41 verbas de **montante fixo** em kwanzas, e
várias delas têm a base já expressa num múltiplo. A verba 4 é o exemplo claro:

> «Cheques de qualquer natureza — **por cada dez**.» — 100,00 Kz

O contrato da AGT tem `taxAmount` (o valor fixo da verba) e `taxContribution` (o
imposto calculado da linha). Com quantidade 30, `taxContribution` é 3.000 Kz se a
quantidade forem dezenas, e 300 Kz se forem cheques.

**O que se fez:** `taxContribution = taxAmount × quantidade` — a leitura literal
de "imposto calculado desta linha", e a única que faz uma linha de trinta unidades
pagar mais do que uma de uma.

**A consequência a conhecer:** a quantidade que multiplica é a que estiver na
linha da venda, e é o cadastro do artigo que decide o que ela conta. Se o artigo
for «cheque», trinta unidades pagam trinta vezes 100 Kz — três vezes o devido. Se
o artigo for «livro de dez cheques», paga certo.

**O software não tem como resolver isto sozinho**, e por isso não tenta: nada na
tabela distingue uma verba cuja base é unitária de uma cuja base é um múltiplo —
está na PROSA da descrição, em português. Adivinhá-lo por palavras («por cada
dez», «por cada folha») seria construir um cálculo de imposto sobre uma heurística
de texto.

**Por confirmar:** se este produto vier a vender artigos com verbas de base
múltipla, a regra tem de ser declarada no artigo (um "factor da verba"), e não
inferida. Enquanto os artigos forem de base unitária — o caso normal do retalho —
a conta acima está certa.
