// Tour setups shared by the moment files (shell-owned: builders import, never edit). Each brings the app to a state
// at once, without hooks, and only if it is not there already (unless fresh). `app` is t.app.
const CART = [['latte', 0, ['s-vanilla']], ['iced-latte', 0, []], ['tea-orange', 1, []]];

export function toSplash(app, fresh) {
  if (fresh || app.state.screen !== 'splash') app.reset();
}
export function toMenu(app, fresh, cat = 'coffee') {
  if (fresh || app.state.screen !== 'menu') { app.reset(); app.menu(cat); }
  if (app.state.open) app.closeDrink();
}
export function toSheet(app, fresh, pid = 'latte') {
  if (!fresh && app.state.screen === 'menu' && app.state.open) return;
  app.reset();
  app.menu(app.data.productById[pid].cat);
  app.openDrink(pid);
}
/** A cart with a few lines (latte + vanilla, iced latte, tea 450 ml) if it is empty. */
export function withCart(app) {
  if (!app.state.cart.length) for (const [pid, size, mods] of CART) app.addLine(pid, size, mods);
}
export function toMenuWithCart(app, fresh) {
  if (fresh || app.state.screen !== 'menu' || !app.state.cart.length) { app.reset(); withCart(app); app.menu('coffee'); }
  if (app.state.open) app.closeDrink();
}
export function toCart(app, fresh) {
  if (!fresh && app.state.screen === 'cart') return;
  app.reset();
  withCart(app);
  app.go('cart');
}
export function toDetails(app, fresh, { here = true, name = 'Айгерим' } = {}) {
  if (fresh || app.state.screen !== 'details') { app.reset(); withCart(app); app.go('details'); }
  if (here !== null && app.state.here === null) app.setHere(here);
  if (name && !app.state.name) app.setName(name);
}
export function toShow(app, fresh) {
  if (!fresh && app.state.screen === 'show') return;
  app.reset();
  withCart(app);
  app.state.here = true;
  app.state.name = 'Айгерим';
  app.go('show');
}
