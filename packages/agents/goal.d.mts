export type GoalStatus = 'active' | 'paused';
export type Goal = { objective: string; status: GoalStatus; updated: string };
export type GoalCommand = { action: 'show' } | { action: 'pause' } | { action: 'resume' } | { action: 'clear' } | { action: 'set'; objective: string };
export declare const GOAL_MAX: number;
export declare function parseGoalCommand(args: string): GoalCommand;
export declare function goalAfter(goal: Goal | null, command: GoalCommand, now?: string): Goal | null;
export declare function escapeGoalPromptText(input: string): string;
export declare function goalSaid(goal: Goal | null | undefined): string;
