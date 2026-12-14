/**
 * Validação LOCAL, antes de a chamada sair.
 *
 * ── Porquê validar aqui o que a AGT já valida ─────────────────────────────────
 *
 * Porque a validação da AGT em `registarFactura` é DIFERIDA: a API valida só a
 * estrutura JSON, mete o documento numa fila e devolve um `requestID`. A
 * resposta a sério só aparece mais tarde, num `obterEstado`. Um documento com um
 * total mal somado só se descobre inválido horas depois, já com o papel entregue
 * ao cliente e o número da série gasto. Tudo o que se possa verificar antes de
 * sair, verifica-se antes de sair.
 *
 * ── O que NÃO está aqui, e porquê ─────────────────────────────────────────────
 *
 * As regras que dependem do estado do sistema da AGT — se o NIF tem actividade
 * registada (E05), se o contribuinte aderiu à facturação electrónica (E28), se
 * o documento já consta no repositório (E09), se o documento de referência
 * existe (E14), se o estabelecimento está registado (E48). Nada disso é
 * verificável deste lado, e fingir que é seria pior do que não tentar.
 *
 * Cada violação leva o código de erro da AGT que lhe corresponde, para que a
 * mensagem que o utilizador vê antes do envio seja a mesma que veria depois.
 */

import type { ConfiguracaoMinfin } from '../configuracao.js'
import type {
  Documento,
  Imposto,
  Linha,
  PedidoConsultarFactura,
  PedidoListarFacturas,
  PedidoListarSeries,
  PedidoObterEstado,
  PedidoRegistarFactura,
  PedidoSolicitarSerie,
  PedidoValidarDocumento,
} from '../contratos/contratos.js'
import {
  ACCOES_ADQUIRENTE,
  ESTADOS_DOCUMENTO,
  ESTADOS_SERIE,
  REGIMES_DE_SERIE,
  TIPOS_DE_LISTAGEM,
} from '../dominio/estados.js'
import {
  CODIGO_ISENTO,
  codigoDeImpostoValido,
  regiaoDeImpostoValida,
  TIPOS_IMPOSTO,
  TIPOS_RETENCAO,
} from '../dominio/impostos.js'
import { isencaoValida } from '../dominio/isencoes.js'
import { eTipoDeOperacao } from '../dominio/operacoes.js'
import {
  eNotaDeCredito,
  eTipoDocumento,
  exigeDataDeOperacao,
  exigeRecibo,
} from '../dominio/tipos_documento.js'
import { rotuloDe } from './rotulos.js'
import {
  arredondar,
  eData,
  eInteiroDesde,
  eNumeroNaoNegativo,
  eNumeroPositivo,
  eTextoEntre,
  eTimestampIso,
  eUuid,
  formatarMontante,
  montantesIguais,
  preenchido,
  somar,
} from './formatos.js'

/** Máximo de documentos por chamada — "Max 30 documents". */
export const MAXIMO_DOCUMENTOS = 30

export interface Violacao {
  /** Código do catálogo da AGT que corresponde a esta falha. */
  idError: string
  /** Caminho do campo, ex.: `documents[0].lines[2].quantity`. */
  campo: string
  /** Frase em português, para quem emitiu o documento. */
  detalhe: string
  /** Presente quando a falha é dentro de um documento concreto. */
  documentNo?: string
}

function v(idError: string, campo: string, detalhe: string, documentNo?: string): Violacao {
  return documentNo ? { idError, campo, detalhe, documentNo } : { idError, campo, detalhe }
}

/* ────────────────────────────────────────────────────────────────────────────
 * Envelope
 * ──────────────────────────────────────────────────────────────────────────── */

interface OpcoesDoEnvelope {
  exigeJwsSignature: boolean
  /**
   * Qual identificador de submissão este serviço documenta — ou `null` para os
   * três que não documentam nenhum. Ver `contratos.ts`, aviso do topo.
   */
  identificador: 'submissionUUID' | 'submissionGUID' | null
}

function validarEnvelope(
  pedido: Record<string, any>,
  _cfg: ConfiguracaoMinfin,
  opcoes: OpcoesDoEnvelope
): Violacao[] {
  const erros: Violacao[] = []

  if (!preenchido(pedido.schemaVersion)) {
    erros.push(v('E01', 'schemaVersion', 'Falta a versão do schema do serviço.'))
  }

  if (!preenchido(pedido.taxRegistrationNumber)) {
    erros.push(v('E01', 'taxRegistrationNumber', 'Falta o número fiscal do contribuinte.'))
  } else if (!eTextoEntre(pedido.taxRegistrationNumber, 1, 15)) {
    erros.push(
      v('E02', 'taxRegistrationNumber', 'O número fiscal excede os 15 caracteres permitidos.')
    )
  }

  if (!eTimestampIso(pedido.submissionTimeStamp)) {
    erros.push(
      v(
        'E02',
        'submissionTimeStamp',
        'A data/hora de submissão tem de estar em ISO 8601 (ex.: 2025-11-04T14:30:00Z).'
      )
    )
  }

  if (opcoes.identificador !== null) {
    const valor = pedido[opcoes.identificador]

    if (!preenchido(valor)) {
      erros.push(v('E01', opcoes.identificador, 'Falta o identificador único da solicitação.'))
    } else if (!eUuid(valor)) {
      erros.push(
        v(
          'E02',
          opcoes.identificador,
          'O identificador da solicitação tem de estar no formato UUID.'
        )
      )
    }
  }

  const info = pedido.softwareInfo
  if (!info || typeof info !== 'object') {
    erros.push(v('E01', 'softwareInfo', 'Faltam os dados do software de facturação.'))
  } else {
    const detalhe = info.softwareInfoDetail

    if (!detalhe || typeof detalhe !== 'object') {
      erros.push(
        v('E01', 'softwareInfo.softwareInfoDetail', 'Faltam os detalhes do software de facturação.')
      )
    } else {
      if (!preenchido(detalhe.productId)) {
        erros.push(
          v('E01', 'softwareInfo.softwareInfoDetail.productId', 'Falta o nome do software.')
        )
      }
      if (!preenchido(detalhe.productVersion)) {
        erros.push(
          v('E01', 'softwareInfo.softwareInfoDetail.productVersion', 'Falta a versão do software.')
        )
      }
      if (!preenchido(detalhe.softwareValidationNumber)) {
        erros.push(
          v(
            'E01',
            'softwareInfo.softwareInfoDetail.softwareValidationNumber',
            'Falta o número de certificação do software junto da AGT.'
          )
        )
      }
    }

    if (!preenchido(info.jwsSoftwareSignature)) {
      erros.push(
        v('E01', 'softwareInfo.jwsSoftwareSignature', 'Falta a assinatura do produtor de software.')
      )
    }
  }

  if (opcoes.exigeJwsSignature && !preenchido(pedido.jwsSignature)) {
    erros.push(v('E01', 'jwsSignature', 'Falta a assinatura do contribuinte.'))
  }

  return erros
}

