import * as jose from "jose";
import { cleanEntityID } from "../utils";
import { EntityConfiguration, SubordianteStatement, TrustMark } from "./types";

const ENTITY_STATEMENT_TYP = "entity-statement+jwt";
const TRUST_MARK_TYP = "trust-mark+jwt";

const ALLOWED_ALGS = new Set([
  "RS256",
  "RS384",
  "RS512",
  "PS256",
  "PS384",
  "PS512",
  "ES256",
  "ES384",
  "ES512",
  "EdDSA",
]);

type Verified = { valid: boolean; invalidReason?: string };

const fail = (target: Verified, reason: string) => {
  target.valid = false;
  target.invalidReason = reason;
  return false;
};

const succeed = (target: Verified) => {
  target.valid = true;
  target.invalidReason = undefined;
  return true;
};

const verifySignature = async (
  jwt: string,
  key: jose.JWK,
): Promise<"ok" | "expired" | "invalid"> => {
  try {
    await jose.jwtVerify(jwt, key);
    return "ok";
  } catch (error) {
    if (error instanceof jose.errors.JWTExpired) return "expired";
    return "invalid";
  }
};

export const isExpired = (
  statement: EntityConfiguration | SubordianteStatement | TrustMark,
) => {
  const exp = statement.payload.exp;
  return typeof exp === "number" && exp < Date.now() / 1000;
};

const rejectDisallowedHeader = (
  target: Verified,
  header: { alg?: string; typ?: string; kid?: string },
  expectedTyp: string,
) => {
  if (header.typ !== expectedTyp) return fail(target, "Invalid typ");
  if (!header.alg || !ALLOWED_ALGS.has(header.alg))
    return fail(target, "Unsupported alg");
  if (!header.kid) return fail(target, "No kid in header");
  return true;
};

const applySignatureResult = async (
  target: Verified,
  jwt: string,
  key: jose.JWK | undefined,
  exp: unknown,
  expRequired: boolean = true,
) => {
  if (!key) return fail(target, "No key found");

  const signature = await verifySignature(jwt, key);
  if (signature === "invalid") return fail(target, "Invalid JWT");
  if (exp === undefined && !expRequired) return true;
  if (typeof exp !== "number") return fail(target, "Missing exp");
  if (signature === "expired" || exp < Date.now() / 1000)
    return fail(target, "Expired");
  return true;
};

export const validateEntityConfiguration = async (ec: EntityConfiguration) => {
  if (!rejectDisallowedHeader(ec, ec.header, ENTITY_STATEMENT_TYP))
    return false;

  if (
    cleanEntityID(ec.payload?.iss || "") !==
    cleanEntityID(ec.payload?.sub || "")
  ) {
    return fail(ec, "iss does not match sub");
  }

  if (cleanEntityID(ec.payload?.iss || "") !== cleanEntityID(ec.entity)) {
    return fail(ec, "iss does not match entity");
  }

  const key = ec.payload.jwks?.keys?.find(
    (candidate) => candidate.kid === ec.header.kid,
  );
  const signed = await applySignatureResult(ec, ec.jwt, key, ec.payload.exp);
  if (!signed) return false;

  return succeed(ec);
};

export const validateSubordinateStatement = async (
  st: SubordianteStatement,
  ec: EntityConfiguration,
  subject?: string,
) => {
  if (!rejectDisallowedHeader(st, st.header, ENTITY_STATEMENT_TYP))
    return false;

  const superiorIds = [ec.entity, ec.payload?.iss].filter(
    (value): value is string => Boolean(value),
  );
  if (
    !superiorIds.some(
      (id) => cleanEntityID(id) === cleanEntityID(st.payload?.iss || ""),
    )
  ) {
    return fail(st, "iss does not match superior");
  }

  if (
    subject &&
    cleanEntityID(st.payload?.sub || "") !== cleanEntityID(subject)
  ) {
    return fail(st, "sub does not match entity");
  }

  const key = ec.payload?.jwks?.keys?.find(
    (candidate) => candidate.kid === st.header.kid,
  );
  const signed = await applySignatureResult(st, st.jwt, key, st.payload?.exp);
  if (!signed) return false;

  return succeed(st);
};

export const verifyTrustMark = async (
  tm: TrustMark,
  keys: jose.JWK[],
  subject: string,
) => {
  if (!rejectDisallowedHeader(tm, tm.header, TRUST_MARK_TYP)) return false;

  if (!tm.payload?.iss) return fail(tm, "Missing iss");

  if (
    subject &&
    cleanEntityID(String(tm.payload.sub || "")) !== cleanEntityID(subject)
  ) {
    return fail(tm, "sub does not match entity");
  }

  const key = keys.find((candidate) => candidate.kid === tm.header.kid);
  // A Trust Mark without exp does not expire (OpenID Federation 1.0, 7.1).
  const signed = await applySignatureResult(
    tm,
    tm.jwt,
    key,
    tm.payload?.exp,
    false,
  );
  if (!signed) return false;

  return succeed(tm);
};
