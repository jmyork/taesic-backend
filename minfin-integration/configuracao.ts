/**
 * Configuração da integração com a facturação electrónica da AGT (API v2).
 *
 * ── Porque é que isto não está em `start/env.ts` ──────────────────────────────
 *
 * Por decisão deliberada de manter o módulo inteiro dentro de
 * `minfin-integration/`: ele arranca, valida-se e falha sozinho, e pode ser
 * copiado para outro serviço sem arrastar meio `start/`. O preço é não haver
 * validação no arranque da aplicação — quem quiser essa rede acrescenta o bloco
 * do fim do `README.md` a `start/env.ts` e nada aqui muda.
 *
 * A validação acontece na PRIMEIRA utilização, não na importação: importar este
 * ficheiro num teste que só quer as tabelas do domínio não pode exigir chaves
 * RSA no ambiente.
 */

import { readFileSync } from 'node:fs'

/**
 * Os dois ambientes da AGT, com os endereços publicados no Portal do Parceiro.
 *
 * Estão no código e não no `.env` porque são endereços públicos e fixos, e
 * porque escrevê-los à mão em cada instalação é uma oportunidade de os escrever
 * mal. `MINFIN_BASE_URL` continua a existir para apontar a um duplo ou a um
 * endereço novo sem esperar por um deploy.
 */
export const AMBIENTES = {
  homologacao: 'https://sifphml.minfin.gov.ao/sigt/fe/v1',
  producao: 'https://sifp.minfin.gov.ao/sigt/fe/v1',
} as const

export type Ambiente = keyof typeof AMBIENTES

export interface ConfiguracaoMinfin {
  /** Base dos endpoints, sem barra final. */
  baseUrl: string
  /** Qual dos ambientes foi escolhido. `null` quando `MINFIN_BASE_URL` manda. */
  ambiente: Ambiente | null
  /**
   * Credenciais de HTTP Basic, pedidas por email a
   * `produtores.dfe.dcrr.agt@minfin.gov.ao`.
   *
   * A autenticação é `Authorization: Basic base64(utilizador:palavraPasse)` em
   * TODAS as chamadas. Não é opcional e não tem alternativa documentada — sem
   * isto nenhuma chamada passa do portão.
   */
  utilizador: string
  palavraPasse: string
  /** NIF do contribuinte emissor. */
  nif: string
  /** `"2.0"` na v2. */
  schemaVersion: string
  software: {
    /** `productId`. */
    nome: string
    /** `productVersion`. */
    versao: string
    /** `softwareValidationNumber`, atribuído pela AGT na certificação. */
    numeroCertificacao: string
    /**
     * `signatureVersion`. Obrigatório na tabela de `registarFactura`, ausente
     * das dos outros serviços; o exemplo oficial usa `1`.
     */
    versaoDaAssinatura: number
  }
  /**
   * `establishmentNumber` — obrigatório em `solicitarSerie` e `listarSeries`.
   *
   * Conceito novo na v2: o estabelecimento/agência que pede a série. A
   * documentação diz que "SEDE" é aceitável para testes.
   */
  estabelecimento: string
  /** Chave privada do PRODUTOR de software, PEM. Gerada por nós. */
  chavePrivadaProdutor: string
  /**
   * Chave privada do CONTRIBUINTE emissor, PEM.
   *
   * ⚠️ Esta chave é **emitida pela AGT** e obtida na conta do contribuinte no
   * portal — não é gerada por nós. Ver `README.md`, "Chaves: quem emite o quê".
   */
  chavePrivadaEmissor: string
  timeoutMs: number
  /**
   * Casas decimais com que os totais são comparados às somas das linhas.
   *
   * 2 é o que a v2 exige explicitamente (`taxPayable` e `grossTotal` são
   * declarados com "Max 2 decimals").
   */
  casasDecimais: number
  /** Ligar o registo do pedido/resposta em `minfin_submissao`. */
  registarPayloads: boolean
}

let cache: ConfiguracaoMinfin | null = null

class ConfiguracaoInvalida extends Error {
  constructor(problemas: string[]) {
    super(
      'Configuração da integração MINFIN incompleta ou inválida:\n' +
        problemas.map((p) => `  - ${p}`).join('\n') +
        '\n\nVer minfin-integration/README.md, secção "Variáveis de ambiente".'
    )
    this.name = 'ConfiguracaoInvalida'
  }
}

