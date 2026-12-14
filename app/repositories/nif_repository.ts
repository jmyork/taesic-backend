import { DateTime } from 'luxon'
import env from '#start/env'
import NifConsulta from '#models/nif_consulta'

/**
 * Resultado normalizado de uma consulta de NIF.
 *
 * `found` e `disponivel` são coisas DIFERENTES e o chamador precisa de as distinguir:
 * - `disponivel: false` → não conseguimos falar com o portal (serviço em baixo, timeout).
 *   NUNCA deve impedir o utilizador de continuar (fechar a venda, registar o cliente).
 * - `disponivel: true, found: false` → falámos com o portal e o NIF não existe mesmo.
 */
export interface NifResultado {
  nif: string
  found: boolean
  disponivel: boolean
  cached: boolean
  consultado_em: string | null
  data: {
    nome: string | null
    tipo: string | null
    estado: string | null
    inadimplente: string | null
    regime_iva: string | null
    /** Derivado de `tipo` — mapeia para o enum de `cliente.tipo`, para o frontend poder
     * escolher o formulário certo (empresa vs particular) sem o perguntar. */
    tipo_cliente: 'Pessoa Jurídica' | 'Pessoa Física' | null
  } | null
  message: string
}

/**
 * O que o bilhete de identidade traz a mais do que o NIF, já no formato de `cliente`.
 *
 * As chaves são as das colunas de `cliente` de propósito: o frontend espalha este objecto no
 * pedido de criação, sem tradução nenhuma do seu lado. `genero` e `estado_civil` são ENUM na
 * base de dados, por isso aqui só saem valores que ela aceita — ou `null`.
 */
export interface DadosDoBilhete {
  data_nascimento: string | null
  genero: 'Masculino' | 'Feminino' | null
  estado_civil: 'Solteiro' | 'Casado' | 'Divorciado' | 'Viúvo' | null
  naturalidade: string | null
  nacionalidade: string | null
  nome_pai: string | null
  nome_mae: string | null
  bi_data_emissao: string | null
  bi_local_emissao: string | null
}

/**
 * Resultado de `consultarComDetalhe`: o mesmo de `consultar`, mais de onde vieram os dados e,
 * quando vieram do bilhete, o que ele diz da pessoa.
 */
export interface NifResultadoDetalhado extends NifResultado {
  origem: 'bi' | 'nif'
  bi: DadosDoBilhete | null
}

/**
 * O NIF de uma pessoa singular é o número do seu bilhete de identidade: nove dígitos, duas
 * letras, três dígitos. O de uma empresa são dez dígitos. É a forma — e não o `Tipo` que o
 * portal devolve — que decide, porque é preciso decidir ANTES de consultar: o BI é outro portal.
 *
 * Mais largo do que "9+2+3" de propósito: um falso positivo custa uma consulta ao BI que não
 * encontra nada (e a queda para o NIF); um falso negativo deixava um particular sem os dados.
 */
function ehNumeroDeBilhete(nif: string): boolean {
  return /^\d+[A-Z]{2}\d+$/.test(nif)
}

function texto(valor: unknown): string | null {
  if (typeof valor !== 'string' && typeof valor !== 'number') return null
  const limpo = String(valor).trim()
  return limpo === '' ? null : limpo
}

/** Só datas que existem, em AAAA-MM-DD. O SME pode devolver `0000-00-00` ou texto livre. */
function dataIso(valor: unknown): string | null {
  const t = texto(valor)
  if (!t || !/^\d{4}-\d{2}-\d{2}$/.test(t)) return null
  return DateTime.fromFormat(t, 'yyyy-MM-dd').isValid ? t : null
}

