/**
 * Tabela de Verbas e Taxas do Imposto de Selo.
 *
 * ── De onde vem, e porque é que é gerada ─────────────────────────────────────
 *
 * Transcrita do anexo "Tabela de Verbas e Taxas de Imposto de Selo" da
 * documentação da AGT (Portal do Parceiro, v2, `anexos.html`), por extracção
 * automática do próprio HTML. São 108 verbas: copiá-las à mão seria
 * convidar um dígito trocado, e aqui um dígito trocado é um imposto errado.
 *
 * ── Duas formas de taxa, e uma terceira que é ausência ───────────────────────
 *
 * O Imposto de Selo não é só percentual. Há verbas com taxa `percentagem` (sobre
 * o valor do acto) e verbas com montante `fixo` em kwanzas (por documento, por
 * livro, por cada dez cheques). Tratar tudo como percentagem daria zero em todas
 * as segundas.
 *
 * `taxa: null` é uma linha de AGRUPAMENTO — «Arrendamento e subarrendamento», que
 * encima as verbas `2.1`, `2.2`… Não é uma verba aplicável, e é por isso que fica
 * explicitamente nula em vez de zero.
 *
 * ── O que esta tabela NÃO decide ─────────────────────────────────────────────
 *
 * Não decide que verba se aplica a uma operação. Isso é uma qualificação
 * jurídica do acto, que tem de ser declarada por quem emite. Esta tabela responde
 * apenas a «qual é a taxa desta verba».
 */

export type TaxaDeSelo =
  | { readonly tipo: 'percentagem'; readonly valor: number }
  | { readonly tipo: 'fixo'; readonly kwanzas: number }
  /** Taxa publicada em texto (remissões, casos com condição) — não calculável sem leitura. */
  | { readonly tipo: 'texto'; readonly texto: string }

export interface VerbaDeSelo {
  /** Número da verba, tal como publicado: `1`, `2.1`, `15.3`… */
  readonly verba: string
  readonly descricao: string
  /** `null` numa linha de agrupamento, que não é aplicável por si. */
  readonly taxa: TaxaDeSelo | null
}

