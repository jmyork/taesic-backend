import { emailUtilizavel } from '../helpers/email_valido.js'
import { pertenceAEmpresa } from './pertence_a_empresa.js'
import vine from '@vinejs/vine'
import { commonQueryFields } from './common_query_fields.js'

/**
 * Unicidade de NIF/email POR EMPRESA.
 *
 * O problema que resolve: `nif` e `email` eram apenas `.optional()`, sem qualquer regra de
 * unicidade — dava para registar o mesmo contribuinte infinitas vezes. Num sistema de
 * facturação isso parte tudo o que agrega por cliente (histórico, saldo, limite de crédito,
 * relatórios) e produz facturas emitidas a fichas diferentes do mesmo NIF.
 *
 * Porquê no validador e NÃO num índice UNIQUE na base de dados: `cliente` usa soft-delete
 * (`deleted_at`), e um índice UNIQUE cobre também as linhas apagadas — recriar um cliente que
 * tinha sido removido passaria a dar ER_DUP_ENTRY em vez de funcionar. É exactamente a classe
 * de bug que já mordeu em `userpos` e em `user_papel` neste mesmo projecto.
 *
 * Contrapartida, dita com todas as letras: sem constraint na base de dados, dois pedidos
 * concorrentes com o mesmo NIF podem passar ambos. É uma janela estreita, e fechá-la exigiria
 * índice UNIQUE + reviver-em-vez-de-inserir em todos os caminhos de escrita. O problema real
 * relatado é duplicação por engano humano, e essa fica resolvida.
 *
 * O escopo é por empresa e não global de propósito: dois tenants diferentes podem — e vão —
 * ter o mesmo cliente. `cliente` só está exposto em rotas de tenant, por isso
 * `params.company_alias` está sempre presente.
 */
function unicoPorEmpresa(coluna: 'nif' | 'email') {
  return async (db: any, value: unknown, field: any) => {
    // Valor ausente ou vazio nunca colide: o NIF é opcional e muitos particulares não o têm,
    // logo N clientes sem NIF são perfeitamente legítimos.
    const limpo = String(value ?? '').trim()
    if (limpo === '') return true

    const alias = field.data.params?.company_alias
    if (!alias) return true // sem empresa no contexto não há escopo — não inventa um

    const query = db
      .from('cliente')
      .join('empresa', 'empresa.id', 'cliente.empresa_id')
      .where('empresa.company_alias', alias)
      .whereNull('cliente.deleted_at')
      // Comparação insensível a maiúsculas/minúsculas feita explicitamente, para não depender
      // da collation da base de dados (a predefinida do MySQL é CI, mas isso não é garantido
      // e um deploy com collation CS deixaria passar "ABC@x.com" contra "abc@x.com").
      .whereRaw(`LOWER(TRIM(cliente.${coluna})) = ?`, [limpo.toLowerCase()])

    // No update, a própria linha não pode contar como duplicado — senão gravar um cliente sem
    // sequer lhe tocar no NIF passaria a dar erro. O `id` vem do parâmetro de rota /cliente/:id.
    const id = field.data.params?.id
    if (id) query.whereNot('cliente.id', id)

    return !(await query.first())
  }
}

/**
 * Dados do bilhete de identidade — comuns à criação e à actualização.
 *
 * Só existem quando o cliente é um particular registado a partir da consulta do NIF (o NIF de
 * uma pessoa singular é o número do BI; ver `NifRepository.consultarComDetalhe`). São todos
 * opcionais: um cliente sem bilhete consultado é o caso normal.
 *
 * A data é validada aqui (ISO 8601) e não deixada para a base de dados recusar — um DATE
 * inválido chegaria ao utilizador como um 500 que nem diz que campo falhou. `genero` e
 * `estado_civil`, que também vêm do bilhete, já têm as suas regras mais abaixo.
 *
 * **Sem `.escape()`, ao contrário dos campos à volta.** São nomes e locais transcritos de um
 * documento de identidade, e o apóstrofo faz parte deles (N'GOLA, D'ALMEIDA, N'DALATANDO).
 * O `.escape()` grava-os como `N&#x27;GOLA`, e é isso que o ecrã mostra, porque o React já
 * escapa ao desenhar e não desfaz o que a base de dados trouxe escapado. O frontend não tem
 * nenhum `dangerouslySetInnerHTML`, e o texto nunca é interpolado em HTML sem escape
 * (os emails usam `{{ }}`).
 */
