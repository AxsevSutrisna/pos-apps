import React from "react";
import ReactDOM from "react-dom/client";
import { createHashRouter, RouterProvider } from "react-router-dom";
import "./index.css";
import { AuthProvider } from "@/auth/AuthContext";
import { Protected } from "@/auth/Protected";
import { LoginPage } from "@/features/auth/LoginPage";
import { Dashboard } from "@/features/home/Dashboard";
import { KasirPage } from "@/features/pos/KasirPage";
import { ProdukPage } from "@/features/produk/ProdukPage";
import { PengaturanPage } from "@/features/pengaturan/PengaturanPage";
import { LaporanPage } from "@/features/laporan/LaporanPage";

// HashRouter: aman di dalam shell Tauri (URL protokol kustom tanpa server).
const router = createHashRouter([
  { path: "/login", element: <LoginPage /> },
  { path: "/", element: <Protected><Dashboard /></Protected> },
  { path: "/kasir", element: <Protected><KasirPage /></Protected> },
  {
    path: "/produk",
    element: (
      <Protected roles={["OWNER", "ADMIN"]}>
        <ProdukPage />
      </Protected>
    ),
  },
  {
    path: "/laporan",
    element: (
      <Protected roles={["OWNER", "ADMIN"]}>
        <LaporanPage />
      </Protected>
    ),
  },
  {
    path: "/pengaturan",
    element: (
      <Protected roles={["OWNER"]}>
        <PengaturanPage />
      </Protected>
    ),
  },
]);

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>
  </React.StrictMode>,
);
