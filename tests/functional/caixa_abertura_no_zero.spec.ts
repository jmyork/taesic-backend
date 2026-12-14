import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import CaixaRepository from '#repositories/caixa_repository'
import Caixa from '#models/caixa'
import { OpenCaixaValidator } from '#validators/caixa_validator'
import { createTenant } from '../helpers/fixtures.js'

/**
 * Abrir a caixa SEM dinheiro — "no zero" — tem de ser possível.
 *
 * Nem todo o posto começa o dia com fundo de maneio: um vendedor que só recebe por
 * transferência ou por multicaixa abre a caixa a 0 e não tem nada para declarar. O
 * pedido veio de quem usa o ecrã: deixar o saldo inicial em branco devolvia
 * "Insira um saldo inicial válido" e não havia forma de abrir.
 *
 * O backend nunca foi o obstáculo — `valor_inicial` é opcional no validator e a coluna
 * tem `DEFAULT 0` —, por isso estes testes FIXAM o que já era verdade para que ninguém
 * o estrague por engano (ex.: um `.positive()` a passar por "boa prática"), e cobrem a
 * única lacuna real: sem `valor_inicial`, o objecto devolvido ao chamador ficava com
 * `undefined` em vez de `0`. É a mesma classe de bug do `status` em `caixa_reabertura`:
 * o MySQL não devolve ao Lucid os defaults que ele próprio aplica no INSERT.
 */
test.group('caixa — abrir no zero', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('o validator aceita valor_inicial = 0', async ({ assert }) => {
    const { empresa, user, pos } = await createTenant()

    const validado = await OpenCaixaValidator.validate(
      { pos_id: pos.id, valor_inicial: 0, params: { company_alias: empresa.company_alias } },
      { meta: { user_id: user.id } }
    )

    assert.strictEqual(validado.valor_inicial, 0)
  })

  test('o validator aceita a abertura sem valor_inicial', async ({ assert }) => {
    const { empresa, user, pos } = await createTenant()

    const validado = await OpenCaixaValidator.validate(
      { pos_id: pos.id, params: { company_alias: empresa.company_alias } },
      { meta: { user_id: user.id } }
    )

    assert.isUndefined(validado.valor_inicial)
  })

  test('open() com valor_inicial = 0 abre a caixa a zero', async ({ assert }) => {
    const { empresa, user, pos } = await createTenant()

    const caixa = await new CaixaRepository().open({
      pos_id: pos.id,
      user_id: user.id,
      company_alias: empresa.company_alias,
      valor_inicial: 0,
    })

    assert.equal(caixa.status.toLocaleLowerCase(), 'aberto')
    assert.strictEqual(Number(caixa.valor_inicial), 0)
    assert.strictEqual(Number((await Caixa.findOrFail(caixa.id)).valor_inicial), 0)
  })

  test('open() sem valor_inicial abre a zero e DEVOLVE o zero (não undefined)', async ({ assert }) => {
    const { empresa, user, pos } = await createTenant()

    const caixa = await new CaixaRepository().open({
      pos_id: pos.id,
      user_id: user.id,
      company_alias: empresa.company_alias,
    })

    assert.equal(caixa.status.toLocaleLowerCase(), 'aberto')
    // O que o ecrã recebe na resposta do POST — não depende de reler da BD.
    assert.strictEqual(Number(caixa.valor_inicial), 0)
    assert.strictEqual(Number((await Caixa.findOrFail(caixa.id)).valor_inicial), 0)
  })

  test('uma caixa aberta a zero soma apenas o que for vendido', async ({ assert }) => {
    const { empresa, user, pos } = await createTenant()
    const repo = new CaixaRepository()

    const caixa = await repo.open({
      pos_id: pos.id,
      user_id: user.id,
      company_alias: empresa.company_alias,
      valor_inicial: 0,
    })
    await repo.recalcularTotais(caixa.id)

    const recarregada = await Caixa.findOrFail(caixa.id)
    assert.strictEqual(Number(recarregada.total_vendas), 0)
    assert.strictEqual(Number(recarregada.total_caixa), 0)
  })
})
