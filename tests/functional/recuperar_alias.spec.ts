import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import mail from '@adonisjs/mail/services/main'
import { DateTime } from 'luxon'
import env from '#start/env'
import EmpresaRepository from '#repositories/empresa_repository'
import { RecuperarAliasValidator } from '#validators/empresa_validator'
import { createEmpresa, createUser } from '../helpers/fixtures.js'

test.group('empresa_repository.recuperarAlias', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  let fakeMailer: ReturnType<typeof mail.fake>
  group.each.setup(() => {
    fakeMailer = mail.fake()
    return () => mail.restore()
  })

  const repo = new EmpresaRepository()

  test('envia o nome curto ao utilizador da empresa daquele NIF', async ({ assert }) => {
    const empresa = await createEmpresa()
    const user = await createUser(empresa)

    await repo.recuperarAlias({ nif: empresa.nif, email: user.email })

    const enviadas = fakeMailer.mails.sent() as any[]
    assert.lengthOf(enviadas, 1)
    const dados = enviadas[0].message.contentViews.html.data
    assert.equal(dados.companyAlias, empresa.company_alias)
    assert.equal(enviadas[0].message.nodeMailerMessage.to[0], user.email)
  })

  test('não envia quando o email é de outra empresa', async ({ assert }) => {
    const empresa = await createEmpresa()
    const outra = await createEmpresa()
    const estranho = await createUser(outra)

    await repo.recuperarAlias({ nif: empresa.nif, email: estranho.email })

    assert.lengthOf(fakeMailer.mails.sent(), 0)
  })

  test('não envia para NIF desconhecido', async ({ assert }) => {
    const user = await createUser(await createEmpresa())

    await repo.recuperarAlias({ nif: 'NIFINEXISTENTE', email: user.email })

    assert.lengthOf(fakeMailer.mails.sent(), 0)
  })

  test('não envia a um utilizador apagado', async ({ assert }) => {
    const empresa = await createEmpresa()
    const user = await createUser(empresa)
    user.deletedAt = DateTime.now()
    await user.save()

    await repo.recuperarAlias({ nif: empresa.nif, email: user.email })

    assert.lengthOf(fakeMailer.mails.sent(), 0)
  })
})

test.group('POST api/recuperar-alias', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(() => {
    mail.fake()
    return () => mail.restore()
  })

  test('responde o mesmo sucesso a dados que não correspondem a nada', async ({ assert }) => {
    const resposta = await fetch(`http://${env.get('HOST')}:${env.get('PORT')}/api/recuperar-alias`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify({ nif: 'NIFINEXISTENTE', email: 'ninguem@example.com' }),
    })

    assert.equal(resposta.status, 200)
    assert.containsSubset(await resposta.json(), { data: null, status: 200 })
  })

  test('recusa um pedido mal formado sem consultar a base de dados', async ({ assert }) => {
    await assert.rejects(() => RecuperarAliasValidator.validate({ nif: '', email: 'x' }))
  })
})
