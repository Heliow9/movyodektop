import { useEffect, useState } from "react";
import { Alert, Button, MenuItem, TextField } from "@mui/material";
import { api } from "../services/api";

const endpoint = "/api/restaurantes/varejo/autorizadores";
const initial = { nome: "", perfil: "supervisor", pin: "" };
const describe = { master: "Master", supervisor: "Supervisor" };
const messageFrom = (error) => error.response?.data?.mensagem || "Não foi possível salvar o código de autorização.";

export default function VarejoAutorizadores() {
  const [users, setUsers] = useState([]);
  const [form, setForm] = useState(initial);
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    api.get(endpoint, { signal: controller.signal }).then(({ data }) => setUsers(data))
      .catch((error) => { if (!controller.signal.aborted) setError(messageFrom(error)); });
    return () => controller.abort();
  }, []);

  function reset() {
    setForm(initial);
    setEditing(null);
  }

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const { data } = editing ? await api.patch(`${endpoint}/${editing.id}`, { pin: form.pin })
        : await api.post(endpoint, form);
      setUsers((current) => editing ? current.map((user) => user.id === data.id ? data : user) : [...current, data]);
      setSuccess(editing ? "PIN alterado." : `PIN cadastrado para ${data.nome}.`);
      reset();
    } catch (error) { setError(messageFrom(error)); }
    finally { setBusy(false); }
  }

  async function toggle(user) {
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const { data } = await api.patch(`${endpoint}/${user.id}`, { ativo: !user.ativo });
      setUsers((current) => current.map((user) => user.id === data.id ? data : user));
      setSuccess(data.ativo ? "Autorizador ativado." : "Autorizador desativado.");
    } catch (error) { setError(messageFrom(error)); }
    finally { setBusy(false); }
  }

  return <section aria-labelledby="varejo-autorizadores">
    <h2 id="varejo-autorizadores">PIN do Master ou Supervisor</h2>
    <p>Cadastre o código aqui. O operador informa apenas esse PIN ao autorizar um cancelamento no caixa.</p>
    {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
    {success && <Alert severity="success" sx={{ mb: 2 }}>{success}</Alert>}
    <form className="mv-retail-card mv-retail-fields" onSubmit={save}>
      <TextField size="small" label="Nome do autorizador" required disabled={busy || Boolean(editing)} value={form.nome}
        onChange={(event) => setForm({ ...form, nome: event.target.value })} />
      <TextField size="small" select label="Perfil de autorização" disabled={busy || Boolean(editing)} value={form.perfil}
        onChange={(event) => setForm({ ...form, perfil: event.target.value })}>
        {Object.entries(describe).map(([key, label]) => <MenuItem key={key} value={key}>{label}</MenuItem>)}
      </TextField>
      <TextField size="small" label={editing ? "Novo PIN" : "PIN (6 a 8 dígitos)"} required disabled={busy} type="password"
        autoComplete="new-password" slotProps={{ htmlInput: { inputMode: "numeric", maxLength: 8 } }} value={form.pin}
        onChange={(event) => setForm({ ...form, pin: event.target.value.replace(/\D/g, "") })} />
      <div className="mv-retail-form-actions"><Button variant="contained" type="submit" disabled={busy || form.pin.length < 6}>{editing ? "Salvar novo PIN" : "Cadastrar PIN"}</Button>
        {editing && <Button onClick={reset} disabled={busy}>Voltar</Button>}</div>
    </form>
    <div className="mv-retail-card mv-retail-list">
      {users.length === 0 && <p>Nenhum autorizador cadastrado.</p>}
      {users.map((user) => <div key={user.id}>
        <span><strong>{user.nome}</strong><small>{describe[user.perfil]} · {user.ativo ? "Ativo" : "Inativo"}</small></span>
        <Button onClick={() => {setEditing(user);setForm({...user,pin:""});}} disabled={busy}>Alterar PIN</Button>
        <Button onClick={() => toggle(user)} disabled={busy}>{user.ativo ? "Desativar" : "Ativar"}</Button>
      </div>)}
    </div>
  </section>;
}
