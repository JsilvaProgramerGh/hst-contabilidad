"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import {
  emptyDestination, emptyItem, emptySender, emptyVehicle, extractionPrompt,
  guideHeaders, newGuide, parseGuideItems, populatedItems, validateGuide,
  type Guide, type GuideItem, type Sender,
} from "@/lib/delivery-guide";
import { loadQuoteImage } from "@/lib/pdf/quote-images";
import { generateDeliveryGuide } from "@/lib/pdf/deliveryGuidePdf";
import { emptyGuideLibrary, libraryEntries, type GuideLibrary as Library } from "@/lib/guide-library";
import { readGuideInvoiceXML } from "@/lib/guide-invoice-xml";
import { supabaseBrowser } from "@/lib/supabase-browser";

const storageKey = "hst.delivery-guides.v1";
const emptyLibrary = emptyGuideLibrary;
async function cloudLibrary():Promise<Library>{const r=await fetch('/api/delivery-guides',{cache:'no-store'});const body=await r.json();if(!r.ok)throw new Error(body.error);return body.library;}
async function sendEntries(body:object){const r=await fetch('/api/delivery-guides',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});const data=await r.json();if(!r.ok)throw new Error(data.error);return data;}
function cacheLibrary(lib:Library){try{localStorage.setItem(storageKey,JSON.stringify({...lib,cloudSynced:true}));}catch{/* Cloud is authoritative even if this device has no storage space. */}}
const field = "w-full rounded-lg border border-slate-600 bg-slate-950 p-2 text-slate-100";
const button = "rounded-lg border border-slate-600 bg-slate-800 px-3 py-2 text-sm font-semibold text-slate-100 disabled:opacity-50";
const primary = "rounded-lg bg-teal-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50";
const card = "grid gap-3 rounded-xl border border-slate-700 bg-slate-900 p-4";
const grid = "grid gap-3 sm:grid-cols-2";
const plateKey = (plate: string) => plate.toUpperCase().replace(/[^A-Z0-9]/g, "");
const companyKey = (company: string) => company.trim().normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

function Input({ label, value, onChange, type = "text", list }: {
  label: string; value: string; onChange: (value: string) => void; type?: string; list?: string;
}) {
  return <label className="grid gap-1 text-sm">{label}
    <input className={field} type={type} list={list} value={value} onChange={(event) => onChange(event.target.value)} />
  </label>;
}

