import { Component, Input, inject, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TraineeSubtask, PriorityTaskInfo } from '../../../models/trainee.models';
import { TraineeRoadmapService } from '../../../services/trainee-roadmap.service';
import { AuthService } from '../../../../../core/auth/auth.service';
import { PriorityChipComponent } from '../priority-chip/priority-chip.component';

@Component({
  selector: 'app-subtask-row',
  standalone: true,
  imports: [CommonModule, PriorityChipComponent],
  templateUrl: './subtask-row.component.html',
  styleUrl: './subtask-row.component.css'
})
export class SubtaskRowComponent {
  @Input({ required: true }) subtask!: TraineeSubtask;
  @Input() allSubtasks: TraineeSubtask[] = [];
  @Input() traineeId: string = '';
  @Input() hideTaskPercentage = false;
  @Input() parentTaskCode?: string | null;
  @Input() priority: PriorityTaskInfo | null = null;

  private traineeRoadmapService = inject(TraineeRoadmapService);
  private authService = inject(AuthService);

  readonly isSubscriptionInactive = computed(() => this.authService.accountStatus() === 'INACTIVE');

  get subtaskPercentOfTask(): number {
    if (!this.allSubtasks || this.allSubtasks.length === 0) return 0;
    const totalWeight = this.allSubtasks.reduce((sum, s) => sum + (s.weight ?? 10), 0);
    const weight = this.subtask.weight ?? 10;
    return totalWeight > 0 ? Math.round((weight / totalWeight) * 100) : 0;
  }

  get hasChecks(): boolean {
    return !!(this.subtask?.progress?.checks && this.subtask.progress.checks.length > 0);
  }

  get hasDescription(): boolean {
    return typeof this.subtask?.description === 'string' && this.subtask.description.trim().length > 0;
  }

  get hasLink(): boolean {
    return !!(this.subtask?.link && this.subtask.link.trim());
  }

  onDescIconClick(event: MouseEvent): void {
    event.stopPropagation();
    if (this.hasDescription) {
      this.openSubtaskDetails(event);
    }
  }

  onToggleCheck(checkDefinitionId: number, currentCompleted: boolean, event: MouseEvent): void {
    event.stopPropagation();
    if (this.isSubscriptionInactive()) return;
    if (!this.traineeId) return;
    this.traineeRoadmapService.toggleSubtaskCheck(
      this.traineeId,
      this.subtask.id,
      checkDefinitionId,
      !currentCompleted
    );
  }

  openSubtaskDetails(event: MouseEvent): void {
    event.stopPropagation();
    this.traineeRoadmapService.selectDetailItem({ kind: 'subtask', item: this.subtask });
  }
}
