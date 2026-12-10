import { icon } from "/icons.js";

const app = document.getElementById("app");
const nf1 = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const eur = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });
const dt = new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const KWH_NOTE = "kWh = énergie ajoutée à la batterie, mesurée par la voiture.";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const kwh = (n) => `${nf1.format(n)} kWh`;

async function api(path, opts = {}) {
  const r = await fetch(path, { credentials: "same-origin", headers: { "Content-Type": "application/json" }, ...opts });
  if (r.status === 204) return null;
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || `Erreur ${r.status}`);
  return body;
}

// Barre du haut : retour sur les écrans empilés, réglages ailleurs.
const backBtn = document.getElementById("back");
const backSpacer = document.getElementById("back-spacer");
const settingsBtn = document.getElementById("settings");
backBtn.innerHTML = icon("Back", 24);
settingsBtn.innerHTML = icon("Sliders", 24);
function setBar({ back, settings }) {
  backBtn.hidden = !back;
  backSpacer.hidden = back;
  settingsBtn.style.visibility = settings ? "visible" : "hidden";
}

// Erreur affichée sous le contenu (HeyStatusLine), à la place des alertes.
function showError(msg) {
  let el = document.getElementById("page-err");
  if (!el) { el = document.createElement("p"); el.id = "page-err"; el.className = "status-line error"; el.setAttribute("role", "alert"); app.append(el); }
  el.innerHTML = `${icon("Alert", 16)}<span>${esc(msg)}</span>`;
  el.scrollIntoView({ block: "nearest" });
}
const errorLine = (msg) => `<p class="status-line error" role="alert">${icon("Alert", 16)}<span>${esc(msg)}</span></p>`;
const PRICE_MISSING = `<span class="pill progress">prix ?</span>`;

// Période : dates locales (inclusives) → [minuit local du début, minuit local du lendemain de la fin)
const pad = (n) => String(n).padStart(2, "0");
const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
function defaultRange() {
  const n = new Date();
  return { from: isoDate(new Date(n.getFullYear(), n.getMonth(), 1)), to: isoDate(new Date(n.getFullYear(), n.getMonth() + 1, 0)) };
}
function loadRange() {
  try { const r = JSON.parse(sessionStorage.getItem("range")); if (r?.from && r?.to) return r; } catch {}
  return defaultRange();
}
let range = loadRange();
function rangeMs() {
  const [fy, fm, fd] = range.from.split("-").map(Number);
  const [ty, tm, td] = range.to.split("-").map(Number);
  return { from: new Date(fy, fm - 1, fd).getTime(), to: new Date(ty, tm - 1, td + 1).getTime() };
}
const rangeQuery = () => { const r = rangeMs(); return `from=${r.from}&to=${r.to}`; };

function rangeHtml() {
  return `<div class="range">
    <label class="field"><span>Du</span><input type="date" id="from" value="${range.from}"></label>
    <label class="field"><span>Au</span><input type="date" id="to" value="${range.to}"></label>
  </div>`;
}
function bindRange(rerender) {
  for (const id of ["from", "to"]) {
    document.getElementById(id).addEventListener("change", (e) => {
      if (!e.target.value) return;
      range = { ...range, [id]: e.target.value };
      if (range.from > range.to) range = id === "from" ? { ...range, to: range.from } : { ...range, from: range.to };
      sessionStorage.setItem("range", JSON.stringify(range));
      rerender();
    });
  }
}

function amountHtml(g) {
  if (g.kind === "dc") return `<span class="dash">—</span>`;
  if (g.kind === "unknown") return `<button class="btn primary compact" data-name="${esc(g.key)}">Nommer</button>`;
  if (g.amount === null) return PRICE_MISSING;
  return eur.format(g.amount);
}

const TITLE_SUMMARY = `<h1 class="large-title">Recharges</h1>`;

async function viewSummary() {
  setBar({ back: false, settings: true });
  app.innerHTML = `${TITLE_SUMMARY}${rangeHtml()}<p class="empty">Chargement…</p>`;
  bindRange(viewSummary);
  let groups;
  try {
    ({ groups } = await api(`/api/summary?${rangeQuery()}`));
  } catch (e) {
    app.querySelector(".empty").outerHTML = errorLine(e.message);
    return;
  }
  const rows = groups.map((g) => {
    const tag = g.kind === "place" ? "a" : "div";
    const href = g.kind === "place" ? ` href="#lieu/${g.placeId}"` : "";
    const chev = g.kind === "place" ? `<span class="chev">${icon("ChevronRight", 20)}</span>` : "";
    return `<li><${tag} class="card row"${href}>
      <span class="name">${esc(g.name)}</span><span class="amount">${amountHtml(g)}</span>
      <span class="meta">${g.count} recharge${g.count > 1 ? "s" : ""}</span><span class="kwh">${kwh(g.kwh)}</span>${chev}
    </${tag}></li>`;
  }).join("");
  const priced = groups.filter((g) => g.amount !== null);
  const total = priced.reduce((s, g) => s + g.amount, 0);
  app.innerHTML = `${TITLE_SUMMARY}${rangeHtml()}
    ${groups.length ? `<ul class="list">${rows}</ul>` : `<p class="empty">Aucune recharge sur cette période.</p>`}
    ${priced.length ? `<div class="total"><span>Total des lieux avec prix</span><span>${eur.format(total)}</span></div>` : ""}
    <p class="note">${KWH_NOTE}</p>`;
  bindRange(viewSummary);
  app.querySelectorAll("button[data-name]").forEach((b) => {
    b.addEventListener("click", () => nameUnknown(groups.find((g) => g.key === b.dataset.name)));
  });
}

