import { useEffect, useState } from "react";
import { Alert, Button, MenuItem, TextField, FormControlLabel, Switch } from "@mui/material";
import { api } from "../services/api";
import { regimes } from "./VarejoFiscalFields";
import { errorMessage } from "./VarejoAdmin";

const fields = [
  ["cnpj", "CNPJ do emitente", 14],
  ["ie", "Inscrição estadual", 14],
  ["razaoSocial", "Razão social"],
  ["logradouro", "Logradouro"],
  ["numero", "Número"],
  ["bairro", "Bairro"],
  ["municipio", "Município"],
  ["codigoMunicipio", "Código IBGE do município", 7],
  ["uf", "UF"],
  ["cep", "CEP", 8],
];
const ufs = "AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO".split(" ");

export default function RestauranteSmartDfe({ base, onSaved }) {
  const [issuer, setIssuer] = useState({});
  const [serie,setSerie] = useState("1");
  const [automatic,setAutomatic] = useState(false);
  const [busy, setBusy] = useState(true);
  const [notice, setNotice] = useState(null);

  function loadForm(data) {
    setIssuer({...Object.fromEntries(fields.map(([key]) => [key, data.emitente?.[key] ?? ""])),regime:data.emitente?.regime || "simples"});
    setSerie(String(data.serie === "" || data.serie == null ? "1" : data.serie));
    setAutomatic(data.emitirNfceAutomaticamente === true);
  }

  useEffect(() => {
    const controller = new AbortController();
    api.get(base + "/smartdfe", { signal:controller.signal })
      .then(({ data }) => loadForm(data))
      .catch((error) => { if (!controller.signal.aborted) setNotice({ error:true, text:errorMessage(error) }); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [base]);

  async function save(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const { data } = await api.put(base + "/smartdfe", { emitente:issuer, native:true, serie, emitirNfceAutomaticamente:automatic, ambiente:"homologacao" });
      loadForm(data);
      setNotice({ text:"Dados do emitente salvos." });
      onSaved();
    } catch (error) {
      setNotice({ error:true, text:errorMessage(error) });
    } finally {
      setBusy(false);
    }
  }

  const regimeSupported = ["simples", "mei", "lucro_real", "lucro_presumido"].includes(issuer.regime || "simples");
  return <form className="mv-retail-card mv-retail-editor" onSubmit={save}>
    <h2>Elgin SmartDFe</h2>
    <Alert severity="info">Conecte o SmartDFe instalado no terminal. O certificado e a ativação são gerenciados pela Elgin.</Alert>
    {notice && <Alert severity={notice.error ? "error" : "success"} sx={{ mt: 1 }}>{notice.text}</Alert>}
    <h2>Emissão fiscal</h2>
    <div className="mv-retail-fields">
      <TextField select size="small" label="Regime tributário" value={issuer.regime || "simples"} onChange={e=>{const regime=e.target.value;setIssuer(previous=>({...previous,regime}));if(!["simples","mei","lucro_real","lucro_presumido"].includes(regime))setAutomatic(false);}}>
        {regimes.map(([value,label])=><MenuItem key={value} value={value}>{label}</MenuItem>)}
      </TextField>
      <TextField size="small" label="Série NFC-e" value={serie} onChange={e=>setSerie(e.target.value.replace(/\D/g,"").slice(0,3))}/>
    </div>
    <FormControlLabel control={<Switch checked={automatic} onChange={e=>setAutomatic(e.target.checked)} disabled={busy||!regimeSupported}/>} label="Emitir NFC-e e imprimir automaticamente ao quitar o pedido de balcão"/>
    {!regimeSupported && <Alert severity="warning">A emissão deste regime aguarda homologação dos grupos fiscais do XML. O cadastro pode ser salvo.</Alert>}
    {["simples","lucro_real","lucro_presumido"].includes(issuer.regime) && <Alert severity="info">
      {issuer.regime==="simples"?"Cadastre a atividade e as alíquotas efetivas de IBS/CBS de cada produto, conforme o enquadramento fiscal.":"Cadastre CST de ICMS, PIS/COFINS e classificação e alíquotas de IBS/CBS de cada produto. O XML calcula os valores por venda."}
    </Alert>}
    <h2>Dados do emitente</h2>
    <p>Confira a razão social e os demais dados do cadastro da empresa. Complete os campos em branco antes de salvar.</p>
    <div className="mv-retail-fields">
      {fields.map(([key, label, digits]) => <TextField key={key} size="small" required label={label}
        select={key === "uf"} value={issuer[key] || ""} disabled={busy}
        inputProps={digits ? { inputMode:"numeric", maxLength:digits } : undefined}
        onChange={(event) => {
          const value = digits ? event.target.value.replace(/\D/g,"").slice(0,digits) : event.target.value;
          setIssuer((previous) => ({ ...previous, [key]:value }));
        }}>{key === "uf" ? ufs.map((uf) => <MenuItem key={uf} value={uf}>{uf}</MenuItem>) : undefined}</TextField>)}
    </div>
    <div className="mv-retail-form-actions">
      <Button type="submit" variant="contained" disabled={busy}>Salvar configuração</Button>
    </div>
  </form>;
}
