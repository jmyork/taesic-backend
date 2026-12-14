/**
 * As três assinaturas da API v2.
 *
 * ── O que a v2 esclarece, e que o PDF v1.5 não dizia ──────────────────────────
 *
 * A página "Estrutura das Assinaturas Digitais" do Portal do Parceiro responde
 * às perguntas que ficaram em aberto na primeira leitura:
 *
 *   - **algoritmo**: RS256 (RSA + SHA-256), chave RSA de 2048 bits no mínimo,
 *     4096 recomendado;
 *   - **formato**: JWS Compact Serialization — `header.payload.signature`, cada
 *     parte em base64url sem padding;
 *   - **cabeçalho**: `{"alg":"RS256","typ":"JWT"}`;
 *   - **payload**: um OBJECTO JSON canónico (sem espaços, sem quebras de linha,
 *     aspas duplas, números não formatados), assinado inteiro — "não os campos
 *     concatenados".
 *
 * É exactamente o que `JwsCompactoRs256` produz. `JSON.stringify` sobre um
 * objecto literal dá JSON canónico e preserva a ordem de inserção das chaves,
 * que é o que os construtores de payload abaixo controlam.
 *
 * ── O que continua por esclarecer: os 256 caracteres ──────────────────────────
 *
 * A v2 herdou a contradição do PDF, e agora de forma inconsistente: declara
 * `jwsDocumentSignature` com `minlength: 256, maxlength: 256` na tabela de
 * `registarFactura`, e `jwsSoftwareSignature` com o mesmo par na de
 * `solicitarSerie` — mas descreve os dois como "Variable Base64URL" nas tabelas
 * dos restantes serviços.
 *
 * Nenhuma assinatura RS256 cabe em 256 caracteres: com uma chave de 2048 bits, a
 * assinatura crua já são 342 caracteres em base64url, e um JWS compacto leva
 * ainda o cabeçalho e o payload à frente. Verificamos o comprimento e AVISAMOS;
 * nunca truncamos. Truncar produz um campo com o tamanho certo e
 * criptograficamente inútil, que a AGT recusa com E08 sem dizer porquê. Ver
 * `DIVERGENCIAS.md` #V2-13.
 */

import { createHash, createSign } from 'node:crypto'
import type {
  Documento,
  PedidoConsultarFactura,
  PedidoListarFacturas,
  PedidoListarSeries,
  PedidoObterEstado,
  PedidoSolicitarSerie,
  PedidoValidarDocumento,
  SoftwareInfoDetalhe,
} from '../contratos/contratos.js'

/** Comprimento que algumas tabelas declaram para os campos de assinatura. */
export const COMPRIMENTO_DECLARADO = 256

export interface EstrategiaDeAssinatura {
  readonly nome: string
  assinar(payload: Record<string, unknown>, chavePrivadaPem: string): string
}

function base64url(dados: Buffer | string): string {
  return Buffer.from(dados)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

/**
 * JWS compacto RS256, tal como a documentação o descreve.
 *
 * A ordem das chaves do payload é a ordem por que foram inseridas no objecto —
 * `JSON.stringify` preserva-a para chaves não numéricas. Os construtores abaixo
 * inserem-nas pela ordem EXACTA da documentação, e isso não é cosmético: quem
 * verifica do outro lado reconstrói a mesma cadeia, e uma ordem diferente dá uma
 * assinatura diferente sobre os mesmos dados.
 */
export class JwsCompactoRs256 implements EstrategiaDeAssinatura {
  readonly nome = 'JWS compacto RS256'

  assinar(payload: Record<string, unknown>, chavePrivadaPem: string): string {
    if (!chavePrivadaPem) {
      throw new Error(
        'Assinatura pedida sem chave privada. Ver MINFIN_CHAVE_PRODUTOR / MINFIN_CHAVE_EMISSOR em minfin-integration/README.md.'
      )
    }

    const cabecalho = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
    const corpo = base64url(JSON.stringify(payload))
    const assinatura = createSign('RSA-SHA256')
      .update(`${cabecalho}.${corpo}`)
      .sign(chavePrivadaPem)

    return `${cabecalho}.${corpo}.${base64url(assinatura)}`
  }
}

/**
 * Estratégia determinística SEM criptografia assimétrica, para o simulador e
 * para os testes.
 *
 * Produz exactamente 256 caracteres — o comprimento que algumas tabelas
 * declaram — para que os testes de comprimento exercitem o caminho "cabe" além
 * do caminho "não cabe". Não protege nada e não deve sair de um ambiente de
 * teste; `assinar()` recusa-se a correr com `NODE_ENV=production`.
 */
export class AssinaturaSimulada implements EstrategiaDeAssinatura {
  readonly nome = 'simulada (SHA-256 expandido, sem valor criptográfico)'

  assinar(payload: Record<string, unknown>, _chavePrivadaPem: string): string {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('AssinaturaSimulada não pode ser usada em produção.')
    }

    let acumulado = ''
    let semente = JSON.stringify(payload)

    // Quatro digests de 64 hex = 256 caracteres exactos.
    while (acumulado.length < COMPRIMENTO_DECLARADO) {
      semente = createHash('sha256').update(semente).digest('hex')
      acumulado += semente
    }

    return acumulado.slice(0, COMPRIMENTO_DECLARADO)
  }
}

