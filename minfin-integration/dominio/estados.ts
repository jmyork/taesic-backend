/**
 * Todos os conjuntos fechados de valores da API v2 que não são impostos nem
 * tipos de documento.
 *
 * Cada um está aqui em vez de espalhado por literais nos validadores porque são
 * exactamente os valores que produzem `E03 - Valor não esperado do parâmetro`
 * quando saem errados, e essa é uma rejeição que não queremos descobrir do outro
 * lado da rede.
 *
 * Fonte: documentação do Portal do Parceiro da AGT, versão 2.
 */

/**
 * `documentStatus` na ENTRADA de `registarFactura`.
 *
 * ⚠️ **Dois valores, não quatro.** O PDF v1.5 tinha `N`/`S`/`A`/`R` (normal,
 * autofacturação, anulado, resumo). A v2 tem `N` e `C`, e a anulação passou a
 * ser um SERVIÇO próprio (`anularFactura`), não um estado que se declara.
 *
 * `C` (correcção) anda de mãos dadas com `rejectedDocumentNo`: é o
 * reenvio de um documento que a AGT tinha rejeitado antes.
 * Ver `DIVERGENCIAS.md` #V2-02.
 */
export const ESTADOS_DOCUMENTO = {
  N: 'Normal',
  C: 'Correcção de documento anteriormente rejeitado',
} as const
export type EstadoDocumento = keyof typeof ESTADOS_DOCUMENTO

/**
 * `documentStatus` na SAÍDA de `obterEstado` (`documentStatusList`).
 *
 * ⚠️ Mesmo NOME de campo, conjunto de valores completamente diferente do de
 * entrada acima — e é por isso que são dois tipos distintos. Tratar os dois como
 * o mesmo é o erro fácil de cometer aqui.
 */
export const VEREDICTOS_DOCUMENTO = {
  V: 'Documento válido',
  I: 'Documento inválido',
} as const
export type VeredictoDocumento = keyof typeof VEREDICTOS_DOCUMENTO

/**
 * `resultCode` de `obterEstado`.
 *
 * A leitura importante não é o número — é se se pode desistir de perguntar.
 * 0, 1, 2 e 9 são finais; 7 e 8 pedem nova chamada mais tarde.
 */
export const RESULTADOS_PROCESSAMENTO = {
  0: 'Processamento concluído, sem documentos inválidos',
  1: 'Processamento concluído, com documentos válidos e inválidos',
  2: 'Processamento concluído, sem documentos válidos',
  7: 'Solicitação não respondida por ser prematura ou repetitiva',
  8: 'Processamento ainda em curso',
  9: 'Processamento cancelado',
} as const
export type ResultadoProcessamento = keyof typeof RESULTADOS_PROCESSAMENTO

/** Códigos após os quais não vale a pena voltar a chamar `obterEstado`. */
export const RESULTADOS_FINAIS = [0, 1, 2, 9] as const

export function resultadoEFinal(codigo: number): boolean {
  return (RESULTADOS_FINAIS as readonly number[]).includes(codigo)
}

/**
 * `documentStatusList` só é esperada quando o processamento terminou. Serve para
 * distinguir "a AGT ainda não respondeu" de "a AGT respondeu e faltou-lhe a
 * lista", que é um erro do lado deles.
 */
export function exigeListaDeDocumentos(codigo: number): boolean {
  return ![7, 8, 9].includes(codigo)
}

/** `seriesStatus` (`solicitarSerie` / `listarSeries`). */
export const ESTADOS_SERIE = {
  A: 'Série aberta',
  U: 'Série em utilização',
  F: 'Série fechada',
} as const
export type EstadoSerie = keyof typeof ESTADOS_SERIE

/**
 * `seriesContingencyIndicator` — obrigatório em `solicitarSerie`.
 *
 * Conceito novo na v2: uma série pode nascer para o regime normal ou para o
 * regime de contingência (o que se usa quando não há comunicação com a AGT no
 * momento da emissão).
 */
export const REGIMES_DE_SERIE = {
  N: 'Regime normal',
  C: 'Regime de contingência',
} as const
export type RegimeDeSerie = keyof typeof REGIMES_DE_SERIE

/** `invoicingMethod` (`listarSeries`). */
export const METODOS_FACTURACAO = {
  FEPC: 'Facturação electrónica com emissão no Portal do Contribuinte',
  FESF: 'Facturação electrónica com emissão via Software de Facturação',
  SF: 'Facturação não electrónica com emissão via Software de Facturação',
} as const
export type MetodoFacturacao = keyof typeof METODOS_FACTURACAO

/** `action` de `validarDocumento`. */
export const ACCOES_ADQUIRENTE = {
  C: 'Confirmação do documento',
  R: 'Rejeição do documento',
} as const
export type AccaoAdquirente = keyof typeof ACCOES_ADQUIRENTE

/** `actionResultCode` de `validarDocumento`. */
export const RESULTADOS_ACCAO = {
  C_OK: 'Confirmação do documento com sucesso',
  R_OK: 'Rejeição do documento com sucesso',
  C_NOK: 'Confirmação do documento não possível',
  R_NOK: 'Rejeição do documento não possível',
} as const
export type ResultadoAccao = keyof typeof RESULTADOS_ACCAO

