/**
 * `taxExemptionCode` — os códigos de motivo de isenção.
 *
 * ── O que mudou da v1.5 para a v2, e porque é que importa ─────────────────────
 *
 * Três coisas, todas capazes de fazer uma factura ser recusada:
 *
 * 1. **Deixou de haver uma tabela — há três.** O anexo da v2 publica isenções de
 *    IVA (`M**`), de Imposto de Selo (`S01`–`S03`) e de Imposto Especial de
 *    Consumo (`I01`–`I16`). Qual delas vale depende do `taxType` da linha de
 *    imposto.
 *
 * 2. **O campo mudou de sítio.** Na v1.5 vivia na LINHA (`line.taxExemptionCode`);
 *    na v2 vive dentro de cada objecto de imposto (`tax.taxExemptionCode`). Uma
 *    linha com dois impostos pode ter dois motivos de isenção diferentes, e o
 *    modelo antigo não conseguia exprimir isso.
 *
 * 3. **Mudou a condição.** A v1.5 exigia-o quando `taxType = NS`; a v2 exige-o
 *    quando **`taxCode = ISE`**. Ver `DIVERGENCIAS.md` #V2-04.
 *
 * `mencao` é o texto que a lei obriga a IMPRIMIR no documento. Não vai na
 * chamada — só o código vai — mas vive aqui porque é a mesma tabela, e ter as
 * duas colunas juntas evita que o documento em papel e o que foi comunicado à
 * AGT digam coisas diferentes.
 */

import type { TipoImposto } from './impostos.js'

export interface Isencao {
  readonly codigo: string
  readonly mencao: string
  readonly descricao: string | null
}

