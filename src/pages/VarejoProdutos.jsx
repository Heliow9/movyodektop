import { useRef, useState } from "react";
import { Alert, Button, Chip, InputAdornment, MenuItem, TextField, Tab, Tabs } from "@mui/material";
import SearchRounded from "@mui/icons-material/SearchRounded";
import AddRounded from "@mui/icons-material/AddRounded";
import PhotoCameraOutlined from "@mui/icons-material/PhotoCameraOutlined";
import FallbackImage from "../assets/brand-mark.png";
import VarejoFiscalFields, {regimeLabel} from "./VarejoFiscalFields";
import { api } from "../services/api";
import { amountOf, errorMessage } from "./VarejoAdmin";
import VarejoEtiqueta from "./VarejoEtiqueta";
import VarejoImportarNfe from "./VarejoImportarNfe";

const endpoint = "/api/restaurantes/varejo/produtos";
const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const quantity = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 3 });
const emptyDraft = {
  nome: "", categoria: "", marca: "", sku: "", codigoBarras: "", codigoBalanca: "",
  unidadeVenda: "un", preco: "", custo: "", estoqueMinimo: "", descricao: "", fiscal:{},detalhes:{},
};
export const catalogText = (value) => String(value ?? "").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("pt-BR");
const inputValue = (value) => value == null ? "" : String(value).replace(".", ",");
const realAmount = (value) => amountOf(String(value).trim(), 2) / 100;

