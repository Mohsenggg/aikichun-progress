export type AccessMode = 'OPEN' | 'PROGRESSIVE';

export type TaskProgressStatus = 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED';

export interface CheckDefinitionItem {
  id: number;
  name: string;
  description?: string | null;
}

export interface TraineeCheckProgressItem {
  checkDefinitionId: number;
  name: string;
  description?: string | null;
  completed: boolean;
  completedAt?: string | null;
}

export interface TraineeItemProgress {
  id?: number | null;
  traineeId: string;
  taskId?: number | null;
  subtaskId?: number | null;
  phaseId?: number | null;
  itemTitle?: string | null;
  completedChecksCount: number;
  totalChecksCount: number;
  progressPercentage: number;
  status: TaskProgressStatus;
  checks: TraineeCheckProgressItem[];
  startedAt?: string | null;
  completedAt?: string | null;
  updatedAt?: string | null;
}

export interface PriorityTaskInfo {
  id: number;
  name: string;
  color?: string | null;
  description?: string | null;
}

export interface TraineeSubtask {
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
  checks: CheckDefinitionItem[];
  progress: TraineeItemProgress;
}

export interface TraineeTask {
  id: number;
  phaseId: number;
  priorityTask?: PriorityTaskInfo | null;
  code?: string | null;
  name: string;
  description?: string | null;
  link?: string | null;
  weight: number;
  position: number;
  progressPercentage: number;
  percentageOfPhase: number;
  hasSubtasks: boolean;
  checks: CheckDefinitionItem[];
  progress?: TraineeItemProgress | null;
  subtasks: TraineeSubtask[];
}

export interface TraineePhase {
  id: number;
  levelId: number;
  name: string;
  description?: string | null;
  link?: string | null;
  weight: number;
  position: number;
  progressPercentage: number;
  tasksCount: number;
  isLocked: boolean;
  tasks: TraineeTask[];
}

export interface TraineeLevel {
  id: number;
  roadmapId: number;
  name: string;
  description?: string | null;
  link?: string | null;
  weight: number;
  position: number;
  progressPercentage: number;
  percentageOfRoadmap: number;
  phasesCount: number;
  tasksCount: number;
  isLocked: boolean;
  phases: TraineePhase[];
}

export interface TraineeRoadmapProgressSummary {
  traineeId: string;
  roadmapId: number;
  overallProgressPercentage: number;
  totalCurriculumWeight?: number;
  earnedWeightedPoints?: number;
  totalTasksCount: number;
  completedTasksCount: number;
  inProgressTasksCount: number;
}

export interface TraineeRoadmapHierarchy {
  id: number;
  name: string;
  description?: string | null;
  isActive: boolean;
  accessMode: AccessMode;
  levels: TraineeLevel[];
  activeLevelId?: number | null;
  activePhaseId?: number | null;
  progressSummary: TraineeRoadmapProgressSummary;
}

export type TraineeDetailSelection =
  | { kind: 'task'; item: TraineeTask }
  | { kind: 'subtask'; item: TraineeSubtask }
  | null;

export interface TraineeCheckToggleRequest {
  completed: boolean;
}
