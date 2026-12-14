import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'

import FacturaRepository from '#repositories/factura_repository'
import CaixaRepository from '#repositories/caixa_repository'
import RelatoriosRepository from '#repositories/relatorios_repository'
import Caixa from '#models/caixa'
import Vendapagamento from '#models/vendapagamento'
import MetodoPagamento from '#models/metodopagamento'
import Factura from '#models/faturacao/factura'
import Vendas from '#models/faturacao/vendas'
import DocumentoJaPagoException from '#exceptions/documento_ja_pago_exception'
import RecebimentoSemCaixaAbertaException from '#exceptions/recebimento_sem_caixa_aberta_exception'
import MetodoPagamentoInvalidoException from '#exceptions/metodo_pagamento_invalido_exception'
import RecebimentoSemVendaException from '#exceptions/recebimento_sem_venda_exception'
import { ConfirmarRecebimentoValidator } from '#validators/factura_validator'
import { createTenant, createUser, createCaixa, createVenda } from '../helpers/fixtures.js'

/**
 * Receber uma venda a prazo: o método de pagamento e a caixa.
 *
 * ── O que faltava ────────────────────────────────────────────────────────────
 *
 * `confirmarRecebimento` só emitia o Recibo. Não registava como o cliente pagou, nem em que
 * caixa o dinheiro entrou — e a venda a prazo fecha SEM pagamento, por isso esse dinheiro era
 * invisível em tudo: no que a caixa diz ter entrado por TPA e em mão, no relatório por método,
 * no dashboard e no fluxo de caixa. A empresa cobrava e os números não se mexiam.
 *
 * ── A regra ──────────────────────────────────────────────────────────────────
 *
 * Receber pede o método de pagamento e entra na caixa que quem recebe tem ABERTA nesse momento
 * — não na caixa onde a venda foi feita, que semanas depois já fechou há muito.
 */

const hoje = () => DateTime.now().plus({ days: 30 }).toJSDate()

async function cenario(total = 10000) {
  const { empresa, user: admin, pos } = await createTenant()
  const vendedor = await createUser(empresa, ['Vendedor'])

  // A caixa onde a venda a prazo foi feita — dias depois já está fechada.
  const caixaDaVenda = await createCaixa(vendedor, pos)
  const venda = await createVenda(caixaDaVenda, { status: 'fechada', total })

  const repo = new FacturaRepository()
  const factura = await repo.emitir({
    company_alias: empresa.company_alias,
    tipo: 'Factura',
    venda_id: venda.id,
    data_vencimento: hoje(),
  })

  caixaDaVenda.status = 'Fechado'
  await caixaDaVenda.save()

  // A caixa de quem vai receber, aberta com troco.
  const caixaAberta = await createCaixa(admin, pos, { valor_inicial: 500 })

  const tpa = await MetodoPagamento.create({ nome: 'TPA', empresa_id: empresa.id } as any)
  const numerario = await MetodoPagamento.create({ nome: 'Numerário', empresa_id: empresa.id } as any)

  const receber = (extra: Record<string, unknown> = {}) =>
    repo.confirmarRecebimento({
      id: factura.id,
      company_alias: empresa.company_alias,
      emitido_por_user_id: admin.id,
      metodo_pagamento_id: tpa.id,
      ...extra,
    } as any)

  return { empresa, admin, vendedor, pos, caixaDaVenda, caixaAberta, venda, factura, tpa, numerario, repo, receber }
}

const pagamentosDa = (vendaId: string) =>
  Vendapagamento.query().where('venda_id', vendaId).whereNull('deleted_at')

