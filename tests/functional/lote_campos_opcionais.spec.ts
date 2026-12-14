import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import { DateTime } from 'luxon'
import Lote from '#models/faturacao/lote'
import LoteRepository from '#repositories/lote_repository'
import { createloteValidator, updateloteValidator } from '#validators/lote_validator'
import { createTenant, createProduto, createLote } from '../helpers/fixtures.js'

/**
 * Data de fabrico e data de validade de um LOTE são opcionais.
 *
 * Há produtos sem fabrico registado e sem prazo de validade. As duas colunas já eram
 * anuláveis (migração `create_lote_produto_table`) e já eram opcionais no validator — era
 * o ecrã que as impunha.
 *
 * O que continua obrigatório: produto, preço de venda e preço de COMPRA (este último por
 * `requiredIfNotService()`, para produtos físicos). E o que se PREENCHE continua a ser
 * validado (fabrico não pode estar no futuro, validade não pode estar no passado, compra
 * não pode passar a venda) — "opcional" quer dizer "pode faltar", não "pode estar errado".
 */

const hoje = () => DateTime.now().toISODate()!
const emUmAno = () => DateTime.now().plus({ years: 1 }).toISODate()!

// `params` viaja dentro dos dados — é assim que `request.validateUsing` o entrega, e é de
// lá que os `.exists()`/`.unique()` deste validator lêem `field.data.params.company_alias`.
function validarCriacao(dados: Record<string, unknown>, companyAlias: string) {
  return createloteValidator.validate({ ...dados, params: { company_alias: companyAlias } } as any)
}

function validarActualizacao(dados: Record<string, unknown>, loteId: string) {
  return updateloteValidator.validate(dados as any, { meta: { id: loteId } })
}

test.group('lote — criação sem as datas', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('aceita sem fabrico nem validade', async ({ assert }) => {
    const { empresa } = await createTenant()
    const produto = await createProduto(empresa)

    const saida = await validarCriacao(
      { produto_id: produto.id, preco_venda: 1000, preco_compra: 500 },
      empresa.company_alias
    )

    assert.equal(saida.produto_id, produto.id)
    assert.equal(saida.preco_compra, 500)
    assert.isUndefined(saida.data_fabrico)
    assert.isUndefined(saida.data_validade)
  })

  test('aceita validade sem fabrico, e fabrico sem validade', async ({ assert }) => {
    const { empresa } = await createTenant()
    const produto = await createProduto(empresa)
    const base = { produto_id: produto.id, preco_venda: 1000, preco_compra: 500 }

    const soValidade = await validarCriacao({ ...base, data_validade: emUmAno() }, empresa.company_alias)
    assert.isDefined(soValidade.data_validade)

    const soFabrico = await validarCriacao({ ...base, data_fabrico: hoje() }, empresa.company_alias)
    assert.isDefined(soFabrico.data_fabrico)
  })

  test('os preços de venda e de compra continuam obrigatórios', async ({ assert }) => {
    const { empresa } = await createTenant()
    const produto = await createProduto(empresa)

    await assert.rejects(() =>
      validarCriacao({ produto_id: produto.id, preco_compra: 500 }, empresa.company_alias)
    )
    await assert.rejects(() =>
      validarCriacao({ produto_id: produto.id, preco_venda: 1000 }, empresa.company_alias)
    )
  })

  test('o que é preenchido continua a ser validado', async ({ assert }) => {
    const { empresa } = await createTenant()
    const produto = await createProduto(empresa)
    const base = { produto_id: produto.id, preco_venda: 1000, preco_compra: 500 }

    // compra acima da venda
    await assert.rejects(() => validarCriacao({ ...base, preco_compra: 1500 }, empresa.company_alias))
    // compra tem de ser positiva
    await assert.rejects(() => validarCriacao({ ...base, preco_compra: 0 }, empresa.company_alias))
    // validade já passada
    await assert.rejects(() =>
      validarCriacao(
        { ...base, data_validade: DateTime.now().minus({ days: 5 }).toISODate()! },
        empresa.company_alias
      )
    )
    // fabrico no futuro
    await assert.rejects(() =>
      validarCriacao(
        { ...base, data_fabrico: DateTime.now().plus({ days: 5 }).toISODate()! },
        empresa.company_alias
      )
    )
    // validade anterior ao fabrico, quando as duas vêm
    await assert.rejects(() =>
      validarCriacao(
        { ...base, data_fabrico: hoje(), data_validade: hoje() },
        empresa.company_alias
      )
    )
  })
})

test.group('lote — actualização e limpeza das datas', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('aceita actualizar sem enviar as datas', async ({ assert }) => {
    const { empresa } = await createTenant()
    const lote = await createLote(await createProduto(empresa))

    const saida = await validarActualizacao({ preco_venda: 1200 }, lote.id)
    assert.equal(saida.preco_venda, 1200)
  })

  test('aceita null para limpar fabrico e validade', async ({ assert }) => {
    const { empresa } = await createTenant()
    const lote = await createLote(await createProduto(empresa))

    const saida = await validarActualizacao({ data_fabrico: null, data_validade: null }, lote.id)

    assert.isNull(saida.data_fabrico)
    assert.isNull(saida.data_validade)
  })

  test('a regra compra <= venda continua a valer quando ambos vêm', async ({ assert }) => {
    const { empresa } = await createTenant()
    const lote = await createLote(await createProduto(empresa))

    await assert.rejects(() => validarActualizacao({ preco_compra: 1500, preco_venda: 1000 }, lote.id))
  })
})

test.group('lote — repositório com as datas opcionais', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('cria um lote sem fabrico nem validade (ficam NULL)', async ({ assert }) => {
    const { empresa, user } = await createTenant()
    const produto = await createProduto(empresa)

    const criado = await new LoteRepository().create({
      produto_id: produto.id,
      preco_venda: 1000,
      preco_compra: 500,
      company_alias: empresa.company_alias,
      user_id: user.id,
    })

    const recarregado = await Lote.findOrFail(criado.id)
    assert.isNull(recarregado.data_validade)
    assert.isNull(recarregado.data_fabrico)
    assert.equal(Number(recarregado.preco_compra), 500)
    assert.equal(Number(recarregado.preco_venda), 1000)
  })

  test('null limpa as datas gravadas; omitir não lhes toca', async ({ assert }) => {
    const { empresa } = await createTenant()
    const lote = await createLote(await createProduto(empresa), { preco_compra: 500 })
    const repo = new LoteRepository()

    // Omitir as datas: o lote fica como estava.
    await repo.update(lote.id, { preco_venda: 1200 }, empresa.company_alias)
    let recarregado = await Lote.findOrFail(lote.id)
    assert.isNotNull(recarregado.data_validade)
    assert.isNotNull(recarregado.data_fabrico)

    // null explícito: é a única forma de apagar o que já estava preenchido.
    await repo.update(lote.id, { data_fabrico: null, data_validade: null }, empresa.company_alias)
    recarregado = await Lote.findOrFail(lote.id)
    assert.isNull(recarregado.data_validade)
    assert.isNull(recarregado.data_fabrico)
    assert.equal(Number(recarregado.preco_compra), 500, 'o preço de compra não pode ser tocado')
    assert.equal(Number(recarregado.preco_venda), 1200, 'o resto do lote não pode ser tocado')
  })
})
