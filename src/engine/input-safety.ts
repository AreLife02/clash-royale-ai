import type { PlannedAction } from './action-planning';

export type SafetyState = { enabled: boolean; emergencyStopped: boolean; pending: PlannedAction | null; approved: boolean };
export function createSafetyState(): SafetyState { return { enabled: false, emergencyStopped: false, pending: null, approved: false }; }
export function requestAction(state: SafetyState, action: PlannedAction): SafetyState { return { ...state, pending: action, approved: false }; }
export function approveAction(state: SafetyState): SafetyState { return state.pending ? { ...state, approved: true } : state; }
export function emergencyStop(state: SafetyState): SafetyState { return { ...state, emergencyStopped: true, approved: false, pending: null }; }
export function canExecute(state: SafetyState): boolean { return state.enabled && !state.emergencyStopped && state.approved && Boolean(state.pending?.executable); }
