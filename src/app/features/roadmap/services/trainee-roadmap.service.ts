import { Injectable, inject, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Observable, catchError, finalize, tap, throwError } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { AuthService } from '../../../core/auth/auth.service';
import {
  TraineeRoadmapHierarchy,
  TraineeItemProgress,
  TraineeTask,
  TraineeSubtask,
  TraineePhase,
  TraineeDetailSelection,
  PriorityTaskInfo,
  TraineeCheckToggleRequest
} from '../models/trainee.models';

@Injectable({
  providedIn: 'root'
})
export class TraineeRoadmapService {
  private http = inject(HttpClient);
  private authService = inject(AuthService);
  private base = environment.apiUrl + '/trainee';

  // Signals
  roadmap = signal<TraineeRoadmapHierarchy | null>(null);
  isLoading = signal<boolean>(false);
  error = signal<string | null>(null);
  selectedDetailItem = signal<TraineeDetailSelection>(null);
  activePriorityPopup = signal<{ info: PriorityTaskInfo; x: number; y: number } | null>(null);

  private errorTimeout: ReturnType<typeof setTimeout> | null = null;

  setError(err: unknown): void {
    let msg = 'An unexpected error occurred';
    if (err instanceof HttpErrorResponse) {
      msg = err.error?.message || err.message || `Server error (${err.status})`;
    } else if (typeof err === 'string') {
      msg = err;
    } else if (err && typeof (err as { message?: unknown }).message === 'string') {
      msg = (err as { message: string }).message;
    }
    this.error.set(msg);

    if (this.errorTimeout) {
      clearTimeout(this.errorTimeout);
    }
    this.errorTimeout = setTimeout(() => {
      this.error.set(null);
      this.errorTimeout = null;
    }, 5000);
  }

  clearError(): void {
    if (this.errorTimeout) {
      clearTimeout(this.errorTimeout);
      this.errorTimeout = null;
    }
    this.error.set(null);
  }

  getTraineeRoadmap(traineeId?: string): Observable<TraineeRoadmapHierarchy> {
    const id = traineeId || this.authService.currentUserUUID();
    this.isLoading.set(true);
    return this.http.get<TraineeRoadmapHierarchy>(`${this.base}/${id}/roadmap`).pipe(
      tap(data => {
        this.roadmap.set(data);
      }),
      catchError(err => {
        this.setError(err);
        return throwError(() => err);
      }),
      finalize(() => this.isLoading.set(false))
    );
  }

  toggleTaskCheck(
    traineeId: string | null | undefined,
    taskId: number,
    checkDefId: number,
    completed: boolean
  ): void {
    const id = traineeId || this.authService.currentUserUUID();
    if (!id) return;
    const currentRoadmap = this.roadmap();
    if (!currentRoadmap) return;

    const snapshot = JSON.parse(JSON.stringify(currentRoadmap)) as TraineeRoadmapHierarchy;

    const optimisticallyUpdated = this.applyLocalTaskCheckToggle(currentRoadmap, taskId, checkDefId, completed);
    const recalculated = this.recalculateHierarchy(optimisticallyUpdated);
    this.roadmap.set(recalculated);
    this.syncSelectedDetail(recalculated);

    const payload: TraineeCheckToggleRequest = { completed };
    this.http.put<TraineeItemProgress>(
      `${this.base}/${id}/tasks/${taskId}/checks/${checkDefId}`,
      payload
    ).subscribe({
      next: (serverProgress) => {
        this.reconcileTaskServerProgress(taskId, serverProgress);
      },
      error: (err) => {
        this.roadmap.set(snapshot);
        this.syncSelectedDetail(snapshot);
        this.setError(err instanceof HttpErrorResponse && err.error?.message
          ? err.error.message
          : 'Failed to save check progress. Changes reverted.');
      }
    });
  }

  toggleSubtaskCheck(
    traineeId: string | null | undefined,
    subtaskId: number,
    checkDefId: number,
    completed: boolean
  ): void {
    const id = traineeId || this.authService.currentUserUUID();
    if (!id) return;
    const currentRoadmap = this.roadmap();
    if (!currentRoadmap) return;

    const snapshot = JSON.parse(JSON.stringify(currentRoadmap)) as TraineeRoadmapHierarchy;

    const optimisticallyUpdated = this.applyLocalSubtaskCheckToggle(currentRoadmap, subtaskId, checkDefId, completed);
    const recalculated = this.recalculateHierarchy(optimisticallyUpdated);
    this.roadmap.set(recalculated);
    this.syncSelectedDetail(recalculated);

    const payload: TraineeCheckToggleRequest = { completed };
    this.http.put<TraineeItemProgress>(
      `${this.base}/${id}/subtasks/${subtaskId}/checks/${checkDefId}`,
      payload
    ).subscribe({
      next: (serverProgress) => {
        this.reconcileSubtaskServerProgress(subtaskId, serverProgress);
      },
      error: (err) => {
        this.roadmap.set(snapshot);
        this.syncSelectedDetail(snapshot);
        this.setError(err instanceof HttpErrorResponse && err.error?.message
          ? err.error.message
          : 'Failed to save check progress. Changes reverted.');
      }
    });
  }