test.group('receber a prazo — método e caixa', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('o recebimento regista o pagamento, com o método, na caixa aberta de quem recebe', async ({
    assert,
  }) => {
    const c = await cenario(10000)

    const recibo = await c.receber()

    assert.equal(recibo.tipo, 'Recibo')
    assert.equal(Number(recibo.total), 10000)

    const pagamentos = await pagamentosDa(c.venda.id)
    assert.lengthOf(pagamentos, 1)
    assert.equal(Number(pagamentos[0].valor), 10000)
    assert.equal(pagamentos[0].metodo_pagamento_id, c.tpa.id)
    assert.equal(pagamentos[0].caixa_id, c.caixaAberta.id, 'entra na caixa aberta, não na da venda')
  })

  test('a caixa de quem recebe sobe; a caixa onde a venda foi feita não', async ({ assert }) => {
    const c = await cenario(10000)

    await c.receber()

    const aberta = await Caixa.findOrFail(c.caixaAberta.id)
    assert.equal(Number(aberta.total_caixa), 500 + 10000, 'troco inicial + o que entrou')

    // A caixa antiga fechou com a sua conta feita; recalculá-la agora não pode puxar dinheiro
    // que só entrou hoje, noutra gaveta.
    await new CaixaRepository().recalcularTotais(c.caixaDaVenda.id)
    const antiga = await Caixa.findOrFail(c.caixaDaVenda.id)
    assert.equal(Number(antiga.total_caixa), 0)
    assert.equal(Number(antiga.total_vendas), 10000, 'a venda continua a ser dela, só o dinheiro não')
  })

  test('a caixa mostra o recebimento no método por onde entrou', async ({ assert }) => {
    const c = await cenario(10000)

    // Uma venda paga no acto, em numerário, na caixa antiga.
    const noActo = await createVenda(c.caixaDaVenda, { status: 'fechada', total: 3000 })
    await Vendapagamento.create({
      venda_id: noActo.id,
      metodo_pagamento_id: c.numerario.id,
      valor: 3000,
    })

    await c.receber()

    const caixas = await new CaixaRepository().anexarRecebidoPorMetodo([
      await Caixa.findOrFail(c.caixaAberta.id),
      await Caixa.findOrFail(c.caixaDaVenda.id),
    ])
    const porMetodo = (id: string) =>
      (caixas.find((x) => x.id === id)!.$extras.recebido_por_metodo as any[]).map((m) => [
        m.metodo_pagamento_nome,
        m.valor_total,
      ])

    assert.deepEqual(porMetodo(c.caixaAberta.id), [['TPA', 10000]])
    assert.deepEqual(porMetodo(c.caixaDaVenda.id), [['Numerário', 3000]])
  })

  test('o valor do pagamento é o do recibo: o que resta depois das notas', async ({ assert }) => {
    const c = await cenario(10000)
    await c.repo.emitir({
      company_alias: c.empresa.company_alias,
      tipo: 'Nota de Crédito',
      documento_origem_id: c.factura.id,
      total: 2500,
    })

    const recibo = await c.receber()

    assert.equal(Number(recibo.total), 7500)
    const [pagamento] = await pagamentosDa(c.venda.id)
    assert.equal(Number(pagamento.valor), 7500)
  })

  test('a referência do comprovativo, quando vem, fica no pagamento', async ({ assert }) => {
    const c = await cenario()
    await c.receber({ referencia: 'TR-2026-0042' })

    const [pagamento] = await pagamentosDa(c.venda.id)
    assert.equal(pagamento.referencia, 'TR-2026-0042')
  })

  test('sem referência o pagamento fica sem ela', async ({ assert }) => {
    const c = await cenario()
    await c.receber()

    const [pagamento] = await pagamentosDa(c.venda.id)
    assert.isNull(pagamento.referencia)
  })
})