function parsePrice(raw) {
  const s = String(raw ?? "").trim().replace(",", ".");
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : NaN;
}

// Feuille unique (HeySheet) : saisie (nom, prix, date) ou confirmation.
const dlg = document.getElementById("dlg");
const dlgForm = document.getElementById("dlg-form");
dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close("cancel"); }); // toucher le fond ferme
const dlgErr = document.getElementById("dlg-err");
let sheetFields = [];
let priceRequired = false;
// Prix vérifié avant de fermer : la saisie reste en place si elle est invalide.
dlgForm.addEventListener("submit", (e) => {
  if (e.submitter?.value !== "ok" || !sheetFields.includes("price")) return;
  const p = parsePrice(dlgForm.price.value);
  if (Number.isNaN(p) || (priceRequired && p === null)) {
    e.preventDefault();
    dlgErr.innerHTML = `${icon("Alert", 16)}<span>${p === null ? "Indique un prix." : "Prix invalide."}</span>`;
    dlgForm.price.focus();
  }
});

function openSheet({ title, text = null, fields = [], hint = "", needPrice = false, okLabel, okClass }) {
  document.getElementById("dlg-title").textContent = title;
  const t = document.getElementById("dlg-text");
  t.hidden = !text;
  t.textContent = text ?? "";
  document.getElementById("dlg-fields").hidden = !fields.length;
  for (const l of dlgForm.querySelectorAll("[data-field]")) l.hidden = !fields.includes(l.dataset.field);
  const h = document.getElementById("dlg-hint");
  h.hidden = !hint;
  h.textContent = hint;
  dlgForm.name.required = fields.includes("name");
  sheetFields = fields;
  priceRequired = needPrice;
  dlgErr.textContent = "";
  const ok = document.getElementById("dlg-ok");
  ok.textContent = okLabel;
  ok.className = `btn ${okClass}`;
  dlg.returnValue = "cancel";
  dlg.showModal();
  return new Promise((resolve) => dlg.addEventListener("close", () => resolve(dlg.returnValue === "ok"), { once: true }));
}

async function askPlace(title) {
  dlgForm.name.value = "";
  dlgForm.price.value = "";
  const ok = await openSheet({ title, fields: ["name", "price"], hint: "Laisser vide si tu ne connais pas encore le prix.", okLabel: "Enregistrer", okClass: "primary" });
  if (!ok) return null;
  return { name: dlgForm.name.value.trim(), price: parsePrice(dlgForm.price.value) };
}

function askConfirm(title, text, okLabel) {
  return openSheet({ title, text, okLabel, okClass: "danger" });
}

async function nameUnknown(g) {
  if (!g || g.lat == null || g.lon == null) { showError("Position inconnue pour cette recharge."); return; }
  const r = await askPlace("Nommer ce lieu");
  if (!r || !r.name) return;
  try {
    await api("/api/places", { method: "POST", body: JSON.stringify({ name: r.name, lat: g.lat, lon: g.lon, price_per_kwh: r.price }) });
    viewSummary();
  } catch (e) { showError(e.message); }
}

function duration(a, b) {
  if (!b) return "en cours";
  const m = Math.round((b - a) / 60000);
  return m >= 60 ? `${Math.floor(m / 60)} h ${pad(m % 60)}` : `${m} min`;
}

const nfPrice = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
const day = new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" });
const priceKwh = (p) => `${nfPrice.format(p)} €/kWh`;
const priceInput = (p) => (p === null || p === undefined ? "" : String(p).replace(".", ","));
// Date du champ → minuit local ; vide = depuis le début (0).
function dayStart(v) {
  if (!v) return 0;
  const [y, m, d] = v.split("-").map(Number);
  return new Date(y, m - 1, d).getTime();
}