export interface DiagnosticoDeComprimento {
  comprimento: number
  cabeNoDeclarado: boolean
  aviso: string | null
}

/**
 * Verifica o comprimento contra o que a documentação declara — e devolve um
 * aviso, não uma excepção. Uma assinatura demasiado longa é um problema de
 * interoperabilidade por resolver com a AGT, não um erro de programação nosso, e
 * bloquear a emissão de facturas por causa dele seria pior do que enviá-la.
 */
export function verificarComprimento(assinatura: string): DiagnosticoDeComprimento {
  const comprimento = assinatura.length

  if (comprimento === COMPRIMENTO_DECLARADO) {
    return { comprimento, cabeNoDeclarado: true, aviso: null }
  }

  return {
    comprimento,
    cabeNoDeclarado: false,
    aviso:
      `Assinatura com ${comprimento} caracteres; algumas tabelas da documentação declaram "minlength" e "maxlength" ambos ${COMPRIMENTO_DECLARADO}, ` +
      'e outras descrevem o mesmo campo como "Variable Base64URL". Nenhuma assinatura RS256 cabe em 256 caracteres ' +
      '(DIVERGENCIAS.md #V2-13), a confirmar com a AGT. A assinatura NÃO foi truncada.',
  }
}

/* ────────────────────────────────────────────────────────────────────────────
 * Construtores de payload — a ordem das chaves é a da documentação
 * ──────────────────────────────────────────────────────────────────────────── */

/**
 * `jwsSoftwareSignature`, com a chave privada do PRODUTOR.
 *
 * Três campos, e só três: `productId`, `productVersion`,
 * `softwareValidationNumber`. Os exemplos de código da própria AGE (Node,
 * Python, Java, C#, Go) assinam exactamente este objecto.
 *
 * ⚠️ `signatureVersion` **não entra**, apesar de fazer parte do
 * `softwareInfoDetail` enviado. Acrescentá-lo mudaria a assinatura e ela deixava
 * de verificar do outro lado.
 */
export function payloadSoftware(detalhes: SoftwareInfoDetalhe): Record<string, unknown> {
  return {
    productId: detalhes.productId,
    productVersion: detalhes.productVersion,
    softwareValidationNumber: detalhes.softwareValidationNumber,
  }
}

/**
 * `jwsDocumentSignature`, com a chave privada do EMISSOR.
 *
 * Os oito campos, pela ordem que a página das assinaturas lista:
 * documentNo, taxRegistrationNumber, documentType, documentDate, customerTaxID,
 * customerCountry, companyName, documentTotals.
 *
 * `taxRegistrationNumber` não é campo do documento — é o NIF do emissor, que
 * está no envelope. Por isso entra como argumento.
 *
 * `documentTotals` entra como OBJECTO (`taxPayable`, `netTotal`, `grossTotal`),
 * não achatado: a documentação descreve-o assim.
 */
export function payloadDocumento(
  documento: Omit<Documento, 'jwsDocumentSignature'>,
  taxRegistrationNumber: string
): Record<string, unknown> {
  return {
    documentNo: documento.documentNo,
    taxRegistrationNumber,
    documentType: documento.documentType,
    documentDate: documento.documentDate,
    customerTaxID: documento.customerTaxID,
    customerCountry: documento.customerCountry,
    companyName: documento.companyName,
    documentTotals: {
      taxPayable: documento.documentTotals.taxPayable,
      netTotal: documento.documentTotals.netTotal,
      grossTotal: documento.documentTotals.grossTotal,
    },
  }
}

