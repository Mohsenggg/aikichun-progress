import { Component, Input, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TraineeTask, TraineeSubtask } from '../../../models/trainee.models';
import { TraineeRoadmapService } from '../../../services/trainee-roadmap.service';
import { AuthService } from '../../../../../core/auth/auth.service';
import { PriorityChipComponent } from '../priority-chip/priority-chip.component';
import { SubtaskRowComponent } from '../subtask-row/subtask-row.component';

@Component({
  selector: 'app-task-card',
  standalone: true,
  imports: [CommonModule, PriorityChipComponent, SubtaskRowComponent],
  templateUrl: './task-card.component.html',
  styleUrl: './task-card.component.css'
})
export class TaskCardComponent {
  @Input({ required: true }) task!: TraineeTask;
  @Input() traineeId: string = '';
  @Input() set initiallyExpanded(val: boolean) {
    this.isExpanded.set(val);
  }

  private traineeRoadmapService = inject(TraineeRoadmapService);
  private authService = inject(AuthService);

  readonly isSubscriptionInactive = computed(() => this.authService.accountStatus() === 'INACTIVE');
  isExpanded = signal<boolean>(false);

  toggleExpand(): void {
    this.isExpanded.update(v => !v);
  }

  get hasSubtasks(): boolean {
    return Boolean(this.task?.hasSubtasks) || (this.task?.subtasks?.length ?? 0) > 0;
  }

  get displayName(): string {
    return this.task?.name?.trim() || '';
  }

  get sortedSubtasks(): TraineeSubtask[] {
    if (!this.task?.subtasks) return [];
    return [...this.task.subtasks].sort((a, b) => {
      if (a.isMain && !b.isMain) return -1;
      if (!a.isMain && b.isMain) return 1;
      return (a.position ?? 0) - (b.position ?? 0);
    });
  }

  get hasLeafChecks(): boolean {
    return !!(this.task?.progress?.checks && this.task.progress.checks.length > 0);
  }

  get hasDescription(): boolean {
    return typeof this.task?.description === 'string' && this.task.description.trim().length > 0;
  }

  get hasLink(): boolean {
    return !!(this.task?.link && this.task.link.trim());
  }

  onToggleLeafCheck(checkDefinitionId: number, currentCompleted: boolean, event: MouseEvent): void {
    event.stopPropagation();
    if (this.isSubscriptionInactive()) return;
    if (!this.traineeId) return;
    this.traineeRoadmapService.toggleTaskCheck(
      this.traineeId,
      this.task.id,
      checkDefinitionId,
      !currentCompleted
    );
  }

  openLeafDetails(event: MouseEvent): void {
    event.stopPropagation();
    this.traineeRoadmapService.selectDetailItem({ kind: 'task', item: this.task });
  }

  onContainerDescClick(event: MouseEvent): void {
    event.stopPropagation();
    if (this.hasDescription) {
      this.toggleExpand();
    }
  }
}
