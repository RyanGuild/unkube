import { HashRouter, Route } from "@solidjs/router";
import { ClusterSessionProvider } from "./session/ClusterSessionContext";
import { Layout } from "./components/Layout";
import ClusterOverview from "./routes/ClusterOverview";
import CpPanel from "./routes/CpPanel";
import NodePanel from "./routes/NodePanel";
import PreviewPanel from "./routes/PreviewPanel";

function Shell(props: { children: any }) {
  return (
    <ClusterSessionProvider>
      <Layout>{props.children}</Layout>
    </ClusterSessionProvider>
  );
}

export default function App() {
  // HashRouter: soft client-side nav only — hard loads / HMR still kill kernels.
  return (
    <HashRouter root={Shell}>
      <Route path="/" component={ClusterOverview} />
      <Route path="/cluster" component={ClusterOverview} />
      <Route path="/cp" component={CpPanel} />
      <Route path="/nodes/:id" component={NodePanel} />
      <Route path="/preview" component={PreviewPanel} />
    </HashRouter>
  );
}
