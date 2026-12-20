const query = document.querySelector("#query");
const kind = document.querySelector("#kind");
if (query && kind) {
  document.querySelector("#filters").hidden = false;
  const cards = document.querySelectorAll("[data-search]");
  function filter() {
    let found = false;
    const term = query.value.toLowerCase().trim();
    for (const card of cards) {
      const matches = JSON.parse(card.dataset.search).some(text => text.includes(term));
      card.hidden = !matches || (kind.value !== "" && !card.dataset.kinds.split(" ").includes(kind.value));
      if (!card.hidden) found = true;
    }
    document.querySelector("#empty").hidden = found;
  }
  query.addEventListener("input", filter);
  kind.addEventListener("change", filter);
  filter();
}

const issued = Date.parse(document.body.dataset.issued);
const expires = Date.parse(document.body.dataset.expires);
const current = (now = Date.now()) => issued <= now && now < expires;
const links = document.querySelectorAll("[data-asset]");
let timer;
function refresh() {
  clearTimeout(timer);
  const now = Date.now();
  const active = current(now);
  document.querySelector("#status").textContent = active
    ? "Refresh in Studio before installing to check for withdrawals."
    : "Browse only. This catalogue is outside its validity period. Check your clock or refresh in Studio.";
  for (const link of links) {
    link.hidden = !active;
    if (active) link.href = link.dataset.asset;
    else link.removeAttribute("href");
  }
  const remaining = (active ? expires : issued) - now;
  if (remaining > 0) timer = setTimeout(refresh, Math.min(remaining, 86400000));
}
for (const link of links) {
  link.addEventListener("click", event => {
    if (!current()) {
      event.preventDefault();
      refresh();
    }
  });
}
refresh();
window.addEventListener("pageshow", refresh);
document.addEventListener("visibilitychange", refresh);