/** Anexo "Isenções de IVA". */
export const ISENCOES_IVA: readonly Isencao[] = [
  {
    codigo: 'M10',
    mencao: 'Isento nos termos da alínea a) do nº1 do artigo 12.º do CIVA',
    descricao: 'A transmissão dos bens alimentares, conforme anexo I do presente código.',
  },
  {
    codigo: 'M11',
    mencao: 'Isento nos termos da alínea b) do nº1 do artigo 12.º do CIVA',
    descricao:
      'As transmissões de medicamentos destinados exclusivamente a fins terapêuticos e profilácticos.',
  },
  {
    codigo: 'M12',
    mencao: 'Isento nos termos da alínea c) do nº1 do artigo 12.º do CIVA',
    descricao:
      'As transmissões de cadeiras de rodas e veículos semelhantes para portadores de deficiência, aparelhos e artefactos destinados a invisuais ou a corrigir a audição.',
  },
  {
    codigo: 'M13',
    mencao: 'Isento nos termos da alínea d) do nº1 do artigo 12.º do CIVA',
    descricao: 'A transmissão de livros, incluindo em formato digital.',
  },
  {
    codigo: 'M14',
    mencao: 'Isento nos termos da alínea e) do nº1 do artigo 12.º do CIVA',
    descricao:
      'A locação de bens imóveis destinados a fins habitacionais, com excepção do alojamento no âmbito da actividade hoteleira ou análoga.',
  },
  {
    codigo: 'M15',
    mencao: 'Isento nos termos da alínea f) do nº1 do artigo 12.º do CIVA',
    descricao: 'As operações sujeitas ao imposto de SISA, ainda que dele isentas.',
  },
  {
    codigo: 'M16',
    mencao: 'Isento nos termos da alínea g) do nº1 do artigo 12.º do CIVA',
    descricao:
      'A exploração e a prática de jogos de fortuna ou azar e de diversão social sujeitos a Imposto Especial sobre o Jogo, e as operações relacionadas.',
  },
  {
    codigo: 'M17',
    mencao: 'Isento nos termos da alínea h) do nº1 do artigo 12.º do CIVA',
    descricao: 'O transporte colectivo de passageiros.',
  },
  {
    codigo: 'M18',
    mencao: 'Isento nos termos da alínea i) do nº1 artigo 12.º do CIVA',
    descricao:
      'As operações de intermediação financeira, incluindo a locação financeira, excepto aquelas em que é cobrada uma taxa específica e predeterminada pelo serviço.',
  },
  {
    codigo: 'M19',
    mencao: 'Isento nos termos da alínea j) do nº1 do artigo 12.º do CIVA',
    descricao: 'O seguro de saúde, e a prestação de seguros e resseguros do ramo vida.',
  },
  {
    codigo: 'M20',
    mencao: 'Isento nos termos da alínea k) do nº1 do artigo 12.º do CIVA',
    descricao: 'As transmissões de produtos petrolíferos conforme anexo II do presente código.',
  },
  {
    codigo: 'M21',
    mencao: 'Isento nos termos da alínea l) do nº1 do artigo 12.º do CIVA',
    descricao:
      'As prestações de serviço de ensino por estabelecimentos integrados na Lei de Bases do Sistema de Educação e Ensino, e por estabelecimentos de Ensino Superior reconhecidos.',
  },
  {
    codigo: 'M22',
    mencao: 'Isento nos termos da alínea m) do artigo 12.º do CIVA',
    descricao:
      'As prestações de serviço médico-sanitário por estabelecimentos hospitalares, clínicas, dispensários e similares.',
  },
  {
    codigo: 'M23',
    mencao: 'Isento nos termos da alínea n) do artigo 12.º do CIVA',
    descricao:
      'O transporte de doentes ou feridos em ambulâncias ou outros veículos apropriados, por organismos autorizados.',
  },
  {
    codigo: 'M24',
    mencao: 'Isento nos termos da alínea o) do artigo 12.º do CIVA',
    descricao:
      'Os equipamentos médicos para o exercício da actividade dos estabelecimentos de saúde.',
  },
  {
    codigo: 'M80',
    mencao: 'Isento nos termos da alínea a) do nº1 do artigo 14.º',
    descricao:
      'As importações definitivas de bens cuja transmissão no território nacional seja isenta de imposto.',
  },
  {
    codigo: 'M81',
    mencao: 'Isento nos termos da alínea b) do nº1 do artigo 14.º',
    descricao:
      'As importações de ouro, moedas ou notas de banco efectuadas pelo Banco Nacional de Angola.',
  },
  {
    codigo: 'M82',
    mencao: 'Isento nos termos da alínea c) do nº1 do artigo 14.º',
    descricao:
      'A importação de bens destinados a ofertas para atenuar os efeitos de calamidades naturais, devidamente autorizada.',
  },
  {
    codigo: 'M83',
    mencao: 'Isento nos termos da alínea d) do nº1 do artigo 14.º',
    descricao:
      'A importação de mercadorias ou equipamentos destinados exclusiva e directamente às operações petrolíferas e mineiras.',
  },
  {
    codigo: 'M84',
    mencao: 'Isento nos termos da alínea e) do nº1 do artigo 14.º',
    descricao:
      'A importação de moeda estrangeira pelas instituições financeiras bancárias, nos termos do Banco Nacional de Angola.',
  },
  {
    codigo: 'M85',
    mencao: 'Isento nos termos da alínea a) do nº2 do artigo 14.º',
    descricao:
      'No âmbito de tratados e acordos internacionais de que a República de Angola seja parte.',
  },
  {
    codigo: 'M86',
    mencao: 'Isento nos termos da alínea b) do nº2 do artigo 14.º',
    descricao:
      'No âmbito de relações diplomáticas e consulares, quando a isenção resulte de tratados e acordos internacionais.',
  },
  {
    codigo: 'M30',
    mencao: 'Isento nos termos da alínea a) do artigo 15.º do CIVA',
    descricao:
      'As transmissões de bens expedidos ou transportados com destino ao estrangeiro pelo vendedor ou por terceiro por conta deste.',
  },
  {
    codigo: 'M31',
    mencao: 'Isento nos termos da alínea b) do artigo 15.º do CIVA',
    descricao:
      'As transmissões de bens de abastecimento postos a bordo de embarcações de navegação marítima em alto mar.',
  },
  {
    codigo: 'M32',
    mencao: 'Isento nos termos da alínea c) do artigo 15.º do CIVA',
    descricao:
      'As transmissões de bens de abastecimento postos a bordo de aeronaves de companhias que se dediquem ao tráfego internacional.',
  },
  {
    codigo: 'M33',
    mencao: 'Isento nos termos da alínea d) do artigo 15.º do CIVA',
    descricao:
      'As transmissões de bens de abastecimento postos a bordo de embarcações de salvamento, assistência marítima, pesca costeira e de guerra.',
  },
  {
    codigo: 'M34',
    mencao: 'Isento nos termos da alínea e) do artigo 15.º do CIVA',
    descricao:
      'As transmissões, transformações, reparações, manutenção, frete e aluguer de embarcações e aeronaves afectas ao tráfego internacional.',
  },
  {
    codigo: 'M35',
    mencao: 'Isento nos termos da alínea f) do artigo 15.º do CIVA',
    descricao:
      'As transmissões de bens no âmbito de relações diplomáticas e consulares cuja isenção resulte de acordos internacionais.',
  },
  {
    codigo: 'M36',
    mencao: 'Isento nos termos da alínea g) do artigo 15.º do CIVA',
    descricao:
      'As transmissões de bens destinados a organismos internacionais reconhecidos por Angola ou a membros desses organismos.',
  },
  {
    codigo: 'M37',
    mencao: 'Isento nos termos da alínea h) do artigo 15.º do CIVA',
    descricao:
      'As transmissões de bens no âmbito de tratados e acordos internacionais de que a República de Angola seja parte.',
  },
  {
    codigo: 'M38',
    mencao: 'Isento nos termos da alínea i) do artigo 15.º do CIVA',
    descricao: 'O transporte de pessoas provenientes ou com destino ao estrangeiro.',
  },
  {
    codigo: 'M90',
    mencao: 'Isento nos termos da alínea a) do nº1 do artigo 16.º',
    descricao:
      'As importações de bens postas, sob controlo aduaneiro, em regimes de zona franca, armazéns de regimes aduaneiros ou lojas francas.',
  },
  {
    codigo: 'M91',
    mencao: 'Isento nos termos da alínea b) do nº1 do artigo 16.º',
    descricao:
      'As transmissões de bens expedidos ou transportados para as zonas ou depósitos mencionados na alínea anterior, e os serviços conexos.',
  },
  {
    codigo: 'M92',
    mencao: 'Isento nos termos da alínea c) do nº1 do artigo 16.º',
    descricao:
      'As transmissões de bens que se efectuem nos regimes referidos, e os serviços directamente conexos, enquanto os bens permanecerem nessas situações.',
  },
  {
    codigo: 'M93',
    mencao: 'Isento nos termos da alínea d) do nº1 do artigo 16.º',
    descricao:
      'As transmissões de bens em regimes de trânsito, draubaque ou importação temporária, e os serviços directamente conexos.',
  },
  { codigo: 'M00', mencao: 'IVA – Regime Simplificado', descricao: null },
  { codigo: 'M02', mencao: 'Transmissão de bens e serviço não sujeita', descricao: null },
  { codigo: 'M04', mencao: 'IVA – Regime de Exclusão', descricao: null },
]

