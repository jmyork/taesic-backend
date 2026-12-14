import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import RelatoriosRepository from '#repositories/relatorios_repository'
import Vendapagamento from '#models/vendapagamento'
import MetodoPagamento from '#models/metodopagamento'
import { createTenant, createCaixa, createVenda } from '../helpers/fixtures.js'

/**
 * Três números diziam "dinheiro recebido" e não concordavam:
 *  - o relatório por método de pagamento (já só conta dinheiro que entrou);
 *  - `valor_recebido_mes` do dashboard executivo;
 *  - as `entradas` do fluxo de caixa.
 *
 * Os dois últimos somavam TODOS os pagamentos do período — incluindo os desfeitos pelo
 * vendedor (`deleted_at`), os de vendas canceladas (`cancel()` só muda o estado e deixa
 * os pagamentos lá) e os de vendas ainda abertas. Resultado: o mesmo mês mostrava um
 * "recebido" no dashboard e outro, menor, no relatório.
 *
 * A regra é uma só: pagamento não apagado, de venda `fechada` ou `reembolsada`.
 */
test.group('dinheiro recebido — dashboard, fluxo de caixa e relatório concordam', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  /**
   * Um cenário com tudo o que NÃO pode contar, ao lado do que conta:
   *   fechada 1000 (conta) · reembolsada 200 (conta) ·
   *   pagamento desfeito de 400 numa venda fechada · venda cancelada 70 · venda aberta 30
   * Dinheiro que entrou: 1200.
   */
  async function cenario() {
    const { empresa, user, pos } = await createTenant()
    const caixa = await createCaixa(user, pos)
    const metodo = await MetodoPagamento.create({ nome: 'Numerário', empresa_id: empresa.id } as any)
    const pagar = (vendaId: string, valor: number) =>
      Vendapagamento.create({ venda_id: vendaId, metodo_pagamento_id: metodo.id, valor })

    const fechada = await createVenda(caixa, { status: 'fechada', total: 1000 })
    await pagar(fechada.id, 1000)
    const desfeito = await pagar(fechada.id, 400)
    await db.from('vendapagamento').where('id', desfeito.id).update({ deleted_at: new Date() })

    const reembolsada = await createVenda(caixa, { status: 'reembolsada', total: 200 })
    await pagar(reembolsada.id, 200)

    const cancelada = await createVenda(caixa, { status: 'cancelada', total: 70 })
    await pagar(cancelada.id, 70)

    const aberta = await createVenda(caixa, { status: 'aberta', total: 30 })
    await pagar(aberta.id, 30)

    return { empresa }
  }

  test('o dashboard executivo só conta o dinheiro que entrou', async ({ assert }) => {
    const { empresa } = await cenario()

    const dashboard = await new RelatoriosRepository().dashboardExecutivo({
      company_alias: empresa.company_alias,
    })

    // Antes: 1000 + 400 + 200 + 70 + 30 = 1700.
    assert.equal(dashboard.valor_recebido_mes, 1200)
  })

  test('as entradas do fluxo de caixa só contam o dinheiro que entrou', async ({ assert }) => {
    const { empresa } = await cenario()

    const fluxo = await new RelatoriosRepository().fluxoCaixa({ company_alias: empresa.company_alias })

    assert.lengthOf(fluxo, 1)
    assert.equal(fluxo[0].entradas, 1200)
  })

  test('dashboard, fluxo de caixa e relatório por método dão o mesmo total', async ({ assert }) => {
    const { empresa } = await cenario()
    const repo = new RelatoriosRepository()
    const filtro = { company_alias: empresa.company_alias }

    const dashboard = await repo.dashboardExecutivo(filtro)
    const fluxo = await repo.fluxoCaixa(filtro)
    const porMetodo = (await repo.relatorioMetodoPagamento(filtro)) as any[]

    const doFluxo = fluxo.reduce((soma, dia) => soma + dia.entradas, 0)
    const doRelatorio = porMetodo.reduce((soma, m) => soma + Number(m.valor_total), 0)

    assert.equal(dashboard.valor_recebido_mes, 1200)
    assert.equal(doFluxo, 1200)
    assert.equal(doRelatorio, 1200)
  })

  test('o dinheiro de outra empresa não entra em nenhum dos dois', async ({ assert }) => {
    const { empresa } = await cenario()
    // Outra empresa, com o seu próprio dinheiro recebido.
    const outra = await createTenant()
    const caixaOutra = await createCaixa(outra.user, outra.pos)
    const metodoOutra = await MetodoPagamento.create({ nome: 'Numerário', empresa_id: outra.empresa.id } as any)
    const vendaOutra = await createVenda(caixaOutra, { status: 'fechada', total: 5000 })
    await Vendapagamento.create({ venda_id: vendaOutra.id, metodo_pagamento_id: metodoOutra.id, valor: 5000 })

    const repo = new RelatoriosRepository()
    const dashboard = await repo.dashboardExecutivo({ company_alias: empresa.company_alias })
    const fluxo = await repo.fluxoCaixa({ company_alias: empresa.company_alias })

    assert.equal(dashboard.valor_recebido_mes, 1200)
    assert.equal(fluxo[0].entradas, 1200)
  })
})
