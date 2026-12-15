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
    // A webfont that arrives mid-test grows the sidebar and slides the next
    // control under the footer after the scroll has already run.
    cy.intercept("GET", "https://fonts.googleapis.com/**", {
      statusCode: 200,
      body: "",
    });
    cy.intercept("GET", "https://fonts.gstatic.com/**", {
      statusCode: 200,
      body: "",
    });
    cy.restoreLocalStorage();
  });

  afterEach(() => {
    cy.saveLocalStorage();
  });

  // The inspection footer covers the center of a control that is only partly
  // inside the scrollport. Move that control up by setting scrollTop. Cypress
  // does not repeat this scroll on click retries, and scrollTo() left the
  // panel unmoved on GitHub's headless Chrome.
  const reveal = (el: HTMLElement) => {
    let parent = el.parentElement;
    while (parent) {
      if (parent.scrollHeight > parent.clientHeight + 1) {
        const delta =
          el.getBoundingClientRect().top -
          parent.getBoundingClientRect().top -
          12;
        parent.scrollTop += delta;
      }
      parent = parent.parentElement;
    }
  };

  const prepareClick = ($el: JQuery<HTMLElement>) => {
    const el = $el[0];
    reveal(el);
    const rect = el.getBoundingClientRect();
    const hit = el.ownerDocument.elementFromPoint(
      rect.left + rect.width / 2,
      rect.top + rect.height / 2,
    );
    expect(hit === el || (hit != null && el.contains(hit))).to.eq(true);
  };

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

    cy.get(".accordion-button").should("have.length", 4);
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

    cy.contains("button", "Immediate subordinates list")
      .should(prepareClick)
      .click({ scrollBehavior: false });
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
      .should(prepareClick)
      .click({ scrollBehavior: false });

    cy.get(".accordion-button", { timeout: 10000 }).should(
      "have.length.gte",
      4,
    );
    cy.get(".accordion-button").eq(1).should("contain", "Authority Hints list");
    cy.get(".accordion-button")
      .eq(2)
      .should(prepareClick)
      .click({ scrollBehavior: false });

    cy.get('[data-testid="entity-configuration-view-header-section"]').should(
      ($el) => {
        reveal($el[0]);
        expect($el.text()).to.include("Header");
        expect($el).to.be.visible;
      },
    );
    cy.get('[data-testid="entity-configuration-view-payload-section"]').should(
      ($el) => {
        reveal($el[0]);
        expect($el.text()).to.include("Payload");
        expect($el).to.be.visible;
      },
    );
    cy.get("#entity-configuration-collapse")
      .find('[data-testid="jwt-tabs"]')
      .should("not.exist");
    cy.get('[data-testid="entity-configuration-view-header-section"]')
      .closest(".container")
      .find('[data-testid="copy-raw-jwt-button"]')
      .should("contain", "Copy raw JWT");
    cy.get('[data-testid="entity-configuration-view-header-copy"]').should(
      "have.attr",
      "aria-label",
      "Copy header",
    );
    cy.get('[data-testid="entity-configuration-view-payload-copy"]').should(
      "have.attr",
      "aria-label",
      "Copy payload",
    );

    cy.get(".accordion-button")
      .eq(3)
      .should("contain", "Entity Configuration checks")
      .should(prepareClick)
      .click({ scrollBehavior: false });
    cy.get('[data-testid="entity-configuration-schema-select"]')
      .should("have.value", "openid-federation-1.0")
      .find("option")
      .first()
      .should("have.text", "OpenID Federation 1.0");
    cy.get('[data-testid="entity-configuration-schema-select"] option').should(
      "contain",
      "OIDC SPID/CIE",
    );
    cy.get(
      '[data-testid="entity-configuration-checks-schema-validation-table-payload"]',
    ).should(($el) => {
      reveal($el[0]);
      expect($el.text()).to.include("Valid Payload schema");
    });
    cy.get('[data-testid="entity-configuration-schema-select"]').select(
      "oidc-spid-cie",
    );
    cy.get(
      '[data-testid="entity-configuration-checks-schema-validation-table-payload"]',
    ).should("contain", "Invalid Payload schema");
    cy.get('[data-testid="entity-configuration-schema-select"]').select(
      "openid-federation-1.0",
    );
    cy.get(
      '[data-testid="entity-configuration-checks-schema-validation-table-payload"]',
    ).should("contain", "Valid Payload schema");
    cy.get(
      '[data-testid="entity-configuration-checks-schema-validation-table-header"]',
    ).should("contain", "Header schema");

    cy.get(".accordion-button")
      .eq(4)
      .should("contain", "Trust Marks")
      .should(prepareClick)
      .click({ scrollBehavior: false });
    cy.get('[data-testid="trust-mark"]').should("have.length.gte", 1);

    cy.get('[data-testid="save-button"]')
      .should("contain", "Save view")
      .should(prepareClick)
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
        // The previous test stores Italian in ofb.lang, which overrides navigator.language.
        win.localStorage.setItem("ofb.lang", "en");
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