async function viewPlace(id) {
  setBar({ back: true, settings: false });
  app.innerHTML = `${rangeHtml()}<p class="empty">Chargement…</p>`;
  bindRange(() => viewPlace(id));
  let data;
  try { data = await api(`/api/sessions?placeId=${id}&${rangeQuery()}`); }
  catch (e) { app.querySelector(".empty").outerHTML = errorLine(e.message); return; }
  const { place, prices, sessions } = data;
  const totalKwh = sessions.reduce((s, x) => s + x.kwh, 0);
  const totalAmount = sessions.some((s) => s.amount === null) ? null : sessions.reduce((s, x) => s + x.amount, 0);
  const rows = sessions.map((s) => `<li><button type="button" class="card row" data-session="${s.id}">
      <span class="name">${esc(dt.format(s.startedAt))}</span>
      <span class="amount">${s.amount === null ? PRICE_MISSING : eur.format(s.amount)}</span>
      <span class="meta">${duration(s.startedAt, s.endedAt)} · ${s.batteryStart ?? "?"} % → ${s.batteryEnd ?? "?"} %${s.endObserved ? "" : " · fin non observée"}${s.priceOverride === null ? "" : " · prix corrigé"}</span>
      <span class="kwh">${kwh(s.kwh)}</span>
    </button></li>`).join("");
  const priceRows = prices.map((p) => `<li>
      <span class="price">${priceKwh(p.price_per_kwh)}</span>
      <span class="since">${p.valid_from === 0 ? "depuis le début" : `à partir du ${day.format(p.valid_from)}`}</span>
      <button type="button" class="round small" data-price="${p.id}" aria-label="Supprimer ce prix">${icon("Close", 18)}</button>
    </li>`).join("");
  app.innerHTML = `<h1 class="large-title">${esc(place.name)}</h1>
    ${rangeHtml()}
    ${sessions.length ? `<ul class="list">${rows}</ul>` : `<p class="empty">Aucune recharge ici sur cette période.</p>`}
    ${sessions.length ? `<div class="total"><span>${kwh(totalKwh)}</span><span>${totalAmount === null ? PRICE_MISSING : eur.format(totalAmount)}</span></div>` : ""}
    <p class="note">${KWH_NOTE} L'heure de début est celle de la première observation. Touche une recharge pour corriger son prix.</p>
    <section class="card" style="margin-top:24px">
      <h2 class="title">Prix du kWh</h2>
      ${prices.length ? `<ul class="prices">${priceRows}</ul>` : `<p class="caption" style="margin:0">Aucun prix : les montants restent inconnus.</p>`}
      <div class="actions"><button type="button" class="btn secondary" id="add-price">Nouveau prix</button></div>
      <p class="status-line error" id="price-err" role="alert"></p>
    </section>
    <form class="card" id="edit" style="margin-top:12px">
      <h2 class="title">Réglages du lieu</h2>
      <label>Nom <input name="name" required maxlength="60" value="${esc(place.name)}"></label>
      <label>Rayon (m) <input name="radius" type="number" min="20" max="5000" value="${place.radius_m}"></label>
      <div class="actions"><button class="btn primary">Enregistrer</button><button type="button" class="btn danger-link" id="del">Supprimer le lieu</button></div>
      <p class="status-line error" id="edit-err" role="alert"></p>
    </form>`;
  bindRange(() => viewPlace(id));
  const errIn = (elId) => (msg) => { document.getElementById(elId).innerHTML = `${icon("Alert", 16)}<span>${esc(msg)}</span>`; };
  const editErr = errIn("edit-err");
  const priceErr = errIn("price-err");

  app.querySelectorAll("button[data-session]").forEach((b) => {
    b.addEventListener("click", () => editSessionPrice(sessions.find((s) => s.id === Number(b.dataset.session)), prices, id));
  });
  document.getElementById("add-price").addEventListener("click", async () => {
    dlgForm.price.value = "";
    dlgForm.from.value = isoDate(new Date());
    const ok = await openSheet({
      title: "Nouveau prix", fields: ["price", "from"], needPrice: true, okLabel: "Enregistrer", okClass: "primary",
      hint: "Les recharges d'avant cette date gardent leur prix. Date vide : toutes les recharges du lieu.",
    });
    if (!ok) return;
    try {
      await api(`/api/places/${id}/prices`, { method: "POST", body: JSON.stringify({ price_per_kwh: parsePrice(dlgForm.price.value), from: dayStart(dlgForm.from.value) }) });
      viewPlace(id);
    } catch (err) { priceErr(err.message); }
  });
  app.querySelectorAll("button[data-price]").forEach((b) => {
    b.addEventListener("click", async () => {
      if (!(await askConfirm("Supprimer ce prix ?", "Les recharges concernées prendront le prix précédent.", "Supprimer"))) return;
      try {
        await api(`/api/places/${id}/prices/${b.dataset.price}`, { method: "DELETE" });
        viewPlace(id);
      } catch (err) { priceErr(err.message); }
    });
  });

  const form = document.getElementById("edit");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await api(`/api/places/${id}`, { method: "PATCH", body: JSON.stringify({ name: form.name.value.trim(), radius_m: Number(form.radius.value) }) });
      viewPlace(id);
    } catch (err) { editErr(err.message); }
  });
  document.getElementById("del").addEventListener("click", async () => {
    if (!(await askConfirm(`Supprimer « ${place.name} » ?`, "Ses recharges redeviendront « Lieu inconnu ».", "Supprimer"))) return;
    try {
      await api(`/api/places/${id}`, { method: "DELETE" });
      location.hash = "";
    } catch (err) { editErr(err.message); }
  });
}