function texto(nome: string): string | undefined {
  const valor = process.env[nome]
  return valor === undefined || valor.trim() === '' ? undefined : valor.trim()
}

function inteiro(nome: string, omissao: number, problemas: string[]): number {
  const bruto = texto(nome)
  if (bruto === undefined) return omissao

  const valor = Number(bruto)
  if (!Number.isFinite(valor) || !Number.isInteger(valor) || valor < 0) {
    problemas.push(`${nome} tem de ser um inteiro não negativo (recebido: "${bruto}").`)
    return omissao
  }
  return valor
}

function booleano(nome: string, omissao: boolean): boolean {
  const bruto = texto(nome)?.toLowerCase()
  if (bruto === undefined) return omissao
  return bruto === 'true' || bruto === '1' || bruto === 'sim'
}

/**
 * Lê a chave de `<NOME>` (PEM literal) ou de `<NOME>_FILE` (caminho).
 *
 * As duas formas existem porque as duas aparecem na prática: um PEM inteiro numa
 * variável de ambiente sobrevive mal a `\n` mal escapados, e um caminho não
 * serve num contentor sem volume. Se as duas estiverem presentes ganha o
 * ficheiro — é a que se consegue rodar sem reiniciar o processo.
 */
function chavePem(nome: string, problemas: string[]): string {
  const caminho = texto(`${nome}_FILE`)

  if (caminho !== undefined) {
    try {
      const conteudo = readFileSync(caminho, 'utf8')
      if (!conteudo.includes('PRIVATE KEY')) {
        problemas.push(
          `${nome}_FILE aponta para "${caminho}", que não contém uma chave privada PEM.`
        )
      }
      return conteudo
    } catch (erro: any) {
      problemas.push(
        `${nome}_FILE aponta para "${caminho}", que não pôde ser lido: ${erro?.code ?? erro?.message}.`
      )
      return ''
    }
  }

  const literal = texto(nome)
  if (literal === undefined) {
    problemas.push(`${nome} (ou ${nome}_FILE) é obrigatória.`)
    return ''
  }

  // Um PEM colado numa variável de ambiente chega quase sempre com os `\n`
  // literais em vez de quebras de linha. Sem isto, o `node:crypto` recusa a
  // chave com "error:09... PEM routines::no start line", que não diz porquê.
  const normalizada = literal.includes('\\n') ? literal.replace(/\\n/g, '\n') : literal

  if (!normalizada.includes('PRIVATE KEY')) {
    problemas.push(
      `${nome} não parece uma chave privada PEM (falta o cabeçalho "-----BEGIN ... PRIVATE KEY-----").`
    )
  }

  return normalizada
}

