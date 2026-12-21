import { useEffect, useState } from "react";
import { Alert, Button, MenuItem, TextField } from "@mui/material";
import { api } from "../services/api";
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
  const [token, setToken] = useState("");
  const [stored, setStored] = useState(false);
  const [busy, setBusy] = useState(true);
  const [notice, setNotice] = useState(null);

  function loadForm(data) {
    setIssuer(Object.fromEntries(fields.map(([key]) => [key, data.emitente?.[key] ?? ""])));
    setStored(data.tokenCadastrado);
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
      const { data } = await api.put(base + "/smartdfe", { emitente:issuer, ...(token && { token }) });
      loadForm(data);
      setNotice({ text:data.tokenCadastrado ? "Configuração salva para emissão em homologação." :
        "Dados do emitente salvos. Cadastre o token quando a Elgin liberar." });
      onSaved();
    } catch (error) {
      setNotice({ error:true, text:errorMessage(error) });
    } finally {
      setToken("");
      setBusy(false);
    }
  }

  return <form className="mv-retail-card mv-retail-editor" onSubmit={save}>
    <h2>Elgin SmartDFe</h2>
    <Alert severity="info">Ambiente de homologação. Cadastre o certificado A1 da empresa no portal Veraciti.</Alert>
    {notice && <Alert severity={notice.error ? "error" : "success"} sx={{ mt: 1 }}>{notice.text}</Alert>}
    <div className="mv-retail-fields" style={{ marginTop: 16 }}>
      <TextField type="password" size="small" label="Token SmartDFe de homologação" autoComplete="new-password"
        disabled={busy} value={token} onChange={(event) => setToken(event.target.value)}
        inputProps={{ maxLength:512 }}
        helperText={stored ? "Token cadastrado. Deixe em branco para manter o atual." : "A série da NFC-e vem da credencial SmartDFe."} />
    </div>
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
