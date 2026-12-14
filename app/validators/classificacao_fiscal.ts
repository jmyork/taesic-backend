import vine from '@vinejs/vine'
import type { FieldContext } from '@vinejs/vine/types'

import { pautaConhecida } from '../../minfin-integration/dominio/taxas_iec.js'
import { verbaDeSelo } from '../../minfin-integration/dominio/taxas_selo.js'

/**
 * As regras que validam a classificação fiscal de um artigo.
 *
 * ── Porque é que se valida na entrada, e não só ao comunicar ─────────────────
 *
 * Porque uma posição pautal inválida gravada no produto só daria erro no dia da
 * comunicação à AGT — depois de o artigo ter sido vendido dezenas de vezes e de
 * as facturas terem saído. Aqui recusa-se no momento em que alguém escreve, com
 * uma mensagem que diz o que fazer.
 *
 * É a regra 4 da secção 4 do CLAUDE.md aplicada a um caso concreto: validação de
 * entrada, no validador, e não como última defesa lá ao fundo.
 *
 * ── As mensagens ────────────────────────────────────────────────────────────
 *
 * Em português, em linguagem de negócio, e sem nomes de campos do sistema. Quem
 * cadastra um produto não sabe o que é `classificacao_pautal` — sabe o que é uma
 * posição pautal, que é o que vem no documento aduaneiro do artigo.
 */

const pautaValida = vine.createRule((valor: unknown, _opcoes: undefined, campo: FieldContext) => {
  if (typeof valor !== 'string' || valor.trim() === '') return

  if (!pautaConhecida(valor)) {
    campo.report(
      `A posição pautal "${valor}" não consta da tabela de Imposto Especial de Consumo publicada pela AGT. ` +
        'Confirme o código no documento aduaneiro do artigo, ou deixe em branco se o artigo não estiver sujeito a este imposto.',
      'pautaValida',
      campo
    )
  }
})

const verbaValida = vine.createRule((valor: unknown, _opcoes: undefined, campo: FieldContext) => {
  if (typeof valor !== 'string' || valor.trim() === '') return

  const verba = verbaDeSelo(valor)

  if (!verba) {
    campo.report(
      `A verba "${valor}" não consta da tabela de Imposto de Selo publicada pela AGT. ` +
        'Deixe em branco se o artigo não estiver sujeito a este imposto.',
      'verbaValida',
      campo
    )
    return
  }

  /*
   * Uma verba de agrupamento («Arrendamento e subarrendamento») encima outras e
   * não é aplicável por si. Aceitá-la aqui deixaria o artigo com uma
   * classificação que, na hora de facturar, não produz imposto nenhum — e o
   * silêncio faria isso passar por "não tem imposto".
   */
  if (verba.taxa === null) {
    campo.report(
      `A verba "${valor}" é um título de grupo na tabela do Imposto de Selo, não uma verba aplicável. ` +
        'Escolha uma das verbas que ela agrupa.',
      'verbaValida',
      campo
    )
  }
})

/** Posição pautal do artigo — opcional; em branco significa "não classificado". */
export const classificacaoPautal = () =>
  vine.string().trim().maxLength(12).use(pautaValida()).optional()

/** Verba do Imposto de Selo do artigo — opcional, com o mesmo significado. */
export const verbaDeSeloDoArtigo = () =>
  vine.string().trim().maxLength(10).use(verbaValida()).optional()
