import { Injectable, inject } from '@angular/core';
import { Observable, throwError, of } from 'rxjs';
import { tap, map, catchError } from 'rxjs/operators';
import { AuthService, LoggerService } from '@app/core/services';
import { MfaChallenge, TotpEnrollment } from '@app/core/models';
import { ValidationService } from '@app/shared/services/validation.service';

export interface LoginRequest {
  email: string;
  password: string;
}

export interface LoginResponse {
  success: boolean;
  message: string;
  redirectUrl: string;
  /** Present when the password was right but a second factor is still needed. */
  mfa?: MfaChallenge;
}

/**
 * Login/Auth Facade Service
 * Orchestrates authentication flow for the login feature
 */
@Injectable({
  providedIn: 'root',
})
export class LoginFacadeService {
  private readonly auth = inject(AuthService);
  private readonly logger = inject(LoggerService);
  private readonly validator = inject(ValidationService);

  /**
   * Authenticate user with email/password and validation
   * Returns observable that completes when login is successful
   */
  loginUser(request: LoginRequest): Observable<LoginResponse> {
    this.logger.debug('Login facade: attempting login', { email: request.email });

    // Pre-login validation
    if (!request.email || !request.password) {
      const error = 'Email and password are required';
      this.logger.warn('Login facade: validation failed', { error });
      return throwError(() => new Error(error));
    }

    if (!request.email.includes('@')) {
      const error = 'Invalid email format';
      this.logger.warn('Login facade: validation failed', { error });
      return throwError(() => new Error(error));
    }

    if (request.password.length < 6) {
      const error = 'Password must be at least 6 characters';
      this.logger.warn('Login facade: validation failed', { error });
      return throwError(() => new Error(error));
    }

    return this.auth.login(request.email, request.password).pipe(
      map((result): LoginResponse => {
        if (result.kind === 'mfa') {
          return {
            success: true,
            message: 'Second factor required',
            redirectUrl: '/dashboard/finance',
            mfa: result.challenge,
          };
        }
        this.logger.info('Login facade: login successful', { email: request.email });
        return {
          success: true,
          message: 'Login successful',
          redirectUrl: '/dashboard/finance',
        };
      }),
      catchError((error) => {
        this.logger.error('Login facade: login failed', error);
        return throwError(() => error);
      }),
    );
  }

  /**
   * Second login step: verify a code from the authenticator app
   */
  verifyMfaCode(mfaToken: string, code: string): Observable<void> {
    return this.auth.verifyMfa(mfaToken, code);
  }

  /**
   * Forced enrollment during login: get the QR code
   */
  startMfaEnrollment(mfaToken: string): Observable<TotpEnrollment> {
    return this.auth.startMfaEnrollment(mfaToken);
  }

  /**
   * Forced enrollment during login: confirm the first code and sign in; returns the first recovery codes
   */
  confirmMfaEnrollment(mfaToken: string, code: string): Observable<string[]> {
    return this.auth.confirmMfaEnrollment(mfaToken, code);
  }

  /**
   * Second login step with a recovery code; returns how many codes are left
   */
  verifyRecoveryCode(mfaToken: string, code: string): Observable<number> {
    return this.auth.verifyRecoveryCode(mfaToken, code);
  }

  /**
   * Check if user is currently authenticated
   */
  isAuthenticated(): boolean {
    return this.auth.isAuthenticated();
  }

  /**
   * Get current authenticated user
   */
  getCurrentUser() {
    return this.auth.getCurrentUser();
  }
}
