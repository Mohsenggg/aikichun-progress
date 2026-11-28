import {
    Component, EventEmitter, Input, Output, inject, signal,
    OnInit, OnChanges, computed, ElementRef, OnDestroy, AfterViewInit,
    ViewChild, afterNextRender, Injector
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { AuthService } from '../../core/auth/auth.service';

@Component({
    selector: 'app-profile',
    standalone: true,
    imports: [CommonModule, ReactiveFormsModule],
    templateUrl: './profile.component.html',
    styleUrl: './profile.component.css'
})
export class ProfileComponent implements OnInit, OnChanges, AfterViewInit, OnDestroy {
    @Input() isOpen = false;
    @Output() close = new EventEmitter<void>();
    @ViewChild('dialogEl') dialogEl!: ElementRef<HTMLDialogElement>;
    @ViewChild('passwordDialogEl') passwordDialogEl!: ElementRef<HTMLDialogElement>;

    private auth = inject(AuthService);
    private fb = inject(FormBuilder);
    private injector = inject(Injector);
    private profileLoadId = 0;

    backendUser = this.auth.backendUser;
    fullProfile = signal<any | null>(null);

    isEditing = signal(false);
    isSaving = signal(false);
    saveMessage = signal('');
    passwordError = signal('');
    photoError = signal(false);

    private previousPageOverflow = '';

    profileForm = this.fb.group({
        fullName: ['', [Validators.required]],
        phoneNumber: [''],
        phoneNumberEmergency: [''],
        medicalNotes: ['']
    });

    passwordForm = this.fb.group({
        currentPassword: ['', [Validators.required, Validators.pattern(/\S/)]],
        newPassword: ['', [Validators.required, Validators.minLength(8), Validators.pattern(/^(?=.*[A-Z])(?=.*\d).+$/)]]
    });

    userName = computed(() =>
        this.fullProfile()?.fullName || this.backendUser()?.fullName || 'Player'
    );

    initials = computed(() => {
        const name = this.userName();
        if (!name) return 'P';
        const parts = name.trim().split(/\s+/);
        if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
        return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
    });

    email = computed(() => this.backendUser()?.email ?? '');

    profilePhotoUrl = signal<string | null>(null);

    roleLabel = computed(() => {
        const r = this.backendUser()?.role ?? '';
        if (r.toUpperCase() === 'ADMIN') return 'ADMIN';
        return 'MEMBER';
    });

    accountStatusLabel = computed(() => {
        const s = this.backendUser()?.accountStatus;
        if (!s) return 'ACTIVE';
        return s;
    });

    accountStatusClass = computed(() => {
        const s = this.accountStatusLabel();
        if (s === 'ACTIVE') return 'badge-success';
        if (s === 'PENDING_VERIFICATION') return 'badge-warning';
        if (s === 'INACTIVE') return 'badge-warning';
        if (s === 'BLOCKED' || s === 'SUSPENDED' || s === 'BANNED') return 'badge-error';
        return 'badge-ghost';
    });

    private clampProgress(raw: number): number {
        if (!Number.isFinite(raw)) return 0;
        return Math.max(0, Math.min(100, Math.round(raw)));
    }

    private progressColor(pct: number): string {
        if (pct === 0) return 'progress-neutral';
        if (pct < 50) return 'progress-warning';
        if (pct < 100) return 'progress-info';
        return 'progress-success';
    }

    learningProgress = computed(() => 0);
    developedProgress = computed(() => 0);
    skilledProgress = computed(() => 0);

    learningColor = computed(() => this.progressColor(this.learningProgress()));
    developedColor = computed(() => this.progressColor(this.developedProgress()));
    skilledColor = computed(() => this.progressColor(this.skilledProgress()));

    totalSteps = computed(() => 0);

    lastUpdateFormatted = computed(() => {
        const dateStr = this.fullProfile()?.last_update_date || this.fullProfile()?.updatedAt;
        if (!dateStr) return '—';
        try {
            return new Date(dateStr).toLocaleDateString('en-US', {
                year: 'numeric', month: 'short', day: 'numeric'
            });
        } catch {
            return '—';
        }
    });

    updatesUsed = computed(() => this.fullProfile()?.['updates_count'] ?? 0);

    ngOnInit() {
        this.loadProfile();
    }

    ngAfterViewInit() {
        this.syncDialog();
    }

    ngOnDestroy() {
        this.profileLoadId++;
        this.clearProfilePhoto();
        this.closeDialog();
    }

    ngOnChanges() {
        this.syncDialog();
        if (this.isOpen) {
            this.photoError.set(false);
            this.loadProfile();
        } else {
            this.isEditing.set(false);
            this.saveMessage.set('');
        }
    }

    private syncDialog() {
        const dialog = this.dialogEl?.nativeElement;
        if (!dialog) return;

        if (this.isOpen && !dialog.open) {
            this.previousPageOverflow = document.documentElement.style.overflow;
            document.documentElement.style.overflow = 'hidden';
            dialog.showModal();
            dialog.querySelector('.profile-sheet')?.scrollTo(0, 0);
        } else if (!this.isOpen) {
            this.closeDialog();
        }
    }

    private closeDialog() {
        this.passwordDialogEl?.nativeElement.close();
        const dialog = this.dialogEl?.nativeElement;
        if (dialog?.open) {
            dialog.close();
            document.documentElement.style.overflow = this.previousPageOverflow;
        }
    }

    private focusAfterRender(selector: string) {
        afterNextRender(() => {
            const dialog = this.dialogEl.nativeElement;
            if (dialog.open) dialog.querySelector<HTMLElement>(selector)?.focus();
        }, { injector: this.injector });
    }

    async loadProfile() {
        const loadId = ++this.profileLoadId;
        try {
            const profile = await this.auth.getProfile();
            if (loadId !== this.profileLoadId) return;
            this.fullProfile.set(profile);
            const photo = profile?.profilePhotoPath ? await this.auth.getProfilePhoto() : null;
            if (loadId !== this.profileLoadId) return;
            this.clearProfilePhoto();
            this.profilePhotoUrl.set(photo ? URL.createObjectURL(photo) : null);
            this.photoError.set(false);
        } catch {
            if (loadId === this.profileLoadId) this.clearProfilePhoto();
        }
    }

    private clearProfilePhoto() {
        const url = this.profilePhotoUrl();
        if (url) URL.revokeObjectURL(url);
        this.profilePhotoUrl.set(null);
    }

    onPhotoError() {
        this.photoError.set(true);
    }

    startEditing() {
        const profile = this.fullProfile();
        this.profileForm.patchValue({
            fullName: profile?.fullName || this.backendUser()?.fullName || '',
            phoneNumber: profile?.phoneNumber || '',
            phoneNumberEmergency: profile?.phoneNumberEmergency || '',
            medicalNotes: profile?.medicalNotes || ''
        });
        this.isEditing.set(true);
        this.focusAfterRender('[formControlName="fullName"]');
        this.saveMessage.set('');
    }

    cancelEditing() {
        this.isEditing.set(false);
        this.profileForm.reset();
        this.focusAfterRender('.profile-actions .profile-primary');
        this.saveMessage.set('');
    }

    async onSaveProfile() {
        if (this.profileForm.invalid || this.isSaving()) return;

        this.isSaving.set(true);
        this.saveMessage.set('');

        try {
            const data = this.profileForm.value;
            const updateData: Record<string, any> = {};
            if (data.fullName) updateData['fullName'] = data.fullName;
            if (data.phoneNumber) updateData['phoneNumber'] = data.phoneNumber;
            if (data.phoneNumberEmergency) updateData['phoneNumberEmergency'] = data.phoneNumberEmergency;
            if (data.medicalNotes) updateData['medicalNotes'] = data.medicalNotes;

            await this.auth.updateProfile(updateData);

            await this.loadProfile();
            this.saveMessage.set('Profile updated successfully');
            this.isEditing.set(false);
            this.focusAfterRender('.profile-actions .profile-primary');
        } catch (err: any) {
            this.saveMessage.set(err.error?.message || 'Failed to update profile');
        } finally {
            this.isSaving.set(false);
        }
    }

    async onPhotoSelected(event: Event) {
        const input = event.target as HTMLInputElement;
        if (!input.files?.length) return;

        const file = input.files[0];
        this.isSaving.set(true);

        try {
            await this.auth.updatePhoto(file);
            this.photoError.set(false);
            await this.loadProfile();
            this.saveMessage.set('Photo updated successfully');
        } catch (err: any) {
            this.saveMessage.set(err.error?.message || 'Failed to upload photo');
        } finally {
            this.isSaving.set(false);
            input.value = '';
        }
    }

    async onChangePassword() {
        if (this.passwordForm.invalid || this.isSaving()) return;

        this.isSaving.set(true);
        this.passwordError.set('');

        try {
            await this.auth.changePassword(
                this.passwordForm.value.currentPassword!,
                this.passwordForm.value.newPassword!
            );
            this.saveMessage.set('Password changed successfully');
            this.passwordForm.reset();
            this.passwordDialogEl.nativeElement.close();
        } catch (err: any) {
            this.passwordError.set(err.error?.message || 'Failed to change password');
        } finally {
            this.isSaving.set(false);
        }
    }

    openPasswordDialog() {
        this.passwordForm.reset();
        this.passwordError.set('');
        this.saveMessage.set('');
        this.passwordDialogEl.nativeElement.showModal();
    }

    closePasswordDialog() {
        if (this.isSaving()) return;
        this.passwordDialogEl.nativeElement.close();
        this.passwordForm.reset();
    }

    onClose() {
        this.close.emit();
    }

    logout() {
        this.auth.logout();
    }
}
