import type { ReactElement } from "react";
import { Navigate, useLocation } from "react-router-dom";
import type { Role } from "@/db/types";
import { useAuth } from "./AuthContext";

/**
 * Guard rute. Tanpa sesi → ke /login. Peran tak diizinkan → kembali ke beranda.
 * `roles` kosong = semua pengguna terautentikasi boleh.
 */
export function Protected({
  roles,
  children,
}: {
  roles?: Role[];
  children: ReactElement;
}) {
  const { user } = useAuth();
  const loc = useLocation();

  if (!user) {
    return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  }
  if (roles && !roles.includes(user.role)) {
    return <Navigate to="/" replace />;
  }
  return children;
}