/* ────────────────────────────────────────────────────────────────────────────
 * registarFactura
 * ──────────────────────────────────────────────────────────────────────────── */

/**
 * Total de imposto de uma linha de impostos.
 *
 * Devolve `null` quando não há informação suficiente para o calcular — e nesse
 * caso a regra E22 é SALTADA em vez de dar por errado o que não conseguiu
 * verificar. Um validador que inventa o valor que lhe falta rejeita documentos
 * bons, que é o pior erro que um validador local pode cometer.
 *
 * Ordem de preferência:
 *  1. `taxContribution` — o valor já calculado, se veio.
 *  2. `taxAmount` — verba fixa de Imposto de Selo, multiplicada pela quantidade.
 *  3. `taxPercentage` sobre a base: `taxBase` se existir, senão o montante da
 *     linha.
 */
export function contribuicaoDeImposto(
  imposto: Imposto,
  linha: Linha,
  casas: number
): number | null {
  if (typeof imposto.taxContribution === 'number') {
    return arredondar(imposto.taxContribution, casas)
  }

  if (typeof imposto.taxAmount === 'number') {
    return arredondar(imposto.taxAmount * linha.quantity, casas)
  }

  if (typeof imposto.taxPercentage === 'number') {
    const base =
      typeof imposto.taxBase === 'number'
        ? imposto.taxBase
        : (linha.creditAmount ?? linha.debitAmount ?? null)

    if (base === null) return null
    return arredondar((base * imposto.taxPercentage) / 100, casas)
  }

  return null
}

function validarImpostos(linha: Linha, caminho: string, documentNo: string): Violacao[] {
  const erros: Violacao[] = []

  ;(linha.taxes ?? []).forEach((imposto, i) => {
    const c = `${caminho}.taxes[${i}]`

    if (!(imposto.taxType in TIPOS_IMPOSTO)) {
      erros.push(
        v(
          'E03',
          `${c}.taxType`,
          `Sistema de imposto desconhecido: "${imposto.taxType}".`,
          documentNo
        )
      )
    }

    if (!preenchido(imposto.taxCountryRegion)) {
      erros.push(
        v('E01', `${c}.taxCountryRegion`, 'Falta o país ou região do imposto.', documentNo)
      )
    } else if (!regiaoDeImpostoValida(imposto.taxCountryRegion)) {
      erros.push(
        v(
          'E02',
          `${c}.taxCountryRegion`,
          `País ou região do imposto inválido: "${imposto.taxCountryRegion}". Use um código ISO de dois caracteres, ou AO-CAB para Cabinda.`,
          documentNo
        )
      )
    }

    if (!codigoDeImpostoValido(imposto.taxType, imposto.taxCode)) {
      erros.push(
        v(
          'E03',
          `${c}.taxCode`,
          `Código de imposto inválido ou em falta para o sistema ${imposto.taxType}: "${imposto.taxCode ?? ''}".`,
          documentNo
        )
      )
    }

    /*
     * O código de isenção é obrigatório quando `taxCode = ISE` — não quando
     * `taxType = NS`, como era na v1.5. E é validado CONTRA O SISTEMA DE
     * IMPOSTO: `M22` vale em IVA e não vale em IEC. Validar o código sozinho,
     * contra a união das três tabelas, deixaria passar exactamente a troca que a
     * AGT vai recusar.
     */
    const isento = imposto.taxCode === CODIGO_ISENTO

    if (isento && !preenchido(imposto.taxExemptionCode)) {
      erros.push(
        v(
          'E01',
          `${c}.taxExemptionCode`,
          `Falta o código de motivo de isenção: o imposto está marcado como isento (taxCode = ${CODIGO_ISENTO}).`,
          documentNo
        )
      )
    }

    if (preenchido(imposto.taxExemptionCode)) {
      if (!eTextoEntre(imposto.taxExemptionCode, 3, 3)) {
        erros.push(
          v(
            'E02',
            `${c}.taxExemptionCode`,
            'O código de isenção tem de ter 3 caracteres.',
            documentNo
          )
        )
      } else if (!isencaoValida(imposto.taxType, imposto.taxExemptionCode!)) {
        erros.push(
          v(
            'E03',
            `${c}.taxExemptionCode`,
            `Código de isenção "${imposto.taxExemptionCode}" desconhecido para o sistema de imposto ${imposto.taxType}.`,
            documentNo
          )
        )
      }
    }

    // E19 — taxBase é exclusivo com o montante da linha.
    if (typeof imposto.taxBase === 'number') {
      if (typeof linha.debitAmount === 'number' || typeof linha.creditAmount === 'number') {
        erros.push(
          v(
            'E19',
            `${c}.taxBase`,
            'O valor tributável não pode ser preenchido ao mesmo tempo que o montante da linha.',
            documentNo
          )
        )
      }

      // E43 — correcções com taxBase têm quantidade zero.
      if (linha.quantity !== 0) {
        erros.push(
          v(
            'E43',
            `${caminho}.quantity`,
            `A quantidade tem de ser zero quando a linha é uma correcção com valor tributável (taxBase); está ${linha.quantity}.`,
            documentNo
          )
        )
      }
    }

    for (const [campo, valor] of [
      ['taxBase', imposto.taxBase],
      ['taxPercentage', imposto.taxPercentage],
      ['taxAmount', imposto.taxAmount],
      ['taxContribution', imposto.taxContribution],
    ] as const) {
      if (valor !== null && valor !== undefined && !eNumeroNaoNegativo(valor)) {
        erros.push(
          v(
            'E02',
            `${c}.${campo}`,
            `O ${rotuloDe(campo)} tem de ser um número não negativo.`,
            documentNo
          )
        )
      }
    }
  })

  return erros
}

