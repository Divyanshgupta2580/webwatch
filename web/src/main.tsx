import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "./index.css";
import { Layout } from "./components/Layout";
import { Overview } from "./pages/Overview";
import { Sites } from "./pages/Sites";
import { AddSite } from "./pages/AddSite";
import { SiteDetail } from "./pages/SiteDetail";
import { ChooseProducts } from "./pages/ChooseProducts";
import { Picker } from "./pages/Picker";
import { BulkAdd } from "./pages/BulkAdd";
import { ProductDetail } from "./pages/ProductDetail";
import { ChangeDetail, Changes } from "./pages/Changes";
import { Notifications } from "./pages/Notifications";
import { Settings } from "./pages/Settings";
import { registerServiceWorker } from "./lib/push";

// Apply the saved theme before first paint to avoid a flash.
try {
  const saved = localStorage.getItem("ww-theme");
  const dark = saved ? saved === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.classList.toggle("dark", dark);
} catch {
  /* storage unavailable */
}

// The service worker handles browser push notifications and their clicks.
void registerServiceWorker();

const qc = new QueryClient({ defaultOptions: { queries: { staleTime: 5_000, retry: 1, refetchOnWindowFocus: true } } });

function NotFound() {
  return <p className="text-muted">That page doesn't exist.</p>;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={qc}>
      <BrowserRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<Overview />} />
            <Route path="sites" element={<Sites />} />
            <Route path="sites/new" element={<AddSite />} />
            <Route path="sites/pick" element={<Picker />} />
            <Route path="sites/bulk" element={<BulkAdd />} />
            <Route path="sites/:id" element={<SiteDetail />} />
            <Route path="sites/:id/choose" element={<ChooseProducts />} />
            <Route path="products/:id" element={<ProductDetail />} />
            <Route path="changes" element={<Changes />} />
            <Route path="changes/:id" element={<ChangeDetail />} />
            <Route path="notifications" element={<Notifications />} />
            <Route path="settings" element={<Settings />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
