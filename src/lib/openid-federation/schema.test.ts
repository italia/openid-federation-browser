import { describe, expect, it } from "vitest";
import {
  validateEntityConfigurationSchema,
  validateSubordinateStatementSchema,
} from "./schema";

describe("schema validators", () => {
  it("rejects an entity configuration that omits required claims", async () => {
    const [valid, errors] = await validateEntityConfigurationSchema({});
    expect(valid).toBe(false);
    expect(errors).toContain("required");
  });

  it("accepts an entity configuration with the required claims", async () => {
    const [valid] = await validateEntityConfigurationSchema({
      iss: "https://entity.example",
      sub: "https://entity.example",
      iat: 1,
      exp: 2,
      jwks: { keys: [] },
    });
    expect(valid).toBe(true);
  });

  it("rejects a subordinate statement that omits required claims", async () => {
    const [valid] = await validateSubordinateStatementSchema({
      iss: "https://a.example",
    });
    expect(valid).toBe(false);
  });
});