function validarLinhas(documento: Documento, cfg: ConfiguracaoMinfin): Violacao[] {
  const erros: Violacao[] = []
  const linhas = documento.lines ?? []
  const documentNo = documento.documentNo

  linhas.forEach((linha, i) => {
    const c = `lines[${i}]`

    // E12 — sequência sem repetições nem saltos, a começar em 1.
    if (linha.lineNumber !== i + 1) {
      erros.push(
        v(
          'E12',
          `${c}.lineNumber`,
          `O número de linha devia ser ${i + 1} e é ${linha.lineNumber}: a numeração tem de começar em 1 e crescer de um em um.`,
          documentNo
        )
      )
    }

    // Obrigatório na v2, e sem correspondência na v1.5.
    if (!preenchido(linha.operationType)) {
      erros.push(v('E01', `${c}.operationType`, 'Falta o tipo de operação da linha.', documentNo))
    } else if (!eTipoDeOperacao(linha.operationType)) {
      erros.push(
        v(
          'E03',
          `${c}.operationType`,
          `Tipo de operação desconhecido: "${linha.operationType}".`,
          documentNo
        )
      )
    }

    // `operationDate` é obrigatório em GF e FG — os dois documentos que cobrem
    // um período em vez de um momento.
    if (exigeDataDeOperacao(documento.documentType)) {
      if (!preenchido(linha.operationDate)) {
        erros.push(
          v(
            'E01',
            `${c}.operationDate`,
            `Falta a data da operação: é obrigatória em documentos do tipo ${documento.documentType}.`,
            documentNo
          )
        )
      } else if (!eData(linha.operationDate)) {
        erros.push(
          v(
            'E02',
            `${c}.operationDate`,
            'A data da operação tem de estar no formato AAAA-MM-DD.',
            documentNo
          )
        )
      }
    }

    if (!eTextoEntre(linha.productCode, 1, 60)) {
      erros.push(
        v(
          'E02',
          `${c}.productCode`,
          'O código do produto tem de ter entre 1 e 60 caracteres.',
          documentNo
        )
      )
    }

    if (!eTextoEntre(linha.productDescription, 1, 200)) {
      erros.push(
        v(
          'E02',
          `${c}.productDescription`,
          'A descrição do produto tem de ter entre 1 e 200 caracteres.',
          documentNo
        )
      )
    }

    if (!eTextoEntre(linha.unitOfMeasure, 1, 20)) {
      erros.push(
        v(
          'E02',
          `${c}.unitOfMeasure`,
          'A unidade de medida tem de ter entre 1 e 20 caracteres.',
          documentNo
        )
      )
    }

    for (const [campo, valor] of [
      ['quantity', linha.quantity],
      ['unitPrice', linha.unitPrice],
      ['unitPriceBase', linha.unitPriceBase],
      ['settlementAmount', linha.settlementAmount],
    ] as const) {
      if (!eNumeroNaoNegativo(valor)) {
        erros.push(
          v(
            'E02',
            `${c}.${campo}`,
            `O ${rotuloDe(campo)} tem de ser um número não negativo.`,
            documentNo
          )
        )
      }
    }

    // E15 — débito e crédito são exclusivos.
    const temDebito = typeof linha.debitAmount === 'number' && linha.debitAmount !== 0
    const temCredito = typeof linha.creditAmount === 'number' && linha.creditAmount !== 0

    if (temDebito && temCredito) {
      erros.push(
        v(
          'E15',
          `${c}.debitAmount`,
          'Uma linha leva montante a débito ou a crédito, nunca os dois.',
          documentNo
        )
      )
    }

    /*
     * E21 — "quantity × unitPriceBase".
     *
     * ⚠️ Só se verifica quando a linha NÃO tem desconto (`settlementAmount = 0`).
     *
     * A v2 inverteu a semântica dos dois preços face à v1.5: aqui
     * `unitPriceBase` é o preço "SEM descontos" e `unitPrice` é o preço "COM
     * descontos". A fórmula do E21 continua a citar `unitPriceBase`, mas o
     * documento não diz contra que campo o produto deve bater — e com desconto
     * as duas leituras dão valores diferentes.
     *
     * Com desconto zero as duas leituras coincidem, e é esse o único intervalo
     * onde a verificação é segura. Fora dele, um validador local que escolha mal
     * rejeita documentos válidos — que é o pior que este ficheiro pode fazer.
     * Ver `DIVERGENCIAS.md` #V2-09.
     */
    const montante = temCredito ? linha.creditAmount! : temDebito ? linha.debitAmount! : null
    const semDesconto = linha.settlementAmount === 0

    if (
      montante !== null &&
      semDesconto &&
      eNumeroNaoNegativo(linha.quantity) &&
      eNumeroNaoNegativo(linha.unitPriceBase)
    ) {
      const esperado = arredondar(linha.quantity * linha.unitPriceBase, cfg.casasDecimais)

      if (!montantesIguais(montante, esperado, cfg.casasDecimais)) {
        erros.push(
          v(
            'E21',
            `${c}.${temCredito ? 'creditAmount' : 'debitAmount'}`,
            `O montante da linha (${formatarMontante(montante, cfg.casasDecimais)}) não coincide com quantidade × preço unitário base (${formatarMontante(esperado, cfg.casasDecimais)}).`,
            documentNo
          )
        )
      }
    }

    if (linha.referenceInfo && !eTextoEntre(linha.referenceInfo.reference, 1, 60)) {
      erros.push(
        v(
          'E02',
          `${c}.referenceInfo.reference`,
          'A referência ao documento de origem tem de ter entre 1 e 60 caracteres.',
          documentNo
        )
      )
    }

    erros.push(...validarImpostos(linha, c, documentNo))
  })

  // E13 — uma nota de crédito tem de dizer que documento está a corrigir.
  if (eNotaDeCredito(documento.documentType) && linhas.length > 0) {
    const semReferencia = linhas.every((l) => !preenchido(l.referenceInfo?.reference))

    if (semReferencia) {
      erros.push(
        v(
          'E13',
          'lines[].referenceInfo.reference',
          'Uma nota de crédito tem de indicar, em pelo menos uma linha, o documento de origem a que se refere.',
          documentNo
        )
      )
    }
  }

  return erros
}

