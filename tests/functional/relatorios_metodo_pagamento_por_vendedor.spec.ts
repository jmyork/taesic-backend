import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import RelatoriosRepository from '#repositories/relatorios_repository'
import Vendapagamento from '#models/vendapagamento'
import MetodoPagamento from '#models/metodopagamento'
import { createTenant, createUser, createCaixa, createVenda, createEmpresa, createPos } from '../helpers/fixtures.js'

/**
 * "Não consigo ver no relatório quanto cada vendedor fez com dinheiro em espécie e nem
 * por outras vias."
 *
 * O relatório por método de pagamento só dava o total de cada método — sem dizer QUEM
 * recebeu. `relatorioMetodoPagamento` passou a trazer, em cada método, `por_vendedor`
 * (o vendedor é o dono da caixa em que a venda se fez, como em `topVendedores`).
 *
 * A mesma passagem corrigiu o que tornava o número por vendedor enganoso — e que já
 * enganava o total:
 *  - **pagamentos apagados contavam.** Um vendedor pode desfazer um pagamento enquanto a
 *    venda está aberta (`vendapagamento_correccao`); o relatório continuava a somá-lo.
 *  - **pagamentos de vendas canceladas contavam.** `cancel()` só muda o estado da venda,
 *    deixa os pagamentos lá — o dinheiro nunca entrou.
 *  - **pagamentos de vendas ainda abertas contavam**, antes de a venda fechar.
 * `reembolsada` fica DENTRO: o dinheiro entrou e a devolução é outro movimento (mesma
 * convenção de `caixa.total_vendas`, que soma `fechada` + `reembolsada`).
 */