const camposDoBilhete = {
  naturalidade: vine.string().trim().maxLength(255).optional(),
  nacionalidade: vine.string().trim().maxLength(255).optional(),
  nome_pai: vine.string().trim().maxLength(255).optional(),
  nome_mae: vine.string().trim().maxLength(255).optional(),
  bi_data_emissao: vine.date({ formats: ['iso8601'] }).optional(),
  bi_local_emissao: vine.string().trim().maxLength(255).optional(),
}

export const createclienteValidator = vine.compile(
  vine.object({
    // Só tipo/nome são realmente indispensáveis para registar um cliente — os restantes
    // campos eram obrigatórios só por faltar `.optional()` (ao contrário do
    // updateclienteValidator, que já os tem todos opcionais), o que na prática exigia duas
    // fotos e um cliente_pai_id apontando para um cliente já existente só para criar o primeiro.
    tipo: vine.enum(['Pessoa Física', 'Pessoa Jurídica']),
    nome: vine.string().trim().escape(),
    razao_social: vine.string().trim().escape().optional(),
    email: vine.string().trim().email().use(emailUtilizavel()).unique(unicoPorEmpresa('email')).optional(),
    telefone: vine.string().trim().escape().optional(),
    telefone_secundario: vine.string().trim().escape().optional(),
    nif: vine.string().trim().escape().unique(unicoPorEmpresa('nif')).optional(),
    numero_registro: vine.string().trim().escape().optional(),
    data_nascimento: vine.date({ formats: ['iso8601'] }).optional(),
    genero: vine.string().trim().escape().optional(),
    estado_civil: vine.string().trim().escape().optional(),
    profissao: vine.string().trim().escape().optional(),
    website: vine.string().trim().escape().optional(),
    endereco: vine.string().trim().escape().optional(),
    bairro: vine.string().trim().escape().optional(),
    cidade: vine.string().trim().escape().optional(),
    provincia: vine.string().trim().escape().optional(),
    pais: vine.string().trim().escape().optional(),
    codigo_postal: vine.string().trim().escape().optional(),
    ativo: vine.boolean().optional(),
    limite_credito: vine.number().decimal([0, 12]).optional(),
    saldo: vine.number().decimal([0, 12]).optional(),
    observacao: vine.string().trim().escape().optional(),
    ...camposDoBilhete,
    // Sem `.transform()`. O validador VALIDA; quem escreve é o repositório, que
    // sobe para o R2 e grava a URL pública — o mesmo caminho do `produto_media`.
    //
    // O `.transform()` que aqui estava chamava `file.move('uploads', ...)`: I/O
    // dentro de um validador, para o disco local do servidor, com a promessa
    // nunca aguardada. Ver o cabeçalho de app/helpers/imagem_r2.ts para os
    // quatro defeitos que isso somava.
    logo: vine.file({ size: '25mb', extnames: ['jpg', 'jpeg', 'png', 'gif'] }).optional(),
    foto: vine.file({ size: '25mb', extnames: ['jpg', 'jpeg', 'png', 'gif'] }).optional(),
    cliente_pai_id: vine
      .string()
      .trim()
      .escape()
      // O pior caso dos `.exists()` sem âmbito, porque não fica pela escrita:
      // `cliente_pai` é uma relação LIDA de volta (belongsTo em
      // app/models/cliente.ts; filtro `cliente.cliente_pai_id` em
      // cliente_repository.ts). Apontá-la ao cliente de outra empresa
      // transformava uma escrita cross-tenant numa LEITURA cross-tenant da
      // ficha de um concorrente, servida pela nossa própria API.
      .exists(pertenceAEmpresa({ tabela: 'cliente' }))
      .optional(),
  })
)