function validarTotais(documento: Documento, cfg: ConfiguracaoMinfin): Violacao[] {
  const erros: Violacao[] = []
  const documentNo = documento.documentNo
  const totais = documento.documentTotals
  const casas = cfg.casasDecimais

  if (!totais || typeof totais !== 'object') {
    return [v('E01', 'documentTotals', 'Faltam os totais do documento.', documentNo)]
  }

  for (const campo of ['taxPayable', 'netTotal', 'grossTotal'] as const) {
    if (!eNumeroNaoNegativo(totais[campo])) {
      erros.push(
        v(
          'E02',
          `documentTotals.${campo}`,
          `O ${rotuloDe(campo)} tem de ser um número não negativo.`,
          documentNo
        )
      )
    }
  }

  if (erros.length > 0) return erros

  // A v2 declara `taxPayable` e `grossTotal` com "Max 2 decimals".
  for (const campo of ['taxPayable', 'grossTotal'] as const) {
    if (arredondar(totais[campo], 2) !== totais[campo]) {
      erros.push(
        v(
          'E02',
          `documentTotals.${campo}`,
          `O ${rotuloDe(campo)} não pode ter mais de 2 casas decimais.`,
          documentNo
        )
      )
    }
  }

  // E24 — a única fórmula que o documento escreve por palavras: "soma do valor
  // total sem imposto e do valor total de imposto".
  const grossEsperado = arredondar(totais.netTotal + totais.taxPayable, casas)

  if (!montantesIguais(totais.grossTotal, grossEsperado, casas)) {
    erros.push(
      v(
        'E24',
        'documentTotals.grossTotal',
        `O total com impostos (${formatarMontante(totais.grossTotal, casas)}) não é a soma do total sem impostos com o imposto devido (${formatarMontante(grossEsperado, casas)}).`,
        documentNo
      )
    )
  }

  const linhas = documento.lines ?? []

  /*
   * E22 e E23 só se verificam contra LINHAS.
   *
   * Nos recibos (`AR`, `RG`) não há linhas: os totais apuram-se somando os
   * documentos de origem regularizados pelo recibo, e esses estão na AGT, não
   * aqui. Verificá-los seria compará-los contra zero e reprovar todos os recibos
   * válidos.
   */
  if (linhas.length > 0) {
    const contribuicoes = linhas.flatMap((linha) =>
      (linha.taxes ?? []).map((imposto) => contribuicaoDeImposto(imposto, linha, casas))
    )

    if (contribuicoes.length > 0 && contribuicoes.every((c) => c !== null)) {
      const impostoEsperado = somar(contribuicoes, casas)

      if (!montantesIguais(totais.taxPayable, impostoEsperado, casas)) {
        erros.push(
          v(
            'E22',
            'documentTotals.taxPayable',
            `O imposto total do documento (${formatarMontante(totais.taxPayable, casas)}) não corresponde à soma do imposto das linhas (${formatarMontante(impostoEsperado, casas)}).`,
            documentNo
          )
        )
      }
    }

    /*
     * E23 — o total sem imposto é a soma dos montantes das linhas.
     *
     * Créditos menos débitos, ou o contrário numa nota de crédito. A leitura vem
     * das regras E16/E17 do próprio documento: numa NC os créditos têm de ser
     * INFERIORES aos débitos, em qualquer outro documento têm de ser
     * SUPERIORES. Ou seja, as linhas de uma venda normal levam `creditAmount` e
     * as de uma nota de crédito levam `debitAmount` — a convenção do SAF-T.
     */
    const creditos = somar(
      linhas.map((l) => l.creditAmount),
      casas
    )
    const debitos = somar(
      linhas.map((l) => l.debitAmount),
      casas
    )
    const liquidoEsperado = eNotaDeCredito(documento.documentType)
      ? arredondar(debitos - creditos, casas)
      : arredondar(creditos - debitos, casas)

    if (!montantesIguais(totais.netTotal, liquidoEsperado, casas)) {
      erros.push(
        v(
          'E23',
          'documentTotals.netTotal',
          `O total sem impostos (${formatarMontante(totais.netTotal, casas)}) não corresponde à soma dos montantes das linhas (${formatarMontante(liquidoEsperado, casas)}).`,
          documentNo
        )
      )
    }

    // E16 / E17 — o sentido do documento.
    if (eNotaDeCredito(documento.documentType)) {
      if (creditos >= debitos) {
        erros.push(
          v(
            'E16',
            'lines[].creditAmount',
            `Numa nota de crédito o total a crédito (${formatarMontante(creditos, casas)}) tem de ser inferior ao total a débito (${formatarMontante(debitos, casas)}).`,
            documentNo
          )
        )
      }
    } else if (creditos <= debitos) {
      erros.push(
        v(
          'E17',
          'lines[].creditAmount',
          `Neste tipo de documento o total a crédito (${formatarMontante(creditos, casas)}) tem de ser superior ao total a débito (${formatarMontante(debitos, casas)}).`,
          documentNo
        )
      )
    }
  }

  const divisa = totais.currency
  if (divisa) {
    if (!eTextoEntre(divisa.currencyCode, 3, 3)) {
      erros.push(
        v(
          'E02',
          'documentTotals.currency.currencyCode',
          'O código da divisa tem de ter 3 caracteres (ISO 4217).',
          documentNo
        )
      )
    }

    if (!eNumeroPositivo(divisa.currencyAmount)) {
      erros.push(
        v(
          'E02',
          'documentTotals.currency.currencyAmount',
          'O contra-valor tem de ser maior que zero.',
          documentNo
        )
      )
    }

    if (!eNumeroPositivo(divisa.exchangeRate)) {
      erros.push(
        v(
          'E02',
          'documentTotals.currency.exchangeRate',
          'A taxa de câmbio tem de ser maior que zero.',
          documentNo
        )
      )
    }

    // E25 — o total tem de bater com o valor na divisa ao câmbio dado.
    if (eNumeroPositivo(divisa.currencyAmount) && eNumeroPositivo(divisa.exchangeRate)) {
      const convertido = arredondar(divisa.currencyAmount * divisa.exchangeRate, casas)

      if (!montantesIguais(totais.grossTotal, convertido, casas)) {
        erros.push(
          v(
            'E25',
            'documentTotals.grossTotal',
            `O total do documento (${formatarMontante(totais.grossTotal, casas)}) não corresponde ao valor na divisa ao câmbio indicado (${formatarMontante(convertido, casas)}).`,
            documentNo
          )
        )
      }
    }
  }

  return erros
}

