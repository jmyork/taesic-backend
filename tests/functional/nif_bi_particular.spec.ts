import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import router from '@adonisjs/core/services/router'
import NifRepository from '#repositories/nif_repository'
import NifController from '#controllers/nif_controller'
import NifConsulta from '#models/nif_consulta'
import ClienteRepository from '#repositories/cliente_repository'
import Cliente from '#models/cliente'
import { createclienteValidator, updateclienteValidator } from '#validators/cliente_validator'
import { createTenant } from '../helpers/fixtures.js'

/**
 * Consulta de NIF de um PARTICULAR.
 *
 * O NIF de uma pessoa singular é o número do seu bilhete de identidade (nove dígitos, duas
 * letras, três dígitos). O portal do Minfin só devolve nome/estado/regime de IVA; o portal do
 * SME, consultado pelo número do BI, devolve também data de nascimento, género, naturalidade,
 * filiação, estado civil e a emissão do bilhete — que são o que um cliente registado precisa
 * de ter.
 *
 * Todos os dados usados aqui são INVENTADOS. Nenhum teste pode conter o bilhete de uma pessoa
 * real: a suite vive no repositório.
 *
 * `fetch` é simulado, tal como em nif_consulta.spec.ts — a suite nunca depende de um portal do
 * Estado estar de pé.
 */

const BI = '000000000LA000'

const RESPOSTA_BI = {
  sucess: true, // o serviço do SME escreve assim mesmo
  message: '',
  data: {
    numero: BI,
    nome_completo: 'MARIA TESTE DA SILVA',
    nome: 'MARIA TESTE DA SILVA',
    apelido: 'DA SILVA',
    nif: BI,
    data_nasc: '1990-01-31',
    genero: 'F',
    naturalidade: 'HUAMBO',
    nacionalidade_nome: 'ANGOLANA',
    pai_nome_completo: 'JOAO TESTE DA SILVA',
    mae_nome_completo: 'ANA TESTE DA SILVA',
    estado_civil: 'SOLTEIRA',
    data_emissao: '2020-02-02',
    emissao_local: null,
  },
}

const RESPOSTA_NIF_PARTICULAR = {
  found: true,
  message: 'Consulta realizada com sucesso.',
  data: {
    NIF: BI,
    Nome: 'MARIA TESTE DA SILVA',
    Tipo: 'SINGULAR - Particular',
    Estado: 'Activo',
    Inadimplente: 'Não',
  },
}

const RESPOSTA_NIF_EMPRESA = {
  found: true,
  message: 'Consulta realizada com sucesso.',
  data: {
    NIF: '5002889978',
    Nome: 'EMPRESA DE TESTE, LDA',
    Tipo: 'COLECTIVO - Empresa',
    Estado: 'Activo',
    Inadimplente: 'Não',
    'Regime de IVA': 'Sem actividade em IVA (Não factura IVA)',
  },
}

interface Resposta {
  ok?: boolean
  status?: number
  corpo?: any
  erro?: Error
}

/**
 * Substitui `fetch` e responde conforme o serviço chamado: `consultar-bi` e `consultar-nif`
 * têm respostas independentes, porque é exactamente essa distinção que está em teste.
 */
function simularServicos(rotas: { bi?: Resposta; nif?: Resposta }) {
  const original = globalThis.fetch
  const urls: string[] = []

  globalThis.fetch = (async (url: any) => {
    const u = String(url)
    urls.push(u)
    const r = u.includes('/consultar-bi/') ? rotas.bi : rotas.nif
    if (!r) throw new Error(`chamada inesperada a ${u}`)
    if (r.erro) throw r.erro
    return { ok: r.ok ?? true, status: r.status ?? 200, json: async () => r.corpo } as any
  }) as any

  return {
    urls,
    chamouBi: () => urls.some((u) => u.includes('/consultar-bi/')),
    chamouNif: () => urls.some((u) => u.includes('/consultar-nif/')),
    restaurar: () => {
      globalThis.fetch = original
    },
  }
}

function biCom(campos: Record<string, unknown>) {
  return { ...RESPOSTA_BI, data: { ...RESPOSTA_BI.data, ...campos } }
}

/** A cache tem de começar vazia — ver o comentário em nif_consulta.spec.ts. */
function cacheVazia(group: Parameters<Parameters<typeof test.group>[1]>[0]) {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(async () => {
    await NifConsulta.query().delete()
  })
}

