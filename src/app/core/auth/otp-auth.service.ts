import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { AuthResponse, OtpIssue, SendOtpRequest, VerifyOtpRequest } from '../models/auth.models';
import {environment} from '../../../environments/environment';

const API_BASE_URL = `${environment.apiUrl}/auth`;

@Injectable({
  providedIn: 'root'
})
export class OtpAuthService {
  private http = inject(HttpClient);

  sendOtp(email: string): Observable<{ message: string; data: OtpIssue }> {
    const body: SendOtpRequest = { email };
    return this.http.post<{ message: string; data: OtpIssue }>(`${API_BASE_URL}/send-otp`, body);
  }

  verifyOtp(email: string, otp: string, verificationId?: string): Observable<AuthResponse> {
    const body: VerifyOtpRequest = { email, otp, verificationId };
    return this.http.post<AuthResponse>(`${API_BASE_URL}/verify-otp`, body);
  }

  challengeStatus(verificationId: string): Observable<{ data: OtpIssue }> {
    return this.http.get<{ data: OtpIssue }>(`${API_BASE_URL}/verification-challenge/${encodeURIComponent(verificationId)}`);
  }
}
