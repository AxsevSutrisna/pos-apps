import React from "react";
import ReactDOM from "react-dom/client";
import { createHashRouter, RouterProvider } from "react-router-dom";
import "./index.css";
import { AuthProvider } from "@/app/auth";
import { Protected } from "@/app/Protected";
import { LoginPage } from "@/features/auth/LoginPage";
import { Dashboard } from "@/features/home/Dashboard";
import { KasirPage } from "@/features/pos/KasirPage";
import { ProdukPage } from "@/features/produk/ProdukPage";
import { PengaturanPage } from "@/features/pengaturan/PengaturanPage";
import { LaporanPage } from "@/features/laporan/LaporanPage";
import { PenggunaPage } from "@/features/pengguna/PenggunaPage";
import { PeranPage } from "@/features/peran/PeranPage";

// HashRouter: aman di dalam shell Tauri (URL protokol kustom tanpa server).
// Setiap rute dibatasi oleh permission (lihat domain/rbac.ts).
const router = createHashRouter([
  { path: "/login", element: <LoginPage /> },
  { path: "/", element: <Protected><Dashboard /></Protected> },
  {
    path: "/kasir",
    element: (
      <Protected permission="pos.use">
        <KasirPage />
      </Protected>
    ),
  },
  {
    path: "/produk",
    element: (
      <Protected permission="produk.view">
        <ProdukPage />
      </Protected>
    ),
  },
  {
    path: "/laporan",
    element: (
      <Protected permission="laporan.view">
        <LaporanPage />
      </Protected>
    ),
  },
  {
    path: "/pengaturan",
    element: (
      <Protected permission="pengaturan.manage">
        <PengaturanPage />
      </Protected>
    ),
  },
  {
    path: "/pengguna",
    element: (
      <Protected permission="users.manage">
        <PenggunaPage />
      </Protected>
    ),
  },
  {
    path: "/peran",
    element: (
      <Protected permission="roles.manage">
        <PeranPage />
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
