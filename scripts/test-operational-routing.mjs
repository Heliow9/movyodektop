import assert from 'node:assert/strict';
import {createOperationalRouting,shouldReactivateStore} from '../src/services/operationalRouting.mjs';
const cloud='https://api.example.com', local='https://store.example.com', id='a'.repeat(24), uuid='12345678-1234-4234-8234-123456789abc';
const session={restaurantId:id,token:'token',local:{origin:local,restaurantId:id,token:'local'}};
const make=(lan='', probe=async()=>({status:404}))=>createOperationalRouting({cloudUrl:cloud,lanOrigin:()=>lan,getSession:async()=>session,probe,describeRoute:c=>c.url});
const req=(url,data={x:1},method='post')=>({url,method,data,headers:{Authorization:'Bearer token'}});
const routes=['/api/garcons/app/balcao',`/api/garcons/app/balcao/${id}/pagamento`,`/api/garcons/app/pedido/${id}/cancelar`,`/api/garcons/app/pedido/${id}/item/0/cancelar`,`/api/pedidos/${id}/cancelar`];
for(const path of routes){const r=make();const a=await r.route(req(path));const op=a.headers['X-Movyo-Operation-Id'];assert.match(op,/^[a-f0-9-]{36}$/i);await assert.rejects(r.route(req(path)),{code:'OPERATION_IN_PROGRESS'});r.settle(a,false);const b=await r.route(req(path));assert.equal(b.headers['X-Movyo-Operation-Id'],op);r.settle(b,true);const c=await r.route(req(path));assert.notEqual(c.headers['X-Movyo-Operation-Id'],op);}
const r=make(local);const a=await r.route(req(routes[0]));r.settle(a,false);assert.equal((await r.route(req(routes[0]))).headers['X-Movyo-Operation-Id'],a.headers['X-Movyo-Operation-Id']);
const state=(side,holder)=>({side,holder,writer:'store',restaurantId:id,generation:1,commands:['balcao.abrir'],operationId:uuid});
for(const holder of ['cloud','store']){const r=make(local,async origin=>({status:200,data:state(origin===cloud?'cloud':'store',holder)}));const a=await r.route(req(routes[0]));assert.equal(a.baseURL,holder==='cloud'?cloud:local);assert.equal(a.headers['X-Movyo-Operation-Id'],uuid);}
const read=await make().route(req('/api/produtos',{},'get'));assert.equal(read.headers['X-Movyo-Operation-Id'],undefined);
const pix=await make().route(req(`/api/garcons/app/balcao/${id}/pix`));assert.equal(pix.headers['X-Movyo-Operation-Id'],undefined);
console.log('OK: 5 rotas Cloud, repetição, concorrência, fallback 404, Cloud/Edge, leitura e rota PIX.');

const registeredCloud={status:200,data:{side:'cloud',restaurantId:id,holder:'cloud',registered:true}};
assert.equal(shouldReactivateStore('server',id,registeredCloud),true);
for(const role of ['terminal','cloud']) assert.equal(shouldReactivateStore(role,id,registeredCloud),false);
assert.equal(shouldReactivateStore('server','b'.repeat(24),registeredCloud),false);
assert.equal(shouldReactivateStore('server',id,{status:0}),false);
assert.equal(shouldReactivateStore('server',id,{...registeredCloud,data:{...registeredCloud.data,registered:false}}),false);
const financialRead=await make(local,async origin=>({status:200,data:{...state(origin===cloud?'cloud':'store','store'),commands:['financeiro.receber']}})).route(req(`/api/financeiro/${id}/clientes`,{},'get'));
assert.equal(financialRead.baseURL,local);
const financialWrite=await make(local,async origin=>({status:200,data:{...state(origin===cloud?'cloud':'store','store'),commands:['financeiro.receber']}})).route(req(`/api/financeiro/${id}/contas/${id}/receber`));
assert.equal(financialWrite.baseURL,local);
console.log('OK: reativação automática somente no servidor autorizado e financeiro roteado para escritor local.');
