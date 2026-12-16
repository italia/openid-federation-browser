import {
  createFederation,
  installFederationIntercept,
  TRUST_ANCHOR,
  type FederationFixtures,
} from "../support/federation";

type Vec = { x: number; y: number; z: number };

type CanvasHandle = {
  getControls: () => {
    camera?: {
      matrixWorldInverse?: { elements: ArrayLike<number> };
      projectionMatrix?: { elements: ArrayLike<number> };
      updateMatrixWorld?: (force?: boolean) => void;
      updateProjectionMatrix?: () => void;
    };
  };
};

const forceEnglish = (win: Window) => {
  win.localStorage.setItem("ofb.lang", "en");
  win.localStorage.setItem("view-engine", "reagraph");
  Object.defineProperty(win.navigator, "language", {
    value: "en-US",
    configurable: true,
  });
};

const applyMat4 = (
  m: ArrayLike<number>,
  x: number,
  y: number,
  z: number,
  w: number,
) => ({
  x: m[0] * x + m[4] * y + m[8] * z + m[12] * w,
  y: m[1] * x + m[5] * y + m[9] * z + m[13] * w,
  z: m[2] * x + m[6] * y + m[10] * z + m[14] * w,
  w: m[3] * x + m[7] * y + m[11] * z + m[15] * w,
});

const canvasHandle = (doc: Document): CanvasHandle | null => {
  const root = doc.getElementById("root");
  if (!root) return null;
  const key = Object.keys(root).find((name) =>
    name.startsWith("__reactContainer"),
  );
  const fiber = key
    ? Object.getOwnPropertyDescriptor(root, key)?.value
    : undefined;
  const stack = [fiber];
  const seen = new Set<unknown>();
  while (stack.length > 0) {
    const current = stack.pop() as
      | {
          ref?: { current?: CanvasHandle };
          child?: unknown;
          sibling?: unknown;
        }
      | undefined;
    if (!current || seen.has(current)) continue;
    seen.add(current);
    const handle = current.ref?.current;
    if (handle && typeof handle.getControls === "function") return handle;
    if (current.child) stack.push(current.child);
    if (current.sibling) stack.push(current.sibling);
  }
  return null;
};

const livePositions = (doc: Document): Map<string, Vec> => {
  const root = doc.getElementById("root");
  const shot = new Map<string, Vec>();
  if (!root) return shot;
  const key = Object.keys(root).find((name) =>
    name.startsWith("__reactContainer"),
  );
  const fiber = key
    ? Object.getOwnPropertyDescriptor(root, key)?.value
    : undefined;
  const stack = [fiber];
  const seen = new Set<unknown>();
  const MapCtor = doc.defaultView?.Map;
  while (stack.length > 0) {
    const current = stack.pop() as
      | {
          child?: unknown;
          sibling?: unknown;
          memoizedState?: {
            memoizedState?: { current?: unknown };
            next?: unknown;
          } | null;
        }
      | undefined;
    if (!current || seen.has(current)) continue;
    seen.add(current);
    let hook = current.memoizedState;
    while (hook) {
      const map = hook.memoizedState?.current;
      const first =
        MapCtor && map instanceof MapCtor
          ? (map.values().next().value as
              | { x?: number; r?: number }
              | undefined)
          : undefined;
      if (first && typeof first.x === "number" && typeof first.r === "number")
        return map as Map<string, Vec>;
      hook = hook.next as typeof hook;
    }
    if (current.child) stack.push(current.child);
    if (current.sibling) stack.push(current.sibling);
  }
  return shot;
};

const screenOf = (
  doc: Document,
  at: Vec,
): { x: number; y: number } | undefined => {
  const handle = canvasHandle(doc);
  const camera = handle?.getControls()?.camera;
  const canvas = doc.querySelector(
    '[data-testid="graph-canvas"] canvas',
  ) as HTMLCanvasElement | null;
  if (!camera || !canvas) return;
  camera.updateMatrixWorld?.(true);
  camera.updateProjectionMatrix?.();
  const view = camera.matrixWorldInverse?.elements;
  const projection = camera.projectionMatrix?.elements;
  if (!view || !projection) return;
  const eye = applyMat4(view, at.x, at.y, at.z, 1);
  const clip = applyMat4(projection, eye.x, eye.y, eye.z, eye.w);
  if (!clip.w || clip.w < 0) return;
  const rect = canvas.getBoundingClientRect();
  return {
    x: rect.left + (clip.x / clip.w) * 0.5 * rect.width + rect.width / 2,
    y: rect.top + (1 - ((clip.y / clip.w) * 0.5 + 0.5)) * rect.height,
  };
};

const distance = (from: Vec, to: Vec) =>
  Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);

const pointer = (
  canvas: HTMLCanvasElement,
  type: string,
  x: number,
  y: number,
) => {
  canvas.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: x,
      clientY: y,
      button: 0,
      buttons: type === "pointerup" ? 0 : 1,
      pointerId: 1,
      pointerType: "mouse",
      isPrimary: true,
    }),
  );
};

