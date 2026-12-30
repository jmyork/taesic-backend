import type { HttpContext } from '@adonisjs/core/http'
import produtosService from '#services/produtos_service'
import clienteService from '#services/cliente_service'
import { createprodutosValidator } from '#validators/produtos_validator'
import { createclienteValidator } from '#validators/cliente_validator'
import { apiCatalogoValidator, apiPublicaListaValidator } from '#validators/api_key_validator'
import ProdutoCategorias from '#models/faturacao/produto_categorias'
import { usoDoPlano } from '../helpers/limites_do_plano.js'
import { paginateCatalogoProdutos } from '../helpers/catalogo_produtos_query.js'

/*
 * O contrato público é explícito nos dois sentidos: só entram os campos destas listas e
 * só saem os destas funções. Um campo novo no modelo não fica exposto sem querer.
 */
const CAMPOS_DO_PRODUTO = [
  'nome',
  'descricao',
  'is_service',
  'disponivel',
  'preco_venda',
  'preco_compra',
]

const CAMPOS_DO_CLIENTE = [
  'tipo',
  'nome',
  'razao_social',
  'email',
  'telefone',
  'nif',
  'endereco',
  'bairro',
  'cidade',
  'provincia',
  'pais',
  'observacao',
]

function apenas(corpo: Record<string, any>, campos: string[]) {
  return Object.fromEntries(campos.filter((c) => c in corpo).map((c) => [c, corpo[c]]))
}

const produtoPublico = (p: any) => ({
  id: p.id,
  numero: p.numero,
  nome: p.nome,
  descricao: p.descricao ?? null,
  is_service: Boolean(p.is_service),
  disponivel: Boolean(p.disponivel ?? true),
  criado_em: p.createdAt ?? null,
})

const clientePublico = (c: any) => ({
  id: c.id,
  numero: c.numero,
  tipo: c.tipo,
  nome: c.nome,
  razao_social: c.razao_social ?? null,
  email: c.email ?? null,
  telefone: c.telefone ?? null,
  nif: c.nif ?? null,
  endereco: c.endereco ?? null,
  cidade: c.cidade ?? null,
  provincia: c.provincia ?? null,
  pais: c.pais ?? null,
  criado_em: c.createdAt ?? null,
})

/** Os campos com `.escape()` estão gravados com entidades HTML; quem integra quer o texto. */
function texto(valor: unknown): string | null {
  if (valor === null || valor === undefined) return null
  return String(valor)
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#x2F;/g, '/')
    .replace(/&amp;/g, '&')
}

const numero = (v: unknown) => (v === null || v === undefined ? null : Number(v))

const nomeado = (x: any) => (x ? { nome: texto(x.nome), descricao: texto(x.descricao) } : null)

/*
 * O produto com tudo o que o descreve. Ficam de fora, de propósito, o preço de compra e o
 * fornecedor: isto é lido por lojas, e nenhum dos dois é para o comprador ver.
 */
const produtoDoCatalogo = (p: any) => ({
  id: p.id,
  numero: p.numero,
  nome: texto(p.nome),
  descricao: texto(p.descricao),
  is_service: Boolean(p.is_service),
  disponivel: Boolean(p.disponivel ?? true),
  preco_min: numero(p.$extras.preco_venda_min),
  preco_max: numero(p.$extras.preco_venda_max),
  quantidade_em_estoque: p.is_service ? null : Number(p.$extras.quantidade_em_estoque ?? 0),
  categorias: (p.categorias ?? []).map((c: any) => ({ id: c.id, ...nomeado(c)! })),
  marca: nomeado(p.marca),
  fabricante: p.fabricante ? { nome: texto(p.fabricante.nome) } : null,
  formato: nomeado(p.formato),
  caracteristicas: (p.descricoes ?? []).map((d: any) => ({
    propriedade: texto(d.propriedade),
    valor: texto(d.descricao_detalhada),
  })),
  recomendacoes: (p.recomendacoes ?? []).map((r: any) => texto(r.recomendacao)),
  contraindicacoes: (p.contraindicacoes ?? []).map((r: any) => texto(r.contraindicacao)),
  imagens: (p.medias ?? []).map((m: any) => m.media),
})

function naoEncontrado(response: HttpContext['response']) {
  return response.notFound({ data: null, message: 'Registo não encontrado', status: 404 })
}

export default class ApiPublicaController {
  private produtos = new produtosService()
  private clientes = new clienteService()

