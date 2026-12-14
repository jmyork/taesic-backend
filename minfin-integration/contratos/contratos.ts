/**
 * As formas JSON dos sete serviços com schema publicado, segundo a documentação
 * do Portal do Parceiro da AGT, **versão 2**.
 *
 * Tipos, e só tipos — nada aqui corre. Servem para que um campo trocado seja um
 * erro de compilação e não uma rejeição da AGT três dias depois.
 *
 * ── Um aviso que vale para o ficheiro inteiro ─────────────────────────────────
 *
 * O envelope NÃO é o mesmo nos sete serviços, e as diferenças não parecem
 * intencionais:
 *
 *   registarFactura    `submissionUUID`   sem `jwsSignature`
 *   solicitarSerie     `submissionUUID`   com `jwsSignature`
 *   consultarFactura   `submissionUUID`   com `jwsSignature`
 *   listarFacturas     `submissionGUID`   com `jwsSignature`
 *   obterEstado        (nenhum)           com `jwsSignature`
 *   listarSeries       (nenhum)           com `jwsSignature`
 *   validarDocumento   (nenhum)           com `jwsSignature`
 *
 * Três nomes para a mesma coisa, e três serviços onde ela desaparece. Cada
 * pedido leva EXACTAMENTE o que a tabela do seu serviço documenta — enviar um
 * campo não esperado é tão arriscado como omitir um obrigatório. Ver
 * `DIVERGENCIAS.md` #V2-07.
 */

import type { TipoDocumento } from '../dominio/tipos_documento.js'
import type {
  AccaoAdquirente,
  AceitacaoDoAdquirente,
  EstadoDeValidacao,
  EstadoDocumento,
  EstadoNoRepositorio,
  EstadoSerie,
  MetodoFacturacao,
  RegimeDeSerie,
  ResultadoAccao,
  ResultadoProcessamento,
  TipoDeListagem,
  VeredictoDocumento,
} from '../dominio/estados.js'
import type { TipoImposto, TipoRetencao } from '../dominio/impostos.js'
import type { TipoDeOperacao } from '../dominio/operacoes.js'

/* ────────────────────────────────────────────────────────────────────────────
 * Envelope
 * ──────────────────────────────────────────────────────────────────────────── */

/**
 * `softwareInfoDetail` — os dados do software de facturação.
 *
 * ⚠️ Estes são os nomes da v2, e **não** os dos exemplos do PDF v1.5
 * (`softwareName`/`softwareVersion`/`softwareValidationNo`). A v2 resolveu a
 * ambiguidade a favor da tabela: `productId`, `productVersion`,
 * `softwareValidationNumber`. É também esta a forma que a página das assinaturas
 * digitais manda assinar em `jwsSoftwareSignature`.
 */
export interface SoftwareInfoDetalhe {
  productId: string
  productVersion: string
  softwareValidationNumber: string
  /**
   * "Número de assinatura a aplicar". Obrigatório na tabela de
   * `registarFactura`; ausente das tabelas dos restantes seis serviços.
   *
   * NÃO entra no payload assinado — a página das assinaturas lista só os três
   * campos acima. Ver `DIVERGENCIAS.md` #V2-08.
   */
  signatureVersion?: number
}

export interface SoftwareInfo {
  softwareInfoDetail: SoftwareInfoDetalhe
  /** Assinatura do PRODUTOR sobre os três campos do detalhe. JWS compacto RS256. */
  jwsSoftwareSignature: string
}

/** O que os sete serviços têm mesmo em comum. */
export interface EnvelopeBase {
  /** `"2.0"` na v2. */
  schemaVersion: string
  /** NIF do contribuinte. `maxlength: 15`. */
  taxRegistrationNumber: string
  /** ISO 8601, em UTC ou com desvio. */
  submissionTimeStamp: string
  softwareInfo: SoftwareInfo
}

/** Envelope + assinatura da chamada. Seis dos sete serviços. */
export interface EnvelopeAssinado extends EnvelopeBase {
  /** Assinatura do CONTRIBUINTE sobre os campos próprios do serviço. */
  jwsSignature: string
}

