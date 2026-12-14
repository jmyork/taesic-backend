import { test } from '@japa/runner'
import vine from '@vinejs/vine'

import {
  classificacaoPautal,
  verbaDeSeloDoArtigo,
} from '../../app/validators/classificacao_fiscal.js'

/**
 * A classificação fiscal do artigo, validada na ENTRADA.
 *
 * ── Porque é que estes testes existem ────────────────────────────────────────
 *
 * Porque uma posição pautal inválida gravada no produto não dá erro nenhum até ao
 * dia da comunicação à AGT — e nessa altura o artigo já foi vendido dezenas de
 * vezes e as facturas já saíram. O que se prova aqui é que o erro aparece a quem
 * cadastra, no momento em que escreve.
 *
 * Os valores são posições e verbas CONCRETAS do anexo publicado, não inventadas:
 * um teste que se limitasse a "aceita uma cadeia qualquer" passaria com a
 * validação desligada.
 */

const validador = vine.compile(
  vine.object({
    classificacao_pautal: classificacaoPautal(),
    verba_selo: verbaDeSeloDoArtigo(),
  })
)

const validar = (dados: Record<string, unknown>) => validador.validate(dados)

test.group('classificação fiscal do artigo', () => {
  test('aceita uma posição pautal que consta da tabela', async ({ assert }) => {
    // 2202.91.00 — cerveja sem álcool, 4% no anexo.
    const saida = await validar({ classificacao_pautal: '2202.91.00' })
    assert.equal(saida.classificacao_pautal, '2202.91.00')
  })

  test('recusa uma posição pautal que não consta', async ({ assert }) => {
    await assert.rejects(async () => validar({ classificacao_pautal: '0000.00.00' }))
  })

  test('a mensagem da recusa fala em português de negócio, sem nomes de campos', async ({
    assert,
  }) => {
    try {
      await validar({ classificacao_pautal: '0000.00.00' })
      assert.fail('devia ter recusado')
    } catch (erro: any) {
      const mensagem = String(erro.messages?.[0]?.message ?? '')

      assert.include(mensagem, 'posição pautal', 'diz o que o campo é, em português')
      assert.include(mensagem, '0000.00.00', 'e repete o valor que foi escrito')
      assert.notInclude(
        mensagem,
        'classificacao_pautal',
        'nunca o nome interno do campo — é a regra do dono do produto'
      )
    }
  })

  test('aceita uma verba de Imposto de Selo aplicável', async ({ assert }) => {
    // Verba 4 — cheques, 100,00 Kz por cada dez.
    const saida = await validar({ verba_selo: '4' })
    assert.equal(saida.verba_selo, '4')
  })

  test('recusa uma verba que não consta da tabela', async ({ assert }) => {
    await assert.rejects(async () => validar({ verba_selo: '999' }))
  })

  test('recusa uma verba que é só título de grupo', async ({ assert }) => {
    /*
     * A verba 2 («Arrendamento e subarrendamento») encima a 2.1 e a 2.2. Aceitá-la
     * deixaria o artigo com uma classificação que na hora de facturar não produz
     * imposto nenhum — e o silêncio faria isso passar por "não tem imposto".
     */
    try {
      await validar({ verba_selo: '2' })
      assert.fail('devia ter recusado a verba de agrupamento')
    } catch (erro: any) {
      const mensagem = String(erro.messages?.[0]?.message ?? '')
      assert.include(mensagem, 'grupo', 'explica que é um título de grupo')
    }

    // A verba que ela agrupa, essa, é aceite.
    const saida = await validar({ verba_selo: '2.1' })
    assert.equal(saida.verba_selo, '2.1')
  })

  test('os dois campos são opcionais — não classificar não é um erro', async ({ assert }) => {
    const saida = await validar({})

    assert.isUndefined(saida.classificacao_pautal)
    assert.isUndefined(saida.verba_selo)
  })
})
