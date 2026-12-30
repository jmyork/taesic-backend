import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import env from '#start/env'
import VerificationTokenHashService from '#services/verification_token_hash_service'
import User from '#models/user'
import Permissao from '#models/auth/permissao'
import Papel from '#models/auth/papel'
import { concederPermissao } from '../../app/helpers/rbac_permissoes.js'
import db from '@adonisjs/lucid/services/db'
import ApiKeyRepository from '#repositories/api_key_repository'
import { userHasPermission } from '../../app/helpers/Utils.js'
import { createTenant, createUser, createProduto, createLote } from '../helpers/fixtures.js'

const base = () => `http://${env.get('HOST')}:${env.get('PORT')}`

async function chamar(token: string | null, caminho: string, corpo?: unknown) {
  const resposta = await fetch(`${base()}/api/v1/${caminho}`, {
    method: corpo ? 'POST' : 'GET',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: corpo ? JSON.stringify(corpo) : undefined,
  })
  return { status: resposta.status, corpo: (await resposta.json()) as any }
}

async function novaChave(escopos = ['produtos:ler', 'produtos:escrever', 'clientes:ler', 'clientes:escrever']) {
  const tenant = await createTenant()
  const repo = new ApiKeyRepository()
  const { chave, token } = await repo.criar(tenant.empresa.company_alias, {
    nome: 'Loja online',
    escopos,
    criada_por: tenant.user.id,
  })
  return { ...tenant, repo, chave, token }
}

test.group('API pública (/api/v1)', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('sem chave, com chave errada ou revogada responde 401', async ({ assert }) => {
    const { token, chave, repo, empresa } = await novaChave()

    assert.equal((await chamar(null, 'conta')).status, 401)
    assert.equal((await chamar('tsk_errada', 'conta')).status, 401)
    assert.equal((await chamar(token, 'conta')).status, 200)

    await repo.revogar(chave.id, empresa.company_alias)
    assert.equal((await chamar(token, 'conta')).status, 401)
  })

  test('o token não é guardado em claro', async ({ assert }) => {
    const { token, chave } = await novaChave()
    const linha = await db.from('api_key').where('id', chave.id).firstOrFail()
    assert.notInclude(JSON.stringify(linha), token)
  })

  test('regista e lê produtos e clientes só da própria empresa', async ({ assert }) => {
    const a = await novaChave()
    const b = await novaChave()

    const produto = await chamar(a.token, 'produtos', { nome: 'Arroz 5kg', is_service: false })
    assert.equal(produto.status, 201, JSON.stringify(produto.corpo))
    const cliente = await chamar(a.token, 'clientes', {
      tipo: 'Pessoa Física',
      nome: 'Ana',
      saldo: 999,
    })
    assert.equal(cliente.status, 201, JSON.stringify(cliente.corpo))
    assert.notProperty(cliente.corpo.data, 'empresa_id')

    assert.lengthOf((await chamar(a.token, 'produtos')).corpo.data, 1)
    assert.lengthOf((await chamar(a.token, 'clientes')).corpo.data, 1)
    assert.lengthOf((await chamar(b.token, 'produtos')).corpo.data, 0)
    assert.equal((await chamar(b.token, `produtos/${produto.corpo.data.id}`)).status, 404)
    assert.equal((await chamar(b.token, `clientes/${cliente.corpo.data.id}`)).status, 404)

    const gravado = await db.from('cliente').where('id', cliente.corpo.data.id).firstOrFail()
    assert.notEqual(Number(gravado.saldo), 999, 'campos fora do contrato são ignorados')
  })

  test('um serviço regista-se com preço', async ({ assert }) => {
    const { token } = await novaChave()
    const r = await chamar(token, 'produtos', {
      nome: 'Entrega',
      is_service: true,
      preco_venda: 1500,
    })
    assert.equal(r.status, 201, JSON.stringify(r.corpo))
  })

  test('dados inválidos dão 400', async ({ assert }) => {
    const { token } = await novaChave()
    assert.equal((await chamar(token, 'produtos', {})).status, 400)
    assert.equal((await chamar(token, 'clientes', { nome: 'Sem tipo' })).status, 400)
  })

  test('a chave só faz o que os seus escopos permitem', async ({ assert }) => {
    const { token } = await novaChave(['produtos:ler'])
    assert.equal((await chamar(token, 'produtos')).status, 200)
    assert.equal((await chamar(token, 'produtos', { nome: 'X', is_service: false })).status, 403)
    assert.equal((await chamar(token, 'clientes')).status, 403)
  })

  test('o limite de produtos do plano aplica-se à API', async ({ assert }) => {
    const { token, empresa } = await novaChave()
    const plano = await db.from('plano').whereNotNull('limite_produtos').first()
    const planoId = plano?.id ?? crypto.randomUUID()
    if (!plano) {
      await db.table('plano').insert({ id: planoId, nome: 'Teste', preco: 0, moeda: 'AOA', periodo: 'mensal' })
    }
    await db.from('plano').where('id', planoId).update({ limite_produtos: 1 })
    await db.table('subscricao').insert({
      id: crypto.randomUUID(),
      cliente_id: empresa.id,
      plano_id: planoId,
      created_at: new Date(),
    })
    await createProduto(empresa)

    const r = await chamar(token, 'produtos', { nome: 'A mais', is_service: false })
    assert.equal(r.status, 402, JSON.stringify(r.corpo))
    assert.equal(r.corpo.code, 'LIMITE_DO_PLANO')
  })

  test('empresa suspensa deixa de poder usar a chave', async ({ assert }) => {
    const { token, empresa } = await novaChave()
    await db.from('empresa').where('id', empresa.id).update({
      suspensa_em: new Date(),
      suspensa_motivo: 'teste',
    })
    assert.equal((await chamar(token, 'conta')).status, 403)
  })

  test('só o Admin gere chaves, e uma empresa não revoga as de outra', async ({ assert }) => {
    const a = await novaChave()
    const b = await createTenant()
    const vendedor = await createUser(a.empresa, ['Vendedor'])

    await assert.rejects(() => a.repo.revogar(a.chave.id, b.empresa.company_alias))
    assert.equal((await chamar(a.token, 'conta')).status, 200)
    assert.isFalse(await userHasPermission(vendedor, 'domain_api_keys.store'))
  })
})

