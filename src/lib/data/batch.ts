import { generateBatch, SEED } from './generate.ts';

export const { payloads, truth, companies } = generateBatch(SEED);
