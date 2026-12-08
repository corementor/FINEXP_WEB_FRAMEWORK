import { ChangeDetectorRef, Component, OnInit, OnDestroy, ViewChild, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import {
  ReactiveFormsModule,
  FormBuilder,
  FormGroup,
  FormControl,
  Validators,
} from '@angular/forms';
import { Router } from '@angular/router';
import { Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';

import { LoginFacadeService } from '@app/features/iam/auth/services';
import { LoggerService } from '@app/core/services';
import { MfaChallenge, TotpEnrollment } from '@app/core/models';
import {
  TOTP_CODE_PATTERN,
  TotpEnrollmentPanelComponent,
  normalizeTotpCode,
} from '@app/features/iam/security/components/totp-enrollment-panel.component';
import { RecoveryCodesPanelComponent } from '@app/features/iam/security/components/recovery-codes-panel.component';

/** Which part of the sign-in is shown: password, code from the app, authenticator setup, or new recovery codes. */
type LoginStage = 'credentials' | 'mfa-verify' | 'mfa-enroll' | 'recovery-codes';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, TotpEnrollmentPanelComponent, RecoveryCodesPanelComponent],
  templateUrl: './login.component.html',
  styleUrl: './login.component.scss',
})
export class LoginComponent implements OnInit, OnDestroy {
  private readonly fb = inject(FormBuilder);
  private readonly router = inject(Router);
  private readonly loginFacade = inject(LoginFacadeService);
  private readonly logger = inject(LoggerService);
  private readonly destroy$ = new Subject<void>();
  currentYear: number = new Date().getFullYear();

  // The app is zoneless: state changed in HTTP callbacks or timers must request a render.
  private readonly cdr = inject(ChangeDetectorRef);

  @ViewChild(TotpEnrollmentPanelComponent) private enrollmentPanel?: TotpEnrollmentPanelComponent;