test.group('relatorioMetodoPagamento — por vendedor', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  async function metodo(empresaId: string, nome: string) {
    return MetodoPagamento.create({ nome, empresa_id: empresaId } as any)
  }

  async function pagar(vendaId: string, metodoId: string, valor: number) {
    return Vendapagamento.create({ venda_id: vendaId, metodo_pagamento_id: metodoId, valor })
  }

  test('cada método traz o valor recebido por cada vendedor (espécie e outras vias)', async ({ assert }) => {
    const { empresa, user: ana, pos } = await createTenant()
    const bruno = await createUser(empresa, ['Vendedor'])
    const caixaAna = await createCaixa(ana, pos)
    const caixaBruno = await createCaixa(bruno, pos)

    const especie = await metodo(empresa.id, 'Numerário')
    const transferencia = await metodo(empresa.id, 'Transferência')

    const v1 = await createVenda(caixaAna, { status: 'fechada', total: 1500 })
    await pagar(v1.id, especie.id, 1000)
    await pagar(v1.id, transferencia.id, 500)
    const v2 = await createVenda(caixaBruno, { status: 'fechada', total: 300 })
    await pagar(v2.id, especie.id, 300)

    const relatorio = (await new RelatoriosRepository().relatorioMetodoPagamento({
      company_alias: empresa.company_alias,
    })) as any[]

    const linhaEspecie = relatorio.find((r) => r.metodo_pagamento_id === especie.id)
    assert.equal(Number(linhaEspecie.valor_total), 1300)
    assert.lengthOf(linhaEspecie.por_vendedor, 2)
    const daAna = linhaEspecie.por_vendedor.find((v: any) => v.user_id === ana.id)
    const doBruno = linhaEspecie.por_vendedor.find((v: any) => v.user_id === bruno.id)
    assert.equal(Number(daAna.valor_total), 1000)
    assert.equal(Number(doBruno.valor_total), 300)
    assert.equal(daAna.user_nome, ana.username)
    // Ordenados por valor: quem mais recebeu em espécie vem primeiro.
    assert.equal(linhaEspecie.por_vendedor[0].user_id, ana.id)

    const linhaTransf = relatorio.find((r) => r.metodo_pagamento_id === transferencia.id)
    assert.equal(Number(linhaTransf.valor_total), 500)
    assert.lengthOf(linhaTransf.por_vendedor, 1)
    assert.equal(linhaTransf.por_vendedor[0].user_id, ana.id)
  })

  test('o total do método é a soma exacta dos vendedores, em casas decimais', async ({ assert }) => {
    const { empresa, user: ana, pos } = await createTenant()
    const bruno = await createUser(empresa, ['Vendedor'])
    const especie = await metodo(empresa.id, 'Numerário')

    const v1 = await createVenda(await createCaixa(ana, pos), { status: 'fechada', total: 0.1 })
    await pagar(v1.id, especie.id, 0.1)
    const v2 = await createVenda(await createCaixa(bruno, pos), { status: 'fechada', total: 0.2 })
    await pagar(v2.id, especie.id, 0.2)

    const relatorio = (await new RelatoriosRepository().relatorioMetodoPagamento({
      company_alias: empresa.company_alias,
    })) as any[]

    // 0.1 + 0.2 em vírgula flutuante dá 0.30000000000000004 — um relatório financeiro
    // não pode mostrar isso, nem sequer dentro do JSON.
    assert.strictEqual(Number(relatorio[0].valor_total), 0.3)
  })

  test('um pagamento apagado (desfeito pelo vendedor) não conta', async ({ assert }) => {
    const { empresa, user, pos } = await createTenant()
    const caixa = await createCaixa(user, pos)
    const especie = await metodo(empresa.id, 'Numerário')
    const venda = await createVenda(caixa, { status: 'fechada', total: 1000 })

    await pagar(venda.id, especie.id, 1000)
    const engano = await pagar(venda.id, especie.id, 400)
    await db.from('vendapagamento').where('id', engano.id).update({ deleted_at: new Date() })

    const relatorio = (await new RelatoriosRepository().relatorioMetodoPagamento({
      company_alias: empresa.company_alias,
    })) as any[]
    const linha = relatorio.find((r) => r.metodo_pagamento_id === especie.id)

    assert.equal(Number(linha.valor_total), 1000)
    assert.equal(Number(linha.pagamentos_quantidade), 1)
    assert.equal(Number(linha.por_vendedor[0].valor_total), 1000)
  })

  test('só conta o dinheiro de vendas fechadas ou reembolsadas — não de abertas nem canceladas', async ({ assert }) => {
    const { empresa, user, pos } = await createTenant()
    const caixa = await createCaixa(user, pos)
    const especie = await metodo(empresa.id, 'Numerário')

    for (const [status, valor] of [
      ['fechada', 100],
      ['reembolsada', 20],
      ['aberta', 7000],
      ['cancelada', 9000],
    ] as const) {
      const venda = await createVenda(caixa, { status, total: valor })
      await pagar(venda.id, especie.id, valor)
    }

    const relatorio = (await new RelatoriosRepository().relatorioMetodoPagamento({
      company_alias: empresa.company_alias,
    })) as any[]
    const linha = relatorio.find((r) => r.metodo_pagamento_id === especie.id)

    assert.equal(Number(linha.valor_total), 120)
    assert.equal(Number(linha.pagamentos_quantidade), 2)
  })

  test('o filtro user_id mostra só esse vendedor', async ({ assert }) => {
    const { empresa, user: ana, pos } = await createTenant()
    const bruno = await createUser(empresa, ['Vendedor'])
    const especie = await metodo(empresa.id, 'Numerário')

    const v1 = await createVenda(await createCaixa(ana, pos), { status: 'fechada', total: 1000 })
    await pagar(v1.id, especie.id, 1000)
    const v2 = await createVenda(await createCaixa(bruno, pos), { status: 'fechada', total: 300 })
    await pagar(v2.id, especie.id, 300)

    const relatorio = (await new RelatoriosRepository().relatorioMetodoPagamento({
      company_alias: empresa.company_alias,
      user_id: bruno.id,
    })) as any[]
    const linha = relatorio.find((r) => r.metodo_pagamento_id === especie.id)

    assert.equal(Number(linha.valor_total), 300)
    assert.lengthOf(linha.por_vendedor, 1)
    assert.equal(linha.por_vendedor[0].user_id, bruno.id)
  })

  test('um pagamento de fora do período não conta', async ({ assert }) => {
    const { empresa, user, pos } = await createTenant()
    const caixa = await createCaixa(user, pos)
    const especie = await metodo(empresa.id, 'Numerário')
    const venda = await createVenda(caixa, { status: 'fechada', total: 1000 })

    await pagar(venda.id, especie.id, 600)
    const antigo = await pagar(venda.id, especie.id, 400)
    const haUmAno = new Date()
    haUmAno.setFullYear(haUmAno.getFullYear() - 1)
    await db.from('vendapagamento').where('id', antigo.id).update({ created_at: haUmAno })

    const relatorio = (await new RelatoriosRepository().relatorioMetodoPagamento({
      company_alias: empresa.company_alias,
    })) as any[]
    const linha = relatorio.find((r) => r.metodo_pagamento_id === especie.id)

    assert.equal(Number(linha.valor_total), 600)
  })

  test('não mistura vendedores nem pagamentos de outra empresa', async ({ assert }) => {
    const { empresa, user, pos } = await createTenant()
    const outra = await createEmpresa()
    const outroUser = await createUser(outra, ['Vendedor'])
    const outroPos = await createPos(outra)

    const nossoMetodo = await metodo(empresa.id, 'Numerário')
    const deles = await metodo(outra.id, 'Numerário')

    const v1 = await createVenda(await createCaixa(user, pos), { status: 'fechada', total: 100 })
    await pagar(v1.id, nossoMetodo.id, 100)
    const v2 = await createVenda(await createCaixa(outroUser, outroPos), { status: 'fechada', total: 5000 })
    await pagar(v2.id, deles.id, 5000)

    const relatorio = (await new RelatoriosRepository().relatorioMetodoPagamento({
      company_alias: empresa.company_alias,
    })) as any[]

    assert.lengthOf(relatorio, 1)
    assert.equal(Number(relatorio[0].valor_total), 100)
    assert.lengthOf(relatorio[0].por_vendedor, 1)
    assert.equal(relatorio[0].por_vendedor[0].user_id, user.id)
  })
})