/* ────────────────────────────────────────────────────────────────────────────
 * registarFactura
 * ──────────────────────────────────────────────────────────────────────────── */

/** `referenceInfo` — obrigatório nas linhas de uma nota de crédito. */
export interface ReferenceInfo {
  /** `minlength: 1, maxlength: 60`. */
  reference: string
  /** `maxlength: 60`. */
  reason?: string | null
}

/** Um item do array `taxes` de uma linha. */
export interface Imposto {
  /** `minlength: 2, maxlength: 4`. */
  taxType: TipoImposto
  /** ISO 3166-1 alpha-2, ou `AO-CAB` para Cabinda. */
  taxCountryRegion: string
  /** Obrigatório para IVA; condicional nos restantes. `minlength: 2, maxlength: 10`. */
  taxCode?: string | null
  /**
   * Valor tributável unitário, quando o montante da linha é SÓ imposto.
   * Exclusivo com `debitAmount`/`creditAmount` da linha (E19).
   */
  taxBase?: number | null
  /** Percentagem: `14` = 14%. */
  taxPercentage?: number | null
  /** Valor fixo da verba de Imposto de Selo. */
  taxAmount?: number | null
  /** Imposto calculado desta linha de impostos. */
  taxContribution?: number | null
  /**
   * Código de motivo de isenção. `minlength: 3, maxlength: 3`.
   *
   * ⚠️ Vive AQUI, no imposto, e não na linha como na v1.5. E é obrigatório
   * quando `taxCode = ISE` — não quando `taxType = NS`.
   */
  taxExemptionCode?: string | null
}

/** Um item do array `lines`. */
export interface Linha {
  /** Começa em 1 e incrementa de 1 — sem saltos nem repetições (E12). */
  lineNumber: number
  /** Obrigatório na v2. `minlength: 2, maxlength: 3`. Ver `dominio/operacoes.ts`. */
  operationType: TipoDeOperacao
  /** Obrigatório quando `documentType` é `GF` ou `FG`. `YYYY-MM-DD`. */
  operationDate?: string | null
  /** `minlength: 1, maxlength: 60`. */
  productCode: string
  /** `minlength: 1, maxlength: 200`. */
  productDescription: string
  quantity: number
  /** `minlength: 1, maxlength: 20`. */
  unitOfMeasure: string
  /**
   * ⚠️ A v2 inverte a semântica da v1.5:
   *   `unitPriceBase` — "preço unitário base, SEM descontos"
   *   `unitPrice`     — "preço unitário COM descontos, sem impostos"
   *
   * E a fórmula do E21 continua a ser `quantity × unitPriceBase`. Ver
   * `DIVERGENCIAS.md` #V2-09.
   */
  unitPriceBase: number
  unitPrice: number
  referenceInfo?: ReferenceInfo | null
  /** Só um de `debitAmount`/`creditAmount` pode estar preenchido. */
  debitAmount?: number | null
  creditAmount?: number | null
  taxes?: Imposto[] | null
  /** Valor total de descontos da linha. */
  settlementAmount: number
}

export interface SourceDocumentID {
  /** `minlength: 1, maxlength: 60`. */
  OriginatingON: string
  /** `YYYY-MM-DD`. */
  documentDate: string
}

export interface SourceDocument {
  lineNo: number
  sourceDocumentID: SourceDocumentID
  debitAmount?: number | null
  creditAmount?: number | null
}

/** `paymentReceipt` — obrigatório em `AR` e `RG`, proibido nos restantes. */
export interface PaymentReceipt {
  sourceDocuments: SourceDocument[]
}

/** `currency` — só quando a divisa não é AOA. */
export interface Currency {
  /** ISO 4217. `minlength: 3, maxlength: 3`. */
  currencyCode: string
  /** Contra-valor total. Estritamente > 0. */
  currencyAmount: number
  /** Taxa de câmbio para AOA. Estritamente > 0. */
  exchangeRate: number
}