export default function VarejoProdutos({ products, companyConfig, onOpenSettings, onSaved, onImported }) {
  const [draft, setDraft] = useState(null);
  const [tab,setTab]=useState("general");
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [labelProduct, setLabelProduct] = useState(null);
  const [importing, setImporting] = useState(false);
  const nameInput = useRef(null);
  const weighted = draft?.unidadeVenda === "kg";
  const filtered = products.filter((product) => catalogText(
    [product.nome, product.sku, product.codigoBarras, product.codigoBalanca, product.categoria, product.marca].join(" ")
  ).includes(catalogText(query.trim())));
  const field = (key) => ({
    size: "small", fullWidth: true, disabled: busy, value: draft?.[key] ?? "",
    onChange: (event) => setDraft((current) => ({ ...current, [key]: event.target.value })),
  });

  function open(product) {
    setError("");
    setSuccess("");
    setTab("general");
    setDraft(product ? { ...emptyDraft, ...product, preco: inputValue(product.preco), custo: inputValue(product.custo),
      estoqueMinimo: product.estoqueMinimoBase ? inputValue(product.estoqueMinimoBase / (product.unidadeVenda === "kg" ? 1000 : 1)) : "",
    } : {...emptyDraft,fiscal:{regime:companyConfig?.regime||"",cAtivSN:companyConfig?.atividadeSN||"",pIBSSN:companyConfig?.aliquotaIBSSN||"",pCBSSN:companyConfig?.aliquotaCBSSN||""},detalhes:{}});
    requestAnimationFrame(() => nameInput.current?.focus());
  }

  async function save(event) {
    event.preventDefault();
    setError("");
    setSuccess("");
    if(!draft.nome.trim()){setTab("general");setError("Informe o nome do produto.");return;}
    const preco = realAmount(draft.preco);
    const custo = draft.custo.trim() ? realAmount(draft.custo) : null;
    const minimum = draft.estoqueMinimo.trim();
    const estoqueMinimoBase = minimum ? (weighted ? amountOf(minimum, 3) : /^\d{1,9}$/.test(minimum) ? Number(minimum) : NaN) : 0;
    if (!Number.isFinite(preco) || preco <= 0 || (custo !== null && !Number.isFinite(custo)) || !Number.isFinite(estoqueMinimoBase)) {
      setTab("commercial");setError("Confira o preço, o custo e o estoque mínimo.");
      return;
    }
    setBusy(true);
    try {
      const payload = {
        nome: draft.nome, categoria: draft.categoria, marca: draft.marca, sku: draft.sku, descricao: draft.descricao,
        codigoBarras: draft.codigoBarras, codigoBalanca: weighted ? draft.codigoBalanca : "",
        unidadeVenda: draft.unidadeVenda, preco, custo, estoqueMinimoBase, fiscal:{...draft.fiscal,regime:companyConfig?.regime||draft.fiscal?.regime||""},detalhes:draft.detalhes||{},
      };
      const { data } = draft.id ? await api.put(`${endpoint}/${draft.id}`, payload) : await api.post(endpoint, payload);
      onSaved(data);
      setDraft(null);
      setSuccess(`${data.nome} salvo no catálogo.`);
    } catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }

  return <section aria-labelledby="varejo-cadastro-produtos">
    <header className="mv-retail-page-heading">
      <div><h1 id="varejo-cadastro-produtos">Produtos</h1><p>Cadastre e consulte os itens do PDV.</p></div>
      <div className="mv-retail-cash-actions">
        {!draft && <Button variant="outlined" onClick={() => setImporting(true)}>Importar NF-e</Button>}
        <Button type="button" variant="contained" startIcon={<AddRounded />} onClick={() => open()} disabled={busy}>Novo produto</Button>
      </div>
    </header>
    {success && <Alert severity="success" sx={{ mb: 2 }}>{success}</Alert>}
    <div className="mv-retail-catalog">
      {draft ? <form className="mv-retail-card mv-retail-editor mv-retail-product-editor" onSubmit={save}>
        <h2>{draft.id ? "Editar produto" : "Novo produto"}</h2>
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        <div className="mv-retail-product-heading">
          <div className="mv-retail-product-image">
            <img src={draft.detalhes?.imagem || FallbackImage} alt="Imagem do produto" />
            <Button component="label" size="small" startIcon={<PhotoCameraOutlined />} disabled={busy}>
              Foto<input hidden type="file" accept="image/png,image/jpeg,image/webp" onChange={event=>{
                const file=event.target.files[0];event.target.value="";
                if(!file)return;
                if(file.size>700000){setError("Selecione uma foto de até 700 KB.");return;}
                const reader=new FileReader();reader.onload=()=>setDraft(old=>({...old,detalhes:{...old.detalhes,imagem:reader.result}}));reader.readAsDataURL(file);
              }}/>
            </Button>
          </div>
          <div><strong>{draft.nome||"Novo produto"}</strong><small>{draft.sku||draft.codigoBarras||"Identificação comercial"}</small>
            <Chip size="small" label={regimeLabel(companyConfig?.regime)} variant="outlined" sx={{mt:1}} />
            {!companyConfig?.regime&&<Button size="small" onClick={onOpenSettings}>Definir regime</Button>}
          </div>
        </div>
        <Tabs value={tab} onChange={(_,value)=>setTab(value)} variant="scrollable" scrollButtons="auto" sx={{mb:3,borderBottom:"1px solid #d9e3e9"}}>
          <Tab value="general" label="Geral"/><Tab value="commercial" label="Comercial"/><Tab value="stock" label="Estoque"/>
          <Tab value="fiscal" label="Fiscal"/><Tab value="ibs" label="IBS e CBS"/><Tab value="suppliers" label="Fornecedores"/>
        </Tabs>
        {tab==="general"&&<fieldset className="mv-retail-form-group"><legend>Identificação comercial</legend>
          <div className="mv-retail-fields mv-retail-fields-paired">
            <TextField label="Nome do produto" required inputRef={nameInput} className="mv-retail-field-wide" {...field("nome")} />
            <TextField label="Categoria" {...field("categoria")} /><TextField label="Marca" {...field("marca")} />
            <TextField label="SKU / código interno" {...field("sku")} /><TextField label="Código de barras" slotProps={{htmlInput:{inputMode:"numeric",maxLength:32}}} {...field("codigoBarras")}/>
            <TextField label="Descrição" className="mv-retail-field-wide" multiline minRows={2} slotProps={{htmlInput:{maxLength:500}}} {...field("descricao")}/>
          </div>
        </fieldset>}
        {tab==="commercial"&&<fieldset className="mv-retail-form-group"><legend>Venda e formação de preço</legend>
          <div className="mv-retail-fields mv-retail-fields-paired">
            <TextField label="Unidade de venda" select {...field("unidadeVenda")}><MenuItem value="un">Por unidade</MenuItem><MenuItem value="kg">Por kg</MenuItem></TextField>
            <TextField label={weighted?"Custo por kg":"Custo unitário"} {...field("custo")}/>
            <TextField label={weighted?"Preço por kg":"Preço unitário"} required {...field("preco")}/>
            <TextField label="Margem bruta (%)" value={realAmount(draft.preco)>0&&Number.isFinite(realAmount(draft.custo))?((realAmount(draft.preco)-realAmount(draft.custo))/realAmount(draft.preco)*100).toFixed(2):""} slotProps={{input:{readOnly:true}}} size="small"/>
            {weighted&&<TextField label="PLU da balança" helperText="Código de 5 dígitos da etiqueta de peso." {...field("codigoBalanca")} slotProps={{htmlInput:{inputMode:"numeric",maxLength:5}}}/>}
          </div>
        </fieldset>}
        {tab==="stock"&&<fieldset className="mv-retail-form-group"><legend>Controle de estoque</legend>
          <div className="mv-retail-fields mv-retail-fields-paired">
            <TextField label={weighted?"Estoque mínimo (kg)":"Estoque mínimo (un.)"} {...field("estoqueMinimo")}/>
            <TextField label="Estoque máximo" size="small" value={draft.detalhes?.estoqueMaximo||""} onChange={e=>setDraft(old=>({...old,detalhes:{...old.detalhes,estoqueMaximo:e.target.value}}))}/>
            {["localizacao","validadeDias","controlaLote","controlaValidade"].map((key,i)=><TextField key={key} size="small" label={["Localização / prateleira","Validade padrão (dias)","Controla lote","Controla validade"][i]}
              select={i>1} value={draft.detalhes?.[key]||""} onChange={e=>setDraft(old=>({...old,detalhes:{...old.detalhes,[key]:e.target.value}}))}>
              {i>1&&["","Sim","Não"].map(v=><MenuItem key={v} value={v}>{v||"Selecionar"}</MenuItem>)}
            </TextField>)}
          </div>
        </fieldset>}
        {["fiscal","ibs"].includes(tab)&&<VarejoFiscalFields tab={tab} regime={companyConfig?.regime} value={draft.fiscal||{}} disabled={busy}
          onChange={fiscal=>setDraft(old=>({...old,fiscal}))}/>}
        {tab==="suppliers"&&<div>
          <h2>Fornecedores vinculados</h2>
          {!(draft.fornecedores||[]).length&&<p className="mv-retail-field-note">Vincule o produto pela importação de uma NF-e ou entrada em Compras.</p>}
          {(draft.fornecedores||[]).map((supplier,index)=><details key={supplier.documento+supplier.codigo+index} className="mv-retail-tax-group">
            <summary>{supplier.documento} · Código {supplier.codigo}</summary>
            <p>NF-e {supplier.chaveNfe}</p>
            {supplier.fiscalEntrada&&<div className="mv-retail-entry-data">
              <strong>Tributação da entrada</strong>
              {Object.entries(supplier.fiscalEntrada.imposto||{}).map(([key,val])=><details key={key}><summary>{key}</summary><pre>{JSON.stringify(val,null,2)}</pre></details>)}
            </div>}
          </details>)}
        </div>}
        <div className="mv-retail-form-actions">
          <Button variant="outlined" onClick={() => setDraft(null)} disabled={busy}>Cancelar</Button>
          <Button type="submit" variant="contained" disabled={busy}>{busy ? "Salvando…" : "Salvar produto"}</Button>
        </div>
      </form> : <div className="mv-retail-card mv-retail-catalog-list">
        <header className="mv-retail-list-heading"><h2>Catálogo</h2><span>{filtered.length} de {products.length}</span></header>
        <TextField fullWidth size="small" label="Buscar no catálogo" value={query} onChange={(event) => setQuery(event.target.value)}
          slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchRounded fontSize="small" /></InputAdornment> } }} />
        <div className="mv-retail-catalog-rows">
          {filtered.map((product) => <article key={product.id} className="mv-retail-catalog-row">
            <div className="mv-retail-catalog-identity"><img src={product.detalhes?.imagem||FallbackImage} alt="" /><div><strong>{product.nome}</strong><small>{[product.categoria, product.marca, product.sku && `SKU ${product.sku}`,
              product.codigoBarras, product.codigoBalanca && `PLU ${product.codigoBalanca}`].filter(Boolean).join(" · ") || "Sem identificador"}</small><small>{product.fiscal?.ncm? `NCM ${product.fiscal.ncm}${!product.fiscal.cfop?" · Revisar saída":""}` : "Fiscal pendente"}</small></div></div>
            <Chip label={product.unidadeVenda === "kg" ? "Peso" : "Unidade"} size="small" variant="outlined" />
            <div className="mv-retail-catalog-value"><strong>{money.format(product.preco)} / {product.unidadeVenda}</strong>
              <small>{quantity.format(product.quantidadeBase / (product.unidadeVenda === "kg" ? 1000 : 1))} {product.unidadeVenda} em estoque</small></div>
            <div className="mv-retail-cash-actions">
              <Button aria-label={`Editar ${product.nome}`} onClick={() => open(product)} disabled={busy}>Editar</Button>
              <Button aria-label={`Etiqueta de ${product.nome}`} onClick={() => setLabelProduct(product)}>Etiqueta</Button>
            </div>
          </article>)}
          {!filtered.length && <p className="mv-retail-empty">{products.length ? "Nenhum produto corresponde à busca." : "Nenhum produto cadastrado."}</p>}
        </div>
      </div>}
    </div>
    {labelProduct && <VarejoEtiqueta product={labelProduct} onClose={() => setLabelProduct(null)} />}
    {importing && <VarejoImportarNfe products={products} companyConfig={companyConfig} onImported={onImported} onClose={() => setImporting(false)} />}
  </section>;
}
