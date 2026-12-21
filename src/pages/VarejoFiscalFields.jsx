import { Alert, MenuItem, TextField } from "@mui/material";

export const regimes = [
  ["simples", "Simples Nacional"], ["simples_hibrido", "Simples Nacional — IBS/CBS regime regular"],
  ["simples_excesso", "Simples Nacional — excesso de sublimite"], ["simples_excesso_hibrido", "Simples — excesso de sublimite, IBS/CBS regular"],
  ["lucro_real", "Lucro Real"], ["lucro_presumido", "Lucro Presumido"], ["mei", "MEI"],
  ["normal_pendente_sn","Regime normal — opção pendente Simples"],["normal_pendente_excesso","Regime normal — opção pendente excesso de sublimite"],["normal_pendente_hibrido","Regime normal — opção pendente Simples híbrido"],
];
export const regimeLabel = (value) => regimes.find(([key]) => key === value)?.[1] || "Regime ainda não configurado";
const activity = [["01","01 — Revenda e industrialização Anexo I"],["02","02 — Demais bens materiais sem ICMS"],["03","03 — Industrialização incentivada ZFM"],["04","04 — Demais bens incentivados ZFM"],["90","90 — Operações não tributáveis"]];
export { activity };
const originOptions = [["0","0 — Nacional"],["1","1 — Estrangeira, importação direta"],["2","2 — Estrangeira, adquirida no mercado interno"],["3","3 — Nacional, conteúdo importado > 40% e ≤ 70%"],["4","4 — Nacional, processos produtivos básicos"],["5","5 — Nacional, conteúdo importado ≤ 40%"],["6","6 — Estrangeira, sem similar nacional (direta)"],["7","7 — Estrangeira, sem similar nacional (interno)"],["8","8 — Nacional, conteúdo importado > 70%"]];
const csosn = ["101","102","103","201","202","203","300","400","500","900"];
const cst = ["00","02","10","15","20","30","40","41","50","51","53","60","61","70","90"];
const pisOptions = ["01","02","03","04","05","06","07","08","09","49","50","51","52","53","54","55","56","60","61","62","63","64","65","66","67","70","71","72","73","74","75","98","99"];
const pairs = (values) => values.map(value => [value,value]);
const group = (title, fields) => ({title, fields});
const field = (key,label,length,options) => ({key,label,length,options});
const rate = (key,label) => ({key,label,decimal:true});