/** Anexo "Isenções de Imposto de Selo". */
export const ISENCOES_IS: readonly Isencao[] = [
  {
    codigo: 'S01',
    mencao: 'Isento nos termos do CIS',
    descricao: 'Isenção no âmbito do Código do Imposto do Selo.',
  },
  {
    codigo: 'S02',
    mencao: 'Isento nos termos do Artº 28º do CBF',
    descricao: 'Isenção em aumentos de capital, nos termos do Código dos Benefícios Fiscais.',
  },
  {
    codigo: 'S03',
    mencao: 'Isento nos termos do Artº 40º do CBF',
    descricao:
      'Isenção sobre recibo de quitação para Micro Empresas, nos termos do Código dos Benefícios Fiscais.',
  },
]

/** Anexo "Isenções de Imposto Especial de Consumo". */
export const ISENCOES_IEC: readonly Isencao[] = [
  {
    codigo: 'I01',
    mencao: 'Isento nos termos da alínea h) e i) do nº 1 do Artº 6º da LIEC',
    descricao: 'Importação e exportação de produtos em regime suspensivo de direitos aduaneiros.',
  },
  {
    codigo: 'I02',
    mencao: 'Isenção nos termos da alínea a) do nº 1 do Artº 6º do LIEC',
    descricao: 'Exportação feita pelo próprio produtor reconhecido por lei.',
  },
  {
    codigo: 'I03',
    mencao: 'Isenção nos termos da alínea b) do nº 1 do Artº 6º da LIEC',
    descricao: 'Bens importados por representações diplomáticas e consulares, com reciprocidade.',
  },
  {
    codigo: 'I04',
    mencao: 'Isenção nos termos da alínea c) do nº 1 do Artº 6º da LIEC',
    descricao:
      'Matérias-primas para a indústria nacional e bens para fins medicinais ou de ensino, devidamente certificados.',
  },
  {
    codigo: 'I05',
    mencao: 'Isenção nos termos da alínea d) do nº 1 do Artº 6º da LIEC',
    descricao: 'Bens destinados a fins laboratoriais e de investigação científica.',
  },
  {
    codigo: 'I06',
    mencao: 'Isenção nos termos da alínea e) do nº 1 do Artº 6º da LIEC',
    descricao: 'Bens de uso pessoal, conforme definido na legislação aduaneira.',
  },
  {
    codigo: 'I07',
    mencao: 'Isenção nos termos da alínea f) do nº 1 do Artº 6º da LIEC',
    descricao:
      'Bens de consumo e provisões de bordo em transporte colectivo de passageiros em tráfego internacional.',
  },
  {
    codigo: 'I08',
    mencao: 'Isenção nos termos da alínea g) do nº 1 do Artº 6º da LIEC',
    descricao:
      'Produtos vendidos a bordo em transporte colectivo de passageiros em tráfego internacional.',
  },
  {
    codigo: 'I09',
    mencao: 'Isenção nos termos da alínea h) do nº 1 do Artº 6º da LIEC',
    descricao: 'Produtos que beneficiem de regime suspensivo de direitos aduaneiros.',
  },
  {
    codigo: 'I10',
    mencao: 'Isenção nos termos da alínea i) do nº 1 do Artº 6º da LIEC',
    descricao: 'Produtos vendidos em lojas francas.',
  },
  {
    codigo: 'I11',
    mencao: 'Isenção nos termos da alínea b) do Artº 98º do IPP e Artº 15º do CIVA',
    descricao:
      'Abastecimento e provisões de bordo para funcionamento do transporte, isento de impostos aduaneiros e IEC.',
  },
  {
    codigo: 'I12',
    mencao: 'Isenção nos termos da alínea c) do Artº 98º do IPP e Artº 15º do CIVA',
    descricao:
      'Abastecimento e provisões de bordo para o transporte, isento de impostos aduaneiros e IEC.',
  },
  {
    codigo: 'I13',
    mencao: 'Isenção nos termos das alíneas h) e i) do Artº 98º do IPP e Artº 15º do CIVA',
    descricao:
      'Produtos em regime suspensivo de direitos aduaneiros, isentos de impostos aduaneiros e IEC.',
  },
  {
    codigo: 'I14',
    mencao: 'Isenção nos termos do anexo I da LIEC',
    descricao: 'Importação de produtos do código pautal 3926.90.90, excepto palhinhas de plástico.',
  },
  {
    codigo: 'I15',
    mencao: 'Isenção nos termos do Artº 70º do IPP e Artº 11 da Lei 18/19',
    descricao: 'Importação de mercadorias destinadas a eventos.',
  },
  {
    codigo: 'I16',
    mencao: 'Isenção nos termos da Resolução nº 6/91 e alíneas a) e b) do nº2 do Artº 14º do CIVA',
    descricao:
      'Importação e exportação por agências das Nações Unidas, isenta de impostos aduaneiros, IEC e IVA.',
  },
]

