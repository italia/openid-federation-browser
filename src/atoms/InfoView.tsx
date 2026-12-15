import React from "react";
import { FormattedMessage } from "react-intl";

export interface InfoViewProps {
  id: string;
  infos: [string, React.ReactNode][];
}

export const InfoView = ({ id, infos }: InfoViewProps) => {
  const toRow = (info: [string, React.ReactNode], index: number) => (
    <tr key={`${id}-info${index}`}>
      <th scope="row">{<FormattedMessage id={info[0].toString()} />}</th>
      <td>{info[1]}</td>
    </tr>
  );

  return (
    <div className="container py-2">
      <table className="table table-sm align-middle mb-0 inspection-kv">
        <tbody>{infos.map(toRow)}</tbody>
      </table>
    </div>
  );
};