export default function VarejoFiscalFields({ value={}, onChange, regime, tab="fiscal", disabled=false }) {
  const selected=regime || value.regime || "";
  const simple=selected.startsWith("simples") || selected==="mei";
  const standard=!simple || selected.includes("excesso");
  const regular=!simple || selected.includes("hibrido") || selected.includes("excesso");
  const inside=["simples","simples_excesso","normal_pendente_sn","normal_pendente_excesso"].includes(selected);
  function change(key,input) { onChange({...value,[key]:input}); }
  function render(desc) {
    const {key,label,length,options,decimal}=desc;
    return <TextField key={key} size="small" fullWidth disabled={disabled} label={label}
      select={Boolean(options)} value={value[key] ?? ""} onChange={(event)=>change(key,event.target.value)}
      slotProps={{htmlInput:{maxLength:length || 24, inputMode:decimal?"decimal":length?"numeric":"text"}}}>
      {options && [<MenuItem key="" value="">Selecionar</MenuItem>,...options.map(([code,name])=><MenuItem key={code} value={code}>{name}</MenuItem>)]}
    </TextField>;
  }
  const groups=tab==="fiscal"?[
    group("Classificação e identificação fiscal",[
      field("ncm","NCM",8),field("cest","CEST",7),field("cfop","CFOP de saída",4),
      field("origem","Origem da mercadoria",1,originOptions),field("codigoBeneficio","Código benefício fiscal"),
      field("indEscala","Indicador de escala",1,[["S","Sim"],["N","Não"]]),field("indTot","Soma no total da nota",1,[["1","Sim"],["0","Não"]]),
      field("gtinTributavel","GTIN tributável"),field("unidadeComercial","Unidade comercial"),field("unidadeTributavel","Unidade tributável"),rate("fatorTributavel","Fator de conversão tributável"),
    ]),
    group("ICMS",[
      ...(standard?[field("cstIcms","CST ICMS",2,pairs(cst))]:[field("csosn","CSOSN",3,pairs(csosn))]),
      field("modBC","Modalidade da base ICMS",1,pairs(["0","1","2","3"])),rate("pICMS","ICMS (%)"),rate("pRedBC","Redução da base (%)"),rate("pFCP","FCP (%)"),...(simple?[rate("pCredSN","Crédito Simples (%)")]:[]),
    ]),
    group("Substituição tributária e ICMS efetivo",[
      field("modBCST","Modalidade base ST",1,pairs(["0","1","2","3","4","5","6"])),rate("pMVAST","MVA (%)"),rate("pRedBCST","Redução base ST (%)"),rate("pICMSST","ICMS ST (%)"),rate("pFCPST","FCP ST (%)"),rate("pST","Alíquota ST retida (%)"),rate("pFCPSTRet","FCP ST retido (%)"),rate("pRedBCEfet","Redução base efetiva (%)"),rate("pICMSEfet","ICMS efetivo (%)"),
    ]),
    group("PIS, COFINS e IPI",[
      field("pis","CST PIS",2,pairs(pisOptions)),rate("pPIS","Alíquota PIS (%)"),field("cofins","CST COFINS",2,pairs(pisOptions)),rate("pCOFINS","Alíquota COFINS (%)"),field("cstIpi","CST IPI",2),field("cEnq","Enquadramento IPI",3),rate("pIPI","Alíquota IPI (%)"),
    ]),
  ]:[
    group("Classificação IBS e CBS",[
      field("cstIbsCbs","CST IBS/CBS",3),field("cClassTrib","Classificação tributária",6),
      ...((simple&&selected!=="mei"||selected.startsWith("normal_pendente"))?[field("cAtivSN","Atividade do Simples Nacional",2,activity)]:[]),
    ]),
    ...(inside?[group("Tributação no Simples Nacional",[rate("pIBSSN","Alíquota efetiva IBS (%)"),rate("pCBSSN","Alíquota efetiva CBS (%)")])]:[]),
    ...(regular?[group("Alíquotas do regime regular",[
      rate("pIBSUF","IBS estadual (%)"),rate("pIBSMun","IBS municipal (%)"),rate("pCBS","CBS (%)"),
      rate("pDifIBSUF","Diferimento IBS UF (%)"),rate("pDifIBSMun","Diferimento IBS município (%)"),rate("pDifCBS","Diferimento CBS (%)"),
      rate("pRedAliqIBSUF","Redução IBS UF (%)"),rate("pRedAliqIBSMun","Redução IBS município (%)"),rate("pRedAliqCBS","Redução CBS (%)"),
      rate("pAliqEfetIBSUF","IBS UF efetiva (%)"),rate("pAliqEfetIBSMun","IBS município efetiva (%)"),rate("pAliqEfetCBS","CBS efetiva (%)"),
      rate("pCredPresIBS","Crédito presumido IBS (%)"),rate("pCredPresCBS","Crédito presumido CBS (%)"),
    ])]:[]),
    group("Imposto Seletivo e combustíveis",[rate("pIS","Alíquota IS (%)"),field("codigoAnp","Código ANP")]),
  ];
  if(tab==="ibs"&&selected==="mei")return <Alert severity="info">O MEI possui regras específicas. O grupo IBS/CBS é dispensado conforme a NT 2026.005.</Alert>;
  return <div className="mv-retail-tax-fields">
    {!selected&&<Alert severity="warning" sx={{mb:2}}>Defina o regime em Configurações da empresa para determinar os grupos fiscais aplicáveis.</Alert>}
    {groups.map(({title,fields},index)=><details key={title} className="mv-retail-tax-group" open={index<2 || undefined}>
      <summary>{title}</summary><div className="mv-retail-fields">{fields.map(render)}</div>
    </details>)}
    {tab==="ibs"&&<p className="mv-retail-field-note">As bases de cálculo e os valores de cada tributo são apurados por documento, de acordo com a operação e sua vigência.</p>}
  </div>;
}