export interface DocumentTotals {
  /** Soma do imposto das linhas. Máximo 2 casas decimais. */
  taxPayable: number
  /** Total sem imposto. */
  netTotal: number
  /** `netTotal + taxPayable`. Máximo 2 casas decimais. */
  grossTotal: number
  currency?: Currency | null
}

export interface WithholdingTax {
  withholdingTaxType: TipoRetencao
  /** `maxLength: 120`. */
  withholdingTaxDescription?: string | null
  withholdingTaxAmount: number
}

/** `document` — um documento de facturação. */
export interface Documento {
  /**
   * Identificação única no formato do SAF-T(AO): código interno, espaço, série,
   * `/`, sequencial. Ex.: `FT FT6325S2C/10006`.
   * `minlength: 8, maxlength: 60`.
   */
  documentNo: string
  /** `N` (normal) ou `C` (correcção de documento rejeitado). */
  documentStatus: EstadoDocumento
  /**
   * O documento que a AGT rejeitou e que este vem substituir. Faz par com
   * `documentStatus = 'C'`. `minlength: 8, maxlength: 60`.
   */
  rejectedDocumentNo?: string | null
  /** Assinatura do EMISSOR sobre 8 campos deste documento. */
  jwsDocumentSignature: string
  /** `YYYY-MM-DD`. */
  documentDate: string
  documentType: TipoDocumento
  /** Código de actividade económica. `minlength: 5, maxlength: 5`. */
  eacCode?: string | null
  /** Momento da gravação do registo, ISO 8601. */
  systemEntryDate: string
  /** ISO 3166-1 alpha-2. */
  customerCountry: string
  /** `minlength: 1, maxlength: 50`. */
  customerTaxID: string
  /** `minlength: 1, maxlength: 200`. */
  companyName: string
  lines?: Linha[] | null
  paymentReceipt?: PaymentReceipt | null
  documentTotals: DocumentTotals
  withholdingTaxList?: WithholdingTax[] | null
}

export interface PedidoRegistarFactura extends EnvelopeBase {
  /** Formato UUID. */
  submissionUUID: string
  /** Tem de ser igual a `documents.length` (E04). Máximo 30. */
  numberOfEntries: number
  documents: Documento[]
}

/** Item de `errorList` — a forma usada por `registarFactura`. */
export interface ErroDeEntrada {
  idError: string
  descriptionError: string
  /** Obrigatório quando o erro ocorre num parâmetro do array `documents`. */
  documentNo?: string | null
}

/**
 * Resposta de `registarFactura`.
 *
 * `errorList` vem SEMPRE, vazio no caso bom — ao contrário da v1.5, onde só
 * aparecia no 400.
 */
export interface RespostaRegistarFactura {
  /** `maxlength: 15`. */
  requestID: string
  errorList: ErroDeEntrada[]
}

/* ────────────────────────────────────────────────────────────────────────────
 * obterEstado
 * ──────────────────────────────────────────────────────────────────────────── */

/** `errorList` / `errorEntry` — a forma usada pelos serviços de consulta. */
export interface ErroDeResposta {
  /** 3 caracteres. */
  errorCode: string
  /** `maxlength: 100`. */
  errorDescription: string
}

export interface PedidoObterEstado extends EnvelopeAssinado {
  /** `maxlength: 15`. */
  requestID: string
}

export interface EstadoDeDocumento {
  /** `minlength: 1, maxlength: 60`. */
  documentNo: string
  /** `V` ou `I` — não é o mesmo conjunto do `documentStatus` de entrada. */
  documentStatus: VeredictoDocumento
  /** Obrigatório quando `documentStatus` é `I`. */
  errorList?: ErroDeResposta[] | null
}

/**
 * Resposta de `obterEstado`.
 *
 * ⚠️ **Plana.** A v1.5 embrulhava tudo num `statusResult`; a v2 devolve os
 * campos à raiz. A leitura aceita as duas formas.
 */
