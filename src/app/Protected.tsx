import type { ReactElement } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "./auth";

/**
 * Guard rute. Tanpa sesi → ke /login. Tanpa permission → kembali ke beranda.
 * `permission` kosong = semua pengguna terautentikasi boleh.
 */
export function Protected({
  permission,
  children,
}: {
  permission?: string;
  children: ReactElement;
}) {
  const { user, can } = useAuth();
  const loc = useLocation();

  if (!user) {
    return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  }
  if (permission && !can(permission)) {
    return <Navigate to="/" replace />;
  }
  return children;
}
