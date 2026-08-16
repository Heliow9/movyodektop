# Correção de login/CORS — 15/06/2026

## Causa
O interceptor global do Axios adicionava `X-Movyo-Client` e `X-Movyo-Version` também à rota pública de login. Esses headers personalizados provocavam preflight CORS e, quando algum deles não estava autorizado no proxy/API, o navegador retornava `ERR_NETWORK` e a tela mostrava “Servidor fora do ar”.

## Ajustes
- Login passou a usar uma instância Axios isolada.
- Rotas `/api/restaurantes/login` e `/api/garcons/login` não recebem os headers personalizados do Desktop.
- Demais rotas autenticadas continuam enviando identificação e versão do cliente.
- Timeout de login mantido em 20 segundos.

## API
Ainda é recomendável manter no CORS da API os headers:
`Content-Type`, `Authorization`, `Accept`, `Origin`, `X-Requested-With`, `X-Movyo-Client` e `X-Movyo-Version`.
