// Hands the page markup to the design runtime without a network request.
document.addEventListener('DOMContentLoaded', () => {
  const markup = document.getElementById('page-markup').textContent;
  window.__dcUpdate(window.__dcRootName(), 'html', markup, false);
});

// The design master links to independent review frames without altering the simulation.
// Use only the existing frame picker to open a named state on direct navigation.
(() => {
  const states = {'305a':'304a','305b':'304b','305c':'304c','305d':'304d','305e':'304e','305f':'ai','305g':'304f','305h':'adv','305i':'ref'};
  const frame = states[location.hash.slice(1)];
  if (!frame) return;
  const showFrame = () => {
    const select = document.querySelector('select[aria-label="Frame"]');
    if (!select || !Array.from(select.options).some(option => option.value === frame)) return false;
    if (select.value !== frame) {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, frame);
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return true;
  };
  if (showFrame()) return;
  const observer = new MutationObserver(() => { if (showFrame()) observer.disconnect(); });
  observer.observe(document.documentElement, { childList: true, subtree: true });
  setTimeout(() => observer.disconnect(), 10000);
})();
