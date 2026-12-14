/**
 * Tipos de documento de facturação electrónica (campo `documentType`).
 *
 * Fonte: **documentação oficial do Portal do Parceiro da AGT, versão 2**
 * (`portaldoparceiro.minfin.gov.ao/doc-agt/doc-agt/2/`), serviço
 * `registarFactura`.
 *
 * ⚠️ Esta lista tem **18** códigos. O PDF "Blueprint v1.5" tinha 17 — falta-lhe
 * o `GF`. Onde os dois divergirem, manda a documentação do portal: é a v2, é a
 * que descreve os endpoints que existem, e é a que a AGT mantém.
 */
export const TIPOS_DOCUMENTO = {
  FA: 'Factura de Adiantamento',
  FT: 'Factura',
  FR: 'Factura/Recibo',
  FG: 'Factura Global',
  GF: 'Guia de Fornecimento',
  AC: 'Aviso de Cobrança',
  AR: 'Aviso de Cobrança/Recibo',
  TV: 'Talão de Venda',
  RC: 'Recibo Emitido',
  RG: 'Outros Recibos Emitidos',
  RE: 'Estorno ou Recibo de Estorno',
  ND: 'Nota de Débito',
  NC: 'Nota de Crédito',
  AF: 'Factura/Recibo de Autofacturação',
  RP: 'Prémio ou Recibo de Prémio',
  RA: 'Resseguro Aceite',
  CS: 'Imputação a Co-seguradoras',
  LD: 'Imputação a Co-seguradora Líder',
} as const

export type TipoDocumento = keyof typeof TIPOS_DOCUMENTO

export const TIPOS_DOCUMENTO_VALIDOS = Object.keys(TIPOS_DOCUMENTO) as TipoDocumento[]

export function eTipoDocumento(valor: unknown): valor is TipoDocumento {
  return typeof valor === 'string' && valor in TIPOS_DOCUMENTO
}

/**
 * Os tipos que levam `paymentReceipt`.
 *
 * ⚠️ **`AR` e `RG` — não `RC`.** A v2 é explícita: `paymentReceipt` é
 * "Required for documentType AR or RG". O PDF v1.5 dizia AR, RC e RG.
 *
 * A diferença não é cosmética: com a lista do PDF, um `RC` (Recibo Emitido)
 * saía sem linhas e com recibo, e a v2 recusa-o com E27. Ver `DIVERGENCIAS.md`
 * #V2-05.
 */
export const TIPOS_COM_RECIBO = ['AR', 'RG'] as const satisfies readonly TipoDocumento[]

export function exigeRecibo(tipo: TipoDocumento): boolean {
  return (TIPOS_COM_RECIBO as readonly string[]).includes(tipo)
}

/**
 * Os tipos em que `line.operationDate` passa a ser obrigatório.
 *
 * "Mandatory for documentType GF, FG" (tabela do `line` object). São os dois
 * documentos que cobrem um PERÍODO em vez de um momento — a guia de
 * fornecimento e a factura global —, e por isso cada linha tem de dizer quando
 * é que a operação dela aconteceu.
 */
export const TIPOS_COM_DATA_POR_LINHA = ['GF', 'FG'] as const satisfies readonly TipoDocumento[]

export function exigeDataDeOperacao(tipo: TipoDocumento): boolean {
  return (TIPOS_COM_DATA_POR_LINHA as readonly string[]).includes(tipo)
}

/**
 * Nota de crédito. Único tipo em que a soma dos créditos das linhas tem de ser
 * INFERIOR à dos débitos (E16); em todos os outros tem de ser superior (E17).
 *
 * É também o único em que `line.referenceInfo` é obrigatório ("Required for
 * documentType NC").
 */
export function eNotaDeCredito(tipo: TipoDocumento): boolean {
  return tipo === 'NC'
}
