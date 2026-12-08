import { Component, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';

/**
 * Shows a new set of recovery codes, once, and makes the user acknowledge saving them.
 * Used after turning MFA on (login and settings) and after regenerating codes.
 *
 * Download and print are offered; copy to clipboard is deliberately not: the clipboard is shared with every
 * other app and clipboard manager. The codes are never logged or stored by the app.
 */
@Component({
  selector: 'app-recovery-codes-panel',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="space-y-4 text-sm text-slate-700 dark:text-slate-300">
      <div class="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-100">
        <p class="font-semibold"><i class="pi pi-exclamation-triangle mr-1"></i> Save your recovery codes now</p>
        <p class="mt-1">
          If you lose your phone, each code lets you sign in once instead of a code from the app.
          They will not be shown again. Keep them somewhere safe, away from your phone.
        </p>
      </div>

      <ol class="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-white p-4 font-mono text-base tracking-wider text-slate-900 dark:border-white/10 dark:bg-slate-900/40 dark:text-white" aria-label="Recovery codes">
        <li *ngFor="let code of codes">{{ code }}</li>
      </ol>

      <div class="flex flex-wrap gap-2">
        <button type="button" (click)="download()" class="inline-flex items-center gap-2 rounded-xl border border-slate-300 px-3 py-2 font-medium hover:bg-slate-50 dark:border-white/10 dark:hover:bg-slate-800">
          <i class="pi pi-download"></i> Download
        </button>
        <button type="button" (click)="print()" class="inline-flex items-center gap-2 rounded-xl border border-slate-300 px-3 py-2 font-medium hover:bg-slate-50 dark:border-white/10 dark:hover:bg-slate-800">
          <i class="pi pi-print"></i> Print
        </button>
      </div>

      <label class="flex items-center gap-2">
        <input type="checkbox" [checked]="saved" (change)="saved = !saved" style="accent-color: #438eb9" />
        <span>I have saved these codes somewhere safe</span>
      </label>

      <button
        type="button"
        [disabled]="!saved"
        (click)="acknowledged.emit()"
        class="flex w-full items-center justify-center rounded-2xl px-4 py-3 text-sm font-bold text-white transition disabled:cursor-not-allowed disabled:opacity-55"
        style="background: linear-gradient(135deg, #438eb9 0%, #5bc0de 100%)"
      >
        {{ continueLabel }}
      </button>
    </div>
  `,
})
export class RecoveryCodesPanelComponent {
  @Input({ required: true }) codes: string[] = [];
  @Input() accountName = '';
  @Input() continueLabel = 'Continue';
  @Output() acknowledged = new EventEmitter<void>();

  saved = false;

  download(): void {
    const blob = new Blob([this.asText()], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'finxp-recovery-codes.txt';
    link.click();
    URL.revokeObjectURL(url);
  }

  print(): void {
    const printWindow = window.open('', '_blank', 'width=480,height=640');
    if (!printWindow) {
      return;
    }
    const pre = printWindow.document.createElement('pre');
    pre.textContent = this.asText();
    pre.style.font = '16px monospace';
    printWindow.document.body.appendChild(pre);
    printWindow.print();
    printWindow.close();
  }

  private asText(): string {
    const header = `FINXP recovery codes${this.accountName ? ' for ' + this.accountName : ''}\n`
      + `Generated ${new Date().toLocaleString()}. Each code works once. Generating new codes invalidates these.\n\n`;
    return header + this.codes.join('\n') + '\n';
  }
}
