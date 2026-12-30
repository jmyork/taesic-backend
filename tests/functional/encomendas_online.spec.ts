import { randomUUID } from 'node:crypto'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import env from '#start/env'
import mail from '@adonisjs/mail/services/main'
import ApiKeyRepository from '#repositories/api_key_repository'
import EncomendaRepository from '#repositories/encomenda_repository'
import db from '@adonisjs/lucid/services/db'
import { chaveDoCliente, codigoDeEntrega } from '../../app/helpers/encomendas.js'
import { createTenant } from '../helpers/fixtures.js'

const base = () => `http://${env.get('HOST')}:${env.get('PORT')}`

async function chamar(token: string, caminho: string, corpo?: unknown) {
  const resposta = await fetch(`${base()}/api/v1/${caminho}`, {
    method: corpo ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: corpo ? JSON.stringify(corpo) : undefined,
  })
  return { status: resposta.status, corpo: (await resposta.json()) as any }
}

async function loja(escopos = ['encomendas:ler', 'encomendas:escrever']) {
  const tenant = await createTenant()
  const { token } = await new ApiKeyRepository().criar(tenant.empresa.company_alias, {
    nome: 'Loja',
    escopos,
    criada_por: tenant.user.id,
  })
  return { ...tenant, token }
}

const pedido = (extra: Record<string, unknown> = {}) => ({
  cliente_nome: "Ana N'Gola",
  cliente_telefone: '900 111 222',
  cliente_email: 'ana@example.com',
  loja_url: 'http://localhost:3100',
  linhas: [{ nome: 'Autocolantes', numero: 1, quantidade: 100, valor: 7500, natureza: 'fisico' }],
  taxa: 1500,
  lat: -8.8383,
  lng: 13.2344,
  ...extra,
})

