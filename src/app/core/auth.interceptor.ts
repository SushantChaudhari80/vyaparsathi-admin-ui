import {
  HttpContextToken,
  HttpErrorResponse,
  HttpInterceptorFn,
} from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, switchMap, throwError } from 'rxjs';
import { AuthService } from './auth.service';
import { API_BASE_URL } from './api-config';

const RETRIED = new HttpContextToken<boolean>(() => false);

export const authInterceptor: HttpInterceptorFn = (request, next) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const session = auth.session;
  const authenticated = session && request.url.startsWith(API_BASE_URL)
    ? request.clone({
        setHeaders: { Authorization: `${session.tokenType || 'Bearer'} ${session.accessToken}` },
      })
    : request;

  return next(authenticated).pipe(
    catchError((error: unknown) => {
      if (
        !(error instanceof HttpErrorResponse) ||
        error.status !== 401 ||
        !request.url.startsWith(API_BASE_URL) ||
        request.url.includes('/auth/login') ||
        request.url.includes('/auth/refresh') ||
        request.context.get(RETRIED)
      ) {
        return throwError(() => error);
      }

      if (!auth.session?.refreshToken) {
        auth.clearSession();
        void router.navigate(['/login']);
        return throwError(() => error);
      }

      return auth.refresh().pipe(
        switchMap((updated) =>
          next(
            request.clone({
              context: request.context.set(RETRIED, true),
              setHeaders: {
                Authorization: `${updated.tokenType || 'Bearer'} ${updated.accessToken}`,
              },
            }),
          ),
        ),
        catchError((refreshError: unknown) => {
          auth.clearSession();
          void router.navigate(['/login']);
          return throwError(() => refreshError);
        }),
      );
    }),
  );
};
