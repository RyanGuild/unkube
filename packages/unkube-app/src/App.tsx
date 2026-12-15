import { HashRouter, Route } from "@solidjs/router";
import { ClusterSessionProvider } from "./session/ClusterSessionContext";
import { LogsUiProvider } from "./components/LogsUiContext";
import { Layout } from "./components/Layout";
import ClusterOverview from "./routes/ClusterOverview";
import NewCluster from "./routes/NewCluster";
import CpPanel from "./routes/CpPanel";
import NodePanel from "./routes/NodePanel";
import NodesPanel from "./routes/NodesPanel";
import PodsPanel from "./routes/PodsPanel";
import ServicesPanel from "./routes/ServicesPanel";
import IngressesPanel from "./routes/IngressesPanel";
import PreviewPanel from "./routes/PreviewPanel";

function Shell(props: { children: any }) {
  return (
    <ClusterSessionProvider>
      <LogsUiProvider>
        <Layout>{props.children}</Layout>
      </LogsUiProvider>
    </ClusterSessionProvider>
  );
}

export default function App() {
  // HashRouter: soft client-side nav only — hard loads / HMR still kill kernels.
  return (
    <HashRouter root={Shell}>
      <Route path="/" component={ClusterOverview} />
      <Route path="/cluster" component={ClusterOverview} />
      <Route path="/clusters/new" component={NewCluster} />
      <Route path="/nodes" component={NodesPanel} />
      <Route path="/nodes/:id" component={NodePanel} />
      <Route path="/pods" component={PodsPanel} />
      <Route path="/services" component={ServicesPanel} />
      <Route path="/ingresses" component={IngressesPanel} />
      <Route path="/cp" component={CpPanel} />
      <Route path="/preview" component={PreviewPanel} />
    </HashRouter>
  );
}
