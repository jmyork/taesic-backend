/**
 * Documentos de exemplo que passam TODAS as regras locais, na forma da API v2.
 *
 * Servem de duas maneiras: são o material dos cenários e dos testes, e são a
 * resposta escrita à pergunta "como é que um documento válido se parece?" — que
 * é a pergunta que a documentação responde em pedaços espalhados por sete
 * páginas.
 *
 * Cada um está construído para satisfazer as regras aritméticas de propósito, e
 * os comentários dizem qual, para que uma alteração distraída num número mostre
 * imediatamente que regra é que ela parte.
 */

import type { DocumentoParaRegisto } from '../cliente/cliente_agt.js'

/**
 * Factura (FT) com uma linha, IVA à taxa normal.
 *
 * Os valores são os do exemplo oficial de `registarFactura`.
 *
 *   E21  creditAmount 500,00 = quantity 2 × unitPriceBase 250,00
 *   E22  taxPayable 70,00    = soma dos taxContribution das linhas
 *   E23  netTotal 500,00     = créditos − débitos
 *   E24  grossTotal 570,00   = netTotal + taxPayable
 *   E17  créditos > débitos, como tem de ser fora de uma nota de crédito
 */
export function facturaSimples(documentNo = 'FT FT6325S2C/10006'): DocumentoParaRegisto {
  return {
    documentNo,
    documentStatus: 'N',
    documentDate: '2025-11-04',
    documentType: 'FT',
    eacCode: '47730',
    systemEntryDate: '2025-11-04T11:15:30Z',
    customerCountry: 'AO',
    customerTaxID: '999999999',
    companyName: 'Consumidor Final',
    lines: [
      {
        lineNumber: 1,
        // O único `operationType` com fundamento documental — ver
        // `dominio/operacoes.ts`.
        operationType: 'TB',
        productCode: 'PROD001',
        productDescription: 'Paracetamol 500 mg, caixa de 20',
        quantity: 2,
        unitOfMeasure: 'UN',
        unitPrice: 250,
        unitPriceBase: 250,
        creditAmount: 500,
        settlementAmount: 0,
        taxes: [
          {
            taxType: 'IVA',
            taxCountryRegion: 'AO',
            taxCode: 'NOR',
            taxPercentage: 14,
            taxContribution: 70,
          },
        ],
      },
    ],
    documentTotals: { taxPayable: 70, netTotal: 500, grossTotal: 570 },
  }
}

/**
 * Factura com linha isenta de IVA.
 *
 * ⚠️ Na v2 é o `taxCode: 'ISE'` que torna `taxExemptionCode` obrigatório — não o
 * `taxType: 'NS'` como era na v1.5 — e o código vive DENTRO do imposto, não na
 * linha. Este exemplo existe sobretudo para fixar essas duas mudanças.
 */
export function facturaIsenta(documentNo = 'FT FT6325S2C/10007'): DocumentoParaRegisto {
  return {
    documentNo,
    documentStatus: 'N',
    documentDate: '2025-11-05',
    documentType: 'FT',
    systemEntryDate: '2025-11-05T09:00:00Z',
    customerCountry: 'AO',
    customerTaxID: '5417000000',
    companyName: 'Clínica Sagrada Esperança, Lda',
    lines: [
      {
        lineNumber: 1,
        operationType: 'TB',
        productCode: 'S010',
        productDescription: 'Consulta de medicina geral',
        quantity: 1,
        unitOfMeasure: 'UN',
        unitPrice: 15000,
        unitPriceBase: 15000,
        creditAmount: 15000,
        settlementAmount: 0,
        taxes: [
          {
            taxType: 'IVA',
            taxCountryRegion: 'AO',
            taxCode: 'ISE',
            taxPercentage: 0,
            taxContribution: 0,
            // M22: prestações de serviço médico-sanitário (alínea m) do art.º 12.º).
            taxExemptionCode: 'M22',
          },
        ],
      },
    ],
    documentTotals: { taxPayable: 0, netTotal: 15000, grossTotal: 15000 },
  }
}

/**
 * Nota de crédito (NC).
 *
 *   E16  créditos (0,00) < débitos (500,00) — exigência específica da NC
 *   E13  a linha diz que documento está a corrigir, em `referenceInfo.reference`
 *   E23  netTotal = débitos − créditos, invertido face aos outros tipos
 */
