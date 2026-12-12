import { invoke } from '@tauri-apps/api/core';

export interface JqOptions {
  indent: number;
  rawOutput: boolean;
  maxOutputBytes?: number;
  maxOutputs?: number;
}

export interface JqResult {
  output: string;
  outputCount: number;
  truncated: boolean;
  precisionWarning: boolean;
  elapsedMs: number;
}

export async function runJq(
  content: string,
  filter: string,
  options: JqOptions,
): Promise<JqResult> {
  return await invoke<JqResult>('jq_query', { content, filter, options });
}
