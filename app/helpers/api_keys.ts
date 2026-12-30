import { createHash, randomBytes } from 'node:crypto'

export const ESCOPOS_DA_API = [
  'produtos:ler',
  'produtos:escrever',
  'clientes:ler',
  'clientes:escrever',
  'encomendas:ler',
  'encomendas:escrever',
] as const

export type EscopoDaApi = (typeof ESCOPOS_DA_API)[number]

/** Ninguém cria uma chave que faça mais do que a própria pessoa pode fazer. */
export const PERMISSAO_DO_ESCOPO: Record<EscopoDaApi, string> = {
  'produtos:ler': 'domain_produtos.index',
  'produtos:escrever': 'domain_produtos.store',
  'clientes:ler': 'domain_cliente.index',
  'clientes:escrever': 'domain_cliente.store',
  'encomendas:ler': 'domain_encomendas_online.index',
  'encomendas:escrever': 'domain_encomendas_online.pagamento',
}

export const PREFIXO_DO_TOKEN = 'tsk_'

export function hashDoToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

/** 256 bits aleatórios: não há o que adivinhar, por isso um SHA-256 simples chega. */
export function gerarToken() {
  const token = `${PREFIXO_DO_TOKEN}${randomBytes(32).toString('base64url')}`
  return { token, hash: hashDoToken(token), prefixo: token.slice(0, 12) }
}