export const ClienteQueryValidator = vine.compile(
  vine.object({
    ...commonQueryFields,

    // Pesquisa livre — nome/nome_fantasia/razao_social/email/telefone/nif ao mesmo tempo.
    q: vine.string().trim().escape().optional(),

    // Numeração sequencial por-empresa — nº do registo, distinto do `id` (UUID).
    numero: vine.number().positive().withoutDecimals().optional(),

    // Filtros por campo específicos de cliente.
    nome: vine.string().trim().escape().optional(),
    nome_fantasia: vine.string().trim().escape().optional(),
    razao_social: vine.string().trim().escape().optional(),
    email: vine.string().trim().escape().optional(),
    telefone: vine.string().trim().escape().optional(),
    telefone_secundario: vine.string().trim().escape().optional(),
    nif: vine.string().trim().escape().optional(),
    numero_registro: vine.string().trim().escape().optional(),
    cidade: vine.string().trim().escape().optional(),
    provincia: vine.string().trim().escape().optional(),
    pais: vine.string().trim().escape().optional(),
    tipo: vine.enum(['Pessoa Física', 'Pessoa Jurídica']).optional(),
    ativo: vine.boolean().optional(),
    cliente_pai_id: vine.string().trim().escape().optional(),
  })
)

export const updateclienteValidator = vine.compile(
  vine.object({
    tipo: vine.enum(['Pessoa Física', 'Pessoa Jurídica']).optional(),
    nome: vine.string().trim().escape().optional(),
    nome_fantasia: vine.string().trim().escape().optional(),
    razao_social: vine.string().trim().escape().optional(),
    email: vine.string().trim().email().use(emailUtilizavel()).unique(unicoPorEmpresa('email')).optional(),
    telefone: vine.string().trim().escape().optional(),
    telefone_secundario: vine.string().trim().escape().optional(),
    nif: vine.string().trim().escape().unique(unicoPorEmpresa('nif')).optional(),
    numero_registro: vine.string().trim().escape().optional(),
    data_nascimento: vine.date({ formats: ['iso8601'] }).optional(),
    genero: vine.string().trim().escape().optional(),
    estado_civil: vine.string().trim().escape().optional(),
    profissao: vine.string().trim().escape().optional(),
    website: vine.string().trim().escape().optional(),
    endereco: vine.string().trim().escape().optional(),
    bairro: vine.string().trim().escape().optional(),
    cidade: vine.string().trim().escape().optional(),
    provincia: vine.string().trim().escape().optional(),
    pais: vine.string().trim().escape().optional(),
    codigo_postal: vine.string().trim().escape().optional(),
    ativo: vine.boolean().optional(),
    limite_credito: vine.number().decimal([0, 12]).optional(),
    saldo: vine.number().decimal([0, 12]).optional(),
    observacao: vine.string().trim().escape().optional(),
    ...camposDoBilhete,
    // Sem `.transform()`. O validador VALIDA; quem escreve é o repositório, que
    // sobe para o R2 e grava a URL pública — o mesmo caminho do `produto_media`.
    //
    // O `.transform()` que aqui estava chamava `file.move('uploads', ...)`: I/O
    // dentro de um validador, para o disco local do servidor, com a promessa
    // nunca aguardada. Ver o cabeçalho de app/helpers/imagem_r2.ts para os
    // quatro defeitos que isso somava.
    logo: vine.file({ size: '25mb', extnames: ['jpg', 'jpeg', 'png', 'gif'] }).optional(),
    foto: vine.file({ size: '25mb', extnames: ['jpg', 'jpeg', 'png', 'gif'] }).optional(),
    cliente_pai_id: vine
      .string()
      .trim()
      .escape()
      // O pior caso dos `.exists()` sem âmbito, porque não fica pela escrita:
      // `cliente_pai` é uma relação LIDA de volta (belongsTo em
      // app/models/cliente.ts; filtro `cliente.cliente_pai_id` em
      // cliente_repository.ts). Apontá-la ao cliente de outra empresa
      // transformava uma escrita cross-tenant numa LEITURA cross-tenant da
      // ficha de um concorrente, servida pela nossa própria API.
      .exists(pertenceAEmpresa({ tabela: 'cliente' }))
      .optional(),
  })
)