  selectDetailItem(selection: TraineeDetailSelection): void {
    this.selectedDetailItem.set(selection);
  }

  showPriorityPopup(info: PriorityTaskInfo, x: number, y: number): void {
    this.activePriorityPopup.set({ info, x, y });
  }

  closePriorityPopup(): void {
    this.activePriorityPopup.set(null);
  }

  private applyLocalTaskCheckToggle(
    roadmap: TraineeRoadmapHierarchy,
    taskId: number,
    checkDefId: number,
    completed: boolean
  ): TraineeRoadmapHierarchy {
    const levels = roadmap.levels.map(level => ({
      ...level,
      phases: level.phases.map(ph => ({
        ...ph,
        tasks: ph.tasks.map(t => {
          if (t.id !== taskId || t.hasSubtasks || !t.progress) return t;
          return {
            ...t,
            progress: this.toggleCheckInProgress(t.progress, checkDefId, completed)
          };
        })
      }))
    }));
    return { ...roadmap, levels };
  }

  private applyLocalSubtaskCheckToggle(
    roadmap: TraineeRoadmapHierarchy,
    subtaskId: number,
    checkDefId: number,
    completed: boolean
  ): TraineeRoadmapHierarchy {
    const levels = roadmap.levels.map(level => ({
      ...level,
      phases: level.phases.map(ph => ({
        ...ph,
        tasks: ph.tasks.map(t => ({
          ...t,
          subtasks: t.subtasks.map(sub => {
            if (sub.id !== subtaskId) return sub;
            return {
              ...sub,
              progress: this.toggleCheckInProgress(sub.progress, checkDefId, completed)
            };
          })
        }))
      }))
    }));
    return { ...roadmap, levels };
  }

  private toggleCheckInProgress(
    progress: TraineeItemProgress,
    checkDefId: number,
    completed: boolean
  ): TraineeItemProgress {
    const updatedChecks = progress.checks.map(chk =>
      chk.checkDefinitionId === checkDefId
        ? { ...chk, completed, completedAt: completed ? new Date().toISOString() : null }
        : chk
    );
    const total = updatedChecks.length;
    const completedCount = updatedChecks.filter(c => c.completed).length;
    const progressPercentage = total > 0 ? this.round2((completedCount / total) * 100) : 0;
    const status = completedCount === 0
      ? 'NOT_STARTED'
      : completedCount === total
        ? 'COMPLETED'
        : 'IN_PROGRESS';

    return {
      ...progress,
      completedChecksCount: completedCount,
      totalChecksCount: total,
      progressPercentage,
      status,
      checks: updatedChecks
    };
  }

