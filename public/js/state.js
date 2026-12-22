// What the UI knows right now, shared by its modules: who's logged in, the boards, the board on screen and its filters.
// `extra`: how many cards are shown in each cell where "Show more" was used. `visit` counts changes of address (app.js).
export const state = { auth: null, boards: [], view: null, route: {}, filter: '', lane: {}, lastBoard: null, extra: {}, visit: 0 };

// For a page that loads something before it draws: `const still = visit(); await …; if (!still()) return;` leaves the screen
// to the page of a newer address.
export const visit = () => { const mine = state.visit; return () => mine === state.visit; };
