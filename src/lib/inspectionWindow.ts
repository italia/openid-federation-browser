export const INSPECTION_MIN_WIDTH = 320;
export const INSPECTION_DEFAULT_WIDTH = 544;
export const INSPECTION_WIDTH_KEY = "oidf-inspection-width";
export const INSPECTION_POPUP_NAME = "oidf-inspection";
export const INSPECTION_POPUP_FEATURES = [
  "width=800",
  "height=900",
  "resizable=yes",
  "scrollbars=yes",
].join(",");

const STYLE_FLAG = "data-inspection-style";
const styleStamps = new WeakMap<Document, string>();

export const inspectionMaxWidth = (viewport: number) =>
  Math.max(INSPECTION_MIN_WIDTH, Math.round(viewport * 0.8));

export const clampInspectionWidth = (value: number, viewport: number) => {
  const max = inspectionMaxWidth(viewport);
  if (!Number.isFinite(value)) return Math.min(INSPECTION_DEFAULT_WIDTH, max);
  return Math.min(max, Math.max(INSPECTION_MIN_WIDTH, Math.round(value)));
};

export const readInspectionWidth = (viewport: number) => {
  try {
    const stored = Number(localStorage.getItem(INSPECTION_WIDTH_KEY));
    if (Number.isFinite(stored) && stored > 0) {
      return clampInspectionWidth(stored, viewport);
    }
  } catch {
    /* private mode or unavailable storage */
  }
  return clampInspectionWidth(INSPECTION_DEFAULT_WIDTH, viewport);
};

export const storeInspectionWidth = (width: number) => {
  try {
    localStorage.setItem(INSPECTION_WIDTH_KEY, String(width));
  } catch {
    /* private mode or unavailable storage */
  }
};

export const syncDocumentStyles = (from: Document, to: Document) => {
  const nodes = Array.from(
    from.head.querySelectorAll<HTMLElement>(
      'link[rel="stylesheet"], link[rel="preconnect"], style',
    ),
  );
  const stamp = nodes
    .map((node) => {
      if (node instanceof HTMLLinkElement) {
        return `${node.rel}|${node.href}|${node.media}`;
      }
      return `style|${node.textContent ?? ""}`;
    })
    .join("\n");
  if (styleStamps.get(to) === stamp) return;
  styleStamps.set(to, stamp);
  to.head.querySelectorAll(`[${STYLE_FLAG}]`).forEach((node) => node.remove());
  nodes.forEach((node) => {
    const copy = node.cloneNode(true) as HTMLElement;
    copy.setAttribute(STYLE_FLAG, "true");
    to.head.appendChild(copy);
  });
};

export const openInspectionPopup = (title: string) => {
  const popup = window.open(
    "",
    INSPECTION_POPUP_NAME,
    INSPECTION_POPUP_FEATURES,
  );
  if (!popup) return null;

  try {
    const doc = popup.document;
    doc.open();
    doc.write(
      '<!DOCTYPE html><html><head><meta charset="utf-8"></head><body></body></html>',
    );
    doc.close();
    doc.documentElement.lang = document.documentElement.lang || "en";
    doc.title = title;
    doc.documentElement.style.height = "100%";
    const base = doc.createElement("base");
    base.href = document.baseURI;
    doc.head.appendChild(base);
    doc.body.style.margin = "0";
    doc.body.style.height = "100%";
    doc.body.style.background = "#fff";
    doc.body.style.overflow = "hidden";
    doc.body.style.color = "#1a1a1a";
    doc.body.style.fontFamily = '"Titillium Web", Helvetica, Arial, sans-serif';
    const mount = doc.createElement("div");
    mount.id = "inspection-root";
    mount.style.height = "100%";
    mount.style.minHeight = "100vh";
    mount.style.display = "flex";
    mount.style.flexDirection = "column";
    doc.body.appendChild(mount);
    syncDocumentStyles(document, doc);
    popup.focus();
    return { popup, mount };
  } catch {
    popup.close();
    return null;
  }
};
