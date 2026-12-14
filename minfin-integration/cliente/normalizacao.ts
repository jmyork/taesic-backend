/**
 * Leitura tolerante das respostas.
 *
 * ── Porque é que isto existe ──────────────────────────────────────────────────
 *
 * Porque a documentação descreve várias respostas de mais do que uma maneira, e
 * nós não sabemos qual delas o servidor devolve. Exemplos, todos verificados no
 * portal v2:
 *
 *   listarSeries      tabela  → `seriesInfo`
 *                     exemplo → `seriresInfo`  (com o `r` a mais)
 *
 *   consultarFactura  tabela de resposta → `documents`, `validationStatus`
 *                     exemplo da mesma página → `document`, `documentStatus`
 *
 *   obterEstado       v2 → campos à raiz
 *                     v1.5 → tudo dentro de `statusResult`
 *
 * Escolher uma e falhar contra a outra dá o mesmo sintoma nos dois casos — um
 * campo `undefined` a meio de um fluxo que já gravou coisas — e obriga a um
 * deploy para descobrir qual era. Ler as duas custa vinte linhas e resolve o
 * problema antes de ele acontecer.
 *
 * Nada aqui inventa dados: o que não vier fica `null` e é o chamador que decide.
 */

import type {
  ErroDeEntrada,
  ErroDeResposta,
  EntradaDaListagem,
  RespostaConsultarFactura,
  RespostaListarFacturas,
  RespostaListarSeries,
  RespostaObterEstado,
  RespostaSolicitarSerie,
  RespostaValidarDocumento,
  SerieInfo,
} from '../contratos/contratos.js'

type Obj = Record<string, any>

function obj(valor: unknown): Obj | null {
  return valor !== null && typeof valor === 'object' && !Array.isArray(valor)
    ? (valor as Obj)
    : null
}

/** O primeiro dos nomes dados que exista no objecto. */
function primeiro(fonte: Obj | null, ...nomes: string[]): any {
  if (!fonte) return undefined
  for (const nome of nomes) {
    if (fonte[nome] !== undefined && fonte[nome] !== null) return fonte[nome]
  }
  return undefined
}

/**
 * Um array que pode vir liso (`[{...}]`) ou com cada item embrulhado numa chave.
 *
 * Um OBJECTO solto conta como uma lista de um: as tabelas de saída dos serviços
 * de consulta dizem "Object errorEntry" no singular para os 400/422/429,
 * enquanto `registarFactura` diz "array errorList". O mesmo conceito, uma vez em
 * array e outra em objecto — e sem isto os erros de chamada (E93–E98) eram lidos
 * como lista vazia e reportados como "erro sem detalhe".
 */
function desembrulhar(valor: unknown, ...chaves: string[]): Obj[] {
  const lista = Array.isArray(valor) ? valor : obj(valor) ? [valor] : []

  return lista
    .map((item) => {
      const o = obj(item)
      if (!o) return null
      for (const chave of chaves) {
        const dentro = obj(o[chave])
        if (dentro) return dentro
      }
      return o
    })
    .filter((item): item is Obj => item !== null)
}

/**
 * Descarta o que não tem código de erro.
 *
 * Existe por causa da tolerância acima: quando nem `errorList` nem `errorEntry`
 * estão presentes, quem chama passa o CORPO INTEIRO na esperança de que os
 * campos estejam à raiz. Sem este filtro, um corpo que não é um erro produzia um
 * "erro" com código vazio e descrição vazia — pior do que dizer que a resposta
 * não trazia detalhe, porque parece informação.
 */
function comCodigo<T extends { errorCode: string }>(erros: T[]): T[] {
  return erros.filter((e) => e.errorCode.trim() !== '')
}

export function lerErros(valor: unknown): ErroDeResposta[] {
  return comCodigo(
    desembrulhar(valor, 'errorEntry', 'error').map((e) => ({
      errorCode: String(primeiro(e, 'errorCode', 'idError', 'code') ?? ''),
      errorDescription: String(
        primeiro(e, 'errorDescription', 'descriptionError', 'description') ?? ''
      ),
    }))
  )
}

/**
 * `errorList` de `registarFactura`, que tem um `documentNo` a mais e usa
 * `idError`/`descriptionError` em vez de `errorCode`/`errorDescription`.
 *
 * ⚠️ Na v2 este array vem SEMPRE, vazio quando corre bem — ao contrário da v1.5,
 * onde só aparecia no 400. Uma lista vazia não é um erro.
 */
