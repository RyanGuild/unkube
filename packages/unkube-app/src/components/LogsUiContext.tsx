import {
  createContext,
  createSignal,
  useContext,
  type ParentProps,
} from "solid-js";

export type LogStreamKey = "cp" | string;

type LogsUi = {
  open: () => boolean;
  stream: () => LogStreamKey;
  focusToken: () => number;
  openLogs: (stream?: LogStreamKey) => void;
  setOpen: (open: boolean) => void;
  setStream: (stream: LogStreamKey) => void;
};

const Ctx = createContext<LogsUi>();

export function LogsUiProvider(props: ParentProps) {
  const [open, setOpen] = createSignal(false);
  const [stream, setStream] = createSignal<LogStreamKey>("cp");
  const [focusToken, setFocusToken] = createSignal(0);

  const api: LogsUi = {
    open,
    stream,
    focusToken,
    openLogs(next = "cp") {
      setStream(next);
      setOpen(true);
      setFocusToken((n) => n + 1);
    },
    setOpen,
    setStream,
  };

  return <Ctx.Provider value={api}>{props.children}</Ctx.Provider>;
}

export function useLogsUi() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useLogsUi outside provider");
  return ctx;
}
