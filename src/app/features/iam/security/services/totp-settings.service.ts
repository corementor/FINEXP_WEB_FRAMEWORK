import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { ApiConfigService } from '@app/core/services';
import { ApiResponse, MfaChangeResult, RecoveryCodes, TotpEnrollment, TotpStatus } from '@app/core/models';

/**
 * Authenticator app (TOTP) settings of the signed-in user.
 * Uses the access token (added by AuthInterceptor), unlike the login-time MFA calls.
 */
@Injectable({
  providedIn: 'root',
})
export class TotpSettingsService {
  private readonly http = inject(HttpClient);
  private readonly config = inject(ApiConfigService);

  getStatus(): Observable<TotpStatus> {
    return this.http
      .get<ApiResponse<TotpStatus>>(`${this.config.totpEndpoint}/status`)
      .pipe(map((response) => response.result));
  }

  /** Starts (or restarts) enrollment. The result contains the secret: render it, never store it. */
  startEnrollment(): Observable<TotpEnrollment> {
    return this.http
      .post<ApiResponse<TotpEnrollment>>(`${this.config.totpEndpoint}/enrollment`, {})
      .pipe(map((response) => response.result));
  }

  /**
   * Confirms a new authenticator (first one or replacement). The server ends every older session and returns
   * a fresh token plus new recovery codes; the caller must apply the token and show the codes once.
   */
  confirmEnrollment(code: string): Observable<MfaChangeResult> {
    return this.http
      .post<ApiResponse<MfaChangeResult>>(`${this.config.totpEndpoint}/enrollment/confirm`, { code })
      .pipe(map((response) => response.result));
  }

  /** Starts replacing the authenticator; needs a code from the current app or a recovery code. */
  startReplacement(code: string): Observable<TotpEnrollment> {
    return this.http
      .post<ApiResponse<TotpEnrollment>>(`${this.config.totpEndpoint}/replacement`, { code })
      .pipe(map((response) => response.result));
  }

  /** Turns MFA off; needs the password and a code from the app or a recovery code. Returns a fresh token. */
  disable(password: string, code: string): Observable<MfaChangeResult> {
    return this.http
      .post<ApiResponse<MfaChangeResult>>(`${this.config.totpEndpoint}/disable`, { password, code })
      .pipe(map((response) => response.result));
  }

  /** Replaces the recovery codes. Needs a current code from the authenticator app (step-up). */
  regenerateRecoveryCodes(code: string): Observable<string[]> {
    return this.http
      .post<ApiResponse<RecoveryCodes>>(`${this.config.totpEndpoint}/recovery-codes`, { code })
      .pipe(map((response) => response.result.recoveryCodes));
  }
}