/**
 * Que tabela de isenções se aplica a cada sistema de imposto.
 *
 * `CEOC` e `NS` não têm tabela publicada. Para eles, a validação aceita qualquer
 * código de três caracteres — recusar o que a AGT não publicou seria bloquear
 * uma factura por uma tabela que não temos.
 */
const POR_TIPO: Partial<Record<TipoImposto, readonly Isencao[]>> = {
  IVA: ISENCOES_IVA,
  IS: ISENCOES_IS,
  IEC: ISENCOES_IEC,
}

const TODAS = new Map<string, Isencao>(
  [...ISENCOES_IVA, ...ISENCOES_IS, ...ISENCOES_IEC].map((i) => [i.codigo, i])
)

export function isencoesDe(tipo: TipoImposto): readonly Isencao[] | null {
  return POR_TIPO[tipo] ?? null
}

/**
 * O código de isenção é válido para este sistema de imposto?
 *
 * Repara que a pergunta inclui o `taxType`: `M22` é válido em IVA e inválido em
 * IEC. Validar o código sozinho, contra a união das três tabelas, deixaria
 * passar exactamente a troca que a AGT vai recusar.
 */
export function isencaoValida(tipo: TipoImposto, codigo: string): boolean {
  const tabela = isencoesDe(tipo)

  if (!tabela) return /^[A-Za-z0-9]{3}$/.test(codigo)

  return tabela.some((i) => i.codigo === codigo)
}

export function isencao(codigo: string): Isencao | undefined {
  return TODAS.get(codigo)
}

/**
 * A menção legal a imprimir no documento. Devolve `null` para um código
 * desconhecido em vez de lançar: quem imprime uma factura não deve ficar sem
 * factura porque a tabela de isenções ficou desactualizada.
 */
export function mencaoDeIsencao(codigo: string): string | null {
  return TODAS.get(codigo)?.mencao ?? null
}