function validarDocumento(documento: Documento, cfg: ConfiguracaoMinfin): Violacao[] {
  const erros: Violacao[] = []
  const documentNo = documento.documentNo
  const comprimento = typeof documentNo === 'string' ? documentNo.length : 0

  if (!eTextoEntre(documentNo, 8, 60)) {
    erros.push(
      v(
        'E02',
        'documentNo',
        `A identificação do documento tem de ter entre 8 e 60 caracteres (tem ${comprimento}).`,
        comprimento > 0 ? String(documentNo) : undefined
      )
    )
  }

  if (!(documento.documentStatus in ESTADOS_DOCUMENTO)) {
    erros.push(
      v(
        'E03',
        'documentStatus',
        `Estado de documento desconhecido: "${documento.documentStatus}". Na versão 2 só existem "N" (normal) e "C" (correcção).`,
        documentNo
      )
    )
  }

  /*
   * `rejectedDocumentNo` faz par com `documentStatus = 'C'`: uma correcção só
   * faz sentido se disser o que está a corrigir, e o campo não tem outro uso.
   * A tabela de `listarFacturas` confirma-o — "Required when documentStatus=C".
   */
  if (documento.documentStatus === 'C') {
    if (!preenchido(documento.rejectedDocumentNo)) {
      erros.push(
        v(
          'E01',
          'rejectedDocumentNo',
          'Falta a identificação do documento rejeitado: este documento é transmitido como correcção.',
          documentNo
        )
      )
    } else if (!eTextoEntre(documento.rejectedDocumentNo, 8, 60)) {
      erros.push(
        v(
          'E02',
          'rejectedDocumentNo',
          'A identificação do documento rejeitado tem de ter entre 8 e 60 caracteres.',
          documentNo
        )
      )
    }
  } else if (preenchido(documento.rejectedDocumentNo)) {
    erros.push(
      v(
        'E20',
        'rejectedDocumentNo',
        'O documento rejeitado só pode ser indicado quando este documento é uma correcção.',
        documentNo
      )
    )
  }

  if (!preenchido(documento.jwsDocumentSignature)) {
    erros.push(v('E01', 'jwsDocumentSignature', 'Falta a assinatura do documento.', documentNo))
  }

  if (!eData(documento.documentDate)) {
    erros.push(
      v('E02', 'documentDate', 'A data de emissão tem de estar no formato AAAA-MM-DD.', documentNo)
    )
  }

  if (!eTipoDocumento(documento.documentType)) {
    erros.push(
      v(
        'E03',
        'documentType',
        `Tipo de documento desconhecido: "${documento.documentType}".`,
        documentNo
      )
    )
  }

  if (!eTimestampIso(documento.systemEntryDate)) {
    erros.push(
      v('E02', 'systemEntryDate', 'A data de gravação tem de estar em ISO 8601.', documentNo)
    )
  }

  if (!eTextoEntre(documento.customerCountry, 2, 2)) {
    erros.push(
      v(
        'E02',
        'customerCountry',
        'O país do cliente tem de ser um código ISO de dois caracteres (AO para Angola).',
        documentNo
      )
    )
  }

  if (!preenchido(documento.customerTaxID)) {
    erros.push(
      v('E01', 'customerTaxID', 'Falta o número de identificação fiscal do cliente.', documentNo)
    )
  } else if (!eTextoEntre(documento.customerTaxID, 1, 50)) {
    erros.push(
      v(
        'E02',
        'customerTaxID',
        'O número de identificação do cliente não pode exceder 50 caracteres.',
        documentNo
      )
    )
  }

  if (!eTextoEntre(documento.companyName, 1, 200)) {
    erros.push(
      v('E02', 'companyName', 'O nome do cliente tem de ter entre 1 e 200 caracteres.', documentNo)
    )
  }

  if (preenchido(documento.eacCode) && !eTextoEntre(documento.eacCode, 5, 5)) {
    erros.push(
      v('E02', 'eacCode', 'O código de actividade económica tem de ter 5 caracteres.', documentNo)
    )
  }

  /*
   * E26 / E27 — `lines` e `paymentReceipt` são mutuamente exclusivos.
   *
   * A v2 declara os dois como opcionais e diz só que `paymentReceipt` é
   * "Required for documentType AR or RG". O que fica implícito, e é o que estas
   * duas regras verificam, é que os campos não se misturam: os erros E26 e E27
   * existem precisamente para "utilização incorrecta" de cada um.
   *
   * Um documento sem nenhum dos dois é recusado com E01 — não tem conteúdo para
   * tributar, e a única alternativa seria deixá-lo sair vazio.
   */
  const temLinhas = Array.isArray(documento.lines) && documento.lines.length > 0
  const temRecibo = !!documento.paymentReceipt

  if (exigeRecibo(documento.documentType)) {
    if (temLinhas) {
      erros.push(
        v(
          'E26',
          'lines',
          `O tipo de documento ${documento.documentType} não leva linhas de artigos — leva os dados do recibo.`,
          documentNo
        )
      )
    }
    if (!temRecibo) {
      erros.push(
        v(
          'E01',
          'paymentReceipt',
          `O tipo de documento ${documento.documentType} tem de levar os dados do recibo.`,
          documentNo
        )
      )
    }
  } else {
    if (temRecibo) {
      erros.push(
        v(
          'E27',
          'paymentReceipt',
          `O tipo de documento ${documento.documentType} não leva dados de recibo — só os tipos AR e RG os levam.`,
          documentNo
        )
      )
    }
    if (!temLinhas) {
      erros.push(
        v(
          'E01',
          'lines',
          `O tipo de documento ${documento.documentType} tem de levar pelo menos uma linha.`,
          documentNo
        )
      )
    }
  }

  if (temRecibo) {
    const origens = documento.paymentReceipt!.sourceDocuments ?? []

    if (origens.length === 0) {
      erros.push(
        v(
          'E01',
          'paymentReceipt.sourceDocuments',
          'O recibo tem de indicar pelo menos um documento de origem.',
          documentNo
        )
      )
    }

    origens.forEach((origem, i) => {
      const c = `paymentReceipt.sourceDocuments[${i}]`

      if (!eInteiroDesde(origem.lineNo, 1)) {
        erros.push(
          v(
            'E02',
            `${c}.lineNo`,
            'O número de linha do recibo tem de ser um inteiro a partir de 1.',
            documentNo
          )
        )
      } else if (origem.lineNo !== i + 1) {
        erros.push(
          v(
            'E12',
            `${c}.lineNo`,
            `O número de linha devia ser ${i + 1} e é ${origem.lineNo}.`,
            documentNo
          )
        )
      }

      if (!preenchido(origem.sourceDocumentID?.OriginatingON)) {
        erros.push(
          v(
            'E01',
            `${c}.sourceDocumentID.OriginatingON`,
            'Falta o número do documento regularizado.',
            documentNo
          )
        )
      }

      if (!eData(origem.sourceDocumentID?.documentDate)) {
        erros.push(
          v(
            'E02',
            `${c}.sourceDocumentID.documentDate`,
            'A data do documento regularizado tem de estar em AAAA-MM-DD.',
            documentNo
          )
        )
      }

      if (typeof origem.debitAmount === 'number' && typeof origem.creditAmount === 'number') {
        const ambos = origem.debitAmount !== 0 && origem.creditAmount !== 0
        if (ambos) {
          erros.push(
            v(
              'E15',
              `${c}.debitAmount`,
              'Uma linha do recibo leva montante a débito ou a crédito, nunca os dois.',
              documentNo
            )
          )
        }
      }
    })
  }

  erros.push(...validarLinhas(documento, cfg))
  erros.push(...validarTotais(documento, cfg))

  ;(documento.withholdingTaxList ?? []).forEach((retencao, i) => {
    const c = `withholdingTaxList[${i}]`

    if (!(retencao.withholdingTaxType in TIPOS_RETENCAO)) {
      erros.push(
        v(
          'E03',
          `${c}.withholdingTaxType`,
          `Tipo de retenção na fonte desconhecido: "${retencao.withholdingTaxType}".`,
          documentNo
        )
      )
    }

    if (!eNumeroNaoNegativo(retencao.withholdingTaxAmount)) {
      erros.push(
        v(
          'E02',
          `${c}.withholdingTaxAmount`,
          'O valor da retenção na fonte tem de ser um número não negativo.',
          documentNo
        )
      )
    }

    if (
      preenchido(retencao.withholdingTaxDescription) &&
      !eTextoEntre(retencao.withholdingTaxDescription, 1, 120)
    ) {
      erros.push(
        v(
          'E02',
          `${c}.withholdingTaxDescription`,
          'O motivo da retenção não pode exceder 120 caracteres.',
          documentNo
        )
      )
    }
  })

  return erros
}