export default function DeliveryGuidesPage() {
  const [library, setLibrary] = useState<Library>(emptyLibrary);
  const [hst, setHst] = useState<Sender>(emptySender);
  const [guide, setGuide] = useState(() => newGuide(emptySender));
  const [ready, setReady] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [pasteOpen, setPasteOpen] = useState(false);
  const [paste, setPaste] = useState("");
  const [preview, setPreview] = useState<ReturnType<typeof parseGuideItems> | null>(null);
  const [working, setWorking] = useState(false);
  const [logoLoading, setLogoLoading] = useState(false);
  const [logoError, setLogoError] = useState("");
  const logoRequest = useRef(0);
  const saving = useRef(false);
  const [xmlBusy,setXMLBusy]=useState(false);
  const dirty = useRef(false);
  const signing = useRef(false);
  const [signatureDraft, setSignatureDraft] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let active = true;
    async function initialize() {
      try {
        let raw:string|null=null;try{raw=localStorage.getItem(storageKey);}catch{/* Browser storage is optional; continue with Supabase. */}
        if(raw){
          const saved:Library&{cloudSynced?:boolean}=JSON.parse(raw);
          try{if(!localStorage.getItem(`${storageKey}.backup`))localStorage.setItem(`${storageKey}.backup`,raw);}catch{/* Keep the original until the import succeeds. */}
          if(!saved.cloudSynced){for(const entry of libraryEntries(saved))await sendEntries({legacy:true,floor:saved.sequence||0,entries:[entry]});}
        }
        const saved=await cloudLibrary();if(!active)return;
        setLibrary(saved);cacheLibrary(saved);
        if(saved.hst&&!dirty.current)setGuide(newGuide(saved.hst));
        setReady(true);
      } catch(e) { if(active)setError(e instanceof Error?e.message:'No se pudo sincronizar el historial. Los datos locales se conservan.'); }
      try {
        const { data, error } = await supabaseBrowser().from("quote_company_profile")
          .select("name,ruc,email,address,city,logo_url").eq("id", "default").maybeSingle();
        if (!active || error || !data) return;
        const profile = {
          name: data.name ?? "", ruc: data.ruc ?? "",
          email: (data.email ?? "").replace(/^correo\s*:\s*|^email\s*:\s*/i, ""),
          origin: [data.address, data.city].filter(Boolean).join(", "), logo: data.logo_url ?? "",
        };
        setHst(profile);
        if (!dirty.current) setGuide((current) => current.brand === "hst" && !current.sender.name ? { ...current, sender: profile } : current);
      } catch { /* Manual entry remains available. */ }
    }
    void initialize();
    return () => { active = false; };
  }, []);

  function patch(fields: Partial<Guide>) {
    dirty.current = true;
    setGuide((current) => ({ ...current, ...fields }));
  }

  async function refresh(){if(!ready){window.location.reload();return;}try{setError('');const next=await cloudLibrary();setLibrary(next);cacheLibrary(next);setReady(true);}catch(e){setError(e instanceof Error?e.message:'No se pudo sincronizar.');}}
  useEffect(()=>{if(!ready)return;const focus=()=>{void cloudLibrary().then(next=>{setLibrary(next);cacheLibrary(next);}).catch(()=>{});};window.addEventListener('focus',focus);return()=>window.removeEventListener('focus',focus);},[ready]);
  async function store(update: (current: Library) => Library) {
    if(saving.current)return null;saving.current=true;setWorking(true);setError('');
    try {
      const next=update(library),before=libraryEntries(library),after=libraryEntries(next);
      const entries=after.filter(e=>!before.some(old=>old.kind===e.kind&&old.key===e.key&&JSON.stringify(old.payload)===JSON.stringify(e.payload)));
      const result=await sendEntries({entries});
      const saved=await cloudLibrary();setLibrary(saved);cacheLibrary(saved);
      return {...saved,guides:saved.guides,applied:result.entries};
    } catch(e) {setError(e instanceof Error?e.message:'No se pudo guardar en Supabase. Reintenta: no se generó un número local.');return null;}
    finally{saving.current=false;setWorking(false);}
  }

  function cancelLogoRead() {
    logoRequest.current++;
    setLogoLoading(false);
    setLogoError("");
  }

  function updateLogo(logo: string) {
    cancelLogoRead();
    dirty.current = true;
    setGuide((current) => ({ ...current, sender: { ...current.sender, logo } }));
  }

  async function readLogo(file: File) {
    cancelLogoRead();
    if (!["image/png", "image/jpeg", "image/webp", "image/gif", "image/bmp", "image/x-ms-bmp"].includes(file.type) ||
        !file.size || file.size > 10 * 1024 * 1024) {
      setLogoError("Elige una imagen PNG, JPG, WebP, GIF o BMP de hasta 10 MB.");
      return;
    }
    const request = logoRequest.current;
    dirty.current = true;
    setLogoLoading(true);
    const source = URL.createObjectURL(file);
    try {
      const logo = await loadQuoteImage(source, 384);
      if (request !== logoRequest.current) return;
      if (!logo) {
        setLogoError("No se pudo leer la imagen.");
        return;
      }
      setGuide((current) => ({ ...current, sender: { ...current.sender, logo } }));
    } finally {
      URL.revokeObjectURL(source);
      if (request === logoRequest.current) setLogoLoading(false);
    }
  }

  function selectSender(value: string) {
    cancelLogoRead();
    if (value === "add") {
      patch({ brand: `custom-${crypto.randomUUID()}`, sender: { ...emptySender } });
      return;
    }
    const custom = library.customSenders?.find(({ id }) => id === value);
    if (custom) patch({ brand: custom.id, sender: { ...custom.sender } });
    else if (value === "hst") patch({ brand: "hst", sender: { ...(library.hst ?? hst) } });
    else if (value === "agrosilva") patch({ brand: "agrosilva", sender: { ...library.agro } });
  }

  async function saveSenderProfile() {
    const { brand, sender } = guide;
    if (!sender.name.trim()) return;
    const profile = { ...sender, name: sender.name.trim() };
    if (await store((current) => {
      if (brand === "hst") return { ...current, hst: profile };
      if (brand === "agrosilva") return { ...current, agro: profile };
      const customSenders = current.customSenders ?? [];
      const existing = customSenders.some(({ id }) => id === brand);
      return {
        ...current, customSenders: existing
          ? customSenders.map((entry) => entry.id === brand ? { id: brand, sender: profile } : entry)
          : [...customSenders, { id: brand, sender: profile }],
      };
    })) setMessage("Perfil del remitente guardado.");
  }

  async function saveGuide():Promise<Guide|null> {
    const problem=validateGuide(guide);if(problem){setError(problem);return null;}
    const pending={...guide,id:guide.id||crypto.randomUUID()};setGuide(pending);
    const next=await store(current=>({...current,guides:[pending,...current.guides.filter(row=>row.id!==pending.id)]}));
    const saved=next?.guides.find(row=>row.id===pending.id);
    if(saved){setGuide(saved);dirty.current=false;setMessage(`Guía ${saved.number} guardada en Supabase y disponible en tus dispositivos.`);return saved;}
    return null;
  }

  function open(next: Guide) {
    if (dirty.current && !window.confirm("¿Descartar los cambios sin guardar?")) return;
    cancelLogoRead();
    setGuide(next);
    dirty.current = Boolean(next.id);
    setSignatureDraft(false);
    canvas.current?.getContext("2d")?.clearRect(0, 0, 640, 180);
    setPasteOpen(false);
    setPaste("");
    setPreview(null);
    setMessage("");
    setError("");
  }

  async function download() {
    const problem = validateGuide(guide);
    if (problem) { setError(problem); return; }
    setWorking(true);
    setError("");
    try {
      const saved=await saveGuide();if(!saved)return;setWorking(true);
      const logo = saved.sender.logo ? await loadQuoteImage(saved.sender.logo) : null;
      generateDeliveryGuide(saved, logo).save(`${saved.number}.pdf`);
    } catch {
      setError("No se pudo generar el PDF.");
    } finally { setWorking(false); }
  }

  function stroke(event: PointerEvent<HTMLCanvasElement>, start = false) {
    if (!start && !signing.current) return;
    const element = event.currentTarget;
    const context = element.getContext("2d");
    if (!context) return;
    const bounds = element.getBoundingClientRect();
    const x = (event.clientX - bounds.left) * element.width / bounds.width;
    const y = (event.clientY - bounds.top) * element.height / bounds.height;
    if (start) {
      signing.current = true;
      element.setPointerCapture(event.pointerId);
      context.lineWidth = 3;
      context.lineCap = "round";
      context.strokeStyle = "#152235";
      context.beginPath();
      context.moveTo(x, y);
    }
    context.lineTo(x, y);
    context.stroke();
  }

  function finishSignature() {
    if (!signing.current || !canvas.current) return;
    signing.current = false;
    dirty.current = true;
    setSignatureDraft(true);
  }

  function setItem(index: number, key: keyof GuideItem, value: string) {
    patch({ items: guide.items.map((item, i) => i === index ? { ...item, [key]: value } : item) });
  }

  return (
    <main className="mx-auto grid max-w-6xl gap-4 p-4 text-slate-100 sm:p-8"><fieldset disabled={working} className="contents">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div><Link href="/" className="text-sm text-sky-300">Volver a contabilidad</Link>
          <h1 className="text-3xl font-bold">Guías de entrega</h1>
          <p className="text-sm text-slate-300">Constancia de entrega de mercadería.</p>
        </div>
        <button type="button" className={button} onClick={() => open(newGuide(library.hst ?? hst))}>Nueva guía</button>
      </header>
      <div className="flex flex-wrap items-center gap-3 text-sm text-slate-300"><span>{ready?"Conectado a Supabase · Historial y numeración compartidos":"Conectando con Supabase…"}</span><button type="button" className={button} disabled={working} onClick={()=>void refresh()}>Actualizar historial y destinos</button></div>
      <details className={card}>
        <summary className="cursor-pointer font-semibold">Historial sincronizado ({library.guides.length})</summary>
        {library.guides.map((row) => <button key={row.id} type="button" className={button} onClick={() => open(row)}>
          {row.number} · {row.destination.company} · {row.deliveryDate}{row.previousNumber?` · Antes ${row.previousNumber} en otro dispositivo`:''}
        </button>)}
      </details>

      <section className={card}>
        <h2 className="text-lg font-semibold">Despacho y transporte {guide.number && `· ${guide.number}`}</h2>
        <div className={grid}>
          <label className="grid gap-1 text-sm">Perfil del remitente
            <select className={field} value={guide.brand} onChange={(event) => selectSender(event.target.value)}>
              <option value="hst">HST Global Store</option>
              <option value="agrosilva">Agrosilva</option>
              {library.customSenders?.map(({ id, sender }) => <option key={id} value={id}>{sender.name}</option>)}
              {guide.brand.startsWith("custom-") && !library.customSenders?.some(({ id }) => id === guide.brand) &&
                <option value={guide.brand}>{guide.sender.name || "Nuevo remitente"}</option>}
              <option value="add">Agregar otro remitente</option>
            </select>
          </label>
          {([["name", "Remitente"], ["ruc", "RUC del remitente"], ["email", "Correo del remitente"],
            ["origin", "Punto de partida"]] as const).map(([key, label]) =>
            <Input key={key} label={label} value={guide.sender[key]} onChange={(value) => patch({ sender: { ...guide.sender, [key]: value } })} />)}
          <div className="grid gap-2 sm:col-span-2 sm:grid-cols-2">
            <Input label="URL del logo" value={guide.sender.logo.startsWith("data:image/") ? "" : guide.sender.logo} onChange={updateLogo} />
            <label className="grid gap-1 text-sm">Subir logo desde este equipo
              <input className={field} type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/bmp,.bmp"
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = "";
                  if (file) void readLogo(file);
                }} />
            </label>
            {logoLoading && <p role="status">Preparando imagen…</p>}
            {logoError && <p role="alert" className="text-sm text-red-300">{logoError}</p>}
            {guide.sender.logo && (
              <div className="flex items-center gap-3 sm:col-span-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img key={guide.sender.logo} src={guide.sender.logo} crossOrigin="anonymous" alt="Vista previa del logo" className="h-16 w-28 rounded bg-white object-contain" />
                <button type="button" className={button} onClick={() => updateLogo("")}>Quitar logo</button>
              </div>
            )}
          </div>
          <Input label="Fecha de salida" type="date" value={guide.dispatchDate} onChange={(dispatchDate) => patch({ dispatchDate,...(guide.deliveryDate===guide.dispatchDate?{deliveryDate:dispatchDate}:{}) })} />
          <Input label="Hora de salida" type="time" value={guide.dispatchTime} onChange={(dispatchTime) => patch({ dispatchTime })} />
          <Input label="Placa" list="guide-plates" value={guide.vehicle.plate} onChange={(plate) => {
            const match = library.vehicles.find((row) => plateKey(row.plate) === plateKey(plate));
            patch({ vehicle: match ? { ...match } : { ...(library.vehicles.some((row) => plateKey(row.plate) === plateKey(guide.vehicle.plate)) ? emptyVehicle : guide.vehicle), plate } });
          }} />
          <datalist id="guide-plates">{library.vehicles.map((row) => <option key={plateKey(row.plate)} value={row.plate} />)}</datalist>
          {([["vehicleType", "Tipo de vehículo"], ["color", "Color"], ["driver", "Conductor / transportista"],
            ["driverId", "Identificación del conductor"]] as const).map(([key, label]) =>
            <Input key={key} label={label} value={guide.vehicle[key]} onChange={(value) => patch({ vehicle: { ...guide.vehicle, [key]: value } })} />)}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={button} disabled={!ready || working || logoLoading || !guide.sender.name.trim()} onClick={saveSenderProfile}>
            Guardar perfil del remitente
          </button>
          <button type="button" className={button} onClick={() => patch({
            vehicle: { ...emptyVehicle, plate: guide.vehicle.plate, vehicleType: "Sedán", color: "Azul" },
          })}>Usar sedán azul</button>
          <button type="button" className={button} disabled={!ready || working || !plateKey(guide.vehicle.plate)} onClick={async () => {
            const vehicle = { ...guide.vehicle, plate: guide.vehicle.plate.trim().toUpperCase() };
            if (await store((current) => ({ ...current, vehicles: [vehicle, ...current.vehicles.filter((row) => plateKey(row.plate) !== plateKey(vehicle.plate))] }))) {
              patch({ vehicle }); setMessage("Vehículo registrado.");
            }
          }}>Registrar vehículo</button>
        </div>
      </section>

      <section className={card}>
        <h2 className="text-lg font-semibold">Destino y entrega</h2>
        <div className={grid}>
          <Input label="Empresa destinataria" list="guide-destinations" value={guide.destination.company} onChange={(company) => {
            const match = library.destinations.find((row) => companyKey(row.company) === companyKey(company));
            patch({ destination: match ? { ...match } : { ...(library.destinations.some((row) => companyKey(row.company) === companyKey(guide.destination.company)) ? emptyDestination : guide.destination), company } });
          }} />
          <datalist id="guide-destinations">{library.destinations.map((row) => <option key={companyKey(row.company)} value={row.company} />)}</datalist>
          {([["ruc", "RUC del destinatario"], ["address", "Dirección de entrega"]] as const)
            .map(([key, label]) => <Input key={key} label={label} value={guide.destination[key]} onChange={(value) => patch({ destination: { ...guide.destination, [key]: value } })} />)}
          <Input label="Fecha prevista" type="date" value={guide.deliveryDate} onChange={(deliveryDate) => patch({ deliveryDate })} />
          <Input label="Hora prevista" type="time" value={guide.deliveryTime} onChange={(deliveryTime) => patch({ deliveryTime })} />
          <Input label="Factura de referencia" value={guide.invoice} onChange={(invoice) => patch({ invoice })} />
          <Input label="Orden de compra (opcional)" value={guide.order} onChange={(order) => patch({ order })} />
          <Input label="Bultos (opcional)" value={guide.packages} onChange={(packages) => patch({ packages })} />
        </div>
        <div><button type="button" className={button} disabled={!ready || working || !guide.destination.company.trim() || !guide.destination.address.trim()} onClick={async () => {
          const destination = { ...guide.destination, company: guide.destination.company.trim() };
          if (await store((current) => ({ ...current, destinations: [destination, ...current.destinations.filter((row) => companyKey(row.company) !== companyKey(destination.company))] }))) setMessage("Destino guardado.");
        }}>Guardar destino</button></div>
      </section>

      <section className={card}>
        <h2 className="text-lg font-semibold">Mercadería entregada</h2>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={button} onClick={() => patch({ items: [...guide.items, { ...emptyItem }] })}>Agregar línea</button>
          <label className={primary}>{xmlBusy?'Leyendo XML…':'Subir XML de factura'}<input aria-label="XML de factura para la guía" type="file" className="mt-2 block text-sm" accept=".xml,application/xml,text/xml" disabled={xmlBusy||working} onChange={async e=>{
            const input=e.currentTarget;const file=input.files?.[0];if(!file)return;setXMLBusy(true);setError('');
            try{if(file.size>10000000)throw new Error('Usa un XML de hasta 10 MB.');const {invoice,order,destination}=readGuideInvoiceXML(await file.text(),library.destinations);
              const items=invoice.items.map(item=>({code:item.code||'',product:item.name,details:item.description||'',quantity:item.quantity===null?'':String(item.quantity),presentation:item.presentation||''}));
              if(!items.length)throw new Error('No hay productos en el XML.');if(items.some(i=>!i.quantity))throw new Error('El XML contiene productos sin cantidad válida.');
              if(populatedItems(guide.items).length&&!window.confirm('¿Reemplazar los productos actuales con los de esta factura?'))return;
              patch({items,invoice:invoice.number||'',order,destination});setMessage(`${items.length} productos y datos del destinatario importados.${order?' Orden de compra: '+order+'.':' La orden de compra no se encontró; puedes escribirla.'}${!destination.address?' Falta dirección de entrega: complétala manualmente.':''} No se incluyen precios en la guía.`);
            }catch(err){setError(err instanceof Error?err.message:'No se pudo leer el XML.');}finally{setXMLBusy(false);input.value='';}
          }}/></label>
          <button type="button" className={button} aria-expanded={pasteOpen} onClick={() => setPasteOpen(!pasteOpen)}>Pegar texto (opcional)</button>
        </div>
        {pasteOpen && <div className="grid gap-2 rounded-lg border border-slate-700 p-3">
          <p className="text-sm">Sube la factura a ChatGPT con este prompt y pega aquí el resultado TSV.</p>
          <details><summary className="cursor-pointer">Ver prompt</summary><textarea className={field} readOnly rows={5} value={extractionPrompt} /></details>
          <div><button type="button" className={button} onClick={async () => {
            try { await navigator.clipboard.writeText(extractionPrompt); setMessage("Prompt copiado."); }
            catch { setError("Abre «Ver prompt» y cópialo manualmente."); }
          }}>Copiar prompt</button></div>
          <label className="grid gap-1 text-sm">Productos en TSV<textarea className={field} rows={4} value={paste} onChange={(event) => { setPaste(event.target.value); setPreview(null); }} /></label>
          <div><button type="button" className={button} onClick={() => setPreview(parseGuideItems(paste))}>Previsualizar</button></div>
          {preview?.errors.length ? <ul role="alert" className="list-disc pl-5 text-red-300">{preview.errors.map((entry, index) => <li key={index}>{entry}</li>)}</ul> : null}
          {preview && preview.items.length > 0 && <>
            <ol className="max-h-48 list-decimal overflow-auto pl-6">{preview.items.map((item, index) => <li key={index}>
              {[item.code, item.product, item.details, item.quantity, item.presentation].filter(Boolean).join(" · ")}
            </li>)}</ol>
            <div><button type="button" className={primary} disabled={preview.errors.length > 0} onClick={() => {
              patch({ items: [...populatedItems(guide.items), ...preview.items] });
              setPreview(null); setPaste(""); setPasteOpen(false);
            }}>Agregar {preview.items.length} productos</button></div>
          </>}
        </div>}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead><tr>{guideHeaders.map((header) => <th className="px-1" key={header}>{header}</th>)}<th /></tr></thead>
            <tbody>{guide.items.map((item, index) => <tr key={index}>
              {(["code", "product", "details", "quantity", "presentation"] as const).map((key, col) => <td className="p-1" key={key}>
                <input aria-label={`${guideHeaders[col]}, línea ${index + 1}`} className={field} value={item[key]} onChange={(event) => setItem(index, key, event.target.value)} />
              </td>)}
              <td><button type="button" className={button} aria-label={`Quitar línea ${index + 1}`} onClick={() => patch({ items: guide.items.filter((_, i) => i !== index) })}>Quitar</button></td>
            </tr>)}</tbody>
          </table>
        </div>
      </section>

      <section className={card}>
        <h2 className="text-lg font-semibold">Constancia de recepción</h2>
        <div className={grid}>
          <Input label="Recibido por" value={guide.receivedBy} onChange={(receivedBy) => patch({ receivedBy })} />
          <Input label="Fecha real de recepción" type="date" value={guide.receivedDate} onChange={(receivedDate) => patch({ receivedDate })} />
          <Input label="Hora real de recepción" type="time" value={guide.receivedTime} onChange={(receivedTime) => patch({ receivedTime })} />
          <label className="grid gap-1 text-sm">Estado de recepción<select className={field} value={guide.condition} onChange={(event) => patch({ condition: event.target.value as Guide["condition"] })}>
            <option value="">Pendiente de indicar</option><option value="conforme">Recibido conforme</option><option value="observaciones">Recibido con observaciones</option>
          </select></label>
        </div>
        <label className="grid gap-1 text-sm">Observaciones<textarea className={field} rows={3} value={guide.observations} onChange={(event) => patch({ observations: event.target.value })} /></label>
        <div className="grid gap-2">
          <span className="text-sm">Firma o sello</span>
          {guide.signature ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="h-28 w-full max-w-lg rounded-lg bg-white object-contain" src={guide.signature} alt="Firma de recepción" />
          ) : <canvas ref={canvas} width={640} height={180} aria-label="Área para firmar" className="h-28 w-full max-w-lg touch-none rounded-lg bg-white"
            onPointerDown={(event) => stroke(event, true)} onPointerMove={(event) => stroke(event)} onPointerUp={finishSignature} onPointerCancel={finishSignature} />}
          {signatureDraft && !guide.signature && <div className="flex flex-wrap gap-2">
            <button type="button" className={button} onClick={() => {
              if (canvas.current) patch({ signature: canvas.current.toDataURL("image/png") });
              setSignatureDraft(false);
            }}>Usar firma</button>
            <button type="button" className={button} onClick={() => {
              canvas.current?.getContext("2d")?.clearRect(0, 0, 640, 180);
              setSignatureDraft(false);
            }}>Limpiar trazos</button>
          </div>}
          {guide.signature && <div><button type="button" className={button} onClick={() => patch({ signature: "" })}>Borrar firma</button></div>}
        </div>
      </section>
      <p className="text-sm text-slate-300">Puedes guardar o descargar la guía con espacios en blanco para llenarlos a mano.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={primary} disabled={!ready || working || working || signatureDraft || logoLoading} onClick={()=>void saveGuide()}>Guardar guía</button>
        <button type="button" className={button} disabled={!ready || working || xmlBusy || signatureDraft || logoLoading} onClick={download}>Descargar PDF</button>
      </div>
      {message && <p role="status">{message}</p>}
      {error && <p role="alert" className="text-red-300">{error}</p>}
    </fieldset></main>
  );
}