  /**
   * Mirrors backend RoadmapProgressCalculator exactly across 4 layers:
   * Subtask -> Task -> Phase -> Level -> Roadmap.
   * - Unrounded intermediate fractions, rounded to 2 decimals only for display.
   * - All active Tasks included in Phase denominator; zero-check Subtasks excluded from Container Task denominator.
   * - Cross-Level sequential PROGRESSIVE Phase & Level locking + live activeLevelId / activePhaseId.
   */
  private recalculateHierarchy(roadmap: TraineeRoadmapHierarchy): TraineeRoadmapHierarchy {
    let totalRoadmapWeight = 0;
    roadmap.levels.forEach(l => {
      totalRoadmapWeight += l.weight > 0 ? l.weight : 10;
    });

    let earnedRoadmapPoints = 0;
    let totalTasksCount = 0;
    let completedTasksCount = 0;
    let inProgressTasksCount = 0;

    const computedLevels = roadmap.levels.map(level => {
      const levelWeight = level.weight > 0 ? level.weight : 10;
      const percentageOfRoadmap = totalRoadmapWeight > 0
        ? this.round2((levelWeight / totalRoadmapWeight) * 100)
        : 0;

      let totalPhaseWeightInLevel = 0;
      let earnedPhasePointsInLevel = 0;
      let levelTasksCount = 0;

      const phases = level.phases.map(phase => {
        let totalTaskWeightInPhase = 0;
        phase.tasks.forEach(t => {
          totalTaskWeightInPhase += t.weight > 0 ? t.weight : 10;
        });

        let earnedTaskPointsInPhase = 0;

        const tasks = phase.tasks.map(task => {
          totalTasksCount++;
          const taskWeight = task.weight > 0 ? task.weight : 10;
          const percentageOfPhase = totalTaskWeightInPhase > 0
            ? this.round2((taskWeight / totalTaskWeightInPhase) * 100)
            : 0;

          let taskFraction = 0;
          let taskProgressPercentage = 0;

          if (!task.hasSubtasks && task.subtasks.length === 0) {
            const totalChecks = task.progress?.totalChecksCount ?? 0;
            const completedChecks = task.progress?.completedChecksCount ?? 0;
            if (totalChecks > 0) {
              taskFraction = completedChecks / totalChecks;
              taskProgressPercentage = this.round2(taskFraction * 100);
              if (completedChecks === totalChecks) {
                completedTasksCount++;
              } else if (completedChecks > 0) {
                inProgressTasksCount++;
              }
            }
          } else {
            let totalSubtaskWeightWithChecks = 0;
            let earnedSubtaskPoints = 0;
            let allCheckableSubtasksCompleted = true;
            let anySubtaskCheckCompleted = false;

            task.subtasks.forEach(sub => {
              if (!sub.active) return;
              const totalChecks = sub.progress.totalChecksCount;
              const completedChecks = sub.progress.completedChecksCount;
              const subWeight = sub.weight > 0 ? sub.weight : 10;

              if (totalChecks > 0) {
                totalSubtaskWeightWithChecks += subWeight;
                earnedSubtaskPoints += subWeight * (completedChecks / totalChecks);
                if (completedChecks > 0) {
                  anySubtaskCheckCompleted = true;
                }
                if (completedChecks < totalChecks) {
                  allCheckableSubtasksCompleted = false;
                }
              }
            });

            if (totalSubtaskWeightWithChecks > 0) {
              taskFraction = earnedSubtaskPoints / totalSubtaskWeightWithChecks;
              taskProgressPercentage = this.round2(taskFraction * 100);
              if (allCheckableSubtasksCompleted) {
                completedTasksCount++;
              } else if (anySubtaskCheckCompleted) {
                inProgressTasksCount++;
              }
            }
          }

          earnedTaskPointsInPhase += taskWeight * taskFraction;

          return {
            ...task,
            progressPercentage: taskProgressPercentage,
            percentageOfPhase
          };
        });

        const phaseFraction = totalTaskWeightInPhase > 0
          ? earnedTaskPointsInPhase / totalTaskWeightInPhase
          : 0;
        const phaseProgressPercentage = this.round2(phaseFraction * 100);

        const phaseWeight = phase.weight > 0 ? phase.weight : 10;
        totalPhaseWeightInLevel += phaseWeight;
        earnedPhasePointsInLevel += phaseWeight * phaseFraction;
        levelTasksCount += tasks.length;

        return {
          ...phase,
          progressPercentage: phaseProgressPercentage,
          tasksCount: tasks.length,
          tasks
        };
      });

      const levelFraction = totalPhaseWeightInLevel > 0
        ? earnedPhasePointsInLevel / totalPhaseWeightInLevel
        : 0;
      const levelProgressPercentage = this.round2(levelFraction * 100);

      earnedRoadmapPoints += levelWeight * levelFraction;

      return {
        ...level,
        progressPercentage: levelProgressPercentage,
        percentageOfRoadmap,
        phasesCount: phases.length,
        tasksCount: levelTasksCount,
        phases
      };
    });

    // Cross-Level sequential PROGRESSIVE Phase & Level locking
    const flatPhases: TraineePhase[] = computedLevels.flatMap(l => l.phases);
    let firstIncompleteIndex = flatPhases.length;
    if (roadmap.accessMode === 'PROGRESSIVE') {
      for (let i = 0; i < flatPhases.length; i++) {
        if ((flatPhases[i].progressPercentage ?? 0) < 100) {
          firstIncompleteIndex = i;
          break;
        }
      }
    }

    const lockedPhaseIds = new Set<number>();
    if (roadmap.accessMode === 'PROGRESSIVE') {
      flatPhases.forEach((ph, idx) => {
        if (idx > firstIncompleteIndex) {
          lockedPhaseIds.add(ph.id);
        }
      });
    }

    let hasIncompleteEarlierPhase = false;
    const lockedLevels = computedLevels.map(level => {
      const updatedPhases = level.phases.map(ph => ({
        ...ph,
        isLocked: lockedPhaseIds.has(ph.id)
      }));

      let levelLocked = false;
      if (roadmap.accessMode === 'PROGRESSIVE') {
        if (updatedPhases.length === 0) {
          levelLocked = hasIncompleteEarlierPhase;
        } else {
          levelLocked = updatedPhases.every(ph => ph.isLocked);
          if (updatedPhases.some(ph => (ph.progressPercentage ?? 0) < 100)) {
            hasIncompleteEarlierPhase = true;
          }
        }
      }

      return {
        ...level,
        isLocked: levelLocked,
        phases: updatedPhases
      };
    });

    // Active Level / Phase determination (both OPEN and PROGRESSIVE)
    const allLockedOrFlat = lockedLevels.flatMap(l => l.phases);
    let activeLevelId: number | null = lockedLevels.length > 0 ? lockedLevels[0].id : null;
    let activePhaseId: number | null = null;

    if (allLockedOrFlat.length > 0) {
      const firstActive = allLockedOrFlat.find(ph => !ph.isLocked && (ph.progressPercentage ?? 0) < 100);
      const chosen = firstActive ?? allLockedOrFlat[allLockedOrFlat.length - 1];
      activeLevelId = chosen.levelId;
      activePhaseId = chosen.id;
    }

    const overallProgress = totalRoadmapWeight > 0
      ? this.round2((earnedRoadmapPoints / totalRoadmapWeight) * 100)
      : 0;

    return {
      ...roadmap,
      levels: lockedLevels,
      activeLevelId,
      activePhaseId,
      progressSummary: {
        ...roadmap.progressSummary,
        overallProgressPercentage: overallProgress,
        totalCurriculumWeight: this.round2(totalRoadmapWeight),
        earnedWeightedPoints: this.round2(earnedRoadmapPoints),
        totalTasksCount,
        completedTasksCount,
        inProgressTasksCount
      }
    };
  }

