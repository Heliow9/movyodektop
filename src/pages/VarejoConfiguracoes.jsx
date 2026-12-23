import { useEffect,useState } from "react";
import { Alert,Button,Chip,FormControlLabel,Switch,MenuItem,Tab,Tabs,TextField } from "@mui/material";
import StorefrontOutlined from "@mui/icons-material/StorefrontOutlined";
import ReceiptLongOutlined from "@mui/icons-material/ReceiptLongOutlined";
import PrintOutlined from "@mui/icons-material/PrintOutlined";
import { api } from "../services/api";
import { errorMessage } from "./VarejoAdmin";
import { regimes,regimeLabel,activity } from "./VarejoFiscalFields";
import ConfigurarServidorLocal from "../components/ConfigurarServidorLocal";

export const configEndpoint="/api/restaurantes/varejo/configuracoes";
const essentialFields=new Set(["cnpj","razaoSocial","ie","cep","logradouro","numero","bairro","municipio","codigoMunicipio","uf"]);
const companyFields=[["cnpj","CNPJ"],["razaoSocial","Razão social"],["nomeFantasia","Nome fantasia"],["ie","Inscrição estadual"],["im","Inscrição municipal"],["cep","CEP"],["logradouro","Logradouro (rua ou avenida)"],["numero","Número"],["complemento","Complemento"],["bairro","Bairro"],["municipio","Município"],["codigoMunicipio","Código IBGE"],["uf","UF"]];
export default function VarejoConfiguracoes({ empresa,config,onSaved,onPrinter,onScale }){
  const [draft,setDraft]=useState(config||{});
  const [tab,setTab]=useState("empresa");
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState(null);
  useEffect(()=>{if(config)setDraft(config);},[config]);
  const change=(key,value)=>setDraft(old=>({...old,[key]:value}));
  const input=(key,label,options,props={})=><TextField key={key} fullWidth size="small" label={label} select={Boolean(options)}
    value={draft[key]??""} onChange={e=>change(key,e.target.value)} disabled={busy} {...props}>
    {options&&[<MenuItem key="" value="">Selecionar</MenuItem>,...options.map(([code,name])=><MenuItem key={code} value={code}>{name}</MenuItem>)]}
  </TextField>;
  async function save(e){
    e.preventDefault();setBusy(true);setNotice(null);
    try{const {data}=await api.put(configEndpoint,draft);onSaved(data);setNotice({type:"success",text:"Configurações da empresa salvas."});}
    catch(error){setNotice({type:"error",text:errorMessage(error)});}finally{setBusy(false);}
  }
  const isSimple=draft.regime?.startsWith("simples")||draft.regime?.startsWith("normal_pendente");
  return <section className="mv-retail-settings">
    <header className="mv-retail-page-heading"><div><h1>Configurações do Varejo</h1><p>Dados da empresa, parâmetros fiscais e equipamentos do PDV.</p></div><Chip label={regimeLabel(config?.regime)} color={config?.regime?"success":"default"} variant="outlined" /></header>
    <div className="mv-retail-card mv-retail-editor">
      <Tabs value={tab} onChange={(_,v)=>setTab(v)} variant="scrollable" scrollButtons="auto" sx={{mb:3,borderBottom:"1px solid #d9e3e9"}}>
        <Tab value="empresa" icon={<StorefrontOutlined fontSize="small"/>} iconPosition="start" label="Empresa" />
        <Tab value="fiscal" icon={<ReceiptLongOutlined fontSize="small"/>} iconPosition="start" label="Regime e fiscal" />
        <Tab value="pdv" icon={<PrintOutlined fontSize="small"/>} iconPosition="start" label="PDV e equipamentos" />
      </Tabs>
      {notice&&<Alert severity={notice.type} sx={{mb:2}}>{notice.text}</Alert>}
      {tab==="pdv"?<><h2>Equipamentos deste terminal</h2><div className="mv-retail-cash-actions"><Button variant="outlined" onClick={onPrinter}>Configurar impressora</Button><Button variant="outlined" onClick={onScale}>Configurar balança</Button></div>
        <h2 style={{marginTop:24}}>Licença do servidor</h2><div className="mv-retail-fields"><TextField size="small" label="Vencimento da licença" value={config?.licenca?.expiresAt?new Date(config.licenca.expiresAt).toLocaleDateString("pt-BR"):"Consultar licença"} slotProps={{input:{readOnly:true}}}/><TextField size="small" label="Operação local até" value={config?.licenca?.deadline?new Date(config.licenca.deadline).toLocaleString("pt-BR"):"Consultar licença"} slotProps={{input:{readOnly:true}}}/></div><h2 style={{marginTop:24}}>Instalação e rede local</h2><ConfigurarServidorLocal segmento={empresa.segmento||"mercado"} /></>:<form onSubmit={save}>
        {tab==="empresa"?<fieldset className="mv-retail-form-group"><legend>Identificação e endereço do emitente</legend><div className="mv-retail-fields">{companyFields.map(([key,label])=>input(key,label,null,{required:essentialFields.has(key),error:essentialFields.has(key)&&!String(draft[key]||"").trim(),helperText:essentialFields.has(key)&&!String(draft[key]||"").trim()?"Necessário para emitir NFC-e.":undefined}))}</div></fieldset>:<>
          <fieldset className="mv-retail-form-group"><legend>Enquadramento</legend><div className="mv-retail-fields">
            {input("regime","Regime tributário",regimes,{required:true})}
            {input("vigencia","Vigência",null,{type:"date",slotProps:{inputLabel:{shrink:true}}})}
            <TextField fullWidth size="small" label="CRT do emitente" value={draft.regime==="mei"?"4":draft.regime?.startsWith("simples_excesso")?"2":draft.regime?.startsWith("simples")?"1":draft.regime?"3":""} slotProps={{input:{readOnly:true}}}/>
            <TextField fullWidth size="small" label="Regime IBS/CBS (tag)" value={draft.regime?.startsWith("simples")&&draft.regime.endsWith("hibrido")?"1":({normal_pendente_sn:"2",normal_pendente_excesso:"3",normal_pendente_hibrido:"4"})[draft.regime]||"Quando aplicável"} slotProps={{input:{readOnly:true}}}/>
            {isSimple&&input("atividadeSN","Atividade do Simples padrão",activity)}
            {isSimple&&!draft.regime?.includes("hibrido")&&input("aliquotaIBSSN","IBS efetivo padrão (%)")}
            {isSimple&&!draft.regime?.includes("hibrido")&&input("aliquotaCBSSN","CBS efetiva padrão (%)")}
          </div></fieldset>
          <fieldset className="mv-retail-form-group"><legend>Documentos fiscais</legend>
            <FormControlLabel control={<Switch checked={draft.emitirNfceAutomaticamente===true} disabled={busy} onChange={e=>change("emitirNfceAutomaticamente",e.target.checked)} />} label="Emitir NFC-e e imprimir automaticamente ao finalizar a venda" />
            <div className="mv-retail-fields">
            {input("ambiente","Ambiente desejado",[["homologacao","Homologação"],["producao","Produção"]])}
            {input("serieNfce","Série NFC-e (65)")}{input("serieNfe","Série NF-e (55)")}
          </div></fieldset>
          <fieldset className="mv-retail-form-group"><legend>Importação de produtos</legend><div className="mv-retail-fields">
            {input("margemPadrao","Acréscimo sobre custo (%)",null,{helperText:"Ex.: custo de R$ 10,00 + 30% = preço sugerido de R$ 13,00. Usado na importação de NF-e."})}
          </div></fieldset>
          <Alert severity="info">Os parâmetros orientam o cadastro conforme o regime da empresa. A autorização fiscal de cada regime depende da homologação da integração.</Alert>
        </>}
        <div className="mv-retail-form-actions" style={{marginTop:20}}><Button variant="contained" type="submit" disabled={busy}>{busy?"Salvando…":"Salvar configurações"}</Button></div>
      </form>}
    </div>
  </section>;
}
