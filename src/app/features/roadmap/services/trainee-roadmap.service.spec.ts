import { TestBed } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { TraineeRoadmapService } from './trainee-roadmap.service';
import { AuthService } from '../../../core/auth/auth.service';
import { TraineeRoadmapHierarchy } from '../models/trainee.models';

describe('TraineeRoadmapService (Step 1 Phase -> Task -> Subtask)', () => {
  let service: TraineeRoadmapService;
  let httpMock: HttpTestingController;

  const mockAuth = {
    currentUserUUID: () => '11111111-1111-1111-1111-111111111111'
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        TraineeRoadmapService,
        { provide: AuthService, useValue: mockAuth }
      ]
    });
    service = TestBed.inject(TraineeRoadmapService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('recalculates Leaf Task and Container Task progress with backend parity and live PROGRESSIVE unlock', () => {
    const initial: TraineeRoadmapHierarchy = {
      id: 1,
      name: 'Curriculum',
      isActive: true,
      accessMode: 'PROGRESSIVE',
      progressSummary: {
        traineeId: '11111111-1111-1111-1111-111111111111',
        roadmapId: 1,
        overallProgressPercentage: 0,
        totalTasksCount: 3,
        completedTasksCount: 0,
        inProgressTasksCount: 0
      },
      phases: [
        {
          id: 10,
          roadmapId: 1,
          name: 'Phase 1',
          weight: 50,
          position: 1,
          progressPercentage: 0,
          tasksCount: 2,
          isLocked: false,
          tasks: [
            {
              id: 100,
              phaseId: 10,
              name: 'Leaf Task',
              weight: 50,
              position: 1,
              progressPercentage: 0,
              percentageOfPhase: 50,
              isContainer: false,
              checks: [{ id: 1, name: 'Form' }],
              progress: {
                traineeId: '11111111-1111-1111-1111-111111111111',
                taskId: 100,
                completedChecksCount: 0,
                totalChecksCount: 1,
                progressPercentage: 0,
                status: 'NOT_STARTED',
                checks: [{ checkDefinitionId: 1, name: 'Form', completed: false }]
              },
              subtasks: []
            },
            {
              id: 101,
              phaseId: 10,
              name: 'Container Task',
              weight: 50,
              position: 2,
              progressPercentage: 0,
              percentageOfPhase: 50,
              isContainer: true,
              checks: [],
              progress: null,
              subtasks: [
                {
                  id: 1001,
                  taskId: 101,
                  title: 'Subtask With Check',
                  weight: 20,
                  position: 1,
                  isMain: true,
                  active: true,
                  checks: [{ id: 1, name: 'Form' }],
                  progress: {
                    traineeId: '11111111-1111-1111-1111-111111111111',
                    taskId: 101,
                    subtaskId: 1001,
                    completedChecksCount: 0,
                    totalChecksCount: 1,
                    progressPercentage: 0,
                    status: 'NOT_STARTED',
                    checks: [{ checkDefinitionId: 1, name: 'Form', completed: false }]
                  }
                },
                {
                  id: 1002,
                  taskId: 101,
                  title: 'Subtask Zero Checks (excluded from container denom)',
                  weight: 80,
                  position: 2,
                  isMain: false,
                  active: true,
                  checks: [],
                  progress: {
                    traineeId: '11111111-1111-1111-1111-111111111111',
                    taskId: 101,
                    subtaskId: 1002,
                    completedChecksCount: 0,
                    totalChecksCount: 0,
                    progressPercentage: 0,
                    status: 'NOT_STARTED',
                    checks: []
                  }
                }
              ]
            }
          ]
        },
        {
          id: 20,
          roadmapId: 1,
          name: 'Phase 2',
          weight: 50,
          position: 2,
          progressPercentage: 0,
          tasksCount: 0,
          isLocked: true,
          tasks: []
        }
      ]
    };

    service.roadmap.set(initial);

    // 1. Toggle Leaf Task check to completed -> Phase 1 becomes 50%, Phase 2 remains locked
    service.toggleTaskCheck('11111111-1111-1111-1111-111111111111', 100, 1, true);
    const req1 = httpMock.expectOne(r => r.url.endsWith('/tasks/100/checks/1') && r.method === 'PUT');
    expect(service.roadmap()!.phases[0].progressPercentage).toBe(50);
    expect(service.roadmap()!.phases[1].isLocked).toBeTrue();
    req1.flush({
      traineeId: '11111111-1111-1111-1111-111111111111',
      taskId: 100,
      completedChecksCount: 1,
      totalChecksCount: 1,
      progressPercentage: 100,
      status: 'COMPLETED',
      checks: [{ checkDefinitionId: 1, name: 'Form', completed: true }]
    });

    // 2. Toggle Container Subtask check to completed -> zero-check sibling excluded -> Container=100%, Phase 1=100% -> Phase 2 unlocks live!
    service.toggleSubtaskCheck('11111111-1111-1111-1111-111111111111', 1001, 1, true);
    const req2 = httpMock.expectOne(r => r.url.endsWith('/subtasks/1001/checks/1') && r.method === 'PUT');
    expect(service.roadmap()!.phases[0].tasks[1].progressPercentage).toBe(100);
    expect(service.roadmap()!.phases[0].progressPercentage).toBe(100);
    expect(service.roadmap()!.phases[1].isLocked).toBeFalse();
    expect(service.roadmap()!.progressSummary.overallProgressPercentage).toBe(50);
    expect(service.roadmap()!.progressSummary.completedTasksCount).toBe(2);
    expect(service.roadmap()!.progressSummary.totalTasksCount).toBe(3);
    req2.flush({
      traineeId: '11111111-1111-1111-1111-111111111111',
      taskId: 101,
      subtaskId: 1001,
      completedChecksCount: 1,
      totalChecksCount: 1,
      progressPercentage: 100,
      status: 'COMPLETED',
      checks: [{ checkDefinitionId: 1, name: 'Form', completed: true }]
    });
  });
});
