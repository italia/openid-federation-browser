import React from "react";
import { useRef, useState, ChangeEvent } from "react";
import { FormattedMessage, useIntl } from "react-intl";
import { useNavigate } from "react-router-dom";
import { IconAtom } from "./Icon";
import { publishCurrentSession } from "../lib/discoveryRequest";
import { isStorageQuotaError } from "../lib/errors";
import { stageImportedDump } from "../lib/utils";

export const ViewImportAtom = () => {
  const navigate = useNavigate();
  const intl = useIntl();
  const busy = useRef(false);
  const [file, setFile] = useState<File | undefined>(undefined);
  const [fileName, setFileName] = useState<string | undefined>(undefined);
  const [fileSize, setFileSize] = useState<string | undefined>(undefined);
  const [importError, setImportError] = useState<string | undefined>(undefined);
  const [importing, setImporting] = useState(false);

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0];
    setImportError(undefined);
    if (!selected) {
      setFile(undefined);
      setFileName(undefined);
      setFileSize(undefined);
      return;
    }
    setFile(selected);
    setFileName(selected.name);
    setFileSize((selected.size / 1024).toFixed(2));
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
    <div className="container">
      <div className="row">
        <div className="col-10">
          {fileName && (
            <ul className="upload-file-list">
              <li className="upload-file success">
                <IconAtom
                  iconID="#it-file"
                  className="icon-sm"
                  isRounded={false}
                />
                <p>
                  <span className="visually-hidden">
                    <FormattedMessage id="loaded_file" />
                  </span>
                  {fileName}
                  <span className="upload-file-weight">{fileSize} KB</span>
                </p>
                <button disabled>
                  <IconAtom
                    iconID="#it-check"
                    className="icon-sm"
                    isRounded={false}
                  />
                </button>
              </li>
            </ul>
          )}
          <input
            type="file"
            className="upload"
            id="input-value"
            onChange={handleFileChange}
          />
          <label htmlFor="input-value">
            <IconAtom
              iconID="#it-upload"
              className="icon-sm"
              isRounded={false}
            />
            <span>
              <FormattedMessage id="upload_file" />
            </span>
          </label>
        </div>
      </div>
      {importError && (
        <div className="row">
          <div className="col-10">
            <div
              className="alert alert-danger"
              role="alert"
              style={{ fontSize: "14px" }}
            >
              {importError}
            </div>
          </div>
        </div>
      )}
      <div className="row">
        <div
          className="col-12"
          style={{ display: "flex", justifyContent: "flex-end" }}
        >
          <button
            className="btn btn-primary btn-sm py-2 px-4"
            style={{ fontSize: "14px" }}
            onClick={() => void uploadFile()}
            disabled={!file || importing}
            data-testid="restore-upload-button"
          >
            <IconAtom
              iconID="#it-arrow-up-circle"
              className="icon-sm icon-white"
              isRounded={false}
            />
            <span className="titillium-web-bold">
              <FormattedMessage id="trust_anchor_url_button" />
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