export function notaDeCredito(documentNo = 'NC FT6325S2C/10001'): DocumentoParaRegisto {
  return {
    documentNo,
    documentStatus: 'N',
    documentDate: '2025-11-10',
    documentType: 'NC',
    systemEntryDate: '2025-11-10T16:40:00Z',
    customerCountry: 'AO',
    customerTaxID: '5417000000',
    companyName: 'Clínica Sagrada Esperança, Lda',
    lines: [
      {
        lineNumber: 1,
        operationType: 'TB',
        productCode: 'PROD001',
        productDescription: 'Devolução de Paracetamol 500 mg',
        quantity: 1,
        unitOfMeasure: 'UN',
        unitPrice: 250,
        unitPriceBase: 250,
        debitAmount: 250,
        settlementAmount: 0,
        referenceInfo: { reference: 'FT FT6325S2C/10006', reason: 'Devolução de artigo' },
        taxes: [
          {
            taxType: 'IVA',
            taxCountryRegion: 'AO',
            taxCode: 'NOR',
            taxPercentage: 14,
            taxContribution: 35,
          },
        ],
      },
    ],
    documentTotals: { taxPayable: 35, netTotal: 250, grossTotal: 285 },
  }
}

/**
 * Recibo (RG) — sem `lines`, com `paymentReceipt`.
 *
 * ⚠️ **RG e não RC.** A v2 diz que `paymentReceipt` é obrigatório em `AR` ou
 * `RG`; a v1.5 incluía também o `RC`. Um `RC` montado com recibo é agora
 * recusado com E27 — é a divergência mais fácil de não reparar de todas.
 */
export function recibo(documentNo = 'RG FT6325S2C/10001'): DocumentoParaRegisto {
  return {
    documentNo,
    documentStatus: 'N',
    documentDate: '2025-11-15',
    documentType: 'RG',
    systemEntryDate: '2025-11-15T11:05:00Z',
    customerCountry: 'AO',
    customerTaxID: '5417000000',
    companyName: 'Clínica Sagrada Esperança, Lda',
    paymentReceipt: {
      sourceDocuments: [
        {
          lineNo: 1,
          sourceDocumentID: { OriginatingON: 'FT FT6325S2C/10006', documentDate: '2025-11-04' },
          creditAmount: 500,
        },
      ],
    },
    documentTotals: { taxPayable: 70, netTotal: 500, grossTotal: 570 },
  }
}

/**
 * Factura em divisa estrangeira.
 *
 *   E25  grossTotal 570,00 = currencyAmount 0,57 × exchangeRate 1000,00
 */
export function facturaEmDivisa(documentNo = 'FT FT6325S2C/10008'): DocumentoParaRegisto {
  const base = facturaSimples(documentNo)

  return {
    ...base,
    documentTotals: {
      ...base.documentTotals,
      currency: { currencyCode: 'USD', currencyAmount: 0.57, exchangeRate: 1000 },
    },
  }
}

/**
 * Correcção de um documento que a AGT rejeitou.
 *
 * `documentStatus: 'C'` obriga a `rejectedDocumentNo`. Substitui o conceito de
 * "documento anulado" da v1.5, que na v2 passou a ser o serviço `anularFactura`
 * — sem especificação publicada.
 */
export function correccaoDeDocumento(
  documentNo = 'FT FT6325S2C/10009',
  rejeitado = 'FT FT6325S2C/10006'
): DocumentoParaRegisto {
  return {
    ...facturaSimples(documentNo),
    documentStatus: 'C',
    rejectedDocumentNo: rejeitado,
  }
}

/**
 * Guia de fornecimento (GF) — o tipo que obriga a `operationDate` por linha.
 *
 * `GF` é um dos dois tipos novos face à v1.5, e o único juntamente com `FG` em
 * que cada linha tem de dizer quando é que a operação aconteceu.
 */
export function guiaDeFornecimento(documentNo = 'GF FT6325S2C/10001'): DocumentoParaRegisto {
  const base = facturaSimples(documentNo)

  return {
    ...base,
    documentType: 'GF',
    lines: base.lines!.map((linha) => ({ ...linha, operationDate: '2025-11-03' })),
  }
}
