import { describe, expect, it } from "vitest";
import en from "../assets/localization/en.json";
import itLocale from "../assets/localization/it.json";
import { getTranslations } from "./translations";

const enMessages = new Map(Object.entries(en as Record<string, string>));
const itMessages = new Map(Object.entries(itLocale as Record<string, string>));

/** Protocol / product terms intentionally kept in English in both locales. */
const ALLOWED_IDENTICAL_KEYS = new Set([
  "title",
  "lang_it",
  "lang_en",
  "header",
  "payload",
  "url_input_label",
  "entity_id_label",
  "export_tc",
  "discovery",
  "error_console_source_discovery",
  "trust_mark_id_placeholder",
  "subordinate_placeholder",
  "modal_ok",
  "logo",
]);

/** UI verbs that must not appear as standalone English leftovers in Italian. */
const FORBIDDEN_IT_UI_TERMS = [
  /\bSubmit\b/,
  /\bUpload View\b/i,
  /\bLogout\b/,
  /\bImmediate Subordinates\b/,
  /\bRemove All\b/,
  /\bAdd all this\b/,
  /\bSave View\b/,
  /\bImporta View\b/,
  /\bTipo di View\b/,
  /\bPayloadvalido\b/,
  /\bSecgli\b/,
  /\bRichiseta\b/,
  /\bbisongo\b/,
  /\binstanziata\b/,
];

describe("localization files", () => {
  it("share the same message keys", () => {
    expect([...itMessages.keys()].sort()).toEqual(
      [...enMessages.keys()].sort(),
    );
  });

  it("has non-empty values for every key", () => {
    for (const [key, value] of enMessages) {
      expect(value.trim().length, `en.${key}`).toBeGreaterThan(0);
      expect(itMessages.get(key)?.trim().length, `it.${key}`).toBeGreaterThan(
        0,
      );
    }
  });

  it("translates UI strings instead of copying English into Italian", () => {
    const identical = [...enMessages.keys()].filter((key) => {
      if (ALLOWED_IDENTICAL_KEYS.has(key)) return false;
      return enMessages.get(key) === itMessages.get(key);
    });

    expect(identical).toEqual([]);
  });

  it("avoids known English UI leftovers and typos in Italian", () => {
    for (const [key, value] of itMessages) {
      for (const pattern of FORBIDDEN_IT_UI_TERMS) {
        expect(value, `it.${key}`).not.toMatch(pattern);
      }
    }
  });

  it("resolves locale aliases through getTranslations", () => {
    expect(getTranslations("it")).toBe(itLocale);
    expect(getTranslations("it-IT")).toBe(itLocale);
    expect(getTranslations("en")).toBe(en);
    expect(getTranslations("en-US")).toBe(en);
  });
});
