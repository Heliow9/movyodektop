const { timingSafeEqual } = require('node:crypto');
const { exportHistory, digestHistory } = require('./operationalHistory');

const validWriter = value => typeof value==='string' && /^[a-zA-Z0-9_-]{1,64}$/.test(value) && value!=='cloud';
const validDigest = value => typeof value==='string' && /^[a-f0-9]{64}$/.test(value);
const fail = (code,message) => Object.assign(new Error(message),{code,status:409});

function normalizedOrigin(value) {
  if (!value) return null;
  let url;
  try { url=new URL(value); } catch { throw fail("INVALID_STORE_ORIGIN","Endereço local inválido."); }
  if (url.protocol!=='https:' || url.username || url.password || url.pathname!=='/' || url.search || url.hash) throw fail('INVALID_STORE_ORIGIN','Endereço local inválido.');
  return url.origin;
}

function createOperationalRegistration(pool, repository, staticCredentials) {
  async function stored(connection,id) {
    const [[row]]=await connection.execute('SELECT * FROM movyo_operation_stores WHERE restaurant_id=?',[id]);
    return row || null;
  }
  async function credential(id) {
    if(typeof id!=='string'||!/^[a-f0-9]{24}$/.test(id))return null;
    const row=await stored(pool,id);
    return row ? {writer:row.writer,tokenDigest:Buffer.from(row.token_digest,'hex'),storeOrigin:row.store_origin} : staticCredentials.get(id);
  }
  function verifyBinding(row,binding) {
    if (row.writer!==binding.writer || !timingSafeEqual(Buffer.from(row.token_digest,'hex'),Buffer.from(binding.tokenDigest,'hex'))) {
      throw fail('STORE_ALREADY_BOUND','Esta empresa já possui outro servidor local vinculado.');
    }
  }
  function binding(body) {
    if (!validWriter(body?.writer) || !validDigest(body?.tokenDigest)) throw fail('INVALID_ENROLLMENT','Identificação do servidor local inválida.');
    return {writer:body.writer,tokenDigest:body.tokenDigest,origin:normalizedOrigin(body.storeOrigin),protocol:Number(body.ingressProtocol || 0)};
  }
  return {
    async initialize() {
      await pool.query(`CREATE TABLE IF NOT EXISTS movyo_operation_stores (
        restaurant_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
        writer VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
        token_digest CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
        store_origin VARCHAR(255) NULL,
        snapshot_digest CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
        generation BIGINT UNSIGNED NOT NULL,
        completed TINYINT(1) NOT NULL DEFAULT 0,
        ingress_protocol TINYINT UNSIGNED NOT NULL DEFAULT 0
      ) ENGINE=InnoDB`);
      await pool.query(`CREATE TABLE IF NOT EXISTS movyo_operation_cloud_requests (
        restaurant_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
        writer VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
        generation BIGINT UNSIGNED NOT NULL
      ) ENGINE=InnoDB`);
      const [columns]=await pool.query("SHOW COLUMNS FROM movyo_operation_stores LIKE 'ingress_protocol'");
      if(!columns.length) await pool.query("ALTER TABLE movyo_operation_stores ADD COLUMN ingress_protocol TINYINT UNSIGNED NOT NULL DEFAULT 0");
    },
    get:credential,
    async requestCloud(id) {
      return repository.transaction(id,async tx=>{
        const state=tx.authority;
        if(state.holder==='cloud') return {status:'cloud',...state};
        const registered=await credential(id);
        if(!registered||registered.writer!==state.holder) throw fail('STORE_NOT_REGISTERED','Servidor local não registrado. É necessário recuperar as pendências antes de transferir.');
        await tx.connection.execute('INSERT INTO movyo_operation_cloud_requests (restaurant_id,writer,generation) VALUES (?,?,?) ON DUPLICATE KEY UPDATE writer=VALUES(writer),generation=VALUES(generation)',[id,state.holder,state.generation]);
        return {status:'pending',...state};
      });
    },
    async cloudRequested(scope) {
      const [[row]]=await pool.execute('SELECT generation FROM movyo_operation_cloud_requests WHERE restaurant_id=? AND writer=?',[scope.restaurantId,scope.writer]);
      return Boolean(row && Number(row.generation)===scope.generation);
    },
    async enabledFor(id) { return Boolean(await credential(id)); },
    async prepare(id,body) {
      const request=binding(body);
      if (!request.origin) throw fail('STORE_ADDRESS_REQUIRED','Configure o HTTPS local antes de ativar a operação offline.');
      if (request.protocol!==2) throw fail("UPDATE_REQUIRED","Atualize o servidor local antes de vincular a empresa.");
      if (staticCredentials.has(id)) throw fail('STORE_ALREADY_BOUND','Esta empresa já possui um servidor previamente vinculado.');
      return repository.transaction(id,async tx=>{
        const row=await stored(tx.connection,id);
        if(row){
          verifyBinding(row,request);
          if(tx.authority.holder===row.writer && tx.authority.generation===Number(row.generation))
            return {linked:true,generation:Number(row.generation),digest:row.snapshot_digest,completed:Boolean(row.completed)};
          if(body.reactivate!==true || body.previousGeneration!==Number(row.generation) ||
              tx.authority.holder!=='cloud' || tx.authority.generation!==Number(row.generation)+1)
            throw fail('STORE_REACTIVATION_REQUIRED','A loja retornou à nuvem. Uma nova importação e geração são necessárias para reativar o servidor local.');
        }
        if(tx.authority.holder!=='cloud'||(await tx.listPending()).length)throw fail('ENROLLMENT_BUSY','A empresa possui uma transferência em andamento.');
        const history=await exportHistory(tx.connection,id);
        return {linked:false,history,digest:digestHistory(history),baseGeneration:tx.authority.generation,
          sequence:tx.authority.sequence,reactivation:Boolean(row)};
      });
    },
    async confirm(id,body) {
      const request=binding(body);
      if(!request.origin)throw fail('STORE_ADDRESS_REQUIRED','Configure o HTTPS local antes de ativar a operação offline.');
      if(request.protocol!==2||!validDigest(body.digest)||staticCredentials.has(id))throw fail('INVALID_ENROLLMENT','Vínculo inválido ou já existente.');
      return repository.transaction(id,async tx=>{
        const row=await stored(tx.connection,id);
        if(row){
          verifyBinding(row,request);
          if(tx.authority.holder===row.writer && tx.authority.generation===Number(row.generation)){
            if(row.snapshot_digest!==body.digest)throw fail('HISTORY_CHANGED','O histórico preparado não corresponde ao vínculo.');
            if(body.reactivate===true && Number(row.generation)!==body.baseGeneration+1)throw fail('ENROLLMENT_BUSY','A geração do vínculo mudou.');
            return {generation:Number(row.generation),digest:row.snapshot_digest,sequence:tx.authority.sequence};
          }
          if(body.reactivate!==true || body.previousGeneration!==Number(row.generation) ||
              body.baseGeneration!==tx.authority.generation || tx.authority.generation!==Number(row.generation)+1)
            throw fail('STORE_REACTIVATION_REQUIRED','Uma nova importação é necessária para reativar o servidor local.');
        } else if(body.reactivate===true)throw fail('ENROLLMENT_NOT_FOUND','Vínculo anterior não encontrado.');
        if(tx.authority.holder!=='cloud'||(await tx.listPending()).length)throw fail('ENROLLMENT_BUSY','A empresa possui uma transferência em andamento.');
        const history=await exportHistory(tx.connection,id);
        if(digestHistory(history)!==body.digest)throw fail('HISTORY_CHANGED','O histórico mudou durante a importação. Tente novamente.');
        const next={...tx.authority,holder:request.writer,generation:tx.authority.generation+1};
        if(row){
          await tx.connection.execute('UPDATE movyo_operation_stores SET store_origin=?,snapshot_digest=?,generation=?,completed=0,ingress_protocol=? WHERE restaurant_id=?',
            [request.origin,body.digest,next.generation,request.protocol,id]);
        }else{
          await tx.connection.execute('INSERT INTO movyo_operation_stores (restaurant_id,writer,token_digest,store_origin,snapshot_digest,generation,ingress_protocol) VALUES (?,?,?,?,?,?,?)',[id,request.writer,request.tokenDigest,request.origin,body.digest,next.generation,request.protocol]);
        }
        await tx.storeAuthority(next);
        return {generation:next.generation,digest:body.digest,sequence:next.sequence};
      });
    },
    async complete(id,body) {
      const request=binding(body);
      return repository.transaction(id,async tx=>{
        const row=await stored(tx.connection,id);
        if(!row)throw fail('ENROLLMENT_NOT_FOUND','Vínculo não encontrado.');
        verifyBinding(row,request);
        if(Number(row.generation)!==body.generation||tx.authority.generation!==body.generation||tx.authority.holder!==request.writer)throw fail('ENROLLMENT_BUSY','Autoridade do servidor local mudou.');
        await tx.connection.execute('UPDATE movyo_operation_stores SET completed=1,store_origin=? WHERE restaurant_id=?',[request.origin,id]);
        return {ok:true};
      });
    },
    async updateAddress(id,writer,origin) {
      const address=normalizedOrigin(origin);
      await pool.execute('UPDATE movyo_operation_stores SET store_origin=? WHERE restaurant_id=? AND writer=?',[address,id,writer]);
      return {ok:true};
    },
  };
}

module.exports={createOperationalRegistration};
