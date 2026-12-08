import { Component, OnInit, ViewChild, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { APP_UI_COMPONENTS } from '@app/shared/components/ui-base';
import { ToastService } from '@app/shared/components/ui-base/toast.service';
import { AuthService } from '@app/core/services';
import { TotpEnrollment, TotpStatus } from '@app/core/models';
import { TotpSettingsService } from '../services/totp-settings.service';
import {
  TOTP_CODE_PATTERN,
  TotpEnrollmentPanelComponent,
  normalizeTotpCode,
} from './totp-enrollment-panel.component';
import { RecoveryCodesPanelComponent } from './recovery-codes-panel.component';

/** At or below this many recovery codes, the page urges the user to generate new ones. */
const LOW_RECOVERY_CODES = 3;

/**
 * Security settings: turn on two-factor authentication with an authenticator app and manage recovery codes.
 */
@Component({
  selector: 'app-security-settings',
  standalone: true,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    TotpEnrollmentPanelComponent,
    RecoveryCodesPanelComponent,
    ...APP_UI_COMPONENTS,
  ],
  templateUrl: './security-settings.component.html',
})
export class SecuritySettingsComponent implements OnInit {
  private readonly totpSettings = inject(TotpSettingsService);
  private readonly toast = inject(ToastService);
  private readonly route = inject(ActivatedRoute);
  private readonly auth = inject(AuthService);

  @ViewChild(TotpEnrollmentPanelComponent) private enrollmentPanel?: TotpEnrollmentPanelComponent;

  readonly lowRecoveryCodes = LOW_RECOVERY_CODES;
  readonly accountName = this.auth.getCurrentUser()?.email ?? '';

  readonly status = signal<TotpStatus | null>(null);
  readonly enrollment = signal<TotpEnrollment | null>(null);
  /** A new set of recovery codes, shown once until the user confirms saving them. */
  readonly newRecoveryCodes = signal<string[] | null>(null);
  /** Remaining codes after signing in with a recovery code (from the login redirect), else null. */
  readonly recoveryCodeUsed = signal<number | null>(null);
  readonly showRegenerate = signal(false);
  readonly isLoading = signal(true);
  readonly isBusy = signal(false);
  readonly error = signal<string | null>(null);