test.group('receber a prazo — recusas que não deixam nada escrito', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  /** O que tem de continuar verdade depois de uma recusa: nada mudou. */
  async function assertNadaEscrito(assert: any, c: Awaited<ReturnType<typeof cenario>>) {
    const recibos = await Factura.query().where('tipo', 'Recibo').where('empresa_id', c.empresa.id)
    assert.lengthOf(recibos, 0, 'nenhum recibo emitido')
    assert.lengthOf(await pagamentosDa(c.venda.id), 0, 'nenhum pagamento registado')

    const aberta = await Caixa.findOrFail(c.caixaAberta.id)
    assert.equal(Number(aberta.total_caixa), 0, 'a caixa não se mexeu (o fixture não a recalcula)')
  }

  test('quem recebe sem ter caixa aberta é recusado', async ({ assert }) => {
    const c = await cenario()
    const semCaixa = await createUser(c.empresa, ['Vendedor'])

    await assert.rejects(
      () => c.receber({ emitido_por_user_id: semCaixa.id }),
      RecebimentoSemCaixaAbertaException
    )
    await assertNadaEscrito(assert, c)
  })

  test('uma caixa fechada de quem recebe não serve', async ({ assert }) => {
    const c = await cenario()
    c.caixaAberta.status = 'Fechado'
    await c.caixaAberta.save()

    await assert.rejects(() => c.receber(), RecebimentoSemCaixaAbertaException)
    await assertNadaEscrito(assert, c)
  })

  test('sem saber quem recebe não há caixa onde pôr o dinheiro', async ({ assert }) => {
    const c = await cenario()

    await assert.rejects(
      () => c.receber({ emitido_por_user_id: null }),
      RecebimentoSemCaixaAbertaException
    )
    await assertNadaEscrito(assert, c)
  })

  test('a caixa aberta de outra empresa não serve', async ({ assert }) => {
    const c = await cenario()
    const outra = await createTenant()
    // O utilizador da outra empresa tem caixa aberta — mas é de outra empresa.
    await createCaixa(outra.user, outra.pos)
    c.caixaAberta.status = 'Fechado'
    await c.caixaAberta.save()

    await assert.rejects(
      () => c.receber({ emitido_por_user_id: outra.user.id }),
      RecebimentoSemCaixaAbertaException
    )
  })

  test('um método de pagamento de outra empresa é recusado', async ({ assert }) => {
    const c = await cenario()
    const outra = await createTenant()
    const dela = await MetodoPagamento.create({ nome: 'TPA', empresa_id: outra.empresa.id } as any)

    await assert.rejects(
      () => c.receber({ metodo_pagamento_id: dela.id }),
      MetodoPagamentoInvalidoException
    )
    await assertNadaEscrito(assert, c)
  })

  test('um método de pagamento inexistente é recusado', async ({ assert }) => {
    const c = await cenario()

    await assert.rejects(
      () => c.receber({ metodo_pagamento_id: '00000000-0000-4000-8000-000000000000' }),
      MetodoPagamentoInvalidoException
    )
    await assertNadaEscrito(assert, c)
  })

  test('sem método de pagamento (chamada directa) é recusado, não rebenta', async ({ assert }) => {
    const c = await cenario()

    await assert.rejects(
      () => c.receber({ metodo_pagamento_id: undefined }),
      MetodoPagamentoInvalidoException
    )
    await assertNadaEscrito(assert, c)
  })

  test('um documento que não está ligado a uma única venda não pode ser lançado na caixa', async ({
    assert,
  }) => {
    const c = await cenario()
    await db.from('factura').where('id', c.factura.id).update({ venda_id: null })

    await assert.rejects(() => c.receber(), RecebimentoSemVendaException)
    await assertNadaEscrito(assert, c)
  })

  test('receber duas vezes não regista dois pagamentos nem mexe outra vez na caixa', async ({
    assert,
  }) => {
    const c = await cenario(10000)

    await c.receber()
    await assert.rejects(() => c.receber(), DocumentoJaPagoException)

    assert.lengthOf(await pagamentosDa(c.venda.id), 1)
    const aberta = await Caixa.findOrFail(c.caixaAberta.id)
    assert.equal(Number(aberta.total_caixa), 500 + 10000)
  })
})

