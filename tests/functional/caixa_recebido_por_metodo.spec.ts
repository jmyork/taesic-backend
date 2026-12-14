import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import CaixaRepository from '#repositories/caixa_repository'
import CaixaService from '#services/caixa_service'
import Vendapagamento from '#models/vendapagamento'
import MetodoPagamento from '#models/metodopagamento'
import { createTenant, createUser, createCaixa, createVenda } from '../helpers/fixtures.js'

/**
 * "Tem que ser possível ver no caixa o dinheiro que entrou via TPA e em mão."
 *
 * A caixa só dizia UM número (`total_caixa`): o saldo inicial mais tudo o que entrou, sem
 * dizer por onde. Quem fecha o dia precisa de saber quanto está na gaveta em notas e
 * quanto passou pelo TPA. Cada caixa passa a trazer `recebido_por_metodo`.
 *
 * Os métodos vêm de `metodopagamento` (por empresa) — "Numerário" numa empresa pode
 * chamar-se "Dinheiro" noutra, e "TPA" noutra ainda —, nunca de uma lista fixa.
 *
 * O critério de "recebido" é o mesmo do relatório por método e do dashboard (pagamento
 * não apagado, de venda fechada ou reembolsada), para a caixa e os relatórios nunca
 * darem números diferentes para o mesmo dinheiro.
 */
