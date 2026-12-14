/**
 * Tabela de Taxas do Imposto Especial de Consumo.
 *
 * ── De onde vem, e porque é que é gerada ─────────────────────────────────────
 *
 * Transcrita do anexo "Tabela de Taxas do Imposto Especial de Consumo" da
 * documentação da AGT (Portal do Parceiro, v2, `anexos.html`), por extracção
 * automática do próprio HTML. São 117 classificações pautais com a taxa
 * respectiva: copiá-las à mão seria convidar um dígito trocado, e um dígito
 * trocado aqui é um imposto errado numa factura.
 *
 * ── O que esta tabela NÃO decide ─────────────────────────────────────────────
 *
 * Não decide se um produto está sujeito a IEC. Isso é uma classificação do
 * produto — a sua posição pautal — que tem de ser declarada por quem o cadastra.
 * Esta tabela responde apenas a «qual é a taxa desta posição pautal».
 *
 * A unidade de medida vem junto porque o IEC de vários produtos é apurado por
 * litro ou por quilograma, e não sobre o valor: sem ela, a taxa sozinha não
 * chega para calcular nada.
 */

export interface TaxaIec {
  /** Classificação pautal, no formato `NNNN.NN.NN`. */
  readonly pauta: string
  readonly designacao: string
  /** A unidade sobre que o imposto é apurado, tal como publicada. */
  readonly unidade: string
  /** Taxa em percentagem. `0` é uma taxa de zero, não "sem taxa". */
  readonly percentagem: number
}

