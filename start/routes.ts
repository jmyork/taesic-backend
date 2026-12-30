import router from '@adonisjs/core/services/router'

// auto swagger — desligado; para reativar, descomentar estes imports e o bloco no fim do ficheiro
// import app from '@adonisjs/core/services/app'
// import env from '#start/env'
// import AutoSwagger from 'adonis-autoswagger'
// import swagger from '#config/swagger'

import './public_platform_routes.js'
import './public_api_routes.js'
import './companydomainroutes.js'
import { middleware } from './kernel.js'
import { loginThrottle, loginIpThrottle, signupThrottle, emailActionThrottle } from '#start/limiter'
import { controllers } from '#generated/controllers'

router
  .post('api/create-company-with-details', [controllers.Empresa, 'create_account_with_detalhes'])
  .use(signupThrottle) //(v)
router.get('api/verify/:token', [controllers.Empresa, 'activate_company']) //(v)
router
  .post('api/resend-company-activation-email', [controllers.Empresa, 'resend_verification_email'])
  .use(emailActionThrottle) //(v)

router
  .post('api/recuperar-alias', [controllers.Empresa, 'recuperar_alias'])
  .use(emailActionThrottle)

router.post('api/auth/login', [controllers.Auth, 'login']).use([loginThrottle, loginIpThrottle]) //(V)

router
  .post('api/auth/logout', [controllers.Auth, 'logout'])
  .use(middleware.auth({ guards: ['api'] })) //(v)

router.post('/verification-token/:id/activate', [controllers.VerificationTokenHash, 'activate'])
router.post('/verification-token/cleanup', [controllers.VerificationTokenHash, 'cleanup'])
router.get('/verification-token/user/:userId', [controllers.VerificationTokenHash, 'byUser'])
router.get('/verification-token/company/:empresaId', [
  controllers.VerificationTokenHash,
  'byCompany',
])



// const documentacaoActiva = env.get('API_DOCS_ENABLED') ?? !app.inProduction

// if (documentacaoActiva) {
//   // returns swagger in YAML
//   router.get('/swagger', async () => {
//     return AutoSwagger.default.docs(router.toJSON(), swagger)
//   })

//   router.get('/docs', async () => {
//     return AutoSwagger.default.ui('/swagger', swagger)
//   })
// }
