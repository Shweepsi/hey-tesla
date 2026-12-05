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
    <input type="date" id="from" value="${range.from}" aria-label="Du">
    <span>→</span>
    <input type="date" id="to" value="${range.to}" aria-label="Au">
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
  if (g.kind === "unknown") return `<button class="small" data-name="${esc(g.key)}">Nommer</button>`;
  if (g.amount === null) return `<span class="missing">prix ?</span>`;
  return eur.format(g.amount);
}

async function viewSummary() {
  app.innerHTML = `${rangeHtml()}<p class="empty">Chargement…</p>`;
  bindRange(viewSummary);
  let groups;
  try {
    ({ groups } = await api(`/api/summary?${rangeQuery()}`));
  } catch (e) {
    app.querySelector(".empty").outerHTML = `<p class="err">${esc(e.message)}</p>`;
    return;
  }
  const rows = groups.map((g) => {
    const tag = g.kind === "place" ? "a" : "div";
    const href = g.kind === "place" ? ` href="#lieu/${g.placeId}"` : g.kind === "unknown" ? "" : "";
    return `<li><${tag} class="row"${href}>
      <span class="name">${esc(g.name)}</span><span class="amount">${amountHtml(g)}</span>
      <span class="meta">${g.count} recharge${g.count > 1 ? "s" : ""}</span><span class="kwh">${kwh(g.kwh)}</span>
    </${tag}></li>`;
  }).join("");
  const priced = groups.filter((g) => g.amount !== null);
  const total = priced.reduce((s, g) => s + g.amount, 0);
  app.innerHTML = `${rangeHtml()}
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

function askPlace(title, initial = {}) {
  const dlg = document.getElementById("dlg");
  const form = document.getElementById("dlg-form");
  document.getElementById("dlg-title").textContent = title;
  form.name.value = initial.name ?? "";
  form.price.value = initial.price ?? "";
  dlg.showModal();
  return new Promise((resolve) => {
    dlg.addEventListener("close", () => {
      if (dlg.returnValue !== "ok") return resolve(null);
      resolve({ name: form.name.value.trim(), price: parsePrice(form.price.value) });
    }, { once: true });
  });
}

async function nameUnknown(g) {
  if (!g || g.lat == null || g.lon == null) { alert("Position inconnue pour cette recharge."); return; }
  const r = await askPlace("Nommer ce lieu");
  if (!r || !r.name) return;
  if (Number.isNaN(r.price)) { alert("Prix invalide."); return; }
  try {
    await api("/api/places", { method: "POST", body: JSON.stringify({ name: r.name, lat: g.lat, lon: g.lon, price_per_kwh: r.price }) });
    viewSummary();
  } catch (e) { alert(e.message); }
}

function duration(a, b) {
  if (!b) return "en cours";
  const m = Math.round((b - a) / 60000);
  return m >= 60 ? `${Math.floor(m / 60)} h ${pad(m % 60)}` : `${m} min`;
}

async function viewPlace(id) {
  app.innerHTML = `<a class="back" href="#">← Lieux</a>${rangeHtml()}<p class="empty">Chargement…</p>`;
  bindRange(() => viewPlace(id));
  let data;
  try { data = await api(`/api/sessions?placeId=${id}&${rangeQuery()}`); }
  catch (e) { app.querySelector(".empty").outerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
  const { place, sessions } = data;
  const totalKwh = sessions.reduce((s, x) => s + x.kwh, 0);
  const rows = sessions.map((s) => `<li class="row">
      <span class="name">${esc(dt.format(s.startedAt))}</span>
      <span class="amount">${s.amount === null ? `<span class="missing">prix ?</span>` : eur.format(s.amount)}</span>
      <span class="meta">${duration(s.startedAt, s.endedAt)} · ${s.batteryStart ?? "?"} % → ${s.batteryEnd ?? "?"} %${s.endObserved ? "" : " · fin non observée"}</span>
      <span class="kwh">${kwh(s.kwh)}</span>
    </li>`).join("");
  app.innerHTML = `<a class="back" href="#">← Lieux</a>
    <h1>${esc(place.name)}</h1>
    ${rangeHtml()}
    ${sessions.length ? `<ul class="list">${rows}</ul>` : `<p class="empty">Aucune recharge ici sur cette période.</p>`}
    ${sessions.length ? `<div class="total"><span>${kwh(totalKwh)}</span><span>${place.price_per_kwh === null ? `<span class="missing">prix ?</span>` : eur.format(Math.round(totalKwh * place.price_per_kwh * 100) / 100)}</span></div>` : ""}
    <p class="note">${KWH_NOTE} L'heure de début est celle de la première observation.</p>
    <form class="card" id="edit">
      <h2>Réglages du lieu</h2>
      <label>Nom <input name="name" required maxlength="60" value="${esc(place.name)}"></label>
      <label>Prix du kWh (€) <input name="price" inputmode="decimal" value="${place.price_per_kwh === null ? "" : String(place.price_per_kwh).replace(".", ",")}" placeholder="vide = prix inconnu"></label>
      <label>Rayon (m) <input name="radius" type="number" min="20" max="5000" value="${place.radius_m}"></label>
      <div class="actions"><button>Enregistrer</button><button type="button" class="danger" id="del">Supprimer le lieu</button></div>
      <p class="err" id="edit-err"></p>
    </form>`;
  bindRange(() => viewPlace(id));
  const form = document.getElementById("edit");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const price = parsePrice(form.price.value);
    if (Number.isNaN(price)) { document.getElementById("edit-err").textContent = "Prix invalide."; return; }
    try {
      await api(`/api/places/${id}`, { method: "PATCH", body: JSON.stringify({ name: form.name.value.trim(), price_per_kwh: price, radius_m: Number(form.radius.value) }) });
      viewPlace(id);
    } catch (err) { document.getElementById("edit-err").textContent = err.message; }
  });
  document.getElementById("del").addEventListener("click", async () => {
    if (!confirm(`Supprimer « ${place.name} » ? Ses recharges redeviendront « Lieu inconnu ».`)) return;
    await api(`/api/places/${id}`, { method: "DELETE" });
    location.hash = "";
  });
}

const STATE_FR = { online: "éveillée", asleep: "endormie", offline: "hors ligne" };

async function viewConnexion() {
  app.innerHTML = `<p class="empty">Chargement…</p>`;
  let s;
  try { s = await api("/api/status"); } catch (e) { app.innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
  const label = { connected: ["Connecté", "status-ok"], reauth: ["Reconnexion nécessaire", "status-bad"], none: ["Non connecté", "status-bad"] }[s.tesla];
  app.innerHTML = `<a class="back" href="#">← Lieux</a>
    <h1>Connexion Tesla</h1>
    <div class="card">
      <dl class="kv">
        <dt>Compte Tesla</dt><dd class="${label[1]}">${label[0]}</dd>
        <dt>Appels API ce mois</dt><dd>${s.apiCalls} / 5000</dd>
        <dt>Voiture</dt><dd>${esc(STATE_FR[s.lastVehicleState] ?? s.lastVehicleState ?? "—")}</dd>
        <dt>Dernière lecture</dt><dd>${s.lastDataReadAt ? esc(dt.format(s.lastDataReadAt)) : "—"}</dd>
        <dt>Dernière erreur</dt><dd>${esc(s.lastError ?? "—")}</dd>
      </dl>
      <div class="actions">
        <a class="btn" href="/auth/login">${s.tesla === "connected" ? "Se reconnecter" : "Se connecter à Tesla"}</a>
      </div>
    </div>
    <div class="card">
      <h2>Mise en service</h2>
      <p class="note" style="margin-top:0">À faire une fois, avant la première connexion : déclarer le domaine auprès de Tesla.</p>
      <div class="actions"><button class="secondary" id="register">Enregistrer le domaine chez Tesla</button></div>
      <p class="note" id="register-out"></p>
    </div>`;
  document.getElementById("register").addEventListener("click", async (e) => {
    e.target.disabled = true;
    const out = document.getElementById("register-out");
    out.textContent = "Enregistrement…";
    try {
      const r = await api("/admin/register-partner", { method: "POST" });
      out.textContent = r.ok ? "Domaine enregistré chez Tesla." : `Échec (HTTP ${r.status}) : ${JSON.stringify(r.body)}`;
    } catch (err) { out.textContent = err.message; }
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