export interface RespostaObterEstado {
  requestID: string
  resultCode: ResultadoProcessamento
  taxRegistrationNumber?: string | null
  documentStatusList?: EstadoDeDocumento[] | null
  /** O `requestID` da submissão que validou com sucesso, quando aplicável. */
  successRequestID?: string | null
  /** Erros do pedido, distintos dos erros por documento. */
  requestErrorList?: ErroDeResposta[] | null
}

/* ────────────────────────────────────────────────────────────────────────────
 * listarFacturas
 * ──────────────────────────────────────────────────────────────────────────── */

export interface PedidoListarFacturas extends EnvelopeAssinado {
  /** Sim, `GUID` — só neste serviço. Ver o aviso do topo. */
  submissionGUID: string
  /** `YYYY-MM-DD`. */
  queryStartDate: string
  /** `YYYY-MM-DD`. */
  queryEndDate: string
  /** `EMITIDAS` (omissão implícita) ou `RECEBIDAS`. */
  tipoListagem?: TipoDeListagem | null
  /** Base 0. */
  page?: number | null
  /** Mínimo 1. A AGT devolve no máximo 10 por página. */
  size?: number | null
}

/** Os dados de um documento na listagem. */
export interface DocumentoListado {
  supplierTaxRegistrationNumber: string
  documentNo: string
  documentStatus: EstadoDocumento
  rejectedDocumentNo?: string | null
  documentDate: string
  documentType: TipoDocumento
  systemEntryDate: string
  paymentReceipt?: PaymentReceipt | null
  documentTotals?: Partial<DocumentTotals> | null
  withholdingTaxList?: WithholdingTax[] | null
}

export interface EntradaDaListagem {
  documentInfo: DocumentoListado
  /** Notas de crédito/débito que corrigem linhas deste documento. */
  referenceList?: unknown[] | null
  /** Recibos que incorporam este documento. */
  paymentList?: unknown[] | null
  customerAcceptance: AceitacaoDoAdquirente
}

export interface RespostaListarFacturas {
  documentResultCount: number
  /** Máximo 10 por página. */
  documentResultList: EntradaDaListagem[]
}

/* ────────────────────────────────────────────────────────────────────────────
 * consultarFactura
 * ──────────────────────────────────────────────────────────────────────────── */

export interface PedidoConsultarFactura extends EnvelopeAssinado {
  submissionUUID: string
  /**
   * `maxlength: 60`.
   *
   * ⚠️ A tabela diz `documentNo`; o exemplo da mesma página diz `invoiceNo`.
   * Ver `DIVERGENCIAS.md` #V2-10.
   */
  documentNo: string
}

export interface RespostaConsultarFactura {
  documentNo: string
  /** `V` (válido) ou `P` (válido com penalidade). */
  validationStatus?: EstadoDeValidacao | null
  customerAcceptance?: AceitacaoDoAdquirente | null
  /**
   * Array porque a consulta devolve o HISTÓRICO: pode vir mais que um resultado
   * se o documento foi alterado depois de emitido.
   */
  documents: Array<Partial<Documento> & { hash?: string | null }>
  referenceList?: unknown[] | null
  paymentList?: unknown[] | null
  errorList?: ErroDeEntrada[] | null
}

/* ────────────────────────────────────────────────────────────────────────────
 * solicitarSerie
 * ──────────────────────────────────────────────────────────────────────────── */

/**
 * ⚠️ **Não se envia `seriesCode`.** Na v2 é a AGT que atribui o código da série
 * e o devolve em `seriesFEResult.seriesCode`. Na v1.5 era o emissor a propô-lo.
 *
 * Também não se envia `firstDocumentNumber`: os limites do intervalo autorizado
 * vêm na resposta. Ver `DIVERGENCIAS.md` #V2-11.
 */
export interface PedidoSolicitarSerie extends EnvelopeAssinado {
  submissionUUID: string
  seriesYear: number
  documentType: TipoDocumento
  /** Estabelecimento que solicita. `minlength: 1, maxlength: 200`. Obrigatório. */
  establishmentNumber: string
  /** `N` (normal) ou `C` (contingência). Obrigatório. */
  seriesContingencyIndicator: RegimeDeSerie
}

