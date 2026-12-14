import { Createproduto_descricaoDTO } from './produto_descricao_dto.js'
import { CreatedDtStart, UpdatedDtEnd, CreatedDtEnd, UpdatedDtStart } from './aux_dto.js'
import { DeletedValue } from '../helpers/Types.js'
export interface ProdutoQueryDTO {
  deleted?: DeletedValue
  createdDtStart?: CreatedDtStart
  updatedDtEnd?: UpdatedDtEnd
  createdDtEnd?: CreatedDtEnd
  updatedDtStart?: UpdatedDtStart

  // campos
  fornecedor_id?: string | undefined
  marca_id?: string | undefined
  formato_id?: string | undefined
  fabricante_id?: string | undefined
  empresa_id?: string | undefined
  descricao?: string
  nome?: string
  is_service?: boolean | undefined
  disponivel?: boolean | undefined
  company_alias?: string
}

export interface CreateprodutosDTO {
  fornecedor_id?: string | undefined
  marca_id?: string | undefined
  formato_id?: string | undefined
  fabricante_id?: string | undefined
  empresa_id?: string | undefined
  /** Opcional — o nome basta para identificar um produto. Ver `produtos_validator.ts`. */
  descricao?: string
  nome: string
  is_service: boolean
  // só relevante para serviços — ver comentário no model `produtos.ts`.
  disponivel?: boolean
  /**
   * A posição pautal do artigo, que dá a taxa de Imposto Especial de Consumo.
   * Ver `minfin-integration/dominio/taxas_iec.ts`.
   *
   * Omitida, o artigo sai só com IVA — que é o comportamento de sempre.
   */
  classificacao_pautal?: string | null
  /**
   * A verba do Imposto de Selo do artigo. Ver `taxas_selo.ts`.
   * Omitida, como acima: só IVA.
   */
  verba_selo?: string | null
  company_alias?: string
  // para o caso de ser um serviço
  user_id?: string
  preco_compra?: number
  preco_venda?: number
}

export interface UpdateprodutosDTO {
  formato_id?: string | undefined
  fabricante_id?: string | undefined
  marca_id?: string | undefined
  fornecedor_id?: string | undefined
  descricao?: string | undefined
  nome?: string | undefined
  // is_service?: boolean | undefined
  disponivel?: boolean | undefined
  /**
   * A posição pautal do artigo, que dá a taxa de Imposto Especial de Consumo.
   * Ver `minfin-integration/dominio/taxas_iec.ts`.
   *
   * Omitida, o artigo sai só com IVA — que é o comportamento de sempre.
   */
  classificacao_pautal?: string | null
  /**
   * A verba do Imposto de Selo do artigo. Ver `taxas_selo.ts`.
   * Omitida, como acima: só IVA.
   */
  verba_selo?: string | null
  deleted_at?: Date | undefined

  // para o caso de ser um serviço
  // para o caso de ser um serviço
  user_id?: string
  preco_compra?: number
  preco_venda?: number
}

export interface CreateProdutoDetalhesDTO {
  produto: CreateprodutosDTO
  detalhes?: {
    // `produto_id` é preenchido pelo Lucid via `produto.related('descricoes').createMany(...)`
    // — nunca é fornecido pelo chamador (nem pelo validator, que também não o pede).
    descricoes?: Omit<Createproduto_descricaoDTO, 'produto_id'>[]
    categorias?: { produto_categoria_id: string }[]
    contraindicacoes?: { contraindicacao: string }[]
    recomendacoes?: { recomendacao: string }[]
  }
}
