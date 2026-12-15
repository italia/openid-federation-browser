import React, { useEffect, useState } from "react";
import { Button } from "./Button";
import { FormattedMessage } from "react-intl";
import style from "../css/ContextMenu.module.css";

export interface AccordinAtomProps {
  accordinId: string;
  labelId?: string;
  label?: string;
  hiddenElement: React.ReactNode;
  titleClassName?: string;
  show?: boolean;
}

export const AccordionAtom = ({
  accordinId,
  labelId,
  label,
  hiddenElement,
  titleClassName,
  show = false,
}: AccordinAtomProps) => {
  const [open, setOpen] = useState(show);
  const collapseId = `${accordinId}-collapse`;

  useEffect(() => {
    setOpen(show);
  }, [show]);

  return (
    <div className="accordion-item">
      <div className="accordion-header" id={accordinId}>
        <Button
          action={() => setOpen((current) => !current)}
          text={labelId ? <FormattedMessage id={labelId} /> : <>{label}</>}
          btnClassName={`accordion-button ${open ? "show" : "collapsed"}`}
          textClassName={titleClassName || style.contextAccordinTitle}
          id={`${accordinId}-button`}
          ariaExpanded={open}
          ariaControls={collapseId}
        />
      </div>
      <div
        id={collapseId}
        className={`accordion-collapse ${open ? "show" : "collapse"}`}
        role="region"
        aria-labelledby={`${accordinId}-button`}
      >
        {hiddenElement}
      </div>
    </div>
  );
};
