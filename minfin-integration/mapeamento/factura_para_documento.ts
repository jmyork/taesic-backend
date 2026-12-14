/**
 * De uma factura deste sistema para um `document` da API v2 da AGT.
 *
 * ── A diferença que este ficheiro existe para resolver ────────────────────────
 *
 * Os preços deste sistema são **COM IVA INCLUÍDO**. Não é suposição: é o que
 * `relatorios_repository.ivaLiquidado()` faz, e está escrito lá — extrai o
 * imposto de um total que já o contém, com `iva = total × pct / (100 + pct)`.
 *
 * A AGT quer o contrário. `unitPriceBase` é "preço unitário base, sem
 * descontos"; `unitPrice` é "preço unitário com descontos, sem impostos";
 * `netTotal` é "o valor total do documento SEM imposto". Todos os montantes de
 * linha e de total são LÍQUIDOS, e o imposto vai à parte.
 *
 * Traduzir errado aqui não dá erro: dá uma factura comunicada com valores
 * plausíveis e 14% acima do que foi realmente cobrado.
 *
 * ⚠️ A v2 **inverteu a semântica** de `unitPrice` e `unitPriceBase` face à v1.5.
 * Quem vier do PDF antigo tem os dois trocados.
 *
 * ── Os totais são derivados das linhas, e não copiados da factura ─────────────
 *
 * As regras E22, E23 e E24 exigem que os totais batam certo com a soma das
 * linhas — depois de arredondar. Copiar `factura.total` e arredondar as linhas à
 * parte dá diferenças de cêntimos que a AGT recusa.
 *
 * Por isso os totais são SOMADOS a partir das linhas já arredondadas, e a
 * diferença face ao total interno é reportada como AVISO. É a única ordem
 * possível: o documento comunicado tem de ser internamente consistente, e a
 * diferença tem de ser visível a alguém.
 */

import { DateTime } from 'luxon'
import Empresa from '#models/empresa'
import Factura from '#models/faturacao/factura'
import VendaItens from '#models/faturacao/venda_itens'
import Vendas from '#models/faturacao/vendas'
import type { DocumentoParaRegisto } from '../cliente/cliente_agt.js'
import type { Imposto, Linha } from '../contratos/contratos.js'
import { CODIGO_ISENTO } from '../dominio/impostos.js'
import { impostoDeSelo, impostoEspecialDeConsumo } from '../dominio/calculo_de_impostos.js'
import { isencaoValida } from '../dominio/isencoes.js'
import {
  TIPO_DE_OPERACAO_POR_OMISSAO,
  eTipoDeOperacao,
  type TipoDeOperacao,
} from '../dominio/operacoes.js'
import { exigeDataDeOperacao, exigeRecibo } from '../dominio/tipos_documento.js'
import { definicaoDe } from '../../app/helpers/tipos_de_documento.js'
import { arredondar, montantesIguais, somar } from '../validacao/formatos.js'

export interface OpcoesDeMapeamento {
  /** Código de actividade económica. 5 caracteres. */
  eacCode?: string

  /**
   * `line.operationType`. Obrigatório na v2 e sem tabela publicada.
   *
   * Omitido, usa `TB` — o valor que o exemplo oficial de `registarFactura` usa
   * numa linha de produto comum — e regista um aviso. Ver `dominio/operacoes.ts`.
   */
  tipoDeOperacao?: TipoDeOperacao

  /**
   * Obrigatório quando a empresa NÃO está no regime de IVA.
   *
   * Sem regime, as linhas vão com `taxCode: 'ISE'`, e a v2 torna
   * `taxExemptionCode` obrigatório nesse caso. Qual dos códigos do anexo se
   * aplica — `M00` (regime simplificado), `M02` (não sujeita), `M04` (regime de
   * exclusão) ou uma das isenções do artigo 12.º — é uma afirmação legal sobre o
   * negócio do contribuinte.
   *
   * Não tem valor por omissão de propósito: escolher um por ele poria uma menção
   * legal errada num documento fiscal.
   */
  codigoIsencao?: string

