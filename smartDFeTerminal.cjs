const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
async function smartDFeTerminal(input={}, request=fetch){
  const base='http://127.0.0.1:8781';
  let method='GET',path,body;
  if(input.command==='status')path='/api/v1/nfce/authorization/status/00000000-0000-4000-8000-000000000000';
  else if(input.command==='emit'&&uuid.test(input.uuid)&&typeof input.xml==='string'&&input.xml.length<=2*1024*1024&&/<NFe[ >]/.test(input.xml)){
    method='POST';path='/api/v1/nfce/xml/'+input.uuid;body=input.xml;
  }else if(input.command==='consult'&&uuid.test(input.uuid)){
    path=/^\d{44}$/.test(input.chave||'')?'/api/v1/nfce/'+input.chave:'/api/v1/nfce/authorization/status/'+input.uuid;
  }else throw new Error('Comando SmartDFe inválido.');
  const response=await request(base+path,{method,redirect:'error',signal:AbortSignal.timeout(input.command==='status'?4000:60000),
    headers:{Accept:'application/json',...(body&&{'Content-Type':'application/xml'})},...(body&&{body})});
  if(!response.ok)throw new Error('O SmartDFe retornou HTTP '+response.status+'.');
  const value=await response.text();
  if(value.length>16*1024*1024)throw new Error('Retorno fiscal muito grande.');
  const data=JSON.parse(value);
  if(input.command==='status')return {online:String(data.cStat)==='-5'||String(data.cStat)==='100'};
  return data;
}
module.exports={smartDFeTerminal};
