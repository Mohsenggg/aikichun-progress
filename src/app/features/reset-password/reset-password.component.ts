import { Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';

@Component({
  selector: 'app-reset-password',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, RouterLink],
  templateUrl: './reset-password.component.html',
  styleUrl: './reset-password.component.css'
})
export class ResetPasswordComponent {
  private fb = inject(FormBuilder);
  private auth = inject(AuthService);
  private router = inject(Router);

  isLoading = signal(false);
  errorMessage = signal('');
  isSuccess = signal(false);
  showPassword = signal(false);
  step = signal(1);

  emailForm = this.fb.group({
    email: ['', [Validators.required, Validators.email]]
  });

  otpDigits = signal<string[]>(['', '', '', '', '', '']);

  constructor() {
    const navigationState = this.router.getCurrentNavigation()?.extras.state;
    const resetEmail = navigationState?.['resetEmail'] ?? history.state?.resetEmail;

    if (typeof resetEmail === 'string' && resetEmail.trim()) {
      this.emailForm.patchValue({ email: resetEmail });
      this.step.set(2);
    }
  }

  resetForm = this.fb.group({
    newPassword: ['', [Validators.required, Validators.minLength(8)]]
  });

  get otpValue(): string {
    return this.otpDigits().join('');
  }

  get isOtpComplete(): boolean {
    return this.otpDigits().every(d => d !== '');
  }

  onSendOtp() {
    if (this.emailForm.invalid || this.isLoading()) return;

    this.isLoading.set(true);
    this.errorMessage.set('');

    this.auth.forgotPassword(this.emailForm.value.email!)
      .then(() => {
        this.otpDigits.set(['', '', '', '', '', '']);
        this.step.set(2);
      })
      .catch((err) => this.errorMessage.set(err.error?.message || 'Failed to send code. Please try again.'))
      .finally(() => this.isLoading.set(false));
  }

  async onResendOtp() {
    if (this.isLoading()) return;

    this.isLoading.set(true);
    this.errorMessage.set('');
    try {
      await this.auth.forgotPassword(this.emailForm.value.email!);
      this.otpDigits.set(['', '', '', '', '', '']);
    } catch (err: any) {
      this.errorMessage.set(err.error?.message || 'Failed to send a new code. Please try again.');
    } finally {
      this.isLoading.set(false);
    }
  }

  onOtpInput(event: Event, index: number) {
    const input = event.target as HTMLInputElement;
    const value = input.value;

    if (!/^\d*$/.test(value)) {
      input.value = '';
      return;
    }

    const digits = [...this.otpDigits()];

    if (value.length === 1) {
      digits[index] = value;
      this.otpDigits.set(digits);
      if (index < this.otpDigits().length - 1) {
        const inputs = document.querySelectorAll('.otp-box');
        (inputs[index + 1] as HTMLInputElement)?.focus();
      }
    }
  }

  onOtpPaste(event: ClipboardEvent) {
    const pastedCode = event.clipboardData?.getData('text')?.replace(/\D/g, '').slice(0, this.otpDigits().length);
    if (!pastedCode) return;

    event.preventDefault();
    this.otpDigits.set(Array.from({ length: 6 }, (_, index) => pastedCode[index] ?? ''));
    const inputs = document.querySelectorAll<HTMLInputElement>('.otp-box');
    inputs[Math.min(pastedCode.length, inputs.length) - 1]?.focus();
  }

  onOtpKeydown(event: KeyboardEvent, index: number) {
    const digits = [...this.otpDigits()];

    if (event.key === 'Backspace') {
      event.preventDefault();
      if (digits[index]) {
        digits[index] = '';
        this.otpDigits.set(digits);
      } else if (index > 0) {
        digits[index - 1] = '';
        this.otpDigits.set(digits);
        const inputs = document.querySelectorAll('.otp-box');
        (inputs[index - 1] as HTMLInputElement)?.focus();
      }
    }
  }

  onVerifyOtp() {
    if (!this.isOtpComplete || this.isLoading()) return;
    this.step.set(3);
  }

  async onResetPassword() {
    if (this.resetForm.invalid || this.isLoading()) return;

    this.isLoading.set(true);
    this.errorMessage.set('');

    try {
      await this.auth.resetPassword(
        this.emailForm.value.email!,
        this.otpValue,
        this.resetForm.value.newPassword!
      );
      this.isSuccess.set(true);
      setTimeout(() => this.router.navigate(['/login']), 2000);
    } catch (err: any) {
      const message = err.error?.message || 'Failed to reset password. Please try again.';
      this.errorMessage.set(message);
      if (/otp|verification|code/i.test(message)) {
        this.otpDigits.set(['', '', '', '', '', '']);
        this.step.set(2);
      }
    } finally {
      this.isLoading.set(false);
    }
  }
}
