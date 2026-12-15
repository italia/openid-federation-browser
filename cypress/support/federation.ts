import { exportJWK, generateKeyPair, SignJWT } from "jose";

export const TRUST_ANCHOR = "https://ta.example";
export const LEAVES = [1, 2, 3, 4, 5].map(
  (index) => `https://leaf${index}.example`,
);

export interface FederationFixtures {
  trustAnchor: string;
  leaves: string[];
  entityJwts: Record<string, string>;
  statements: Record<string, string>;
}

const now = () => Math.floor(Date.now() / 1000);

export const createFederation = async (): Promise<FederationFixtures> => {
  const { publicKey: anchorKey, privateKey: anchorPrivate } =
    await generateKeyPair("ES256");
  const anchorJwk = await exportJWK(anchorKey);
  anchorJwk.kid = "anchor";
  anchorJwk.alg = "ES256";
  anchorJwk.use = "sig";

  const anchorPayload = {
    iss: TRUST_ANCHOR,
    sub: TRUST_ANCHOR,
    iat: now(),
    exp: now() + 3600,
    jwks: { keys: [anchorJwk] },
    metadata: {
      federation_entity: {
        organization_name: "Example Trust Anchor",
        homepage_uri: `${TRUST_ANCHOR}/`,
        contacts: ["ops@example.test"],
        federation_fetch_endpoint: `${TRUST_ANCHOR}/fetch`,
        federation_list_endpoint: `${TRUST_ANCHOR}/list`,
      },
    },
  };
  const anchorJwt = await new SignJWT(anchorPayload)
    .setProtectedHeader({
      alg: "ES256",
      kid: "anchor",
      typ: "entity-statement+jwt",
    })
    .sign(anchorPrivate);

  const entityJwts: Record<string, string> = { [TRUST_ANCHOR]: anchorJwt };
  const statements: Record<string, string> = {};

  for (const leaf of LEAVES) {
    const { publicKey, privateKey } = await generateKeyPair("ES256");
    const leafJwk = await exportJWK(publicKey);
    leafJwk.kid = "leaf";
    leafJwk.alg = "ES256";
    leafJwk.use = "sig";

    const trustMark = await new SignJWT({
      iss: TRUST_ANCHOR,
      sub: leaf,
      iat: now(),
      exp: now() + 3600,
      id: "https://trustmark.example",
    })
      .setProtectedHeader({
        alg: "ES256",
        kid: "anchor",
        typ: "trust-mark+jwt",
      })
      .sign(anchorPrivate);

    const leafPayload = {
      iss: leaf,
      sub: leaf,
      iat: now(),
      exp: now() + 3600,
      jwks: { keys: [leafJwk] },
      authority_hints: [TRUST_ANCHOR],
      trust_marks: [
        {
          id: "https://trustmark.example",
          trust_mark_type: "https://trustmark.example",
          trust_mark: trustMark,
        },
      ],
      metadata: { openid_provider: { issuer: leaf } },
    };
    entityJwts[leaf] = await new SignJWT(leafPayload)
      .setProtectedHeader({
        alg: "ES256",
        kid: "leaf",
        typ: "entity-statement+jwt",
      })
      .sign(privateKey);

    statements[leaf] = await new SignJWT({
      iss: TRUST_ANCHOR,
      sub: leaf,
      iat: now(),
      exp: now() + 3600,
      source_endpoint: `${TRUST_ANCHOR}/fetch`,
      jwks: { keys: [leafJwk] },
    })
      .setProtectedHeader({
        alg: "ES256",
        kid: "anchor",
        typ: "entity-statement+jwt",
      })
      .sign(anchorPrivate);
  }

  return { trustAnchor: TRUST_ANCHOR, leaves: LEAVES, entityJwts, statements };
};

export const installFederationIntercept = (fixtures: FederationFixtures) => {
  cy.intercept("GET", "https://oidc.registry.servizicie.interno.gov.it/**", {
    statusCode: 200,
    body: "ok",
  });

  cy.intercept("GET", /^https:\/\/(ta|leaf\d+)\.example\//, (req) => {
    const url = req.url;
    if (url.includes("/.well-known/openid-federation")) {
      const entity = Object.keys(fixtures.entityJwts).find((id) =>
        url.startsWith(`${id}/`),
      );
      req.reply({
        statusCode: entity ? 200 : 404,
        body: entity ? fixtures.entityJwts[entity] : "missing",
      });
      return;
    }

    if (url.startsWith(`${fixtures.trustAnchor}/list`)) {
      req.reply({ statusCode: 200, body: fixtures.leaves });
      return;
    }

    if (url.startsWith(`${fixtures.trustAnchor}/fetch`)) {
      const sub = new URL(url).searchParams.get("sub") || "";
      req.reply({
        statusCode: 200,
        body: fixtures.statements[sub] || "missing",
      });
      return;
    }

    req.reply({ statusCode: 404, body: "missing" });
  });
};
