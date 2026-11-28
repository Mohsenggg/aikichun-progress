import { Component, Input, inject, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TraineeRoadmapService } from '../../../services/trainee-roadmap.service';
import { TraineeDetailSelection, TraineeItemProgress } from '../../../models/trainee.models';
import { AuthService } from '../../../../../core/auth/auth.service';

@Component({
  selector: 'app-task-detail-sheet',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './task-detail-sheet.component.html',
  styleUrl: './task-detail-sheet.component.css'
})
export class TaskDetailSheetComponent {
  @Input() traineeId: string = '';

  traineeRoadmapService = inject(TraineeRoadmapService);
  private authService = inject(AuthService);

  readonly isSubscriptionInactive = computed(() => this.authService.accountStatus() === 'INACTIVE');
  selectedItem = this.traineeRoadmapService.selectedDetailItem;

  close(): void {
    this.traineeRoadmapService.selectDetailItem(null);
  }

  getTitle(sel: NonNullable<TraineeDetailSelection>): string {
    return sel.kind === 'task' ? (sel.item.name || 'Task') : sel.item.title;
  }

  getCode(sel: NonNullable<TraineeDetailSelection>): string | null | undefined {
    return sel.item.code;
  }

  getDescription(sel: NonNullable<TraineeDetailSelection>): string | null | undefined {
    return sel.item.description;
  }

  getLink(sel: NonNullable<TraineeDetailSelection>): string | null | undefined {
    return sel.item.link;
  }

  isMain(sel: NonNullable<TraineeDetailSelection>): boolean {
    return sel.kind === 'subtask' && sel.item.isMain;
  }

  getProgress(sel: NonNullable<TraineeDetailSelection>): TraineeItemProgress | null | undefined {
    return sel.kind === 'task' ? sel.item.progress : sel.item.progress;
  }

  onToggleCheck(
    checkDefinitionId: number,
    currentCompleted: boolean,
    sel: NonNullable<TraineeDetailSelection>,
    event: MouseEvent
  ): void {
    event.stopPropagation();
    if (this.isSubscriptionInactive()) return;
    if (!this.traineeId) return;

    if (sel.kind === 'task') {
      this.traineeRoadmapService.toggleTaskCheck(
        this.traineeId,
        sel.item.id,
        checkDefinitionId,
        !currentCompleted
      );
    } else {
      this.traineeRoadmapService.toggleSubtaskCheck(
        this.traineeId,
        sel.item.id,
        checkDefinitionId,
        !currentCompleted
      );
    }
  }
}
