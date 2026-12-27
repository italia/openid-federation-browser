import { generateKeyPair, exportJWK, SignJWT, JWK, JWTPayload } from "jose";
import { describe, expect, it } from "vitest";
import {
  EntityConfiguration,
  EntityConfigurationPayload,
  SubordianteStatement,
  SubordinateStatementPayload,
  TrustMark,
} from "./types";
import {
  validateEntityConfiguration,
  validateSubordinateStatement,
  verifyTrustMark,
} from "./validation";
import { jsonToPublicKey } from "./utils";

const now = () => Math.floor(Date.now() / 1000);

const signedEc = async (
  entity: string,
  patch: Partial<EntityConfigurationPayload> = {},
  header: { alg?: string; typ?: string; kid?: string } = {},
  alg: "ES256" | "EdDSA" = "ES256",
) => {
  const { publicKey, privateKey } =
    alg === "EdDSA"
      ? await generateKeyPair("EdDSA", { crv: "Ed25519" })
      : await generateKeyPair("ES256");
  const jwk = await exportJWK(publicKey);
  jwk.kid = header.kid ?? "kid-1";
  jwk.alg = alg;
  jwk.use = "sig";
  const publicJwk = jsonToPublicKey(
    jwk as unknown as { [key: string]: string | string[] },
  );
  const payload = {
    iss: entity,
    sub: entity,
    iat: now(),
    exp: now() + 3600,
    jwks: { keys: [publicJwk] },
    metadata: { federation_entity: {} },
    ...patch,
  } as EntityConfigurationPayload;
  const jwt = await new SignJWT(payload as unknown as JWTPayload)
    .setProtectedHeader({
      alg: header.alg ?? alg,
      kid: publicJwk.kid,
      typ: header.typ ?? "entity-statement+jwt",
    })
    .sign(privateKey);

  const ec: EntityConfiguration = {
    entity,
    jwt,
    header: {
      alg: header.alg ?? alg,
      kid: String(header.kid ?? publicJwk.kid),
      typ: header.typ ?? "entity-statement+jwt",
    },
    payload,
    valid: false,
    subordinates: {},
  };

  return { ec, privateKey, publicJwk };
};

describe("validateEntityConfiguration", () => {
  it("accepts a self-signed entity configuration and leaves no invalid reason", async () => {
    const { ec } = await signedEc("https://entity.example");
    await expect(validateEntityConfiguration(ec)).resolves.toBe(true);
    expect(ec.valid).toBe(true);
    expect(ec.invalidReason).toBeUndefined();
  });

  it("accepts OKP EdDSA keys", async () => {
    const { ec } = await signedEc("https://okp.example", {}, {}, "EdDSA");
    await expect(validateEntityConfiguration(ec)).resolves.toBe(true);
    expect(ec.payload.jwks.keys[0].kty).toBe("OKP");
  });

  it("rejects a missing kid", async () => {
    const { ec } = await signedEc("https://entity.example");
    ec.header.kid = "";
    await expect(validateEntityConfiguration(ec)).resolves.toBe(false);
    expect(ec.invalidReason).toBe("No kid in header");
  });

  it("rejects an expired statement", async () => {
    const { ec } = await signedEc("https://entity.example", {
      exp: now() - 60,
    });
    await expect(validateEntityConfiguration(ec)).resolves.toBe(false);
    expect(ec.invalidReason).toBe("Expired");
  });

  it("rejects iss that does not match sub", async () => {
    const { ec } = await signedEc("https://entity.example", {
      sub: "https://other.example",
    });
    await expect(validateEntityConfiguration(ec)).resolves.toBe(false);
    expect(ec.invalidReason).toBe("iss does not match sub");
  });

  it("rejects a disallowed algorithm", async () => {
    const { ec } = await signedEc("https://entity.example");
    ec.header.alg = "none";
    await expect(validateEntityConfiguration(ec)).resolves.toBe(false);
    expect(ec.invalidReason).toBe("Unsupported alg");
  });

  it("rejects the wrong typ", async () => {
    const { ec } = await signedEc("https://entity.example");
    ec.header.typ = "JWT";
    await expect(validateEntityConfiguration(ec)).resolves.toBe(false);
    expect(ec.invalidReason).toBe("Invalid typ");
  });
});