  stage: LoginStage = 'credentials';
  enrollment: TotpEnrollment | null = null;
  readonly mfaCodeControl = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.pattern(TOTP_CODE_PATTERN)],
  });
  // [formGroup] makes Angular own the submit; without it the browser does a native submit and reloads the page.
  readonly mfaCodeForm = new FormGroup({ code: this.mfaCodeControl });
  // Recovery code instead of a code from the app: 10 characters, spaces and dashes allowed.
  useRecoveryCode = false;
  readonly recoveryCodeControl = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.pattern(/^[\s-]*([A-Za-z0-9][\s-]*){10}$/)],
  });
  readonly recoveryCodeForm = new FormGroup({ code: this.recoveryCodeControl });
  // First recovery codes after a forced enrollment, shown once before entering the app.
  newRecoveryCodes: string[] | null = null;
  // Proof that the password was right. Kept in memory only, for the few minutes of the second step.
  private mfaToken: string | null = null;
  private mfaExpiryTimeout: ReturnType<typeof setTimeout> | null = null;

  loginForm!: FormGroup;
  isLoading = false;
  error: string | null = null;
  errorTimeout: any;

  ngOnInit(): void {
    // Initialize form with validation
    this.loginForm = this.fb.group({
      email: ['admin@finxp.local', [Validators.required, Validators.email]],
      password: ['admin123', [Validators.required, Validators.minLength(6)]],
    });

    // Check if already logged in
    if (this.loginFacade.isAuthenticated()) {
      this.router.navigate(['/dashboard']);
    }

    // Clear error messages after 10 seconds
    this.loginForm.valueChanges.pipe(takeUntil(this.destroy$)).subscribe(() => {
      if (this.error) {
        this.clearError();
      }
    });
  }

  onLogin(): void {
    if (this.loginForm.invalid) {
      this.logger.warn('Login form invalid', { errors: this.loginForm.errors });
      this.markFormGroupTouched(this.loginForm);
      return;
    }

    this.isLoading = true;
    this.error = null;

    const { email, password } = this.loginForm.value;

    this.loginFacade
      .loginUser({ email, password })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (response) => {
          this.isLoading = false;
          if (response.mfa) {
            this.beginMfa(response.mfa);
            return;
          }
          this.logger.info('Login successful', { email });
          // Add a small delay for UX feedback
          setTimeout(() => {
            this.router.navigate(['/dashboard/finance']);
          }, 300);
        },
        error: (err) => {
          this.isLoading = false;
          this.error =
            err?.error?.message ||
            err?.message ||
            'Login failed. Please check your credentials and try again.';
          this.logger.error('Login failed', err);
          // Auto-clear error after 10 seconds
          this.setErrorTimeout();
        },
      });
  }

  /** Submits the code from the authenticator app (second login step). */
  onVerifyCode(): void {
    if (this.mfaCodeControl.invalid || !this.mfaToken) {
      this.mfaCodeControl.markAsTouched();
      return;
    }
    this.isLoading = true;
    this.error = null;
    this.loginFacade
      .verifyMfaCode(this.mfaToken, normalizeTotpCode(this.mfaCodeControl.value))
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: () => this.finishLogin(),
        error: (err) => this.onMfaError(err),
      });
  }

  /** Submits the first code of a forced enrollment, which also completes the login. */
  onConfirmEnrollment(code: string): void {
    if (!this.mfaToken) {
      return;
    }
    this.isLoading = true;
    this.error = null;
    this.loginFacade
      .confirmMfaEnrollment(this.mfaToken, code)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (recoveryCodes) => {
          if (recoveryCodes.length === 0) {
            this.finishLogin();
            return;
          }
          // Signed in, but the first recovery codes must be seen before entering the app.
          this.isLoading = false;
          this.clearMfa();
          this.newRecoveryCodes = recoveryCodes;
          this.stage = 'recovery-codes';
          this.cdr.markForCheck();
        },
        error: (err) => this.onMfaError(err),
      });
  }

  /** Signs in with a recovery code instead of a code from the app. */
  onVerifyRecoveryCode(): void {
    if (this.recoveryCodeControl.invalid || !this.mfaToken) {
      this.recoveryCodeControl.markAsTouched();
      return;
    }
    this.isLoading = true;
    this.error = null;
    this.loginFacade
      .verifyRecoveryCode(this.mfaToken, this.recoveryCodeControl.value)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (remaining) => {
          this.isLoading = false;
          this.clearMfa();
          // Using a recovery code usually means a lost phone: go to Security, which explains what to do next.
          this.router.navigate(['/security'], { queryParams: { recoveryCodeUsed: remaining } });
        },
        error: (err) => this.onMfaError(err),
      });
  }

  /** Switches the second step between a code from the app and a recovery code. */
  toggleRecoveryCode(): void {
    this.useRecoveryCode = !this.useRecoveryCode;
    this.error = null;
    this.mfaCodeControl.reset('');
    this.recoveryCodeControl.reset('');
  }

  /** The user confirmed saving the first recovery codes after a forced enrollment. */
  onRecoveryCodesSaved(): void {
    this.newRecoveryCodes = null;
    this.router.navigate(['/dashboard/finance']);
  }

  /** Abandons the second step and returns to the password form. */
  restartLogin(message?: string): void {
    this.clearMfa();
    this.stage = 'credentials';
    this.isLoading = false;
    if (message) {
      this.error = message;
      this.setErrorTimeout();
    }
    // Also called from a timer: the app is zoneless, so request a render explicitly.
    this.cdr.markForCheck();
  }

  get heading(): string {
    switch (this.stage) {
      case 'mfa-verify':
        return 'Two-step verification';
      case 'mfa-enroll':
        return 'Set up two-step verification';
      case 'recovery-codes':
        return 'Your recovery codes';
      default:
        return 'Sign in to FINXP';
    }
  }

  get subheading(): string {
    switch (this.stage) {
      case 'mfa-verify':
        return this.useRecoveryCode
          ? 'Enter one of your recovery codes. Each code works once.'
          : 'Enter the 6-digit code from your authenticator app.';
      case 'mfa-enroll':
        return 'Your organisation requires an authenticator app for this account.';
      case 'recovery-codes':
        return 'Two-step verification is on. Save these codes before you continue.';
      default:
        return 'Manage your finances securely and seamlessly.';
    }
  }

  private beginMfa(challenge: MfaChallenge): void {
    this.mfaToken = challenge.mfaToken;
    // The password is no longer needed: do not keep it in the form.
    this.passwordControl.reset('');
    this.mfaExpiryTimeout = setTimeout(
      () => this.restartLogin('This sign-in step expired. Please enter your password again.'),
      challenge.expiresIn * 1000,
    );
    if (challenge.mfaStep === 'VERIFY') {
      this.stage = 'mfa-verify';
      this.cdr.markForCheck();
      return;
    }
    this.stage = 'mfa-enroll';
    this.isLoading = true;
    this.loginFacade
      .startMfaEnrollment(challenge.mfaToken)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (enrollment) => {
          this.isLoading = false;
          this.enrollment = enrollment;
          this.cdr.markForCheck();
        },
        error: (err) => this.onMfaError(err),
      });
  }

  private finishLogin(): void {
    this.isLoading = false;
    this.clearMfa();
    this.logger.info('Login successful after second factor');
    this.router.navigate(['/dashboard/finance']);
  }

  private onMfaError(err: any): void {
    this.isLoading = false;
    this.mfaCodeControl.reset('');
    this.recoveryCodeControl.reset('');
    this.enrollmentPanel?.reset();
    // 401: the MFA step expired or its token is invalid, only a new password step helps.
    if (err?.statusCode === 401) {
      this.restartLogin(err.message || 'This sign-in step expired. Please enter your password again.');
      return;
    }
    this.error = err?.message || 'The code could not be verified. Please try again.';
    this.setErrorTimeout();
    this.cdr.markForCheck();
  }

  private clearMfa(): void {
    this.mfaToken = null;
    this.enrollment = null;
    this.useRecoveryCode = false;
    this.mfaCodeControl.reset('');
    this.recoveryCodeControl.reset('');
    if (this.mfaExpiryTimeout) {
      clearTimeout(this.mfaExpiryTimeout);
      this.mfaExpiryTimeout = null;
    }
  }

  private setErrorTimeout(): void {
    if (this.errorTimeout) {
      clearTimeout(this.errorTimeout);
    }
    this.errorTimeout = setTimeout(() => {
      this.clearError();
    }, 10000);
  }

  private clearError(): void {
    this.error = null;
    if (this.errorTimeout) {
      clearTimeout(this.errorTimeout);
    }
  }

  private markFormGroupTouched(formGroup: FormGroup): void {
    Object.keys(formGroup.controls).forEach((key) => {
      const control = formGroup.get(key);
      control?.markAsTouched();
    });
  }

  ngOnDestroy(): void {
    this.clearMfa();
    this.destroy$.next();
    this.destroy$.complete();
    if (this.errorTimeout) {
      clearTimeout(this.errorTimeout);
    }
  }

  get emailControl() {
    return this.loginForm.get('email') as FormControl;
  }

  get passwordControl() {
    return this.loginForm.get('password') as FormControl;
  }
}
