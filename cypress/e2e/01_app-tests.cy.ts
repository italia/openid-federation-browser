import {
  createFederation,
  installFederationIntercept,
  TRUST_ANCHOR,
  type FederationFixtures,
} from "../support/federation";

describe("Openid Federation Browser spec", () => {
  let fixtures: FederationFixtures;

  before(() => {
    cy.clearLocalStorageSnapshot();
    cy.wrap(createFederation(), { timeout: 20000 }).then((created) => {
      fixtures = created as FederationFixtures;
    });
  });

  beforeEach(() => {
    cy.restoreLocalStorage();
  });

  afterEach(() => {
    cy.saveLocalStorage();
  });

  const visitHome = () => {
    installFederationIntercept(fixtures);
    cy.visit("/", {
      onBeforeLoad(win) {
        Object.defineProperty(win.navigator, "language", {
          value: "en-US",
          configurable: true,
        });
      },
    });
  };

  it("inspects a mocked trust anchor and its subordinates", () => {
    visitHome();

    cy.get('[data-testid="input-value"]').type(TRUST_ANCHOR);
    cy.get('[data-testid="submit-button"]').click();

    cy.get("canvas", { timeout: 10000 }).first().should("be.visible");

    installFederationIntercept(fixtures);
    cy.visit(`/graphView?node=${encodeURIComponent(TRUST_ANCHOR)}`, {
      onBeforeLoad(win) {
        Object.defineProperty(win.navigator, "language", {
          value: "en-US",
          configurable: true,
        });
      },
    });

    cy.get('[data-testid="context-sidebar"]', { timeout: 10000 }).should(
      "be.visible",
    );
    cy.get('[data-testid="node-context-sidebar"]').should("exist");

    cy.get(".accordion-button").should("have.length", 3);
    cy.get(".accordion-button")
      .first()
      .should("have.class", "show")
      .and("contain", "Node information");
    cy.get(".accordion-collapse")
      .first()
      .should("be.visible")
      .and("have.class", "show");
    cy.get(".accordion-collapse")
      .first()
      .find("tbody tr")
      .should("have.length", 6);

    cy.contains("button", "Immediate subordinates list").click({
      scrollBehavior: false,
    });
    cy.get("#immediate-subordinates-list-collapse").should(
      "have.class",
      "show",
    );
    cy.get('[data-testid="entity-item"]', { timeout: 10000 }).should(
      "have.length",
      5,
    );
    cy.get("#add-all-entities-button")
      .should("contain", "Add all these 5 in page")
      .then(($btn) => {
        $btn[0].click();
      });

    cy.get("#warning-modal").should("be.visible");
    cy.get("#warning-modal")
      .find('[data-testid="warning-modal-accept-button"]')
      .should("contain", "Continue")
      .click({ scrollBehavior: false });
    cy.get('[data-testid="warning-modal"]').should("not.be.visible");

    cy.get("#add-all-entities-button", { timeout: 15000 }).should(
      "contain",
      "Add all these 0 in page",
    );
    cy.get('[data-testid="add-remove-entities-button"]').should(
      "have.length",
      5,
    );
    cy.get('[data-testid="highlight-entities-button"]')
      .first()
      .should("not.be.disabled")
      .scrollIntoView()
      .click({ scrollBehavior: false });

    cy.get(".accordion-button", { timeout: 10000 }).should(
      "have.length.gte",
      4,
    );
    cy.get(".accordion-button").eq(1).should("contain", "Authority Hints list");
    cy.get(".accordion-button")
      .eq(2)
      .scrollIntoView()
      .click({ scrollBehavior: false });

    cy.get(
      '[data-testid="entity-configuration-view-schema-validation-table-payload"]',
    )
      .scrollIntoView()
      .should("contain", "Payload schema");
    cy.get("#entity-configuration-view-nav-header-tab")
      .closest(".container")
      .find('[data-testid="copy-raw-jwt-button"]')
      .should("contain", "Copy raw JWT");
    cy.get("#entity-configuration-view-nav-header-tab")
      .should("have.class", "active")
      .and("contain", "Header");
    cy.get("#entity-configuration-view-nav-header")
      .scrollIntoView()
      .should("have.class", "active");

    cy.get("#entity-configuration-view-nav-payload-tab")
      .scrollIntoView()
      .click({ scrollBehavior: false });
    cy.get("#entity-configuration-view-nav-payload")
      .should("have.class", "active")
      .scrollIntoView();
    cy.get("#entity-configuration-view-nav-header").should(
      "not.have.class",
      "active",
    );

    cy.get(".accordion-button")
      .eq(3)
      .should("contain", "Trust Marks")
      .scrollIntoView()
      .click({ scrollBehavior: false });
    cy.get('[data-testid="trust-mark"]').should("have.length.gte", 1);

    cy.get('[data-testid="save-button"]')
      .should("contain", "Save view")
      .scrollIntoView()
      .click({ scrollBehavior: false });
    cy.get("#save-title-modal-input-value").type("Cypress view");
    cy.get("#save-title-modal.show")
      .find("button.btn-primary")
      .should("have.length", 1)
      .click({ scrollBehavior: false });
  });

  it("switches the UI to Italian labels", () => {
    visitHome();

    cy.get('[data-testid="lang-menu-toggle"]').click();
    cy.get('[data-testid="lang-option-it"]').click();
    cy.document().its("documentElement.lang").should("eq", "it");
    cy.contains("h2", "Inserisci un URL di Trust Anchor").should("be.visible");
    cy.contains("h2", "Seleziona un Trust Anchor preconfigurato").should(
      "be.visible",
    );
    cy.get('[data-testid="submit-button"]').should("contain", "Invia");
    cy.get('[data-testid="restore-session-link"]').should(
      "contain",
      "Importa backup",
    );
  });

  it("restores a saved session without depending on the previous test", () => {
    installFederationIntercept(fixtures);
    cy.visit("/", {
      onBeforeLoad(win) {
        Object.defineProperty(win.navigator, "language", {
          value: "en-US",
          configurable: true,
        });
      },
    });

    cy.window().then((win) => {
      win.localStorage.setItem(
        "session-Cypress view",
        JSON.stringify({
          screenShot:
            "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==",
          graph: JSON.stringify({ nodes: [TRUST_ANCHOR], edges: [] }),
          date: 1700000000,
        }),
      );
    });

    cy.get('[data-testid="restore-session-link"]').should("be.visible").click();
    cy.get('[data-testid="restore-upload-button"]').should("be.disabled");
    cy.get('[data-testid="from-previous-tab"]').click();
    cy.get('[data-testid="session-name"]').should("contain", "Cypress view");
    cy.get('[data-testid="restore-session-button"]')
      .should("contain", "Restore")
      .click();
    cy.get("canvas", { timeout: 10000 }).first().should("be.visible");
  });
});