/** Todas as violações locais de um pedido de registo de documentos. */
export function validarRegistarFactura(
  pedido: PedidoRegistarFactura,
  cfg: ConfiguracaoMinfin
): Violacao[] {
  const erros = validarEnvelope(pedido, cfg, {
    exigeJwsSignature: false,
    identificador: 'submissionUUID',
  })

  if (!Array.isArray(pedido.documents)) {
    erros.push(v('E01', 'documents', 'Falta a lista de documentos.'))
    return erros
  }

  if (pedido.documents.length === 0) {
    erros.push(v('E01', 'documents', 'A lista de documentos está vazia.'))
  }

  if (pedido.documents.length > MAXIMO_DOCUMENTOS) {
    erros.push(
      v(
        'E03',
        'documents',
        `A chamada leva ${pedido.documents.length} documentos; o máximo é ${MAXIMO_DOCUMENTOS}.`
      )
    )
  }

  // E04 — o contador tem de coincidir com o array.
  if (pedido.numberOfEntries !== pedido.documents.length) {
    erros.push(
      v(
        'E04',
        'numberOfEntries',
        `O número de documentos declarado (${pedido.numberOfEntries}) não coincide com os ${pedido.documents.length} que vão na chamada.`
      )
    )
  }

  // E46 local: dois documentos com o mesmo número na MESMA chamada. O duplicado
  // contra o repositório da AGT (E09) só eles podem detectar; este é gratuito.
  const vistos = new Map<string, number>()
  pedido.documents.forEach((documento, i) => {
    const anterior = vistos.get(documento.documentNo)
    if (anterior !== undefined) {
      erros.push(
        v(
          'E46',
          `documents[${i}].documentNo`,
          `O documento "${documento.documentNo}" aparece duas vezes na mesma chamada (posições ${anterior + 1} e ${i + 1}).`,
          documento.documentNo
        )
      )
    } else {
      vistos.set(documento.documentNo, i)
    }
  })

  pedido.documents.forEach((documento, i) => {
    for (const erro of validarDocumento(documento, cfg)) {
      erros.push({ ...erro, campo: `documents[${i}].${erro.campo}` })
    }
  })

  return erros
}

