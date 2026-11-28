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

  get isLeaf(): boolean {
    return !this.task?.isContainer && (this.task?.subtasks?.length ?? 0) === 0;
  }

  /** Legacy simplified layout: unnamed migrated Container Task with exactly 1 Subtask. */
  get isSimplified(): boolean {
    const hasSingleSubtask = (this.task?.subtasks?.length ?? 0) === 1;
    const hasEmptyTitle = !this.task?.name || !this.task.name.trim();
    return hasSingleSubtask && hasEmptyTitle;
  }

  get displayName(): string {
    if (this.task?.name && this.task.name.trim()) {
      return this.task.name.trim();
    }
    const mainSub = this.task?.subtasks?.find(s => s.isMain);
    if (mainSub?.title) return mainSub.title;
    if (this.task?.subtasks?.length && this.task.subtasks[0]?.title) {
      return this.task.subtasks[0].title;
    }
    return 'Unnamed Task';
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