test.group('consulta de NIF — particular usa o bilhete de identidade', (group) => {
  cacheVazia(group)

  test('o NIF de um particular consulta o BI e devolve os dados no formato do cliente', async ({
    assert,
  }) => {
    const s = simularServicos({ bi: { corpo: RESPOSTA_BI } })
    try {
      const r = await new NifRepository().consultarComDetalhe(BI)

      assert.isTrue(r.found)
      assert.isTrue(r.disponivel)
      assert.equal(r.origem, 'bi')
      assert.isTrue(s.chamouBi())
      assert.isFalse(s.chamouNif(), 'com o BI encontrado, o portal do Minfin não faz falta')
      assert.match(s.urls[0], /\/consultar-bi\/000000000LA000$/)

      assert.equal(r.data?.nome, 'MARIA TESTE DA SILVA')
      assert.equal(r.data?.tipo_cliente, 'Pessoa Física')

      // As chaves são as de `cliente`: o frontend espalha este objecto no pedido de criação.
      assert.deepEqual(r.bi, {
        data_nascimento: '1990-01-31',
        genero: 'Feminino',
        estado_civil: 'Solteiro',
        naturalidade: 'HUAMBO',
        nacionalidade: 'ANGOLANA',
        nome_pai: 'JOAO TESTE DA SILVA',
        nome_mae: 'ANA TESTE DA SILVA',
        bi_data_emissao: '2020-02-02',
        bi_local_emissao: null,
      })
    } finally {
      s.restaurar()
    }
  })

  test('usa `nome` quando o BI não traz `nome_completo`', async ({ assert }) => {
    const s = simularServicos({
      bi: { corpo: biCom({ nome_completo: undefined, nome: 'SO NOME' }) },
    })
    try {
      const r = await new NifRepository().consultarComDetalhe(BI)
      assert.equal(r.data?.nome, 'SO NOME')
    } finally {
      s.restaurar()
    }
  })

  test('género e estado civil são traduzidos para os valores que a base de dados aceita', async ({
    assert,
  }) => {
    // `cliente.genero` e `cliente.estado_civil` são ENUM: um valor fora da lista é um 500 na
    // gravação, e a escrita do cliente falha por causa de um campo que ninguém pediu.
    const casos: Array<[string, 'genero' | 'estado_civil', string | null]> = [
      ['M', 'genero', 'Masculino'],
      ['F', 'genero', 'Feminino'],
      ['MASCULINO', 'genero', 'Masculino'],
      ['feminino', 'genero', 'Feminino'],
      ['', 'genero', null],
      ['X', 'genero', null],
      ['SOLTEIRO', 'estado_civil', 'Solteiro'],
      ['SOLTEIRA', 'estado_civil', 'Solteiro'],
      ['CASADO', 'estado_civil', 'Casado'],
      ['CASADA', 'estado_civil', 'Casado'],
      ['DIVORCIADO', 'estado_civil', 'Divorciado'],
      ['DIVORCIADA', 'estado_civil', 'Divorciado'],
      ['VIÚVO', 'estado_civil', 'Viúvo'],
      ['VIUVA', 'estado_civil', 'Viúvo'],
      // Não há valor para isto no enum — fica por preencher em vez de se inventar um.
      ['UNIÃO DE FACTO', 'estado_civil', null],
      ['', 'estado_civil', null],
    ]

    for (const [entrada, campo, esperado] of casos) {
      const s = simularServicos({
        bi: { corpo: biCom({ [campo === 'genero' ? 'genero' : 'estado_civil']: entrada }) },
      })
      try {
        const r = await new NifRepository().consultarComDetalhe(BI)
        assert.strictEqual(
          (r.bi as any)[campo],
          esperado,
          `${campo} "${entrada}" devia dar ${JSON.stringify(esperado)}`
        )
      } finally {
        s.restaurar()
      }
    }
  })

  test('datas fora de AAAA-MM-DD ficam por preencher em vez de partir a gravação', async ({
    assert,
  }) => {
    const s = simularServicos({
      bi: { corpo: biCom({ data_nasc: '31/01/1990', data_emissao: 'abc' }) },
    })
    try {
      const r = await new NifRepository().consultarComDetalhe(BI)
      assert.isTrue(r.found, 'datas ilegíveis não invalidam o resto do bilhete')
      assert.isNull(r.bi?.data_nascimento)
      assert.isNull(r.bi?.bi_data_emissao)
      assert.equal(r.bi?.naturalidade, 'HUAMBO')
    } finally {
      s.restaurar()
    }
  })

  test('texto vazio ou só espaços no bilhete fica por preencher', async ({ assert }) => {
    const s = simularServicos({
      bi: { corpo: biCom({ naturalidade: '   ', pai_nome_completo: '', emissao_local: '' }) },
    })
    try {
      const r = await new NifRepository().consultarComDetalhe(BI)
      assert.isNull(r.bi?.naturalidade)
      assert.isNull(r.bi?.nome_pai)
      assert.isNull(r.bi?.bi_local_emissao)
    } finally {
      s.restaurar()
    }
  })

  test('BI sem resultado cai para a consulta de NIF, sem perder o que já se sabia', async ({
    assert,
  }) => {
    const s = simularServicos({
      bi: { corpo: { sucess: false, message: 'BI não encontrado', data: null } },
      nif: { corpo: RESPOSTA_NIF_PARTICULAR },
    })
    try {
      const r = await new NifRepository().consultarComDetalhe(BI)

      assert.isTrue(r.found)
      assert.equal(r.origem, 'nif')
      assert.isNull(r.bi)
      assert.equal(r.data?.nome, 'MARIA TESTE DA SILVA')
      assert.equal(r.data?.tipo_cliente, 'Pessoa Física')
      assert.isTrue(s.chamouBi())
      assert.isTrue(s.chamouNif())
    } finally {
      s.restaurar()
    }
  })

  test('o serviço responder 404 ao BI também cai para o NIF', async ({ assert }) => {
    const s = simularServicos({
      bi: { ok: false, status: 404, corpo: { success: false } },
      nif: { corpo: RESPOSTA_NIF_PARTICULAR },
    })
    try {
      const r = await new NifRepository().consultarComDetalhe(BI)
      assert.equal(r.origem, 'nif')
      assert.isTrue(r.found)
    } finally {
      s.restaurar()
    }
  })

  test('portal do SME em baixo cai para o NIF', async ({ assert }) => {
    const s = simularServicos({
      bi: { ok: false, status: 504, corpo: null },
      nif: { corpo: RESPOSTA_NIF_PARTICULAR },
    })
    try {
      const r = await new NifRepository().consultarComDetalhe(BI)
      assert.equal(r.origem, 'nif')
      assert.isTrue(r.found)
      assert.isNull(r.bi)
    } finally {
      s.restaurar()
    }
  })

  test('com os dois serviços em baixo devolve disponivel:false e nunca lança', async ({
    assert,
  }) => {
    const s = simularServicos({
      bi: { erro: new Error('connect ECONNREFUSED') },
      nif: { erro: new Error('connect ECONNREFUSED') },
    })
    try {
      const r = await new NifRepository().consultarComDetalhe(BI)
      assert.isFalse(r.disponivel)
      assert.isFalse(r.found)
      assert.isNull(r.data)
      assert.isNull(r.bi)
    } finally {
      s.restaurar()
    }
  })

  test('timeout no BI não bloqueia: cai para o NIF', async ({ assert }) => {
    const erro = new Error('timed out')
    erro.name = 'TimeoutError'
    const s = simularServicos({ bi: { erro }, nif: { corpo: RESPOSTA_NIF_PARTICULAR } })
    try {
      const r = await new NifRepository().consultarComDetalhe(BI)
      assert.isTrue(r.found)
      assert.equal(r.origem, 'nif')
    } finally {
      s.restaurar()
    }
  })

  test('o NIF de uma empresa nunca toca no BI', async ({ assert }) => {
    const s = simularServicos({ nif: { corpo: RESPOSTA_NIF_EMPRESA } })
    try {
      const r = await new NifRepository().consultarComDetalhe('5002889978')

      assert.isFalse(s.chamouBi())
      assert.equal(r.origem, 'nif')
      assert.isNull(r.bi)
      assert.equal(r.data?.tipo_cliente, 'Pessoa Jurídica')
    } finally {
      s.restaurar()
    }
  })

  test('um identificador que não tem a forma de um BI segue o caminho do NIF', async ({
    assert,
  }) => {
    // Só letras, ou letras no sítio errado: não é um bilhete, não se pergunta ao SME.
    for (const nif of ['ABCDEFGH', 'LA000000000', '12345']) {
      const s = simularServicos({ nif: { corpo: RESPOSTA_NIF_EMPRESA } })
      try {
        await new NifRepository().consultarComDetalhe(nif)
        assert.isFalse(s.chamouBi(), `${nif} não é um BI`)
      } finally {
        s.restaurar()
      }
    }
  })

  test('aceita o BI em minúsculas e com espaços à volta', async ({ assert }) => {
    const s = simularServicos({ bi: { corpo: RESPOSTA_BI } })
    try {
      const r = await new NifRepository().consultarComDetalhe('  000000000la000 ')
      assert.equal(r.origem, 'bi')
      assert.match(s.urls[0], /\/consultar-bi\/000000000LA000$/)
    } finally {
      s.restaurar()
    }
  })

  test('NIF malformado é rejeitado sem chamar nenhum serviço', async ({ assert }) => {
    const s = simularServicos({ bi: { corpo: RESPOSTA_BI }, nif: { corpo: RESPOSTA_NIF_EMPRESA } })
    try {
      const r = await new NifRepository().consultarComDetalhe('000000000LA000/../x')
      assert.isFalse(r.found)
      assert.equal(s.urls.length, 0)
      assert.isNull(r.bi)
    } finally {
      s.restaurar()
    }
  })

  test('os dados do bilhete não ficam guardados na cache partilhada de NIF', async ({ assert }) => {
    // `nif_consulta` é partilhada entre empresas e por quem lá chega sem conta (registo
    // público). A filiação e a naturalidade de uma pessoa não têm nada que lá estar: só
    // chegam ao cliente se quem está a vender decidir registá-lo.
    const s = simularServicos({ bi: { corpo: RESPOSTA_BI } })
    try {
      await new NifRepository().consultarComDetalhe(BI)
      const linhas = await NifConsulta.query().where('nif', BI)
      assert.lengthOf(linhas, 0)
    } finally {
      s.restaurar()
    }
  })
})

