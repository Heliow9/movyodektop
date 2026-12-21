const fs=require('node:fs');
const path=require('node:path');
const {randomBytes,randomUUID,createHash}=require('node:crypto');
const jwt=require('jsonwebtoken');
const {createMysqlOperationalJournal}=require('../db/mysqlOperationalJournal');
const {createMysqlOperationalChanges}=require('../db/mysqlOperationalChanges');
const {prepareSchema,importHistory,digestHistory,exportHistory}=require('./operationalHistory');

const cloudOrigin='https://api.movyo.delivery';
const fail=(code,message,status=409)=>Object.assign(new Error(message),{code,status});
const isId=id=>typeof id==='string'&&/^[a-f0-9]{24}$/.test(id);
function read(file){try{return JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));}catch(error){if(error.code==='ENOENT')return null;throw error;}}
function write(file,value){const temp=`${file}.${randomUUID()}.new`;try{fs.writeFileSync(temp,JSON.stringify(value),{mode:0o600,flag:'wx'});fs.renameSync(temp,file);}finally{if(fs.existsSync(temp))fs.unlinkSync(temp);}}

function createLocalOperationalEnrollment({pool,configFile,legacyConfig,fetchImpl=fetch,origin=cloudOrigin,storeOrigin=()=>null,jwtSecret=process.env.JWT_SECRET}) {
  const pendingFile=path.join(path.dirname(configFile),'operation-sync.pending.json');
  const repo=createMysqlOperationalJournal(pool),rows=createMysqlOperationalChanges(pool);
  let task;
  const config=()=>read(configFile)||legacyConfig||null;

  async function cloud(endpoint,token,body){
    const response=await fetchImpl(origin+`/api/operacao/vinculo/${endpoint}`,{method:body?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(300000),headers:{Accept:'application/json',Authorization:`Bearer ${token}`,...(body&&{'Content-Type':'application/json'})},...(body&&{body:JSON.stringify(body)})});
    const result=await response.json();
    if(!response.ok)throw fail(result.code||'CLOUD_UNAVAILABLE',result.mensagem||'Não foi possível confirmar o vínculo na nuvem.',response.status);
    return result;
  }

  async function session(token,expectedId){
    const active=config();
    if(!active||active.restaurantId!==expectedId)throw fail('STORE_NOT_LINKED','O servidor ainda não está vinculado a esta empresa.',404);
    const identity=await cloud('identidade',token);
    if(identity.restaurantId!==expectedId||identity.writer!==active.writer)throw fail('STORE_SCOPE_MISMATCH','Este servidor pertence a outra empresa.',403);
    const [[account]]=await pool.execute('SELECT id,sessaoVersao FROM restaurantes WHERE id=?',[expectedId]);
    if(!account)throw fail('ACCOUNT_NOT_IMPORTED','Cadastro local indisponível.');
    // O token da nuvem já foi validado pela API externa. A sessão local usa somente a chave do servidor da loja.
    const claims={sessaoVersao:Number(account.sessaoVersao||1)};
    if(identity.role==='garcom'){
      if(!identity.garcomId)throw fail('STORE_ACCESS_FORBIDDEN','Garçom inválido.',403);
      Object.assign(claims,{role:'garcom',restauranteId:expectedId,garcomId:identity.garcomId,permissoes:identity.permissoes||{}});
      return {token:jwt.sign(claims,jwtSecret,{expiresIn:'30d'}),restaurante:{id:expectedId},garcom:{id:identity.garcomId}};
    }
    if(identity.role!=='restaurante')throw fail('STORE_ACCESS_FORBIDDEN','Acesso inválido.',403);
    Object.assign(claims,{id:expectedId});
    return {token:jwt.sign({...claims,tipo:'access'},jwtSecret,{expiresIn:'7d'}),refreshToken:jwt.sign({...claims,tipo:'refresh'},jwtSecret,{expiresIn:'30d'}),restaurante:{id:expectedId}};
  }

  async function provision(token,id,reactivate=false){
    if(!isId(id))throw fail('INVALID_ENROLLMENT','Empresa inválida.',400);
    const active=config();
    let pending=read(pendingFile);
    if((active && active.restaurantId!==id)||(pending && pending.restaurantId!==id))
      throw fail('STORE_ALREADY_BOUND','Este servidor pertence a outra empresa.');
    if(active && pending?.reactivate && active.generation===pending.previousGeneration+2){
      // The configuration was committed, but the process stopped before acknowledging completion.
      await cloud('concluir',token,{
        ingressProtocol:2,writer:active.writer,tokenDigest:createHash('sha256').update(active.token).digest('hex'),
        storeOrigin:storeOrigin(),generation:active.generation,
      });
      fs.unlinkSync(pendingFile);
      pending=null;
      if(!legacyConfig||legacyConfig.generation!==active.generation)return {restart:true};
      return {session:await session(token,id),restart:false};
    }
    if(active && !pending?.reactivate && !reactivate){
      if(!legacyConfig||legacyConfig.generation!==active.generation)return {restart:true};
      return {session:await session(token,id),restart:false};
    }
    if(active && reactivate && !pending?.reactivate){
      pending={restaurantId:id,writer:active.writer,token:active.token,reactivate:true,previousGeneration:active.generation};
      write(pendingFile,pending);
    }
    if(!pending){
      pending={restaurantId:id,writer:randomUUID(),token:randomBytes(32).toString('hex')};
      write(pendingFile,pending);
    }
    const binding={ingressProtocol:2,writer:pending.writer,tokenDigest:createHash('sha256').update(pending.token).digest('hex'),storeOrigin:storeOrigin(),
      ...(pending.reactivate&&{reactivate:true,previousGeneration:pending.previousGeneration})};
    if(!pending.history){
      const result=await cloud('preparar',token,binding);
      if(result.linked)throw fail('ENROLLMENT_RECOVERY_REQUIRED','Há um vínculo anterior sem o histórico de recuperação.');
      if(result.history?.restaurantId!==id||digestHistory(result.history)!==result.digest)throw fail('INVALID_HISTORY','Histórico recebido não confere com a empresa.');
      if(pending.reactivate && (!result.reactivation||result.baseGeneration!==pending.previousGeneration+1||
          !Number.isSafeInteger(result.sequence)))throw fail('INVALID_ENROLLMENT','A geração anterior não foi encerrada na nuvem.');
      pending={...pending,history:result.history,digest:result.digest,baseGeneration:result.baseGeneration,baseSequence:result.sequence};
      write(pendingFile,pending);
    }
    await prepareSchema(pool,pending.history);
    let imported=null;
    await repo.initialize();
    const connection=await pool.getConnection();
    try{
      await connection.beginTransaction();
      await importHistory(connection,pending.history,{refresh:!!pending.reactivate});
      await connection.rollback();
    }catch(error){await connection.rollback();throw error;}finally{connection.release();}
    await rows.installCapture({writer:pending.writer});
    await rows.checkWriterFence(pending.writer);
    if(pending.reactivate)await pool.query(`CREATE TABLE IF NOT EXISTS movyo_operation_reactivation_backups (
      restaurant_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      generation BIGINT UNSIGNED NOT NULL, history_json LONGTEXT NOT NULL,
      PRIMARY KEY(restaurant_id,generation)
    ) ENGINE=InnoDB`);
    // Bloqueia operações locais durante a transferência e mantém os dados existentes intactos.
    await repo.transaction(id,async tx=>{
      if(pending.reactivate){
        if(tx.authority.holder===pending.writer && tx.authority.generation===pending.baseGeneration+1){
          imported=tx.authority;return;
        }
        if((await tx.listPending()).length || tx.authority.sequence>pending.baseSequence)
          throw fail('PENDING_OPERATIONS','Existem movimentações locais não confirmadas. O histórico foi preservado.');
        if(tx.authority.holder===pending.writer && tx.authority.generation===pending.previousGeneration)
          await tx.storeAuthority({...tx.authority,holder:'cloud',generation:pending.baseGeneration});
        else if(tx.authority.holder!=='cloud'||tx.authority.generation!==pending.baseGeneration)
          throw fail('ENROLLMENT_BUSY','A geração anterior do servidor local não foi encerrada.');
        return;
      }
      if(tx.authority.holder===pending.writer){imported=tx.authority;return;}
      if(tx.authority.holder!=='cloud'||(await tx.listPending()).length)throw fail('ENROLLMENT_BUSY','Existem movimentações locais pendentes.');
    });
    let result;
    try{result=await cloud('confirmar',token,{...binding,digest:pending.digest,baseGeneration:pending.baseGeneration});}
    catch(error){
      if(error.code==='HISTORY_CHANGED')write(pendingFile,{restaurantId:id,writer:pending.writer,token:pending.token,...(pending.reactivate&&{reactivate:true,previousGeneration:pending.previousGeneration})});
      throw error;
    }
    if(result.digest!==pending.digest||!Number.isSafeInteger(result.generation)||!Number.isSafeInteger(result.sequence))throw fail('INVALID_ENROLLMENT','Geração inválida retornada pela nuvem.');
    if(pending.reactivate && (result.generation!==pending.baseGeneration+1 || result.sequence<pending.baseSequence))throw fail('INVALID_ENROLLMENT','A nova geração não corresponde ao histórico preparado.');
    if(imported && (imported.generation!==result.generation || imported.sequence!==result.sequence)) throw fail("ENROLLMENT_BUSY","O servidor foi alterado depois da importação.");
    if(!imported)await repo.transaction(id,async tx=>{
      if(tx.authority.holder!== 'cloud' || (await tx.listPending()).length)throw fail('ENROLLMENT_BUSY','O servidor local mudou durante o vínculo.');
      if(pending.reactivate){
        if(tx.authority.generation!==pending.baseGeneration || tx.authority.sequence>result.sequence)
          throw fail('ENROLLMENT_BUSY','O servidor local mudou durante a reativação.');
        const backup=await exportHistory(tx.connection,id);
        await tx.connection.execute('INSERT INTO movyo_operation_reactivation_backups (restaurant_id,generation,history_json) VALUES (?,?,?)',
          [id,result.generation,JSON.stringify(backup)]);
      }
      await tx.storeAuthority({holder:pending.writer,generation:result.generation,sequence:result.sequence});
      await rows.capture(tx.connection,id,()=>importHistory(tx.connection,pending.history,{apply:true,refresh:!!pending.reactivate}),{collect:false});
    });
    write(configFile,{restaurantId:id,writer:pending.writer,token:pending.token,generation:result.generation,origin,ingressProtocol:2});
    await cloud('concluir',token,{...binding,generation:result.generation});
    try{fs.unlinkSync(pendingFile);}catch(error){if(error.code!=='ENOENT')throw error;}
    return {restart:true};
  }
  return { config,session,provision(token,id,reactivate=false){
    if(task){if(task.id!==id)throw fail('ENROLLMENT_BUSY','Outro vínculo está em andamento.');return task.promise;}
    const current={id};
    current.promise=provision(token,id,reactivate).finally(()=>{if(task===current)task=null;});task=current;return current.promise;
  }};
}

module.exports={createLocalOperationalEnrollment};