function ler(): ConfiguracaoMinfin {
  const problemas: string[] = []

  const ambienteBruto = texto('MINFIN_AMBIENTE') ?? 'homologacao'
  if (ambienteBruto !== 'homologacao' && ambienteBruto !== 'producao') {
    problemas.push(
      `MINFIN_AMBIENTE tem de ser "homologacao" ou "producao" (recebido: "${ambienteBruto}").`
    )
  }

  const baseUrlExplicita = texto('MINFIN_BASE_URL')
  if (baseUrlExplicita !== undefined && !/^https?:\/\//i.test(baseUrlExplicita)) {
    problemas.push(
      `MINFIN_BASE_URL tem de começar por http:// ou https:// (recebido: "${baseUrlExplicita}").`
    )
  }

  const utilizador = texto('MINFIN_UTILIZADOR')
  const palavraPasse = texto('MINFIN_PALAVRA_PASSE')

  if (utilizador === undefined) {
    problemas.push(
      'MINFIN_UTILIZADOR é obrigatória (credencial de HTTP Basic; pede-se por email a produtores.dfe.dcrr.agt@minfin.gov.ao).'
    )
  }
  if (palavraPasse === undefined) {
    problemas.push('MINFIN_PALAVRA_PASSE é obrigatória (credencial de HTTP Basic).')
  }

  const nif = texto('MINFIN_NIF')
  if (nif === undefined) {
    problemas.push('MINFIN_NIF é obrigatória.')
  } else if (nif.length > 15) {
    problemas.push(
      `MINFIN_NIF excede os 15 caracteres do campo taxRegistrationNumber (${nif.length}).`
    )
  }

  const nome = texto('MINFIN_SOFTWARE_NOME')
  const versao = texto('MINFIN_SOFTWARE_VERSAO')
  const certificacao = texto('MINFIN_SOFTWARE_CERTIFICACAO')

  if (nome === undefined) problemas.push('MINFIN_SOFTWARE_NOME é obrigatória (productId).')
  if (versao === undefined) problemas.push('MINFIN_SOFTWARE_VERSAO é obrigatória (productVersion).')
  if (certificacao === undefined) {
    problemas.push(
      'MINFIN_SOFTWARE_CERTIFICACAO é obrigatória (softwareValidationNumber, atribuído pela AGT na certificação; sem ele a chamada devolve E07).'
    )
  }

  const estabelecimento = texto('MINFIN_ESTABELECIMENTO')
  if (estabelecimento === undefined) {
    problemas.push(
      'MINFIN_ESTABELECIMENTO é obrigatória (establishmentNumber; a documentação aceita "SEDE" em ambiente de testes).'
    )
  } else if (estabelecimento.length > 200) {
    problemas.push(`MINFIN_ESTABELECIMENTO excede os 200 caracteres (${estabelecimento.length}).`)
  }

  const chavePrivadaProdutor = chavePem('MINFIN_CHAVE_PRODUTOR', problemas)
  const chavePrivadaEmissor = chavePem('MINFIN_CHAVE_EMISSOR', problemas)

  const timeoutMs = inteiro('MINFIN_TIMEOUT_MS', 30_000, problemas)
  const casasDecimais = inteiro('MINFIN_CASAS_DECIMAIS', 2, problemas)
  const versaoDaAssinatura = inteiro('MINFIN_VERSAO_ASSINATURA', 1, problemas)

  if (problemas.length > 0) throw new ConfiguracaoInvalida(problemas)

  const ambiente = ambienteBruto as Ambiente

  return {
    baseUrl: (baseUrlExplicita ?? AMBIENTES[ambiente]).replace(/\/+$/, ''),
    ambiente: baseUrlExplicita === undefined ? ambiente : null,
    utilizador: utilizador!,
    palavraPasse: palavraPasse!,
    nif: nif!,
    schemaVersion: texto('MINFIN_SCHEMA_VERSION') ?? '2.0',
    software: {
      nome: nome!,
      versao: versao!,
      numeroCertificacao: certificacao!,
      versaoDaAssinatura,
    },
    estabelecimento: estabelecimento!,
    chavePrivadaProdutor,
    chavePrivadaEmissor,
    timeoutMs,
    casasDecimais,
    registarPayloads: booleano('MINFIN_REGISTAR_PAYLOADS', true),
  }
}

/** A configuração, lida e validada uma vez. Lança se estiver incompleta. */
export function configuracao(): ConfiguracaoMinfin {
  cache ??= ler()
  return cache
}

/**
 * Substitui a configuração — para testes e para o simulador, que precisam de
 * apontar o cliente a um servidor local sem mexer no ambiente do processo.
 */
export function definirConfiguracao(parcial: Partial<ConfiguracaoMinfin>): ConfiguracaoMinfin {
  cache = { ...(cache ?? CONFIGURACAO_DE_TESTE), ...parcial }
  return cache
}

/** Volta a ler do ambiente na próxima chamada. */
export function limparConfiguracao(): void {
  cache = null
}

/**
 * Base neutra para `definirConfiguracao()`. Chaves vazias de propósito: quem a
 * usa tem de fornecer as suas, e uma chave falsa aqui seria uma armadilha à
 * espera de ser copiada para produção.
 */
export const CONFIGURACAO_DE_TESTE: ConfiguracaoMinfin = {
  baseUrl: 'http://127.0.0.1:0',
  ambiente: null,
  utilizador: 'teste',
  palavraPasse: 'teste',
  nif: '5000000000',
  schemaVersion: '2.0',
  software: {
    nome: 'taesic',
    versao: '0.0.0',
    numeroCertificacao: 'C_000',
    versaoDaAssinatura: 1,
  },
  estabelecimento: 'SEDE',
  chavePrivadaProdutor: '',
  chavePrivadaEmissor: '',
  timeoutMs: 30_000,
  casasDecimais: 2,
  registarPayloads: false,
}
