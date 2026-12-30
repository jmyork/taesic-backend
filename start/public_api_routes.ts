/*
 * API pública (`/api/v1`): chamada pelos sistemas dos clientes com uma chave de API.
 *
 * Só está aqui o que se decidiu expor. Tem de ser importado ANTES das rotas
 * `api/:company_alias/...`, senão `v1` seria lido como o alias de uma empresa.
 */
import router from '@adonisjs/core/services/router'
import { middleware } from './kernel.js'
import { apiPublicaThrottle } from '#start/limiter'
import { controllers } from '#generated/controllers'
import type { EscopoDaApi } from '../app/helpers/api_keys.js'

function protegida(rota: ReturnType<typeof router.get>, escopo?: EscopoDaApi) {
  rota.use(middleware.apiKey({ escopo })).use(apiPublicaThrottle)
  return rota
}

const api = controllers.ApiPublica

protegida(router.get('api/v1/conta', [api, 'conta'])).as('api_v1.conta')

// Encomendas da loja online. `reenviar` é POST para o email não ficar em registos de URL.
const encomendas = controllers.ApiEncomendas
protegida(router.post('api/v1/encomendas', [encomendas, 'criar']), 'encomendas:escrever').as('api_v1.encomendas.store')
protegida(router.get('api/v1/nif/:nif', [encomendas, 'nif']).where('nif', /^[a-zA-Z0-9]+$/), 'encomendas:escrever').as('api_v1.nif')
protegida(router.post('api/v1/encomendas/reenviar', [encomendas, 'reenviar']), 'encomendas:escrever').as('api_v1.encomendas.reenviar')
protegida(router.post('api/v1/encomendas/:referencia/confirmar', [encomendas, 'confirmar']), 'encomendas:escrever').as('api_v1.encomendas.confirmar')
protegida(router.get('api/v1/encomendas/:referencia', [encomendas, 'ver']), 'encomendas:ler').as('api_v1.encomendas.show')
protegida(router.post('api/v1/encomendas/:referencia/comprovativo', [encomendas, 'comprovativo']), 'encomendas:escrever').as('api_v1.encomendas.comprovativo')
protegida(router.post('api/v1/encomendas/:referencia/recepcao', [encomendas, 'recepcao']), 'encomendas:escrever').as('api_v1.encomendas.recepcao')

protegida(router.get('api/v1/catalogo', [api, 'catalogo']), 'produtos:ler').as('api_v1.catalogo.index')
protegida(router.get('api/v1/catalogo/:id', [api, 'verDoCatalogo']), 'produtos:ler').as('api_v1.catalogo.show')
protegida(router.get('api/v1/categorias', [api, 'categorias']), 'produtos:ler').as('api_v1.categorias.index')

protegida(router.get('api/v1/produtos', [api, 'listarProdutos']), 'produtos:ler').as('api_v1.produtos.index')
protegida(router.get('api/v1/produtos/:id', [api, 'verProduto']), 'produtos:ler').as('api_v1.produtos.show')
protegida(router.post('api/v1/produtos', [api, 'criarProduto']), 'produtos:escrever').as('api_v1.produtos.store')

protegida(router.get('api/v1/clientes', [api, 'listarClientes']), 'clientes:ler').as('api_v1.clientes.index')
protegida(router.get('api/v1/clientes/:id', [api, 'verCliente']), 'clientes:ler').as('api_v1.clientes.show')
protegida(router.post('api/v1/clientes', [api, 'criarCliente']), 'clientes:escrever').as('api_v1.clientes.store')
