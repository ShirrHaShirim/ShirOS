// Equality and old finite-tree judgments, isolated from the new dispatcher.
import {elaborate} from './elaborate.mjs';
import {solve} from './search.mjs';
export const check = source => elaborate(source,solve);
