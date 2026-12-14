import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import testUtils from '@adonisjs/core/services/test_utils'
import FacturaRepository from '#repositories/factura_repository'
import type Factura from '#models/faturacao/factura'
import MinfinRepository from '../../minfin-integration/repositorios/minfin_repository.js'
import MinfinDocumento from '../../minfin-integration/models/minfin_documento.js'
import MinfinSubmissao, {
  type EstadoSubmissao,
} from '../../minfin-integration/models/minfin_submissao.js'
import { createTenant, createCaixa, createVenda } from '../helpers/fixtures.js'

/**
 * A metade da integração que decide O QUE ainda falta comunicar à AGT.
 *
 * ── Porque é que isto é um teste funcional e não um de unidade ────────────────
 *
 * Porque o que aqui pode partir é SQL. `facturasPorComunicar()` assenta num
 * `whereNotExists` correlacionado entre três tabelas, e as duas formas de o
 * escrever mal não dão erro nenhum: uma devolve facturas a mais (documentos
 * comunicados outra vez, e a AGT a responder E09), a outra devolve a menos
 * (facturas emitidas ao cliente que nunca são comunicadas, e ninguém dá por
 * isso). Nenhuma das duas se vê a ler o código.
 *
 * Não toca na AGT: só nas duas perguntas que se fazem à base de dados antes de
 * haver chamada. O caminho com rede é o da suite `minfin`, contra o simulador.
 */
test.group('minfin — o que falta comunicar', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  /** Uma factura emitida pelo caminho real — o mesmo que o balcão usa. */
  async function emitirFactura(total = 15000) {
    const { empresa, user, pos } = await createTenant()
    const caixa = await createCaixa(user, pos)
    const venda = await createVenda(caixa, { status: 'fechada', total })

    const factura = await new FacturaRepository().emitir({
      venda_id: venda.id,
      tipo: 'Factura',
      company_alias: empresa.company_alias,
    })

    return { empresa, factura }
  }

  /** Uma submissão já gravada para aquela factura, no estado indicado. */
  async function submissaoDe(
    factura: Factura,
    empresaId: string,
    estado: EstadoSubmissao,
    nif = '5001636863'
  ) {
    const submissao = await MinfinSubmissao.create({
      empresa_id: empresaId,
      nif,
      submission_ref: `ref-${factura.id.slice(0, 8)}-${estado}`,
      estado,
      numero_documentos: 1,
      tentativas_estado: 0,
    })

    await MinfinDocumento.create({
      submissao_id: submissao.id,
      empresa_id: empresaId,
      factura_id: factura.id,
      document_no: factura.referencia ?? 'FT FT2026/1',
      document_type: 'FT',
      document_status: 'N',
      document_date: factura.data_emissao,
    })

    return submissao
  }

  const ONTEM = () => DateTime.now().minus({ days: 1 })

  test('uma factura emitida e nunca comunicada aparece por comunicar', async ({ assert }) => {
    const { empresa, factura } = await emitirFactura()

    const pendentes = await new MinfinRepository().facturasPorComunicar(ONTEM())

    const encontrada = pendentes.find((p) => p.factura_id === factura.id)
    assert.exists(encontrada, 'a factura emitida devia estar por comunicar')
    assert.equal(encontrada!.company_alias, empresa.company_alias)
    assert.equal(encontrada!.referencia, factura.referencia)
  })

  test('uma factura anulada não é comunicada', async ({ assert }) => {
    const { factura } = await emitirFactura()

    /*
     * A v2 não tem como comunicar uma anulação em `registarFactura`
     * (DIVERGENCIAS.md #V2-01). Incluí-la só encheria o log de recusas.
     */
    factura.status = 'anulada'
    await factura.save()

    const pendentes = await new MinfinRepository().facturasPorComunicar(ONTEM())

    assert.notExists(pendentes.find((p) => p.factura_id === factura.id))
  })

  test('uma factura emitida antes da data de corte fica de fora', async ({ assert }) => {
    const { factura } = await emitirFactura()

    factura.data_emissao = DateTime.now().minus({ days: 30 })
    await factura.save()

    const pendentes = await new MinfinRepository().facturasPorComunicar(ONTEM())

    // É esta linha que impede que ligar a integração despeje o arquivo inteiro
    // na AGT na primeira passagem do cron.
    assert.notExists(pendentes.find((p) => p.factura_id === factura.id))
  })

  test('uma factura já submetida não volta a sair', async ({ assert }) => {
    const { empresa, factura } = await emitirFactura()
    await submissaoDe(factura, empresa.id, 'aceite')

    const repo = new MinfinRepository()
    const pendentes = await repo.facturasPorComunicar(ONTEM())

    assert.isTrue(await repo.comunicada(factura.id))
    assert.notExists(pendentes.find((p) => p.factura_id === factura.id))
  })

  test('uma factura recusada não volta a sair — o conteúdo é que tem de mudar', async ({
    assert,
  }) => {
    const { empresa, factura } = await emitirFactura()
    await submissaoDe(factura, empresa.id, 'recusada')

    const repo = new MinfinRepository()
    const pendentes = await repo.facturasPorComunicar(ONTEM())

    assert.isTrue(await repo.comunicada(factura.id))
    assert.notExists(pendentes.find((p) => p.factura_id === factura.id))
  })

  test('uma submissão sem resposta volta a ser tentada', async ({ assert }) => {
    const { empresa, factura } = await emitirFactura()
    await submissaoDe(factura, empresa.id, 'indisponivel')

    const repo = new MinfinRepository()
    const pendentes = await repo.facturasPorComunicar(ONTEM())

    /*
     * `indisponivel` é o único estado que pede repetição: não houve resposta, e
     * a factura foi entregue ao cliente na mesma. Sem isto, uma AGT em baixo
     * durante uma tarde deixava a facturação dessa tarde por comunicar para
     * sempre.
     */
    assert.isFalse(await repo.comunicada(factura.id))
    assert.exists(pendentes.find((p) => p.factura_id === factura.id))
  })
})
