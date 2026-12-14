import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import LoteRepository from '#repositories/lote_repository'
import { LoteQueryValidator } from '#validators/lote_validator'
import { createTenant, createProduto, createLote } from '../helpers/fixtures.js'

/**
 * Lotes desactivados na listagem.
 *
 * "Eliminar" um lote é um soft delete (`deleted_at`), e a listagem omite por omissão os
 * eliminados. O ecrã /lote precisa de os ver para os mostrar como "Inactivo" e oferecer
 * "Activar lote" — pede-os com `deleted=all` e lê `deleted_at` do JSON. Este teste fixa as
 * duas coisas de que o ecrã depende: que `all` os devolve, e com que nome de campo.
 */
test.group('lote — listagem inclui desactivados com deleted=all', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('por omissão a listagem esconde o lote desactivado; deleted=all devolve-o com deleted_at', async ({
    assert,
  }) => {
    const { empresa } = await createTenant()
    const produto = await createProduto(empresa)
    const activo = await createLote(produto)
    const desactivado = await createLote(produto)
    const repo = new LoteRepository()

    await repo.softDelete(desactivado.id, empresa.company_alias)

    const idsDe = (pagina: any) => pagina.all().map((l: any) => l.id)

    const porOmissao = await repo.paginate(1, 50, { company_alias: empresa.company_alias })
    assert.sameMembers(idsDe(porOmissao), [activo.id])

    const todos = await repo.paginate(1, 50, { company_alias: empresa.company_alias, deleted: 'all' })
    assert.sameMembers(idsDe(todos), [activo.id, desactivado.id])

    // O ecrã lê `deleted_at` (snake_case) do JSON: o activo traz-o a null, o desactivado
    // preenchido. Se o nome do campo mudar, o selo "Inactivo" some sem nenhum erro.
    const json = todos.all().map((l: any) => l.serialize())
    const jsonActivo = json.find((l: any) => l.id === activo.id)
    const jsonDesactivado = json.find((l: any) => l.id === desactivado.id)
    assert.property(jsonActivo, 'deleted_at')
    assert.isNull(jsonActivo.deleted_at)
    assert.isNotNull(jsonDesactivado.deleted_at)
  })

  test('deleted=deleted devolve só os desactivados', async ({ assert }) => {
    const { empresa } = await createTenant()
    const produto = await createProduto(empresa)
    await createLote(produto)
    const desactivado = await createLote(produto)
    const repo = new LoteRepository()
    await repo.softDelete(desactivado.id, empresa.company_alias)

    const so = await repo.paginate(1, 50, { company_alias: empresa.company_alias, deleted: 'deleted' })
    assert.sameMembers(so.all().map((l: any) => l.id), [desactivado.id])
  })

  test('activar de novo (toggle) devolve o lote à listagem por omissão', async ({ assert }) => {
    const { empresa } = await createTenant()
    const lote = await createLote(await createProduto(empresa))
    const repo = new LoteRepository()

    await repo.softDelete(lote.id, empresa.company_alias) // desactiva
    await repo.softDelete(lote.id, empresa.company_alias) // o mesmo endpoint, de novo: activa

    const porOmissao = await repo.paginate(1, 50, { company_alias: empresa.company_alias })
    assert.sameMembers(porOmissao.all().map((l: any) => l.id), [lote.id])
  })

  test('o validator da listagem aceita deleted=all, que é o que o ecrã envia', async ({ assert }) => {
    const saida = await LoteQueryValidator.validate({ limit: 100, deleted: 'all' })
    assert.equal(saida.deleted, 'all')
  })
})