  readonly regenerateCodeControl = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.pattern(TOTP_CODE_PATTERN)],
  });
  readonly regenerateForm = new FormGroup({ code: this.regenerateCodeControl });

  readonly showReplace = signal(false);
  // A code from the current app, or a recovery code when the phone is lost.
  readonly replaceCodeControl = new FormControl('', { nonNullable: true, validators: [Validators.required] });
  readonly replaceForm = new FormGroup({ code: this.replaceCodeControl });

  readonly showDisable = signal(false);
  readonly disableForm = new FormGroup({
    password: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    code: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
  });

  ngOnInit(): void {
    const used = this.route.snapshot.queryParamMap.get('recoveryCodeUsed');
    if (used !== null && !Number.isNaN(Number(used))) {
      this.recoveryCodeUsed.set(Number(used));
    }
    this.loadStatus();
  }

  loadStatus(): void {
    this.isLoading.set(true);
    this.totpSettings.getStatus().subscribe({
      next: (status) => {
        this.status.set(status);
        this.isLoading.set(false);
      },
      error: (err) => {
        this.error.set(err?.message || 'Could not load your security settings.');
        this.isLoading.set(false);
      },
    });
  }

  startSetup(): void {
    this.isBusy.set(true);
    this.error.set(null);
    this.totpSettings.startEnrollment().subscribe({
      next: (enrollment) => {
        this.enrollment.set(enrollment);
        this.isBusy.set(false);
      },
      error: (err) => {
        this.error.set(err?.message || 'Could not start the setup.');
        this.isBusy.set(false);
      },
    });
  }

  onCodeSubmitted(code: string): void {
    this.isBusy.set(true);
    this.error.set(null);
    const replacing = this.status()?.state === 'ACTIVE';
    this.totpSettings.confirmEnrollment(code).subscribe({
      next: (result) => {
        // The server ended every older session, this one included: switch to the fresh token first.
        this.auth.applyTokenResponse(result);
        // Drop the secret from the page as soon as it is no longer needed.
        this.enrollment.set(null);
        this.isBusy.set(false);
        this.newRecoveryCodes.set(result.recoveryCodes ?? []);
        this.toast.success(
          replacing ? 'Authenticator replaced' : 'Two-factor authentication is on',
          'Other sessions were signed out. Save your new recovery codes before you leave this page.',
        );
      },
      error: (err) => {
        this.isBusy.set(false);
        this.enrollmentPanel?.reset();
        // 410: the setup took too long; 409: nothing in progress any more.
        if (err?.statusCode === 410 || err?.statusCode === 409) {
          this.enrollment.set(null);
        }
        this.error.set(err?.message || 'The code could not be verified.');
      },
    });
  }

  cancelSetup(): void {
    this.enrollment.set(null);
    this.error.set(null);
  }

  toggleRegenerate(): void {
    this.showRegenerate.update((shown) => !shown);
    this.regenerateCodeControl.reset('');
    this.error.set(null);
  }

  /** New recovery codes need a current code from the app: a session alone is not enough. */
  regenerateRecoveryCodes(): void {
    if (this.regenerateCodeControl.invalid) {
      this.regenerateCodeControl.markAsTouched();
      return;
    }
    this.isBusy.set(true);
    this.error.set(null);
    this.totpSettings.regenerateRecoveryCodes(normalizeTotpCode(this.regenerateCodeControl.value)).subscribe({
      next: (recoveryCodes) => {
        this.isBusy.set(false);
        this.showRegenerate.set(false);
        this.regenerateCodeControl.reset('');
        this.recoveryCodeUsed.set(null);
        this.newRecoveryCodes.set(recoveryCodes);
      },
      error: (err) => {
        this.isBusy.set(false);
        this.regenerateCodeControl.reset('');
        this.error.set(err?.message || 'The code could not be verified.');
      },
    });
  }

  toggleReplace(): void {
    this.showReplace.update((shown) => !shown);
    this.showDisable.set(false);
    this.replaceCodeControl.reset('');
    this.error.set(null);
  }

  /** New phone or lost phone: prove the current factor (app code or recovery code), then scan the new QR code. */
  startReplacement(): void {
    if (this.replaceCodeControl.invalid) {
      this.replaceCodeControl.markAsTouched();
      return;
    }
    this.isBusy.set(true);
    this.error.set(null);
    this.totpSettings.startReplacement(this.replaceCodeControl.value.trim()).subscribe({
      next: (enrollment) => {
        this.isBusy.set(false);
        this.showReplace.set(false);
        this.replaceCodeControl.reset('');
        this.enrollment.set(enrollment);
      },
      error: (err) => {
        this.isBusy.set(false);
        this.replaceCodeControl.reset('');
        this.error.set(err?.message || 'The code could not be verified.');
      },
    });
  }

  toggleDisable(): void {
    this.showDisable.update((shown) => !shown);
    this.showReplace.set(false);
    this.disableForm.reset({ password: '', code: '' });
    this.error.set(null);
  }

  /** Turning MFA off needs both factors: the password and a code from the app or a recovery code. */
  disableMfa(): void {
    if (this.disableForm.invalid) {
      this.disableForm.markAllAsTouched();
      return;
    }
    const { password, code } = this.disableForm.getRawValue();
    this.isBusy.set(true);
    this.error.set(null);
    this.totpSettings.disable(password, code.trim()).subscribe({
      next: (result) => {
        // Every session was ended, this one included: switch to the fresh token.
        this.auth.applyTokenResponse(result);
        this.isBusy.set(false);
        this.showDisable.set(false);
        this.disableForm.reset({ password: '', code: '' });
        this.toast.success('Two-factor authentication is off', 'Your other sessions were signed out.');
        this.loadStatus();
      },
      error: (err) => {
        this.isBusy.set(false);
        this.disableForm.reset({ password: '', code: '' });
        this.error.set(err?.message || 'Two-factor authentication could not be turned off.');
      },
    });
  }

  onRecoveryCodesSaved(): void {
    // Drop the codes from the page once the user has them.
    this.newRecoveryCodes.set(null);
    this.loadStatus();
  }
}