/**
 * De onde vem a definição de cada payload de chamada.
 *
 * `documentado` — a tabela do serviço diz que campos assinar.
 * `inferido`    — não diz, e a escolha aqui segue o padrão dos que dizem
 *                 ("NIF + os parâmetros que distinguem o pedido").
 *
 * Está explícito no código porque a diferença decide quem tem culpa quando vier
 * um E40: num payload documentado o erro é nosso, num inferido é uma pergunta
 * para a AGT.
 */
export type OrigemDoPayload = 'documentado' | 'inferido'

/** `jwsSignature` de `obterEstado`: taxRegistrationNumber, requestID. */
export function payloadObterEstado(
  p: Pick<PedidoObterEstado, 'taxRegistrationNumber' | 'requestID'>
) {
  return { taxRegistrationNumber: p.taxRegistrationNumber, requestID: p.requestID }
}
payloadObterEstado.origem = 'documentado' as OrigemDoPayload

/**
 * `jwsSignature` de `listarFacturas`.
 *
 * A tabela diz que assina "taxRegistrationNumber, queryStartDate, queryEndDate,
 * **requestedPage**" — e o campo do pedido chama-se `page`, não `requestedPage`.
 * Usamos o nome que a tabela da ASSINATURA manda, com o valor do campo `page`:
 * é a assinatura que tem de ser reconstruível do outro lado, e é essa tabela que
 * descreve como. Ver `DIVERGENCIAS.md` #V2-14.
 */
export function payloadListarFacturas(
  p: Pick<PedidoListarFacturas, 'taxRegistrationNumber' | 'queryStartDate' | 'queryEndDate'> & {
    page?: number | null
  }
) {
  return {
    taxRegistrationNumber: p.taxRegistrationNumber,
    queryStartDate: p.queryStartDate,
    queryEndDate: p.queryEndDate,
    requestedPage: p.page ?? 0,
  }
}
payloadListarFacturas.origem = 'documentado' as OrigemDoPayload

/** `jwsSignature` de `consultarFactura`: taxRegistrationNumber, documentNo. */
export function payloadConsultarFactura(
  p: Pick<PedidoConsultarFactura, 'taxRegistrationNumber' | 'documentNo'>
) {
  return { taxRegistrationNumber: p.taxRegistrationNumber, documentNo: p.documentNo }
}
payloadConsultarFactura.origem = 'documentado' as OrigemDoPayload

/** `jwsSignature` de `validarDocumento`: taxRegistrationNumber, documentNo. */
export function payloadValidarDocumento(
  p: Pick<PedidoValidarDocumento, 'taxRegistrationNumber' | 'documentNo'>
) {
  return { taxRegistrationNumber: p.taxRegistrationNumber, documentNo: p.documentNo }
}
payloadValidarDocumento.origem = 'documentado' as OrigemDoPayload

/**
 * `jwsSignature` de `solicitarSerie`. **Inferido.**
 *
 * A página do serviço declara o campo obrigatório e diz apenas que é a
 * "assinatura da solicitação com a chave privada do emissor via RS256" — não
 * lista os campos. O que a v1.5 mandava assinar (`seriesCode`,
 * `firstDocumentNumber`) já nem existe no pedido da v2.
 *
 * A escolha segue o padrão dos serviços que documentam: o NIF mais os
 * parâmetros que distinguem o pedido.
 */
export function payloadSolicitarSerie(
  p: Pick<
    PedidoSolicitarSerie,
    | 'taxRegistrationNumber'
    | 'seriesYear'
    | 'documentType'
    | 'establishmentNumber'
    | 'seriesContingencyIndicator'
  >
) {
  return {
    taxRegistrationNumber: p.taxRegistrationNumber,
    seriesYear: p.seriesYear,
    documentType: p.documentType,
    establishmentNumber: p.establishmentNumber,
    seriesContingencyIndicator: p.seriesContingencyIndicator,
  }
}
payloadSolicitarSerie.origem = 'inferido' as OrigemDoPayload

/**
 * `jwsSignature` de `listarSeries`. **Inferido.**
 *
 * Mesma situação: campo obrigatório, campos assinados não documentados. Assina-se
 * o NIF e o estabelecimento — os dois únicos parâmetros obrigatórios do pedido.
 */
export function payloadListarSeries(
  p: Pick<PedidoListarSeries, 'taxRegistrationNumber' | 'establishmentNumber'>
) {
  return {
    taxRegistrationNumber: p.taxRegistrationNumber,
    establishmentNumber: p.establishmentNumber,
  }
}
payloadListarSeries.origem = 'inferido' as OrigemDoPayload
