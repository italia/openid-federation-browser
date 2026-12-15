import React, { useEffect, useRef, useState } from "react";
import { useIntl } from "react-intl";
import sprite from "bootstrap-italia/dist/svg/sprites.svg";
import { AppLocale, useLocale } from "../lib/locale";

const OPTIONS: {
  code: AppLocale;
  labelId: "lang_it" | "lang_en";
  short: string;
}[] = [
  { code: "it", labelId: "lang_it", short: "ITA" },
  { code: "en", labelId: "lang_en", short: "EN" },
];

export const LangMenu = () => {
  const intl = useIntl();
  const { locale, setLocale } = useLocale();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const active = OPTIONS.find((option) => option.code === locale) ?? OPTIONS[1];
  const activeName = intl.formatMessage({ id: active.labelId });

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };

    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div className="nav-item dropdown it-header-lang-dropdown" ref={rootRef}>
      <button
        type="button"
        id="languagesDropButton"
        className="nav-link dropdown-toggle"
        aria-controls="language-menu"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={intl.formatMessage(
          { id: "lang_trigger" },
          { name: activeName },
        )}
        data-testid="lang-menu-toggle"
        onClick={() => setOpen((value) => !value)}
      >
        <span id="header-lang-active-hint" className="visually-hidden">
          {intl.formatMessage({ id: "lang_active_hint" })}
        </span>
        <span className="it-header-lang-label" aria-hidden="true">
          {active.short}
        </span>
        <svg className="icon icon-sm ms-1" aria-hidden="true">
          <use xlinkHref={`${sprite}#it-expand`} />
        </svg>
      </button>
      <div
        id="language-menu"
        className={`dropdown-menu dropdown-menu-end${open ? " show" : ""}`}
      >
        <div className="row">
          <div className="col-12">
            <div className="link-list-wrapper">
              <ul
                className="link-list"
                role="menu"
                aria-labelledby="languagesDropButton"
              >
                {OPTIONS.map((option) => {
                  const selected = option.code === locale;
                  return (
                    <li key={option.code}>
                      <button
                        type="button"
                        className={`dropdown-item list-item it-lang-option${selected ? " active" : ""}`}
                        data-lang={option.code}
                        role="menuitemradio"
                        aria-checked={selected}
                        aria-current={selected ? "true" : undefined}
                        data-testid={`lang-option-${option.code}`}
                        onClick={() => {
                          setLocale(option.code);
                          setOpen(false);
                        }}
                      >
                        <span lang={option.code}>
                          {intl.formatMessage({ id: option.labelId })}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