describe("Three.js viewport undo", () => {
  let fixtures: FederationFixtures;

  before(() => {
    cy.clearLocalStorageSnapshot();
    cy.wrap(createFederation(), { timeout: 20000 }).then((created) => {
      fixtures = created as FederationFixtures;
    });
  });

  it("restores a dragged node", () => {
    Cypress.config("defaultCommandTimeout", 30000);
    installFederationIntercept(fixtures);
    cy.visit("/", { onBeforeLoad: forceEnglish });
    cy.get('[data-testid="input-value"]').type(TRUST_ANCHOR, { force: true });
    cy.get('[data-testid="submit-button"]').click({ force: true });
    cy.get('[data-testid="view-engine-select"]', { timeout: 15000 }).should(
      "have.value",
      "reagraph",
    );
    cy.get("canvas", { timeout: 15000 }).should("be.visible");
    cy.get('[data-testid="undo-view-button"]').should("be.disabled");

    cy.window().then({ timeout: 30000 }, async (win) => {
      const doc = win.document;
      const started = Date.now();
      let placed = livePositions(doc);
      while (Date.now() - started < 8000) {
        await new Promise((resolve) => setTimeout(resolve, 250));
        const next = livePositions(doc);
        const settled =
          placed.size >= 1 &&
          next.size >= 1 &&
          [...placed].every(([id, at]) => {
            const later = next.get(id);
            return later ? distance(at, later) < 0.05 : false;
          });
        placed = next;
        if (settled) break;
      }
      expect(placed.size, "laid out nodes").to.be.greaterThan(0);

      let target: {
        id: string;
        at: Vec;
        screen: { x: number; y: number };
      } | null = null;
      for (const [id, at] of placed) {
        const screen = screenOf(doc, at);
        if (!screen) continue;
        const canvas = doc.querySelector("canvas");
        const rect = canvas?.getBoundingClientRect();
        if (!rect) continue;
        if (
          screen.x < rect.left + 20 ||
          screen.x > rect.right - 20 ||
          screen.y < rect.top + 20 ||
          screen.y > rect.bottom - 20
        )
          continue;
        target = { id, at, screen };
        break;
      }
      expect(target, "node on screen").to.not.equal(null);
      const picked = target as {
        id: string;
        at: Vec;
        screen: { x: number; y: number };
      };
      const host = doc.querySelector(
        '[data-testid="graph-canvas"]',
      ) as HTMLElement;
      const epochBefore = host.getAttribute("data-view-epoch");
      const canvas = doc.querySelector(
        '[data-testid="graph-canvas"] canvas',
      ) as HTMLCanvasElement;
      pointer(canvas, "pointerdown", picked.screen.x, picked.screen.y);
      const steps = 14;
      for (let step = 1; step <= steps; step += 1) {
        await new Promise((resolve) => setTimeout(resolve, 40));
        pointer(
          canvas,
          "pointermove",
          picked.screen.x + (160 * step) / steps,
          picked.screen.y,
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 40));
      pointer(canvas, "pointerup", picked.screen.x + 160, picked.screen.y);
      await new Promise((resolve) => setTimeout(resolve, 300));

      const dropped = livePositions(doc).get(picked.id);
      expect(dropped, "dropped node").to.not.equal(undefined);
      const moved = distance(picked.at, dropped as Vec);
      expect(moved, "drag distance").to.be.greaterThan(1);

      const button = doc.querySelector(
        '[data-testid="undo-view-button"]',
      ) as HTMLButtonElement | null;
      expect(button?.disabled, "undo enabled after drag").to.equal(false);
      button?.click();
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(
        host.getAttribute("data-view-epoch"),
        "canvas remounted on undo",
      ).to.not.equal(epochBefore);

      const restoredAt = Date.now();
      let restored = dropped as Vec;
      while (Date.now() - restoredAt < 4000) {
        await new Promise((resolve) => setTimeout(resolve, 100));
        const now = livePositions(doc).get(picked.id);
        if (now && distance(picked.at, now) < 1) {
          restored = now;
          break;
        }
        if (now) restored = now;
      }
      expect(distance(picked.at, restored), "undo distance").to.be.lessThan(1);

      const epochAfterUndo = host.getAttribute("data-view-epoch");
      const redo = doc.querySelector(
        '[data-testid="redo-view-button"]',
      ) as HTMLButtonElement | null;
      expect(redo?.disabled, "redo enabled after undo").to.equal(false);
      redo?.click();
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(
        host.getAttribute("data-view-epoch"),
        "canvas remounted on redo",
      ).to.not.equal(epochAfterUndo);

      const redoneAt = Date.now();
      let redone = restored;
      while (Date.now() - redoneAt < 4000) {
        await new Promise((resolve) => setTimeout(resolve, 100));
        const now = livePositions(doc).get(picked.id);
        if (now && distance(dropped as Vec, now) < 1) {
          redone = now;
          break;
        }
        if (now) redone = now;
      }
      expect(distance(dropped as Vec, redone), "redo distance").to.be.lessThan(
        1,
      );
    });
  });
});
