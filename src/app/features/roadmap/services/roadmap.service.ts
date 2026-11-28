import { Injectable, inject, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Observable, catchError, finalize, map, of, switchMap, tap, throwError } from 'rxjs';
import { environment } from '../../../../environments/environment';
import {
  Roadmap,
  RoadmapRequest,
  Level,
  LevelRequest,
  LevelReorderItem,
  PriorityTask,
  PriorityTaskRequest,
  Phase,
  PhaseRequest,
  PhaseReorderItem,
  Task,
  TaskRequest,
  TaskReorderItem,
  Subtask,
  SubtaskCreateRequest,
  SubtaskUpdateRequest,
  SubtaskMoveRequest,
  SubtaskReorderItem
} from '../models/roadmap.models';

@Injectable({
  providedIn: 'root'
})
export class RoadmapService {
  private http = inject(HttpClient);
  private base = environment.apiUrl + '/coach';

  // Reactive state
  roadmap = signal<Roadmap | null>(null);
  activeLevel = signal<Level | null>(null);
  priorityTasks = signal<PriorityTask[]>([]);
  isLoading = signal<boolean>(false);
  error = signal<string | null>(null);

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

  // --- Roadmap ---

  loadRoadmap(): void {
    this.isLoading.set(true);
    this.http.get<Roadmap>(`${this.base}/roadmap?includeInactive=true`)
      .pipe(
        finalize(() => this.isLoading.set(false)),
        catchError(err => {
          this.setError(err);
          return throwError(() => err);
        })
      )
      .subscribe({
        next: (data) => {
          if (data) {
            data.levels = (data.levels || []).map(level => this.normalizeLevel(level));
          }
          this.roadmap.set(data);
        },
        error: () => {}
      });
  }

  updateRoadmap(id: number, req: RoadmapRequest): Observable<Roadmap> {
    return this.http.put<Roadmap>(`${this.base}/roadmap/${id}`, req).pipe(
      tap((updated) => {
        const current = this.roadmap();
        if (current) {
          this.roadmap.set({
            ...current,
            name: updated.name,
            description: updated.description,
            isActive: updated.isActive,
            accessMode: updated.accessMode ?? current.accessMode
          });
        } else {
          this.roadmap.set({
            ...updated,
            levels: (updated.levels || []).map(l => this.normalizeLevel(l))
          });
        }
      }),
      catchError(err => {
        this.setError(err);
        return throwError(() => err);
      })
    );
  }

  // --- Levels ---

  loadLevel(levelId: number): void {
    this.isLoading.set(true);
    this.http.get<Level>(`${this.base}/levels/${levelId}?includeInactive=true`)
      .pipe(
        finalize(() => this.isLoading.set(false)),
        catchError(err => {
          this.setError(err);
          return throwError(() => err);
        })
      )
      .subscribe({
        next: (data) => {
          this.activeLevel.set(this.normalizeLevel(data));
        },
        error: () => {}
      });
  }

  createLevel(req: LevelRequest): Observable<Level> {
    return this.http.post<Level>(`${this.base}/levels`, req).pipe(
      tap((newLevel) => {
        const normalized = this.normalizeLevel(newLevel);
        const current = this.roadmap();
        if (current) {
          this.roadmap.set({ ...current, levels: [...current.levels, normalized] });
        }
      }),
      catchError(err => {
        this.setError(err);
        return throwError(() => err);
      })
    );
  }

