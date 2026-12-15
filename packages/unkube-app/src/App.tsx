import { HashRouter, Route } from "@solidjs/router";
import { ClusterSessionProvider } from "./session/ClusterSessionContext";
import { Layout } from "./components/Layout";
import ClusterOverview from "./routes/ClusterOverview";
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
