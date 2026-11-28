import { AccessMode } from './trainee.models';

export interface CheckDefinition {
  id: number;
  name: string;
  description?: string | null;
  assignedTaskCount?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface PriorityTask {
  id: number;
  name: string;
  color?: string;
  description?: string | null;
}

export interface Subtask {
  id: number;
  taskId: number;
  code?: string | null;
  title: string;
  description?: string | null;
  link?: string | null;
  weight: number;
  position: number;
  isMain: boolean;
  active: boolean;
  checks: CheckDefinition[];
  createdAt?: string;
  updatedAt?: string;
}

export interface Task {
  id: number;
  phaseId: number;
  code?: string | null;
  name: string;
  description?: string | null;
  link?: string | null;
  weight: number;
  position: number;
  active: boolean;
  hasSubtasks: boolean;
  priorityTask: PriorityTask | null;
  checks: CheckDefinition[];
  subtasks: Subtask[];
  createdAt?: string;
  updatedAt?: string;
}

export interface Phase {
  id: number;
  levelId: number;
  name: string;
  description?: string | null;
  link?: string | null;
  weight: number;
  position: number;
  tasks: Task[];
  createdAt?: string;
  updatedAt?: string;
}

export interface Level {
  id: number;
  roadmapId: number;
  roadmapName?: string | null;
  name: string;
  description?: string | null;
  link?: string | null;
  weight: number;
  position: number;
  phasesCount?: number;
  tasksCount?: number;
  phases: Phase[];
  createdAt?: string;
  updatedAt?: string;
}

export interface Roadmap {
  id: number;
  name: string;
  description?: string | null;
  isActive: boolean;
  accessMode?: AccessMode;
  levels: Level[];
  createdAt?: string;
  updatedAt?: string;
}

// Request DTOs
export interface RoadmapRequest {
  name: string;
  description?: string | null;
  isActive?: boolean;
  accessMode?: AccessMode;
}

export interface LevelRequest {
  name: string;
  description?: string | null;
  link?: string | null;
  weight?: number;
  position?: number;
}

export interface LevelReorderItem {
  id: number;
  position: number;
}

export interface PhaseRequest {
  levelId: number;
  name: string;
  description?: string | null;
  link?: string | null;
  weight?: number;
  position?: number;
}

export interface PhaseReorderItem {
  id: number;
  position: number;
}

export interface PriorityTaskRequest {
  name: string;
  color?: string;
  description?: string | null;
}

export interface TaskRequest {
  phaseId: number;
  priorityId?: number | null;
  code?: string | null;
  name: string;
  description?: string | null;
  link?: string | null;
  weight?: number;
  position?: number;
  active?: boolean;
  checkDefinitionIds?: number[];
}

export interface TaskReorderItem {
  id: number;
  position: number;
}

export interface SubtaskCreateRequest {
  code?: string | null;
  title: string;
  description?: string | null;
  link?: string | null;
  weight?: number;
  position?: number;
  isMain?: boolean;
  active?: boolean;
  checkDefinitionIds?: number[];
}

export interface SubtaskUpdateRequest {
  code?: string | null;
  title: string;
  description?: string | null;
  link?: string | null;
  weight?: number;
  active?: boolean;
  checkDefinitionIds?: number[];
}

export interface SubtaskMoveRequest {
  targetTaskId: number;
  targetPosition?: number;
}

export interface SubtaskReorderItem {
  subtaskId: number;
  position: number;
}

export interface CheckDefinitionRequest {
  name: string;
  description?: string | null;
}

export interface TraineeCheckProgressRequest {
  completed: boolean;
}

// UI-Only State Types
export type EditTarget =
  | { kind: 'roadmap'; id: number; initialName: string; initialDescription: string }
  | { kind: 'level'; id: number; initialValue: string; initialDescription?: string | null; initialLink?: string | null; initialWeight?: number }
  | { kind: 'phase'; id: number; initialValue: string; initialLink?: string | null; initialWeight?: number }
  | { kind: 'priorityTask'; id: number; initialName: string; initialColor: string; initialDescription?: string | null }
  | null;

export type DialogMode =
  | { kind: 'createTask'; phaseId: number }
  | { kind: 'editTask'; task: Task; phaseId: number }
  | { kind: 'createSubtask'; taskId: number; parentTask?: Task }
  | { kind: 'editSubtask'; subtask: Subtask; taskId: number }
  | null;
