/**
 * Multi-factor authentication (authenticator app / TOTP) models.
 * Mirror the backend DTOs in cm.finxp.framework.config.mfa.dto.
 */

/** What the user must do after a correct password. VERIFY: enter a code. ENROLL: set up an authenticator first. */
export type MfaStep = 'VERIFY' | 'ENROLL';

/** Returned by /auth/login instead of tokens when a second factor is needed. */
export interface MfaChallenge {
  mfaStep: MfaStep;
  /** Short-lived and only accepted by /auth/mfa/*. Keep it in memory: never in localStorage or logs. */
  mfaToken: string;
  /** Seconds until mfaToken expires. */
  expiresIn: number;
}

/** Outcome of the password step. */
export type LoginResult = { kind: 'authenticated' } | { kind: 'mfa'; challenge: MfaChallenge };

/** Enrollment data. Contains the secret twice: show it once, never log, store or cache it. */
export interface TotpEnrollment {
  /** PNG QR code as a data: URI, usable directly as an <img> src. */
  qrCodeDataUri: string;
  /** The secret in groups of four, for users who cannot scan. */
  manualEntryKey: string;
  issuer: string;
  accountName: string;
  /** ISO instant after which the enrollment must be started again. */
  expiresAt: string;
}

export type TotpState = 'NONE' | 'PENDING' | 'ACTIVE' | 'DISABLED';

/** The signed-in user's MFA state. Never contains secrets. */
export interface TotpStatus {
  state: TotpState;
  confirmedAt: string | null;
  pendingExpiresAt: string | null;
  /** Single-use recovery codes the user can still use. */
  recoveryCodesRemaining: number;
}

/**
 * A freshly generated set of recovery codes (XXXXX-XXXXX). The only time they are visible:
 * show them once, offer download or print, never store, log or copy them to the clipboard.
 */
export interface RecoveryCodes {
  recoveryCodes: string[];
}

/**
 * Result of an MFA change that ended the user's other sessions (authenticator confirmed or replaced, MFA off):
 * a fresh access token response for this client, plus new recovery codes when the authenticator changed.
 */
export interface MfaChangeResult {
  access_token: string;
  recoveryCodes?: string[];
  [key: string]: unknown;
}