/** Maiúsculas e sem acentos, para comparar "VIÚVA" com "VIUVA" sem depender de como vem. */
function normalizar(valor: unknown): string {
  return (texto(valor) ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
}

function traduzirGenero(valor: unknown): DadosDoBilhete['genero'] {
  const g = normalizar(valor)
  if (g === 'M' || g === 'MASCULINO') return 'Masculino'
  if (g === 'F' || g === 'FEMININO') return 'Feminino'
  return null
}

/**
 * O bilhete diz "SOLTEIRA", "CASADO", "VIÚVA"…; a coluna aceita quatro valores no masculino.
 * O que não encaixa ("UNIÃO DE FACTO") fica por preencher: inventar um dos quatro seria
 * registar uma afirmação falsa sobre a pessoa.
 */
function traduzirEstadoCivil(valor: unknown): DadosDoBilhete['estado_civil'] {
  const e = normalizar(valor)
  if (e.startsWith('SOLTEIR')) return 'Solteiro'
  if (e.startsWith('CASAD')) return 'Casado'
  if (e.startsWith('DIVORCIAD')) return 'Divorciado'
  if (e.startsWith('VIUV')) return 'Viúvo'
  return null
}

/** O portal devolve `Tipo` como "COLECTIVO - Empresa" ou "SINGULAR - ...". */
function derivarTipoCliente(tipo: string | null): 'Pessoa Jurídica' | 'Pessoa Física' | null {
  if (!tipo) return null
  const t = tipo.toUpperCase()
  if (t.includes('COLECTIVO') || t.includes('COLETIVO')) return 'Pessoa Jurídica'
  if (t.includes('SINGULAR')) return 'Pessoa Física'
  return null
}

export default class NifRepository {
  private baseUrl() {
    return (env.get('NIF_API_URL') ?? 'http://127.0.0.1:3400').replace(/\/+$/, '')
  }

  private timeoutMs() {
    // 20s cobre o pior caso medido (~15s quando o browser do scraper ainda está
    // por lançar). Só a 1.ª consulta de cada NIF paga isto — as seguintes vêm da
    // cache. Se estourar, devolvemos `disponivel: false` e ninguém fica bloqueado.
    return env.get('NIF_API_TIMEOUT_MS') ?? 20_000
  }

  private cacheDias() {
    return env.get('NIF_CACHE_DIAS') ?? 30
  }

  private paraResultado(linha: NifConsulta, cached: boolean): NifResultado {
    return {
      nif: linha.nif,
      found: Boolean(linha.found),
      disponivel: true,
      cached,
      consultado_em: linha.consultado_em?.toISO() ?? null,
      data: linha.found
        ? {
            nome: linha.nome,
            tipo: linha.tipo,
            estado: linha.estado,
            inadimplente: linha.inadimplente,
            regime_iva: linha.regime_iva,
            tipo_cliente: derivarTipoCliente(linha.tipo),
          }
        : null,
      message: linha.found
        ? 'Consulta realizada com sucesso.'
        : `Nenhum contribuinte encontrado para o NIF ${linha.nif}.`,
    }
  }

  /**
   * Consulta um NIF, servindo da cache sempre que possível.
   *
   * Nunca lança por indisponibilidade do serviço externo — devolve
   * `disponivel: false`. Isso é intencional: quem chama isto está a meio de uma venda
   * ou de um registo, e um portal do Estado em baixo não pode bloquear o negócio.
   */
  async consultar(nifBruto: string, opcoes?: { force?: boolean }): Promise<NifResultado> {
    const nif = nifBruto.trim().toUpperCase()

    if (!/^[A-Z0-9]+$/.test(nif)) {
      return {
        nif,
        found: false,
        disponivel: true,
        cached: false,
        consultado_em: null,
        data: null,
        message: 'NIF inválido — só são permitidas letras e números.',
      }
    }

    const emCache = await NifConsulta.findBy('nif', nif)

    if (emCache && !opcoes?.force) {
      const validoAte = emCache.consultado_em?.plus({ days: this.cacheDias() })
      if (validoAte && validoAte > DateTime.now()) {
        return this.paraResultado(emCache, true)
      }
    }

    let corpo: any
    try {
      const resposta = await fetch(`${this.baseUrl()}/consultar-nif/${encodeURIComponent(nif)}`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(this.timeoutMs()),
      })

      // 4xx/5xx do serviço de consulta (inclui o 504 que ele devolve quando o portal
      // do Minfin demora demasiado). Tratado como indisponibilidade, não como "não existe".
      if (!resposta.ok) {
        return this.indisponivel(nif, emCache, `O serviço de consulta respondeu ${resposta.status}.`)
      }

      corpo = await resposta.json()
    } catch (erro: any) {
      const motivo =
        erro?.name === 'TimeoutError' || erro?.name === 'AbortError'
          ? 'A consulta ao portal do Minfin excedeu o tempo limite.'
          : 'Não foi possível contactar o serviço de consulta de NIF.'
      return this.indisponivel(nif, emCache, motivo)
    }

    const dados = corpo?.data ?? null
    const found = Boolean(corpo?.found)

    // O scraper devolve as chaves tal como aparecem no portal (com acentos e espaços).
    const linha =
      emCache ??
      new NifConsulta().fill({ nif } as any)

    linha.nif = nif
    linha.found = found
    linha.nome = dados?.['Nome'] ?? null
    linha.tipo = dados?.['Tipo'] ?? null
    linha.estado = dados?.['Estado'] ?? null
    linha.inadimplente = dados?.['Inadimplente'] ?? null
    linha.regime_iva = dados?.['Regime de IVA'] ?? null
    linha.raw = dados ? JSON.stringify(dados) : null
    linha.consultado_em = DateTime.now()
    await linha.save()

    return this.paraResultado(linha, false)
  }

  /**
   * Consulta um NIF devolvendo, quando é de um particular, o que o bilhete de identidade diz
   * dele — que é muito mais do que o portal do Minfin (nome, estado, regime de IVA).
   *
   * - **Particular** (o NIF tem a forma de um número de BI): consulta o BI. Se o encontra, é
   *   dele que vêm os dados (`origem: 'bi'`).
   * - **Tudo o resto** — empresas, e o particular cujo bilhete não se encontra ou cujo portal
   *   está em baixo: segue o caminho de sempre, `consultar()` (`origem: 'nif'`, `bi: null`).
   *   Não há regressão possível para quem já funcionava, e um portal do SME em baixo nunca
   *   impede de registar o cliente.
   *
   * **Sem cache, de propósito.** `nif_consulta` é partilhada entre empresas e por quem lá chega
   * sem conta (o registo de empresa é público). A filiação e a naturalidade de uma pessoa não
   * têm lá nada que fazer: só ficam guardadas se quem está a vender decidir registar o cliente,
   * e então ficam no cliente, que é dessa empresa e de mais ninguém. O custo é uma consulta ao
   * SME por pesquisa, que é um `fetch` simples (não um browser) e é rápida.
   *
   * **Só para quem tem conta.** Esta é a única via para o bilhete: a acção pública
   * (`api/nif/:nif`) continua a usar `consultar()`. Ver `NifController`.
   */
  async consultarComDetalhe(
    nifBruto: string,
    opcoes?: { force?: boolean }
  ): Promise<NifResultadoDetalhado> {
    const nif = nifBruto.trim().toUpperCase()

    if (ehNumeroDeBilhete(nif)) {
      const doBilhete = await this.consultarBilhete(nif)
      if (doBilhete) return doBilhete
    }

    const resultado = await this.consultar(nif, opcoes)
    return { ...resultado, origem: 'nif', bi: null }
  }

  /**
   * `null` quando não há bilhete a devolver — não encontrado, serviço em baixo, resposta
   * ilegível —, e o chamador cai para o NIF. Nunca lança: o que está em jogo é uma pessoa a
   * ser registada ao balcão.
   */
  private async consultarBilhete(bi: string): Promise<NifResultadoDetalhado | null> {
    let corpo: any
    try {
      const resposta = await fetch(`${this.baseUrl()}/consultar-bi/${encodeURIComponent(bi)}`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(this.timeoutMs()),
      })
      // 404 = o serviço não encontrou o bilhete; 5xx = o portal do SME falhou. Para quem
      // chama dá no mesmo: sem bilhete, tenta o NIF.
      if (!resposta.ok) return null
      corpo = await resposta.json()
    } catch {
      return null
    }

    // O serviço do SME escreve `sucess` (sem o segundo "c"); aceita-se as duas grafias para não
    // depender de alguém ter corrigido o erro de ortografia do outro lado.
    const dados = corpo?.data
    if (corpo?.sucess === false || corpo?.success === false) return null
    if (!dados || typeof dados !== 'object' || Array.isArray(dados)) return null

    const nome = texto(dados.nome_completo) ?? texto(dados.nome)
    if (!nome) return null

    return {
      nif: bi,
      found: true,
      disponivel: true,
      cached: false,
      consultado_em: DateTime.now().toISO(),
      data: {
        nome,
        tipo: 'SINGULAR',
        // O bilhete não diz nada do estado fiscal nem do IVA — são do portal do Minfin.
        estado: null,
        inadimplente: null,
        regime_iva: null,
        tipo_cliente: 'Pessoa Física',
      },
      message: 'Consulta realizada com sucesso.',
      origem: 'bi',
      bi: {
        data_nascimento: dataIso(dados.data_nasc),
        genero: traduzirGenero(dados.genero),
        estado_civil: traduzirEstadoCivil(dados.estado_civil),
        naturalidade: texto(dados.naturalidade),
        nacionalidade: texto(dados.nacionalidade_nome),
        nome_pai: texto(dados.pai_nome_completo),
        nome_mae: texto(dados.mae_nome_completo),
        bi_data_emissao: dataIso(dados.data_emissao),
        bi_local_emissao: texto(dados.emissao_local),
      },
    }
  }

  /**
   * Serviço externo indisponível. Se houver uma consulta anterior em cache (mesmo
   * expirada), devolve-a — dados velhos são melhores do que nenhuns —, mas assinala
   * `cached: true` e o motivo na mensagem.
   */
  private indisponivel(nif: string, emCache: NifConsulta | null, motivo: string): NifResultado {
    if (emCache) {
      const antigo = this.paraResultado(emCache, true)
      return { ...antigo, message: `${motivo} A mostrar a última consulta guardada.` }
    }
    return {
      nif,
      found: false,
      disponivel: false,
      cached: false,
      consultado_em: null,
      data: null,
      message: motivo,
    }
  }
}
