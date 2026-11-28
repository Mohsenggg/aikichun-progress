import {
  Component, EventEmitter, Input, OnChanges, OnInit,
  Output, SimpleChanges, inject, signal, computed
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { FormsModule } from '@angular/forms';
import {
  DialogMode,
  CheckDefinition,
  CheckDefinitionRequest,
  TaskRequest,
  SubtaskCreateRequest,
  SubtaskUpdateRequest
} from '../../../models/roadmap.models';
import { RoadmapService } from '../../../services/roadmap.service';
import { CheckDefinitionService } from '../../../services/check-definition.service';

@Component({
  selector: 'app-task-form-dialog',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, FormsModule],
  templateUrl: './task-form-dialog.component.html',
  styleUrl: './task-form-dialog.component.css'
})
export class TaskFormDialogComponent implements OnChanges, OnInit {
  private fb = inject(FormBuilder);
  readonly roadmapService = inject(RoadmapService);
  readonly checkDefService = inject(CheckDefinitionService);

  @Input() mode: DialogMode = null;
  @Output() closed = new EventEmitter<void>();
  @Output() itemSaved = new EventEmitter<void>();

  isSubmitting = signal(false);
  errorMessage = signal<string | null>(null);

  // Check Definition management
  selectedCheckIds = signal<Set<number>>(new Set());
  showAddCheckPanel = signal(false);
  newCheckName = signal('');
  newCheckDesc = signal('');
  isSavingCheck = signal(false);
  checkPanelError = signal<string | null>(null);

  editingCheckId = signal<number | null>(null);
  editCheckName = signal('');
  editCheckDesc = signal('');
  isUpdatingCheck = signal(false);
  editCheckError = signal<string | null>(null);

  allChecks = computed(() => this.checkDefService.checkDefinitions());
  priorityTasks = computed(() => this.roadmapService.priorityTasks());

  itemForm: FormGroup = this.fb.group({
    code: ['', [Validators.maxLength(50)]],
    title: ['', [Validators.required, Validators.maxLength(255)]],
    description: [''],
    link: ['', [Validators.maxLength(500)]],
    weight: [10, [Validators.required, Validators.min(0.01)]],
    priorityId: [null],
    isMain: [false],
    active: [true]
  });

  get isTaskMode(): boolean {
    return this.mode?.kind === 'createTask' || this.mode?.kind === 'editTask';
  }

  get isSubtaskMode(): boolean {
    return this.mode?.kind === 'createSubtask' || this.mode?.kind === 'editSubtask';
  }

  get isEditingTaskWithSubtasks(): boolean {
    return this.mode?.kind === 'editTask' && (this.mode.task.hasSubtasks || (this.mode.task.subtasks?.length ?? 0) > 0);
  }

  get isConvertingTaskToContainer(): boolean {
    return this.mode?.kind === 'createSubtask'
      && !!this.mode.parentTask
      && (this.mode.parentTask.subtasks?.length ?? 0) === 0;
  }

  get convertingParentTaskName(): string {
    return this.mode?.kind === 'createSubtask' ? (this.mode.parentTask?.name || '') : '';
  }

  get dialogTitle(): string {
    if (!this.mode) return '';
    switch (this.mode.kind) {
      case 'createTask': return 'Add Task to Phase';
      case 'editTask': return 'Edit Task';
      case 'createSubtask': return 'Add Subtask to Task';
      case 'editSubtask': return 'Edit Subtask';
    }
  }

  get dialogSubtitle(): string {
    if (!this.mode) return '';
    switch (this.mode.kind) {
      case 'createTask': return 'Create a task with optional direct checks (or add subtasks later)';
      case 'editTask': return this.isEditingTaskWithSubtasks
        ? 'Update task properties (checks are managed on its subtasks)'
        : 'Update task properties and check definitions';
      case 'createSubtask': return this.isConvertingTaskToContainer
        ? 'This task will be preserved as the Main Subtask, and your new subtask will be added alongside it'
        : 'Define a new subtask owned directly by this task';
      case 'editSubtask': return 'Update subtask properties and check definitions';
    }
  }

