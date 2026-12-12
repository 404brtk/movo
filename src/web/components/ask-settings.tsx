import { useTranslation } from "react-i18next";
import { jobError } from "../lib/errors.ts";
import { useId, useState, type ReactNode } from "react";
import {
  BubbleChatIcon,
  ComputerIcon,
  Delete02Icon,
  Key01Icon,
  LaptopIcon,
  Link01Icon,
  MoreHorizontalIcon,
  RefreshIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import { useQuery } from "@tanstack/react-query";
import {
  providerKinds,
  providerNames,
  type AiConnection,
  type LocalServer,
  type ProviderKind,
} from "../../shared/contracts/ask.ts";
import { parseServerAddress } from "../../shared/server-address.ts";
import { connectionModelsOptions, defaultModelOptions, localServersOptions } from "../lib/api.ts";
import {
  useConnectService,
  useDisconnectService,
  useModelGroups,
  useSetDefaultModel,
} from "../lib/ask-models.ts";
import { connectionLabel, reachLabels } from "../lib/ask-view.ts";
import { AccentIcon } from "./accent-icon.tsx";
import { ProviderKeyForm } from "./ask-key-form.tsx";
import { ModelPicker } from "./ask-model-picker.tsx";
import { ConfirmDialog } from "./confirm-dialog.tsx";
import { Spinner } from "./spinner.tsx";
import { StatusIndicator } from "./status-indicator.tsx";
import { Button, buttonVariants } from "./ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu.tsx";
import { Input } from "./ui/input.tsx";

function Row({
  icon,
  idle,
  title,
  description,
  trailing,
  children,
}: {
  icon: IconSvgElement;
  idle?: boolean;
  title: string;
  description: ReactNode;
  trailing?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <li className="border-t py-3 first:border-t-0">
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2">
        <span className="w-[30px] shrink-0">
          {idle ? (
            <HugeiconsIcon
              icon={icon}
              size={20}
              aria-hidden="true"
              className="block text-muted-foreground"
            />
          ) : (
            <AccentIcon icon={icon} size={20} />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[13.5px]/[normal] font-medium">{title}</p>
          <div className="mt-px text-xs/[18px] wrap-anywhere text-muted-foreground">
            {description}
          </div>
        </div>
        {trailing}
      </div>
      {children ? <div className="pl-11">{children}</div> : null}
    </li>
  );
}

function GroupHeading({ title, description }: { title: string; description: string }) {
  return (
    <div className="mt-8 mb-1.5">
      <h3 className="text-xs/[normal] font-medium text-muted-foreground">{title}</h3>
      <p className="mt-0.5 text-xs/[18px] text-pretty text-muted-foreground">{description}</p>
    </div>
  );
}

function DefaultModelField() {
  const { t } = useTranslation("ask");

  const [open, setOpen] = useState(false);
  const current = useQuery(defaultModelOptions);
  const { groups } = useModelGroups();
  const setDefault = useSetDefaultModel();
  return (
    <ul className="mt-2">
      <Row
        icon={BubbleChatIcon}
        title={t("newChatsModel")}
        description={
          setDefault.error ? (
            <span role="alert" className="text-destructive">
              {setDefault.error.message}
            </span>
          ) : groups.length === 0 ? (
            t("connectBelow")
          ) : (
            t("defaultModelInfo")
          )
        }
        trailing={
          groups.length === 0 ? null : (
            <div className="max-sm:basis-full max-sm:pl-11">
              <ModelPicker
                field={{ label: t("newChatsModel") }}
                value={current.data ?? null}
                local={false}
                disabled={setDefault.isPending}
                open={open}
                onOpenChange={setOpen}
                onChoose={(choice) => setDefault.mutate(choice)}
              />
            </div>
          )
        }
      />
    </ul>
  );
}

function RowMenu({
  label,
  items,
}: {
  label: string;
  items: { label: string; onSelect: () => void; danger?: boolean }[];
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon-sm" className="-mr-1.5" />}
        aria-label={label}
      >
        <HugeiconsIcon icon={MoreHorizontalIcon} aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[180px]">
        {items.map((item) => (
          <DropdownMenuItem
            key={item.label}
            variant={item.danger ? "destructive" : "default"}
            onClick={item.onSelect}
          >
            <HugeiconsIcon icon={item.danger ? Delete02Icon : RefreshIcon} aria-hidden="true" />
            {item.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function RemoveDialog({
  connection,
  open,
  onOpenChange,
}: {
  connection: AiConnection;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation("ask");

  const disconnect = useDisconnectService();
  const label = connectionLabel(connection);
  const isKey = connection.kind !== "server";
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      icon={Delete02Icon}
      title={isKey ? t("removeKeyTitle", { label }) : t("removeServerTitle", { label })}
      description={isKey ? t("disconnectKey", { label }) : t("disconnectServer")}
      keep={t("cancel")}
      confirm={isKey ? t("removeKey") : t("removeServer")}
      pending={t("removing")}
      severity="permanent"
      busy={disconnect.isPending}
      error={disconnect.error?.message ?? null}
      onConfirm={() => disconnect.mutate(connection.id, { onSuccess: () => onOpenChange(false) })}
    />
  );
}

const modelNames = (ids: readonly string[]) =>
  ids.length === 0 ? null : ids.slice(0, 4).join(", ") + (ids.length > 4 ? ", …" : "");

function Address({ baseUrl }: { baseUrl: string }) {
  return <span className="font-mono text-[11.5px]">{new URL(baseUrl).host}</span>;
}

function ServerRow({ connection }: { connection: AiConnection }) {
  const { t } = useTranslation("ask");

  const [removing, setRemoving] = useState(false);
  const models = useQuery(connectionModelsOptions(connection.id, connection.kind));
  const names = modelNames(models.data?.map((model) => model.id) ?? []);
  const status = models.isPending ? (
    <StatusIndicator tone="idle">{t("checking")}</StatusIndicator>
  ) : models.isError ? (
    <StatusIndicator tone="warning">{t("notRunning")}</StatusIndicator>
  ) : names ? (
    <StatusIndicator tone="success">{t("running")}</StatusIndicator>
  ) : (
    <StatusIndicator tone="idle">{t("idle")}</StatusIndicator>
  );
  return (
    <Row
      icon={connection.reach === "network" ? ComputerIcon : LaptopIcon}
      idle={models.isError}
      title={connectionLabel(connection, connection.reach === "this-computer")}
      description={
        <>
          {connection.reach ? t(reachLabels[connection.reach]) : null} ·{" "}
          {connection.baseUrl ? <Address baseUrl={connection.baseUrl} /> : null}
          {" · "}
          {models.isError ? t("noAnswer") : (names ?? t("noModel"))}
        </>
      }
      trailing={
        <>
          {status}
          <RowMenu
            label={t("moreFor", { label: connectionLabel(connection) })}
            items={[{ label: t("removeServer"), danger: true, onSelect: () => setRemoving(true) }]}
          />
          <RemoveDialog connection={connection} open={removing} onOpenChange={setRemoving} />
        </>
      }
    />
  );
}

function DetectedRow({ server }: { server: LocalServer }) {
  const { t } = useTranslation("ask");

  const connect = useConnectService();
  const names = modelNames(server.modelIds);
  return (
    <Row
      icon={LaptopIcon}
      title={server.name}
      description={
        connect.error ? (
          <span role="alert" className="text-destructive">
            {connect.error.message}
          </span>
        ) : (
          <>
            {t("computerSeparator")} <Address baseUrl={server.baseUrl} /> · {names ?? t("noModel")}
          </>
        )
      }
      trailing={
        names ? (
          <Button
            size="sm"
            variant="outline"
            aria-busy={connect.isPending}
            disabled={connect.isPending}
            onClick={() => connect.mutate({ request: { kind: "server", baseUrl: server.baseUrl } })}
          >
            {connect.isPending ? <Spinner /> : null}
            {t("useModel")}
          </Button>
        ) : (
          <StatusIndicator tone="idle">{t("idle")}</StatusIndicator>
        )
      }
    >
      {names ? null : (
        <p className="mt-1.5 text-[12.5px] text-muted-foreground">
          {t("loadModel", { name: server.name })}
        </p>
      )}
    </Row>
  );
}

function AnotherServer() {
  const { t } = useTranslation("ask");

  const addressId = useId();
  const keyId = useId();
  const [open, setOpen] = useState(false);
  const [address, setAddress] = useState("");
  const [apiKey, setApiKey] = useState("");
  const connect = useConnectService();
  const parsed = parseServerAddress(address);
  const invalid = "error" in parsed;
  const close = () => {
    setOpen(false);
    setAddress("");
    setApiKey("");
    connect.reset();
  };
  const hint = !address.trim()
    ? t("serverLocation")
    : invalid
      ? jobError(parsed.error)
      : parsed.reach === "this-computer"
        ? t("computer")
        : parsed.url.protocol === "https:"
          ? t("network")
          : t("httpWarning");
  return (
    <Row
      icon={Link01Icon}
      idle
      title={t("otherServer")}
      description={t("otherServerInfo")}
      trailing={
        open ? null : (
          <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
            {t("addAddress")}
          </Button>
        )
      }
    >
      {open ? (
        <form
          className="mt-3 grid gap-2.5"
          onSubmit={(event) => {
            event.preventDefault();
            connect.mutate(
              { request: { kind: "server", baseUrl: address, ...(apiKey ? { apiKey } : {}) } },
              { onSuccess: close },
            );
          }}
        >
          <label htmlFor={addressId} className="sr-only">
            {t("serverAddress")}
          </label>
          <Input
            id={addressId}
            value={address}
            onChange={(event) => setAddress(event.target.value)}
            placeholder="http://192.168.1.20:11434"
            autoComplete="off"
            spellCheck={false}
            required
            className="h-9 font-mono text-[12.5px]"
            aria-invalid={connect.isError || (address.trim() !== "" && invalid) || undefined}
          />
          <label htmlFor={keyId} className="sr-only">
            {t("serverKey")}
          </label>
          <Input
            id={keyId}
            type="password"
            value={apiKey}
            onChange={(event) => setApiKey(event.target.value)}
            placeholder={t("serverKey")}
            autoComplete="off"
            className="h-9"
          />
          {connect.error ? (
            <p role="alert" className="text-[12.5px] wrap-anywhere text-destructive">
              {connect.error.message}
            </p>
          ) : (
            <p className="text-[12.5px] text-muted-foreground">{hint}</p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={close}>
              {t("cancel")}
            </Button>
            <Button
              type="submit"
              size="sm"
              aria-busy={connect.isPending}
              disabled={connect.isPending || invalid}
            >
              {connect.isPending ? <Spinner /> : null}
              {connect.isPending ? t("checking") : t("connect")}
            </Button>
          </div>
        </form>
      ) : null}
    </Row>
  );
}

function NoServerFound() {
  const { t } = useTranslation("ask");

  const local = useQuery(localServersOptions);
  return (
    <div className="mt-2 ml-11 rounded-xl p-4 shadow-[inset_0_0_0_1px_var(--color-border)]">
      <p className="text-[13.5px] font-medium">{t("serverMissing")}</p>
      <p className="mt-0.5 text-[12.5px] text-muted-foreground">{t("supportedServers")}</p>
      <div className="mt-3 flex gap-2">
        <Button
          variant="outline"
          size="sm"
          aria-label={t("checkServers")}
          aria-busy={local.isFetching}
          disabled={local.isFetching}
          onClick={() => void local.refetch()}
        >
          {local.isFetching ? <Spinner /> : null}
          {t("checkAgain")}
        </Button>
        <a
          href="https://ollama.com/download"
          target="_blank"
          rel="noreferrer"
          className={buttonVariants({ variant: "ghost", size: "sm" })}
        >
          {t("getOllama")}
        </a>
      </div>
    </div>
  );
}

function LocalModels({ servers }: { servers: AiConnection[] }) {
  const { t } = useTranslation("ask");

  const local = useQuery(localServersOptions);
  const connected = new Set(servers.map((server) => server.baseUrl));
  const detected = (local.data ?? []).filter((server) => !connected.has(server.baseUrl));
  return (
    <>
      <GroupHeading title={t("localModels")} description={t("localPrivacy")} />
      {servers.length === 0 && detected.length === 0 && local.isSuccess ? <NoServerFound /> : null}
      <ul>
        {servers.map((server) => (
          <ServerRow key={server.id} connection={server} />
        ))}
        {detected.map((server) => (
          <DetectedRow key={server.baseUrl} server={server} />
        ))}
        <AnotherServer />
      </ul>
    </>
  );
}

function ProviderRow({ kind, connection }: { kind: ProviderKind; connection?: AiConnection }) {
  const { t } = useTranslation("ask");

  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const models = useQuery({
    ...connectionModelsOptions(connection?.id ?? "", kind),
    enabled: connection !== undefined,
  });
  const name = providerNames[kind];
  const description = connection
    ? [
        t("keyEnding", { hint: connection.keyHint }),
        models.data ? t("models", { count: models.data.length }) : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : editing
      ? t("pasteToConnect")
      : t(kind);
  return (
    <Row
      icon={Key01Icon}
      idle={!connection && !editing}
      title={name}
      description={description}
      trailing={
        connection ? (
          <>
            <StatusIndicator tone={models.isError ? "warning" : "success"}>
              {models.isError ? t("checkKey") : t("connected")}
            </StatusIndicator>
            <RowMenu
              label={t("moreFor", { label: name })}
              items={[
                { label: t("replaceKey"), onSelect: () => setEditing(true) },
                { label: t("removeKey"), danger: true, onSelect: () => setRemoving(true) },
              ]}
            />
            <RemoveDialog connection={connection} open={removing} onOpenChange={setRemoving} />
          </>
        ) : editing ? null : (
          <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
            {t("addKey")}
          </Button>
        )
      }
    >
      {editing ? (
        <div className="mt-3">
          <ProviderKeyForm
            kind={kind}
            linkText={t("createKeyOn")}
            onDone={() => setEditing(false)}
          />
        </div>
      ) : null}
    </Row>
  );
}

function WhatIsSent() {
  const { t } = useTranslation("ask");

  const rows = [
    [t("sent"), t("sentData")],
    [t("neverSent"), t("privateData")],
    [t("localModel"), t("staysLocal")],
  ] as const;
  return (
    <dl className="mt-8 grid grid-cols-[110px_1fr] gap-x-4 gap-y-1.5 rounded-xl bg-subtle px-4 py-3.5 text-[12.5px]/[18px] shadow-[inset_0_0_0_1px_var(--color-border)] max-sm:grid-cols-1">
      {rows.map(([term, detail]) => (
        <div key={term} className="contents">
          <dt className="text-muted-foreground">{term}</dt>
          <dd className="text-pretty max-sm:mb-1.5">{detail}</dd>
        </div>
      ))}
    </dl>
  );
}

export function AskSettings() {
  const { t } = useTranslation("ask");

  const { connections } = useModelGroups({ enabled: true });
  const all = connections.data ?? [];
  return (
    <>
      {connections.isError ? (
        <p role="alert" className="mt-3 text-xs text-destructive">
          {connections.error.message}
        </p>
      ) : null}
      <DefaultModelField />
      <LocalModels servers={all.filter((connection) => connection.kind === "server")} />
      <GroupHeading title={t("withKey")} description={t("billing")} />
      <ul>
        {providerKinds.map((kind) => {
          const connection = all.find((entry) => entry.kind === kind);
          return connection ? (
            <ProviderRow key={kind} kind={kind} connection={connection} />
          ) : (
            <ProviderRow key={kind} kind={kind} />
          );
        })}
      </ul>
      <WhatIsSent />
    </>
  );
}
