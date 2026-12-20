import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../core/auth.service';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [FormsModule],
  template: `
    <main class="login-page">
      <section class="login-card">
        <div class="brand-mark">V</div>
        <p class="eyebrow">VYAPARSATHI · ADMIN</p>
        <h1>Welcome back</h1>
        <p class="login-subtitle">Sign in to manage your business operations.</p>
        @if (error) {
          <div class="alert error" role="alert">{{ error }}</div>
        }
        <form (ngSubmit)="submit()" #loginForm="ngForm">
          <label for="mobile">Mobile number</label>
          <input
            id="mobile"
            name="mobile"
            type="tel"
            inputmode="tel"
            autocomplete="username"
            required
            [(ngModel)]="mobileNumber"
            placeholder="Enter your mobile number"
          />
          <label for="password">Password</label>
          <input
            id="password"
            name="password"
            type="password"
            autocomplete="current-password"
            required
            [(ngModel)]="password"
            placeholder="Enter your password"
          />
          <button class="button primary login-button" type="submit" [disabled]="loading || !loginForm.valid">
            {{ loading ? 'Signing in…' : 'Sign in to dashboard' }}
          </button>
        </form>
        <p class="login-footnote">Administrator access only</p>
      </section>
      <p class="login-copyright">VyaparSathi Admin Portal</p>
    </main>
  `,
})
export class LoginComponent {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  mobileNumber = '';
  password = '';
  loading = false;
  error = '';

  submit(): void {
    if (this.loading) return;
    this.error = '';
    this.loading = true;
    this.auth.login(this.mobileNumber.trim(), this.password).subscribe({
      next: () => void this.router.navigate(['/admin']),
      error: (error: unknown) => {
        this.error = this.errorMessage(error);
        this.loading = false;
      },
    });
  }

  private errorMessage(error: unknown): string {
    if (error instanceof Error && error.message) return error.message;
    if (error instanceof HttpErrorResponse) {
      const message = error.error?.message;
      return typeof message === 'string'
        ? message
        : error.status === 0
          ? 'Unable to connect to the server. Please try again.'
          : `Sign in failed (${error.status}). Check your details and retry.`;
    }
    return 'Unable to sign in. Please try again.';
  }
}