describe("validateSubordinateStatement", () => {
  const statementFor = async (
    superior: EntityConfiguration,
    privateKey: Awaited<ReturnType<typeof generateKeyPair>>["privateKey"],
    subject: string,
    publicJwk: JWK,
    patch: Partial<SubordinateStatementPayload> = {},
  ) => {
    const payload = {
      iss: superior.entity,
      sub: subject,
      iat: now(),
      exp: now() + 3600,
      jwks: { keys: [] },
      source_endpoint: `${superior.entity}/fetch`,
      ...patch,
    } as SubordinateStatementPayload;
    const jwt = await new SignJWT(payload as unknown as JWTPayload)
      .setProtectedHeader({
        alg: "ES256",
        kid: publicJwk.kid,
        typ: "entity-statement+jwt",
      })
      .sign(privateKey);
    const statement: SubordianteStatement = {
      jwt,
      header: {
        alg: "ES256",
        kid: String(publicJwk.kid),
        typ: "entity-statement+jwt",
      },
      payload,
      valid: false,
    };
    return statement;
  };

  it("accepts a statement signed by the superior", async () => {
    const { ec, privateKey, publicJwk } = await signedEc(
      "https://anchor.example",
    );
    const statement = await statementFor(
      ec,
      privateKey,
      "https://leaf.example",
      publicJwk,
    );
    await expect(
      validateSubordinateStatement(statement, ec, "https://leaf.example/"),
    ).resolves.toBe(true);
    expect(statement.valid).toBe(true);
    expect(statement.invalidReason).toBeUndefined();
  });

  it("sets a reason when the kid is missing", async () => {
    const { ec, privateKey, publicJwk } = await signedEc(
      "https://anchor.example",
    );
    const statement = await statementFor(
      ec,
      privateKey,
      "https://leaf.example",
      publicJwk,
    );
    statement.header.kid = "";
    await expect(
      validateSubordinateStatement(statement, ec, "https://leaf.example"),
    ).resolves.toBe(false);
    expect(statement.valid).toBe(false);
    expect(statement.invalidReason).toBe("No kid in header");
  });

  it("rejects an issuer that is not the superior", async () => {
    const { ec, privateKey, publicJwk } = await signedEc(
      "https://anchor.example",
    );
    const statement = await statementFor(
      ec,
      privateKey,
      "https://leaf.example",
      publicJwk,
      {
        iss: "https://other.example",
      },
    );
    await expect(
      validateSubordinateStatement(statement, ec, "https://leaf.example"),
    ).resolves.toBe(false);
    expect(statement.invalidReason).toBe("iss does not match superior");
  });
});

describe("verifyTrustMark", () => {
  it("verifies a trust mark with the issuer key", async () => {
    const issuer = "https://anchor.example";
    const subject = "https://leaf.example";
    const { publicKey, privateKey } = await generateKeyPair("ES256");
    const jwk = jsonToPublicKey({
      ...(await exportJWK(publicKey)),
      kid: "tm-1",
      alg: "ES256",
    } as unknown as { [key: string]: string });
    const payload = {
      iss: issuer,
      sub: subject,
      iat: now(),
      exp: now() + 3600,
      id: "https://tm.example",
    };
    const jwt = await new SignJWT(payload as unknown as JWTPayload)
      .setProtectedHeader({ alg: "ES256", kid: "tm-1", typ: "trust-mark+jwt" })
      .sign(privateKey);
    const mark: TrustMark = {
      id: "https://tm.example",
      jwt,
      header: { alg: "ES256", kid: "tm-1", typ: "trust-mark+jwt" },
      payload,
      valid: false,
    };

    await expect(verifyTrustMark(mark, [jwk], subject)).resolves.toBe(true);
    expect(mark.valid).toBe(true);
  });

  it("accepts a trust mark without exp, which does not expire", async () => {
    const issuer = "https://anchor.example";
    const subject = "https://leaf.example";
    const { publicKey, privateKey } = await generateKeyPair("ES256");
    const jwk = jsonToPublicKey({
      ...(await exportJWK(publicKey)),
      kid: "tm-1",
      alg: "ES256",
    } as unknown as { [key: string]: string });
    const payload = {
      iss: issuer,
      sub: subject,
      iat: now(),
      trust_mark_type: "https://tm.example",
    };
    const jwt = await new SignJWT(payload as unknown as JWTPayload)
      .setProtectedHeader({ alg: "ES256", kid: "tm-1", typ: "trust-mark+jwt" })
      .sign(privateKey);
    const mark: TrustMark = {
      id: "https://tm.example",
      jwt,
      header: { alg: "ES256", kid: "tm-1", typ: "trust-mark+jwt" },
      payload,
      valid: false,
    };

    await expect(verifyTrustMark(mark, [jwk], subject)).resolves.toBe(true);
    expect(mark.valid).toBe(true);
    expect(mark.invalidReason).toBeUndefined();
  });
});
