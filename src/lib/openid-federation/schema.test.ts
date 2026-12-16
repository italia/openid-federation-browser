import { describe, expect, it } from "vitest";
import {
  DEFAULT_ENTITY_CONFIGURATION_SCHEMA,
  entityConfigurationSchemaOptions,
  validateEntityConfigurationSchema,
  validateHeaderEntityConfiguration,
  validateSubordinateStatementSchema,
} from "./schema";

const federationEntity = {
  iss: "https://entity.example",
  sub: "https://entity.example",
  iat: 1,
  exp: 2,
  jwks: { keys: [] },
};

const cieEntity = {
  iss: "https://rp.example.it/",
  sub: "https://rp.example.it/",
  iat: 1,
  exp: 2,
  jwks: { keys: [{ kty: "RSA", kid: "rp" }] },
  authority_hints: ["https://registry.example.it/"],
  trust_marks: [
    {
      id: "https://registry.example.it/openid_relying_party/public/",
      trust_mark: "a.b.c",
    },
  ],
  metadata: {
    openid_relying_party: {
      grant_types: ["authorization_code"],
      redirect_uris: ["https://rp.example.it/cb"],
      id_token_signed_response_alg: "RS256",
      userinfo_signed_response_alg: "RS256",
      userinfo_encrypted_response_alg: "RSA-OAEP",
      userinfo_encrypted_response_enc: "A256GCM",
      token_endpoint_auth_method: "private_key_jwt",
      client_id: "https://rp.example.it/",
      client_registration_types: ["automatic"],
      response_types: ["code"],
    },
    federation_entity: {
      federation_resolve_endpoint: "https://rp.example.it/resolve/",
      organization_name: "Example",
      homepage_uri: "https://rp.example.it",
      policy_uri: "https://rp.example.it/policy",
      contacts: ["tech@example.it"],
    },
  },
};

describe("schema validators", () => {
  it("loads entity configuration schemas from the folder, with OpenID Federation 1.0 first", () => {
    expect(DEFAULT_ENTITY_CONFIGURATION_SCHEMA).toBe("openid-federation-1.0");
    expect(entityConfigurationSchemaOptions.map((schema) => schema.id)).toEqual(
      ["openid-federation-1.0", "oidc-spid-cie"],
    );
    expect(entityConfigurationSchemaOptions[0]?.title).toBe(
      "OpenID Federation 1.0",
    );
    expect(entityConfigurationSchemaOptions[1]?.title).toBe("OIDC SPID/CIE");
  });

  it("rejects an entity configuration that omits required claims", async () => {
    const [valid, errors] = await validateEntityConfigurationSchema({});
    expect(valid).toBe(false);
    expect(errors).toContain("required");
  });

  it("accepts an entity configuration with the OpenID Federation 1.0 claims", async () => {
    const [valid] = await validateEntityConfigurationSchema(federationEntity);
    expect(valid).toBe(true);
  });

  it("rejects an entity configuration whose iss and sub differ", async () => {
    const [valid] = await validateEntityConfigurationSchema({
      ...federationEntity,
      sub: "https://other.example",
    });
    expect(valid).toBe(false);
  });

  it("rejects subordinate-only claims in an entity configuration", async () => {
    const [valid, errors] = await validateEntityConfigurationSchema({
      ...federationEntity,
      source_endpoint: "https://ta.example/fetch",
    });
    expect(valid).toBe(false);
    expect(errors).toBe(
      "must not contain subordinate-only claim(s): source_endpoint",
    );
  });

  it("names constraints when an entity configuration uses that subordinate-only claim", async () => {
    const [valid, errors] = await validateEntityConfigurationSchema({
      ...federationEntity,
      constraints: { max_path_length: 1 },
    });
    expect(valid).toBe(false);
    expect(errors).toBe(
      "must not contain subordinate-only claim(s): constraints",
    );
  });

  it("requires trust_mark_type when trust marks are present", async () => {
    const [valid] = await validateEntityConfigurationSchema({
      ...federationEntity,
      trust_marks: [{ id: "https://trustmark.example", trust_mark: "a.b.c" }],
    });
    expect(valid).toBe(false);
  });

  it("does not apply OIDC SPID/CIE requirements to the default schema", async () => {
    const [valid] = await validateEntityConfigurationSchema(federationEntity);
    expect(valid).toBe(true);
  });

  it("rejects a Federation 1.0 entity configuration under the OIDC SPID/CIE schema", async () => {
    const [valid] = await validateEntityConfigurationSchema(
      federationEntity,
      "oidc-spid-cie",
    );
    expect(valid).toBe(false);
  });

  it("accepts an OIDC SPID/CIE relying party under the profile schema", async () => {
    const [valid, errors] = await validateEntityConfigurationSchema(
      cieEntity,
      "oidc-spid-cie",
    );
    expect(errors).toBeUndefined();
    expect(valid).toBe(true);
  });

  it("keeps configured OpenID Provider metadata on the OIDC SPID/CIE schema", async () => {
    const [federationValid] = await validateEntityConfigurationSchema({
      ...federationEntity,
      metadata: { openid_provider: { authorization_endpoint: 1 } },
    });
    const [profileValid] = await validateEntityConfigurationSchema(
      {
        ...cieEntity,
        metadata: {
          ...cieEntity.metadata,
          openid_provider: { authorization_endpoint: 1 },
        },
      },
      "oidc-spid-cie",
    );
    expect(federationValid).toBe(true);
    expect(profileValid).toBe(false);
  });

  it("rejects a header without a key identifier", async () => {
    const [valid] = await validateHeaderEntityConfiguration({
      alg: "RS256",
      kid: "",
      typ: "entity-statement+jwt",
    });
    expect(valid).toBe(false);
  });

  it("rejects a subordinate statement that omits required claims", async () => {
    const [valid] = await validateSubordinateStatementSchema({
      iss: "https://a.example",
    });
    expect(valid).toBe(false);
  });
});