/** `errorList` é obrigatório quando a acção falhou. */
export function accaoFalhou(codigo: string): boolean {
  return codigo === 'C_NOK' || codigo === 'R_NOK'
}

/**
 * `documentStatusCode` — devolvido por `validarDocumento`.
 *
 * Conceito novo na v2: o estado do documento no repositório da AGT, que é uma
 * terceira coisa distinta do `documentStatus` de entrada e do veredicto `V`/`I`.
 */
export const ESTADOS_NO_REPOSITORIO = {
  S_A: 'Anulado',
  S_C: 'Confirmado pelo adquirente',
  S_I: 'Inválido',
  S_RG: 'Registado',
  S_RJ: 'Rejeitado pelo adquirente',
  S_V: 'Válido',
} as const
export type EstadoNoRepositorio = keyof typeof ESTADOS_NO_REPOSITORIO

/**
 * `customerAcceptance` — devolvido por `listarFacturas` e `consultarFactura`.
 *
 * Diz o que o ADQUIRENTE fez com o documento. `N` é "por decidir", não "não
 * aceite" — confundir os dois faria um documento acabado de emitir parecer
 * rejeitado.
 */
export const ACEITACAO_DO_ADQUIRENTE = {
  V: 'Confirmado pelo adquirente',
  N: 'Pendente de decisão do adquirente',
  R: 'Rejeitado pelo adquirente',
} as const
export type AceitacaoDoAdquirente = keyof typeof ACEITACAO_DO_ADQUIRENTE

/**
 * O adquirente recusou o documento? Só `R`.
 *
 * ── Porque é que isto é uma função e não uma comparação escrita à mão ─────────
 *
 * Porque a comparação que se escreve à mão é `!== 'V'`, e essa está errada. `N`
 * não é recusa: é o estado em que TODOS os documentos nascem, antes de o
 * adquirente sequer os ter visto. Um ecrã construído sobre `!== 'V'` mostraria
 * toda a facturação do dia como rejeitada pelos clientes — e o instinto de quem
 * a visse seria reemitir documentos que estão perfeitamente bem.
 *
 * A letra ajuda a errar: `N` lê-se «não». Não é «não aceite», é «nada ainda».
 */
export function adquirenteRecusou(codigo: string | null | undefined): boolean {
  return codigo === 'R'
}

/** O documento ainda espera decisão do adquirente. É onde ele começa. */
export function aguardaAdquirente(codigo: string | null | undefined): boolean {
  return codigo === 'N'
}

/**
 * `validationStatus` — devolvido por `consultarFactura`.
 *
 * `P` ("válido com penalidade") é um estado que não existe em mais lado nenhum
 * da API: o documento foi aceite, mas fora de prazo ou com alguma irregularidade
 * que gera penalização. Não é um erro, e não deve ser tratado como tal.
 */
export const ESTADOS_DE_VALIDACAO = {
  V: 'Válido',
  P: 'Válido com penalidade',
} as const
export type EstadoDeValidacao = keyof typeof ESTADOS_DE_VALIDACAO

/**
 * O documento é válido? **`V` e `P`, os dois.**
 *
 * ── A armadilha, escrita por extenso ─────────────────────────────────────────
 *
 * Este conjunto tem dois valores e ambos significam válido. Não há aqui nenhum
 * código para "inválido" — um documento que a AGT recuse não aparece com um
 * `validationStatus` mau, aparece com o veredicto `I` de `obterEstado`, que é
 * outro campo.
 *
 * Logo, a comparação natural — `validationStatus === 'V'` — trata metade dos
 * documentos válidos como se não o fossem. E a consequência não é cosmética:
 * quem visse um documento marcado como inválido tentaria corrigi-lo e reemiti-lo,
 * o que na v2 significa mandar um `documentStatus: 'C'` com `rejectedDocumentNo`
 * preenchido — declarar à AGT que ela rejeitou um documento que ela aceitou.
 *
 * A penalidade é uma questão de prazo, não de conteúdo: comunicar fora de tempo
 * gera coima e não invalida o documento. É informação para quem paga, não estado
 * de erro para quem factura.
 */
export function validacaoEValida(codigo: string | null | undefined): boolean {
  return codigo === 'V' || codigo === 'P'
}

/** O documento é válido MAS gerou penalização — informação para quem paga. */
export function validacaoTemPenalidade(codigo: string | null | undefined): boolean {
  return codigo === 'P'
}

/** `tipoListagem` de `listarFacturas`. */
export const TIPOS_DE_LISTAGEM = {
  EMITIDAS: 'Documentos emitidos pelo contribuinte',
  RECEBIDAS: 'Documentos emitidos em nome do contribuinte por terceiros',
} as const
export type TipoDeListagem = keyof typeof TIPOS_DE_LISTAGEM

/**
 * `resultCode` de `solicitarSerie` — 1 = sucesso, 0 = insucesso.
 *
 * Sim, é o oposto da convenção de `obterEstado`, onde 0 é o melhor caso. Está
 * assim na documentação; `DIVERGENCIAS.md` #RN-04 regista-o para que ninguém o
 * "corrija" mais tarde por parecer um engano.
 */
export const SERIE_SUCESSO = 1
export const SERIE_INSUCESSO = 0
