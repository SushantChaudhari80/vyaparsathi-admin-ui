import { HttpBackend, HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, finalize, map, shareReplay, tap } from 'rxjs';
import { API_BASE_URL } from './api-config';

const SESSION_KEY = 'vyaparsathi_admin_session';

export interface AdminSession {
  accessToken: string;
  refreshToken: string;
  tokenType: string;
  user: {
    id: number;
    fullName: string;
    mobileNumber: string;
    role: string;
  };
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly rawHttp: HttpClient;
  private refreshRequest?: Observable<AdminSession>;

  constructor(backend: HttpBackend) {
    this.rawHttp = new HttpClient(backend);
  }

  get session(): AdminSession | null {
    const stored = sessionStorage.getItem(SESSION_KEY);
    if (!stored) return null;
    try {
      return JSON.parse(stored) as AdminSession;
    } catch {
      this.clearSession();
      return null;
    }
  }

  get isAdmin(): boolean {
    const session = this.session;
    return session?.user?.role === 'ADMIN' && !this.isAccessTokenExpired(session.accessToken);
  }

  login(mobileNumber: string, password: string): Observable<AdminSession> {
    this.clearSession();
    return this.http
      .post<AdminSession>(`${API_BASE_URL}/auth/login`, { mobileNumber, password })
      .pipe(
        tap((session) => {
          if (!session?.accessToken || !session?.user) {
            throw new Error('The server returned an invalid login response.');
          }
          if (session.user.role !== 'ADMIN') {
            throw new Error('This account does not have administrator access.');
          }
          this.saveSession(session);
        }),
      );
  }

  refresh(): Observable<AdminSession> {
    const refreshToken = this.session?.refreshToken;
    if (!refreshToken) {
      throw new Error('Refresh token is not available.');
    }
    if (!this.refreshRequest) {
      this.refreshRequest = this.rawHttp
        .post<Partial<AdminSession>>(`${API_BASE_URL}/auth/refresh`, { refreshToken })
        .pipe(
          map((tokens): AdminSession => {
            const current = this.session;
            if (!current || !tokens.accessToken || !tokens.refreshToken) {
              throw new Error('The server returned an invalid token refresh response.');
            }
            const updated: AdminSession = {
              ...current,
              accessToken: tokens.accessToken,
              refreshToken: tokens.refreshToken,
              tokenType: tokens.tokenType ?? 'Bearer',
            };
            this.saveSession(updated);
            return updated;
          }),
          finalize(() => (this.refreshRequest = undefined)),
          shareReplay(1),
        );
    }
    return this.refreshRequest;
  }

  logout(): Observable<void> {
    const refreshToken = this.session?.refreshToken;
    if (!refreshToken) {
      this.clearSession();
      return new Observable<void>((subscriber) => {
        subscriber.next();
        subscriber.complete();
      });
    }
    return this.http
      .post<void>(`${API_BASE_URL}/auth/logout`, { refreshToken })
      .pipe(finalize(() => this.clearSession()));
  }

  clearSession(): void {
    sessionStorage.removeItem(SESSION_KEY);
  }

  private saveSession(session: AdminSession): void {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  }

  private isAccessTokenExpired(accessToken: string): boolean {
    const payload = accessToken.split('.')[1];
    if (!payload) return true;

    try {
      const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
      const decoded = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
      const claims: unknown = JSON.parse(decoded);
      if (!claims || typeof claims !== 'object' || !('exp' in claims)) return false;
      const expiration = claims.exp;
      return typeof expiration !== 'number' || expiration * 1000 <= Date.now();
    } catch {
      return true;
    }
  }
}