  /** Quem é a chave, o que pode fazer e quanto resta do plano. */
  async conta({ apiChave }: HttpContext) {
    return {
      data: {
        empresa: { nome: apiChave!.empresaNome, alias: apiChave!.companyAlias },
        chave: { nome: apiChave!.nome, escopos: apiChave!.escopos },
        plano: await usoDoPlano(apiChave!.empresaId),
      },
      message: 'Chave válida',
      status: 200,
    }
  }

  /** Catálogo com todas as características de cada produto. */
  async catalogo({ request, apiChave }: HttpContext) {
    const { page, limit, q, categoria_id } = await apiCatalogoValidator.validate(request.qs())
    const lista = await paginateCatalogoProdutos(
      page ?? 1,
      limit ?? 20,
      { q, produto_categoria_id: categoria_id, incluir_sem_lote: true },
      apiChave!.companyAlias
    )
    return {
      data: lista.all().map(produtoDoCatalogo),
      meta: { total: lista.total, page: lista.currentPage, limit: lista.perPage },
      status: 200,
    }
  }

  async verDoCatalogo({ params, response, apiChave }: HttpContext) {
    const lista = await paginateCatalogoProdutos(
      1,
      1,
      { produto_id: params.id, incluir_sem_lote: true },
      apiChave!.companyAlias
    )
    const [produto] = lista.all()
    if (!produto) return naoEncontrado(response)
    return { data: produtoDoCatalogo(produto), status: 200 }
  }

  async categorias({ apiChave }: HttpContext) {
    const lista = await ProdutoCategorias.query()
      .where('empresa_id', apiChave!.empresaId)
      .whereNull('deleted_at')
      .orderBy('nome')
    return {
      data: lista.map((c) => ({ id: c.id, ...nomeado(c)! })),
      status: 200,
    }
  }

  async listarProdutos({ request, apiChave }: HttpContext) {
    const { page, limit, nome } = await apiPublicaListaValidator.validate(request.qs())
    const lista = await this.produtos.list(page ?? 1, limit ?? 20, {
      nome,
      company_alias: apiChave!.companyAlias,
    })
    return {
      data: lista.all().map(produtoPublico),
      meta: { total: lista.total, page: lista.currentPage, limit: lista.perPage },
      status: 200,
    }
  }

  async verProduto({ params, response, apiChave }: HttpContext) {
    const produto = await this.produtos.show(params.id, apiChave!.companyAlias)
    if (produto.deletedAt) return naoEncontrado(response)
    return { data: produtoPublico(produto), status: 200 }
  }

  async criarProduto({ request, response, apiChave }: HttpContext) {
    const { params, ...payload } = (await createprodutosValidator.validate({
      ...apenas(request.body(), CAMPOS_DO_PRODUTO),
      params: { company_alias: apiChave!.companyAlias },
    })) as any
    // O limite de produtos do plano é imposto no repositório.
    const produto = await this.produtos.create({
      ...payload,
      company_alias: apiChave!.companyAlias,
      user_id: apiChave!.criadaPor ?? undefined,
    })
    return response.created({
      data: produtoPublico(produto),
      message: 'Produto registado',
      status: 201,
    })
  }

  async listarClientes({ request, apiChave }: HttpContext) {
    const { page, limit, nome } = await apiPublicaListaValidator.validate(request.qs())
    const lista = await this.clientes.list(page ?? 1, limit ?? 20, {
      nome,
      company_alias: apiChave!.companyAlias,
    })
    return {
      data: lista.all().map(clientePublico),
      meta: { total: lista.total, page: lista.currentPage, limit: lista.perPage },
      status: 200,
    }
  }

  async verCliente({ params, response, apiChave }: HttpContext) {
    const cliente = await this.clientes.show(params.id, apiChave!.companyAlias)
    if (cliente.deletedAt) return naoEncontrado(response)
    return { data: clientePublico(cliente), status: 200 }
  }

  async criarCliente({ request, response, apiChave }: HttpContext) {
    const payload = (await createclienteValidator.validate({
      ...apenas(request.body(), CAMPOS_DO_CLIENTE),
      params: { company_alias: apiChave!.companyAlias },
    })) as any
    delete payload.params
    const cliente = await this.clientes.create({
      ...payload,
      company_alias: apiChave!.companyAlias,
    })
    return response.created({
      data: clientePublico(cliente),
      message: 'Cliente registado',
      status: 201,
    })
  }
}