/* ────────────────────────────────────────────────────────────────────────────
 * Os outros seis serviços
 * ──────────────────────────────────────────────────────────────────────────── */

export function validarObterEstado(pedido: PedidoObterEstado, cfg: ConfiguracaoMinfin): Violacao[] {
  const erros = validarEnvelope(pedido, cfg, { exigeJwsSignature: true, identificador: null })

  if (!preenchido(pedido.requestID)) {
    erros.push(
      v('E01', 'requestID', 'Falta o identificador do pedido devolvido por registarFactura.')
    )
  } else if (!eTextoEntre(String(pedido.requestID), 1, 15)) {
    erros.push(v('E02', 'requestID', 'O identificador do pedido não pode exceder 15 caracteres.'))
  }

  return erros
}

export function validarListarFacturas(
  pedido: PedidoListarFacturas,
  cfg: ConfiguracaoMinfin
): Violacao[] {
  const erros = validarEnvelope(pedido, cfg, {
    exigeJwsSignature: true,
    identificador: 'submissionGUID',
  })

  if (!eData(pedido.queryStartDate)) {
    erros.push(
      v('E02', 'queryStartDate', 'A data inicial da pesquisa tem de estar no formato AAAA-MM-DD.')
    )
  }

  if (!eData(pedido.queryEndDate)) {
    erros.push(
      v('E02', 'queryEndDate', 'A data final da pesquisa tem de estar no formato AAAA-MM-DD.')
    )
  }

  if (
    eData(pedido.queryStartDate) &&
    eData(pedido.queryEndDate) &&
    pedido.queryStartDate > pedido.queryEndDate
  ) {
    erros.push(v('E03', 'queryStartDate', 'A data inicial da pesquisa é posterior à data final.'))
  }

  if (preenchido(pedido.tipoListagem) && !(pedido.tipoListagem! in TIPOS_DE_LISTAGEM)) {
    erros.push(
      v(
        'E03',
        'tipoListagem',
        `Tipo de listagem desconhecido: "${pedido.tipoListagem}". Use EMITIDAS ou RECEBIDAS.`
      )
    )
  }

  // A página é base 0 — um `page: 1` num sistema que conta de 1 salta a primeira
  // página inteira sem dar erro nenhum.
  if (pedido.page !== undefined && pedido.page !== null && !eInteiroDesde(pedido.page, 0)) {
    erros.push(v('E02', 'page', 'O número de página tem de ser um inteiro a partir de 0.'))
  }

  if (pedido.size !== undefined && pedido.size !== null && !eInteiroDesde(pedido.size, 1)) {
    erros.push(v('E02', 'size', 'O tamanho da página tem de ser um inteiro a partir de 1.'))
  }

  return erros
}

export function validarConsultarFactura(
  pedido: PedidoConsultarFactura,
  cfg: ConfiguracaoMinfin
): Violacao[] {
  const erros = validarEnvelope(pedido, cfg, {
    exigeJwsSignature: true,
    identificador: 'submissionUUID',
  })

  if (!preenchido(pedido.documentNo)) {
    erros.push(v('E01', 'documentNo', 'Falta a identificação do documento a consultar.'))
  } else if (!eTextoEntre(pedido.documentNo, 1, 60)) {
    erros.push(
      v('E02', 'documentNo', 'A identificação do documento não pode exceder 60 caracteres.')
    )
  }

  return erros
}

/**
 * `solicitarSerie`.
 *
 * `agora` é um argumento e não `new Date()` lá dentro porque a regra do ano
 * (E33) muda de comportamento a 15 de Dezembro, e uma regra que muda com o
 * calendário só se testa se a data puder ser injectada.
 */
