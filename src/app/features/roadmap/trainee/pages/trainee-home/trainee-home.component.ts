import { Component, OnInit, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { TraineeRoadmapService } from '../../../services/trainee-roadmap.service';
import { AuthService } from '../../../../../core/auth/auth.service';
import { TraineePhase } from '../../../models/trainee.models';
import { ProgressRingComponent } from '../../components/progress-ring/progress-ring.component';

@Component({
  selector: 'app-trainee-home',
  standalone: true,
  imports: [CommonModule, RouterModule, ProgressRingComponent],
  templateUrl: './trainee-home.component.html',
  styleUrl: './trainee-home.component.css'
})
export class TraineeHomeComponent implements OnInit {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  authService = inject(AuthService);
  traineeRoadmapService = inject(TraineeRoadmapService);

  traineeId = signal<string>('');
  activePhaseInfoModal = signal<TraineePhase | null>(null);

  readonly isSubscriptionInactive = computed(() => this.authService.accountStatus() === 'INACTIVE');
  roadmap = this.traineeRoadmapService.roadmap;
  isLoading = this.traineeRoadmapService.isLoading;
  errorMessage = this.traineeRoadmapService.error;

  ngOnInit(): void {
    this.route.queryParamMap.subscribe(params => {
      const qTraineeId = params.get('traineeId');
      if (qTraineeId) {
        this.traineeId.set(qTraineeId);
      } else {
        const user = this.authService.backendUser();
        this.traineeId.set(user?.id || '');
      }

      if (this.traineeId()) {
        this.loadRoadmap();
      }
    });
  }

  loadRoadmap(): void {
    this.traineeRoadmapService.getTraineeRoadmap(this.traineeId()).subscribe();
  }

  openPhase(phase: TraineePhase): void {
    if (phase.isLocked) return;
    this.router.navigate(['/trainee/phase', phase.id], {
      queryParams: { traineeId: this.traineeId() }
    });
  }

  phaseWorkItemsCount(phase: TraineePhase | null | undefined): number {
    if (!phase?.tasks) return 0;
    return phase.tasks.reduce((sum, t) => sum + (t.isContainer ? (t.subtasks?.length ?? 0) : 1), 0);
  }

  openPhaseInfo(phase: TraineePhase, event: MouseEvent): void {
    event.stopPropagation();
    this.activePhaseInfoModal.set(phase);
  }

  closePhaseInfo(): void {
    this.activePhaseInfoModal.set(null);
  }

  logout(): void {
    this.authService.logout();
  }
}