export const VERBAS_DE_SELO: readonly VerbaDeSelo[] = [
  {
    verba: '1',
    descricao:
      'Aquisição onerosa ou gratuita do direito de propriedade ou de figuras parcelares desse direito, sobre imóveis, bem como a resolução, invalidade ou extinção, por mútuo consenso, dos respectivos contratos - sobre o valor.',
    taxa: { tipo: 'percentagem', valor: 0.3 },
  },
  { verba: '2', descricao: 'Arrendamento e subarrendamento', taxa: null },
  {
    verba: '2.1',
    descricao:
      'Sobre o valor, aumento da renda ou prorrogação do contrato de arrendamento e subarrendamento para fins habitacionais.',
    taxa: { tipo: 'percentagem', valor: 0.1 },
  },
  {
    verba: '2.2',
    descricao:
      'Sobre o valor, aumento da renda ou prorrogação do contrato de arrendamento e subarrendamento destinados a estabelecimento comercial, industrial, exercício de profissão em regime independente.',
    taxa: { tipo: 'percentagem', valor: 0.4 },
  },
  {
    verba: '3',
    descricao:
      'Autos e termos efectuados perante tribunais e serviços, estabelecimentos e organismos do Estado, ainda que personalizados, incluindo os institutos públicos que compreendem arrendamento ou licitação de bens imóveis, cessão, conferência de interessados em que se concorde na adjudicação de bens comuns, confissão de divida, fiança, hipoteca, penhor, responsabilidade por perdas e danos e transacções - por cada um.',
    taxa: { tipo: 'fixo', kwanzas: 1000 },
  },
  {
    verba: '4',
    descricao: 'Cheques de qualquer natureza - por cada dez.',
    taxa: { tipo: 'fixo', kwanzas: 100 },
  },
  {
    verba: '5',
    descricao: 'Depósito civil, qualquer que seja a sua forma - sobre o respectivo valor.',
    taxa: { tipo: 'percentagem', valor: 0.1 },
  },
  {
    verba: '6',
    descricao:
      'Depósito, em qualquer serviço público, dos estatutos de associações e outras instituições cuja constituição dele dependa - por cada.',
    taxa: { tipo: 'fixo', kwanzas: 4400 },
  },
  { verba: '7', descricao: 'Actos societários:', taxa: null },
  {
    verba: '7.1',
    descricao:
      'Constituição de uma sociedade - sobre o valor real dos bens de qualquer natureza entregues ou a entregar pelos sócios após dedução das obrigações assumidas e dos encargos suportados pela sociedade em consequência de cada entrada.',
    taxa: { tipo: 'percentagem', valor: 0.1 },
  },
  {
    verba: '7.2',
    descricao:
      'Transformação em sociedade, associação ou pessoa colectiva que não seja sociedade de capitais - sobre o valor real dos bens de qualquer natureza pertencentes à sociedade à data da transformação após dedução das obrigações e encargos que a onerem nesse momento.',
    taxa: { tipo: 'percentagem', valor: 0.1 },
  },
  {
    verba: '7.3',
    descricao:
      'Aumento do capital social de uma sociedade mediante a entrada de bens de qualquer espécie - sobre o valor real dos bens de qualquer natureza entregues ou a entregar pelos sócios após dedução da obrigação assumidas e dos encargos suportados pela sociedade em consequência de cada entrada.',
    taxa: { tipo: 'percentagem', valor: 0.1 },
  },
  {
    verba: '7.4',
    descricao:
      'Aumento do activo de una sociedade mediante a entrada de bens de qualquer espécie remunerada não por partes representativas do capital social ou do activo, mas por direito da mesma natureza que os dos sócios, tais como direito de voto e participação nos lucros ou no saldo de liquidação - sobre o valor real dos bens de qualquer natureza entregues ou a entregar pelos sócios após dedução das obrigações assumidas e dos encargos suportados pela sociedade em consequência de cada entrada.',
    taxa: { tipo: 'percentagem', valor: 0.1 },
  },
  {
    verba: '8',
    descricao:
      'Outros Contratos não especialmente previstos nest tabela, incluindo os efectuados perante entidades públicas - por cada um.',
    taxa: { tipo: 'fixo', kwanzas: 1000 },
  },
  {
    verba: '9',
    descricao:
      'Exploração, pesquisa e prospecção de recursos geológicos integrados no domínio público do Estado - por cada contrato administrativo.',
    taxa: { tipo: 'fixo', kwanzas: 3000 },
  },
  {
    verba: '10',
    descricao:
      'Garantias das obrigações, qualquer que seja a sua natureza ou forma, designadamente o aval, a caução, a garantia bancária autónoma, a fiança, a hipoteca, o penhor e o seguro-caução, salvo quando materialmente acessórias de contratos especialmente tributados na present tabela, considerando-se como tal as que sejam constituídas até 90 dias após a celebração do contrato constitutivo da obrigação garantida ainda que em instrumentos ou títulos deferentes, ou no caso de penhor de bens futuros desde que o mesmo seja inscrito no contrato principal - sobre o respectivo valor, em função do prazo, considerando-se sempre como nova operação a prorrogação do prazo do contrato.',
    taxa: null,
  },
  {
    verba: '10.1',
    descricao: 'Garantias de prazo inferior a um ano.',
    taxa: { tipo: 'percentagem', valor: 0.3 },
  },
  {
    verba: '10.2',
    descricao: 'Garantias de prazo igual ou superior a um ano.',
    taxa: { tipo: 'percentagem', valor: 0.2 },
  },
  {
    verba: '10.3',
    descricao: 'Garantias sem prazo ou de prazo igual ou superior a cinco anos.',
    taxa: { tipo: 'percentagem', valor: 0.1 },
  },
  {
    verba: '11',
    descricao:
      'Cada aposta de jogos, designadamente as representadas por bilhetes, boletins, cartões, matrizes, rifas ou tômbolas.',
    taxa: { tipo: 'fixo', kwanzas: 100 },
  },
  {
    verba: '11.1',
    descricao:
      'Ingressos em salas de jogo de fortuna ou azar, ou documentos equivalentes, ainda que não seja devido o respectivo preço pelo cliente e mesmo que o pagamento do acesso seja dispensado pelas empresas concessionárias.',
    taxa: { tipo: 'fixo', kwanzas: 100 },
  },
  { verba: '12', descricao: 'Licenças', taxa: null },
  {
    verba: '12.1',
    descricao: 'Para instalação ou exploração de máquinas electrónicas de diversão',
    taxa: { tipo: 'fixo', kwanzas: 1300 },
  },
  {
    verba: '12.2',
    descricao: 'Para quaisquer outros jogos legais - por cada um.',
    taxa: { tipo: 'fixo', kwanzas: 1300 },
  },
  {
    verba: '12.3',
    descricao: 'Para funcionamento de estabelecimentos de restauração e bebidas:',
    taxa: null,
  },
  {
    verba: '12.3.1',
    descricao:
      'Clubes nocturnos e outros estabelecimentos com espaço reservado para dança, designadamente bares e discotecas:',
    taxa: null,
  },
  { verba: '12.3.1.1', descricao: 'Em Luanda', taxa: { tipo: 'fixo', kwanzas: 53000 } },
  {
    verba: '12.3.1.2',
    descricao: 'Restantes capitais de província e no Lobito',
    taxa: { tipo: 'fixo', kwanzas: 27000 },
  },
  { verba: '12.3.1.3', descricao: 'Outras localidades', taxa: { tipo: 'fixo', kwanzas: 14000 } },
  { verba: '12.3.2', descricao: 'Restaurantes:', taxa: null },
  { verba: '12.3.2.1', descricao: 'Em Luanda', taxa: { tipo: 'fixo', kwanzas: 6000 } },
  {
    verba: '12.3.2.2',
    descricao: 'Restantes capitais de província e no Lobito',
    taxa: { tipo: 'fixo', kwanzas: 3000 },
  },
  { verba: '12.3.2.3', descricao: 'Outras localidades', taxa: { tipo: 'fixo', kwanzas: 1500 } },
  { verba: '12.3.3', descricao: 'Outros estabelecimentos:', taxa: null },
  { verba: '12.3.3.1', descricao: 'Em Luanda', taxa: { tipo: 'fixo', kwanzas: 1500 } },
  {
    verba: '12.3.3.2',
    descricao: 'Restantes capitais de província e no Lobito',
    taxa: { tipo: 'fixo', kwanzas: 1000 },
  },
  { verba: '12.3.3.3', descricao: 'Outras localidades', taxa: { tipo: 'fixo', kwanzas: 500 } },
  { verba: '12.4', descricao: 'Para hotelaria e similares:', taxa: null },
  {
    verba: '12.4.1',
    descricao: '1º Categoria ou luxo (pelo menos 4 ou mais estrelas)',
    taxa: { tipo: 'fixo', kwanzas: 100000 },
  },
  {
    verba: '12.4.2',
    descricao: '2º Categoria (3 estrelas)',
    taxa: { tipo: 'fixo', kwanzas: 60000 },
  },
  { verba: '12.4.3', descricao: 'Restantes:', taxa: null },
  { verba: '12.4.3.1', descricao: 'Luanda', taxa: { tipo: 'fixo', kwanzas: 53000 } },
  {
    verba: '12.4.3.2',
    descricao: 'Restantes capitais de província e no Lobito',
    taxa: { tipo: 'fixo', kwanzas: 30000 },
  },
  { verba: '12.4.3.3', descricao: 'Outras localidades', taxa: { tipo: 'fixo', kwanzas: 15000 } },
  {
    verba: '12.5',
    descricao:
      'Para as instalações de máquinas automáticas de venda de bens ou serviços em locais de acesso público - por cada máquina',
    taxa: { tipo: 'fixo', kwanzas: 3000 },
  },
  {
    verba: '12.6',
    descricao:
      'Outras licenças não designadas especialmente nest tabela, concedidas pelo Estado, pelas Províncias, ou qualquer dos seus serviços, estabelecimentos, organismos ou institutos - por cada uma.',
    taxa: { tipo: 'fixo', kwanzas: 2000 },
  },
  {
    verba: '13',
    descricao: 'Marcas e patentes - sobre o registo unitário.',
    taxa: { tipo: 'fixo', kwanzas: 3000 },
  },
  { verba: '14', descricao: 'Notariado e actos notariais', taxa: null },
  {
    verba: '14.1',
    descricao:
      'Escrituras, excluindo as que tenham por objecto os actos referidos na verba 8 d tabela.',
    taxa: { tipo: 'fixo', kwanzas: 2000 },
  },
  {
    verba: '14.2',
    descricao: 'Habilitação de herdeiros e de legatários - por cada acto.',
    taxa: { tipo: 'fixo', kwanzas: 1000 },
  },
  {
    verba: '14.3',
    descricao: 'Testamento público ou cerrado',
    taxa: { tipo: 'fixo', kwanzas: 1000 },
  },
  {
    verba: '14.4',
    descricao:
      'Procurações e outros instrumentos de representação voluntária, incluindo os mandatos e substabelecimentos:',
    taxa: null,
  },
  {
    verba: '14.4.1',
    descricao:
      'Procurações e outros instrumentos relativos a atribuição de poderes de representação voluntária - por cada um',
    taxa: null,
  },
  {
    verba: '14.4.1.1',
    descricao: 'Com poderes para gerência comercial',
    taxa: { tipo: 'fixo', kwanzas: 1000 },
  },
  {
    verba: '14.4.1.2',
    descricao: 'Com quaisquer outros poderes',
    taxa: { tipo: 'fixo', kwanzas: 500 },
  },
  {
    verba: '14.4.1.3',
    descricao: 'Substabelecimento por cada um',
    taxa: { tipo: 'fixo', kwanzas: 500 },
  },
  {
    verba: '14.5',
    descricao:
      'Registo de documentos apresentados aos notários para ficarem arquivados - por cada registo',
    taxa: { tipo: 'fixo', kwanzas: 100 },
  },
  {
    verba: '14.6',
    descricao:
      'Outros instrumentos notariais avulsos, não especialmente previsto nest Tabela - por cada um',
    taxa: { tipo: 'fixo', kwanzas: 100 },
  },
  { verba: '15', descricao: 'Operações aduaneiras:', taxa: null },
  {
    verba: '15.1',
    descricao: 'Sobre o valor aduaneiro da importação',
    taxa: { tipo: 'percentagem', valor: 1 },
  },
  {
    verba: '15.2',
    descricao: 'Sobre o valor aduaneiro das exportações:',
    taxa: { tipo: 'percentagem', valor: 0.5 },
  },
  {
    verba: '15.2.2',
    descricao:
      'Exportações de marfins e seus pelos e desperdícios, Marfim, osso, carapaça de tartaruga, Chipre, coral, madrepérol e outras matérias animais para entalhar, trabalhados e suas obras (incluindo as obras obtidas por moldagem); De peles com pêlo em bruto; peles de vision, inteiras mesmo sem cabeça, cauda ou patas; Peles de cordeiro denominadas astraçã, Breitsclnvanz, caracul, persianer ou semelhantes, de cordeiros da Índia, da China, da Mongólia ou do Tibete, de raposas e de outros animais, inteiras mesmo sem cabeça, cauda ou patas; Peles com pelo curtidas ou, acabadas (incluindo as cabeças, caudas, patas e outras partes, desperdícios e aparas), montadas ou não, sem adição de outras matérias; Vestuário e seus acessórios e outros artefactos de peles com pelo; Peles com pelos artificiais e suas obras;',
    taxa: { tipo: 'percentagem', valor: 0.5 },
  },
  { verba: '16', descricao: 'Operações de financiamento:', taxa: null },
  {
    verba: '16.1',
    descricao:
      'Pela utilização de créditos, sob a forma de fundos, mercadorias e outros valores em virtude da concessão de crédito a qualquer título, incluindo o crédito documentário, a cessão de créditos, factoring e as operações de tesouraria quando envolvam qualquer tipo de financiamento, salvo, em qualquer circunstância, as emissões de títulos de dívida de organismos admitidos a negociação no mercado regulamentado, considerando-se em caso de prorrogação do prazo do contrato, que o imposto é recalculado em função da duração total do contrato e deduzido do montante anteriormente liquidado - sobre o respectivo valor, em função do prazo:',
    taxa: null,
  },
  {
    verba: '16.1.1',
    descricao: 'Crédito de prazo igual ou inferior a um ano.',
    taxa: { tipo: 'percentagem', valor: 0.5 },
  },
  {
    verba: '16.1.2',
    descricao: 'Crédito de prazo superior a um ano.',
    taxa: { tipo: 'percentagem', valor: 0.4 },
  },
  {
    verba: '16.1.3',
    descricao: 'Crédito de prazo igual ou superior a cinco anos.',
    taxa: { tipo: 'percentagem', valor: 0.3 },
  },
  {
    verba: '16.1.4',
    descricao:
      'Crédito utilizado sob a forma de conta corrente, descoberto bancário ou qualquer outra forma em que o prazo de utilização não seja determinado ou determinável, sobre a média mensal obtida através da soma dos saldos em dívida apurados diariamente, durante o mês dividido por 30.',
    taxa: { tipo: 'percentagem', valor: 0.1 },
  },
  {
    verba: '16.1.5',
    descricao: 'Crédito habitação, sobre o valor.',
    taxa: { tipo: 'percentagem', valor: 0.1 },
  },
  {
    verba: '16.2',
    descricao:
      'Operações realizadas por ou com intermediação de instituições de crédito, sociedades financeiras ou outras entidades a elas legalmente equiparadas e quaisquer outras instituições financeiras - sobre o valor cobrado:',
    taxa: null,
  },
  {
    verba: '16.2.1',
    descricao:
      'Juros por, designadamente, desconto de letras e por empréstimos, por contas de créditos e por créditos sem liquidação.',
    taxa: { tipo: 'percentagem', valor: 0.2 },
  },
  {
    verba: '16.2.2',
    descricao:
      'Prémios e juros por letras tomadas, de letras a receber por conta alheia, saque emitidos sobre ou de qualquer transferência',
    taxa: { tipo: 'percentagem', valor: 0.5 },
  },
  {
    verba: '16.2.3',
    descricao: 'Comissões por garantias prestadas.',
    taxa: { tipo: 'percentagem', valor: 0.5 },
  },
  {
    verba: '16.2.4',
    descricao:
      'Outras comissões e contraprestações por serviços financeiros, incluindo comissões pela angariação de créditos e garantias intermediadas por entidades não financeiras.',
    taxa: { tipo: 'percentagem', valor: 0.7 },
  },
  { verba: '16.3', descricao: 'Outras operações:', taxa: null },
  {
    verba: '16.3.1',
    descricao:
      'Saque sobre o estrangeiro, guias emitidas, ouro e fundos públicos ou títulos negociáveis vendidos, sobre o respectivo valor.',
    taxa: { tipo: 'percentagem', valor: 1 },
  },
  {
    verba: '16.3.2',
    descricao:
      'Títulos de divida pública, emitidos por governos estrangeiros, quando sejam postos a venda no País - sobre o valor nominal.',
    taxa: { tipo: 'percentagem', valor: 0.5 },
  },
  {
    verba: '16.3.3',
    descricao:
      'Câmbio de notas em moedas estrangeiras, conversão de moeda nacional em moeda estrangeira a favor de pessoas singulares.',
    taxa: { tipo: 'percentagem', valor: 0.1 },
  },
  { verba: '17', descricao: 'Operações de locação financeira', taxa: null },
  {
    verba: '17.1',
    descricao:
      'Operações de locação financeira de bens imóveis, sobre o montante da contraprestação:',
    taxa: { tipo: 'percentagem', valor: 0.3 },
  },
  {
    verba: '17.2',
    descricao:
      'Operações de locação financeira e operacional de bens móveis corpóreos, integrando a manutenção e a assistência técnica, sobre o montante da contraprestação',
    taxa: { tipo: 'percentagem', valor: 0.4 },
  },
  {
    verba: '18',
    descricao:
      'Precatórios ou mandados para levantamento e entrega de dinheiro ou valores existentes: Sobre a importância a levantar ou a entregar',
    taxa: { tipo: 'percentagem', valor: 0.1 },
  },
  { verba: '19', descricao: 'Publicidade:', taxa: null },
  {
    verba: '19.1',
    descricao:
      'Cartazes ou anúncios afixados ou expostos em suportes fixos ou móveis na via pública ou destinados a serem vistos na via pública que façam propaganda de produtos, serviços ou de qualquer indústria, comerciais ou divertimentos com exclusão dos identificativos do próprio estabelecimento comercial onde se encontrem afixados - por cada metro quadrado ou fracção e em cada ano civil',
    taxa: { tipo: 'fixo', kwanzas: 1000 },
  },
  {
    verba: '19.2',
    descricao:
      'Publicidade feita em revista, jornais, catálogos, programas radiofónicos ou televisivos, reclamos, etiquetas e outros impressos que se destinem à distribuição pública (por cada edição de 1000 exemplares) ou fracção',
    taxa: { tipo: 'fixo', kwanzas: 25000 },
  },
  {
    verba: '20',
    descricao: 'Registos e averbamentos em conservatórias de bens móveis',
    taxa: null,
  },
  { verba: '20.1', descricao: 'Aeronaves', taxa: { tipo: 'fixo', kwanzas: 45000 } },
  { verba: '20.2', descricao: 'Barcos', taxa: { tipo: 'fixo', kwanzas: 23000 } },
  { verba: '20.3', descricao: 'Motas de água', taxa: { tipo: 'fixo', kwanzas: 18000 } },
  {
    verba: '20.4',
    descricao:
      'Motociclos, veículos ligeiros e mustos de passageiros e veículos pesados, excepto ambulâncias e carros funerários:',
    taxa: { tipo: 'fixo', kwanzas: 5000 },
  },
  { verba: '20.4.1', descricao: 'Novos e até 3 anos', taxa: { tipo: 'fixo', kwanzas: 7000 } },
  {
    verba: '20.4.2',
    descricao: 'Usados com mais de 3 anos',
    taxa: { tipo: 'percentagem', valor: 0.5 },
  },
  { verba: '21', descricao: 'Reporte - sobre o valor contrato', taxa: null },
  {
    verba: '22',
    descricao:
      'Seguros: Apólice de seguros, sobre a soma dos prémios do seguro, do custo da apólice e de quaisquer outras importâncias que constituam receita das empresas seguradoras, cobradas juntamente com esse prémio ou em documento separado:',
    taxa: null,
  },
  {
    verba: '22.1.1',
    descricao: 'Seguro do ramo caução',
    taxa: { tipo: 'percentagem', valor: 0.3 },
  },
  {
    verba: '22.1.2',
    descricao:
      'Seguro do ramo marítimo e fluvial que inclui transporte, embarcações e responsabilidade civil.',
    taxa: { tipo: 'percentagem', valor: 0.3 },
  },
  {
    verba: '22.1.3',
    descricao:
      'Seguro do ramo aéreo que inclui aeronave, responsabilidade civil mercadorias e pessoas transportadas',
    taxa: { tipo: 'percentagem', valor: 0.2 },
  },
  {
    verba: '22.1.4',
    descricao:
      'Seguro do ramo mercadorias transportadas, não previstas nos ramos marítimos, fluviais e aéreos',
    taxa: { tipo: 'percentagem', valor: 0.1 },
  },
  {
    verba: '22.1.5',
    descricao: 'Seguros de quaisquer outros ramos',
    taxa: { tipo: 'percentagem', valor: 0.3 },
  },
  {
    verba: '22.2',
    descricao: 'Comissões cobradas pela actividade de mediação, sobre o respectivo valor',
    taxa: { tipo: 'percentagem', valor: 0.4 },
  },
  { verba: '23', descricao: 'Títulos de crédito e recibos de quitação:', taxa: null },
  {
    verba: '23.1',
    descricao: 'Letras e livranças - sobre o respectivo valor, com o mínimo de Kz: 100,00',
    taxa: { tipo: 'percentagem', valor: 0.1 },
  },
  {
    verba: '23.2',
    descricao:
      'Ordens e escritos de qualquer natureza, com exclusão dos cheques, nos quais se determine pagamento ou entrega de dinheiro com cláusulas à ordem ou a disposição, ainda que sob a forma de correspondência - sobre o respectivo valor, com o mínimo de Kz: 100,00.',
    taxa: { tipo: 'percentagem', valor: 0.1 },
  },
  {
    verba: '23.3',
    descricao:
      'Recibo de quitação pelo efectivo recebimento de créditos resultantes do exercício da actividade comercial ou industrial, em dinheiro ou em espécie, com excepção dos resultantes exclusivamente do arrendamento habitacional feito por pessoas singulares',
    taxa: { tipo: 'percentagem', valor: 1 },
  },
  {
    verba: '23.4',
    descricao: 'Abertura de crédito, por escrito particular ou instrumento público',
    taxa: { tipo: 'percentagem', valor: 0.1 },
  },
  {
    verba: '24',
    descricao: 'Transferências onerosas de actividades ou de exploração de serviços:',
    taxa: null,
  },
  {
    verba: '24.1',
    descricao:
      'Trespasse ou cessão para exploração de estabelecimento comercial, industrial ou agrícola - sobre o seu valor',
    taxa: { tipo: 'percentagem', valor: 0.2 },
  },
  {
    verba: '24.2',
    descricao:
      'Subcomissões e trespasses de concessões feitos pelo Estado e pelas províncias para exploração de empresas ou de serviços de qualquer natureza tenha ou não principiado a exploração - sobre seu valor',
    taxa: { tipo: 'percentagem', valor: 0.2 },
  },
]

const POR_VERBA = new Map(VERBAS_DE_SELO.map((v) => [v.verba, v]))

/**
 * A verba, ou `undefined` se não constar da tabela.
 *
 * Como no IEC: ausente não é isento, é desconhecido.
 */
export function verbaDeSelo(verba: string): VerbaDeSelo | undefined {
  return POR_VERBA.get(verba.trim())
}

/** As verbas aplicáveis — sem as linhas de agrupamento. */
export const VERBAS_APLICAVEIS: readonly VerbaDeSelo[] = VERBAS_DE_SELO.filter(
  (v) => v.taxa !== null
)