  /** `AO` por omissão. Só muda para clientes estrangeiros. */
  paisDoCliente?: string
}

export class MapeamentoImpossivel extends Error {
  constructor(mensagem: string) {
    super(mensagem)
    this.name = 'MapeamentoImpossivel'
  }
}

export interface ResultadoDoMapeamento {
  documento: DocumentoParaRegisto
  /** Diferenças e aproximações que alguém tem de ver. Nunca vazias em silêncio. */
  avisos: string[]
}

/**
 * A taxa de IVA em vigor para esta empresa, ou `null` se não estiver no regime.
 *
 * `Number()` explícito no percentual: o mysql2 devolve DECIMAL como string, e
 * `'14' * 1.5` funciona em JS mas `'14' + 1` dá `'141'` — numa fórmula de
 * imposto, isso é o género de erro que passa despercebido até alguém conferir.
 */
function taxaDaEmpresa(empresa: Empresa): number | null {
  if (!empresa.regime_iva || !empresa.taxaIva) return null

  const percentual = Number(empresa.taxaIva.percentual)
  return Number.isFinite(percentual) ? percentual : null
}

export async function facturaParaDocumento(
  facturaId: string,
  companyAlias: string,
  opcoes: OpcoesDeMapeamento
): Promise<ResultadoDoMapeamento> {
  const avisos: string[] = []

  const empresa = await Empresa.query()
    .where('company_alias', companyAlias)
    .preload('taxaIva')
    .firstOrFail()

  const factura = await Factura.query()
    .where('id', facturaId)
    .where('empresa_id', empresa.id)
    .preload('documento_origem')
    .firstOrFail()

  /*
   * O tipo, a designação e o código da AGT vêm todos de `app/helpers/tipos_de_documento.ts`.
   *
   * Este ficheiro já teve uma tabela `TIPO_INTERNO_PARA_AGT` própria, e o
   * cabeçalho daquele helper nomeia-a como o problema que ele veio resolver:
   * acrescentar um tipo obrigava a lembrar-se de três sítios, e esquecer este
   * dava um documento emitido localmente que a comunicação recusava — só no fim
   * do dia, na varredura.
   */
  const definicao = definicaoDe(factura.tipo)
  const documentType = definicao.codigo

  /*
   * `AR` e `RG` levam `paymentReceipt` e NÃO levam linhas. Este mapeamento
   * constrói linhas a partir dos itens da venda, portanto não serve para eles —
   * e produzir um recibo com linhas devolve E26.
   */
  if (exigeRecibo(documentType)) {
    throw new MapeamentoImpossivel(
      `O tipo "${factura.tipo}" (${documentType}) é comunicado com os dados do recibo (paymentReceipt) ` +
        'e não com linhas de artigos. Este mapeamento constrói linhas — monte o documento à mão.'
    )
  }

  /*
   * ⚠️ Na v2 não há `documentStatus = 'A'`.
   *
   * A v1.5 comunicava a anulação como um estado do documento. A v2 tem só `N`
   * (normal) e `C` (correcção de documento rejeitado), e a anulação passou a ser
   * um serviço próprio — `anularFactura` — que **não tem especificação publicada
   * no portal**. Não há por onde comunicar isto, e mandar a factura como normal
   * comunicaria à AGT uma factura que foi anulada.
   */
  if (factura.status === 'anulada') {
    throw new MapeamentoImpossivel(
      `A factura ${factura.numero} está anulada, e a versão 2 da API não tem forma de o comunicar em ` +
        '`registarFactura`: a anulação é o serviço `anularFactura`, que a AGT lista mas não especifica. ' +
        'Ver DIVERGENCIAS.md #V2-01.'
    )
  }

  /*
   * A referência ao documento corrigido vem de `factura.documento_origem` — a
   * ligação que o sistema já guarda —, não de um argumento.
   *
   * `referencia` é o getter do model (`FT FT2026/14`), a mesma cadeia que foi
   * impressa e que a AGT já conhece. Reconstruí-la aqui a partir de partes daria
   * uma segunda forma de a escrever, e duas formas divergem.
   */
  const referencia = factura.referencia

  if (!referencia) {
    throw new MapeamentoImpossivel(
      `A ${definicao.designacao} n.º ${factura.numero} não tem série atribuída, e é a série que forma a ` +
        'referência do documento (`FT FT2026/1`) — que é o identificador que a AGT usa. ' +
        'Peça a série à AGT antes de comunicar (MinfinService.solicitarSerie).'
    )
  }

  const referenciaDeOrigem = factura.documento_origem?.referencia ?? null

  if (definicao.exigeOrigem && !referenciaDeOrigem) {
    throw new MapeamentoImpossivel(
      `Um documento do tipo "${factura.tipo}" tem de indicar o documento de origem, e esta ${definicao.designacao} ` +
        'não tem nenhum associado (ou o de origem não tem série atribuída). A AGT recusa-o com E13.'
    )
  }

  const percentual = taxaDaEmpresa(empresa)
  const semRegime = percentual === null

  if (semRegime && !opcoes.codigoIsencao) {
    throw new MapeamentoImpossivel(
      `A empresa "${empresa.nome}" não está no regime de IVA, e por isso as linhas vão com ` +
        `taxCode "${CODIGO_ISENTO}" — o que torna o código de motivo de isenção obrigatório. ` +
        'Indique `codigoIsencao` (M00 para o regime simplificado, M02 para não sujeita, M04 para o ' +
        'regime de exclusão, ou uma das isenções do artigo 12.º).'
    )
  }

  if (opcoes.codigoIsencao && !isencaoValida('IVA', opcoes.codigoIsencao)) {
    throw new MapeamentoImpossivel(
      `O código de isenção "${opcoes.codigoIsencao}" não consta da tabela de isenções de IVA.`
    )
  }

  const tipoDeOperacao = opcoes.tipoDeOperacao ?? TIPO_DE_OPERACAO_POR_OMISSAO

  if (!eTipoDeOperacao(tipoDeOperacao)) {
    throw new MapeamentoImpossivel(`Tipo de operação desconhecido: "${tipoDeOperacao}".`)
  }

  if (!opcoes.tipoDeOperacao) {
    avisos.push(
      `As linhas vão com operationType "${TIPO_DE_OPERACAO_POR_OMISSAO}" — o valor que o exemplo oficial da AGT ` +
        'usa numa linha de produto comum. A tabela de tipos de operação não está publicada; confirme com a AGT ' +
        'antes de comunicar em produção (DIVERGENCIAS.md #V2-03).'
    )
  }

  /*
   * `factura.venda_id` é anulável: este sistema emite facturas que não vêm de
   * uma venda do PDV. As linhas do documento saem de `venda_itens`, portanto uma
   * factura sem venda não tem por onde ser mapeada — e comunicá-la sem linhas
   * seria comunicar um documento sem conteúdo tributável.
   *
   * Recusa explícita em vez de um `null` a propagar-se: quem chamar isto para
   * uma factura dessas fica a saber logo o que falta.
   */
  const vendaId = factura.venda_id

  if (!vendaId) {
    throw new MapeamentoImpossivel(
      `A factura ${factura.numero} não está associada a nenhuma venda, e as linhas do documento saem ` +
        'dos itens da venda. Uma factura sem venda tem de ser montada à mão (ver `DocumentoParaRegisto`).'
    )
  }

  const itens = await VendaItens.query()
    .where('venda_id', vendaId)
    .whereNull('deleted_at')
    .preload('lote', (q) => q.preload('produto'))
    .orderBy('created_at', 'asc')

  if (itens.length === 0) {
    throw new MapeamentoImpossivel(
      `A venda ${vendaId} não tem itens — não há linhas para comunicar.`
    )
  }

  /*
   * Desconto de cabeçalho, rateado pelas linhas.
   *
   * `vendas.valor_desconto` é o desconto de cupão, aplicado ao total da venda —
   * não a nenhuma linha em particular. Reparte-se na proporção do valor de cada
   * linha, que é a única repartição que preserva a soma.
   */
  const venda = await Vendas.query().where('id', vendaId).whereNull('deleted_at').firstOrFail()

  const somaDosTotais = somar(
    itens.map((i) => Number(i.total)),
    2
  )
  const descontoGlobal = Math.max(0, Number(venda.valor_desconto ?? 0))

  const factorIva = semRegime ? 1 : 1 + percentual! / 100
  const semImposto = (valorComIva: number) => valorComIva / factorIva

  const linhas: Linha[] = itens.map((item, i) => {
    const quantidade = Number(item.quantidade)
    const precoUnitario = Number(item.preco_unitario)
    const totalDaLinha = Number(item.total)

    const brutoComIva = quantidade * precoUnitario
    const descontoDaLinha = Math.max(0, brutoComIva - totalDaLinha)
    const rateio = somaDosTotais > 0 ? (descontoGlobal * totalDaLinha) / somaDosTotais : 0
    const liquidoComIva = totalDaLinha - rateio

    /*
     * A semântica da v2:
     *   `unitPriceBase` — preço unitário SEM descontos, sem impostos
     *   `unitPrice`     — preço unitário COM descontos, sem impostos
     *
     * O montante da linha (`creditAmount`/`debitAmount`) é o valor líquido, que
     * é `quantidade × unitPrice`. Sem desconto, `unitPrice = unitPriceBase` e a
     * fórmula do E21 (`quantity × unitPriceBase`) verifica-se por construção.
     */
    const unitPriceBase = arredondar(semImposto(precoUnitario), 2)
    const unitPrice = arredondar(semImposto(liquidoComIva / quantidade), 2)
    const montante = arredondar(quantidade * unitPrice, 2)

    const produto = item.lote?.produto

    /*
     * ── Os impostos da linha ─────────────────────────────────────────────────
     *
     * São VÁRIOS, e é essa a forma que a AGT espera: `taxes` é uma lista.
     * Durante muito tempo este mapeamento emitia uma entrada só, sempre IVA, e
     * isso descrevia bem uma papelaria e mal uma loja que venda bebidas.
     *
     * O que decide cada um é diferente, e é isso que os torna independentes:
     *
     *   IVA  — da EMPRESA: regime e taxa (`empresa.regime_iva`, `taxa_iva`)
     *   IEC  — do ARTIGO: a posição pautal (`produtos.classificacao_pautal`)
     *   IS   — do ARTIGO: a verba (`produtos.verba_selo`)
     *
     * Um artigo sem classificação sai só com IVA, exactamente como saía antes —
     * que é o que faz esta mudança ser aditiva e não uma alteração de
     * comportamento para quem não a usa.
     */
    const impostos: Imposto[] = [
      semRegime
        ? {
            taxType: 'IVA',
            taxCountryRegion: 'AO',
            taxCode: CODIGO_ISENTO,
            taxPercentage: 0,
            taxContribution: 0,
            taxExemptionCode: opcoes.codigoIsencao,
          }
        : {
            taxType: 'IVA',
            taxCountryRegion: 'AO',
            taxCode: 'NOR',
            taxPercentage: percentual!,
            taxContribution: arredondar((montante * percentual!) / 100, 2),
          },
      ...impostoEspecialDeConsumo(produto?.classificacao_pautal, montante, avisos),
      ...impostoDeSelo(produto?.verba_selo, montante, quantidade, avisos),
    ]

    return {
      lineNumber: i + 1,
      operationType: tipoDeOperacao,
      /*
       * `GF` e `FG` exigem a data da operação em cada linha — são os dois tipos
       * que cobrem um PERÍODO em vez de um momento. `factura.data_operacao` é o
       * campo que o sistema já guarda para isso; a data de emissão é o recurso
       * quando ele está vazio, e é a aproximação certa: um documento sem data de
       * operação declarada foi emitido no dia da operação.
       */
      ...(exigeDataDeOperacao(documentType)
        ? {
            operationDate: (factura.data_operacao ?? factura.data_emissao).toISODate()!,
          }
        : {}),
      // O número sequencial do produto é o código estável deste sistema; o id é
      // um UUID de 36 caracteres, que caberia nos 60 permitidos mas não diz nada
      // a quem lê a factura.
      productCode:
        produto?.numero !== undefined ? String(produto.numero) : item.lote_produto_id.slice(0, 60),
      productDescription: (produto?.nome ?? 'Artigo').slice(0, 200),
      quantity: quantidade,
      // `venda_itens` não guarda unidade de medida. `UN` é o valor neutro; se
      // vier a existir uma coluna, é aqui que ela entra.
      unitOfMeasure: 'UN',
      unitPriceBase,
      unitPrice,
      creditAmount: montante,
      settlementAmount: arredondar(semImposto(descontoDaLinha + rateio), 2),
      taxes: impostos,
      ...(referenciaDeOrigem
        ? { referenceInfo: { reference: referenciaDeOrigem, reason: definicao.designacao } }
        : {}),
    }
  })

  const netTotal = somar(
    linhas.map((l) => l.creditAmount),
    2
  )
  const taxPayable = somar(
    linhas.flatMap((l) => (l.taxes ?? []).map((t) => t.taxContribution)),
    2
  )
  const grossTotal = arredondar(netTotal + taxPayable, 2)

  /*
   * A conferência que não se pode saltar: o que vamos comunicar bate certo com o
   * que o cliente pagou?
   *
   * Uma diferença de cêntimos é normal (o IVA é extraído linha a linha e
   * arredondado); uma diferença maior significa que alguma coisa nesta tradução
   * não corresponde à realidade da venda — e é preferível comunicar com um aviso
   * gravado do que não comunicar, ou comunicar em silêncio.
   */
  const totalInterno = Number(factura.total)
  if (!montantesIguais(grossTotal, totalInterno, 2)) {
    avisos.push(
      `O total comunicado (${grossTotal.toFixed(2)} Kz) difere do total da factura ${factura.numero} ` +
        `(${totalInterno.toFixed(2)} Kz) em ${Math.abs(grossTotal - totalInterno).toFixed(2)} Kz. ` +
        'Os totais comunicados são somados a partir das linhas, como a AGT exige (E22–E24).'
    )
  }

  if (semRegime) {
    avisos.push(
      `A empresa não está no regime de IVA: as linhas vão isentas (taxCode ${CODIGO_ISENTO}) com o código ${opcoes.codigoIsencao}.`
    )
  }

  const documento: DocumentoParaRegisto = {
    /*
     * `factura.referencia` — a MESMA cadeia que foi impressa no documento.
     *
     * Não se reconstrói aqui a partir de tipo, série e número: haveria duas
     * formas de a escrever, e o dia em que divergissem seria o dia em que a AGT
     * passasse a conhecer o documento por um identificador diferente daquele que
     * o cliente tem na mão.
     */
    documentNo: referencia,
    // `N` sempre. A v2 só admite `N` e `C`, e `C` é o reenvio de um documento
    // que a AGT rejeitou — não é um estado que uma emissão nova possa ter.
    documentStatus: 'N',
    documentDate: factura.data_emissao.toISODate()!,
    documentType,
    ...(opcoes.eacCode ? { eacCode: opcoes.eacCode } : {}),
    // "Timestamp de gravação do registo" — agora, e não a data de emissão: é o
    // instante em que este documento é preparado para ser assinado.
    systemEntryDate: DateTime.now().toISO({ suppressMilliseconds: true })!,
    customerCountry: opcoes.paisDoCliente ?? 'AO',
    customerTaxID: factura.cliente_nif?.trim() || '999999999',
    companyName: (factura.cliente_nome?.trim() || 'Consumidor Final').slice(0, 200),
    lines: linhas,
    documentTotals: { taxPayable, netTotal, grossTotal },
  }

  return { documento, avisos }
}