export function lerErrosDeEntrada(
  valor: unknown
): Array<ErroDeResposta & { documentNo: string | null }> {
  return comCodigo(
    desembrulhar(valor, 'errorEntry', 'error').map((e) => {
      const documentNo = primeiro(e, 'documentNo')

      return {
        errorCode: String(primeiro(e, 'idError', 'errorCode', 'code') ?? ''),
        errorDescription: String(
          primeiro(e, 'descriptionError', 'errorDescription', 'description') ?? ''
        ),
        documentNo: documentNo === undefined ? null : String(documentNo),
      }
    })
  )
}

/** `requestID` de `registarFactura`. */
export function lerRequestId(corpo: unknown): string | null {
  if (typeof corpo === 'string' && corpo.trim() !== '') return corpo.trim()

  const valor = primeiro(obj(corpo), 'requestID', 'requestId', 'idRequest')
  return valor === undefined ? null : String(valor)
}

/**
 * Resposta de `obterEstado`.
 *
 * A v2 devolve os campos à raiz; a v1.5 embrulhava-os num `statusResult`. Aceita
 * as duas: `alvo` é o `statusResult` quando ele existe, e a raiz quando não.
 */
export function lerEstadoDaSubmissao(corpo: unknown): RespostaObterEstado | null {
  const raiz = obj(corpo)
  const alvo = obj(primeiro(raiz, 'statusResult')) ?? raiz

  if (!alvo || primeiro(alvo, 'resultCode') === undefined) return null

  const lista = primeiro(alvo, 'documentStatusList', 'documentStatus', 'documents')

  return {
    requestID: String(primeiro(alvo, 'requestID', 'requestId') ?? ''),
    resultCode: Number(primeiro(alvo, 'resultCode')) as RespostaObterEstado['resultCode'],
    taxRegistrationNumber: primeiro(alvo, 'taxRegistrationNumber') ?? null,
    successRequestID: primeiro(alvo, 'successRequestID', 'successRequestId') ?? null,
    requestErrorList: alvo.requestErrorList === undefined ? null : lerErros(alvo.requestErrorList),
    documentStatusList:
      lista === undefined
        ? null
        : desembrulhar(lista, 'documentStatus', 'documentStatusEntry').map((d) => ({
            documentNo: String(primeiro(d, 'documentNo') ?? ''),
            documentStatus: String(primeiro(d, 'documentStatus') ?? '') as 'V' | 'I',
            errorList: d.errorList === undefined ? null : lerErros(d.errorList),
          })),
  }
}

/**
 * Resposta de `listarFacturas`.
 *
 * Cada entrada tem os dados do documento dentro de `documentInfo` e a decisão do
 * adquirente ao lado, em `customerAcceptance`. Se `documentInfo` não vier, o
 * próprio item é tratado como sendo o documento — é a forma que a v1.5 usava.
 */
export function lerListaDeFacturas(corpo: unknown): RespostaListarFacturas | null {
  const raiz = obj(corpo)
  const alvo = obj(primeiro(raiz, 'documentListResult', 'statusFEListResult')) ?? raiz

  if (!alvo) return null

  const bruta = primeiro(alvo, 'documentResultList', 'resultEntryList', 'documents')
  if (bruta === undefined) return null

  const itens: EntradaDaListagem[] = desembrulhar(
    bruta,
    'documentEntryResult',
    'documentResult'
  ).map((entrada) => {
    const info = obj(primeiro(entrada, 'documentInfo')) ?? entrada

    return {
      documentInfo: info as EntradaDaListagem['documentInfo'],
      referenceList: primeiro(entrada, 'referenceList') ?? null,
      paymentList: primeiro(entrada, 'paymentList') ?? null,
      customerAcceptance: (primeiro(entrada, 'customerAcceptance') ??
        null) as EntradaDaListagem['customerAcceptance'],
    }
  })

  const contagem = primeiro(alvo, 'documentResultCount', 'resultCount')

  return {
    // Se a contagem não vier, a que vale é o comprimento do array — nunca o
    // contrário. Uma contagem declarada que não bate com os itens recebidos é um
    // sinal de resposta paginada ou truncada, e quem chama tem de o poder ver:
    // por isso preserva-se o valor declarado em vez de o substituir.
    documentResultCount: contagem === undefined ? itens.length : Number(contagem),
    documentResultList: itens,
  }
}

/**
 * Resposta de `consultarFactura`.
 *
 * A tabela diz `documents` (array) e `validationStatus`; o exemplo da mesma
 * página mostra `document` (singular) e `documentStatus`. Aceita ambos.
 */
