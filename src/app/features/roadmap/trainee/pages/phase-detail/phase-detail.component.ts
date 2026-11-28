import { Component, OnInit, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { TraineeRoadmapService } from '../../../services/trainee-roadmap.service';
import { AuthService } from '../../../../../core/auth/auth.service';
import { TraineeLevel, TraineePhase } from '../../../models/trainee.models';
import { ProgressRingComponent } from '../../components/progress-ring/progress-ring.component';
import { TaskCardComponent } from '../../components/task-card/task-card.component';
import { TaskDetailSheetComponent } from '../../components/task-detail-sheet/task-detail-sheet.component';

@Component({
  selector: 'app-phase-detail',
  standalone: true,
  imports: [
    CommonModule,
    RouterModule,
    ProgressRingComponent,
    TaskCardComponent,
    TaskDetailSheetComponent
  ],
  templateUrl: './phase-detail.component.html',
  styleUrl: './phase-detail.component.css'
})
export class PhaseDetailComponent implements OnInit {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private authService = inject(AuthService);
  traineeRoadmapService = inject(TraineeRoadmapService);

  phaseId = signal<number>(0);
  traineeId = signal<string>('');
  activePhaseInfoModal = signal<TraineePhase | null>(null);

  readonly isSubscriptionInactive = computed(() => this.authService.accountStatus() === 'INACTIVE');
  roadmap = this.traineeRoadmapService.roadmap;
  isLoading = this.traineeRoadmapService.isLoading;
  errorMessage = this.traineeRoadmapService.error;

  currentLevel = computed<TraineeLevel | null>(() => {
    const rm = this.roadmap();
    const id = this.phaseId();
    if (!rm || !id) return null;
    return rm.levels.find(l => l.phases.some(p => p.id === id)) || null;
  });

  currentPhase = computed<TraineePhase | null>(() => {
    const rm = this.roadmap();
    const id = this.phaseId();
    if (!rm || !id) return null;
    return rm.levels.flatMap(l => l.phases).find(p => p.id === id) || null;
  });

  ngOnInit(): void {
    this.route.queryParamMap.subscribe(params => {
      const qTraineeId = params.get('traineeId');
      if (qTraineeId) {
        this.traineeId.set(qTraineeId);
      } else {
        const user = this.authService.backendUser();
        this.traineeId.set(user?.id || '');
      }
    });

    this.route.paramMap.subscribe(params => {
      const id = params.get('phaseId');
      if (id) {
        this.phaseId.set(Number(id));
      }
    });

    if (!this.roadmap()) {
      this.traineeRoadmapService.getTraineeRoadmap(this.traineeId()).subscribe();
    }
  }

  goBack(): void {
    this.router.navigate(['/trainee'], {
      queryParams: { traineeId: this.traineeId() }
    });
  }

  openPhaseInfo(phase: TraineePhase, event: MouseEvent): void {
    event.stopPropagation();
    this.activePhaseInfoModal.set(phase);
  }

  closePhaseInfo(): void {
    this.activePhaseInfoModal.set(null);
  }
}
