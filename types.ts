
export interface ScriptInput {
  topic: string;
  specialRequests: string;
  transcript: string;
}

export enum GenerationStatus {
  IDLE = 'IDLE',
  PENDING = 'PENDING',
  INITIALIZING = 'INITIALIZING',
  ANALYZING = 'ANALYZING', // Used for Outline generation
  WRITING = 'WRITING', // Used for Chapter generation
  WAITING_FOR_CONTINUE = 'WAITING_FOR_CONTINUE',
  COMPLETED = 'COMPLETED',
  ERROR = 'ERROR'
}

export interface ChatMessage {
  role: 'user' | 'model';
  content: string;
}

export interface GenerationStep {
  id: string;
  title: string;
  content: string;
}

export interface PromptConfig {
  id: string;
  name: string;
  content: string;
  updatedAt: number;
}

export interface Project {
  id: string;
  input: ScriptInput;
  status: GenerationStatus;
  steps: GenerationStep[];
  createdAt: number;
  error?: string;
  outline?: string[]; // List of chapter titles
}