test.group('caixa — dinheiro recebido por método de pagamento', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  async function metodo(empresaId: string, nome: string) {
    return MetodoPagamento.create({ nome, empresa_id: empresaId } as any)
  }

  async function pagar(vendaId: string, metodoId: string, valor: number) {
    return Vendapagamento.create({ venda_id: vendaId, metodo_pagamento_id: metodoId, valor })
  }

  /** Serializa como a API (é o JSON que o ecrã recebe, não o objecto em memória). */
  const comoJson = (valor: unknown) => JSON.parse(JSON.stringify(valor))

  test('cada caixa traz o que entrou em cada método, do maior para o menor', async ({ assert }) => {
    const { empresa, user, pos } = await createTenant()
    const caixa = await createCaixa(user, pos)
    const numerario = await metodo(empresa.id, 'Numerário')
    const tpa = await metodo(empresa.id, 'TPA')

    const v1 = await createVenda(caixa, { status: 'fechada', total: 1500 })
    await pagar(v1.id, numerario.id, 1000)
    await pagar(v1.id, tpa.id, 500)
    const v2 = await createVenda(caixa, { status: 'fechada', total: 300 })
    await pagar(v2.id, tpa.id, 300)

    const pagina = comoJson(
      await new CaixaRepository().paginate(1, 20, { company_alias: empresa.company_alias })
    )
    const linha = pagina.data.find((c: any) => c.id === caixa.id)

    assert.lengthOf(linha.recebido_por_metodo, 2)
    // Ordenado por valor: o método por onde mais entrou vem primeiro (Numerário 1000, depois TPA 800).
    assert.equal(linha.recebido_por_metodo[0].metodo_pagamento_id, numerario.id)
    assert.equal(linha.recebido_por_metodo[0].metodo_pagamento_nome, 'Numerário')
    assert.strictEqual(linha.recebido_por_metodo[0].valor_total, 1000)
    assert.strictEqual(linha.recebido_por_metodo[0].pagamentos_quantidade, 1)
    assert.equal(linha.recebido_por_metodo[1].metodo_pagamento_nome, 'TPA')
    assert.strictEqual(linha.recebido_por_metodo[1].valor_total, 800)
    assert.strictEqual(linha.recebido_por_metodo[1].pagamentos_quantidade, 2)
  })

  test('só conta dinheiro que entrou: sem pagamentos apagados, nem vendas canceladas ou abertas', async ({
    assert,
  }) => {
    const { empresa, user, pos } = await createTenant()
    const caixa = await createCaixa(user, pos)
    const numerario = await metodo(empresa.id, 'Numerário')

    const fechada = await createVenda(caixa, { status: 'fechada', total: 1000 })
    await pagar(fechada.id, numerario.id, 1000)
    const engano = await pagar(fechada.id, numerario.id, 400)
    await db.from('vendapagamento').where('id', engano.id).update({ deleted_at: new Date() })

    const cancelada = await createVenda(caixa, { status: 'cancelada', total: 70 })
    await pagar(cancelada.id, numerario.id, 70)
    const aberta = await createVenda(caixa, { status: 'aberta', total: 30 })
    await pagar(aberta.id, numerario.id, 30)

    const pagina = comoJson(
      await new CaixaRepository().paginate(1, 20, { company_alias: empresa.company_alias })
    )
    const linha = pagina.data.find((c: any) => c.id === caixa.id)

    assert.lengthOf(linha.recebido_por_metodo, 1)
    assert.strictEqual(linha.recebido_por_metodo[0].valor_total, 1000)
  })

  test('uma venda a prazo não pôs dinheiro nenhum na caixa — não aparece em método nenhum', async ({ assert }) => {
    const { empresa, user, pos } = await createTenant()
    const caixa = await createCaixa(user, pos)
    await metodo(empresa.id, 'Numerário')

    // Fechada, de valor, e sem um único pagamento: é isto uma venda a crédito.
    await createVenda(caixa, { status: 'fechada', total: 5000 })

    const pagina = comoJson(
      await new CaixaRepository().paginate(1, 20, { company_alias: empresa.company_alias })
    )
    const linha = pagina.data.find((c: any) => c.id === caixa.id)

    assert.deepEqual(linha.recebido_por_metodo, [])
  })

  test('uma caixa sem pagamentos traz a lista vazia, não o campo em falta', async ({ assert }) => {
    const { empresa, user, pos } = await createTenant()
    const caixa = await createCaixa(user, pos)

    const pagina = comoJson(
      await new CaixaRepository().paginate(1, 20, { company_alias: empresa.company_alias })
    )
    const linha = pagina.data.find((c: any) => c.id === caixa.id)

    assert.isArray(linha.recebido_por_metodo)
    assert.lengthOf(linha.recebido_por_metodo, 0)
  })

  test('duas caixas na mesma página não misturam o dinheiro uma da outra', async ({ assert }) => {
    const { empresa, user, pos } = await createTenant()
    const outro = await createUser(empresa, ['Vendedor'])
    const caixaA = await createCaixa(user, pos)
    const caixaB = await createCaixa(outro, pos)
    const numerario = await metodo(empresa.id, 'Numerário')
    const tpa = await metodo(empresa.id, 'TPA')

    const vendaA = await createVenda(caixaA, { status: 'fechada', total: 200 })
    await pagar(vendaA.id, numerario.id, 200)
    const vendaB = await createVenda(caixaB, { status: 'fechada', total: 900 })
    await pagar(vendaB.id, tpa.id, 900)

    const pagina = comoJson(
      await new CaixaRepository().paginate(1, 20, { company_alias: empresa.company_alias })
    )
    const a = pagina.data.find((c: any) => c.id === caixaA.id)
    const b = pagina.data.find((c: any) => c.id === caixaB.id)

    assert.lengthOf(a.recebido_por_metodo, 1)
    assert.equal(a.recebido_por_metodo[0].metodo_pagamento_nome, 'Numerário')
    assert.strictEqual(a.recebido_por_metodo[0].valor_total, 200)
    assert.lengthOf(b.recebido_por_metodo, 1)
    assert.equal(b.recebido_por_metodo[0].metodo_pagamento_nome, 'TPA')
    assert.strictEqual(b.recebido_por_metodo[0].valor_total, 900)
  })

  test('o total do método é exacto em casas decimais (0,1 + 0,2 = 0,3)', async ({ assert }) => {
    const { empresa, user, pos } = await createTenant()
    const caixa = await createCaixa(user, pos)
    const numerario = await metodo(empresa.id, 'Numerário')
    const v1 = await createVenda(caixa, { status: 'fechada', total: 0.1 })
    await pagar(v1.id, numerario.id, 0.1)
    const v2 = await createVenda(caixa, { status: 'fechada', total: 0.2 })
    await pagar(v2.id, numerario.id, 0.2)

    const pagina = comoJson(
      await new CaixaRepository().paginate(1, 20, { company_alias: empresa.company_alias })
    )
    const linha = pagina.data.find((c: any) => c.id === caixa.id)

    assert.strictEqual(linha.recebido_por_metodo[0].valor_total, 0.3)
  })

  test('a caixa do próprio utilizador (caixas/meu) também traz o recebido por método', async ({ assert }) => {
    const { empresa, user, pos } = await createTenant()
    const caixa = await createCaixa(user, pos)
    const numerario = await metodo(empresa.id, 'Numerário')
    const venda = await createVenda(caixa, { status: 'fechada', total: 450 })
    await pagar(venda.id, numerario.id, 450)

    const pagina = comoJson(await new CaixaRepository().listByUser(user.id))
    const linha = pagina.data.find((c: any) => c.id === caixa.id)

    assert.strictEqual(linha.recebido_por_metodo[0].valor_total, 450)
  })

  test('ver uma caixa (show) também traz o recebido por método', async ({ assert }) => {
    const { empresa, user, pos } = await createTenant()
    const caixa = await createCaixa(user, pos)
    const tpa = await metodo(empresa.id, 'TPA')
    const venda = await createVenda(caixa, { status: 'fechada', total: 700 })
    await pagar(venda.id, tpa.id, 700)

    const visto = comoJson(await new CaixaService().show(caixa.id))

    assert.equal(visto.recebido_por_metodo[0].metodo_pagamento_nome, 'TPA')
    assert.strictEqual(visto.recebido_por_metodo[0].valor_total, 700)
  })

  test('ver uma caixa pelo id não funciona a partir de outra empresa', async ({ assert }) => {
    const { empresa, user, pos } = await createTenant()
    const caixa = await createCaixa(user, pos)
    const outra = await createTenant()

    // Antes, o `show` ignorava a empresa: bastava saber o id para ler a caixa de outro — e
    // agora a caixa traz o que cada método recebeu.
    await assert.rejects(() => new CaixaService().show(caixa.id, outra.empresa.company_alias))

    const propria = await new CaixaService().show(caixa.id, empresa.company_alias)
    assert.equal(propria.id, caixa.id)
  })

  test('o dinheiro de outra empresa, mesmo com o método com o mesmo nome, não entra', async ({ assert }) => {
    const { empresa, user, pos } = await createTenant()
    const caixa = await createCaixa(user, pos)
    const numerario = await metodo(empresa.id, 'Numerário')
    const venda = await createVenda(caixa, { status: 'fechada', total: 100 })
    await pagar(venda.id, numerario.id, 100)

    const outra = await createTenant()
    const caixaOutra = await createCaixa(outra.user, outra.pos)
    const numerarioOutra = await metodo(outra.empresa.id, 'Numerário')
    const vendaOutra = await createVenda(caixaOutra, { status: 'fechada', total: 9000 })
    await pagar(vendaOutra.id, numerarioOutra.id, 9000)

    const pagina = comoJson(
      await new CaixaRepository().paginate(1, 20, { company_alias: empresa.company_alias })
    )

    assert.lengthOf(pagina.data, 1)
    assert.strictEqual(pagina.data[0].recebido_por_metodo[0].valor_total, 100)
  })
})
