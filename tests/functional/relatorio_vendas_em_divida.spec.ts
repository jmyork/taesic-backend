import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import testUtils from '@adonisjs/core/services/test_utils'
import FacturaRepository from '#repositories/factura_repository'
import RelatoriosRepository from '#repositories/relatorios_repository'
import { createTenant, createCaixa, createVenda, dadosDeRecebimento } from '../helpers/fixtures.js'

/**
 * O relatório de vendas dizia "Pago" de TODA a venda fechada — e punha "0" em "Por Receber"
 * — porque assumia que fechar uma venda era receber o dinheiro. Há venda a prazo: fecha,
 * é receita, e não pôs um kwanza na caixa.
 *
 * Cada linha do relatório passa a trazer `vencimento_em_divida`: a data limite se a venda
 * deixou uma factura por liquidar, `null` se não deve nada. É a mesma regra do mapa de
 * cobranças (`SQL_TEM_RECIBO`): em dívida é quem tem data de vencimento e não tem recibo
 * por cima. Escrita noutro sítio, divergiria e o relatório cobraria o que já foi pago.
 */
test.group('relatorioVendas — vendas a prazo por liquidar', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  const comoJson = (valor: unknown) => JSON.parse(JSON.stringify(valor))

  async function linhaDa(empresaAlias: string, vendaId: string) {
    const relatorio = comoJson(
      await new RelatoriosRepository().relatorioVendas({ company_alias: empresaAlias, status: 'fechada' })
    )
    return relatorio.vendas.data.find((l: any) => l.id === vendaId)
  }

  test('uma venda a prazo por liquidar traz a data de vencimento', async ({ assert }) => {
    const { empresa, user, pos } = await createTenant()
    const caixa = await createCaixa(user, pos)
    const venda = await createVenda(caixa, { status: 'fechada', total: 10000 })
    await new FacturaRepository().emitir({
      company_alias: empresa.company_alias,
      tipo: 'Factura',
      venda_id: venda.id,
      data_vencimento: DateTime.now().plus({ days: 30 }).toJSDate(),
    })

    const linha = await linhaDa(empresa.company_alias, venda.id)

    assert.isNotNull(linha.vencimento_em_divida)
    assert.isDefined(linha.vencimento_em_divida)
  })

  test('uma venda paga no acto (factura-recibo) não deve nada', async ({ assert }) => {
    const { empresa, user, pos } = await createTenant()
    const caixa = await createCaixa(user, pos)
    const venda = await createVenda(caixa, { status: 'fechada', total: 5000 })
    await new FacturaRepository().emitir({
      company_alias: empresa.company_alias,
      tipo: 'Factura-Recibo',
      venda_id: venda.id,
    })

    const linha = await linhaDa(empresa.company_alias, venda.id)

    assert.isNull(linha.vencimento_em_divida)
  })

  test('depois de o cliente pagar (recibo), a venda deixa de dever', async ({ assert }) => {
    const { empresa, user, pos } = await createTenant()
    const caixa = await createCaixa(user, pos)
    const venda = await createVenda(caixa, { status: 'fechada', total: 10000 })
    const repo = new FacturaRepository()
    const factura = await repo.emitir({
      company_alias: empresa.company_alias,
      tipo: 'Factura',
      venda_id: venda.id,
      data_vencimento: DateTime.now().plus({ days: 30 }).toJSDate(),
    })

    await repo.confirmarRecebimento({
      id: factura.id,
      company_alias: empresa.company_alias,
      ...(await dadosDeRecebimento(empresa, user)),
    })

    const linha = await linhaDa(empresa.company_alias, venda.id)
    assert.isNull(linha.vencimento_em_divida)
  })

  test('uma venda sem documento nenhum não deve nada', async ({ assert }) => {
    const { empresa, user, pos } = await createTenant()
    const caixa = await createCaixa(user, pos)
    const venda = await createVenda(caixa, { status: 'fechada', total: 100 })

    const linha = await linhaDa(empresa.company_alias, venda.id)

    assert.isNull(linha.vencimento_em_divida)
  })
})