export interface SerieAtribuida {
  /** Atribuído pela AGT. `minlength: 3, maxlength: 60`. */
  seriesCode: string
  /** Quantidade de documentos autorizada. */
  authorizedQuantity: number | string
  /** `maxlength: 60`. */
  firstDocumentNo: string
  /** `maxlength: 60`. */
  lastDocumentNo: string
}

export interface RespostaSolicitarSerie {
  /** `1` = sucesso, `0` = insucesso. */
  resultCode: number
  errorList?: Array<ErroDeEntrada | string> | null
  seriesFEResult?: SerieAtribuida | null
}

/* ────────────────────────────────────────────────────────────────────────────
 * listarSeries
 * ──────────────────────────────────────────────────────────────────────────── */

export interface PedidoListarSeries extends EnvelopeAssinado {
  /** Obrigatório, ao contrário dos outros filtros. */
  establishmentNumber: string
  seriesCode?: string | null
  seriesYear?: number | null
  documentType?: TipoDocumento | null
  seriesStatus?: EstadoSerie | null
}

export interface SerieInfo {
  seriesCode?: string | null
  seriesYear?: number | null
  documentType?: TipoDocumento | null
  seriesStatus?: EstadoSerie | null
  /** `YYYY-MM-DD`. Obrigatório. */
  seriesCreationDate: string
  /** Primeiro documento do intervalo aprovado. Obrigatório. */
  firstDocumentApproved: string
  /** Último documento do intervalo aprovado. Obrigatório. */
  lastDocumentApproved: string
  /** Só existe depois de a série ter sido usada. */
  firstDocumentCreated?: string | null
  lastDocumentCreated?: string | null
  invoicingMethod: MetodoFacturacao
  seriesContingencyIndicator: RegimeDeSerie
}

export interface RespostaListarSeries {
  resultCode?: number | null
  seriesResultCount: number
  seriesInfo: SerieInfo[]
}

/* ────────────────────────────────────────────────────────────────────────────
 * validarDocumento
 * ──────────────────────────────────────────────────────────────────────────── */

/** Uma linha do documento, para efeitos de dedução de IVA pelo adquirente. */
export interface LinhaDeDeducao {
  lineNo: number
  /** `S` (dedutível) ou `N` (não dedutível). */
  deductLineVAT: 'S' | 'N'
  /** `S` (aplicar pro rata) ou `N` (afectação real). Omitido vale `S`. */
  applyProRata?: 'S' | 'N' | null
}

/**
 * ⚠️ A página deste serviço descreve os campos de dedução de DUAS maneiras
 * incompatíveis: a tabela lista `deductAllVAT` e `deductibleVATLines`, e o
 * exemplo JSON da mesma página mostra `deductibleVATPercentage` e
 * `nonDeductibleAmount` — que só voltam a aparecer no texto do erro E47.
 *
 * Os quatro estão aqui, todos opcionais, e nenhum é preenchido por omissão. Ver
 * `DIVERGENCIAS.md` #V2-12.
 */
export interface PedidoValidarDocumento extends EnvelopeAssinado {
  /** NIF do ADQUIRENTE — o único serviço em que não é o do emissor. */
  documentNo: string
  action: AccaoAdquirente
  /** `AD` (tudo dedutível), `ND` (nada), `LD` (linha a linha). */
  deductAllVAT?: 'AD' | 'ND' | 'LD' | null
  deductibleVATLines?: LinhaDeDeducao[] | null
  /** Só no exemplo da documentação. Exclusivo com `nonDeductibleAmount` (E47). */
  deductibleVATPercentage?: string | null
  nonDeductibleAmount?: string | null
}

export interface RespostaValidarDocumento {
  actionResultCode: ResultadoAccao
  /** O estado do documento no repositório da AGT depois da acção. */
  documentStatusCode?: EstadoNoRepositorio | null
  /** Obrigatório quando `actionResultCode` é `C_NOK` ou `R_NOK`. */
  errorList?: ErroDeResposta[] | null
}
