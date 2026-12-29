import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'

import FacturaRepository from '#repositories/factura_repository'
import { createTenant } from '../helpers/fixtures.js'

test.group('facturas — pesquisar pela referência', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  async function preparar() {
    const { empresa } = await createTenant()
    const repo = new FacturaRepository()
    const emitir = () =>
      repo.emitir({
        company_alias: empresa.company_alias,
        tipo: 'Factura de Adiantamento',
        serie: 'FA2026',
        total: 100,
      })
    await emitir()
    await emitir()

    const procurar = async (q: string) => {
      const pagina = await repo.paginate({ company_alias: empresa.company_alias, q })
      return pagina.all().map((d) => d.referencia)
    }
    return { procurar }
  }

  test('encontra o documento pela referência, com ou sem o código à frente', async ({ assert }) => {
    const { procurar } = await preparar()

    for (const q of ['FA2026/2', 'FA FA2026/2', 'fa fa2026/2', ' FA2026 / 2 ']) {
      assert.deepEqual(await procurar(q), ['FA FA2026/2'], q)
    }
  })

  test('uma referência que não existe não devolve nada', async ({ assert }) => {
    const { procurar } = await preparar()

    assert.deepEqual(await procurar('FA2026/99'), [])
  })

  test('a série escrita com o código continua a encontrar os documentos', async ({ assert }) => {
    const { procurar } = await preparar()

    assert.lengthOf(await procurar('FA FA2026'), 2)
  })
})