  updateLevel(id: number, req: LevelRequest): Observable<Level> {
    return this.http.put<Level>(`${this.base}/levels/${id}`, req).pipe(
      tap((updated) => {
        const current = this.roadmap();
        if (current) {
          this.roadmap.set({
            ...current,
            levels: current.levels.map(l =>
              l.id === id
                ? {
                    ...l,
                    name: updated.name,
                    description: updated.description,
                    link: updated.link,
                    position: updated.position,
                    weight: updated.weight,
                    phasesCount: updated.phasesCount ?? l.phasesCount,
                    tasksCount: updated.tasksCount ?? l.tasksCount
                  }
                : l
            )
          });
        }
        const active = this.activeLevel();
        if (active && active.id === id) {
          this.activeLevel.set({
            ...active,
            name: updated.name,
            description: updated.description,
            link: updated.link,
            position: updated.position,
            weight: updated.weight
          });
        }
      }),
      catchError(err => {
        this.setError(err);
        return throwError(() => err);
      })
    );
  }

  updateLevelWeight(id: number, weight: number): Observable<Level> {
    return this.http.patch<Level>(`${this.base}/levels/${id}/weight`, { weight }).pipe(
      tap((updated) => {
        const current = this.roadmap();
        if (current) {
          this.roadmap.set({
            ...current,
            levels: current.levels.map(l => l.id === id ? { ...l, weight: updated.weight } : l)
          });
        }
        const active = this.activeLevel();
        if (active && active.id === id) {
          this.activeLevel.set({ ...active, weight: updated.weight });
        }
      }),
      catchError(err => {
        this.setError(err);
        return throwError(() => err);
      })
    );
  }

