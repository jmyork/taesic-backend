/**
 * Os cenários.
 *
 * "Deve ser simulado os cenários sempre, não assumir que alguma coisa está
 * certa" — é este ficheiro. Cada regra de validação local tem aqui um caso que a
 * faz disparar E um caso vizinho que a faz NÃO disparar; cada modo de falha da
 * rede tem aqui uma simulação; cada divergência da documentação que resolvemos
 * por interpretação tem aqui a prova de que a interpretação escolhida é a que o
 * código executa.
 *
 * Um grupo inteiro — "Alinhamento com a v2" — existe só para fixar as mudanças
 * face ao PDF v1.5: são as que um leitor do PDF assume estarem de uma maneira e
 * estão de outra, e cada uma delas produz uma rejeição silenciosa.
 *
 * A lista é consumida por dois corredores:
 *   - `executar.ts`             — `npx tsx minfin-integration/simulador/executar.ts`
 *   - `testes/cenarios.spec.ts` — `node ace test minfin`
 *
 * O mesmo código nos dois, para que "passou nos testes" e "passou no simulador"
 * não possam divergir.
 */

import { generateKeyPairSync } from 'node:crypto'
import {
  AssinaturaSimulada,
  JwsCompactoRs256,
  payloadDocumento,
  payloadSoftware,
} from '../assinatura/jws.js'
import { ClienteAgt, type DocumentoParaRegisto, type Resultado } from '../cliente/cliente_agt.js'
import { lerErros } from '../cliente/normalizacao.js'
import { AMBIENTES, CONFIGURACAO_DE_TESTE, type ConfiguracaoMinfin } from '../configuracao.js'
import { descreverErro, erroEhTransitorio } from '../dominio/codigos_erro.js'
import {
  ESTADOS_DE_VALIDACAO,
  adquirenteRecusou,
  aguardaAdquirente,
  resultadoEFinal,
  validacaoEValida,
  validacaoTemPenalidade,
} from '../dominio/estados.js'
import { isencaoValida } from '../dominio/isencoes.js'
import { TAXAS_IEC, pautaConhecida, taxaIec } from '../dominio/taxas_iec.js'
import { VERBAS_APLICAVEIS, VERBAS_DE_SELO, verbaDeSelo } from '../dominio/taxas_selo.js'
import { impostoDeSelo, impostoEspecialDeConsumo } from '../dominio/calculo_de_impostos.js'
import { exigeRecibo } from '../dominio/tipos_documento.js'
import { ESPECIFICACAO_DO_QR, urlDoQrCode } from '../qrcode/qrcode.js'
import { cabecalhoBasic } from '../transporte/http.js'
import { arredondar, montantesIguais } from '../validacao/formatos.js'
import { validarRegistarFactura, type Violacao } from '../validacao/regras.js'
import { igual, naoTemCodigo, temCodigo, verdade } from './assercoes.js'
import {
  correccaoDeDocumento,
  facturaEmDivisa,
  facturaIsenta,
  facturaSimples,
  guiaDeFornecimento,
  notaDeCredito,
  recibo,
} from './exemplos.js'
import { ServidorAgtSimulado, type OpcoesDoSimulador } from './servidor_agt_simulado.js'

export interface Cenario {
  grupo: string
  nome: string
  executar(): Promise<void> | void
}

/* ────────────────────────────────────────────────────────────────────────────
 * Andaimes
 * ──────────────────────────────────────────────────────────────────────────── */

/**
 * Um par de chaves RSA gerado uma vez por processo.
 *
 * 2048 bits porque é o mínimo que a documentação exige, e porque é esse tamanho
 * que produz os 342 caracteres de assinatura que não cabem nos 256 declarados —
 * o cenário do comprimento precisa de chaves reais para provar o que prova.
 */
let chaves: { publicKey: string; privateKey: string } | null = null

function chavesDeTeste() {
  chaves ??= generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  })
  return chaves
}

export function configuracaoDeCenario(
  sobrepor: Partial<ConfiguracaoMinfin> = {}
): ConfiguracaoMinfin {
  const { privateKey } = chavesDeTeste()

  return {
    ...CONFIGURACAO_DE_TESTE,
    chavePrivadaProdutor: privateKey,
    chavePrivadaEmissor: privateKey,
    ...sobrepor,
  }
}

/** Um cliente com relógio e identificadores fixos — payloads reproduzíveis. */
export function clienteDeCenario(sobrepor: Partial<ConfiguracaoMinfin> = {}) {
  return new ClienteAgt({
    configuracao: configuracaoDeCenario(sobrepor),
    assinatura: new AssinaturaSimulada(),
    relogio: () => new Date('2025-11-04T14:30:00.000Z'),
    gerarId: () => '550e8400-e29b-41d4-a716-446655440000',
  })
}

/** Arranca o simulador, corre o corpo, e desliga-o mesmo que o corpo rebente. */
async function comServidor<T>(
  opcoes: OpcoesDoSimulador,
  corpo: (baseUrl: string, servidor: ServidorAgtSimulado) => Promise<T>
): Promise<T> {
  const servidor = new ServidorAgtSimulado(opcoes)
  const baseUrl = await servidor.iniciar()

  try {
    return await corpo(baseUrl, servidor)
  } finally {
    await servidor.parar()
  }
}

const codigos = (violacoes: Violacao[]) => violacoes.map((v) => v.idError)
const codigosDeFalha = (r: Resultado<unknown>) => (r.ok ? [] : r.erros.map((e) => e.codigo))

function pedidoDe(documentos: DocumentoParaRegisto[], cfg = configuracaoDeCenario()) {
  return clienteDeCenario(cfg).prepararRegisto(documentos).pedido
}

function validar(documentos: DocumentoParaRegisto[], cfg = configuracaoDeCenario()): Violacao[] {
  return validarRegistarFactura(pedidoDe(documentos, cfg), cfg)
}

/* ────────────────────────────────────────────────────────────────────────────
 * Os cenários
 * ──────────────────────────────────────────────────────────────────────────── */