test.group('consulta de NIF — o BI só se serve a quem tem conta', (group) => {
  cacheVazia(group)

  const ctx = (nif: string) => ({ params: { nif }, request: { input: () => undefined } }) as any

  test('a rota pública (registo de empresa) nunca consulta o BI', async ({ assert }) => {
    // A mesma acção serve `api/nif/:nif`, sem autenticação. Se ela devolvesse o bilhete, bastava
    // escrever um número num formulário público para obter a filiação e a data de nascimento
    // de qualquer pessoa.
    const s = simularServicos({ bi: { corpo: RESPOSTA_BI }, nif: { corpo: RESPOSTA_NIF_PARTICULAR } })
    try {
      const r: any = await new NifController().consultar(ctx(BI))

      assert.isFalse(s.chamouBi())
      assert.isTrue(s.chamouNif())
      assert.notProperty(r.data, 'bi')
      assert.equal(r.status, 200)
    } finally {
      s.restaurar()
    }
  })

  test('as rotas estão ligadas às acções certas: pública → consultar, domínio → consultarDetalhado', async ({
    assert,
  }) => {
    // O teste acima prova o que cada acção FAZ; este prova que a rota pública não foi
    // religada à acção que devolve o bilhete. É a troca de uma linha em start/*.ts que
    // transformaria o registo de empresa numa consulta pública da filiação de um cidadão.
    const todas = router.toJSON()
    const porNome = new Map<string, any>()
    for (const rotas of Object.values(todas)) {
      for (const r of rotas) if (r.name) porNome.set(r.name, r)
    }

    const publica = porNome.get('public_nif.consultar')
    const dominio = porNome.get('domain_nif.consultar')
    assert.exists(publica, 'rota pública de NIF desapareceu')
    assert.exists(dominio, 'rota de domínio de NIF desapareceu')

    assert.deepEqual((publica.handler as any).reference[1], 'consultar')
    assert.deepEqual((dominio.handler as any).reference[1], 'consultarDetalhado')
  })

  test('a rota de domínio (autenticada) devolve o bilhete', async ({ assert }) => {
    const s = simularServicos({ bi: { corpo: RESPOSTA_BI } })
    try {
      const r: any = await new NifController().consultarDetalhado(ctx(BI))

      assert.isTrue(s.chamouBi())
      assert.equal(r.data.origem, 'bi')
      assert.equal(r.data.bi.naturalidade, 'HUAMBO')
      assert.equal(r.status, 200)
    } finally {
      s.restaurar()
    }
  })
})