// Prix d'une recharge isolée (promo, tarif exceptionnel) ; vide = prix du lieu à cette date.
async function editSessionPrice(s, prices, placeId) {
  const placePrice = prices.find((p) => p.valid_from <= s.startedAt)?.price_per_kwh ?? null;
  dlgForm.price.value = priceInput(s.priceOverride);
  const ok = await openSheet({
    title: "Prix de cette recharge", text: `${dt.format(s.startedAt)} · ${kwh(s.kwh)}`, fields: ["price"],
    hint: `Vide : prix du lieu (${placePrice === null ? "aucun prix à cette date" : priceKwh(placePrice)}).`,
    okLabel: "Enregistrer", okClass: "primary",
  });
  if (!ok) return;
  try {
    await api(`/api/sessions/${s.id}`, { method: "PATCH", body: JSON.stringify({ price_per_kwh: parsePrice(dlgForm.price.value) }) });
    viewPlace(placeId);
  } catch (err) { showError(err.message); }
}

const STATE_FR = { online: "éveillée", asleep: "endormie", offline: "hors ligne" };

async function viewConnexion() {
  setBar({ back: true, settings: false });
  const title = `<h1 class="large-title">Connexion Tesla</h1>`;
  app.innerHTML = `${title}<p class="empty">Chargement…</p>`;
  let s;
  try { s = await api("/api/status"); } catch (e) { app.innerHTML = title + errorLine(e.message); return; }
  const label = { connected: ["Connecté", "success"], reauth: ["Reconnexion nécessaire", "progress"], none: ["Non connecté", "progress"] }[s.tesla];
  app.innerHTML = `${title}
    <div class="card">
      <dl class="kv">
        <dt>Compte Tesla</dt><dd><span class="pill ${label[1]}">${label[0]}</span></dd>
        <dt>Appels API ce mois</dt><dd>${s.apiCalls} / 5000</dd>
        <dt>Voiture</dt><dd>${esc(STATE_FR[s.lastVehicleState] ?? s.lastVehicleState ?? "—")}</dd>
        <dt>Dernière lecture</dt><dd>${s.lastDataReadAt ? esc(dt.format(s.lastDataReadAt)) : "—"}</dd>
        <dt>Dernière erreur</dt><dd>${esc(s.lastError ?? "—")}</dd>
      </dl>
      <div class="actions">
        <a class="btn primary" href="/auth/login">${s.tesla === "connected" ? "Se reconnecter" : "Se connecter à Tesla"}</a>
      </div>
    </div>
    <div class="card" style="margin-top:12px">
      <h2 class="title">Mise en service</h2>
      <p class="caption" style="margin:0">À faire une fois, avant la première connexion : déclarer le domaine auprès de Tesla.</p>
      <div class="actions"><button class="btn secondary" id="register">Enregistrer le domaine chez Tesla</button></div>
      <p class="status-line" id="register-out" role="status"></p>
    </div>`;
  document.getElementById("register").addEventListener("click", async (e) => {
    e.target.disabled = true;
    const out = document.getElementById("register-out");
    const show = (ok, msg) => { out.className = `status-line ${ok ? "success" : "error"}`; out.innerHTML = `${icon(ok ? "Check" : "Alert", 16)}<span>${esc(msg)}</span>`; };
    out.className = "status-line";
    out.textContent = "Enregistrement…";
    try {
      const r = await api("/admin/register-partner", { method: "POST" });
      show(r.ok, r.ok ? "Domaine enregistré chez Tesla." : `Échec (HTTP ${r.status}) : ${JSON.stringify(r.body)}`);
    } catch (err) { show(false, err.message); }
    e.target.disabled = false;
  });
}

function route() {
  const h = location.hash.slice(1);
  const m = h.match(/^lieu\/(\d+)$/);
  if (m) return viewPlace(Number(m[1]));
  if (h === "connexion") return viewConnexion();
  return viewSummary();
}
window.addEventListener("hashchange", route);
route();
