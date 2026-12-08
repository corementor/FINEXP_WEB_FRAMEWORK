import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { ApiConfigService } from '@app/core/services';
import { ApiResponse } from '@app/core/models';

/**
 * Administrator actions on other users' MFA.
 */
@Injectable({
  providedIn: 'root',
})
export class MfaAdminService {
  private readonly http = inject(HttpClient);
  private readonly config = inject(ApiConfigService);

  /**
   * Resets a user's MFA (authenticator, recovery codes, sessions). Only after verifying their identity out of
   * band; the reason is recorded in the security log.
   */
  resetMfa(userId: string, reason: string): Observable<void> {
    return this.http
      .post<ApiResponse<void>>(`${this.config.baseUrl}/admin/users/${userId}/mfa/reset`, { reason })
      .pipe(map(() => undefined));
  }
}