  private reconcileTaskServerProgress(taskId: number, serverProgress: TraineeItemProgress): void {
    const current = this.roadmap();
    if (!current) return;

    const levels = current.levels.map(level => ({
      ...level,
      phases: level.phases.map(ph => ({
        ...ph,
        tasks: ph.tasks.map(t => t.id === taskId ? { ...t, progress: serverProgress } : t)
      }))
    }));
    const updated = this.recalculateHierarchy({ ...current, levels });
    this.roadmap.set(updated);
    this.syncSelectedDetail(updated);
  }

  private reconcileSubtaskServerProgress(subtaskId: number, serverProgress: TraineeItemProgress): void {
    const current = this.roadmap();
    if (!current) return;

    const levels = current.levels.map(level => ({
      ...level,
      phases: level.phases.map(ph => ({
        ...ph,
        tasks: ph.tasks.map(t => ({
          ...t,
          subtasks: t.subtasks.map(sub => sub.id === subtaskId ? { ...sub, progress: serverProgress } : sub)
        }))
      }))
    }));
    const updated = this.recalculateHierarchy({ ...current, levels });
    this.roadmap.set(updated);
    this.syncSelectedDetail(updated);
  }

  private syncSelectedDetail(roadmap: TraineeRoadmapHierarchy): void {
    const selected = this.selectedDetailItem();
    if (!selected) return;

    if (selected.kind === 'task') {
      const updatedTask = this.findTask(roadmap, selected.item.id);
      if (updatedTask) {
        this.selectedDetailItem.set({ kind: 'task', item: updatedTask });
      }
    } else {
      const updatedSub = this.findSubtask(roadmap, selected.item.id);
      if (updatedSub) {
        this.selectedDetailItem.set({ kind: 'subtask', item: updatedSub });
      }
    }
  }

  private findTask(roadmap: TraineeRoadmapHierarchy, taskId: number): TraineeTask | null {
    for (const level of roadmap.levels) {
      for (const ph of level.phases) {
        for (const t of ph.tasks) {
          if (t.id === taskId) return t;
        }
      }
    }
    return null;
  }

  private findSubtask(roadmap: TraineeRoadmapHierarchy, subtaskId: number): TraineeSubtask | null {
    for (const level of roadmap.levels) {
      for (const ph of level.phases) {
        for (const t of ph.tasks) {
          for (const sub of t.subtasks) {
            if (sub.id === subtaskId) return sub;
          }
        }
      }
    }
    return null;
  }

  private round2(value: number): number {
    return Math.round((value + Number.EPSILON) * 100) / 100;
  }
}