test.group('Encomendas da loja online', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  // Nenhum teste envia email a sério.
  group.each.setup(() => {
    mail.fake()
    return () => mail.restore()
  })

  test('o que se entrega pede local; o que é só digital não', async ({ assert }) => {
    const { token } = await loja()
    const semLocal = pedido({ lat: undefined, lng: undefined })
    assert.equal((await chamar(token, 'encomendas', semLocal)).status, 422)

    const digital = await chamar(token, 'encomendas', {
      ...semLocal,
      taxa: 0,
      linhas: [{ nome: 'Logótipo', numero: 2, quantidade: 1, valor: 35000, natureza: 'digital' }],
    })
    assert.equal(digital.status, 201, JSON.stringify(digital.corpo))
  })

  test('confirma pelo link, paga, recebe o código por email e confirma com ele', async ({
    assert,
  }) => {
    const { token, empresa } = await loja()
    const criada = await chamar(token, 'encomendas', pedido())
    assert.equal(criada.status, 201, JSON.stringify(criada.corpo))
    const { referencia, email_enviado } = criada.corpo.data
    assert.isTrue(email_enviado)
    assert.notProperty(criada.corpo.data, 'chave', 'o link só chega por email')

    const repo = new EncomendaRepository()
    const e = (await repo.procurar(empresa.id, referencia))!
    const chave = chaveDoCliente(e.id)
    assert.equal(e.estado, 'por_confirmar')
    assert.equal(await repo.confirmarEntrega(e, codigoDeEntrega(e.id)), 'estado')

    const confirmada = await chamar(token, `encomendas/${referencia}/confirmar`, { chave })
    assert.equal(confirmada.corpo.data.estado, 'aguarda_pagamento')
    assert.equal(confirmada.corpo.data.total, 9000)
    assert.equal(confirmada.corpo.data.cliente_nome, "Ana N'Gola")

    await e.refresh()
    assert.isTrue(await repo.passar(e, ['aguarda_pagamento'], { estado: 'por_entregar' }))
    assert.isFalse(await repo.passar(e, ['aguarda_pagamento'], { estado: 'por_entregar' }))
    const paga = await chamar(token, `encomendas/${referencia}?chave=${chave}`)
    assert.notInclude(JSON.stringify(paga.corpo), codigoDeEntrega(e.id), 'o código não passa pela loja')

    const recepcao = (corpo: object) =>
      chamar(token, `encomendas/${referencia}/recepcao`, { chave, ...corpo })
    assert.equal((await recepcao({ recebeu: true })).status, 400, 'sem código não confirma')

    const errado = codigoDeEntrega(e.id) === '000000' ? '000001' : '000000'
    for (let i = 0; i < 5; i++) {
      assert.equal((await recepcao({ recebeu: true, codigo: errado })).status, 422)
    }
    await e.refresh()
    assert.equal(await repo.confirmarEntrega(e, codigoDeEntrega(e.id)), 'bloqueada')
    e.tentativas = 0
    await e.save()

    const sim = await recepcao({ recebeu: true, codigo: codigoDeEntrega(e.id) })
    assert.equal(sim.corpo.data.estado, 'entregue', JSON.stringify(sim.corpo))
    await e.refresh()
    assert.equal(e.entregue_por, 'cliente')

    const nao = await recepcao({ recebeu: false })
    assert.equal(nao.corpo.data.estado, 'reclamada')
    await e.refresh()
    assert.equal(await repo.confirmarEntrega(e, codigoDeEntrega(e.id)), 'ok')
    assert.equal(e.entregue_por, 'loja')
  })

  test('sem a chave certa, ou de outra empresa, a encomenda não existe', async ({ assert }) => {
    const a = await loja()
    const b = await loja()
    const { referencia } = (await chamar(a.token, 'encomendas', pedido())).corpo.data
    const e = (await new EncomendaRepository().procurar(a.empresa.id, referencia))!

    assert.equal((await chamar(a.token, `encomendas/${referencia}?chave=errada`)).status, 404)
    assert.equal(
      (await chamar(b.token, `encomendas/${referencia}?chave=${chaveDoCliente(e.id)}`)).status,
      404
    )
    // o reenvio responde o mesmo, haja ou não encomenda
    for (const email of ['ana@example.com', 'outra@example.com']) {
      assert.equal((await chamar(a.token, 'encomendas/reenviar', { referencia, email })).status, 200)
    }
  })

  test('um NIF que não existe trava a encomenda antes de haver o que pagar', async ({ assert }) => {
    const { token } = await loja()
    const agora = new Date()
    // A base é a de desenvolvimento e a cache pode já ter estes NIF: a transacção repõe-os.
    await db.from('nif_consulta').whereIn('nif', ['5000000001', '5999999999']).delete()
    await db.table('nif_consulta').multiInsert([
      { id: randomUUID(), nif: '5000000001', found: true, nome: 'ACME, LDA', consultado_em: agora, created_at: agora, updated_at: agora },
      { id: randomUUID(), nif: '5999999999', found: false, nome: null, consultado_em: agora, created_at: agora, updated_at: agora },
    ])

    const mau = await chamar(token, 'encomendas', pedido({ cliente_nif: '5999999999' }))
    assert.equal(mau.status, 422)
    assert.include(mau.corpo.message, 'não é válido')

    const bom = await chamar(token, 'encomendas', pedido({ cliente_nif: '5000000001' }))
    assert.equal(bom.status, 201, JSON.stringify(bom.corpo))
    const linha = await db.from('encomenda_online').where('referencia', bom.corpo.data.referencia).firstOrFail()
    assert.equal(linha.nif_nome, 'ACME, LDA')

    const consulta = await chamar(token, 'nif/5000000001')
    assert.deepEqual(consulta.corpo.data, { disponivel: true, valido: true, nome: 'ACME, LDA' })
  })

  test('sem preço fica a orçamentar; e a chave precisa do escopo', async ({ assert }) => {
    const { token } = await loja()
    const r = await chamar(token, 'encomendas', pedido({ por_orcamentar: true }))
    assert.equal(r.status, 201)
    const linha = await db.from('encomenda_online').where('referencia', r.corpo.data.referencia).firstOrFail()
    assert.isNull(linha.total)

    const so = await loja(['encomendas:ler'])
    assert.equal((await chamar(so.token, 'encomendas', pedido())).status, 403)
  })
})
