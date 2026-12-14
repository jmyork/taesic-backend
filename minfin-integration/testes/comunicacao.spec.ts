import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import type MinfinService from '../servicos/minfin_service.js'
import {
  comunicacaoLigada,
  comunicarFactura,
  comunicarPendentes,
  dataDeCorte,
  opcoesDeMapeamento,
} from '../servicos/comunicacao_de_facturas.js'

/**
 * As decisões do gancho entre a emissão e a AGT.
 *
 * ── O que se testa aqui, e porque é que não é mais ────────────────────────────
 *
 * Isto cobre o que se decide ANTES de haver rede e base de dados: os dois
 * interruptores, as opções de mapeamento, e a guarda de idempotência. É o que
 * cabe nesta suite, que corre sem MySQL (ver `adonisrc.ts`).
 *
 * O caminho completo — mapear uma factura real e submetê-la — é de base de dados
 * e vive em `tests/functional/`. O que ESTE ficheiro protege são as regras que,
 * quando falham, falham em silêncio: uma comunicação que se liga sozinha, um
 * arquivo inteiro despejado na AGT por não haver data de corte, e o mesmo
 * documento submetido duas vezes.
 */

/** Repõe o ambiente entre testes: estas funções leem-no directamente. */
const VARIAVEIS = [
  'MINFIN_COMUNICAR_FACTURAS',
  'MINFIN_COMUNICAR_DESDE',
  'MINFIN_EAC_CODE',
  'MINFIN_TIPO_OPERACAO',
] as const

function limparAmbiente() {
  for (const nome of VARIAVEIS) delete process.env[nome]
}

/**
 * Um serviço que não fala com ninguém.
 *
 * Só precisa dos dois métodos que o caminho sem rede toca — o resto nunca é
 * chamado nestes testes, e um duplo que implementasse a classe inteira só teria
 * mais superfície para divergir dela.
 */
function servicoFalso(opcoes: {
  comunicada?: boolean
  pendentes?: Array<{ factura_id: string; company_alias: string; referencia: string | null }>
}): MinfinService {
  return {
    comunicada: async () => opcoes.comunicada ?? false,
    facturasPorComunicar: async () => opcoes.pendentes ?? [],
  } as unknown as MinfinService
}

test.group('MINFIN — comunicação na emissão', (group) => {
  group.each.setup(() => {
    limparAmbiente()
    return () => limparAmbiente()
  })

  test('está desligada por omissão', ({ assert }) => {
    assert.isFalse(comunicacaoLigada())
  })

  test('liga com true, 1 ou sim — e nada mais', ({ assert }) => {
    for (const valor of ['true', 'TRUE', '1', 'sim']) {
      process.env.MINFIN_COMUNICAR_FACTURAS = valor
      assert.isTrue(comunicacaoLigada(), `"${valor}" devia ligar`)
    }

    for (const valor of ['false', '0', 'nao', 'talvez', '']) {
      process.env.MINFIN_COMUNICAR_FACTURAS = valor
      assert.isFalse(comunicacaoLigada(), `"${valor}" NÃO devia ligar`)
    }
  })

  test('sem MINFIN_COMUNICAR_DESDE não há data de corte', ({ assert }) => {
    assert.isNull(dataDeCorte())
  })

  test('uma data de corte inválida não vale como corte', ({ assert }) => {
    // O contrário — cair numa omissão qualquer — mandaria o arquivo inteiro para
    // a AGT por causa de um erro de escrita numa variável de ambiente.
    process.env.MINFIN_COMUNICAR_DESDE = '01-01-2026'
    assert.isNull(dataDeCorte())
  })

  test('a data de corte é o início do dia indicado', ({ assert }) => {
    process.env.MINFIN_COMUNICAR_DESDE = '2026-03-15'

    const corte = dataDeCorte()

    assert.isNotNull(corte)
    assert.equal(corte!.toISODate(), '2026-03-15')
    assert.equal(corte!.hour, 0)
    assert.equal(corte!.minute, 0)
  })
})

test.group('MINFIN — opções de mapeamento', (group) => {
  group.each.setup(() => {
    limparAmbiente()
    return () => limparAmbiente()
  })

  test('sem ambiente e sem regime declarado, não se inventa nada', ({ assert }) => {
    assert.deepEqual(opcoesDeMapeamento({ codigo_isencao_iva: null }), {})
  })

  test('o código de isenção vem da empresa, não do ambiente', ({ assert }) => {
    assert.deepEqual(opcoesDeMapeamento({ codigo_isencao_iva: 'M02' }), { codigoIsencao: 'M02' })
  })

  test('o eacCode e o tipo de operação vêm do ambiente', ({ assert }) => {
    process.env.MINFIN_EAC_CODE = '47730'
    process.env.MINFIN_TIPO_OPERACAO = 'TB'

    assert.deepEqual(opcoesDeMapeamento({ codigo_isencao_iva: null }), {
      eacCode: '47730',
      tipoDeOperacao: 'TB',
    })
  })

  test('um tipo de operação desconhecido é descartado, não propagado', ({ assert }) => {
    /*
     * Propagá-lo faria o mapeamento lançar `MapeamentoImpossivel` em CADA
     * factura, e o motivo apareceria documento a documento — como se o problema
     * fosse de cada um deles, e não de uma variável mal escrita.
     */
    process.env.MINFIN_TIPO_OPERACAO = 'ZZ'

    assert.deepEqual(opcoesDeMapeamento({ codigo_isencao_iva: null }), {})
  })
})

test.group('MINFIN — recuperação do que não foi comunicado', (group) => {
  group.each.setup(() => {
    limparAmbiente()
    return () => limparAmbiente()
  })

  test('uma factura já comunicada não é submetida outra vez', async ({ assert }) => {
    const resultado = await comunicarFactura(
      'empresa-teste',
      'factura-1',
      servicoFalso({ comunicada: true })
    )

    // Nem chegou a haver mapeamento nem base de dados: a guarda vem primeiro.
    assert.equal(resultado.estado, 'ja-comunicada')
    assert.isUndefined(resultado.submissao_id)
  })

  test('sem data de corte, a recuperação não corre', async ({ assert }) => {
    const resumo = await comunicarPendentes(
      50,
      servicoFalso({
        pendentes: [{ factura_id: 'f1', company_alias: 'a', referencia: 'FT FT2026/1' }],
      })
    )

    assert.isNull(resumo.corte)
    assert.equal(resumo.consideradas, 0)
    assert.equal(resumo.submetidas, 0)
  })

  test('o que a guarda apanha não conta como falha', async ({ assert }) => {
    process.env.MINFIN_COMUNICAR_DESDE = DateTime.now().toISODate()!

    const resumo = await comunicarPendentes(
      50,
      servicoFalso({
        comunicada: true,
        pendentes: [
          { factura_id: 'f1', company_alias: 'a', referencia: 'FT FT2026/1' },
          { factura_id: 'f2', company_alias: 'a', referencia: 'FT FT2026/2' },
        ],
      })
    )

    /*
     * É a corrida entre esta varredura e o gancho da emissão, resolvida. Contá-la
     * como falha punha o comando a sair com erro — e um cron que grita por uma
     * corrida que o código trata deixa de ser lido.
     */
    assert.equal(resumo.consideradas, 2)
    assert.equal(resumo.submetidas, 0)
    assert.lengthOf(resumo.falhas, 0)
  })
})
