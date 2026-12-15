import {
  createContext,
  createSignal,
  onCleanup,
  onMount,
  useContext,
  type ParentProps,
} from "solid-js";
import { getClusterSession } from "./cluster-session.js";

type Session = ReturnType<typeof getClusterSession>;
type Snap = ReturnType<Session["snapshot"]>;

const Ctx = createContext<{
  session: Session;
  snap: () => Snap;
}>();

export function ClusterSessionProvider(props: ParentProps) {
  const session = getClusterSession();
  const [snap, setSnap] = createSignal(session.snapshot());

  onMount(() => {
    const unsub = session.subscribe((s) => setSnap(s));
    void session.initSupport();
    onCleanup(() => {
      unsub();
      // Views must never dispose kernels — only document death / explicit Stop.
    });
  });

  return (
    <Ctx.Provider value={{ session, snap }}>{props.children}</Ctx.Provider>
  );
}

export function useClusterSession() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useClusterSession outside provider");
  return ctx;
}
