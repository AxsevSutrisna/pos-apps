import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { getRepo } from "@/data/repo";
import { userCan } from "@/domain/rbac";
import type { User } from "@/domain/types";

const SESSION_KEY = "pos.session.v1";

interface AuthValue {
  user: User | null;
  can: (permission: string) => boolean;
  login: (username: string, pin: string) => Promise<User | null>;
  logout: () => void;
}

const AuthCtx = createContext<AuthValue | null>(null);

function loadSession(): User | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as User) : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(() => loadSession());

  const value = useMemo<AuthValue>(
    () => ({
      user,
      can: (permission: string) => userCan(user, permission),
      async login(username, pin) {
        const repo = await getRepo();
        const u = await repo.login(username, pin);
        if (u) {
          setUser(u);
          try {
            localStorage.setItem(SESSION_KEY, JSON.stringify(u));
          } catch {
            /* abaikan */
          }
        }
        return u;
      },
      logout() {
        setUser(null);
        try {
          localStorage.removeItem(SESSION_KEY);
        } catch {
          /* abaikan */
        }
      },
    }),
    [user],
  );

  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

export function useAuth(): AuthValue {
  const v = useContext(AuthCtx);
  if (!v) throw new Error("useAuth harus dipakai di dalam <AuthProvider>");
  return v;
}
