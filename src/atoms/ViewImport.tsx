import React, { useRef, useState, ChangeEvent } from "react";
import { FormattedMessage, useIntl } from "react-intl";
import { useNavigate } from "react-router-dom";
import { publishCurrentSession } from "../lib/discoveryRequest";
import { isStorageQuotaError } from "../lib/errors";
import { stageImportedDump } from "../lib/utils";
import style from "../css/ContextMenu.module.css";

export const ViewImportAtom = () => {
  const navigate = useNavigate();
  const intl = useIntl();
  const busy = useRef(false);
  const [file, setFile] = useState<File | undefined>(undefined);
  const [importError, setImportError] = useState<string | undefined>(undefined);
  const [importing, setImporting] = useState(false);

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    setImportError(undefined);
    setFile(e.target.files?.[0]);
  };

  const uploadFile = async () => {
    if (!file || busy.current) return;
    busy.current = true;
    setImporting(true);
    setImportError(undefined);
    try {
      await stageImportedDump(file);
      publishCurrentSession();
      navigate("/graphView", { replace: true });
    } catch (error) {
      setImportError(
        intl.formatMessage({
          id: isStorageQuotaError(error)
            ? "import_storage_quota"
            : "import_failed",
        }),
      );
    } finally {
      busy.current = false;
      setImporting(false);
    }
  };

  return (
    <>
      <div className={style.inlineSubmit}>
        <input
          type="file"
          className={`form-control ${style.inlineFile}`}
          id="import-file"
          onChange={handleFileChange}
          disabled={importing}
          aria-label={intl.formatMessage({ id: "upload_file" })}
        />
        <button
          type="button"
          className={`btn btn-primary ${style.inlineSubmitButton}`}
          onClick={() => void uploadFile()}
          disabled={!file || importing}
          data-testid="restore-upload-button"
        >
          <FormattedMessage id="trust_anchor_url_button" />
        </button>
      </div>
      {importError && (
        <div
          className="alert alert-danger mt-2 mb-0"
          role="alert"
          style={{ fontSize: "14px" }}
        >
          {importError}
        </div>
      )}
    </>
  );
};
