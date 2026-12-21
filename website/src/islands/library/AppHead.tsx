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
}: {
  t: Messages["demo"];
  downloading: string;
  loading: boolean;
  progress: number;
}) {
  return (
    <div className="apphead" aria-hidden="true">
      <b className="wordmark">
        <img className="mark" alt="" src={logo} />
        <span>movo</span>
      </b>
      <span className="seg">
        <span aria-current="true">{t.library}</span>
        <span>{t.ask}</span>
        <span>{t.settings}</span>
      </span>
      <span className={loading ? "loads on" : "loads"}>
        <Icon icon={Download01Icon} />
        <span>
          <i style={{ "--progress": `${progress}%` } satisfies CustomProperties} />
          <em>{downloading} · </em>
          <b>{progress}%</b>
        </span>
      </span>
    </div>
  );
}
