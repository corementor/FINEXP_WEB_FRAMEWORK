import { Component, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { TotpEnrollment } from '@app/core/models';

/** Six digits, optionally typed as "123 456". */
export const TOTP_CODE_PATTERN = /^\s*\d{3}\s?\d{3}\s*$/;

/** Removes the spaces users type between the two halves of a code. */
export function normalizeTotpCode(code: string): string {
  return code.replace(/\s/g, '');
}

/**
 * Authenticator app enrollment: QR code, manual key and first code.
 * Used during login (forced enrollment) and on the security settings page.
 * The enrollment contains the secret: it is only rendered, never logged or stored.
 */
@Component({
  selector: 'app-totp-enrollment-panel',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule],
  template: `
    <div class="space-y-5 text-sm text-slate-700 dark:text-slate-300">
      <div class="flex gap-3">
        <span class="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full text-xs font-bold text-white" style="background: #438eb9">1</span>
        <p>Install <strong>Google Authenticator</strong> (or another authenticator app) on your phone.</p>
      </div>

      <div class="flex gap-3">
        <span class="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full text-xs font-bold text-white" style="background: #438eb9">2</span>
        <div class="flex-1 space-y-3">
          <p>In the app, add an account and scan this QR code.</p>
          <div class="flex justify-center">
            <img
              [src]="enrollment.qrCodeDataUri"
              alt="QR code to add your account to an authenticator app"
              width="200"
              height="200"
              class="rounded-xl border border-slate-200 bg-white p-2 dark:border-white/10"
            />
          </div>
          <details class="rounded-xl border border-slate-200/70 px-3 py-2 dark:border-white/10">
            <summary class="cursor-pointer font-medium">Can't scan? Enter the key instead</summary>
            <p class="mt-2">Account <strong>{{ enrollment.issuer }}</strong> ({{ enrollment.accountName }}), time based:</p>
            <code class="mt-1 block select-all break-all font-mono text-base tracking-wider text-slate-900 dark:text-white">{{ enrollment.manualEntryKey }}</code>
          </details>
        </div>
      </div>

      <div class="flex gap-3">
        <span class="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full text-xs font-bold text-white" style="background: #438eb9">3</span>
        <form class="flex-1 space-y-3" [formGroup]="codeForm" (ngSubmit)="submit()">
          <label for="totp-enrollment-code" class="block">Enter the 6-digit code the app shows.</label>
          <input
            id="totp-enrollment-code"
            type="text"
            inputmode="numeric"
            autocomplete="one-time-code"
            maxlength="7"
            placeholder="123 456"
            [formControl]="codeControl"
            class="w-full rounded-2xl border border-slate-300/60 bg-white/85 px-4 py-3 text-center font-mono text-lg tracking-[0.3em] text-slate-900 outline-none focus:ring-2 focus:ring-sky-300 dark:border-white/10 dark:bg-slate-900/30 dark:text-white"
          />
          <button
            type="submit"
            [disabled]="busy || codeControl.invalid"
            class="flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3 text-sm font-bold text-white transition disabled:cursor-not-allowed disabled:opacity-55"
            style="background: linear-gradient(135deg, #438eb9 0%, #5bc0de 100%)"
          >
            <i *ngIf="busy" class="pi pi-spin pi-spinner"></i>
            {{ submitLabel }}
          </button>
        </form>
      </div>

      <p class="text-xs text-slate-500 dark:text-slate-400">
        <i class="pi pi-lock mr-1"></i>
        Keep this screen private: anyone who sees the QR code or key can generate your codes.
        Expires {{ enrollment.expiresAt | date: 'shortTime' }}.
      </p>
    </div>
  `,
})
export class TotpEnrollmentPanelComponent {
  @Input({ required: true }) enrollment!: TotpEnrollment;
  @Input() busy = false;
  @Input() submitLabel = 'Activate';
  @Output() codeSubmitted = new EventEmitter<string>();

  readonly codeControl = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.pattern(TOTP_CODE_PATTERN)],
  });
  // [formGroup] makes Angular own the submit; without it the browser does a native submit and reloads the page.
  readonly codeForm = new FormGroup({ code: this.codeControl });

  submit(): void {
    if (this.codeControl.invalid) {
      this.codeControl.markAsTouched();
      return;
    }
    this.codeSubmitted.emit(normalizeTotpCode(this.codeControl.value));
  }

  /** Clears the code, e.g. after a wrong one. */
  reset(): void {
    this.codeControl.reset('');
  }
}
