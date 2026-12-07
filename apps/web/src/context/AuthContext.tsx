"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";

export type UserRole = "learner" | "instructor" | "course_author" | "assessor" | "admin";

export interface AuthUser {
  id: string;
  email: string;
  role: UserRole;
  fullName: string;
  department: string;
  initials: string;
}

interface AuthContextValue {
  user: AuthUser | null;
  accessToken: string | null;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<AuthUser>;
  register: (payload: {
    email: string;
    password: string;
    fullName: string;
    department?: string;
  }) => Promise<AuthUser>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const ACCESS_KEY = "edusphere_access_token";
const REFRESH_KEY = "edusphere_refresh_token";
const USER_KEY = "edusphere_user";

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const storedAccess = window.localStorage.getItem(ACCESS_KEY);
    const storedRefresh = window.localStorage.getItem(REFRESH_KEY);
    const storedUser = window.localStorage.getItem(USER_KEY);

    if (storedAccess && storedUser) {
      setAccessToken(storedAccess);
      try {
        setUser(JSON.parse(storedUser) as AuthUser);
      } catch {
        window.localStorage.removeItem(USER_KEY);
      }

      apiFetch<{ user: AuthUser }>("/auth/me", { token: storedAccess })
        .then((res) => {
          setUser(res.user);
          window.localStorage.setItem(USER_KEY, JSON.stringify(res.user));
        })
        .catch(async () => {
          if (storedRefresh) {
            try {
              const rotated = await apiFetch<{ accessToken: string; refreshToken: string }>(
                "/auth/refresh",
                {
                  method: "POST",
                  body: JSON.stringify({ refreshToken: storedRefresh }),
                }
              );
              setAccessToken(rotated.accessToken);
              window.localStorage.setItem(ACCESS_KEY, rotated.accessToken);
              window.localStorage.setItem(REFRESH_KEY, rotated.refreshToken);
              const me = await apiFetch<{ user: AuthUser }>("/auth/me", {
                token: rotated.accessToken,
              });
              setUser(me.user);
              window.localStorage.setItem(USER_KEY, JSON.stringify(me.user));
              return;
            } catch {
              // Fall through and clear session
            }
          }
          window.localStorage.removeItem(ACCESS_KEY);
          window.localStorage.removeItem(REFRESH_KEY);
          window.localStorage.removeItem(USER_KEY);
          setAccessToken(null);
          setUser(null);
        })
        .finally(() => setIsLoading(false));
    } else {
      setIsLoading(false);
    }
  }, []);

  const persistSession = (data: {
    user: AuthUser;
    accessToken: string;
    refreshToken: string;
  }) => {
    window.localStorage.setItem(ACCESS_KEY, data.accessToken);
    window.localStorage.setItem(REFRESH_KEY, data.refreshToken);
    window.localStorage.setItem(USER_KEY, JSON.stringify(data.user));
    setAccessToken(data.accessToken);
    setUser(data.user);
  };

  const login = useCallback(async (email: string, password: string) => {
    const res = await apiFetch<{ user: AuthUser; accessToken: string; refreshToken: string }>(
      "/auth/login",
      {
        method: "POST",
        body: JSON.stringify({ email, password }),
      }
    );
    persistSession(res);
    return res.user;
  }, []);

  const register = useCallback(
    async (payload: { email: string; password: string; fullName: string; department?: string }) => {
      const res = await apiFetch<{ user: AuthUser; accessToken: string; refreshToken: string }>(
        "/auth/register",
        {
          method: "POST",
          body: JSON.stringify(payload),
        }
      );
      persistSession(res);
      return res.user;
    },
    []
  );

  const logout = useCallback(async () => {
    const refreshToken = window.localStorage.getItem(REFRESH_KEY);
    if (refreshToken) {
      await apiFetch("/auth/logout", {
        method: "POST",
        body: JSON.stringify({ refreshToken }),
      }).catch(() => undefined);
    }
    window.localStorage.removeItem(ACCESS_KEY);
    window.localStorage.removeItem(REFRESH_KEY);
    window.localStorage.removeItem(USER_KEY);
    setAccessToken(null);
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider value={{ user, accessToken, isLoading, login, register, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
