if (typeof globalThis.self === "undefined") {
  Object.assign(globalThis, { self: globalThis });
}
