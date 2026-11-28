import { Component, OnInit, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { TraineeRoadmapService } from '../../../services/trainee-roadmap.service';
import { AuthService } from '../../../../../core/auth/auth.service';
import { TraineeLevel, TraineePhase } from '../../../models/trainee.models';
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
  expandedLevelIds = signal<Set<number>>(new Set());
  activeLevelInfoModal = signal<TraineeLevel | null>(null);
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
    this.traineeRoadmapService.getTraineeRoadmap(this.traineeId()).subscribe({
      next: (rm) => {
        const initialExpanded = new Set<number>();
        if (rm.activeLevelId) {
          initialExpanded.add(rm.activeLevelId);
        } else if (rm.levels.length > 0) {
          initialExpanded.add(rm.levels[0].id);
        }
        this.expandedLevelIds.set(initialExpanded);
      },
      error: () => {}
    });
  }

  isLevelExpanded(levelId: number): boolean {
    return this.expandedLevelIds().has(levelId);
  }

  toggleLevel(levelId: number): void {
    this.expandedLevelIds.update(current => {
      const next = new Set(current);
      if (next.has(levelId)) {
        next.delete(levelId);
      } else {
        next.add(levelId);
      }
      return next;
    });
  }

  openPhase(phase: TraineePhase): void {
    if (phase.isLocked) return;
    this.router.navigate(['/trainee/phase', phase.id], {
      queryParams: { traineeId: this.traineeId() }
    });
  }

  openLevelInfo(level: TraineeLevel, event: MouseEvent): void {
    event.stopPropagation();
    this.activeLevelInfoModal.set(level);
  }

  closeLevelInfo(): void {
    this.activeLevelInfoModal.set(null);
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
