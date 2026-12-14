/**
 * Os nomes de negócio dos campos da AGT.
 *
 * ── Porque é que isto existe ──────────────────────────────────────────────────
 *
 * Porque uma mensagem de erro que chega ao ecrã tem de estar em português, em
 * termos de negócio, e **sem revelar a estrutura do sistema** — nada de nomes de
 * chaves do payload. É uma regra do dono do produto, levantada como problema real
 * de utilização: as mensagens diziam "O formato do campo empresa_company_alias é
 * inválido" e ninguém adivinha o que corrigir a partir daí.
 *
 * Sem isto, as violações deste módulo saíam com o identificador cru lá dentro —
 * «O campo taxPayable tem de ser um número não negativo» — e o tradutor do
 * frontend (`mensagens-erro.ts`) descarta uma mensagem dessas por parecer
 * técnica. O utilizador acabava com o texto genérico de recurso, que é pior do
 * que uma boa frase em português.
 *
 * ── O que fica de fora, e porquê ──────────────────────────────────────────────
 *
 * O caminho técnico (`documents[0].lines[2].quantity`) continua a existir, no
 * campo `campo` de cada `Violacao`. Serve o registo, o diagnóstico e quem
 * reconcilia uma rejeição contra a resposta da AGT — que usa os nomes originais.
 * O que muda é só o que se lê: `detalhe` fala português, `campo` fala JSON.
 */

const ROTULOS: Record<string, string> = {
  // Envelope
  schemaVersion: 'versão do schema',
  submissionUUID: 'identificador da solicitação',
  submissionGUID: 'identificador da solicitação',
  taxRegistrationNumber: 'número fiscal do contribuinte',
  submissionTimeStamp: 'data e hora de submissão',
  numberOfEntries: 'número de documentos declarado',
  requestID: 'identificador do pedido',

  // Documento
  documentNo: 'identificação do documento',
  documentStatus: 'estado do documento',
  rejectedDocumentNo: 'documento rejeitado que este substitui',
  documentDate: 'data de emissão',
  documentType: 'tipo de documento',
  eacCode: 'código de actividade económica',
  systemEntryDate: 'data de gravação',
  customerCountry: 'país do cliente',
  customerTaxID: 'número de identificação do cliente',
  companyName: 'nome do cliente',
  lines: 'linhas de artigos',
  paymentReceipt: 'dados do recibo',

  // Linha
  lineNumber: 'número da linha',
  operationType: 'tipo de operação',
  operationDate: 'data da operação',
  productCode: 'código do produto',
  productDescription: 'descrição do produto',
  quantity: 'quantidade',
  unitOfMeasure: 'unidade de medida',
  unitPrice: 'preço unitário com desconto',
  unitPriceBase: 'preço unitário base',
  debitAmount: 'montante a débito',
  creditAmount: 'montante a crédito',
  settlementAmount: 'valor de desconto',

  // Imposto
  taxType: 'sistema de imposto',
  taxCountryRegion: 'país ou região do imposto',
  taxCode: 'código de imposto',
  taxBase: 'valor tributável',
  taxPercentage: 'taxa de imposto',
  taxAmount: 'valor fixo do imposto',
  taxContribution: 'imposto calculado da linha',
  taxExemptionCode: 'código de motivo de isenção',

  // Totais
  taxPayable: 'total de imposto',
  netTotal: 'total sem impostos',
  grossTotal: 'total com impostos',
  currencyCode: 'código da divisa',
  currencyAmount: 'contra-valor na divisa',
  exchangeRate: 'taxa de câmbio',

  // Retenções
  withholdingTaxType: 'tipo de retenção na fonte',
  withholdingTaxDescription: 'motivo da retenção',
  withholdingTaxAmount: 'valor da retenção',

  // Séries
  seriesCode: 'código da série',
  seriesYear: 'ano da série',
  seriesStatus: 'estado da série',
  establishmentNumber: 'estabelecimento',
  seriesContingencyIndicator: 'regime da série',

  // Consultas
  queryStartDate: 'data inicial da pesquisa',
  queryEndDate: 'data final da pesquisa',
  tipoListagem: 'tipo de listagem',
  page: 'número de página',
  size: 'tamanho da página',
  action: 'acção sobre o documento',
  deductAllVAT: 'modo de dedução do IVA',
  deductibleVATPercentage: 'percentagem de IVA dedutível',
  nonDeductibleAmount: 'montante não dedutível',
  deductLineVAT: 'dedutibilidade da linha',
  applyProRata: 'aplicação do pro rata',
}

/**
 * O nome de negócio de um campo, ou o próprio nome se não houver.
 *
 * Devolver o identificador cru quando falta o rótulo é deliberado: uma mensagem
 * com um nome técnico é feia, uma mensagem com um espaço em branco no meio é
 * incompreensível. E um campo sem rótulo é um lembrete visível de que falta uma
 * linha nesta tabela.
 */
export function rotuloDe(campo: string): string {
  // Aceita caminhos (`documentTotals.taxPayable`, `lines[0].quantity`) e devolve
  // o rótulo do último segmento — que é o campo de que a mensagem fala.
  const ultimo = campo
    .split('.')
    .pop()!
    .replace(/\[\d+\]$/, '')
  return ROTULOS[ultimo] ?? ultimo
}
