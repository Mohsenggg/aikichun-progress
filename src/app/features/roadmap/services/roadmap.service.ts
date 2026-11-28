import { Injectable, inject, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Observable, catchError, finalize, map, of, switchMap, tap, throwError } from 'rxjs';
import { environment } from '../../../../environments/environment';
import {
  Roadmap,
  RoadmapRequest,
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
          if (data && data.phases) {
            data.phases = data.phases.map(phase => ({
              ...phase,
              tasks: (phase.tasks || []).map(task => ({
                ...task,
                hasSubtasks: Boolean(task.hasSubtasks ?? ((task.subtasks?.length ?? 0) > 0)),
                checks: task.checks || [],
                subtasks: (task.subtasks || []).map(sub => ({
                  ...sub,
                  isMain: Boolean(sub.isMain ?? (sub as unknown as { main?: boolean }).main ?? false),
                  checks: sub.checks || []
                }))
              }))
            }));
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
          this.roadmap.set(updated);
        }
      }),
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
        const current = this.roadmap();
        if (current) {
          const updatedPhases = current.phases.map(phase => ({
            ...phase,
            tasks: phase.tasks.map(task =>
              task.priorityTask?.id === id ? { ...task, priorityTask: updated } : task
            )
          }));
          this.roadmap.set({ ...current, phases: updatedPhases });
        }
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
        const current = this.roadmap();
        if (current) {
          const updatedPhases = current.phases.map(phase => ({
            ...phase,
            tasks: phase.tasks.map(task =>
              task.priorityTask?.id === id ? { ...task, priorityTask: null } : task
            )
          }));
          this.roadmap.set({ ...current, phases: updatedPhases });
        }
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
        const current = this.roadmap();
        if (current) {
          const phases = [...current.phases, { ...newPhase, tasks: newPhase.tasks || [] }];
          this.roadmap.set({ ...current, phases });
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
        const current = this.roadmap();
        if (current) {
          const phases = current.phases.map(ph =>
            ph.id === id
              ? { ...ph, name: updated.name, description: updated.description, link: updated.link, position: updated.position, weight: updated.weight }
              : ph
          );
          this.roadmap.set({ ...current, phases });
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
        const current = this.roadmap();
        if (current) {
          const phases = current.phases.map(ph => ph.id === id ? { ...ph, weight: updated.weight } : ph);
          this.roadmap.set({ ...current, phases });
        }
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
        const current = this.roadmap();
        if (current) {
          const phases = current.phases.filter(ph => ph.id !== id);
          this.roadmap.set({ ...current, phases });
        }
      }),
      catchError(err => {
        this.setError(err);
        return throwError(() => err);
      })
    );
  }

  reorderPhases(items: PhaseReorderItem[]): Observable<Phase[]> {
    return this.http.put<Phase[]>(`${this.base}/phases/reorder`, items).pipe(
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
        const current = this.roadmap();
        if (current) {
          const normalized: Task = {
            ...newTask,
            checks: newTask.checks || [],
            subtasks: newTask.subtasks || [],
            hasSubtasks: Boolean(newTask.hasSubtasks)
          };
          const updatedPhases = current.phases.map(ph =>
            ph.id === req.phaseId ? { ...ph, tasks: [...ph.tasks, normalized] } : ph
          );
          this.roadmap.set({ ...current, phases: updatedPhases });
        }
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
        const current = this.roadmap();
        if (!current) return;

        const sourcePhase = current.phases.find(ph => ph.tasks.some(t => t.id === id));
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
          const updatedPhases = current.phases.map(ph => {
            if (ph.id === sourcePhase.id) {
              return { ...ph, tasks: ph.tasks.filter(t => t.id !== id) };
            }
            if (ph.id === targetPhaseId) {
              return { ...ph, tasks: [...ph.tasks, mergedTask] };
            }
            return ph;
          });
          this.roadmap.set({ ...current, phases: updatedPhases });
        } else {
          const updatedPhases = current.phases.map(ph => ({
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
          this.roadmap.set({ ...current, phases: updatedPhases });
        }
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
        const current = this.roadmap();
        if (current) {
          const updatedPhases = current.phases.map(ph => ({
            ...ph,
            tasks: ph.tasks.map(t => t.id === id ? { ...t, weight: updated.weight } : t)
          }));
          this.roadmap.set({ ...current, phases: updatedPhases });
        }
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
        const current = this.roadmap();
        if (current) {
          const updatedPhases = current.phases.map(ph => ({
            ...ph,
            tasks: ph.tasks.map(t => t.id === id ? { ...t, active: updated.active } : t)
          }));
          this.roadmap.set({ ...current, phases: updatedPhases });
        }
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
        const current = this.roadmap();
        if (current) {
          const updatedPhases = current.phases.map(ph => ({
            ...ph,
            tasks: ph.tasks.filter(t => t.id !== id)
          }));
          this.roadmap.set({ ...current, phases: updatedPhases });
        }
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

        const current = this.roadmap();
        if (current) {
          const normalized: Subtask = {
            ...created,
            isMain: Boolean(created.isMain ?? (created as unknown as { main?: boolean }).main ?? false),
            checks: created.checks || []
          };
          const updatedPhases = current.phases.map(ph => ({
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
          }));
          this.roadmap.set({ ...current, phases: updatedPhases });
        }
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
        const current = this.roadmap();
        if (current) {
          const updatedPhases = current.phases.map(ph => ({
            ...ph,
            tasks: ph.tasks.map(t => ({
              ...t,
              subtasks: t.subtasks.map(s => s.id === id ? { ...s, ...updated, checks: updated.checks || [] } : s)
            }))
          }));
          this.roadmap.set({ ...current, phases: updatedPhases });
        }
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
        const current = this.roadmap();
        if (current) {
          const updatedPhases = current.phases.map(ph => ({
            ...ph,
            tasks: ph.tasks.map(t => ({
              ...t,
              subtasks: t.subtasks.map(s => s.id === id ? { ...s, weight: updated.weight } : s)
            }))
          }));
          this.roadmap.set({ ...current, phases: updatedPhases });
        }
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
        const current = this.roadmap();
        if (current) {
          const updatedPhases = current.phases.map(ph => ({
            ...ph,
            tasks: ph.tasks.map(t => ({
              ...t,
              subtasks: t.subtasks.map(s => s.id === id ? { ...s, active: updated.active } : s)
            }))
          }));
          this.roadmap.set({ ...current, phases: updatedPhases });
        }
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
        const current = this.roadmap();
        if (current) {
          const updatedPhases = current.phases.map(ph => ({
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
          }));
          this.roadmap.set({ ...current, phases: updatedPhases });
        }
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
          // Remove from source task and hydrate the converted target task (Main Subtask #1 + moved Subtask #2)
          const current = this.roadmap();
          if (current) {
            const updatedPhases = current.phases.map(ph => ({
              ...ph,
              tasks: ph.tasks.map(t => {
                if (t.id !== sourceTaskId) return t;
                const remaining = t.subtasks.filter(s => s.id !== subtaskId);
                return { ...t, hasSubtasks: remaining.length > 0, subtasks: remaining };
              })
            }));
            this.roadmap.set({ ...current, phases: updatedPhases });
          }

          return this.http.get<Task>(`${this.base}/tasks/${req.targetTaskId}`).pipe(
            tap((hydratedTarget) => this.replaceTaskInState(hydratedTarget)),
            map(() => moved)
          );
        }

        const current = this.roadmap();
        if (!current) return of(moved);

        let movedRef: Subtask | undefined;
        let updatedPhases = current.phases.map(ph => ({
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

        updatedPhases = updatedPhases.map(ph => ({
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

        this.roadmap.set({ ...current, phases: updatedPhases });
        return of(moved);
      }),
      catchError(err => {
        this.setError(err);
        return throwError(() => err);
      })
    );
  }

  private findTaskInState(taskId: number): Task | undefined {
    const current = this.roadmap();
    if (!current) return undefined;
    for (const ph of current.phases) {
      const found = ph.tasks.find(t => t.id === taskId);
      if (found) return found;
    }
    return undefined;
  }

  private replaceTaskInState(hydratedTask: Task): void {
    const current = this.roadmap();
    if (!current) return;

    const normalized: Task = {
      ...hydratedTask,
      hasSubtasks: Boolean(hydratedTask.hasSubtasks ?? ((hydratedTask.subtasks?.length ?? 0) > 0)),
      checks: hydratedTask.checks || [],
      subtasks: (hydratedTask.subtasks || []).map(sub => ({
        ...sub,
        isMain: Boolean(sub.isMain ?? (sub as unknown as { main?: boolean }).main ?? false),
        checks: sub.checks || []
      }))
    };

    const updatedPhases = current.phases.map(ph => ({
      ...ph,
      tasks: ph.tasks.map(t => t.id === normalized.id ? normalized : t)
    }));
    this.roadmap.set({ ...current, phases: updatedPhases });
  }

  setMainSubtask(taskId: number, subtaskId: number): Observable<Subtask> {
    return this.http.put<Subtask>(`${this.base}/subtasks/${subtaskId}/main`, {}).pipe(
      tap(() => {
        const current = this.roadmap();
        if (current) {
          const updatedPhases = current.phases.map(ph => ({
            ...ph,
            tasks: ph.tasks.map(t =>
              t.id === taskId
                ? { ...t, subtasks: t.subtasks.map(s => ({ ...s, isMain: s.id === subtaskId })) }
                : t
            )
          }));
          this.roadmap.set({ ...current, phases: updatedPhases });
        }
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
        const current = this.roadmap();
        if (current) {
          const updatedPhases = current.phases.map(ph => ({
            ...ph,
            tasks: ph.tasks.map(t =>
              t.id === taskId
                ? { ...t, subtasks: t.subtasks.map(s => ({ ...s, isMain: false })) }
                : t
            )
          }));
          this.roadmap.set({ ...current, phases: updatedPhases });
        }
      }),
      catchError(err => {
        this.setError(err);
        return throwError(() => err);
      })
    );
  }
}