export function lerFacturaConsultada(corpo: unknown): RespostaConsultarFactura | null {
  const raiz = obj(corpo)
  const alvo = obj(primeiro(raiz, 'statusFEResult', 'statusResult')) ?? raiz

  if (!alvo) return null

  const bruta = primeiro(alvo, 'documents', 'document')
  if (bruta === undefined) return null

  const lista = Array.isArray(bruta) ? bruta : [bruta]

  return {
    documentNo: String(primeiro(alvo, 'documentNo', 'invoiceNo') ?? ''),
    validationStatus: primeiro(alvo, 'validationStatus', 'documentStatus') ?? null,
    customerAcceptance: primeiro(alvo, 'customerAcceptance') ?? null,
    documents: desembrulhar(lista, 'document') as RespostaConsultarFactura['documents'],
    referenceList: primeiro(alvo, 'referenceList') ?? null,
    paymentList: primeiro(alvo, 'paymentList') ?? null,
    errorList:
      alvo.errorList === undefined
        ? null
        : (lerErrosDeEntrada(alvo.errorList).map((e) => ({
            idError: e.errorCode,
            descriptionError: e.errorDescription,
            documentNo: e.documentNo,
          })) as ErroDeEntrada[]),
  }
}

/**
 * Resposta de `solicitarSerie`.
 *
 * ⚠️ `resultCode: 1` é SUCESSO e `0` é insucesso — o oposto da convenção de
 * `obterEstado`. E o código da série vem em `seriesFEResult.seriesCode`, porque
 * na v2 é a AGT que o atribui.
 */
export function lerResultadoDaSerie(corpo: unknown): RespostaSolicitarSerie | null {
  const raiz = obj(corpo)
  if (!raiz) return null

  const bruto = primeiro(raiz, 'resultCode')
  if (bruto === undefined) return null

  const atribuida = obj(primeiro(raiz, 'seriesFEResult', 'seriesResult'))

  return {
    resultCode: Number(bruto),
    errorList: raiz.errorList === undefined ? null : raiz.errorList,
    seriesFEResult: atribuida
      ? {
          seriesCode: String(primeiro(atribuida, 'seriesCode') ?? ''),
          authorizedQuantity: primeiro(atribuida, 'authorizedQuantity') ?? 0,
          firstDocumentNo: String(primeiro(atribuida, 'firstDocumentNo') ?? ''),
          lastDocumentNo: String(primeiro(atribuida, 'lastDocumentNo') ?? ''),
        }
      : null,
  }
}

/**
 * Resposta de `listarSeries`.
 *
 * `seriresInfo` é a grafia do exemplo oficial — com um `r` a mais. Está aqui
 * porque um erro de escrita na documentação pode muito bem ser o mesmo erro de
 * escrita na implementação, e descobri-lo em produção custa um deploy.
 */
export function lerListaDeSeries(corpo: unknown): RespostaListarSeries | null {
  const raiz = obj(corpo)
  const alvo = obj(primeiro(raiz, 'seriesListResult')) ?? raiz

  if (!alvo) return null

  const bruta = primeiro(alvo, 'seriesInfo', 'seriresInfo', 'seriesResultList', 'series')
  if (bruta === undefined) return null

  const itens = desembrulhar(bruta, 'seriesInfo', 'seriesEntry') as unknown as SerieInfo[]
  const contagem = primeiro(alvo, 'seriesResultCount', 'resultCount')
  const resultado = primeiro(alvo, 'resultCode')

  return {
    resultCode: resultado === undefined ? null : Number(resultado),
    seriesResultCount: contagem === undefined ? itens.length : Number(contagem),
    seriesInfo: itens,
  }
}

/** Resposta de `validarDocumento`. */
export function lerValidacaoDeDocumento(corpo: unknown): RespostaValidarDocumento | null {
  const raiz = obj(corpo)
  const alvo = obj(primeiro(raiz, 'confirmRejectResult', 'statusFEResult')) ?? raiz

  if (!alvo) return null

  const codigo = primeiro(alvo, 'actionResultCode')
  if (codigo === undefined) return null

  return {
    actionResultCode: String(codigo) as RespostaValidarDocumento['actionResultCode'],
    documentStatusCode:
      (primeiro(alvo, 'documentStatusCode') as RespostaValidarDocumento['documentStatusCode']) ??
      null,
    errorList: alvo.errorList === undefined ? null : lerErros(alvo.errorList),
  }
}
