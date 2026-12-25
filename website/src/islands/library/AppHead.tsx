import type { ReactNode } from "react";
import { Download01Icon } from "@hugeicons/core-free-icons";
import logo from "@/assets/logo.svg?url";
import type { CustomProperties } from "@/css-properties";
import { Icon } from "../../components/Icon";
import type { Messages } from "../../i18n/en";

export function AppHead({
  t,
  downloading,
  loading,
  progress,
  children,
}: {
  t: Messages["demo"];
  downloading: string;
  loading: boolean;
  progress: number;
  children: ReactNode;
}) {
  return (
    <div className="apphead">
      <b className="wordmark" aria-hidden="true">
        <img className="mark" alt="" src={logo} />
        <span>movo</span>
      </b>
      <span className="seg" aria-hidden="true">
        <span aria-current="true">{t.library}</span>
        <span>{t.ask}</span>
        <span>{t.settings}</span>
      </span>
      <span className="activity">
        {children}
        <span className={loading ? "loads on" : "loads"} aria-hidden="true">
          <Icon icon={Download01Icon} />
          <span>
            <i style={{ "--progress": `${progress}%` } satisfies CustomProperties} />
            <em>{downloading} · </em>
            <b>{progress}%</b>
          </span>
        </span>
      </span>
    </div>
  );
}