export const TAXAS_IEC: readonly TaxaIec[] = [
  {
    pauta: '2202.10.00',
    designacao:
      'Águas, incluídas as águas minerais e as águas gaseificadas, adicionadas de açúcar ou de outros edulcorantes ou aromatizadas',
    unidade: 'LITRO (Lt)',
    percentagem: 3,
  },
  { pauta: '2202.91.00', designacao: 'Cerveja sem álcool', unidade: 'LITRO (Lt)', percentagem: 4 },
  { pauta: '2202.99.00', designacao: 'Outras', unidade: 'LITRO (Lt)', percentagem: 4 },
  { pauta: '2203.00.00', designacao: 'Cerveja de malte', unidade: 'LITRO (Lt)', percentagem: 4 },
  { pauta: '2204.10.10', designacao: 'Champanhe', unidade: 'LITRO (Lt)', percentagem: 8 },
  { pauta: '2204.10.90', designacao: 'Outros', unidade: 'LITRO (Lt)', percentagem: 8 },
  {
    pauta: '2204.21.00',
    designacao: 'Em recipientes de capacidade não superior a 2L',
    unidade: 'LITRO (Lt)',
    percentagem: 8,
  },
  {
    pauta: '2204.22.00',
    designacao: 'Em recipientes de capacidade superior a 2 l, mas não superior a 10 l',
    unidade: 'LITRO (Lt)',
    percentagem: 8,
  },
  { pauta: '2204.29.00', designacao: 'Outros', unidade: 'LITRO (Lt)', percentagem: 8 },
  {
    pauta: '2205.10.00',
    designacao: 'Em recipientes de capacidade não superior a 2L',
    unidade: 'LITRO (Lt)',
    percentagem: 8,
  },
  { pauta: '2205.90.00', designacao: 'Outros', unidade: 'LITRO (Lt)', percentagem: 8 },
  {
    pauta: '2206.00.00',
    designacao:
      'Outras bebidas fermentadas (por exemplo, sidra, perada, hidromel); mistura de bebidas fermentadas e misturas de bebidas fermentadas com bebidas não alcoólicas, não especificadas nem compreendidas noutras posições.',
    unidade: 'LITRO (Lt)',
    percentagem: 8,
  },
  {
    pauta: '2207.10.00',
    designacao:
      'Álcool etílico não desnaturado, com um teor alcoólico, em volume, igual ou superior a 80% vol.',
    unidade: 'LITRO (Lt)',
    percentagem: 15,
  },
  { pauta: '2207.20.10', designacao: 'Álcool etílico', unidade: 'LITRO (Lt)', percentagem: 15 },
  { pauta: '2207.20.19', designacao: 'Outros', unidade: 'LITRO (Lt)', percentagem: 15 },
  {
    pauta: '2208.20.00',
    designacao: 'Aguardentes de vinho ou de bagaço de uvas',
    unidade: 'LITRO (Lt)',
    percentagem: 8,
  },
  { pauta: '2208.30.00', designacao: 'Uísques', unidade: 'LITRO (Lt)', percentagem: 8 },
  {
    pauta: '2208.40.00',
    designacao:
      'Rum e outras aguardentes provenientes da destilação, após fermentação, de produtos da cana-de-açúcar',
    unidade: 'LITRO (Lt)',
    percentagem: 8,
  },
  { pauta: '2208.50.00', designacao: 'Gin e genebra', unidade: 'LITRO (Lt)', percentagem: 8 },
  { pauta: '2208.60.00', designacao: 'Vodca', unidade: 'LITRO (Lt)', percentagem: 8 },
  { pauta: '2208.70.00', designacao: 'Licores', unidade: 'LITRO (Lt)', percentagem: 8 },
  { pauta: '2208.90.00', designacao: 'Outros', unidade: 'LITRO (Lt)', percentagem: 8 },
  {
    pauta: '2401.10.00',
    designacao: 'Tabaco não destalado',
    unidade: 'KILOGRAMA (Kg)',
    percentagem: 25,
  },
  {
    pauta: '2401.20.00',
    designacao: 'Tabaco total ou parcialmente destalado',
    unidade: 'KILOGRAMA (Kg)',
    percentagem: 25,
  },
  {
    pauta: '2401.30.00',
    designacao: 'Desperdícios de tabaco',
    unidade: 'KILOGRAMA (Kg)',
    percentagem: 25,
  },
  {
    pauta: '2402.10.00',
    designacao: 'Charutos e cigarrilhas, que contenham tabaco',
    unidade: 'KILOGRAMA (Kg)',
    percentagem: 25,
  },
  {
    pauta: '2402.20.00',
    designacao: 'Cigarros que contenham tabaco',
    unidade: 'KILOGRAMA (Kg)',
    percentagem: 25,
  },
  { pauta: '2402.90.00', designacao: 'Outros', unidade: 'KILOGRAMA (Kg)', percentagem: 25 },
  {
    pauta: '2403.11.00',
    designacao:
      'Tabaco para cachimbo de água (narguilé) mencionado na Nota 1 de subposição do presente Capítulo',
    unidade: 'KILOGRAMA (Kg)',
    percentagem: 25,
  },
  { pauta: '2403.19.00', designacao: 'Outros', unidade: 'KILOGRAMA (Kg)', percentagem: 25 },
  {
    pauta: '2403.91.00',
    designacao: 'Tabaco "homogeneizado" ou "reconstituído"',
    unidade: 'KILOGRAMA (Kg)',
    percentagem: 25,
  },
  { pauta: '2403.99.00', designacao: 'Outros', unidade: 'KILOGRAMA (Kg)', percentagem: 25 },
  {
    pauta: '3604.10.00',
    designacao: 'Fogo de Artificio',
    unidade: 'KILOGRAMA (Kg)',
    percentagem: 19,
  },
  {
    pauta: '3923.21.10',
    designacao:
      'Sacos de quaisquer dimensões destinados exclusivamente para embalar produtos, excepto os de transporte.',
    unidade: 'KILOGRAMA (Kg)',
    percentagem: 2,
  },
  { pauta: '3923.21.90', designacao: 'Outros', unidade: 'KILOGRAMA (Kg)', percentagem: 19 },
  {
    pauta: '3923.29.10',
    designacao:
      'Sacos de quaisquer dimensões destinados exclusivamente para embalar produtos, excepto os de transporte.',
    unidade: 'KILOGRAMA (Kg)',
    percentagem: 2,
  },
  { pauta: '3923.29.90', designacao: 'Outros', unidade: 'KILOGRAMA (Kg)', percentagem: 19 },
  {
    pauta: '3926.90.90',
    designacao: 'Outras (palhinhas de plástico).',
    unidade: 'KILOGRAMA (Kg)',
    percentagem: 19,
  },
  {
    pauta: '4012.11.00',
    designacao:
      'Do tipo utilizado em automóveis de passageiros (incluindo os veículos de uso misto (stations wagons) e os automóveis de corrida)',
    unidade: 'UNIDADE/QUANTIDADE (U ou Qtd)',
    percentagem: 19,
  },
  {
    pauta: '4012.12.00',
    designacao: 'Do tipo utilizado em autocarros ou camiões',
    unidade: 'UNIDADE/QUANTIDADE (U ou Qtd)',
    percentagem: 19,
  },
  {
    pauta: '4012.13.00',
    designacao: 'Do tipo utilizado em veículos aéreos',
    unidade: 'UNIDADE/QUANTIDADE (U ou Qtd)',
    percentagem: 19,
  },
  {
    pauta: '4012.19.00',
    designacao: 'Outros',
    unidade: 'UNIDADE/QUANTIDADE (U ou Qtd)',
    percentagem: 19,
  },
  {
    pauta: '4012.20.00',
    designacao: 'Pneumáticos usados',
    unidade: 'UNIDADE/QUANTIDADE (U ou Qtd)',
    percentagem: 19,
  },
  { pauta: '4012.90.00', designacao: 'Outros', unidade: 'KILOGRAMA (Kg)', percentagem: 19 },
  {
    pauta: '7113.11.00',
    designacao: 'De prata, mesmo revestida, folheada ou chapeada, de outros metais preciosos',
    unidade: 'KILOGRAMA (Kg)',
    percentagem: 15,
  },
  {
    pauta: '7113.19.00',
    designacao:
      'De outros metais preciosos, mesmo revestidos, folheados ou chapeados, de metais preciosos',
    unidade: 'KILOGRAMA (Kg)',
    percentagem: 15,
  },
  {
    pauta: '7113.20.00',
    designacao: 'De metais comuns, folheados ou chapeados de metais preciosos',
    unidade: 'KILOGRAMA (Kg)',
    percentagem: 15,
  },
  {
    pauta: '7114.11.00',
    designacao: 'De prata, mesmo revestida, folheada ou chapeada de outros metais preciosos',
    unidade: 'KILOGRAMA (Kg)',
    percentagem: 15,
  },
  {
    pauta: '7114.19.00',
    designacao:
      'De outros metais preciosos, mesmo revestidos, folheados ou chapeados, de metais preciosos',
    unidade: 'KILOGRAMA (Kg)',
    percentagem: 15,
  },
  {
    pauta: '7114.20.00',
    designacao: 'De metais comuns, folheados ou chapeados de metais preciosos',
    unidade: 'KILOGRAMA (Kg)',
    percentagem: 15,
  },
  {
    pauta: '8703.24.49',
    designacao: 'Outros - Novos',
    unidade: 'UNIDADE/QUANTIDADE (U ou Qtd)',
    percentagem: 5,
  },
  {
    pauta: '8703.24.59',
    designacao: 'Outros - Usados',
    unidade: 'UNIDADE/QUANTIDADE (U ou Qtd)',
    percentagem: 5,
  },
  {
    pauta: '8703.33.59',
    designacao: 'Outros Novos',
    unidade: 'UNIDADE/QUANTIDADE (U ou Qtd)',
    percentagem: 5,
  },
  {
    pauta: '8703.33.69',
    designacao: 'Outros Usados',
    unidade: 'UNIDADE/QUANTIDADE (U ou Qtd)',
    percentagem: 5,
  },
  {
    pauta: '8704.21.10',
    designacao: 'Do tipo Pickup e Furgão, de cilindrada não superior a 5000 cm3 - Novos',
    unidade: 'UNIDADE/QUANTIDADE (U ou Qtd)',
    percentagem: 5,
  },
  {
    pauta: '8704.21.11',
    designacao: 'Do tipo Pickup e Furgão, de cilindrada superior a 5000 cm3 - Novos',
    unidade: 'UNIDADE/QUANTIDADE (U ou Qtd)',
    percentagem: 5,
  },
  {
    pauta: '8704.21.15',
    designacao: 'Do tipo Pickup e Furgão, de cilindrada não superior a 5000 cm3 - Usados',
    unidade: 'UNIDADE/QUANTIDADE (U ou Qtd)',
    percentagem: 5,
  },
  {
    pauta: '8704.21.16',
    designacao: 'Do tipo Pickup e Furgão, de cilindrada superior a 5000 cm3 - Usados',
    unidade: 'UNIDADE/QUANTIDADE (U ou Qtd)',
    percentagem: 5,
  },
  {
    pauta: '8801.00.00',
    designacao:
      'Balões e dirigíveis; planadores, asas voadoras e outros veículos aéreos, não concebidos para propulsão a motor',
    unidade: 'KILOGRAMA (Kg)',
    percentagem: 20,
  },
  {
    pauta: '8802.11.00',
    designacao: 'De peso não superior a 2.000 kg, sem carga (vazios)',
    unidade: 'UNIDADE (U)',
    percentagem: 20,
  },
  {
    pauta: '8802.20.00',
    designacao:
      'Aviões e outros veículos aéreos, de peso não superior a 2.000 kg, sem carga (vazios)',
    unidade: 'UNIDADE (U)',
    percentagem: 20,
  },
  {
    pauta: '8903.91.00',
    designacao: 'Barcos à vela, mesmo com motor auxiliar',
    unidade: 'UNIDADE/QUANTIDADE (U ou Qtd)',
    percentagem: 20,
  },
  {
    pauta: '8903.92.00',
    designacao: 'Barcos a motor, excepto com motor fora-de-borda',
    unidade: 'UNIDADE/QUANTIDADE (U ou Qtd)',
    percentagem: 20,
  },
  {
    pauta: '8903.99.90',
    designacao: 'Outros',
    unidade: 'UNIDADE/QUANTIDADE (U ou Qtd)',
    percentagem: 20,
  },
  {
    pauta: '9303.20.00',
    designacao:
      'Outras espingardas e carabinas de caça ou de tiro ao alvo, com pelo menos um cano liso',
    unidade: 'UNIDADE/QUANTIDADE (U ou Qtd)',
    percentagem: 50,
  },
  {
    pauta: '9303.30.00',
    designacao: 'Outras espingardas e carabinas de caça ou de tiro ao alvo',
    unidade: 'UNIDADE/QUANTIDADE (U ou Qtd)',
    percentagem: 50,
  },
  {
    pauta: '9701.10.00',
    designacao: 'Quadros, pinturas e desenhos',
    unidade: 'UNIDADE (U)',
    percentagem: 5,
  },
  { pauta: '9701.90.00', designacao: 'Outros', unidade: 'KILOGRAMA (Kg)', percentagem: 5 },
  {
    pauta: '9702.00.00',
    designacao: 'Gravuras, estampas e litografias, originais',
    unidade: 'UNIDADE (U)',
    percentagem: 5,
  },
  {
    pauta: '9703.00.00',
    designacao: 'Produções originais de arte estatuaria ou de escultura, de quaisquer matérias',
    unidade: 'UNIDADE (U)',
    percentagem: 5,
  },
  {
    pauta: '9704.00.00',
    designacao:
      'Selos postais, selos fiscais, marcas postais, envelope de primeiro dia (First Day Covers), inteiros postais e semelhantes, obliterados ou não obliterados, excepto os artigos da posição 49.07',
    unidade: 'KILOGRAMA (Kg)',
    percentagem: 5,
  },
  {
    pauta: '9705.00.00',
    designacao:
      'Colecções e espécimes para colecções, de zoologia, botânica, mineralogia, anatomia, ou apresentando interesse histórico, arqueológico, paleontológico, etnográfico ou numismático',
    unidade: 'KILOGRAMA (Kg)',
    percentagem: 5,
  },
  {
    pauta: '9706.00.00',
    designacao: 'Antiguidades com mais de 100 anos',
    unidade: 'KILOGRAMA (Kg)',
    percentagem: 5,
  },
  {
    pauta: '2701.11.00',
    designacao: 'Antracite',
    unidade: 'TONELADAS MÉTRICAS ™ KILOGRAMAS (Kg) METROS CÚBICOS (m3) LITROS (Lt ou Lts)',
    percentagem: 2,
  },
  {
    pauta: '2701.12.00',
    designacao: 'Hulha betuminosa',
    unidade: 'TONELADAS MÉTRICAS ™ KILOGRAMAS (Kg) METROS CÚBICOS (m3) LITROS (Lt ou Lts)',
    percentagem: 2,
  },
  {
    pauta: '2701.19.00',
    designacao: 'Outras hulhas',
    unidade: 'TONELADAS MÉTRICAS ™ KILOGRAMAS (Kg) METROS CÚBICOS (m3) LITROS (Lt ou Lts)',
    percentagem: 2,
  },
  {
    pauta: '2701.20.00',
    designacao:
      'Briquetes, bolas em aglomerados e combustíveis sólidos semelhantes, obtidos a partir da hulha',
    unidade: 'TONELADAS MÉTRICAS ™ KILOGRAMAS (Kg) METROS CÚBICOS (m3) LITROS (Lt ou Lts)',
    percentagem: 2,
  },
  {
    pauta: '2702.10.00',
    designacao: 'Linhites, mesmo em pó, mas não aglomeradas',
    unidade: 'TONELADAS MÉTRICAS ™ KILOGRAMAS (Kg) METROS CÚBICOS (m3) LITROS (Lt ou Lts)',
    percentagem: 2,
  },
  {
    pauta: '2702.20.00',
    designacao: 'Linhites aglomeradas',
    unidade: 'TONELADAS MÉTRICAS ™ KILOGRAMAS (Kg) METROS CÚBICOS (m3) LITROS (Lt ou Lts)',
    percentagem: 2,
  },
  {
    pauta: '2704.00.00',
    designacao:
      'Coques e semicoques, de hulha, de linhite ou de turfa, mesmo aglomerados; carvão de retorta',
    unidade: 'TONELADAS MÉTRICAS ™ KILOGRAMAS (Kg) METROS CÚBICOS (m3) LITROS (Lt ou Lts)',
    percentagem: 2,
  },
  {
    pauta: '2705.00.00',
    designacao:
      'Gás de hulha, gás de água, gás pobre (gás de ar) e gases semelhantes, excepto gases de petróleo e outros hidrocarbonetos gasosos',
    unidade: 'TONELADAS MÉTRICAS ™ KILOGRAMAS (Kg) METROS CÚBICOS (m3) LITROS (Lt ou Lts)',
    percentagem: 2,
  },
  {
    pauta: '2706.00.00',
    designacao:
      'Alcatrões de hulha, de linhite ou de turfa e outros alcatrões minerais, mesmo desidratados ou parcialmente destilados, incluindo os alcatrões reconstituídos.',
    unidade: 'TONELADAS MÉTRICAS ™ KILOGRAMAS (Kg) METROS CÚBICOS (m3) LITROS (Lt ou Lts)',
    percentagem: 2,
  },
  {
    pauta: '2707.10.00',
    designacao: 'Benzol (benzeno)',
    unidade: 'TONELADAS MÉTRICAS ™ KILOGRAMAS (Kg) METROS CÚBICOS (m3) LITROS (Lt ou Lts)',
    percentagem: 2,
  },
  {
    pauta: '2707.20.00',
    designacao: 'Toluol (tolueno)',
    unidade: 'TONELADAS MÉTRICAS ™ KILOGRAMAS (Kg) METROS CÚBICOS (m3) LITROS (Lt ou Lts)',
    percentagem: 2,
  },
  {
    pauta: '2707.30.00',
    designacao: 'Xilol (xilenos)',
    unidade: 'TONELADAS MÉTRICAS ™ KILOGRAMAS (Kg) METROS CÚBICOS (m3) LITROS (Lt ou Lts)',
    percentagem: 2,
  },
  {
    pauta: '2707.40.00',
    designacao: 'Naftaleno',
    unidade: 'TONELADAS MÉTRICAS ™ KILOGRAMAS (Kg) METROS CÚBICOS (m3) LITROS (Lt ou Lts)',
    percentagem: 2,
  },
  {
    pauta: '2707.50.00',
    designacao:
      'Outras misturas de hidrocarbonetos aromáticos que destilem (incluindo as perdas) uma fração igual ou superior a 65 %, em volume, a 250ºC, segundo o método ISO 3405 (equivalente ao método ASTM D 86)',
    unidade: 'TONELADAS MÉTRICAS ™ KILOGRAMAS (Kg) METROS CÚBICOS (m3) LITROS (Lt ou Lts)',
    percentagem: 2,
  },
  {
    pauta: '2707.91.00',
    designacao: 'Óleos de creosoto',
    unidade: 'TONELADAS MÉTRICAS ™ KILOGRAMAS (Kg) METROS CÚBICOS (m3) LITROS (Lt ou Lts)',
    percentagem: 2,
  },
  {
    pauta: '2707.99.00',
    designacao: 'Outros',
    unidade: 'TONELADAS MÉTRICAS ™ KILOGRAMAS (Kg) METROS CÚBICOS (m3) LITROS (Lt ou Lts)',
    percentagem: 2,
  },
  {
    pauta: '2708.10.00',
    designacao: 'Breu',
    unidade: 'TONELADAS MÉTRICAS ™ KILOGRAMAS (Kg) METROS CÚBICOS (m3) LITROS (Lt ou Lts)',
    percentagem: 2,
  },
  {
    pauta: '2708.20.00',
    designacao: 'Coque de breu',
    unidade: 'TONELADAS MÉTRICAS ™ KILOGRAMAS (Kg) METROS CÚBICOS (m3) LITROS (Lt ou Lts)',
    percentagem: 2,
  },
  {
    pauta: '2710.12.11',
    designacao: 'Gasolina para aviões',
    unidade: 'TONELADAS MÉTRICAS ™ KILOGRAMAS (Kg) METROS CÚBICOS (m3) LITROS (Lt ou Lts)',
    percentagem: 2,
  },
  {
    pauta: '2710.12.12',
    designacao: 'Outras Gasolinas',
    unidade: 'TONELADAS MÉTRICAS ™ KILOGRAMAS (Kg) METROS CÚBICOS (m3) LITROS (Lt ou Lts)',
    percentagem: 5,
  },
  {
    pauta: '2710.12.13',
    designacao: 'Querosene',
    unidade: 'TONELADAS MÉTRICAS ™ KILOGRAMAS (Kg) METROS CÚBICOS (m3) LITROS (Lt ou Lts)',
    percentagem: 0,
  },
  {
    pauta: '2710.12.14',
    designacao: 'Gasóleo',
    unidade: 'TONELADAS MÉTRICAS ™ KILOGRAMAS (Kg) METROS CÚBICOS (m3) LITROS (Lt ou Lts)',
    percentagem: 5,
  },
  {
    pauta: '2710.12.15',
    designacao: 'Outros',
    unidade: 'TONELADAS MÉTRICAS ™ KILOGRAMAS (Kg) METROS CÚBICOS (m3) LITROS (Lt ou Lts)',
    percentagem: 2,
  },
  {
    pauta: '2710.19.21',
    designacao: 'Óleo base',
    unidade: 'TONELADAS MÉTRICAS ™ KILOGRAMAS (Kg) METROS CÚBICOS (m3) LITROS (Lt ou Lts)',
    percentagem: 2,
  },
  {
    pauta: '2710.19.23',
    designacao: 'Óleos lubrificantes',
    unidade: 'TONELADAS MÉTRICAS ™ KILOGRAMAS (Kg) METROS CÚBICOS (m3) LITROS (Lt ou Lts)',
    percentagem: 2,
  },
  {
    pauta: '2710.19.29',
    designacao: 'Outros',
    unidade: 'TONELADAS MÉTRICAS ™ KILOGRAMAS (Kg) METROS CÚBICOS (m3) LITROS (Lt ou Lts)',
    percentagem: 2,
  },
  {
    pauta: '2710.20.00',
    designacao:
      'Óleos de petróleo ou de minerais betuminosos (excepto óleos brutos) e preparações não especificadas nem compreendidas noutras posições, que contenham, como constituintes básicos, 70 % ou mais, em peso, de óleos de petróleo ou de minerais betuminosos; que contenham 1 biodiesel, excepto os resíduos de óleos',
    unidade: 'TONELADAS MÉTRICAS ™ KILOGRAMAS (Kg) METROS CÚBICOS (m3) LITROS (Lt ou Lts)',
    percentagem: 2,
  },
  {
    pauta: '2710.91.00',
    designacao:
      'Que contenham difenilos policlorados (PCB), terfenilos policlorados (PCT) ou difenilos polibromados (PBB)',
    unidade: 'TONELADAS MÉTRICAS ™ KILOGRAMAS (Kg) METROS CÚBICOS (m3) LITROS (Lt ou Lts)',
    percentagem: 2,
  },
  {
    pauta: '2710.99.00',
    designacao: 'Outros',
    unidade: 'TONELADAS MÉTRICAS ™ KILOGRAMAS (Kg) METROS CÚBICOS (m3) LITROS (Lt ou Lts)',
    percentagem: 2,
  },
  {
    pauta: '2711.12.00',
    designacao: 'Propano',
    unidade: 'TONELADAS MÉTRICAS ™ KILOGRAMAS (Kg) METROS CÚBICOS (m3) LITROS (Lt ou Lts)',
    percentagem: 2,
  },
  {
    pauta: '2711.13.00',
    designacao: 'Butano',
    unidade: 'TONELADAS MÉTRICAS ™ KILOGRAMAS (Kg) METROS CÚBICOS (m3) LITROS (Lt ou Lts)',
    percentagem: 0,
  },
  {
    pauta: '2711.14.00',
    designacao: 'Etileno, propileno, butileno e butadieno',
    unidade: 'TONELADAS MÉTRICAS ™ KILOGRAMAS (Kg) METROS CÚBICOS (m3) LITROS (Lt ou Lts)',
    percentagem: 2,
  },
  {
    pauta: '2711.19.00',
    designacao: 'Outros',
    unidade: 'TONELADAS MÉTRICAS ™ KILOGRAMAS (Kg) METROS CÚBICOS (m3) LITROS (Lt ou Lts)',
    percentagem: 2,
  },
  {
    pauta: '2712.10.00',
    designacao: 'Vaselina',
    unidade: 'TONELADAS MÉTRICAS ™ KILOGRAMAS (Kg) METROS CÚBICOS (m3) LITROS (Lt ou Lts)',
    percentagem: 2,
  },
  {
    pauta: '2712.20.00',
    designacao: 'Parafina que contenha, em peso, menos de 0,75 % de óleo',
    unidade: 'TONELADAS MÉTRICAS ™ KILOGRAMAS (Kg) METROS CÚBICOS (m3) LITROS (Lt ou Lts)',
    percentagem: 2,
  },
  {
    pauta: '2712.90.00',
    designacao: 'Outros',
    unidade: 'TONELADAS MÉTRICAS ™ KILOGRAMAS (Kg) METROS CÚBICOS (m3) LITROS (Lt ou Lts)',
    percentagem: 2,
  },
  {
    pauta: '2713.11.00',
    designacao: 'Não calcinado',
    unidade: 'TONELADAS MÉTRICAS ™ KILOGRAMAS (Kg) METROS CÚBICOS (m3) LITROS (Lt ou Lts)',
    percentagem: 2,
  },
  {
    pauta: '2713.12.00',
    designacao: 'Calcinado',
    unidade: 'TONELADAS MÉTRICAS ™ KILOGRAMAS (Kg) METROS CÚBICOS (m3) LITROS (Lt ou Lts)',
    percentagem: 2,
  },
  {
    pauta: '2713.20.00',
    designacao: 'Betume de petróleo',
    unidade: 'TONELADAS MÉTRICAS ™ KILOGRAMAS (Kg) METROS CÚBICOS (m3) LITROS (Lt ou Lts)',
    percentagem: 2,
  },
  {
    pauta: '2713.90.00',
    designacao: 'Outros resíduos dos óleos de petróleo ou de minerais betuminosos',
    unidade: 'TONELADAS MÉTRICAS ™ KILOGRAMAS (Kg) METROS CÚBICOS (m3) LITROS (Lt ou Lts)',
    percentagem: 2,
  },
  {
    pauta: '2714.10.00',
    designacao: 'Xistos e areias betuminosos',
    unidade: 'TONELADAS MÉTRICAS ™ KILOGRAMAS (Kg) METROS CÚBICOS (m3) LITROS (Lt ou Lts)',
    percentagem: 2,
  },
  {
    pauta: '2714.90.10',
    designacao: 'Aditivos de xistos e areias betuminosos',
    unidade: 'TONELADAS MÉTRICAS ™ KILOGRAMAS (Kg) METROS CÚBICOS (m3) LITROS (Lt ou Lts)',
    percentagem: 2,
  },
  {
    pauta: '2714.90.90',
    designacao: 'Outros',
    unidade: 'TONELADAS MÉTRICAS ™ KILOGRAMAS (Kg) METROS CÚBICOS (m3) LITROS (Lt ou Lts)',
    percentagem: 2,
  },
  {
    pauta: '2715.00.00',
    designacao:
      'Misturas betuminosas à base de asfalto ou de betume naturais, de betume de petróleo, de alcatrão mineral ou de breu de alcatrão mineral (por exemplo, mástiques betuminosas e cut-backs)',
    unidade: 'TONELADAS MÉTRICAS ™ KILOGRAMAS (Kg) METROS CÚBICOS (m3) LITROS (Lt ou Lts)',
    percentagem: 2,
  },
]

const POR_PAUTA = new Map(TAXAS_IEC.map((t) => [t.pauta, t]))

/**
 * A taxa de IEC de uma posição pautal, ou `undefined` se não constar da tabela.
 *
 * Ausente NÃO significa isento: significa que a posição não está nesta tabela e
 * que alguém tem de decidir o que fazer. Devolver zero seria transformar um
 * "não sei" num "não paga".
 */
export function taxaIec(pauta: string): TaxaIec | undefined {
  return POR_PAUTA.get(pauta.trim())
}

/** A posição pautal consta da tabela publicada? */
export function pautaConhecida(pauta: string): boolean {
  return POR_PAUTA.has(pauta.trim())
}
