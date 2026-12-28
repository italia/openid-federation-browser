import * as jose from "jose";
import { NodeInfo, EntityConfigurationPayload, EntityType } from "./types";

export const jsonToPublicKey = (jwk: { [key: string]: string | string[] }) => {
  if (jwk.kty === "RSA") {
    return {
      kid: jwk.kid,
      kty: jwk.kty,
      key_ops: jwk.key_ops,
      n: jwk.n,
      e: jwk.e,
      alg: jwk.alg,
    } as jose.JWK;
  } else if (jwk.kty === "EC") {
    return {
      kid: jwk.kid,
      kty: jwk.kty,
      key_ops: jwk.key_ops,
      x: jwk.x,
      y: jwk.y,
      crv: jwk.crv,
      alg: jwk.alg,
    } as jose.JWK;
  } else if (jwk.kty === "OKP") {
    return {
      kid: jwk.kid,
      kty: jwk.kty,
      key_ops: jwk.key_ops,
      crv: jwk.crv,
      x: jwk.x,
      alg: jwk.alg,
    } as jose.JWK;
  }

  throw new Error(`Unsupported key type ${jwk.kty}`);
};

export const getFetchEndpoint = (payload: EntityConfigurationPayload) =>
  payload.metadata?.federation_entity?.federation_fetch_endpoint;
export const hasFetchEndpoint = (payload: EntityConfigurationPayload) =>
  getFetchEndpoint(payload) ? true : false;
export const getAuthorityHints = (payload: EntityConfigurationPayload) =>
  payload.authority_hints;
export const hasAuthorityHints = (payload: EntityConfigurationPayload) =>
  (getAuthorityHints(payload)?.length ?? 0) > 0;
export const getEntityTypes = (payload: EntityConfigurationPayload) =>
  Object.keys(payload.metadata);

export const setEntityType = (info: NodeInfo): void => {
  if (!hasFetchEndpoint(info.ec.payload)) {
    info.type = EntityType.Leaf;
    return;
  }

  if (hasAuthorityHints(info.ec.payload)) {
    info.type = EntityType.Intermediate;
    return;
  }

  info.type = EntityType.Anchor;
};

/** Subordinates to load on the next recursive wave. Only federation intermediates descend. */
export const intermediateSubordinates = (
  info: NodeInfo | undefined,
): string[] => {
  if (!info || info.type !== EntityType.Intermediate) return [];
  if (!info.immDependants || info.immDependants.length === 0) return [];
  return info.immDependants;
};