  ngOnInit(): void {
    if (this.checkDefService.checkDefinitions().length === 0) {
      this.checkDefService.loadAll();
    }
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['mode'] && this.mode) {
      this.errorMessage.set(null);
      this.isSubmitting.set(false);
      this.showAddCheckPanel.set(false);
      this.editingCheckId.set(null);

      const titleControl = this.itemForm.get('title');
      titleControl?.setValidators([Validators.required, Validators.maxLength(255)]);
      titleControl?.updateValueAndValidity();

      if (this.mode.kind === 'editTask') {
        const t = this.mode.task;
        this.itemForm.setValue({
          code: t.code || '',
          title: t.name || '',
          description: t.description || '',
          link: t.link || '',
          weight: t.weight ?? 10,
          priorityId: t.priorityTask?.id ?? null,
          isMain: false,
          active: t.active ?? true
        });
        this.selectedCheckIds.set(new Set((t.checks || []).map(c => c.id)));
      } else if (this.mode.kind === 'createTask') {
        this.itemForm.reset({
          code: '',
          title: '',
          description: '',
          link: '',
          weight: 10,
          priorityId: null,
          isMain: false,
          active: true
        });
        this.selectedCheckIds.set(new Set());
      } else if (this.mode.kind === 'editSubtask') {
        const s = this.mode.subtask;
        this.itemForm.setValue({
          code: s.code || '',
          title: s.title || '',
          description: s.description || '',
          link: s.link || '',
          weight: s.weight ?? 1,
          priorityId: null,
          isMain: s.isMain ?? false,
          active: s.active ?? true
        });
        this.selectedCheckIds.set(new Set((s.checks || []).map(c => c.id)));
      } else if (this.mode.kind === 'createSubtask') {
        this.itemForm.reset({
          code: '',
          title: '',
          description: '',
          link: '',
          weight: 1,
          priorityId: null,
          isMain: false,
          active: true
        });
        this.selectedCheckIds.set(new Set());
      }
    }
  }

  close(): void {
    this.closed.emit();
  }

  onBackdropClick(event: MouseEvent): void {
    if ((event.target as HTMLElement).classList.contains('dialog-backdrop')) {
      this.close();
    }
  }

  isCheckSelected(id: number): boolean {
    return this.selectedCheckIds().has(id);
  }

  toggleCheck(id: number): void {
    if (this.isEditingTaskWithSubtasks) return;
    const s = new Set(this.selectedCheckIds());
    if (s.has(id)) {
      s.delete(id);
    } else {
      s.add(id);
    }
    this.selectedCheckIds.set(s);
  }

  openAddCheckPanel(): void {
    this.showAddCheckPanel.set(true);
    this.newCheckName.set('');
    this.newCheckDesc.set('');
    this.checkPanelError.set(null);
  }

  cancelAddCheck(): void {
    this.showAddCheckPanel.set(false);
  }

  saveNewCheck(): void {
    const name = this.newCheckName().trim();
    if (!name) {
      this.checkPanelError.set('Check name is required.');
      return;
    }
    this.isSavingCheck.set(true);
    this.checkPanelError.set(null);
    const desc = this.newCheckDesc().trim();
    const req: CheckDefinitionRequest = { name, description: desc ? desc : undefined };
    this.checkDefService.create(req).subscribe({
      next: (created) => {
        const s = new Set(this.selectedCheckIds());
        s.add(created.id);
        this.selectedCheckIds.set(s);
        this.isSavingCheck.set(false);
        this.showAddCheckPanel.set(false);
        this.newCheckName.set('');
        this.newCheckDesc.set('');
      },
      error: (err) => {
        this.checkPanelError.set(err.error?.message || err.message || 'Failed to create check');
        this.isSavingCheck.set(false);
      }
    });
  }

  startEditCheck(check: CheckDefinition): void {
    this.editingCheckId.set(check.id);
    this.editCheckName.set(check.name);
    this.editCheckDesc.set(check.description || '');
    this.editCheckError.set(null);
  }

  cancelEditCheck(): void {
    this.editingCheckId.set(null);
  }

  saveEditCheck(): void {
    const id = this.editingCheckId();
    if (!id) return;
    const name = this.editCheckName().trim();
    if (!name) {
      this.editCheckError.set('Name is required.');
      return;
    }
    this.isUpdatingCheck.set(true);
    this.editCheckError.set(null);
    const desc = this.editCheckDesc().trim();
    const req: CheckDefinitionRequest = { name, description: desc ? desc : undefined };
    this.checkDefService.update(id, req).subscribe({
      next: () => {
        this.isUpdatingCheck.set(false);
        this.editingCheckId.set(null);
        this.editCheckName.set('');
        this.editCheckDesc.set('');
      },
      error: (err) => {
        this.editCheckError.set(err.error?.message || err.message || 'Failed to update');
        this.isUpdatingCheck.set(false);
      }
    });
  }

  submit(): void {
    if (!this.mode) return;
    if (this.itemForm.invalid) {
      this.itemForm.markAllAsTouched();
      return;
    }

    const v = this.itemForm.value;
    const checkDefinitionIds = [...this.selectedCheckIds()];
    this.isSubmitting.set(true);
    this.errorMessage.set(null);

    if (this.mode.kind === 'createTask') {
      const req: TaskRequest = {
        phaseId: this.mode.phaseId,
        priorityId: v.priorityId ? Number(v.priorityId) : null,
        code: v.code?.trim() || null,
        name: v.title.trim(),
        description: v.description?.trim() || null,
        link: v.link?.trim() || null,
        weight: Number(v.weight),
        active: v.active ?? true,
        checkDefinitionIds
      };
      this.roadmapService.createTask(req).subscribe({
        next: () => {
          this.checkDefService.loadAll();
          this.isSubmitting.set(false);
          this.itemSaved.emit();
          this.close();
        },
        error: (err) => {
          this.isSubmitting.set(false);
          this.errorMessage.set(err.error?.message || err.message || 'Failed to create task');
        }
      });
    } else if (this.mode.kind === 'editTask') {
      const req: TaskRequest = {
        phaseId: this.mode.phaseId,
        priorityId: v.priorityId ? Number(v.priorityId) : null,
        code: v.code?.trim() || '',
        name: v.title.trim(),
        description: v.description?.trim() ?? '',
        link: v.link?.trim() ?? '',
        weight: Number(v.weight),
        active: v.active ?? true,
        checkDefinitionIds: this.isEditingTaskWithSubtasks ? undefined : checkDefinitionIds
      };
      this.roadmapService.updateTask(this.mode.task.id, req).subscribe({
        next: () => {
          this.checkDefService.loadAll();
          this.isSubmitting.set(false);
          this.itemSaved.emit();
          this.close();
        },
        error: (err) => {
          this.isSubmitting.set(false);
          this.errorMessage.set(err.error?.message || err.message || 'Failed to update task');
        }
      });
    } else if (this.mode.kind === 'createSubtask') {
      const req: SubtaskCreateRequest = {
        code: v.code?.trim() || null,
        title: v.title.trim(),
        description: v.description?.trim() || null,
        link: v.link?.trim() || null,
        weight: Number(v.weight),
        isMain: this.isConvertingTaskToContainer ? false : Boolean(v.isMain),
        active: v.active ?? true,
        checkDefinitionIds
      };
      this.roadmapService.createSubtask(this.mode.taskId, req).subscribe({
        next: () => {
          this.checkDefService.loadAll();
          this.isSubmitting.set(false);
          this.itemSaved.emit();
          this.close();
        },
        error: (err) => {
          this.isSubmitting.set(false);
          this.errorMessage.set(err.error?.message || err.message || 'Failed to create subtask');
        }
      });
    } else if (this.mode.kind === 'editSubtask') {
      const req: SubtaskUpdateRequest = {
        code: v.code?.trim() ?? '',
        title: v.title.trim(),
        description: v.description?.trim() ?? '',
        link: v.link?.trim() ?? '',
        weight: Number(v.weight),
        active: v.active ?? true,
        checkDefinitionIds
      };
      this.roadmapService.updateSubtask(this.mode.subtask.id, req).subscribe({
        next: () => {
          this.checkDefService.loadAll();
          this.isSubmitting.set(false);
          this.itemSaved.emit();
          this.close();
        },
        error: (err) => {
          this.isSubmitting.set(false);
          this.errorMessage.set(err.error?.message || err.message || 'Failed to update subtask');
        }
      });
    }
  }
}