test.group('Quem gere as chaves', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  async function entrar(papel: string) {
    const { empresa } = await createTenant()
    // As rotas de empresa só aceitam letras e hífens no alias.
    empresa.company_alias = `loja-${crypto.randomUUID().replace(/[^a-f]/g, '')}`
    await empresa.save()
    const user = await createUser(empresa, [papel])
    const { id } = await new VerificationTokenHashService().createToken({
      user_id: user.id,
      purpose: 'account_activation',
    })
    await db.from('verification_token_hash').where('id', id).update({ verified: true })
    const sessao = (await User.accessTokens.create(user)).value!.release()
    const pedir = async (caminho: string, corpo?: unknown) => {
      const r = await fetch(`${base()}/api/${empresa.company_alias}/${caminho}`, {
        method: corpo ? 'POST' : 'GET',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${sessao}` },
        body: corpo ? JSON.stringify(corpo) : undefined,
      })
      return { status: r.status, corpo: (await r.json()) as any }
    }
    const dar = async (nome: string) =>
      concederPermissao(
        await Papel.query().where('empresa_id', empresa.id).where('nome', papel).firstOrFail(),
        await Permissao.findByOrFail('nome', nome)
      )
    return { pedir, dar }
  }

  const pedido = { nome: 'Loja', escopos: ['produtos:escrever'] }

  test('o Admin emite e o token só vem na criação', async ({ assert }) => {
    const { pedir } = await entrar('Admin')
    const criada = await pedir('api-keys', pedido)
    assert.equal(criada.status, 201, JSON.stringify(criada.corpo))
    assert.match(criada.corpo.data.token, /^tsk_/)
    const lista = await pedir('api-keys')
    assert.notProperty(lista.corpo.data[0], 'token')
    assert.notProperty(lista.corpo.data[0], 'hash')
  })

  test('um papel sem permissão é recusado; com ela passa a poder', async ({ assert }) => {
    const { pedir, dar } = await entrar('Vendedor')
    assert.isFalse((await pedir('api-keys/acesso')).corpo.data.pode)
    assert.equal((await pedir('api-keys', pedido)).status, 403)

    await dar('domain_api_keys.index')
    await dar('domain_api_keys.store')
    assert.isTrue((await pedir('api-keys/acesso')).corpo.data.pode)

    // Pode emitir, mas não com mais poder do que o seu: um Vendedor não cria produtos.
    assert.equal((await pedir('api-keys', pedido)).status, 403)
    const soLeitura = await pedir('api-keys', { nome: 'Loja', escopos: ['produtos:ler'] })
    assert.equal(soLeitura.status, 201, JSON.stringify(soLeitura.corpo))
  })
})

test.group('Catálogo e regeneração', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('o catálogo traz as características e nunca o preço de compra', async ({ assert }) => {
    const { token, empresa } = await novaChave()
    const produto = await createProduto(empresa, { nome: 'Cartão de visita' })
    await createLote(produto, { preco_venda: 1200, preco_compra: 777 })
    await db.table('produto_descricao').insert([
      { id: crypto.randomUUID(), produto_id: produto.id, propriedade: 'Papel', descricao_detalhada: 'Couché 350 g', created_at: new Date() },
      { id: crypto.randomUUID(), produto_id: produto.id, propriedade: 'Antiga', descricao_detalhada: 'apagada', created_at: new Date(), deleted_at: new Date() },
    ])
    await createProduto(empresa, { nome: 'Sem lote' })

    const lista = await chamar(token, 'catalogo')
    assert.equal(lista.status, 200, JSON.stringify(lista.corpo))
    assert.equal(lista.corpo.meta.total, 2)

    const um = await chamar(token, `catalogo/${produto.id}`)
    assert.equal(um.corpo.data.preco_min, 1200)
    assert.deepEqual(um.corpo.data.caracteristicas, [{ propriedade: 'Papel', valor: 'Couché 350 g' }])
    assert.notInclude(JSON.stringify(um.corpo), '777')
    assert.notInclude(JSON.stringify(um.corpo), 'fornecedor')

    const outra = await novaChave()
    assert.equal((await chamar(outra.token, `catalogo/${produto.id}`)).status, 404)
    assert.equal((await chamar(token, 'categorias')).status, 200)
  })

  test('regenerar invalida o token anterior; uma chave revogada não se regenera', async ({ assert }) => {
    const { token, chave, repo, empresa } = await novaChave()
    const { token: novo } = await repo.regenerar(chave.id, empresa.company_alias)

    assert.equal((await chamar(token, 'conta')).status, 401)
    assert.equal((await chamar(novo, 'conta')).status, 200)

    await repo.revogar(chave.id, empresa.company_alias)
    await assert.rejects(() => repo.regenerar(chave.id, empresa.company_alias))
  })
})