test.group('cliente — dados do bilhete de identidade', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  const DADOS_BI = {
    data_nascimento: '1990-01-31',
    genero: 'Feminino',
    estado_civil: 'Solteiro',
    naturalidade: 'HUAMBO',
    nacionalidade: 'ANGOLANA',
    nome_pai: 'JOAO TESTE DA SILVA',
    nome_mae: 'ANA TESTE DA SILVA',
    bi_data_emissao: '2020-02-02',
    bi_local_emissao: 'LUANDA',
  }

  test('o cliente criado a partir do BI guarda os dados do bilhete', async ({ assert }) => {
    const { empresa } = await createTenant()

    const payload = await createclienteValidator.validate({
      tipo: 'Pessoa Física',
      nome: 'MARIA TESTE DA SILVA',
      nif: BI,
      ...DADOS_BI,
    })
    const criado = await new ClienteRepository().create({
      ...payload,
      company_alias: empresa.company_alias,
    } as any)

    const guardado = await Cliente.findOrFail(criado.id)
    assert.equal(guardado.genero, 'Feminino')
    assert.equal(guardado.estado_civil, 'Solteiro')
    assert.equal(guardado.naturalidade, 'HUAMBO')
    assert.equal(guardado.nacionalidade, 'ANGOLANA')
    assert.equal(guardado.nome_pai, 'JOAO TESTE DA SILVA')
    assert.equal(guardado.nome_mae, 'ANA TESTE DA SILVA')
    assert.equal(guardado.bi_local_emissao, 'LUANDA')

    // As datas são comparadas como texto formatado pelo MySQL: ler um DATE para `Date` e
    // formatá-lo no fuso da máquina é como se perde um dia sem ninguém reparar.
    const linha = await db
      .from('cliente')
      .where('id', criado.id)
      .select(
        db.raw("DATE_FORMAT(data_nascimento, '%Y-%m-%d') AS data_nascimento"),
        db.raw("DATE_FORMAT(bi_data_emissao, '%Y-%m-%d') AS bi_data_emissao")
      )
      .firstOrFail()
    assert.equal(linha.data_nascimento, '1990-01-31')
    assert.equal(linha.bi_data_emissao, '2020-02-02')
  })

  test('os dados do bilhete são todos opcionais', async ({ assert }) => {
    // Regra do projecto: um campo novo tem de ser opcional ou ter valor por omissão — senão
    // o registo de cliente que já existe (e o que vem do formulário) deixa de funcionar.
    const { empresa } = await createTenant()

    const payload = await createclienteValidator.validate({
      tipo: 'Pessoa Física',
      nome: 'SEM BILHETE',
    })
    const criado = await new ClienteRepository().create({
      ...payload,
      company_alias: empresa.company_alias,
    } as any)

    const guardado = await Cliente.findOrFail(criado.id)
    assert.isNull(guardado.naturalidade)
    assert.isNull(guardado.nome_pai)
    assert.isNull(guardado.bi_data_emissao)
  })

  test('actualizar um cliente aceita e grava os dados do bilhete', async ({ assert }) => {
    const { empresa } = await createTenant()
    const repo = new ClienteRepository()
    const criado = await repo.create({
      tipo: 'Pessoa Física',
      nome: 'A COMPLETAR',
      company_alias: empresa.company_alias,
    } as any)

    const payload = await updateclienteValidator.validate({
      naturalidade: 'BENGUELA',
      nome_mae: 'ANA TESTE DA SILVA',
    })
    await repo.update(criado.id, payload as any, empresa.company_alias)

    const guardado = await Cliente.findOrFail(criado.id)
    assert.equal(guardado.naturalidade, 'BENGUELA')
    assert.equal(guardado.nome_mae, 'ANA TESTE DA SILVA')
  })

  test('o apóstrofo dos nomes do bilhete chega à base de dados tal como é', async ({ assert }) => {
    // N'GOLA e D'ALMEIDA são nomes comuns. Escapados como `N&#x27;GOLA`, apareciam assim no ecrã.
    const payload = await createclienteValidator.validate({
      tipo: 'Pessoa Física',
      nome: 'X',
      naturalidade: "N'DALATANDO",
      nome_pai: "JOAO N'GOLA",
      nome_mae: "ANA D'ALMEIDA & SILVA",
    })
    assert.equal(payload.naturalidade, "N'DALATANDO")
    assert.equal(payload.nome_pai, "JOAO N'GOLA")
    assert.equal(payload.nome_mae, "ANA D'ALMEIDA & SILVA")
  })

  test('data de emissão ilegível é recusada pelo validador, não pela base de dados', async ({
    assert,
  }) => {
    await assert.rejects(() =>
      createclienteValidator.validate({
        tipo: 'Pessoa Física',
        nome: 'X',
        bi_data_emissao: '31/01/2020',
      })
    )
  })
})
