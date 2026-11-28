import { Component, inject, signal, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { ActivateAccountComponent } from '../../core/components/active-account/activate-account.component';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, RouterLink, ActivateAccountComponent],
  templateUrl: './login.component.html',
  styleUrl: './login.component.css'
})
export class LoginComponent implements OnInit {
  private fb = inject(FormBuilder);
  private auth = inject(AuthService);
  private router = inject(Router);

  isLoading = signal(false);
  errorMessage = signal('');
  showActivatePopup = signal(false);
  activateEmail = signal('');
  verificationId = signal('');
  showPassword = signal(false);

  loginForm = this.fb.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required, Validators.minLength(6)]]
  });

  ngOnInit() {
    const verificationId = sessionStorage.getItem('emailVerificationId');
    const email = sessionStorage.getItem('emailVerificationAddress');
    if (verificationId && email) {
      this.verificationId.set(verificationId);
      this.activateEmail.set(email);
      this.showActivatePopup.set(true);
    }
  }

  async onSubmit() {
    if (this.loginForm.invalid) return;

    this.isLoading.set(true);
    this.errorMessage.set('');

    const { email, password } = this.loginForm.value;

    try {
      const response = await this.auth.loginWithEmail(email!, password!);

      if (response.user.accountStatus === 'PENDING_VERIFICATION') {
        this.activateEmail.set(response.user.email);
        this.verificationId.set(response.data?.verificationId ?? '');
        if (response.data?.verificationId) {
          sessionStorage.setItem('emailVerificationId', response.data.verificationId);
          sessionStorage.setItem('emailVerificationAddress', response.user.email);
        }
        this.showActivatePopup.set(true);
        this.isLoading.set(false);
        return;
      }

      this.router.navigate(['/home']);
    } catch (err: any) {
      this.errorMessage.set(err.error?.message || 'Invalid email or password.');
    } finally {
      this.isLoading.set(false);
    }
  }

  onAccountVerified() {
    sessionStorage.removeItem('emailVerificationId');
    sessionStorage.removeItem('emailVerificationAddress');
    this.showActivatePopup.set(false);
    this.router.navigate(['/home']);
  }
}
