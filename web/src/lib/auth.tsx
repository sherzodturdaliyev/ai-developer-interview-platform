import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { api, logoutRemote, onSessionChange, sessionStore, type Session, type User } from "./api";

interface AuthValue {
  user: User | null;
  login(email: string, password: string): Promise<User>;
  register(input: { fullName: string; email: string; password: string; companySlug?: string }): Promise<User>;
  logout(): Promise<void>;
}

const Ctx = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(() => sessionStore.get()?.user ?? null);
  useEffect(() => onSessionChange(() => setUser(sessionStore.get()?.user ?? null)), []);

  const login = useCallback(async (email: string, password: string) => {
    const s = await api.publicPost<Session>("/auth/login", { email, password });
    sessionStore.set(s);
    return s.user;
  }, []);
  const register = useCallback(async (input: { fullName: string; email: string; password: string; companySlug?: string }) => {
    const s = await api.publicPost<Session>("/auth/register", input);
    sessionStore.set(s);
    return s.user;
  }, []);
  const logout = useCallback(() => logoutRemote(), []);

  return <Ctx.Provider value={{ user, login, register, logout }}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("AuthProvider yo'q");
  return v;
}

export const isStaff = (u: User | null) => !!u && u.role !== "CANDIDATE";