  deleteLevel(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/levels/${id}`).pipe(
      tap(() => {
        const current = this.roadmap();
        if (current) {
          this.roadmap.set({
            ...current,
            levels: current.levels.filter(l => l.id !== id)
          });
        }
        if (this.activeLevel()?.id === id) {
          this.activeLevel.set(null);
        }
      }),
      catchError(err => {
        this.setError(err);
        return throwError(() => err);
      })
    );
  }

  reorderLevels(items: LevelReorderItem[]): Observable<Level[]> {
    return this.http.put<Level[]>(`${this.base}/levels/reorder`, items).pipe(
      catchError(err => {
        this.setError(err);
        return throwError(() => err);
      })
    );
  }

  // --- Priority Tasks ---

  loadPriorityTasks(): void {
    this.http.get<PriorityTask[]>(`${this.base}/priority-tasks`)
      .pipe(
        catchError(err => {
          this.setError(err);
          return throwError(() => err);
        })
      )
      .subscribe({
        next: (list) => this.priorityTasks.set(list),
        error: () => {}
      });
  }

  createPriorityTask(req: PriorityTaskRequest): Observable<PriorityTask> {
    return this.http.post<PriorityTask>(`${this.base}/priority-tasks`, req).pipe(
      tap((created) => this.priorityTasks.update(list => [...list, created])),
      catchError(err => {
        this.setError(err);
        return throwError(() => err);
      })
    );
  }

  updatePriorityTask(id: number, req: PriorityTaskRequest): Observable<PriorityTask> {
    return this.http.put<PriorityTask>(`${this.base}/priority-tasks/${id}`, req).pipe(
      tap((updated) => {
        this.priorityTasks.update(list => list.map(item => item.id === id ? updated : item));
        this.updatePhasesAcrossState(phases => phases.map(phase => ({
          ...phase,
          tasks: phase.tasks.map(task =>
            task.priorityTask?.id === id ? { ...task, priorityTask: updated } : task
          )
        })));
      }),
      catchError(err => {
        this.setError(err);
        return throwError(() => err);
      })
    );
  }

  deletePriorityTask(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/priority-tasks/${id}`).pipe(
      tap(() => {
        this.priorityTasks.update(list => list.filter(item => item.id !== id));
        this.updatePhasesAcrossState(phases => phases.map(phase => ({
          ...phase,
          tasks: phase.tasks.map(task =>
            task.priorityTask?.id === id ? { ...task, priorityTask: null } : task
          )
        })));
      }),
      catchError(err => {
        this.setError(err);
        return throwError(() => err);
      })
    );
  }

  // --- Phases ---

  createPhase(req: PhaseRequest): Observable<Phase> {
    return this.http.post<Phase>(`${this.base}/phases`, req).pipe(
      tap((newPhase) => {
        const normalized: Phase = { ...newPhase, tasks: newPhase.tasks || [] };
        const active = this.activeLevel();
        if (active && active.id === req.levelId) {
          this.activeLevel.set({
            ...active,
            phases: [...active.phases, normalized],
            phasesCount: (active.phasesCount ?? active.phases.length) + 1
          });
        }
        const current = this.roadmap();
        if (current) {
          this.roadmap.set({
            ...current,
            levels: current.levels.map(l =>
              l.id === req.levelId
                ? { ...l, phases: [...l.phases, normalized], phasesCount: (l.phasesCount ?? l.phases.length) + 1 }
                : l
            )
          });
        }
      }),
      catchError(err => {
        this.setError(err);
        return throwError(() => err);
      })
    );
  }

  updatePhase(id: number, req: PhaseRequest): Observable<Phase> {
    return this.http.put<Phase>(`${this.base}/phases/${id}`, req).pipe(
      tap((updated) => {
        const active = this.activeLevel();
        if (active) {
          const existsInActive = active.phases.some(ph => ph.id === id);
          if (existsInActive && updated.levelId !== active.id) {
            // Moved out of activeLevel to another Level
            const remaining = active.phases.filter(ph => ph.id !== id);
            this.activeLevel.set({
              ...active,
              phases: remaining,
              phasesCount: remaining.length
            });
          } else if (existsInActive) {
            this.activeLevel.set({
              ...active,
              phases: active.phases.map(ph =>
                ph.id === id
                  ? { ...ph, levelId: updated.levelId, name: updated.name, description: updated.description, link: updated.link, position: updated.position, weight: updated.weight }
                  : ph
              )
            });
          }
        }

        const current = this.roadmap();
        if (current) {
          let movedPhase: Phase | undefined;
          const sourceLevel = current.levels.find(l => l.phases.some(ph => ph.id === id));
          if (sourceLevel && sourceLevel.id !== updated.levelId) {
            movedPhase = sourceLevel.phases.find(ph => ph.id === id);
            const updatedLevels = current.levels.map(l => {
              if (l.id === sourceLevel.id) {
                const remaining = l.phases.filter(ph => ph.id !== id);
                return { ...l, phases: remaining, phasesCount: remaining.length };
              }
              if (l.id === updated.levelId && movedPhase) {
                const nextPhases = [...l.phases, { ...movedPhase, ...updated, tasks: movedPhase.tasks || [] }];
                return { ...l, phases: nextPhases, phasesCount: nextPhases.length };
              }
              return l;
            });
            this.roadmap.set({ ...current, levels: updatedLevels });
          } else {
            this.roadmap.set({
              ...current,
              levels: current.levels.map(l => ({
                ...l,
                phases: l.phases.map(ph =>
                  ph.id === id
                    ? { ...ph, name: updated.name, description: updated.description, link: updated.link, position: updated.position, weight: updated.weight }
                    : ph
                )
              }))
            });
          }
        }
      }),
      catchError(err => {
        this.setError(err);
        return throwError(() => err);
      })
    );
  }

  updatePhaseWeight(id: number, weight: number): Observable<Phase> {
    return this.http.patch<Phase>(`${this.base}/phases/${id}/weight`, { weight }).pipe(
      tap((updated) => {
        this.updatePhasesAcrossState(phases =>
          phases.map(ph => ph.id === id ? { ...ph, weight: updated.weight } : ph)
        );
      }),
      catchError(err => {
        this.setError(err);
        return throwError(() => err);
      })
    );
  }

  deletePhase(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/phases/${id}`).pipe(
      tap(() => {
        this.updatePhasesAcrossState(phases => phases.filter(ph => ph.id !== id));
      }),
      catchError(err => {
        this.setError(err);
        return throwError(() => err);
      })
    );
  }

  reorderPhases(levelId: number, items: PhaseReorderItem[]): Observable<Phase[]> {
    return this.http.put<Phase[]>(`${this.base}/levels/${levelId}/phases/reorder`, items).pipe(
      catchError(err => {
        this.setError(err);
        return throwError(() => err);
      })
    );
  }

  // --- Tasks ---

  createTask(req: TaskRequest): Observable<Task> {
    return this.http.post<Task>(`${this.base}/tasks`, req).pipe(
      tap((newTask) => {
        const normalized: Task = {
          ...newTask,
          checks: newTask.checks || [],
          subtasks: newTask.subtasks || [],
          hasSubtasks: Boolean(newTask.hasSubtasks)
        };
        this.updatePhasesAcrossState(phases =>
          phases.map(ph => ph.id === req.phaseId ? { ...ph, tasks: [...ph.tasks, normalized] } : ph)
        );
      }),
      catchError(err => {
        this.setError(err);
        return throwError(() => err);
      })
    );
  }

  updateTask(id: number, req: TaskRequest): Observable<Task> {
    return this.http.put<Task>(`${this.base}/tasks/${id}`, req).pipe(
      tap((updated) => {
        this.updatePhasesAcrossState(phases => {
          const sourcePhase = phases.find(ph => ph.tasks.some(t => t.id === id));
          const targetPhaseId = req.phaseId;

          if (sourcePhase && targetPhaseId && sourcePhase.id !== targetPhaseId) {
            const existingTask = sourcePhase.tasks.find(t => t.id === id);
            const mergedTask: Task = {
              ...existingTask!,
              ...updated,
              phaseId: targetPhaseId,
              checks: updated.checks ?? existingTask?.checks ?? [],
              subtasks: updated.subtasks?.length ? updated.subtasks : (existingTask?.subtasks ?? [])
            };
            return phases.map(ph => {
              if (ph.id === sourcePhase.id) {
                return { ...ph, tasks: ph.tasks.filter(t => t.id !== id) };
              }
              if (ph.id === targetPhaseId) {
                return { ...ph, tasks: [...ph.tasks, mergedTask] };
              }
              return ph;
            });
          }

          return phases.map(ph => ({
            ...ph,
            tasks: ph.tasks.map(t => {
              if (t.id !== id) return t;
              return {
                ...t,
                name: updated.name,
                code: updated.code,
                description: updated.description,
                link: updated.link,
                weight: updated.weight,
                position: updated.position,
                active: updated.active,
                priorityTask: updated.priorityTask,
                hasSubtasks: Boolean(updated.hasSubtasks ?? t.hasSubtasks),
                checks: updated.checks ?? t.checks ?? [],
                subtasks: updated.subtasks ?? t.subtasks ?? []
              };
            })
          }));
        });
      }),
      catchError(err => {
        this.setError(err);
        return throwError(() => err);
      })
    );
  }

  updateTaskWeight(id: number, weight: number): Observable<Task> {
    return this.http.patch<Task>(`${this.base}/tasks/${id}/weight`, { weight }).pipe(
      tap((updated) => {
        this.updatePhasesAcrossState(phases =>
          phases.map(ph => ({
            ...ph,
            tasks: ph.tasks.map(t => t.id === id ? { ...t, weight: updated.weight } : t)
          }))
        );
      }),
      catchError(err => {
        this.setError(err);
        return throwError(() => err);
      })
    );
  }

  deactivateTask(id: number): Observable<Task> {
    return this.http.patch<Task>(`${this.base}/tasks/${id}/deactivate`, {}).pipe(
      tap((updated) => {
        this.updatePhasesAcrossState(phases =>
          phases.map(ph => ({
            ...ph,
            tasks: ph.tasks.map(t => t.id === id ? { ...t, active: updated.active } : t)
          }))
        );
      }),
      catchError(err => {
        this.setError(err);
        return throwError(() => err);
      })
    );
  }

  deleteTask(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/tasks/${id}`).pipe(
      tap(() => {
        this.updatePhasesAcrossState(phases =>
          phases.map(ph => ({
            ...ph,
            tasks: ph.tasks.filter(t => t.id !== id)
          }))
        );
      }),
      catchError(err => {
        this.setError(err);
        return throwError(() => err);
      })
    );
  }

  reorderTasks(items: TaskReorderItem[]): Observable<Task[]> {
    return this.http.put<Task[]>(`${this.base}/tasks/reorder`, items).pipe(
      catchError(err => {
        this.setError(err);
        return throwError(() => err);
      })
    );
  }

  // --- Subtasks (1:N directly owned by Task) ---

  createSubtask(taskId: number, req: SubtaskCreateRequest): Observable<Subtask> {
    const existingTask = this.findTaskInState(taskId);
    const wasEmpty = !existingTask || (existingTask.subtasks?.length ?? 0) === 0;

    return this.http.post<Subtask>(`${this.base}/tasks/${taskId}/subtasks`, req).pipe(
      switchMap((created) => {
        if (wasEmpty) {
          // Server converted the 0-subtask Task into a container with Main Subtask #1 + new Subtask #2
          return this.http.get<Task>(`${this.base}/tasks/${taskId}`).pipe(
            tap((hydratedTask) => this.replaceTaskInState(hydratedTask)),
            map(() => created)
          );
        }

        const normalized: Subtask = {
          ...created,
          isMain: Boolean(created.isMain ?? (created as unknown as { main?: boolean }).main ?? false),
          checks: created.checks || []
        };
        this.updatePhasesAcrossState(phases =>
          phases.map(ph => ({
            ...ph,
            tasks: ph.tasks.map(t => {
              if (t.id !== taskId) return t;
              const existingSubs = normalized.isMain
                ? t.subtasks.map(s => ({ ...s, isMain: false }))
                : t.subtasks;
              return {
                ...t,
                hasSubtasks: true,
                checks: [],
                subtasks: [...existingSubs, normalized]
              };
            })
          }))
        );
        return of(created);
      }),
      catchError(err => {
        this.setError(err);
        return throwError(() => err);
      })
    );
  }

  updateSubtask(id: number, req: SubtaskUpdateRequest): Observable<Subtask> {
    return this.http.put<Subtask>(`${this.base}/subtasks/${id}`, req).pipe(
      tap((updated) => {
        this.updatePhasesAcrossState(phases =>
          phases.map(ph => ({
            ...ph,
            tasks: ph.tasks.map(t => ({
              ...t,
              subtasks: t.subtasks.map(s => s.id === id ? { ...s, ...updated, checks: updated.checks || [] } : s)
            }))
          }))
        );
      }),
      catchError(err => {
        this.setError(err);
        return throwError(() => err);
      })
    );
  }

  updateSubtaskWeight(id: number, weight: number): Observable<Subtask> {
    return this.http.patch<Subtask>(`${this.base}/subtasks/${id}/weight`, { weight }).pipe(
      tap((updated) => {
        this.updatePhasesAcrossState(phases =>
          phases.map(ph => ({
            ...ph,
            tasks: ph.tasks.map(t => ({
              ...t,
              subtasks: t.subtasks.map(s => s.id === id ? { ...s, weight: updated.weight } : s)
            }))
          }))
        );
      }),
      catchError(err => {
        this.setError(err);
        return throwError(() => err);
      })
    );
  }

  deactivateSubtask(id: number): Observable<Subtask> {
    return this.http.patch<Subtask>(`${this.base}/subtasks/${id}/deactivate`, {}).pipe(
      tap((updated) => {
        this.updatePhasesAcrossState(phases =>
          phases.map(ph => ({
            ...ph,
            tasks: ph.tasks.map(t => ({
              ...t,
              subtasks: t.subtasks.map(s => s.id === id ? { ...s, active: updated.active } : s)
            }))
          }))
        );
      }),
      catchError(err => {
        this.setError(err);
        return throwError(() => err);
      })
    );
  }

  deleteSubtask(taskId: number, subtaskId: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/subtasks/${subtaskId}`).pipe(
      tap(() => {
        this.updatePhasesAcrossState(phases =>
          phases.map(ph => ({
            ...ph,
            tasks: ph.tasks.map(t => {
              if (t.id !== taskId) return t;
              const remaining = t.subtasks.filter(s => s.id !== subtaskId);
              return {
                ...t,
                hasSubtasks: remaining.length > 0,
                subtasks: remaining
              };
            })
          }))
        );
      }),
      catchError(err => {
        this.setError(err);
        return throwError(() => err);
      })
    );
  }

  reorderSubtasks(taskId: number, items: SubtaskReorderItem[]): Observable<Subtask[]> {
    return this.http.put<Subtask[]>(`${this.base}/tasks/${taskId}/subtasks/reorder`, items).pipe(
      catchError(err => {
        this.setError(err);
        return throwError(() => err);
      })
    );
  }

  moveSubtask(sourceTaskId: number, subtaskId: number, req: SubtaskMoveRequest): Observable<Subtask> {
    const targetBefore = this.findTaskInState(req.targetTaskId);
    const targetWasEmpty = sourceTaskId !== req.targetTaskId
      && (!targetBefore || (targetBefore.subtasks?.length ?? 0) === 0);

    return this.http.put<Subtask>(`${this.base}/subtasks/${subtaskId}/move`, req).pipe(
      switchMap((moved) => {
        if (targetWasEmpty) {
          this.updatePhasesAcrossState(phases =>
            phases.map(ph => ({
              ...ph,
              tasks: ph.tasks.map(t => {
                if (t.id !== sourceTaskId) return t;
                const remaining = t.subtasks.filter(s => s.id !== subtaskId);
                return { ...t, hasSubtasks: remaining.length > 0, subtasks: remaining };
              })
            }))
          );

          return this.http.get<Task>(`${this.base}/tasks/${req.targetTaskId}`).pipe(
            tap((hydratedTarget) => this.replaceTaskInState(hydratedTarget)),
            map(() => moved)
          );
        }

        let movedRef: Subtask | undefined;
        this.updatePhasesAcrossState(phases => {
          const afterRemove = phases.map(ph => ({
            ...ph,
            tasks: ph.tasks.map(t => {
              if (t.id === sourceTaskId && sourceTaskId !== req.targetTaskId) {
                const found = t.subtasks.find(s => s.id === subtaskId);
                if (found) movedRef = found;
                const remaining = t.subtasks.filter(s => s.id !== subtaskId);
                return { ...t, hasSubtasks: remaining.length > 0, subtasks: remaining };
              }
              return t;
            })
          }));

          const itemToAdd: Subtask = {
            ...(movedRef || ({} as Subtask)),
            ...moved,
            taskId: req.targetTaskId,
            position: moved.position ?? req.targetPosition ?? 1,
            isMain: Boolean(moved.isMain ?? false),
            checks: moved.checks ?? movedRef?.checks ?? []
          };

          return afterRemove.map(ph => ({
            ...ph,
            tasks: ph.tasks.map(t => {
              if (t.id !== req.targetTaskId) return t;
              const exists = t.subtasks.some(s => s.id === subtaskId);
              if (exists) {
                return {
                  ...t,
                  hasSubtasks: true,
                  subtasks: t.subtasks.map(s => s.id === subtaskId ? itemToAdd : s)
                };
              }
              const nextSubs = [...t.subtasks];
              const insertIdx = req.targetPosition ? Math.max(0, Math.min(req.targetPosition - 1, nextSubs.length)) : nextSubs.length;
              nextSubs.splice(insertIdx, 0, itemToAdd);
              return { ...t, hasSubtasks: true, subtasks: nextSubs };
            })
          }));
        });

        return of(moved);
      }),
      catchError(err => {
        this.setError(err);
        return throwError(() => err);
      })
    );
  }

  setMainSubtask(taskId: number, subtaskId: number): Observable<Subtask> {
    return this.http.put<Subtask>(`${this.base}/subtasks/${subtaskId}/main`, {}).pipe(
      tap(() => {
        this.updatePhasesAcrossState(phases =>
          phases.map(ph => ({
            ...ph,
            tasks: ph.tasks.map(t =>
              t.id === taskId
                ? { ...t, subtasks: t.subtasks.map(s => ({ ...s, isMain: s.id === subtaskId })) }
                : t
            )
          }))
        );
      }),
      catchError(err => {
        this.setError(err);
        return throwError(() => err);
      })
    );
  }

  removeMainSubtask(taskId: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/tasks/${taskId}/main-subtask`).pipe(
      tap(() => {
        this.updatePhasesAcrossState(phases =>
          phases.map(ph => ({
            ...ph,
            tasks: ph.tasks.map(t =>
              t.id === taskId
                ? { ...t, subtasks: t.subtasks.map(s => ({ ...s, isMain: false })) }
                : t
            )
          }))
        );
      }),
      catchError(err => {
        this.setError(err);
        return throwError(() => err);
      })
    );
  }

  // --- Shared Normalization & State Helpers ---

  private normalizeLevel(level: Level): Level {
    return {
      ...level,
      phases: (level.phases || []).map(phase => ({
        ...phase,
        tasks: (phase.tasks || []).map(task => this.normalizeTask(task))
      }))
    };
  }

  private normalizeTask(task: Task): Task {
    return {
      ...task,
      hasSubtasks: Boolean(task.hasSubtasks ?? ((task.subtasks?.length ?? 0) > 0)),
      checks: task.checks || [],
      subtasks: (task.subtasks || []).map(sub => ({
        ...sub,
        isMain: Boolean(sub.isMain ?? (sub as unknown as { main?: boolean }).main ?? false),
        checks: sub.checks || []
      }))
    };
  }

  private updatePhasesAcrossState(updater: (phases: Phase[]) => Phase[]): void {
    const active = this.activeLevel();
    if (active) {
      const updatedPhases = updater(active.phases);
      const tasksCount = updatedPhases.reduce((sum, ph) => sum + (ph.tasks?.length ?? 0), 0);
      this.activeLevel.set({
        ...active,
        phases: updatedPhases,
        phasesCount: updatedPhases.length,
        tasksCount
      });
    }

    const current = this.roadmap();
    if (current) {
      const updatedLevels = current.levels.map(level => {
        const updatedPhases = updater(level.phases || []);
        const tasksCount = updatedPhases.reduce((sum, ph) => sum + (ph.tasks?.length ?? 0), 0);
        return {
          ...level,
          phases: updatedPhases,
          phasesCount: updatedPhases.length,
          tasksCount
        };
      });
      this.roadmap.set({ ...current, levels: updatedLevels });
    }
  }

  private findTaskInState(taskId: number): Task | undefined {
    const active = this.activeLevel();
    if (active) {
      for (const ph of active.phases) {
        const found = ph.tasks.find(t => t.id === taskId);
        if (found) return found;
      }
    }
    const current = this.roadmap();
    if (current) {
      for (const level of current.levels) {
        for (const ph of level.phases || []) {
          const found = ph.tasks.find(t => t.id === taskId);
          if (found) return found;
        }
      }
    }
    return undefined;
  }

  private replaceTaskInState(hydratedTask: Task): void {
    const normalized = this.normalizeTask(hydratedTask);
    this.updatePhasesAcrossState(phases =>
      phases.map(ph => ({
        ...ph,
        tasks: ph.tasks.map(t => t.id === normalized.id ? normalized : t)
      }))
    );
  }
}
