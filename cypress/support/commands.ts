/// <reference types="cypress" />

export {};

declare global {
  namespace Cypress {
    interface Chainable {
      clearLocalStorageSnapshot(): Chainable<void>;
      saveLocalStorage(): Chainable<void>;
      restoreLocalStorage(): Chainable<void>;
    }
  }
}

// Snapshot kept in the spec process. Cypress 16 removed Cypress.env(), which
// cypress-localstorage-commands still calls, so these three commands replace it.
let localStorageSnapshot: Record<string, string> = {};

Cypress.Commands.add("clearLocalStorageSnapshot", () => {
  localStorageSnapshot = {};
});

Cypress.Commands.add("saveLocalStorage", () => {
  cy.window().then((win) => {
    const next: Record<string, string> = {};
    for (let i = 0; i < win.localStorage.length; i += 1) {
      const key = win.localStorage.key(i);
      if (key != null) next[key] = win.localStorage.getItem(key) ?? "";
    }
    localStorageSnapshot = next;
  });
});

Cypress.Commands.add("restoreLocalStorage", () => {
  cy.window().then((win) => {
    win.localStorage.clear();
    Object.entries(localStorageSnapshot).forEach(([key, value]) => {
      win.localStorage.setItem(key, value);
    });
  });
});