test.group('receber a prazo — validação do pedido', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('o método de pagamento é obrigatório', async ({ assert }) => {
    try {
      await ConfirmarRecebimentoValidator.validate({})
      assert.fail('devia ter sido recusado')
    } catch (erro: any) {
      const campos = (erro.messages ?? []).map((m: any) => m.field)
      assert.include(campos, 'metodo_pagamento_id')
    }
  })

  test('um método de outra empresa é recusado pelo validator, antes de chegar à base de dados', async ({
    assert,
  }) => {
    const c = await cenario()
    const outra = await createTenant()
    const dela = await MetodoPagamento.create({ nome: 'TPA', empresa_id: outra.empresa.id } as any)

    // O alias vem de `params`, como em `request.validateUsing` (o Adonis junta-o aos dados).
    const dados = (metodoId: string) => ({
      metodo_pagamento_id: metodoId,
      params: { company_alias: c.empresa.company_alias },
    })

    await assert.rejects(() => ConfirmarRecebimentoValidator.validate(dados(dela.id)))
    const ok = await ConfirmarRecebimentoValidator.validate(dados(c.tpa.id))
    assert.equal(ok.metodo_pagamento_id, c.tpa.id)
  })

  test('a referência é opcional', async ({ assert }) => {
    const c = await cenario()
    const ok = await ConfirmarRecebimentoValidator.validate({
      metodo_pagamento_id: c.tpa.id,
      params: { company_alias: c.empresa.company_alias },
    })
    assert.isUndefined((ok as any).referencia)
  })
})

test.group('receber a prazo — o dinheiro aparece onde devia', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('relatório por método, dashboard e fluxo de caixa passam a ver o recebimento', async ({
    assert,
  }) => {
    const c = await cenario(10000)
    const rel = new RelatoriosRepository()
    const filtro = { company_alias: c.empresa.company_alias }

    // Antes de receber, a venda a prazo não pôs dinheiro nenhum.
    assert.equal((await rel.dashboardExecutivo(filtro)).valor_recebido_mes, 0)

    await c.receber()

    const dashboard = await rel.dashboardExecutivo(filtro)
    const fluxo = await rel.fluxoCaixa(filtro)
    const porMetodo = (await rel.relatorioMetodoPagamento(filtro)) as any[]

    assert.equal(dashboard.valor_recebido_mes, 10000)
    assert.equal(
      fluxo.reduce((soma, dia) => soma + dia.entradas, 0),
      10000
    )
    const tpa = porMetodo.find((m) => m.metodo_pagamento_nome === 'TPA' || m.nome === 'TPA')
    assert.exists(tpa, 'o TPA aparece no relatório por método')
    assert.equal(Number(tpa.valor_total), 10000)
  })

  test('um reembolso depois do recebimento mexe na caixa onde o dinheiro entrou', async ({
    assert,
  }) => {
    const c = await cenario(10000)
    await c.receber()

    // Um reembolso reduz `vendas.total`; o dinheiro devolvido sai da gaveta onde estava.
    await Vendas.query().where('id', c.venda.id).update({ total: 7000 })
    await new CaixaRepository().recalcularTotaisDaVenda(c.venda.id)

    const aberta = await Caixa.findOrFail(c.caixaAberta.id)
    assert.equal(Number(aberta.total_caixa), 500 + 7000)
  })

  test('os pagamentos feitos no acto continuam na caixa da venda, como sempre', async ({
    assert,
  }) => {
    const { empresa, user, pos } = await createTenant()
    const caixa = await createCaixa(user, pos, { valor_inicial: 100 })
    const numerario = await MetodoPagamento.create({ nome: 'Numerário', empresa_id: empresa.id } as any)
    const venda = await createVenda(caixa, { status: 'fechada', total: 1000 })
    await Vendapagamento.create({ venda_id: venda.id, metodo_pagamento_id: numerario.id, valor: 1000 })

    await new CaixaRepository().recalcularTotais(caixa.id)

    const lida = await Caixa.findOrFail(caixa.id)
    assert.equal(Number(lida.total_caixa), 1100)
  })
})