export function validarSolicitarSerie(
  pedido: PedidoSolicitarSerie,
  cfg: ConfiguracaoMinfin,
  agora: Date = new Date()
): Violacao[] {
  const erros = validarEnvelope(pedido, cfg, {
    exigeJwsSignature: true,
    identificador: 'submissionUUID',
  })

  if (!eInteiroDesde(pedido.seriesYear, 1)) {
    erros.push(v('E02', 'seriesYear', 'O ano de emissão da série tem de ser um inteiro.'))
  }

  if (!eTipoDocumento(pedido.documentType)) {
    erros.push(
      v('E03', 'documentType', `Tipo de documento desconhecido: "${pedido.documentType}".`)
    )
  }

  if (!preenchido(pedido.establishmentNumber)) {
    erros.push(v('E01', 'establishmentNumber', 'Falta a identificação do estabelecimento.'))
  } else if (!eTextoEntre(pedido.establishmentNumber, 1, 200)) {
    erros.push(
      v(
        'E02',
        'establishmentNumber',
        'A identificação do estabelecimento tem de ter entre 1 e 200 caracteres.'
      )
    )
  }

  if (!preenchido(pedido.seriesContingencyIndicator)) {
    erros.push(v('E01', 'seriesContingencyIndicator', 'Falta o indicador de regime da série.'))
  } else if (!(pedido.seriesContingencyIndicator in REGIMES_DE_SERIE)) {
    erros.push(
      v(
        'E03',
        'seriesContingencyIndicator',
        `Indicador de regime desconhecido: "${pedido.seriesContingencyIndicator}". Use "N" (normal) ou "C" (contingência).`
      )
    )
  }

  /*
   * E33 — que anos é que se podem pedir.
   *
   * "Antes de 15 de Dezembro: só o ano de sistema; depois dessa data: o ano de
   * sistema e o seguinte."
   *
   * "Após essa data" lê-se como a partir de 15 de Dezembro inclusive: o dia 15 é
   * o limite escrito de um intervalo que começa a 1 de Janeiro, e um intervalo
   * que exclui as duas pontas deixava o próprio dia 15 sem regra nenhuma.
   */
  if (eInteiroDesde(pedido.seriesYear, 1)) {
    const anoSistema = agora.getFullYear()
    const abriuJanelaDoAnoSeguinte = agora.getMonth() === 11 && agora.getDate() >= 15
    const permitidos = abriuJanelaDoAnoSeguinte ? [anoSistema, anoSistema + 1] : [anoSistema]

    if (!permitidos.includes(pedido.seriesYear)) {
      erros.push(
        v(
          'E33',
          'seriesYear',
          abriuJanelaDoAnoSeguinte
            ? `O ano da série (${pedido.seriesYear}) tem de ser ${anoSistema} ou ${anoSistema + 1}.`
            : `O ano da série (${pedido.seriesYear}) tem de ser ${anoSistema}. Só a partir de 15 de Dezembro é possível criar séries para o ano seguinte.`
        )
      )
    }
  }

  return erros
}

export function validarListarSeries(
  pedido: PedidoListarSeries,
  cfg: ConfiguracaoMinfin
): Violacao[] {
  const erros = validarEnvelope(pedido, cfg, { exigeJwsSignature: true, identificador: null })

  if (!preenchido(pedido.establishmentNumber)) {
    erros.push(
      v(
        'E01',
        'establishmentNumber',
        'Falta a identificação do estabelecimento: é obrigatória mesmo sem outros filtros.'
      )
    )
  }

  if (preenchido(pedido.seriesCode) && !eTextoEntre(pedido.seriesCode, 3, 60)) {
    erros.push(v('E02', 'seriesCode', 'O código da série tem de ter entre 3 e 60 caracteres.'))
  }

  if (preenchido(pedido.seriesStatus) && !(pedido.seriesStatus! in ESTADOS_SERIE)) {
    erros.push(
      v(
        'E03',
        'seriesStatus',
        `Estado de série desconhecido: "${pedido.seriesStatus}". Use A, U ou F.`
      )
    )
  }

  if (preenchido(pedido.documentType) && !eTipoDocumento(pedido.documentType)) {
    erros.push(
      v('E03', 'documentType', `Tipo de documento desconhecido: "${pedido.documentType}".`)
    )
  }

  return erros
}

export function validarValidarDocumento(
  pedido: PedidoValidarDocumento,
  cfg: ConfiguracaoMinfin
): Violacao[] {
  const erros = validarEnvelope(pedido, cfg, { exigeJwsSignature: true, identificador: null })

  if (!preenchido(pedido.documentNo)) {
    erros.push(
      v('E01', 'documentNo', 'Falta a identificação do documento a confirmar ou rejeitar.')
    )
  } else if (!eTextoEntre(pedido.documentNo, 1, 60)) {
    erros.push(
      v('E02', 'documentNo', 'A identificação do documento não pode exceder 60 caracteres.')
    )
  }

  if (!(pedido.action in ACCOES_ADQUIRENTE)) {
    erros.push(
      v(
        'E03',
        'action',
        `Acção desconhecida: "${pedido.action}". Use C para confirmar ou R para rejeitar.`
      )
    )
  }

  if (preenchido(pedido.deductAllVAT) && !['AD', 'ND', 'LD'].includes(pedido.deductAllVAT!)) {
    erros.push(
      v(
        'E03',
        'deductAllVAT',
        `Valor desconhecido: "${pedido.deductAllVAT}". Use AD (tudo dedutível), ND (nada) ou LD (linha a linha).`
      )
    )
  }

  // E47 — os dois campos de dedução são exclusivos.
  if (preenchido(pedido.deductibleVATPercentage) && preenchido(pedido.nonDeductibleAmount)) {
    erros.push(
      v(
        'E47',
        'deductibleVATPercentage',
        'Indique a percentagem de IVA dedutível ou o montante não dedutível, nunca os dois.'
      )
    )
  }

  ;(pedido.deductibleVATLines ?? []).forEach((linha, i) => {
    const c = `deductibleVATLines[${i}]`

    if (!eInteiroDesde(linha.lineNo, 1)) {
      erros.push(v('E02', `${c}.lineNo`, 'O número de linha tem de ser um inteiro a partir de 1.'))
    }

    if (linha.deductLineVAT !== 'S' && linha.deductLineVAT !== 'N') {
      erros.push(
        v('E03', `${c}.deductLineVAT`, `Valor desconhecido: "${linha.deductLineVAT}". Use S ou N.`)
      )
    }

    if (
      preenchido(linha.applyProRata) &&
      linha.applyProRata !== 'S' &&
      linha.applyProRata !== 'N'
    ) {
      erros.push(
        v('E03', `${c}.applyProRata`, `Valor desconhecido: "${linha.applyProRata}". Use S ou N.`)
      )
    }
  })

  return erros
}
