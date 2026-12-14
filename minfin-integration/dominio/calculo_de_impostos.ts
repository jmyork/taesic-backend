/**
 * O cálculo dos impostos que dependem do ARTIGO.
 *
 * ── Porque é que isto não vive no mapeamento ─────────────────────────────────
 *
 * Viveu lá durante meia hora, e foi o simulador que mostrou que era o sítio
 * errado: importar o mapeamento arrasta os models do Adonis, e os cenários correm
 * sem a aplicação arrancada. O erro (`Cannot read properties of undefined
 * (reading 'booted')`) não fala de impostos nem de camadas, mas o que ele diz é
 * isso mesmo — estas funções são PURAS e não têm nada que depender de uma base de
 * dados para poderem ser exercitadas.
 *
 * Aqui dependem só das tabelas publicadas e do arredondamento. É o que permite
 * prová-las com valores concretos do anexo, sem ligar a nada.
 *
 * ── A divisão que estas funções materializam ─────────────────────────────────
 *
 *   IVA  — da EMPRESA: regime e taxa. Fica no mapeamento, ao lado da empresa.
 *   IEC  — do ARTIGO: a posição pautal (`produtos.classificacao_pautal`)
 *   IS   — do ARTIGO: a verba (`produtos.verba_selo`)
 *
 * Na mesma factura da mesma loja, uma cerveja paga Imposto Especial de Consumo e
 * um caderno não. É por isso que estes dois não podem sair de uma definição da
 * empresa, como o IVA sai.
 */

import type { Imposto } from '../contratos/contratos.js'
import { arredondar } from '../validacao/formatos.js'
import { taxaIec } from './taxas_iec.js'
import { verbaDeSelo } from './taxas_selo.js'

/* ────────────────────────────────────────────────────────────────────────────
 * Os impostos do ARTIGO
 *
 * O IVA é do emissor e vive na função principal, ao lado do regime da empresa.
 * Estes dois dependem do que se está a vender, e por isso ficam aqui: recebem a
 * classificação gravada no produto e devolvem zero ou uma entrada de imposto.
 *
 * Devolvem uma LISTA e não um valor anulável para o chamador poder espalhá-las
 * com `...` sem filtrar nada — «este artigo não tem IEC» é uma lista vazia, e
 * lista vazia não precisa de tratamento especial em lado nenhum.
 * ────────────────────────────────────────────────────────────────────────── */

/**
 * Imposto Especial de Consumo, a partir da posição pautal do artigo.
 *
 * ── Sobre que valor incide ───────────────────────────────────────────────────
 *
 * Sobre o montante LÍQUIDO da linha, o mesmo de que o IVA parte. Não é escolha
 * arbitrária: a tabela publicada dá as 117 posições em PERCENTAGEM, e uma
 * percentagem só pode incidir sobre um valor. A coluna "Unidade de Medida" do
 * anexo descreve a unidade do produto (litro, quilograma) — se o imposto fosse
 * apurado por unidade, a coluna da taxa traria kwanzas e não `%`.
 *
 * ── O que acontece com uma pauta desconhecida ────────────────────────────────
 *
 * Fica um AVISO e a linha vai sem IEC. Não se inventa taxa nenhuma, e também não
 * se trata como isenção: uma posição que não consta da tabela é um erro de
 * cadastro, e o aviso é o que o põe à frente de quem o pode corrigir.
 */
export function impostoEspecialDeConsumo(
  pauta: string | null | undefined,
  montante: number,
  avisos: string[]
): Imposto[] {
  if (!pauta) return []

  const taxa = taxaIec(pauta)
  if (!taxa) {
    avisos.push(
      `A posição pautal "${pauta}" não consta da tabela de IEC publicada pela AGT. ` +
        'A linha vai sem Imposto Especial de Consumo — confirme o cadastro do artigo.'
    )
    return []
  }

  return [
    {
      taxType: 'IEC',
      taxCountryRegion: 'AO',
      taxCode: taxa.pauta,
      taxPercentage: taxa.percentagem,
      taxContribution: arredondar((montante * taxa.percentagem) / 100, 2),
    },
  ]
}

/**
 * Imposto de Selo, a partir da verba do artigo.
 *
 * ── Duas naturezas, e por isso dois campos diferentes ────────────────────────
 *
 * Há verbas percentuais (sobre o valor do acto) e verbas de MONTANTE FIXO em
 * kwanzas. O contrato da AGT tem um campo para cada — `taxPercentage` e
 * `taxAmount` — e usar o primeiro para as duas daria zero em todas as fixas, que
 * são quase metade da tabela.
 *
 * ── A multiplicação pela quantidade, e a sua ressalva ────────────────────────
 *
 * Numa verba fixa, `taxAmount` é o valor unitário publicado e o imposto da linha
 * é esse valor vezes a quantidade: uma linha com trinta unidades paga mais do que
 * uma com uma, e é isso que `taxContribution` («imposto calculado desta linha»)
 * quer dizer.
 *
 * ⚠️ A ressalva está nas verbas cuja base já é um múltiplo — «Cheques de qualquer
 * natureza, **por cada dez**». Aí a quantidade que multiplica tem de ser a de
 * dezenas, não a de cheques, e isso é uma decisão de quem cadastra o artigo: o
 * software não tem como saber se «quantidade 30» são trinta cheques ou trinta
 * livros. Registado em DIVERGENCIAS.md, #D-04.
 *
 * ── Linha de agrupamento ─────────────────────────────────────────────────────
 *
 * As verbas como a `2` («Arrendamento e subarrendamento») encimam outras e não
 * são aplicáveis por si. Ficam com `taxa: null` na tabela e são recusadas aqui
 * com um aviso — cobrar zero em silêncio seria pior do que não cobrar nada com
 * explicação.
 */
export function impostoDeSelo(
  verba: string | null | undefined,
  montante: number,
  quantidade: number,
  avisos: string[]
): Imposto[] {
  if (!verba) return []

  const encontrada = verbaDeSelo(verba)
  if (!encontrada) {
    avisos.push(
      `A verba de Imposto de Selo "${verba}" não consta da tabela publicada pela AGT. ` +
        'A linha vai sem Imposto de Selo — confirme o cadastro do artigo.'
    )
    return []
  }

  if (encontrada.taxa === null) {
    avisos.push(
      `A verba "${verba}" (${encontrada.descricao}) é uma linha de agrupamento da tabela, ` +
        'não uma verba aplicável. Escolha uma das verbas que ela encima.'
    )
    return []
  }

  if (encontrada.taxa.tipo === 'percentagem') {
    return [
      {
        taxType: 'IS',
        taxCountryRegion: 'AO',
        taxCode: encontrada.verba,
        taxPercentage: encontrada.taxa.valor,
        taxContribution: arredondar((montante * encontrada.taxa.valor) / 100, 2),
      },
    ]
  }

  if (encontrada.taxa.tipo === 'fixo') {
    return [
      {
        taxType: 'IS',
        taxCountryRegion: 'AO',
        taxCode: encontrada.verba,
        taxAmount: encontrada.taxa.kwanzas,
        taxContribution: arredondar(encontrada.taxa.kwanzas * quantidade, 2),
      },
    ]
  }

  // Verba publicada em texto (remissão, caso com condição): não é calculável sem
  // uma leitura jurídica, e adivinhar um número aqui seria o pior dos resultados.
  avisos.push(
    `A verba "${verba}" tem a taxa publicada em texto ("${encontrada.taxa.texto}") e não ` +
      'como número. A linha vai sem Imposto de Selo.'
  )
  return []
}