export function construirCenarios(): Cenario[] {
  const cfg = configuracaoDeCenario()

  const cenarios: Cenario[] = []
  const juntar = (grupo: string, nome: string, executar: Cenario['executar']) =>
    cenarios.push({ grupo, nome, executar })

  /* ── Alinhamento com a v2 ───────────────────────────────────────────── */

  juntar('Alinhamento v2', 'os endereços são os publicados no Portal do Parceiro', () => {
    igual(AMBIENTES.homologacao, 'https://sifphml.minfin.gov.ao/sigt/fe/v1', 'homologação')
    igual(AMBIENTES.producao, 'https://sifp.minfin.gov.ao/sigt/fe/v1', 'produção')
  })

  juntar('Alinhamento v2', 'o schema por omissão é 2.0, não 1.0', () => {
    igual(pedidoDe([facturaSimples()]).schemaVersion, '2.0', 'schemaVersion')
  })

  juntar('Alinhamento v2', 'os detalhes do software usam productId, não softwareName', () => {
    const detalhe = pedidoDe([facturaSimples()]).softwareInfo.softwareInfoDetail

    verdade(detalhe.productId !== undefined, 'productId')
    verdade(detalhe.productVersion !== undefined, 'productVersion')
    verdade(detalhe.softwareValidationNumber !== undefined, 'softwareValidationNumber')
    verdade(!('softwareName' in detalhe), 'softwareName é a grafia da v1.5 e não pode sair na v2')
  })

  juntar('Alinhamento v2', 'signatureVersion sai no pedido mas NÃO entra na assinatura', () => {
    const detalhe = pedidoDe([facturaSimples()]).softwareInfo.softwareInfoDetail

    igual(detalhe.signatureVersion, 1, 'signatureVersion vai no envelope')
    igual(
      Object.keys(payloadSoftware(detalhe)).join(','),
      'productId,productVersion,softwareValidationNumber',
      'a assinatura do produtor cobre três campos, e signatureVersion não é um deles'
    )
  })

  juntar('Alinhamento v2', 'o identificador de registarFactura é submissionUUID', () => {
    const pedido = pedidoDe([facturaSimples()]) as any

    verdade(pedido.submissionUUID !== undefined, 'submissionUUID')
    verdade(pedido.submissionGUID === undefined, 'submissionGUID é de listarFacturas, não daqui')
    verdade(pedido.submissionId === undefined, 'submissionId era da v1.5 e desapareceu')
  })

  juntar('Alinhamento v2', 'registarFactura não leva jwsSignature', () => {
    // A tabela de `registarFactura` não o lista — cada documento leva a sua
    // própria `jwsDocumentSignature`, e é isso que assina o conteúdo.
    verdade(
      (pedidoDe([facturaSimples()]) as any).jwsSignature === undefined,
      'jwsSignature não pertence a este serviço'
    )
  })

  juntar('Alinhamento v2', 'GF é um tipo de documento válido', () => {
    const violacoes = validar([guiaDeFornecimento()])
    naoTemCodigo(codigos(violacoes), 'E03', 'GF existe na v2 e não existia na v1.5')
  })

  juntar('Alinhamento v2', 'só AR e RG levam recibo — RC deixou de levar', () => {
    verdade(exigeRecibo('AR'), 'AR leva recibo')
    verdade(exigeRecibo('RG'), 'RG leva recibo')
    verdade(!exigeRecibo('RC'), 'RC deixou de levar recibo na v2 — era a lista da v1.5')
  })

  juntar('Alinhamento v2', 'o código de isenção é validado contra o sistema de imposto', () => {
    verdade(isencaoValida('IVA', 'M22'), 'M22 é uma isenção de IVA')
    verdade(!isencaoValida('IEC', 'M22'), 'M22 não é uma isenção de IEC')
    verdade(isencaoValida('IS', 'S01'), 'S01 é uma isenção de Imposto de Selo')
    verdade(isencaoValida('IEC', 'I01'), 'I01 é uma isenção de IEC')
    verdade(!isencaoValida('IVA', 'S01'), 'S01 não é uma isenção de IVA')
  })

  juntar(
    'Alinhamento v2',
    'o QR Code codifica os espaços e mais nada — como o exemplo da AGT',
    () => {
      const url = urlDoQrCode('5001636863', 'FT FT6325S2C/10006')

      verdade(
        url.startsWith('https://quiosqueagt.minfin.gov.ao/facturacao-eletronica/consultar-fe?'),
        `base do quiosque: ${url}`
      )
      verdade(url.includes('emissor=5001636863'), 'NIF do emissor')

      /*
       * A regra escrita é uma só: «cada espaço deve ser substituído pela sequência
       * %20». A barra fica LITERAL — e isso não é interpretação nossa, é o que o QR
       * que a AGT publica na própria página contém quando descodificado
       * (`document=FE%201232005/1`).
       *
       * `encodeURIComponent` produziria `%2F` e passaria neste ecrã de qualquer
       * pessoa que só olhasse para o espaço. Daí a asserção ser sobre a cadeia
       * inteira, e não sobre um pedaço.
       */
      igual(
        url.split('&document=')[1],
        'FT%20FT6325S2C/10006',
        'espaço em %20, barra literal — a forma exacta do exemplo oficial'
      )

      verdade(!url.includes('+'), 'um espaço nunca pode sair como "+"')
      verdade(!url.includes('%2F'), 'a barra não vai codificada')

      // Os que partiriam o próprio URL continuam a ser codificados: nenhum aparece
      // num documentNo de SAF-T, e deixá-los passar daria um endereço inanalisável.
      const bravo = urlDoQrCode('5001636863', 'FT A&B#1?x')
      verdade(bravo.includes('FT%20A%26B%231%3Fx'), `& # ? codificados: ${bravo}`)

      // O `%` é escapado ANTES dos espaços, senão comeria os %20 recém-escritos.
      const comPercentagem = urlDoQrCode('5001636863', 'FT 50%X')
      verdade(comPercentagem.includes('FT%2050%25X'), `percentagem: ${comPercentagem}`)
    }
  )

  juntar('Alinhamento v2', 'a versão 4 exigida para o QR não comporta o URL exigido', () => {
    /*
     * A capacidade de uma versão 4 em modo Byte com correcção de erro M: 62
     * bytes. É um número da norma ISO/IEC 18004, não uma medição nossa — está
     * escrito aqui para o cenário se verificar sozinho, sem precisar de um
     * codificador do lado do servidor (que não existe: quem desenha a imagem é
     * quem imprime o documento).
     */
    const CAPACIDADE_V4_EC_M = 62

    /*
     * O URL MAIS CURTO que este sistema consegue produzir: NIF de 10 dígitos (o
     * comprimento angolano) e o `documentNo` no mínimo de 8 caracteres que o
     * próprio Blueprint impõe. Se nem este cabe, nenhum cabe — e é por isso que
     * o cenário usa o mínimo e não um caso típico: torna a conclusão universal
     * em vez de anedótica.
     */
    const maisCurto = urlDoQrCode('5000000000', 'FT FT1/1')
    const bytes = Buffer.byteLength(maisCurto, 'utf8')

    verdade(
      bytes > CAPACIDADE_V4_EC_M,
      `o URL mais curto possível tem ${bytes} bytes e a versão 4 guarda ${CAPACIDADE_V4_EC_M} — a especificação da AGT pede o impossível (#V2-19)`
    )

    igual(
      ESPECIFICACAO_DO_QR.versao,
      null,
      'a versão fica por conta do codificador: a mínima que couber'
    )

    igual(
      ESPECIFICACAO_DO_QR.correccaoDeErro,
      'M',
      'a correcção de erro cumpre-se, ao contrário da versão — é ela que decide se o papel dobrado ainda lê'
    )
  })

  juntar('Alinhamento v2', 'customerAcceptance N é PENDENTE, não recusa', () => {
    /*
     * O estado em que todos os documentos nascem. Se `N` fosse lido como recusa,
     * a facturação inteira de um dia apareceria rejeitada pelos clientes minutos
     * depois de ser emitida.
     */
    verdade(!adquirenteRecusou('N'), 'N não é recusa — é decisão por tomar')
    verdade(aguardaAdquirente('N'), 'N é o estado de espera')

    verdade(adquirenteRecusou('R'), 'só R é recusa')
    verdade(!adquirenteRecusou('V'), 'V é confirmação')
    verdade(!aguardaAdquirente('V'), 'V já não espera nada')

    // O documento acabado de comunicar ainda não foi visto por ninguém.
    verdade(!adquirenteRecusou(null), 'sem resposta da AGT não há recusa nenhuma')
  })

  juntar('Alinhamento v2', 'validationStatus P é VÁLIDO, com penalidade', () => {
    /*
     * Os dois valores do conjunto significam válido. A comparação instintiva
     * (`=== 'V'`) trata metade dos documentos válidos como inválidos — e o remédio
     * que isso provoca é reemitir com `documentStatus: C`, ou seja, declarar à AGT
     * que ela rejeitou um documento que aceitou.
     */
    verdade(validacaoEValida('V'), 'V é válido')
    verdade(validacaoEValida('P'), 'P TAMBÉM é válido — é a armadilha')

    verdade(!validacaoTemPenalidade('V'), 'V não tem penalidade')
    verdade(validacaoTemPenalidade('P'), 'P tem penalidade')

    verdade(
      Object.keys(ESTADOS_DE_VALIDACAO).every((c) => validacaoEValida(c)),
      'não existe neste conjunto nenhum código que signifique inválido: quem recusa é o veredicto I de obterEstado, noutro campo'
    )
  })

  juntar('Tabelas de imposto', 'a tabela do IEC bate certo com o anexo publicado', () => {
    /*
     * Os valores são conferidos contra linhas concretas do anexo da AGT, e não
     * contra si próprios. Um teste que se limitasse a contar linhas passaria com
     * a tabela inteira preenchida a zeros.
     */
    igual(TAXAS_IEC.length, 117, 'o anexo publica 117 classificações pautais')

    igual(taxaIec('2202.10.00')?.percentagem, 3, 'águas adicionadas de açúcar — 3%')
    igual(taxaIec('2202.91.00')?.percentagem, 4, 'cerveja sem álcool — 4%')
    igual(taxaIec('2715.00.00')?.percentagem, 2, 'a última linha do anexo — 2%')

    igual(
      taxaIec('2202.10.00')?.unidade,
      'LITRO (Lt)',
      'a unidade vem junto: o IEC nem sempre é sobre o valor'
    )

    /*
     * Uma posição pautal que não conste da tabela NÃO é isenta — é desconhecida.
     * Confundir as duas coisas transformaria um "não sei" num "não paga".
     */
    verdade(!pautaConhecida('0000.00.00'), 'uma pauta inventada não consta')
    igual(taxaIec('0000.00.00'), undefined, 'e devolve indefinido, nunca zero')

    verdade(
      TAXAS_IEC.every((linha) => Number.isFinite(linha.percentagem)),
      'nenhuma taxa ficou por converter na extracção'
    )
  })

  juntar('Tabelas de imposto', 'o Imposto de Selo tem taxas percentuais E montantes fixos', () => {
    igual(VERBAS_DE_SELO.length, 108, 'o anexo publica 108 verbas')

    /*
     * A distinção que interessa: tratar tudo como percentagem daria ZERO em
     * todas as verbas de montante fixo, que são quase metade.
     */
    const cheques = verbaDeSelo('4')
    verdade(
      cheques?.taxa?.tipo === 'fixo',
      `a verba 4 (cheques, por cada dez) é um montante fixo: ${JSON.stringify(cheques?.taxa)}`
    )
    igual(
      cheques?.taxa?.tipo === 'fixo' ? cheques.taxa.kwanzas : null,
      100,
      'e são 100,00 Kz — um valor, não uma percentagem'
    )

    const imovel = verbaDeSelo('1')
    verdade(imovel?.taxa?.tipo === 'percentagem', 'a aquisição de imóvel é percentual')
    igual(imovel?.taxa?.tipo === 'percentagem' ? imovel.taxa.valor : null, 0.3, 'e a taxa é 0,3%')

    /*
     * As linhas de AGRUPAMENTO («Arrendamento e subarrendamento») não são verbas
     * aplicáveis. Ficam com taxa nula em vez de zero, senão uma delas escolhida
     * por engano cobraria imposto nenhum sem nada a assinalar.
     */
    igual(verbaDeSelo('2')?.taxa, null, 'a verba 2 é um cabeçalho de grupo')
    verdade(verbaDeSelo('2.1')?.taxa?.tipo === 'percentagem', 'a 2.1, essa, é aplicável')

    igual(
      VERBAS_APLICAVEIS.length,
      VERBAS_DE_SELO.filter((v) => v.taxa !== null).length,
      'VERBAS_APLICAVEIS exclui os agrupamentos'
    )
    verdade(VERBAS_APLICAVEIS.length < VERBAS_DE_SELO.length, 'há mesmo agrupamentos a excluir')
  })

  juntar('Tabelas de imposto', 'um artigo sem classificação não ganha impostos novos', () => {
    const avisos: string[] = []

    /*
     * A garantia que torna esta funcionalidade aditiva: quem não classificar
     * nada continua a emitir exactamente o que emitia — só IVA.
     */
    igual(impostoEspecialDeConsumo(null, 10000, avisos).length, 0, 'sem pauta, sem IEC')
    igual(impostoDeSelo(null, 10000, 1, avisos).length, 0, 'sem verba, sem Imposto de Selo')
    igual(avisos.length, 0, 'e sem avisos: não classificar não é um erro')
  })

  juntar('Tabelas de imposto', 'o IEC sai da posição pautal do artigo', () => {
    const avisos: string[] = []

    // Cerveja sem álcool, 2202.91.00 — 4% no anexo publicado.
    const [iec] = impostoEspecialDeConsumo('2202.91.00', 10000, avisos)

    igual(iec.taxType, 'IEC', 'o tipo de imposto')
    igual(iec.taxCode, '2202.91.00', 'o código é a própria posição pautal')
    igual(iec.taxPercentage, 4, 'a taxa vem da tabela, não de nenhuma constante')
    igual(iec.taxContribution, 400, '4% de 10.000 = 400')
    igual(avisos.length, 0, 'sem avisos')
  })

  juntar('Tabelas de imposto', 'uma pauta desconhecida avisa e não inventa taxa', () => {
    const avisos: string[] = []
    const impostos = impostoEspecialDeConsumo('0000.00.00', 10000, avisos)

    igual(impostos.length, 0, 'não sai imposto nenhum')
    igual(avisos.length, 1, 'mas fica um aviso')
    verdade(
      avisos[0].includes('0000.00.00'),
      `o aviso nomeia a pauta que ninguém reconheceu: ${avisos[0]}`
    )

    /*
     * O que NÃO se faz aqui é tão importante quanto o que se faz: não se
     * devolve uma taxa de zero. Zero seria indistinguível de "isento", e um
     * erro de cadastro passaria a documento comunicado sem ninguém saber.
     */
  })

  juntar('Tabelas de imposto', 'o Imposto de Selo percentual incide sobre o valor', () => {
    const avisos: string[] = []

    // Verba 1 — aquisição de imóvel, 0,3% sobre o valor.
    const [selo] = impostoDeSelo('1', 1000000, 1, avisos)

    igual(selo.taxType, 'IS', 'o tipo')
    igual(selo.taxPercentage, 0.3, '0,3% — lido da tabela como número, não como texto')
    igual(selo.taxContribution, 3000, '0,3% de 1.000.000 = 3.000')
    igual(selo.taxAmount, undefined, 'uma verba percentual não leva montante fixo')
  })

  juntar('Tabelas de imposto', 'o Imposto de Selo fixo usa taxAmount e conta a quantidade', () => {
    const avisos: string[] = []

    // Verba 4 — «Cheques de qualquer natureza, por cada dez»: 100,00 Kz.
    const [selo] = impostoDeSelo('4', 500000, 3, avisos)

    igual(selo.taxAmount, 100, 'o montante fixo publicado')
    igual(selo.taxPercentage, undefined, 'e nenhuma percentagem')
    igual(selo.taxContribution, 300, '100,00 Kz × 3 unidades')

    /*
     * O valor da linha (500.000) NÃO entra na conta. É esse o ponto de haver
     * dois campos: uma verba fixa que fosse tratada como percentagem daria
     * 500.000 × 100 / 100 = 500.000 Kz de imposto numa linha de 500.000.
     */
    const [comOutroValor] = impostoDeSelo('4', 9, 3, avisos)
    igual(comOutroValor.taxContribution, 300, 'o valor da linha não altera uma verba fixa')
  })

  juntar('Tabelas de imposto', 'uma linha de agrupamento não é uma verba aplicável', () => {
    const avisos: string[] = []

    // A verba 2 («Arrendamento e subarrendamento») encima a 2.1 e a 2.2.
    const impostos = impostoDeSelo('2', 10000, 1, avisos)

    igual(impostos.length, 0, 'não sai imposto')
    igual(avisos.length, 1, 'e fica um aviso a dizer o que fazer')
    verdade(avisos[0].includes('agrupamento'), `o aviso explica que é um cabeçalho: ${avisos[0]}`)

    // A verba que ela encima, essa, aplica-se.
    const [filha] = impostoDeSelo('2.1', 10000, 1, avisos)
    igual(filha.taxContribution, 10, '0,1% de 10.000 = 10')
  })

  /* ── Autenticação ───────────────────────────────────────────────────── */

  juntar('Autenticação', 'o cabeçalho Basic é base64 de utilizador:palavra-passe', () => {
    igual(
      cabecalhoBasic({ utilizador: 'Aladdin', palavraPasse: 'open sesame' }),
      'Basic QWxhZGRpbjpvcGVuIHNlc2FtZQ==',
      'o exemplo canónico do RFC 7617'
    )
  })

  juntar('Autenticação', 'todas as chamadas levam Authorization', () =>
    comServidor({ cenario: 'sucesso' }, async (baseUrl, servidor) => {
      const cliente = clienteDeCenario({
        baseUrl,
        utilizador: 'produtor',
        palavraPasse: 'segredo',
      })

      await cliente.registarFacturas([facturaSimples()])
      await cliente.obterEstado('202500000010689')
      await cliente.listarSeries()

      igual(servidor.chamadas.length, 3, 'três chamadas')

      for (const chamada of servidor.chamadas) {
        verdade(chamada.autenticacao !== null, `${chamada.servico} tem de levar Authorization`)
        igual(chamada.autenticacao!.utilizador, 'produtor', `${chamada.servico}: utilizador`)
        igual(chamada.autenticacao!.palavraPasse, 'segredo', `${chamada.servico}: palavra-passe`)
      }
    })
  )

  juntar('Autenticação', 'um 401 diz que credenciais confirmar, e não é repetível', () =>
    comServidor({ cenario: 'credenciais-invalidas' }, async (baseUrl) => {
      const r = await clienteDeCenario({ baseUrl }).obterEstado('202500000010689')

      verdade(!r.ok, 'devia falhar')
      igual(r.httpStatus, 401, 'estado HTTP')
      igual(r.repetivel, false, 'repetir com as mesmas credenciais dá o mesmo')
      verdade(
        r.erros[0].descricao.includes('MINFIN_UTILIZADOR'),
        `a mensagem tem de dizer o que configurar: "${r.erros[0].descricao}"`
      )
    })
  )

  /* ── Transporte ─────────────────────────────────────────────────────── */

  juntar('Transporte', 'os sete serviços são POST, no caminho /sigt/fe/v1/<serviço>', () =>
    comServidor({ cenario: 'sucesso' }, async (baseUrl, servidor) => {
      const cliente = clienteDeCenario({ baseUrl })

      await cliente.registarFacturas([facturaSimples()])
      await cliente.obterEstado('202500000010689')
      await cliente.listarFacturas('2025-11-01', '2025-11-30')
      await cliente.consultarFactura('FT FT6325S2C/10006')
      await cliente.solicitarSerie({ seriesYear: 2025, documentType: 'FT' })
      await cliente.listarSeries()
      await cliente.validarDocumento('FT FT6325S2C/10006', 'C')

      igual(servidor.chamadas.length, 7, 'sete chamadas')

      for (const chamada of servidor.chamadas) {
        igual(chamada.metodo, 'POST', `${chamada.servico} tem de ser POST na v2`)
        verdade(chamada.trouxeCorpo, `${chamada.servico} tem de levar corpo JSON`)
        igual(
          chamada.url,
          `/sigt/fe/v1/${chamada.servico}`,
          `${chamada.servico}: caminho sem barra final`
        )
      }
    })
  )

  /* ── Aritmética de dinheiro ─────────────────────────────────────────── */

  juntar('Dinheiro', 'arredonda 1,005 para cima (o caso que o Math.round falha)', () => {
    igual(arredondar(1.005, 2), 1.01, 'arredondar(1.005, 2)')
    igual(arredondar(-1.005, 2), -1.01, 'arredondar(-1.005, 2)')
    igual(arredondar(2.675, 2), 2.68, 'arredondar(2.675, 2)')
  })

  juntar('Dinheiro', 'compara montantes em unidades menores, não em vírgula flutuante', () => {
    verdade(0.1 + 0.2 !== 0.3, 'a premissa: 0,1 + 0,2 não é 0,3 em vírgula flutuante')
    verdade(montantesIguais(0.1 + 0.2, 0.3, 2), '0,1 + 0,2 tem de ser igual a 0,3 em cêntimos')
    verdade(!montantesIguais(10, 10.05, 2), '10,00 não pode ser igual a 10,05')
  })

  /* ── Exemplos válidos ───────────────────────────────────────────────── */

  for (const [nome, construir] of [
    ['factura simples', facturaSimples],
    ['factura isenta de IVA', facturaIsenta],
    ['nota de crédito', notaDeCredito],
    ['recibo (RG)', recibo],
    ['factura em divisa estrangeira', facturaEmDivisa],
    ['correcção de documento rejeitado', correccaoDeDocumento],
    ['guia de fornecimento', guiaDeFornecimento],
  ] as const) {
    juntar('Validação: casos válidos', `${nome} passa sem violações`, () => {
      const violacoes = validar([construir()])
      verdade(
        violacoes.length === 0,
        `${nome} devia passar, mas deu: ${violacoes.map((v) => `${v.idError} em ${v.campo} (${v.detalhe})`).join(' | ')}`
      )
    })
  }

  juntar('Validação: casos válidos', 'os sete exemplos juntos numa só chamada passam', () => {
    const violacoes = validar([
      facturaSimples(),
      facturaIsenta(),
      notaDeCredito(),
      recibo(),
      facturaEmDivisa(),
      correccaoDeDocumento(),
      guiaDeFornecimento(),
    ])
    verdade(
      violacoes.length === 0,
      `esperava zero violações, obtive ${JSON.stringify(codigos(violacoes))}`
    )
  })

  /* ── Validação: envelope ────────────────────────────────────────────── */

  juntar('Validação: envelope', 'E04 quando numberOfEntries não bate com documents', () => {
    const pedido = pedidoDe([facturaSimples()])
    pedido.numberOfEntries = 3
    temCodigo(codigos(validarRegistarFactura(pedido, cfg)), 'E04', 'numberOfEntries mentiroso')
  })

  juntar('Validação: envelope', 'E03 acima de 30 documentos por chamada', () => {
    const trintaEUm = Array.from({ length: 31 }, (_, i) => facturaSimples(`FT SERIE2025/${i + 1}`))
    temCodigo(codigos(validar(trintaEUm)), 'E03', '31 documentos')
  })

  juntar('Validação: envelope', 'E46 com o mesmo documentNo duas vezes na chamada', () => {
    // Na v2 o duplicado tem código próprio: E46, "a emissão de documentos com o
    // mesmo número não é aceite".
    temCodigo(codigos(validar([facturaSimples(), facturaSimples()])), 'E46', 'documentNo repetido')
  })

  juntar('Validação: envelope', 'E01 sem número de certificação do software', () => {
    const semCertificacao = configuracaoDeCenario({
      software: { nome: 'taesic', versao: '1.0.0', numeroCertificacao: '', versaoDaAssinatura: 1 },
    })
    temCodigo(codigos(validar([facturaSimples()], semCertificacao)), 'E01', 'sem certificação')
  })

  /* ── Validação: documento ───────────────────────────────────────────── */

  juntar('Validação: documento', 'E02 com documentNo abaixo dos 8 caracteres', () => {
    temCodigo(codigos(validar([facturaSimples('FT/1')])), 'E02', 'documentNo curto')
  })

  juntar('Validação: documento', 'E03 com um documentStatus da v1.5', () => {
    // 'A' (anulado) era válido na v1.5 e deixou de existir: a anulação passou a
    // ser um serviço próprio.
    const d = { ...facturaSimples(), documentStatus: 'A' as any }
    temCodigo(codigos(validar([d])), 'E03', 'documentStatus A')
  })

  juntar('Validação: documento', 'E01 numa correcção sem o documento rejeitado', () => {
    const d = correccaoDeDocumento()
    delete d.rejectedDocumentNo
    temCodigo(codigos(validar([d])), 'E01', 'correcção sem rejectedDocumentNo')
  })

  juntar('Validação: documento', 'E20 com documento rejeitado num documento normal', () => {
    const d = { ...facturaSimples(), rejectedDocumentNo: 'FT FT6325S2C/10001' }
    temCodigo(codigos(validar([d])), 'E20', 'rejectedDocumentNo sem documentStatus C')
  })

  juntar('Validação: documento', 'E02 com customerTaxID acima de 50 caracteres', () => {
    const d = { ...facturaSimples(), customerTaxID: 'X'.repeat(51) }
    temCodigo(codigos(validar([d])), 'E02', 'customerTaxID longo')
  })

  juntar('Validação: documento', 'um NIF estrangeiro com prefixo de país é aceite', () => {
    // O exemplo oficial usa `customerTaxID: "PT987654321"` com
    // `customerCountry: "PT"` — é por isso que o campo aceita 50 caracteres.
    const d = { ...facturaSimples(), customerCountry: 'PT', customerTaxID: 'PT987654321' }
    naoTemCodigo(codigos(validar([d])), 'E02', 'NIF estrangeiro')
  })

  juntar('Validação: documento', 'E26 num recibo que leva linhas', () => {
    const d = { ...recibo(), lines: facturaSimples().lines }
    temCodigo(codigos(validar([d])), 'E26', 'recibo com linhas')
  })

  juntar('Validação: documento', 'E27 numa factura que leva dados de recibo', () => {
    const d = { ...facturaSimples(), paymentReceipt: recibo().paymentReceipt }
    temCodigo(codigos(validar([d])), 'E27', 'factura com recibo')
  })

  juntar('Validação: documento', 'E27 num RC com recibo — a lista mudou na v2', () => {
    const d = { ...recibo('RC FT6325S2C/10001'), documentType: 'RC' as const }
    temCodigo(codigos(validar([d])), 'E27', 'RC deixou de levar paymentReceipt')
  })

  /* ── Validação: linhas ──────────────────────────────────────────────── */

  juntar('Validação: linhas', 'E12 com a numeração de linhas fora de sequência', () => {
    const d = facturaSimples()
    d.lines![0].lineNumber = 2
    temCodigo(codigos(validar([d])), 'E12', 'lineNumber 2 na primeira linha')
  })

  juntar('Validação: linhas', 'E01 sem operationType', () => {
    const d = facturaSimples()
    delete (d.lines![0] as any).operationType
    temCodigo(codigos(validar([d])), 'E01', 'operationType é obrigatório na v2')
  })

  juntar('Validação: linhas', 'E03 com um operationType fora da lista', () => {
    const d = facturaSimples()
    d.lines![0].operationType = 'XX' as any
    temCodigo(codigos(validar([d])), 'E03', 'operationType inventado')
  })

  juntar('Validação: linhas', 'E01 numa guia de fornecimento sem operationDate', () => {
    const d = guiaDeFornecimento()
    delete d.lines![0].operationDate
    temCodigo(codigos(validar([d])), 'E01', 'GF exige operationDate por linha')
  })

  juntar('Validação: linhas', 'uma factura normal não precisa de operationDate', () => {
    naoTemCodigo(codigos(validar([facturaSimples()])), 'E01', 'FT não exige operationDate')
  })

  juntar('Validação: linhas', 'E21 quando o montante não é quantidade × preço base', () => {
    const d = facturaSimples()
    d.lines![0].creditAmount = 499
    d.documentTotals = { taxPayable: 70, netTotal: 499, grossTotal: 569 }
    temCodigo(codigos(validar([d])), 'E21', 'montante da linha errado')
  })

  juntar('Validação: linhas', 'E21 é saltado quando a linha tem desconto', () => {
    // A v2 inverteu a semântica de `unitPrice`/`unitPriceBase` e não diz contra
    // que campo o produto deve bater. Com desconto as duas leituras divergem, e
    // um validador local que escolha mal rejeita documentos válidos.
    const d = facturaSimples()
    d.lines![0].unitPrice = 225
    d.lines![0].creditAmount = 450
    d.lines![0].settlementAmount = 50
    d.documentTotals = { taxPayable: 63, netTotal: 450, grossTotal: 513 }
    d.lines![0].taxes![0].taxContribution = 63

    naoTemCodigo(codigos(validar([d])), 'E21', 'com desconto, E21 não é verificado')
  })

  juntar('Validação: linhas', 'E15 com débito e crédito na mesma linha', () => {
    const d = facturaSimples()
    d.lines![0].debitAmount = 100
    temCodigo(codigos(validar([d])), 'E15', 'débito e crédito juntos')
  })

  juntar('Validação: linhas', 'um debitAmount a zero não conta como preenchido', () => {
    // O exemplo oficial manda `"debitAmount": 0` e `"creditAmount": 500` na
    // mesma linha. Se zero contasse como preenchido, o exemplo da própria AGT
    // falhava a nossa validação com E15.
    const d = facturaSimples()
    d.lines![0].debitAmount = 0
    naoTemCodigo(codigos(validar([d])), 'E15', 'zero não é um montante preenchido')
  })

  juntar(
    'Validação: linhas',
    'E13 numa nota de crédito sem referência ao documento de origem',
    () => {
      const d = notaDeCredito()
      delete d.lines![0].referenceInfo
      temCodigo(codigos(validar([d])), 'E13', 'NC sem referência')
    }
  )

  juntar('Validação: linhas', 'E19 com taxBase e creditAmount na mesma linha', () => {
    const d = facturaSimples()
    d.lines![0].taxes![0].taxBase = 500
    temCodigo(codigos(validar([d])), 'E19', 'taxBase com creditAmount')
  })

  juntar('Validação: linhas', 'E43 com taxBase e quantidade diferente de zero', () => {
    const d = facturaSimples()
    delete d.lines![0].creditAmount
    d.lines![0].taxes![0].taxBase = 500
    temCodigo(codigos(validar([d])), 'E43', 'taxBase com quantidade 2')
  })

  /* ── Validação: impostos ────────────────────────────────────────────── */

  juntar('Validação: impostos', 'E03 com um sistema de imposto desconhecido', () => {
    const d = facturaSimples()
    d.lines![0].taxes![0].taxType = 'XPTO' as any
    temCodigo(codigos(validar([d])), 'E03', 'taxType inventado')
  })

  juntar('Validação: impostos', 'CEOC é um sistema de imposto válido na v2', () => {
    const d = facturaSimples()
    d.lines![0].taxes![0].taxType = 'CEOC'
    delete d.lines![0].taxes![0].taxCode
    naoTemCodigo(codigos(validar([d])), 'E03', 'CEOC existe na v2 e não existia na v1.5')
  })

  juntar('Validação: impostos', 'E03 com um taxCode de IVA fora dos cinco permitidos', () => {
    const d = facturaSimples()
    d.lines![0].taxes![0].taxCode = 'ZZZ'
    temCodigo(codigos(validar([d])), 'E03', 'taxCode ZZZ')
  })

  juntar('Validação: impostos', 'E01 com taxCode ISE e sem código de isenção', () => {
    const d = facturaIsenta()
    delete d.lines![0].taxes![0].taxExemptionCode
    temCodigo(codigos(validar([d])), 'E01', 'ISE sem taxExemptionCode')
  })

  juntar('Validação: impostos', 'E03 com um código de isenção de outro imposto', () => {
    const d = facturaIsenta()
    // S01 é uma isenção de Imposto de Selo, não de IVA.
    d.lines![0].taxes![0].taxExemptionCode = 'S01'
    temCodigo(codigos(validar([d])), 'E03', 'S01 num imposto de IVA')
  })

  juntar('Validação: impostos', 'AO-CAB é aceite como região de imposto', () => {
    const d = facturaSimples()
    d.lines![0].taxes![0].taxCountryRegion = 'AO-CAB'
    naoTemCodigo(codigos(validar([d])), 'E02', 'Cabinda é uma região válida')
  })

  juntar('Validação: impostos', 'CFQA é uma retenção na fonte válida na v2', () => {
    const d = facturaSimples()
    d.withholdingTaxList = [{ withholdingTaxType: 'CFQA', withholdingTaxAmount: 10 }]
    naoTemCodigo(codigos(validar([d])), 'E03', 'CFQA existe na v2')
  })

  /* ── Validação: totais ──────────────────────────────────────────────── */

  juntar('Validação: totais', 'E22 com o imposto total diferente da soma das linhas', () => {
    const d = facturaSimples()
    d.documentTotals = { taxPayable: 100, netTotal: 500, grossTotal: 600 }
    temCodigo(codigos(validar([d])), 'E22', 'taxPayable errado')
  })

  juntar('Validação: totais', 'E23 com o total sem impostos diferente da soma das linhas', () => {
    const d = facturaSimples()
    d.documentTotals = { taxPayable: 70, netTotal: 400, grossTotal: 470 }
    temCodigo(codigos(validar([d])), 'E23', 'netTotal errado')
  })

  juntar('Validação: totais', 'E24 quando grossTotal não é netTotal + taxPayable', () => {
    const d = facturaSimples()
    d.documentTotals = { taxPayable: 70, netTotal: 500, grossTotal: 9999 }
    temCodigo(codigos(validar([d])), 'E24', 'grossTotal errado')
  })

  juntar('Validação: totais', 'E02 com mais de duas casas decimais no total', () => {
    // A v2 declara `taxPayable` e `grossTotal` com "Max 2 decimals".
    const d = facturaSimples()
    d.documentTotals = { taxPayable: 70.005, netTotal: 500, grossTotal: 570.005 }
    temCodigo(codigos(validar([d])), 'E02', 'três casas decimais')
  })

  juntar('Validação: totais', 'E25 quando o câmbio não dá o total do documento', () => {
    const d = facturaEmDivisa()
    d.documentTotals.currency!.exchangeRate = 500
    temCodigo(codigos(validar([d])), 'E25', 'câmbio errado')
  })

  juntar('Validação: totais', 'E17 numa factura em que os créditos não superam os débitos', () => {
    const d = facturaSimples()
    delete d.lines![0].creditAmount
    d.lines![0].debitAmount = 500
    temCodigo(codigos(validar([d])), 'E17', 'factura com débitos em vez de créditos')
  })

  juntar(
    'Validação: totais',
    'E16 numa nota de crédito em que os créditos superam os débitos',
    () => {
      const d = notaDeCredito()
      delete d.lines![0].debitAmount
      d.lines![0].creditAmount = 250
      temCodigo(codigos(validar([d])), 'E16', 'NC com créditos')
    }
  )

  juntar(
    'Validação: totais',
    'os totais de um recibo não são comparados com linhas que não existem',
    () => {
      const violacoes = validar([recibo()])
      naoTemCodigo(codigos(violacoes), 'E22', 'recibo não pode disparar E22')
      naoTemCodigo(codigos(violacoes), 'E23', 'recibo não pode disparar E23')
    }
  )

  /* ── Validação: séries e consultas ──────────────────────────────────── */

  juntar('Validação: séries', 'uma série bem formada passa (a 4 de Novembro de 2025)', () =>
    comServidor({ cenario: 'sucesso' }, async (baseUrl) => {
      const r = await clienteDeCenario({ baseUrl }).solicitarSerie({
        seriesYear: 2025,
        documentType: 'FT',
      })
      verdade(r.ok, `esperava sucesso, obtive ${JSON.stringify(codigosDeFalha(r))}`)
    })
  )

  juntar('Validação: séries', 'E33 ao pedir o ano seguinte a 14 de Dezembro', () =>
    comServidor({ cenario: 'sucesso' }, async (baseUrl) => {
      const cliente = new ClienteAgt({
        configuracao: configuracaoDeCenario({ baseUrl }),
        assinatura: new AssinaturaSimulada(),
        relogio: () => new Date('2025-12-14T10:00:00Z'),
      })

      const r = await cliente.solicitarSerie({ seriesYear: 2026, documentType: 'FT' })

      verdade(!r.ok, 'devia falhar')
      temCodigo(codigosDeFalha(r), 'E33', 'a janela do ano seguinte ainda não abriu')
    })
  )

  juntar('Validação: séries', 'o ano seguinte já é aceite a 15 de Dezembro', () =>
    comServidor({ cenario: 'sucesso' }, async (baseUrl) => {
      const cliente = new ClienteAgt({
        configuracao: configuracaoDeCenario({ baseUrl }),
        assinatura: new AssinaturaSimulada(),
        relogio: () => new Date('2025-12-15T10:00:00Z'),
      })

      const r = await cliente.solicitarSerie({ seriesYear: 2026, documentType: 'FT' })
      verdade(r.ok, `a partir de 15 de Dezembro pode-se: ${JSON.stringify(codigosDeFalha(r))}`)
    })
  )

  juntar('Validação: séries', 'E03 com um regime de série que não é N nem C', () =>
    comServidor({ cenario: 'sucesso' }, async (baseUrl) => {
      const r = await clienteDeCenario({ baseUrl }).solicitarSerie({
        seriesYear: 2025,
        documentType: 'FT',
        seriesContingencyIndicator: 'X' as any,
      })

      verdade(!r.ok, 'devia falhar')
      temCodigo(codigosDeFalha(r), 'E03', 'regime X')
    })
  )

  juntar('Validação: séries', 'E01 sem estabelecimento em listarSeries', () =>
    comServidor({ cenario: 'sucesso' }, async (baseUrl) => {
      const r = await clienteDeCenario({ baseUrl, estabelecimento: '' }).listarSeries()

      verdade(!r.ok, 'devia falhar')
      temCodigo(codigosDeFalha(r), 'E01', 'establishmentNumber é obrigatório mesmo sem filtros')
    })
  )

  juntar('Validação: consultas', 'E03 com o período de pesquisa invertido', () =>
    comServidor({ cenario: 'sucesso' }, async (baseUrl) => {
      const r = await clienteDeCenario({ baseUrl }).listarFacturas('2025-03-31', '2025-01-01')

      verdade(!r.ok, 'devia falhar')
      temCodigo(codigosDeFalha(r), 'E03', 'início depois do fim')
    })
  )

  juntar('Validação: consultas', 'E02 com uma página negativa', () =>
    comServidor({ cenario: 'sucesso' }, async (baseUrl) => {
      const r = await clienteDeCenario({ baseUrl }).listarFacturas('2025-11-01', '2025-11-30', {
        page: -1,
      })

      verdade(!r.ok, 'devia falhar')
      temCodigo(codigosDeFalha(r), 'E02', 'a paginação é base 0')
    })
  )

  juntar('Validação: consultas', 'E03 com uma acção de adquirente que não é C nem R', () =>
    comServidor({ cenario: 'sucesso' }, async (baseUrl) => {
      const r = await clienteDeCenario({ baseUrl }).validarDocumento(
        'FT FT6325S2C/10006',
        'X' as any
      )

      verdade(!r.ok, 'devia falhar')
      temCodigo(codigosDeFalha(r), 'E03', 'acção X')
    })
  )

  juntar('Validação: consultas', 'E47 com os dois campos de dedução ao mesmo tempo', () =>
    comServidor({ cenario: 'sucesso' }, async (baseUrl) => {
      const r = await clienteDeCenario({ baseUrl }).validarDocumento('FT FT6325S2C/10006', 'C', {
        deductibleVATPercentage: '72.5',
        nonDeductibleAmount: '200.00',
      })

      verdade(!r.ok, 'devia falhar')
      temCodigo(codigosDeFalha(r), 'E47', 'percentagem e montante são exclusivos')
    })
  )

  /* ── Assinaturas ────────────────────────────────────────────────────── */

  juntar('Assinatura', 'o payload do documento leva os 8 campos pela ordem documentada', () => {
    const payload = payloadDocumento(facturaSimples(), '5001636863')

    igual(
      Object.keys(payload).join(','),
      'documentNo,taxRegistrationNumber,documentType,documentDate,customerTaxID,customerCountry,companyName,documentTotals',
      'ordem das chaves da assinatura do documento'
    )
    igual(
      Object.keys(payload.documentTotals as object).join(','),
      'taxPayable,netTotal,grossTotal',
      'documentTotals entra como objecto, com os três totais'
    )
  })

  juntar('Assinatura', 'a assinatura simulada tem exactamente os 256 caracteres declarados', () => {
    const avisos: string[] = []
    const assinado = clienteDeCenario().assinarDocumento(facturaSimples(), avisos)

    igual(assinado.jwsDocumentSignature.length, 256, 'comprimento da assinatura simulada')
    igual(avisos.length, 0, 'não devia haver avisos de comprimento')
  })

  juntar('Assinatura', 'um JWS RS256 real excede os 256 caracteres e produz um aviso', () => {
    const cliente = new ClienteAgt({
      configuracao: configuracaoDeCenario(),
      assinatura: new JwsCompactoRs256(),
      relogio: () => new Date('2025-11-04T14:30:00.000Z'),
    })

    const avisos: string[] = []
    const assinado = cliente.assinarDocumento(facturaSimples(), avisos)
    const partes = assinado.jwsDocumentSignature.split('.')

    igual(partes.length, 3, 'JWS compacto tem três partes')
    igual(
      JSON.parse(Buffer.from(partes[0], 'base64url').toString()).alg,
      'RS256',
      'algoritmo do cabeçalho'
    )
    verdade(
      assinado.jwsDocumentSignature.length > 256,
      `um JWS RS256 de 2048 bits tem de exceder 256 caracteres; tem ${assinado.jwsDocumentSignature.length}`
    )
    igual(avisos.length, 1, 'devia haver exactamente um aviso de comprimento')
    verdade(avisos[0].includes('NÃO foi truncada'), 'o aviso tem de dizer que nada foi truncado')
  })

  juntar(
    'Assinatura',
    'a mesma factura assina sempre igual; um cêntimo a mais muda a assinatura',
    () => {
      const cliente = clienteDeCenario()
      const a = cliente.assinarDocumento(facturaSimples()).jwsDocumentSignature
      const b = cliente.assinarDocumento(facturaSimples()).jwsDocumentSignature
      igual(a, b, 'a assinatura tem de ser determinística')

      const alterada = facturaSimples()
      alterada.documentTotals.grossTotal = 570.01
      verdade(
        cliente.assinarDocumento(alterada).jwsDocumentSignature !== a,
        'mexer nos totais tem de mudar a assinatura — eles fazem parte do payload assinado'
      )
    }
  )

  /* ── Catálogo de erros ──────────────────────────────────────────────── */

  juntar(
    'Catálogo de erros',
    'E06 quer dizer coisas diferentes em registarFactura e solicitarSerie',
    () => {
      verdade(
        (descreverErro('registarFactura', 'E06') ?? '').includes('creationDate'),
        'E06 em registarFactura é sobre a data de criação'
      )
      verdade(
        (descreverErro('solicitarSerie', 'E06') ?? '').includes('aderiu'),
        'E06 em solicitarSerie é sobre a adesão à facturação electrónica'
      )
    }
  )

  juntar(
    'Catálogo de erros',
    'E31 quer dizer coisas diferentes em listarFacturas e solicitarSerie',
    () => {
      verdade(
        (descreverErro('listarFacturas', 'E31') ?? '').includes('assinatura'),
        'E31 em listarFacturas é sobre a assinatura do produtor'
      )
      verdade(
        (descreverErro('solicitarSerie', 'E31') ?? '').includes('série'),
        'E31 em solicitarSerie é sobre o código de série já em uso'
      )
    }
  )

  juntar('Catálogo de erros', 'os códigos novos da v2 estão no catálogo', () => {
    for (const [servico, codigo] of [
      ['registarFactura', 'E46'],
      ['validarDocumento', 'E47'],
      ['solicitarSerie', 'E48'],
      ['solicitarSerie', 'E49'],
      ['consultarFactura', 'E93'],
    ] as const) {
      verdade(descreverErro(servico, codigo) !== null, `${codigo} em ${servico}`)
    }
  })

  juntar('Catálogo de erros', 'E96 é transitório com 422 e definitivo com 400', () => {
    verdade(
      erroEhTransitorio('E96', 422),
      'E96/422 é "ainda em processamento" — repetir mais tarde'
    )
    verdade(!erroEhTransitorio('E96', 400), 'E96/400 é "erro de estrutura" — repetir não resolve')
  })

  juntar(
    'Catálogo de erros',
    'um código desconhecido devolve null em vez de uma frase inventada',
    () => {
      igual(descreverErro('registarFactura', 'E77'), null, 'E77 não existe na documentação')
    }
  )

  juntar('Estados', 'só 0, 1, 2 e 9 terminam o ciclo de obterEstado', () => {
    for (const codigo of [0, 1, 2, 9]) verdade(resultadoEFinal(codigo), `${codigo} é final`)
    for (const codigo of [7, 8]) verdade(!resultadoEFinal(codigo), `${codigo} pede nova chamada`)
  })

  /* ── Rede: caminho feliz ────────────────────────────────────────────── */

  juntar('Rede', 'registarFacturas devolve o requestID', () =>
    comServidor({ cenario: 'sucesso' }, async (baseUrl) => {
      const r = await clienteDeCenario({ baseUrl }).registarFacturas([facturaSimples()])

      verdade(r.ok, `esperava sucesso, obtive ${JSON.stringify(codigosDeFalha(r))}`)
      igual(r.dados.requestID, '202500000010689', 'requestID')
      igual(r.httpStatus, 200, 'estado HTTP')
    })
  )

  juntar('Rede', 'um errorList vazio num 200 não é um erro', () =>
    comServidor({ cenario: 'sucesso' }, async (baseUrl) => {
      // A v2 devolve sempre `errorList`, vazio no caso bom — ao contrário da
      // v1.5, onde só aparecia no 400.
      const r = await clienteDeCenario({ baseUrl }).registarFacturas([facturaSimples()])
      verdade(r.ok, 'um errorList vazio não pode transformar um 200 em falha')
    })
  )

  juntar('Rede', 'obterEstado lê a resposta plana da v2', () =>
    comServidor({ cenario: 'sucesso' }, async (baseUrl) => {
      const r = await clienteDeCenario({ baseUrl }).obterEstado('202500000010689')

      verdade(r.ok, `esperava sucesso, obtive ${JSON.stringify(codigosDeFalha(r))}`)
      igual(r.dados.resultCode, 0, 'processamento concluído sem documentos inválidos')
      igual(r.dados.successRequestID, '202500000010689', 'successRequestID, novo na v2')
      igual(r.dados.documentStatusList?.[0].documentStatus, 'V', 'o documento é válido')
    })
  )

  juntar('Rede', 'obterEstado lê também a resposta embrulhada em statusResult', () =>
    comServidor({ cenario: 'sucesso-forma-de-exemplo' }, async (baseUrl) => {
      const r = await clienteDeCenario({ baseUrl }).obterEstado('202500000010689')

      verdade(r.ok, 'a normalização tem de aceitar a forma da v1.5')
      igual(r.dados.resultCode, 0, 'resultCode')
    })
  )

  juntar('Rede', 'obterEstado devolve 8 enquanto processa e depois o resultado final', () =>
    comServidor(
      { cenario: 'sucesso', ciclosDeProcessamento: 2, resultadoFinal: 0 },
      async (baseUrl) => {
        const cliente = clienteDeCenario({ baseUrl })

        for (const tentativa of [1, 2]) {
          const emCurso = await cliente.obterEstado('202500000010689')
          verdade(emCurso.ok, `tentativa ${tentativa} devia responder`)
          igual(emCurso.dados.resultCode, 8, `tentativa ${tentativa}: ainda em processamento`)
          verdade(!resultadoEFinal(emCurso.dados.resultCode), 'não é um resultado final')
          verdade(!emCurso.dados.documentStatusList, 'com resultCode 8 não vem lista de documentos')
        }

        const final = await cliente.obterEstado('202500000010689')
        verdade(final.ok, 'a terceira tentativa devia responder')
        igual(final.dados.resultCode, 0, 'processamento concluído')
        verdade(resultadoEFinal(final.dados.resultCode), 'é um resultado final')
      }
    )
  )

  juntar('Rede', 'obterEstado traz os erros por documento quando há documentos inválidos', () =>
    comServidor(
      { cenario: 'sucesso', resultadoFinal: 1, documentosInvalidos: ['FT FT6325S2C/10009'] },
      async (baseUrl) => {
        const r = await clienteDeCenario({ baseUrl }).obterEstado('202500000010689')

        verdade(r.ok, 'devia responder')
        igual(r.dados.resultCode, 1, 'válidos e inválidos')

        const invalido = r.dados.documentStatusList!.find((d) => d.documentStatus === 'I')
        verdade(!!invalido, 'tinha de vir um documento inválido')
        igual(invalido!.documentNo, 'FT FT6325S2C/10009', 'documento inválido')
        igual(invalido!.errorList?.[0].errorCode, 'E22', 'com o erro que o invalidou')
      }
    )
  )

  juntar('Rede', 'listarFacturas lê documentInfo e customerAcceptance', () =>
    comServidor({ cenario: 'sucesso' }, async (baseUrl) => {
      const r = await clienteDeCenario({ baseUrl }).listarFacturas('2025-11-01', '2025-11-30')

      verdade(r.ok, `esperava sucesso, obtive ${JSON.stringify(codigosDeFalha(r))}`)
      igual(r.dados.documentResultCount, 2, 'contagem')
      igual(
        r.dados.documentResultList[0].documentInfo.documentNo,
        'FT FT6325S2C/10006',
        'primeiro documento'
      )
      igual(r.dados.documentResultList[0].customerAcceptance, 'V', 'confirmado pelo adquirente')
      igual(r.dados.documentResultList[1].customerAcceptance, 'N', 'pendente — não é "rejeitado"')
    })
  )

  juntar('Rede', 'listarFacturas leva paginação e tipo de listagem', () =>
    comServidor({ cenario: 'sucesso' }, async (baseUrl, servidor) => {
      await clienteDeCenario({ baseUrl }).listarFacturas('2025-11-01', '2025-11-30', {
        tipoListagem: 'RECEBIDAS',
        page: 2,
        size: 10,
      })

      const enviado = servidor.chamadas.at(-1)!.corpo
      igual(enviado.tipoListagem, 'RECEBIDAS', 'tipoListagem')
      igual(enviado.page, 2, 'page')
      igual(enviado.size, 10, 'size')
      verdade(enviado.submissionGUID !== undefined, 'este serviço usa submissionGUID')
    })
  )

  juntar('Rede', 'consultarFactura devolve o estado de validação e a aceitação', () =>
    comServidor({ cenario: 'sucesso' }, async (baseUrl) => {
      const r = await clienteDeCenario({ baseUrl }).consultarFactura('FT FT6325S2C/10006')

      verdade(r.ok, `esperava sucesso, obtive ${JSON.stringify(codigosDeFalha(r))}`)
      igual(r.dados.documentNo, 'FT FT6325S2C/10006', 'documentNo')
      igual(r.dados.validationStatus, 'V', 'validationStatus, novo na v2')
      igual(r.dados.customerAcceptance, 'N', 'customerAcceptance')
      igual(r.dados.documents.length, 1, 'uma versão do documento')
    })
  )

  juntar('Rede', 'consultarFactura lê também a forma do exemplo (document no singular)', () =>
    comServidor({ cenario: 'sucesso-forma-de-exemplo' }, async (baseUrl) => {
      const r = await clienteDeCenario({ baseUrl }).consultarFactura('FT FT6325S2C/10006')

      verdade(r.ok, 'a normalização tem de aceitar as duas formas da mesma página')
      igual(r.dados.documents.length, 1, 'um documento')
    })
  )

  juntar('Rede', 'solicitarSerie devolve o código atribuído pela AGT', () =>
    comServidor({ cenario: 'sucesso', resultadoDaSerie: 1 }, async (baseUrl, servidor) => {
      const r = await clienteDeCenario({ baseUrl }).solicitarSerie({
        seriesYear: 2025,
        documentType: 'LD',
      })

      verdade(r.ok, `esperava sucesso, obtive ${JSON.stringify(codigosDeFalha(r))}`)
      igual(r.dados.resultCode, 1, 'resultCode 1 é sucesso')
      igual(r.dados.seriesFEResult?.seriesCode, 'LD6325S2042N', 'o código vem da AGT')
      igual(r.dados.seriesFEResult?.lastDocumentNo, '999999999999', 'intervalo autorizado')

      // A v1.5 mandava propor o código; a v2 não tem o campo no pedido.
      const enviado = servidor.chamadas.at(-1)!.corpo
      verdade(enviado.seriesCode === undefined, 'não se propõe o código da série na v2')
      verdade(enviado.establishmentNumber !== undefined, 'establishmentNumber é obrigatório')
      igual(enviado.seriesContingencyIndicator, 'N', 'regime normal por omissão')
    })
  )

  juntar('Rede', 'solicitarSerie com resultCode 0 é uma recusa comunicada com HTTP 200', () =>
    comServidor({ cenario: 'sucesso', resultadoDaSerie: 0 }, async (baseUrl) => {
      const r = await clienteDeCenario({ baseUrl }).solicitarSerie({
        seriesYear: 2025,
        documentType: 'FT',
      })

      // A distinção que este cenário existe para fixar: a CHAMADA correu bem
      // (ok: true), a OPERAÇÃO falhou (resultCode 0). Colapsar as duas cria
      // séries que a AGT nunca registou.
      verdade(r.ok, 'a chamada em si correu bem')
      igual(r.dados.resultCode, 0, 'mas a série não foi criada')
      igual(r.dados.seriesFEResult, null, 'e não veio código nenhum')
    })
  )

  juntar('Rede', 'listarSeries lê seriesInfo e também a grafia "seriresInfo" do exemplo', () =>
    comServidor({ cenario: 'sucesso' }, async (baseUrl) => {
      const r = await clienteDeCenario({ baseUrl }).listarSeries({ documentType: 'FT' })

      verdade(r.ok, `esperava sucesso, obtive ${JSON.stringify(codigosDeFalha(r))}`)
      igual(r.dados.seriesResultCount, 1, 'contagem')
      igual(r.dados.seriesInfo[0].seriesCode, 'FT6325S2042N', 'código da série')
      igual(r.dados.seriesInfo[0].seriesContingencyIndicator, 'N', 'regime da série, novo na v2')
      igual(r.dados.seriesInfo[0].firstDocumentApproved, '1', 'intervalo aprovado, novo na v2')
    })
  )

  juntar('Rede', 'listarSeries sobrevive ao "seriresInfo" com o r a mais', () =>
    comServidor({ cenario: 'sucesso-forma-de-exemplo' }, async (baseUrl) => {
      const r = await clienteDeCenario({ baseUrl }).listarSeries()

      verdade(r.ok, 'o exemplo oficial tem um erro de escrita e pode estar na implementação')
      igual(r.dados.seriesInfo.length, 1, 'uma série')
    })
  )

  juntar('Rede', 'validarDocumento devolve C_OK/R_OK e o estado no repositório', () =>
    comServidor({ cenario: 'sucesso' }, async (baseUrl) => {
      const cliente = clienteDeCenario({ baseUrl })

      const confirmado = await cliente.validarDocumento('FT FT6325S2C/10006', 'C')
      verdade(confirmado.ok, 'confirmação devia correr')
      igual(confirmado.dados.actionResultCode, 'C_OK', 'confirmação')
      igual(confirmado.dados.documentStatusCode, 'S_C', 'estado no repositório, novo na v2')

      const rejeitado = await cliente.validarDocumento('FT FT6325S2C/10006', 'R')
      verdade(rejeitado.ok, 'rejeição devia correr')
      igual(rejeitado.dados.actionResultCode, 'R_OK', 'rejeição')
      igual(rejeitado.dados.documentStatusCode, 'S_RJ', 'estado no repositório')
    })
  )

  /* ── Rede: modos de falha ───────────────────────────────────────────── */

  juntar('Falhas', '400 com errorList: erros por documento, sem repetição', () =>
    comServidor({ cenario: 'erro-de-validacao' }, async (baseUrl) => {
      const r = await clienteDeCenario({ baseUrl }).registarFacturas([facturaSimples()])

      verdade(!r.ok, 'devia ser recusado')
      igual(r.tipo, 'recusado', 'tipo de falha')
      igual(r.repetivel, false, 'repetir o mesmo conteúdo dá o mesmo erro')
      temCodigo(codigosDeFalha(r), 'E05', 'primeiro erro')
      temCodigo(codigosDeFalha(r), 'E22', 'segundo erro')

      const porDocumento = r.erros.find((e) => e.codigo === 'E22')
      igual(
        porDocumento!.documentNo,
        'FT FT6325S2C/10006',
        'o erro tem de dizer a que documento se refere'
      )
    })
  )

  juntar('Falhas', 'E93 quando o documento consultado não existe', () =>
    comServidor({ cenario: 'documento-desconhecido' }, async (baseUrl) => {
      const r = await clienteDeCenario({ baseUrl }).consultarFactura('FT FT6325S2C/999999')

      verdade(!r.ok, 'devia falhar')
      temCodigo(codigosDeFalha(r), 'E93', 'documento desconhecido')
      igual(r.repetivel, false, 'um documento inexistente não aparece por se insistir')
    })
  )

  const falhasDeChamada = [
    { cenario: 'nif-diferente', codigo: 'E95', status: 422, repetivel: false },
    { cenario: 'prematura', codigo: 'E97', status: 422, repetivel: true },
    { cenario: 'em-processamento', codigo: 'E96', status: 422, repetivel: true },
    { cenario: 'demasiadas-solicitacoes', codigo: 'E98', status: 429, repetivel: true },
    { cenario: 'erro-de-estrutura', codigo: 'E96', status: 400, repetivel: false },
  ] as const

  for (const caso of falhasDeChamada) {
    juntar('Falhas', `${caso.status} ${caso.codigo} → recusado, repetível: ${caso.repetivel}`, () =>
      comServidor({ cenario: caso.cenario }, async (baseUrl) => {
        const r = await clienteDeCenario({ baseUrl }).obterEstado('202500000010689')

        verdade(!r.ok, 'devia falhar')
        igual(r.tipo, 'recusado', 'tipo')
        igual(r.httpStatus, caso.status, 'estado HTTP')
        temCodigo(codigosDeFalha(r), caso.codigo, 'código devolvido')
        igual(r.repetivel, caso.repetivel, 'decisão de repetir')
      })
    )
  }

  juntar('Falhas', 'um errorEntry que vem como objecto único é lido na mesma', () =>
    comServidor({ cenario: 'nif-diferente' }, async (baseUrl) => {
      const r = await clienteDeCenario({ baseUrl }).obterEstado('202500000010689')

      verdade(!r.ok, 'devia falhar')
      igual(r.erros.length, 1, 'um erro, não zero')
      igual(r.erros[0].codigo, 'E95', 'o código que o servidor mandou')
    })
  )

  juntar('Falhas', 'um corpo sem códigos de erro não inventa erros', () => {
    igual(lerErros({ qualquerCoisa: 'sem erros aqui' }).length, 0, 'corpo sem erros')
    igual(lerErros(null).length, 0, 'corpo vazio')
    igual(
      lerErros({ errorEntry: { errorCode: 'E98', errorDescription: 'x' } }).length,
      1,
      'objecto único'
    )
  })

  juntar('Falhas', 'timeout → indisponível e repetível, sem lançar', () =>
    comServidor({ cenario: 'sem-resposta' }, async (baseUrl) => {
      const r = await clienteDeCenario({ baseUrl, timeoutMs: 300 }).obterEstado('202500000010689')

      verdade(!r.ok, 'devia falhar')
      igual(r.tipo, 'indisponivel', 'um serviço em baixo não é uma recusa')
      igual(r.repetivel, true, 'repetir mais tarde faz sentido')
      igual(r.httpStatus, null, 'não houve resposta HTTP')
    })
  )

  juntar('Falhas', 'resposta em HTML → resposta-inválida, não repetível', () =>
    comServidor({ cenario: 'corpo-nao-json' }, async (baseUrl) => {
      const r = await clienteDeCenario({ baseUrl }).obterEstado('202500000010689')

      verdade(!r.ok, 'devia falhar')
      igual(r.tipo, 'resposta-invalida', 'HTML onde devia vir JSON')
      igual(r.repetivel, false, 'repetir não transforma HTML em JSON')
    })
  )

  juntar('Falhas', '500 sem corpo → recusado mas repetível', () =>
    comServidor({ cenario: 'avaria' }, async (baseUrl) => {
      const r = await clienteDeCenario({ baseUrl }).obterEstado('202500000010689')

      verdade(!r.ok, 'devia falhar')
      igual(r.httpStatus, 500, 'estado HTTP')
      igual(r.repetivel, true, 'uma avaria do lado deles passa')
    })
  )

  juntar('Falhas', 'a validação local trava o pedido antes de ele sair', () =>
    comServidor({ cenario: 'sucesso' }, async (baseUrl, servidor) => {
      const invalida = facturaSimples()
      invalida.documentTotals.grossTotal = 9999

      const r = await clienteDeCenario({ baseUrl }).registarFacturas([invalida])

      verdade(!r.ok, 'devia falhar')
      igual(r.tipo, 'validacao-local', 'apanhado aqui, não lá')
      igual(servidor.chamadas.length, 0, 'nenhuma chamada pode ter chegado ao servidor')
      temCodigo(codigosDeFalha(r), 'E24', 'com o código que a AGT usaria')
    })
  )

  juntar('Falhas', 'o servidor errado (porta fechada) → indisponível, sem lançar', async () => {
    const r = await clienteDeCenario({
      baseUrl: 'http://127.0.0.1:1/sigt/fe/v1',
    }).obterEstado('1')

    verdade(!r.ok, 'devia falhar')
    igual(r.tipo, 'indisponivel', 'ligação recusada')
    igual(r.repetivel, true, 'pode voltar')
  })

  return cenarios
}
